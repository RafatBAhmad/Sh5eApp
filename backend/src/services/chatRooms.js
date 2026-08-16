const Group = require('../models/Group');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * مزامنة غرف محادثة الحلقات مع قاعدة البيانات.
 *
 * الغاية: أن تكون محادثة الحلقة **تلقائية** — تُنشأ مع الحلقة، ويدخلها كل
 * من يُسند إليها، ويخرج منها من يُخرَج، بلا أي زر يضغطه أحد.
 *
 * تُستدعى بعد كل تغيير في الحلقة أو في طلابها. كل العمليات "أفضل جهد":
 * إن لم تكن Firebase مُهيّأة أو تعذّرت الكتابة، لا يفشل الطلب الأصلي —
 * تبقى الحلقة صحيحة في قاعدة البيانات، وتُصحَّح الغرفة في المزامنة التالية.
 */

const roomId = (groupId) => `circle_${groupId}`;

const db = () => {
  try {
    const admin = require('../utils/firebaseAdmin').getAdmin();
    return admin ? admin.firestore() : null;
  } catch (_) {
    return null;
  }
};

/**
 * إنشاء/تحديث غرفة الحلقة: أعضاؤها شيخ الحلقة وطلابها، ومشرفها الشيخ.
 * @param {string|ObjectId} groupId
 */
async function syncCircleRoom(groupId) {
  const firestore = db();
  if (!firestore || !groupId) return;

  try {
    const group = await Group.findById(groupId)
      .populate('teacher', 'name')
      .lean();
    if (!group) return;

    // كل المنتسبين للحلقة (الطالب قد يكون في أكثر من حلقة، وقد ينتسب
    // شيخٌ لحلقة غيره طالباً) — عدا شيخها فله دوره الخاص أدناه
    const students = await User.find(
      User.inGroupQuery(group.institute, group._id)
    ).select('name').lean();

    const memberNames = {};
    const memberRoles = {};
    if (group.teacher) {
      memberNames[group.teacher._id.toString()] = group.teacher.name || '';
      memberRoles[group.teacher._id.toString()] = 'teacher';
    }
    for (const s of students) {
      memberNames[s._id.toString()] = s.name || '';
      memberRoles[s._id.toString()] = 'student';
    }

    const members = Object.keys(memberNames);
    if (members.length === 0) return;

    const ref = firestore.collection('chats').doc(roomId(group._id));
    const snap = await ref.get();

    const payload = {
      type: 'circle',
      name: `حلقة ${group.name}`,
      instituteId: group.institute.toString(),
      groupId: group._id.toString(),
      members,
      memberNames,
      memberRoles,
      // مسؤول المحادثة هو شيخ الحلقة
      admins: group.teacher ? [group.teacher._id.toString()] : []
    };

    if (!snap.exists) {
      await ref.set({
        ...payload,
        mutedMembers: [],
        readOnly: false,
        lastMessage: null,
        lastMessageAt: new Date()
      });
      logger.info(`Circle chat created for group ${group._id}`);
      return;
    }

    // نُبقي الكتم والوضع والرسالة الأخيرة كما ضبطها المشرف
    await ref.update(payload);
  } catch (error) {
    logger.error('syncCircleRoom failed', {
      groupId: String(groupId),
      error: error.message
    });
  }
}

/** حذف غرفة الحلقة ورسائلها (عند حذف الحلقة) */
async function deleteCircleRoom(groupId) {
  const firestore = db();
  if (!firestore || !groupId) return;

  try {
    const ref = firestore.collection('chats').doc(roomId(groupId));
    const msgs = await ref.collection('messages').listDocuments();
    for (let i = 0; i < msgs.length; i += 400) {
      const batch = firestore.batch();
      msgs.slice(i, i + 400).forEach((m) => batch.delete(m));
      await batch.commit();
    }
    await ref.delete();
    logger.info(`Circle chat deleted for group ${groupId}`);
  } catch (error) {
    logger.error('deleteCircleRoom failed', {
      groupId: String(groupId),
      error: error.message
    });
  }
}

/**
 * مزامنة في الخلفية — لا نُبطئ استجابة الطلب ولا نُفشله إن تعثّرت.
 */
function syncCircleRoomAsync(groupId) {
  syncCircleRoom(groupId).catch(() => {});
}

module.exports = { syncCircleRoom, syncCircleRoomAsync, deleteCircleRoom, roomId };
