#!/usr/bin/env node
/**
 * **لِمَ لا يرى وليُّ الأمر كلَّ أبنائه؟**
 *
 * الشاشةُ تسأل `/reports/children/:parentId`، والمناولُ يُصفّي هكذا:
 *
 *   { parentId, memberships: { $elemMatch: {
 *       institute: <دارُ الوليّ النشطة>, role: 'student' } },
 *     isActive: true }
 *
 * فيسقط الابنُ من القائمة لأحد أربعة، ولا يُقال أيُّها:
 *
 *   ١) ليس مربوطاً بهذا الحساب أصلاً (`parentId` يشير إلى حسابٍ آخر —
 *      وهذا يقع حين يكون للوليّ حسابان: رقمان، أو حسابٌ أنشأته الدارُ
 *      وآخرُ سجّله هو).
 *   ٢) ليس عضواً في **دار وليّه النشطة** — هو في دارٍ أخرى، أو في فرعٍ
 *      آخر. والوليُّ قد يكون عضواً في أكثر من دار، والمعروضُ أبناءُ
 *      داره النشطة وحدَها.
 *   ٣) دورُه في تلك الدار ليس `student`.
 *   ٤) حسابُه `isActive: false`.
 *
 * وهذا السكربتُ يقول أيُّها، لكلِّ ابنٍ على حدة. **ولا يكتب شيئاً.**
 *
 * الاستعمال:
 *
 *   node backend/scripts/diagnose-parent-children.js --phone 0599123456
 *   node backend/scripts/diagnose-parent-children.js --name "أبو محمد"
 *   node backend/scripts/diagnose-parent-children.js            # كلُّ وليٍّ له ابنٌ مخفيّ
 */

const mongoose = require('mongoose');
require('dotenv').config();

const User = require('../src/models/User');
const Institute = require('../src/models/Institute');

const argOf = (name) => {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : null;
};

/** لماذا يَظهر هذا الابنُ أو لا — بالقاعدة التي يُطبّقها المناولُ نفسُه */
const verdictFor = (child, parentInstituteId, nameOf) => {
  if (!child.isActive) return { ok: false, why: 'حسابُه معطَّل (isActive=false)' };
  if (!parentInstituteId) return { ok: false, why: 'وليُّه بلا دارٍ نشطة' };

  const pid = parentInstituteId.toString();
  const here = (child.memberships || [])
    .filter((m) => m.institute && m.institute.toString() === pid);

  if (here.length === 0) {
    const where = (child.memberships || [])
      .map((m) => `${nameOf(m.institute)}:${m.role}`)
      .join('، ') || 'لا عضويةَ له في أيّ دار';
    return { ok: false, why: `ليس عضواً في دار وليّه النشطة — هو في ${where}` };
  }

  if (!here.some((m) => m.role === 'student')) {
    return {
      ok: false,
      why: `عضوٌ في الدار لكنّ دورَه ${here.map((m) => m.role).join('/')} لا student`
    };
  }

  return { ok: true, why: 'ظاهر' };
};

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('✗ MONGODB_URI غير مضبوط');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);

  const institutes = await Institute.find({}).select('name').lean();
  const instName = new Map(institutes.map((i) => [i._id.toString(), i.name]));
  const nameOf = (id) => (id ? (instName.get(id.toString()) || id.toString()) : '—');

  const phone = argOf('phone');
  const name = argOf('name');

  let parents;
  if (phone || name) {
    const q = phone
      ? { phoneNumber: new RegExp(`${phone.replace(/\D/g, '')}$`) }
      : { name: new RegExp(name, 'i') };
    parents = await User.find(q)
      .select('name phoneNumber institute memberships isActive')
      .lean();
    if (parents.length === 0) {
      console.log('لا حسابَ بهذا الوصف.');
      await mongoose.disconnect();
      return;
    }
  } else {
    // كلُّ من يشير إليه `parentId` من أحد
    const ids = await User.distinct('parentId', { parentId: { $ne: null } });
    parents = await User.find({ _id: { $in: ids } })
      .select('name phoneNumber institute memberships isActive')
      .lean();
  }

  const reasons = new Map();
  let withHidden = 0;

  for (const p of parents) {
    const children = await User.find({ parentId: p._id })
      .select('name isActive memberships')
      .lean();
    if (children.length === 0) continue;

    const rows = children.map((c) => ({ c, v: verdictFor(c, p.institute, nameOf) }));
    const hidden = rows.filter((r) => !r.v.ok);

    // بلا وسيطٍ لا يُطبع إلّا من له مخفيّ — وإلّا غرق السجلُّ
    if (!phone && !name && hidden.length === 0) continue;
    if (hidden.length > 0) withHidden += 1;

    console.log('');
    console.log(`▸ ${p.name || p._id}  (${p.phoneNumber || '—'})`);
    console.log(`   دارُه النشطة: ${nameOf(p.institute)}`);
    if ((p.memberships || []).length > 1) {
      console.log(`   وهو عضوٌ في: ${p.memberships.map((m) => `${nameOf(m.institute)}:${m.role}`).join('، ')}`);
    }
    console.log(`   أبناؤه المربوطون: ${children.length} — يَظهر منهم ${rows.length - hidden.length}`);
    for (const { c, v } of rows) {
      console.log(`     ${v.ok ? '✓' : '✗'} ${c.name || c._id}  ${v.ok ? '' : `— ${v.why}`}`);
      if (!v.ok) {
        const key = v.why.split('—')[0].trim();
        reasons.set(key, (reasons.get(key) || 0) + 1);
      }
    }
  }

  console.log('');
  console.log('──────── الخلاصة ────────');
  if (reasons.size === 0) {
    console.log('لا ابنَ مخفيّاً بهذه القاعدة.');
    console.log('');
    console.log('فإن كان الوليُّ لا يرى ابناً تظنّه مربوطاً به، فالسببُ');
    console.log('الأوّل: الربطُ نفسُه. ابحث عن الابن بـ --name وانظر هل');
    console.log('`parentId` عنده يشير إلى حسابٍ آخر لوليّ الأمر (رقمان،');
    console.log('أو حسابٌ أنشأته الدارُ وآخرُ سجّله هو).');
  } else {
    console.log(`أولياءُ أمرٍ لهم ابنٌ مخفيٌّ فأكثر: ${withHidden}`);
    for (const [why, n] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${n}×  ${why}`);
    }
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('✗ تعذّر الفحص:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
