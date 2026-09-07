const request = require('supertest');

// الغرفةُ في Firestore لا في المستودع، ولا Firebase في الاختبار — فتُزوَّر
// شهادتُها وحدها، ويبقى ما عداها من الخدمة على أصله
jest.mock('../src/services/chatRooms', () => ({
  ...jest.requireActual('../src/services/chatRooms'),
  readRoom: jest.fn(async () => ({ available: false, room: null }))
}));
jest.mock('../src/utils/notify', () => ({
  ...jest.requireActual('../src/utils/notify'),
  pushToRecipients: jest.fn(async () => {})
}));

const app = require('../src/server');
const chatRooms = require('../src/services/chatRooms');
const { pushToRecipients } = require('../src/utils/notify');
const { createInstituteFixture } = require('./helpers');

/**
 * **إشعارُ المحادثة: الشهادةُ من الجلسة والغرفة، لا من الطلب.**
 *
 * هذا المسار لا يمرّ بشيفرة المحادثة: أيُّ عضوٍ في الدار يستدعيه بيده.
 * فكان يُصدَّق العميلُ في اسم المرسِل وصورته وفي `chatId` جميعاً، فيصل
 * بقيّةَ الأعضاء إشعارٌ باسم الشيخ وصورته: «أُلغيت الحلقة اليوم».
 */
describe('إشعار المحادثة', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
    chatRooms.readRoom.mockReset();
    chatRooms.readRoom.mockResolvedValue({ available: false, room: null });
    pushToRecipients.mockClear();
  });

  const notify = (token, body) =>
    request(app)
      .post('/api/chat/notify')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const room = (members, extra = {}) => ({
    available: true,
    room: { members: members.map(String), type: 'private', name: 'محادثة', ...extra }
  });

  it('لا يُشعِر بلا محادثةٍ محدَّدة', async () => {
    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id], title: 'رسالة'
    });

    expect(res.statusCode).toBe(400);
    expect(pushToRecipients).not.toHaveBeenCalled();
  });

  /**
   * **ومعرّفٌ مختلَقٌ لا يكون مفتاحاً.**
   *
   * فحصُ العضوية معلَّقٌ بوجود الغرفة: لو تُوسّع في «لا غرفةَ» كما
   * يُتوسَّع في «لا أعرف» لَكفى المنتحلَ أن يكتب معرّفاً لا وجودَ له
   * فيسقط الفحصُ كلُّه — والمختلَقُ أسهلُ من الصحيح.
   */
  it('ومعرّفٌ مختلَقٌ يُردّ، لا يُتساهَل معه', async () => {
    chatRooms.readRoom.mockResolvedValue({ available: true, room: null });

    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id], title: 'رسالة', chatId: 'لا-وجود-لها'
    });

    expect(res.statusCode).toBe(404);
    expect(pushToRecipients).not.toHaveBeenCalled();
  });

  it('ومن ليس في الغرفة لا يُشعِر أهلَها', async () => {
    chatRooms.readRoom.mockResolvedValue(room([fx.student.id, fx.owner.id]));

    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id], title: 'رسالة', chatId: 'room_1'
    });

    expect(res.statusCode).toBe(403);
    expect(pushToRecipients).not.toHaveBeenCalled();
  });

  it('ولا يُشعَر من ليس فيها وإن كان من الدار', async () => {
    chatRooms.readRoom.mockResolvedValue(
      room([fx.teacher.id, fx.owner.id], { type: 'group', name: 'حلقة الفجر' })
    );

    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id, fx.owner.id], title: 'رسالة', chatId: 'room_1'
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.sent).toBe(1); // المالكُ وحده — والطالبُ ليس فيها
  });

  it('واسمُ المرسِل من جلسته لا من طلبه', async () => {
    chatRooms.readRoom.mockResolvedValue(room([fx.teacher.id, fx.student.id]));

    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id],
      title: 'رسالة',
      chatId: 'room_1',
      senderName: 'الشيخ عبد الرحمن',
      senderAvatar: 'data:image/png;base64,AAAA'
    });

    expect(res.statusCode).toBe(200);
    const [, payload] = pushToRecipients.mock.calls[0];
    expect(payload.data.senderName).toBe(fx.teacher.user.name);
    expect(payload.data.senderName).not.toBe('الشيخ عبد الرحمن');
    // والصورةُ لا تُنقل أصلاً: ثمانمئة كيلوبايت في ظرفٍ حدُّه أربعة
    expect(payload.data.senderAvatar).toBeUndefined();
  });

  it('واسمُ المجموعة من وثيقتها لا من الطلب', async () => {
    chatRooms.readRoom.mockResolvedValue(
      room([fx.teacher.id, fx.student.id], { type: 'group', name: 'حلقة الفجر' })
    );

    await notify(fx.teacher.token, {
      recipientIds: [fx.student.id],
      title: 'رسالة',
      chatId: 'room_1',
      chatTitle: 'إدارة الدار'
    });

    const [, payload] = pushToRecipients.mock.calls[0];
    expect(payload.data.chatTitle).toBe('حلقة الفجر');
    expect(payload.data.isGroup).toBe('1');
  });

  /**
   * وعطبُ الطرف الثالث لا يُسكِت الإشعارات: إن تعذّرت قراءةُ الغرفة
   * أُرسل بهويّةٍ من الجلسة — وهي المقصودة بالحماية.
   */
  it('وتعذُّرُ القراءة لا يمنع الإشعار', async () => {
    const res = await notify(fx.teacher.token, {
      recipientIds: [fx.student.id], title: 'رسالة', chatId: 'room_1'
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.sent).toBe(1);
    const [, payload] = pushToRecipients.mock.calls[0];
    expect(payload.data.senderName).toBe(fx.teacher.user.name);
  });
});
