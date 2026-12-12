#!/usr/bin/env node
/**
 * **ضبطُ المنطقة الزمنية للدور القائمة.**
 *
 * الافتراضُ في `zonedTime` كان `Asia/Riyadh`، ولا توقيتَ صيفيَّ لها.
 * وأكثرُ الدور في فلسطين، و`Asia/Hebron` تُبدّل. فمن نيسان إلى تشرين
 * كانت المنطقتان متطابقتين فلم يظهر شيء، ولمّا رجعت الساعةُ افترقتا
 * ساعةً — فصار تذكيرُ حلقةِ الثانية يُرسَل في الثانية عشرة.
 *
 * **وتبديلُ الافتراضِ في الشيفرة لا يُصلح دارًا قائمة**: `default` في
 * مونغوس يُطبَّق يومَ إنشاء السجلّ لا بعده، فالقيمةُ محفوظةٌ في السجلّ.
 * ومن أنشئت دارُه قبل إضافة الحقل لا قيمةَ عنده أصلاً فيأخذ الافتراضَ
 * الجديد من نفسه. فهذا السكربتُ للأُولى.
 *
 * **ولا يَمَسُّ دارًا ضُبطت منطقتُها قصدًا.** يُبدّل ما كان `Asia/Riyadh`
 * أو فارغًا وحدَه — فمن اختار منطقتَه من الشاشة لا يُنتزَع اختيارُه.
 *
 * الاستعمال:
 *
 *   node backend/scripts/set-institute-timezone.js --dry-run
 *   node backend/scripts/set-institute-timezone.js
 *   node backend/scripts/set-institute-timezone.js --to Asia/Amman
 *   node backend/scripts/set-institute-timezone.js --from Asia/Riyadh --to Asia/Gaza
 *
 * و`--dry-run` أوّلًا دائمًا: يطبع ما سيُبدَّل ولا يكتب حرفًا.
 */

const mongoose = require('mongoose');
require('dotenv').config();

const Institute = require('../src/models/Institute');
const { isKnownZone, zonedNow } = require('../src/utils/zonedTime');

/** وسيطٌ باسمه: `--to X` أو `--to=X` */
const argOf = (name, fallback) => {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--')) {
    return argv[i + 1];
  }
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
};

async function main() {
  const dry = process.argv.includes('--dry-run');
  const to = argOf('to', 'Asia/Hebron');
  const from = argOf('from', 'Asia/Riyadh');

  if (!isKnownZone(to)) {
    console.error(`✗ المنطقةُ المقصودة غير معروفة: ${to}`);
    console.error('  اكتبها بصيغة IANA مثل Asia/Hebron — لا إزاحةً ثابتة.');
    process.exit(1);
  }

  if (!process.env.MONGODB_URI) {
    console.error('✗ MONGODB_URI غير مضبوط');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);

  // الفارغُ والمعدومُ والقديم — ولا شيءَ سواها
  const filter = {
    $or: [
      { 'settings.timezone': from },
      { 'settings.timezone': { $exists: false } },
      { 'settings.timezone': null },
      { 'settings.timezone': '' }
    ]
  };

  const targets = await Institute.find(filter)
    .select('name settings.timezone')
    .lean();

  const now = new Date();
  console.log(`المنطقةُ المقصودة : ${to}  (الآن فيها ${zonedNow(now, to).ymd} — ${String(Math.floor(zonedNow(now, to).minutes / 60)).padStart(2, '0')}:${String(zonedNow(now, to).minutes % 60).padStart(2, '0')})`);
  console.log(`يُبدَّل ما كان    : ${from} أو فارغًا`);
  console.log(`الدورُ المطابقة   : ${targets.length}`);
  console.log('');

  for (const t of targets) {
    console.log(`  • ${t.name || t._id}  [${t.settings?.timezone || '—'}] ← ${to}`);
  }

  /**
   * **وتُسمَّى المتروكاتُ بمناطقها.**
   *
   * كان يُقال «وتُترَك ٢ دارًا ضُبطت منطقتُها قصدًا» ولا يُقال **ما
   * هي**. فمن شغّله ليطمئنّ على مواعيد داره خرج بعددٍ لا يدلّ على
   * شيء: أعلى `Asia/Hebron` هي أم على منطقةٍ أخرى تُزيح مواعيدَه
   * ساعةً؟ وهو السؤالُ كلُّه.
   *
   * فتُطبَع كلُّ واحدةٍ باسمها ومنطقتها **وساعتها الآن** — فيقابلها
   * صاحبُ الدار بساعة معصمه ويعرف في لحظة.
   */
  const others = await Institute.find({ _id: { $nin: targets.map((t) => t._id) } })
    .select('name settings.timezone')
    .lean();
  if (others.length > 0) {
    console.log('');
    console.log(`  وتُترَك ${others.length} دارًا منطقتُها مضبوطةٌ من قبل:`);
    for (const o of others) {
      const tz = o.settings?.timezone || '—';
      let clock = 'منطقةٌ لا يعرفها النظام ⚠';
      if (isKnownZone(tz)) {
        const z = zonedNow(now, tz);
        clock = `${String(Math.floor(z.minutes / 60)).padStart(2, '0')}:`
          + `${String(z.minutes % 60).padStart(2, '0')}  (${z.ymd})`;
      }
      console.log(`     • ${o.name || o._id}  ←  ${tz}   الساعةُ فيها الآن ${clock}`);
    }
    console.log('');
    console.log('  فإن خالفت ساعتُها ساعتَك فمنطقتُها خطأ، ويُبدَّلها:');
    console.log('     node scripts/set-institute-timezone.js --from <القديمة> --to <الصحيحة>');
  }

  if (dry) {
    console.log('');
    console.log('— تجربةٌ فقط (--dry-run): لم يُكتَب شيء.');
  } else if (targets.length > 0) {
    const res = await Institute.updateMany(filter, {
      $set: { 'settings.timezone': to }
    });
    console.log('');
    console.log(`✓ بُدِّلت ${res.modifiedCount} دار.`);
  } else {
    console.log('');
    console.log('— لا دارَ تحتاج تبديلًا.');
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('✗ تعذّر الترحيل:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
