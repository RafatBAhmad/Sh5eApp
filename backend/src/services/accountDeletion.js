const Institute = require('../models/Institute');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * حذف الحسابات والدور نهائياً — منطق مشترك بين:
 *  - حذف المستخدم لحسابه بنفسه من داخل التطبيق (متطلّب App Store 5.1.1(v))
 *  - المهمة المجدولة التي تُطهّر الدور بعد انقضاء مهلة الحذف (30 يوماً)
 *
 * كل العمليات "أفضل جهد": فشل تنظيف طرفي (Firestore مثلاً) لا يمنع حذف
 * الحساب من قاعدة البيانات، لأن المستخدم يجب أن يُحذف فعلياً لا أن يُعطَّل.
 */

/** النماذج التي تُحذف سجلّاتها كلها عند حذف دار (كلها تحمل حقل institute) */
const INSTITUTE_SCOPED = [
  'Recitation', 'Attendance', 'Behavior', 'Certificate',
  'Group', 'Notification', 'SessionCancellation',
  'NotificationCampaign', 'StudyPlan', 'PlanProgress', 'PrintOrder',
  // وسائط المحادثة: أثقل ما في القاعدة، ولو بقيت بعد حذف الدار لبقيت
  // إلى الأبد — لا دار تُنسب إليها ولا واجهة تصل إليها.
  'ChatMedia',
  // البلاغات: لا معنى لها بعد زوال الدار، وفيها نصوص رسائل أعضائها
  'ChatReport'
];

/** تحميل نموذج بأمان (بعض النماذج قد تُحذف/تُعاد تسميتها لاحقاً) */
const model = (name) => {
  try {
    return require(`../models/${name}`);
  } catch (_) {
    return null;
  }
};

/**
 * حذف دار نهائياً: سجلّاتها ثم عضويات أعضائها ثم الدار نفسها.
 * حسابات الأعضاء تبقى — يفقدون هذه الدار فقط ويمكنهم الانضمام لغيرها.
 */
async function purgeInstitute(instituteId) {
  const id = instituteId;
  for (const name of INSTITUTE_SCOPED) {
    const Model = model(name);
    if (!Model) continue;
    try {
      await Model.deleteMany({ institute: id });
    } catch (_) {
      // نموذج بلا حقل institute — نتجاهله
    }
  }

  // نزع عضوية الدار من كل المستخدمين (لا نحذف حساباتهم)
  await User.updateMany(
    { 'memberships.institute': id },
    { $pull: { memberships: { institute: id } } }
  );
  // تفريغ لقطة "الدار النشطة" لمن كانت هذه داره الحالية
  await User.updateMany(
    { institute: id },
    { $set: { institute: null, group: null, role: 'student' } }
  );

  await Institute.deleteOne({ _id: id });
  logger.warn(`Institute ${id} purged permanently`);
}

/**
 * إزالة أثر المستخدم من المحادثات (Firestore + Firebase Auth).
 * أفضل جهد: إن لم تكن Firebase مُهيّأة نتخطّى بصمت.
 */
async function purgeChatIdentity(uids) {
  let admin = null;
  try {
    admin = require('../utils/firebaseAdmin').getAdmin();
  } catch (_) {
    admin = null;
  }
  if (!admin) return;

  const FieldValue = require('firebase-admin').firestore.FieldValue;
  const db = admin.firestore();

  for (const uid of uids) {
    try {
      await db.collection('presence').doc(uid).delete();
    } catch (_) { /* لا حضور مسجَّل */ }

    try {
      const snap = await db
        .collection('chats')
        .where('members', 'array-contains', uid)
        .get();

      for (const doc of snap.docs) {
        const data = doc.data() || {};
        const others = (data.members || []).filter((m) => m !== uid);
        // المحادثة الثنائية أو الغرفة التي فرغت → تُحذف برسائلها
        if (data.type === 'private' || others.length === 0) {
          const msgs = await doc.ref.collection('messages').listDocuments();
          for (let i = 0; i < msgs.length; i += 400) {
            const batch = db.batch();
            msgs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
            await batch.commit();
          }
          await doc.ref.delete();
        } else {
          await doc.ref.update({
            members: others,
            admins: FieldValue.arrayRemove(uid),
            [`memberNames.${uid}`]: FieldValue.delete()
          });
        }
      }
    } catch (error) {
      logger.error('purgeChatIdentity: chats cleanup failed', {
        uid,
        error: error.message
      });
    }

    try {
      await admin.auth().deleteUser(uid);
    } catch (_) { /* لم يُنشأ له مستخدم في Firebase Auth بعد */ }
  }
}

/**
 * حذف حساب المستخدم نهائياً مع كل ملفاته الفرعية وبياناته.
 *
 * ما يُحذف:
 *  - كل ملفات الحساب (المالك + الملفات الفرعية) من قاعدة البيانات
 *  - أي دار يملكها الحساب، وكل بيانات تلك الدار
 *  - المطابع التي يملكها وطلبات طباعتها
 *  - سجلّاته الشخصية: التسميعات، الحضور، السلوك، الشهادات، الخطط، الإشعارات
 *  - جلساته (Refresh Tokens) ورموز التحقق ومحادثاته
 *
 * ما لا يُحذف: حسابات الأعضاء الآخرين — تُنزَع منهم عضوية الدار فقط.
 *
 * @param {string|ObjectId} ownerId معرّف مالك الحساب
 * @returns {Promise<{profiles:number, institutes:string[]}>}
 */
async function deleteAccount(ownerId) {
  const owner = await User.findById(ownerId).select('phoneNumber accountOwner');
  if (!owner) throw new Error('ACCOUNT_NOT_FOUND');
  // نعمل دائماً على مالك الحساب حتى لو استُدعي من ملف فرعي
  const rootId = owner.accountOwner || owner._id;

  const profiles = await User.find({
    $or: [{ _id: rootId }, { accountOwner: rootId }]
  }).select('_id phoneNumber memberships');
  const ids = profiles.map((p) => p._id);
  const idStrings = ids.map((i) => i.toString());

  // ===== ١) الدور المملوكة تُحذف بالكامل =====
  const owned = await Institute.find({ owner: { $in: ids } }).select('_id name');
  const purged = owned.map((i) => i.name);
  for (const inst of owned) {
    await purgeInstitute(inst._id);
  }
  // احتياط: عضوية super_admin لدار لم يُطابق حقل owner فيها
  const alreadyPurged = new Set(owned.map((i) => i._id.toString()));
  for (const p of profiles) {
    for (const m of p.memberships || []) {
      const key = m.institute?.toString();
      if (m.role === 'super_admin' && key && !alreadyPurged.has(key)) {
        alreadyPurged.add(key);
        const inst = await Institute.findById(key).select('name');
        if (inst) purged.push(inst.name);
        await purgeInstitute(key);
      }
    }
  }

  // ===== ٢) المطابع المملوكة وطلبات الطباعة =====
  const Press = model('Press');
  const PrintOrder = model('PrintOrder');
  if (Press) {
    const presses = await Press.find({ owner: { $in: ids } }).select('_id');
    const pressIds = presses.map((p) => p._id);
    if (pressIds.length) {
      if (PrintOrder) await PrintOrder.deleteMany({ press: { $in: pressIds } });
      await Institute.updateMany(
        { press: { $in: pressIds } },
        { $set: { press: null, pressLinkedAt: null } }
      );
      await Press.deleteMany({ _id: { $in: pressIds } });
    }
  }
  if (PrintOrder) await PrintOrder.deleteMany({ requestedBy: { $in: ids } });

  // ===== ٣) السجلّات الشخصية =====
  const Recitation = model('Recitation');
  // teacher حقل إلزامي فلا يمكن تفريغه — تُحذف جلسات الشيخ مع سجلّات الطالب
  if (Recitation) {
    await Recitation.deleteMany({
      $or: [{ student: { $in: ids } }, { teacher: { $in: ids } }]
    });
  }
  for (const name of ['Attendance', 'Behavior', 'Certificate']) {
    const Model = model(name);
    if (Model) await Model.deleteMany({ student: { $in: ids } });
  }

  const StudyPlan = model('StudyPlan');
  if (StudyPlan) {
    await StudyPlan.deleteMany({ student: { $in: ids } });
    await StudyPlan.updateMany(
      { createdBy: { $in: ids } },
      { $set: { createdBy: null } }
    );
  }

  // جدولُ الطالب يموت بموت حسابه: لا طالبَ له ولا واجهةَ تصل إليه،
  // وفيه مادّته وعلاماته — فبقاؤه احتفاظٌ ببيانات من طلب محوها
  const PlanProgress = model('PlanProgress');
  if (PlanProgress) {
    await PlanProgress.deleteMany({ student: { $in: ids } });
    await PlanProgress.updateMany(
      { createdBy: { $in: ids } },
      { $set: { createdBy: null } }
    );
  }

  // وسائط رفعها الحساب في دورٍ لا يملكها: الدار باقية والملفات ملكه،
  // فتُحذف معه. (وسائط داره المملوكة سبق حذفها في purgeInstitute.)
  const ChatMedia = model('ChatMedia');
  if (ChatMedia) await ChatMedia.deleteMany({ uploadedBy: { $in: ids } });

  // بلاغاته هو تُحذف. أما البلاغات عليه فتبقى للإدارة — لكن يُنزع
  // ارتباطها بحسابٍ لم يعد موجوداً، ويبقى الاسم المحفوظ فيها.
  const ChatReport = model('ChatReport');
  if (ChatReport) {
    await ChatReport.deleteMany({ reporter: { $in: ids } });
    await ChatReport.updateMany(
      { reportedUser: { $in: ids } },
      { $set: { reportedUser: null } }
    );
  }

  // ولا يبقى في قوائم حظر الآخرين معرّفٌ لحسابٍ محذوف
  await User.updateMany(
    { blockedUsers: { $in: ids } },
    { $pull: { blockedUsers: { $in: ids } } }
  );

  const Notification = model('Notification');
  if (Notification) {
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Notification.updateMany(
      { sender: { $in: ids } },
      { $unset: { sender: '' } }
    );
  }

  // ===== ٤) الحلقات التي يشرف عليها الحساب =====
  // teacher حقل إلزامي: نُسند الحلقة لمالك الدار، فإن تعذّر حذفناها.
  const Group = model('Group');
  if (Group) {
    const groups = await Group.find({ teacher: { $in: ids } })
      .select('_id institute');
    for (const g of groups) {
      const inst = await Institute.findById(g.institute).select('owner');
      const newOwner = inst?.owner;
      if (newOwner && !idStrings.includes(newOwner.toString())) {
        await Group.updateOne({ _id: g._id }, { $set: { teacher: newOwner } });
      } else {
        await Group.deleteOne({ _id: g._id });
        await User.updateMany(
          { 'memberships.groups': g._id },
          { $pull: { 'memberships.$[m].groups': g._id } },
          { arrayFilters: [{ 'm.groups': g._id }] }
        );
        await User.updateMany(
          { 'memberships.group': g._id },
          { $set: { 'memberships.$[m].group': null } },
          { arrayFilters: [{ 'm.group': g._id }] }
        );
        await User.updateMany({ group: g._id }, { $set: { group: null } });
      }
    }
  }

  // ===== ٥) الجلسات ورموز التحقق وروابط ولي الأمر =====
  const RefreshToken = model('RefreshToken');
  if (RefreshToken) await RefreshToken.deleteMany({ user: { $in: ids } });

  const OTP = model('OTP');
  if (OTP) {
    const phones = profiles.map((p) => p.phoneNumber).filter(Boolean);
    if (phones.length) await OTP.deleteMany({ phoneNumber: { $in: phones } });
  }

  await User.updateMany({ parentId: { $in: ids } }, { $set: { parentId: null } });
  await User.updateMany({ createdBy: { $in: ids } }, { $unset: { createdBy: '' } });

  // ===== ٦) المحادثات (أفضل جهد، خارج قاعدة البيانات) =====
  await purgeChatIdentity(idStrings);

  // ===== ٧) حذف كل ملفات الحساب =====
  await User.deleteMany({ _id: { $in: ids } });

  logger.warn(`Account ${rootId} deleted permanently`, {
    profiles: ids.length,
    institutes: purged.length
  });

  return { profiles: ids.length, institutes: purged };
}

module.exports = { deleteAccount, purgeInstitute, purgeChatIdentity };
