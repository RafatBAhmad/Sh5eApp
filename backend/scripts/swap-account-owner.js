#!/usr/bin/env node
/**
 * **قلبُ المالك والملفّ الفرعيّ.**
 *
 * الحسابُ في هذا التطبيق رقمٌ واحد، تحته مالكٌ وملفّاتٌ فرعيّة. ومن
 * دخل بالرقم وقع على **المالك**.
 *
 * ووقعت هذه: أبٌ أنشأ لابنه حساباً **من هاتفه هو**، ثمّ أنشأ لنفسه
 * ملفّاً فرعيّاً داخل حساب ابنه. فصار الرقمُ رقمَ الأب والحسابُ حسابَ
 * الابن — فكلّما دخل الأبُ برقمه وقع على ملفّ ابنه، فرأى طالباً واحداً
 * وظنّ بقيّة أبنائه ضاعوا.
 *
 * وهذا السكربتُ يردّ الأمرَ إلى نصابه: **الرقمُ ينتقل إلى صاحبه**،
 * فيصير الأبُ مالكَ الحساب وابنُه ملفّاً فرعيّاً تحته. فيقع الأبُ على
 * ملفّه من أوّل دخولٍ بلا تبديل.
 *
 *   node scripts/swap-account-owner.js --phone 568096002 --dry-run
 *   node scripts/swap-account-owner.js --phone 568096002
 *   node scripts/swap-account-owner.js --phone 568096002 --pick 2
 *
 * و`--dry-run` أوّلاً دائماً: يطبع الخطّة ولا يكتب حرفاً.
 *
 * **ويُطالَب الجميعُ بدخولٍ جديد بعده.** فرموزُ التجديد مربوطةٌ
 * بالمستخدم الذي أصدرها، وقد انقلبت الأدوار — فتُلغى كلُّها عمداً.
 */

const mongoose = require('mongoose');
require('dotenv').config();

const User = require('../src/models/User');
const RefreshToken = require('../src/models/RefreshToken');

const argOf = (name) => {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : null;
};

const label = (u) => `${u.name || u._id}  (${u.phoneNumber || 'بلا رقم'})`;

async function main() {
  const dry = process.argv.includes('--dry-run');
  const phone = argOf('phone');
  const pick = parseInt(argOf('pick') || '1', 10);

  if (!phone) {
    console.error('✗ لا بدّ من --phone <أرقام رقم الحساب>');
    process.exit(1);
  }
  if (!process.env.MONGODB_URI) {
    console.error('✗ MONGODB_URI غير مضبوط');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const digits = phone.replace(/\D/g, '');
  // و`+password` لازمٌ: الحقلُ `select:false` فلا يأتي بغير طلب
  const owner = await User.findOne({ phoneNumber: new RegExp(`${digits}$`) })
    .select('+password name phoneNumber isPhoneVerified accountOwner fcmTokens')
    .lean();

  if (!owner) {
    console.error(`✗ لا حسابَ برقمٍ ينتهي بـ${digits}`);
    await mongoose.disconnect();
    process.exit(1);
  }
  if (owner.accountOwner) {
    console.error(`✗ ${label(owner)} ملفٌّ فرعيٌّ لا مالك — ابدأ من رقم المالك`);
    await mongoose.disconnect();
    process.exit(1);
  }

  const subs = await User.find({ accountOwner: owner._id })
    .select('name phoneNumber isActive')
    .sort({ createdAt: 1 })
    .lean();

  console.log('');
  console.log(`المالكُ الآن : ${label(owner)}`);
  if (subs.length === 0) {
    console.error('✗ لا ملفَّ فرعيّاً تحته — فلا شيءَ يُقلَب');
    await mongoose.disconnect();
    process.exit(1);
  }
  console.log('الملفّاتُ تحته:');
  subs.forEach((s, i) => console.log(`   ${i + 1}) ${label(s)}${s.isActive === false ? '  — معطَّل' : ''}`));

  if (!Number.isInteger(pick) || pick < 1 || pick > subs.length) {
    console.error(`✗ --pick خارج المدى (١ إلى ${subs.length})`);
    await mongoose.disconnect();
    process.exit(1);
  }
  const next = subs[pick - 1];

  console.log('');
  console.log(`سيصير المالكُ : ${next.name}`);
  console.log(`ويصير فرعيّاً: ${owner.name}`);
  console.log(`والرقمُ ينتقل: ${owner.phoneNumber}`);
  if (subs.length > 1) {
    console.log(`وتنتقل ${subs.length - 1} ملفّاً أخرى لتصير تحت المالك الجديد.`);
  }
  console.log('وتُلغى رموزُ التجديد للطرفين — فيُطلَب دخولٌ جديد مرّةً واحدة.');

  if (dry) {
    console.log('');
    console.log('— تجربةٌ فقط (--dry-run): لم يُكتَب شيء.');
    await mongoose.disconnect();
    return;
  }

  console.log('');
  console.log('⚠ إن انقطع التنفيذُ في المنتصف فالرقمُ المنقول هو:');
  console.log(`   ${owner.phoneNumber}  →  يُضبَط يدوياً على ${next._id}`);
  console.log('');

  /**
   * **والكتابةُ بـ`updateOne` لا بـ`save` عمداً.**
   *
   * فـ`pre('save')` في النموذج يُعمّي كلمةَ السرّ متى رآها مُبدَّلة،
   * ونحن ننقل **التعميةَ نفسَها** لا كلمةً جديدة — فلو مرّت على
   * الحافظ لَعُمِّيت مرّةً ثانيةً، ولَما دخل صاحبُها بكلمته أبداً.
   */

  // ١) يُفرَّغ الرقمُ من القديم أوّلاً — الفهرسُ فريدٌ فلا يحمله اثنان
  await User.updateOne(
    { _id: owner._id },
    { $unset: { phoneNumber: '', password: '' } }
  );

  // ٢) ثمّ يُكتب على الجديد، ومعه ما يخصّ الحساب لا الشخص
  await User.updateOne(
    { _id: next._id },
    {
      $set: {
        phoneNumber: owner.phoneNumber,
        isPhoneVerified: true,
        accountOwner: null,
        ...(owner.password ? { password: owner.password } : {}),
        ...(owner.fcmTokens?.length ? { fcmTokens: owner.fcmTokens } : {})
      }
    }
  );

  // ٣) والقديمُ يصير فرعيّاً تحته، وأجهزتُه تتبع المالكَ الجديد
  await User.updateOne(
    { _id: owner._id },
    { $set: { accountOwner: next._id, isPhoneVerified: true, fcmTokens: [] } }
  );

  // ٤) وبقيّةُ الإخوة ينتقلون تحت المالك الجديد
  const moved = await User.updateMany(
    { accountOwner: owner._id, _id: { $ne: next._id } },
    { $set: { accountOwner: next._id } }
  );

  // ٥) والرموزُ تُلغى: أُصدرت لمالكٍ لم يعد مالكاً
  const revoked = await RefreshToken.deleteMany({
    user: { $in: [owner._id, next._id] }
  });

  console.log(`✓ انتقل الرقمُ إلى ${next.name}`);
  console.log(`✓ وصار ${owner.name} ملفّاً فرعيّاً تحته`);
  if (moved.modifiedCount) console.log(`✓ ونُقل ${moved.modifiedCount} ملفّاً آخر`);
  console.log(`✓ وأُلغي ${revoked.deletedCount} رمزَ تجديد — يلزم دخولٌ جديد`);

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('✗ تعذّر القلب:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
