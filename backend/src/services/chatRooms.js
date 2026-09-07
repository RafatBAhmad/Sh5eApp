const Group = require('../models/Group');
const Institute = require('../models/Institute');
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

/** FieldValue.delete() — تُقرأ عند الحاجة فقط لأن firebase-admin قد لا تُهيّأ */
const deleteField = () => require('firebase-admin').firestore.FieldValue.delete();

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
  // false تعني «لم تُهيّأ Firebase» — يميّزها المُنادي عن نجاح صامت
  if (!firestore) return false;
  if (!groupId) return false;

  try {
    const group = await Group.findById(groupId)
      .populate('teacher', 'name')
      .lean();
    if (!group) return false;

    // كل المنتسبين للحلقة (الطالب قد يكون في أكثر من حلقة، وقد ينتسب
    // شيخٌ لحلقة غيره طالباً) — عدا شيخها فله دوره الخاص أدناه
    const [students, owners] = await Promise.all([
      User.find(User.inGroupQuery(group.institute, group._id))
        .select('name').lean(),
      // مالك الدار عضو في كل حلقاتها ولو لم يكن شيخها ولا طالباً فيها —
      // خصيصةٌ له وحده دون المشرف، فالدار داره.
      User.find(User.memberQuery(group.institute, 'super_admin'))
        .select('name').lean()
    ]);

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
    for (const o of owners) {
      const id = o._id.toString();
      memberNames[id] = o.name || '';
      // لا نطمس دوره إن كان شيخ الحلقة أو منتسباً إليها طالباً
      memberRoles[id] = memberRoles[id] || 'super_admin';
    }

    const members = Object.keys(memberNames);
    if (members.length === 0) return false;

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
      // صورة الحلقة تصير صورة محادثتها، لكنها **لا تُخزَّن هنا**: الصورة
      // Data URI بمئات الكيلوبايتات، ووثيقة الغرفة تُبثّ كاملةً لكل عضو
      // مع كل رسالة جديدة. يجلبها التطبيق مرةً من /chat/room-images.
      // مسؤولو المحادثة: شيخ الحلقة ومالك الدار — فيكتب المالك فيها
      // ولو فُعّل «كتم الجميع»
      admins: [
        ...(group.teacher ? [group.teacher._id.toString()] : []),
        ...owners.map((o) => o._id.toString())
      ].filter((id, i, all) => all.indexOf(id) === i)
    };

    if (!snap.exists) {
      await ref.set({
        ...payload,
        mutedMembers: [],
        readOnly: false,
        // بلا رسائل بعد: لحظة الإنشاء هنا كانت تجعل الغرفة «غير مقروءة»
        // عند كل عضو، فتظهر شارة لا تقابلها رسالة
        lastMessage: null,
        lastMessageAt: null
      });
      logger.info(`Circle chat created for group ${group._id}`);
      return true;
    }

    // نُبقي الكتم والوضع والرسالة الأخيرة كما ضبطها المشرف.
    // ونمحو أي صورة كُتبت في الوثيقة: صور الحلقات تُخدَم من
    // /chat/room-images، وصورةٌ هنا تُثقل بثّ الوثيقة على كل عضو.
    await ref.update({ ...payload, image: deleteField() });
    return true;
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


/**
 * غرفة الدار العامة: كل أعضاء الدار فيها، ومن ينضم يُضاف تلقائياً.
 *
 * تُدار على الخادم لا على العميل: العميل لا يملك قائمة أعضاء الدار
 * الموثوقة، وترك تكوينها له يعني أن تعتمد عضوية غرفة يراها الجميع على
 * ما يرسله جهاز أحدهم.
 *
 * تُنشأ بوضع «الإعلانات فقط» كي لا تتحوّل محادثة الدار كلها إلى مساحة
 * مفتوحة؛ ويستطيع مالك الدار تعطيل الوضع من إعدادات الغرفة.
 */
async function syncGeneralRoom(instituteId) {
  const firestore = db();
  // false تعني «لم تُنشأ» — يميّزها المُنادي عن نجاح صامت فلا يسلّم العميل
  // معرّف غرفة لا وجود لها
  if (!firestore || !instituteId) return false;

  try {
    const institute = await Institute.findById(instituteId).select('name').lean();
    if (!institute) return false;

    const members = await User.find(User.memberQuery(instituteId))
      .select('name')
      .lean();
    if (members.length === 0) return false;

    const memberNames = {};
    for (const m of members) memberNames[m._id.toString()] = m.name || '';

    // «كتم الجميع» في الغرفة العامة مفعّل افتراضاً، ولا يكتب إلا مشرفو
    // الغرفة — فلا بد أن تكون إدارة الدار كلها منهم، وإلا عجز المشرف عن
    // نشر أي إعلان في محادثة الدار
    const managers = await User.find(
      User.memberQuery(instituteId, ['super_admin', 'admin'])
    ).select('_id').lean();

    const ref = firestore
      .collection('chats')
      .doc(`general_${instituteId.toString()}`);
    const snap = await ref.get();

    const payload = {
      type: 'general',
      name: `محادثة ${institute.name} العامة`,
      instituteId: instituteId.toString(),
      members: Object.keys(memberNames),
      memberNames,
      // شعار الدار صورةً لهذه المحادثة — يُجلب من /chat/room-images لا من
      // الوثيقة نفسها (انظر التعليق في syncCircleRoom)
      admins: managers.map((m) => m._id.toString())
    };

    if (!snap.exists) {
      await ref.set({
        ...payload,
        mutedMembers: [],
        readOnly: true,
        lastMessage: null,
        lastMessageAt: null
      });
      logger.info(`General chat created for institute ${instituteId}`);
      return true;
    }
    // نُبقي الكتم والوضع والرسالة الأخيرة كما ضبطها المالك (وانظر
    // syncCircleRoom في شأن محو الصورة)
    await ref.update({ ...payload, image: deleteField() });
    return true;
  } catch (error) {
    logger.error('syncGeneralRoom failed', {
      instituteId: String(instituteId),
      error: error.message
    });
    return false;
  }
}

function syncGeneralRoomAsync(instituteId) {
  syncGeneralRoom(instituteId).catch(() => {});
}

/**
 * إنشاء مجموعة مخصّصة بأعضاء تحقّق منهم الخادم.
 *
 * كانت تُنشأ من التطبيق مباشرةً في Firestore بقائمة أعضاء يرسلها الجهاز،
 * والقواعد لا تفحص إلا دور المُنشئ — فأي عضو يملك صلاحية إنشاء مجموعة
 * يستطيع أن يضع فيها من شاء، ومن يُوضع فيها يراها ويكتب فيها. الآن
 * الخادم هو من يكتبها، ولا يقبل إلا من يجوز للمُنشئ مراسلتهم.
 *
 * @returns {Promise<{id: string}>}
 */
async function createCustomRoom({ creator, name, memberIds, allowedIds }) {
  // التحقق من الصلاحية قبل البنية التحتية: من هو خارج النطاق يُرفض دائماً،
  // لا أن يعتمد رفضه على كون Firebase مُهيّأة
  const allowed = new Set(allowedIds.map((id) => id.toString()));
  const wanted = [...new Set((memberIds || []).map((id) => id.toString()))]
    .filter((id) => id !== creator._id.toString());
  const rejected = wanted.filter((id) => !allowed.has(id));
  if (rejected.length) {
    const error = new Error('MEMBERS_OUT_OF_SCOPE');
    error.rejected = rejected;
    throw error;
  }
  if (wanted.length === 0) throw new Error('NO_MEMBERS');

  const firestore = db();
  if (!firestore) throw new Error('FIREBASE_NOT_CONFIGURED');

  const users = await User.find({ _id: { $in: wanted } }).select('name').lean();
  const memberNames = { [creator._id.toString()]: creator.name || '' };
  for (const u of users) memberNames[u._id.toString()] = u.name || '';

  const ref = await firestore.collection('chats').add({
    type: 'custom',
    name: String(name).trim(),
    instituteId: creator.institute.toString(),
    members: Object.keys(memberNames),
    memberNames,
    admins: [creator._id.toString()],
    createdBy: creator._id.toString(),
    mutedMembers: [],
    readOnly: false,
    lastMessage: null,
    lastMessageAt: null
  });

  return { id: ref.id };
}


/**
 * تعديل أعضاء مجموعة مخصّصة: ضمّ أو إخراج.
 *
 * يجريه الخادم كما الإنشاء، فلا يكتب الجهاز قائمة أعضاء بنفسه. ولا يُضمّ
 * إلا من يجوز للطالب... أي للمُنفِّذ مراسلته أصلاً.
 *
 * @param {'add'|'remove'} action
 * @returns {Promise<{members: string[]}>}
 */
async function editRoomMembers({ chatId, actor, action, userIds, allowedIds }) {
  const firestore = db();
  if (!firestore) throw new Error('FIREBASE_NOT_CONFIGURED');

  const ref = firestore.collection('chats').doc(chatId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('ROOM_NOT_FOUND');

  const room = snap.data();
  if (room.instituteId !== actor.institute.toString()) {
    throw new Error('ROOM_NOT_FOUND');
  }
  // غرف الحلقات تتبع الحلقة نفسها: تُدار من شاشة الحلقة لا من المحادثة،
  // وإلا اختلف أعضاء الغرفة عن أعضاء الحلقة
  if (room.type !== 'custom') throw new Error('ROOM_NOT_EDITABLE');

  const isManager = ['super_admin', 'admin'].includes(actor.role);
  const isRoomAdmin = (room.admins || []).includes(actor._id.toString());
  if (!isManager && !isRoomAdmin) throw new Error('NOT_ALLOWED');

  const targets = [...new Set((userIds || []).map((id) => id.toString()))];
  if (targets.length === 0) throw new Error('NO_MEMBERS');

  // كتابة ذرّية بـ arrayUnion/arrayRemove: قراءة القائمة ثم استبدالها
  // كاملةً تُضيع تعديل من سبقنا إن جرى الطلبان معاً
  const { FieldValue } = require('firebase-admin').firestore;

  if (action === 'add') {
    const allowed = new Set(allowedIds.map((id) => id.toString()));
    const rejected = targets.filter((id) => !allowed.has(id));
    if (rejected.length) {
      const error = new Error('MEMBERS_OUT_OF_SCOPE');
      error.rejected = rejected;
      throw error;
    }
    const users = await User.find({ _id: { $in: targets } }).select('name').lean();
    const update = { members: FieldValue.arrayUnion(...users.map((u) => u._id.toString())) };
    for (const u of users) update[`memberNames.${u._id}`] = u.name || '';
    await ref.update(update);
    return { members: [...new Set([...(room.members || []), ...targets])] };
  }

  // لا يُخرَج منشئ الغرفة — وإلا بقيت بلا مسؤول
  if (targets.some((id) => (room.admins || []).includes(id))) {
    throw new Error('CANNOT_REMOVE_ADMIN');
  }
  const remaining = (room.members || []).filter((id) => !targets.includes(id));
  if (remaining.length === 0) throw new Error('NO_MEMBERS');

  const update = { members: FieldValue.arrayRemove(...targets) };
  for (const id of targets) update[`memberNames.${id}`] = FieldValue.delete();
  await ref.update(update);
  return { members: remaining };
}

/**
 * وثيقةُ غرفةٍ كما هي في Firestore.
 *
 * وبها يُتحقَّق في الخادم ممّا لا يُؤخَذ من العميل: أعضاءُ الغرفة
 * واسمُها ونوعُها. والغرفُ في Firestore لا في المستودع، فلولا هذه لَما
 * كان للخادم سبيلٌ إلى معرفة من في الغرفة.
 *
 * **و«لم أستطع أن أعرف» غيرُ «لا غرفةَ بهذا المعرّف».** وكانت الدالّةُ
 * تردّ `null` للحالين معاً، والمتحكّمُ يتخطّى الفحصَ عند `null` —
 * فمعرّفٌ مختلَقٌ لا وجودَ له يُلغي فحصَ العضوية كلَّه: يُشعِر صاحبُه من
 * شاء من أهل الدار بلا أن يكون معهم في غرفة.
 *
 * فيُفرَّق بينهما:
 *   { available: false }            — تعذّر التحقّق (Firebase غير مهيّأ
 *                                     أو عطبٌ) فيُتساهَل ولا يُحرَم الناسُ
 *                                     إشعاراتِهم لعطبٍ في طرفٍ ثالث.
 *   { available: true, room: null } — لا غرفةَ بهذا المعرّف، فيُردّ.
 *   { available: true, room }       — تُفرَض العضوية.
 *
 * @returns {Promise<{available: boolean, room: object|null}>}
 */
async function readRoom(chatId) {
  const firestore = db();
  if (!firestore) return { available: false, room: null };
  if (!chatId) return { available: true, room: null };
  try {
    const snap = await firestore.collection('chats').doc(String(chatId)).get();
    if (!snap.exists) return { available: true, room: null };
    const d = snap.data() || {};
    return {
      available: true,
      room: {
        id: String(chatId),
        type: String(d.type || ''),
        name: String(d.name || ''),
        members: Array.isArray(d.members) ? d.members.map(String) : []
      }
    };
  } catch (_) {
    return { available: false, room: null };
  }
}

module.exports = {
  readRoom,
  editRoomMembers,
  syncCircleRoom,
  syncCircleRoomAsync,
  deleteCircleRoom,
  roomId,
  syncGeneralRoom,
  syncGeneralRoomAsync,
  createCustomRoom
};
