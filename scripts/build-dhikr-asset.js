#!/usr/bin/env node
/**
 * توليدُ أصل الأذكار المرفق بالتطبيق من بذرة الخادم نفسها.
 *
 * ولمَ يُولَّد ولا يُكتب بيد؟ لأنهما نصٌّ واحد في موضعين: بذرةُ الخادم
 * وأصلُ التطبيق. ونسختان تُكتبان بيدٍ تفترقان — يُصحَّح شكلُ كلمةٍ في
 * إحداهما فيبقى الخطأ في الأخرى، فيقرأ من لا شبكةَ عنده غيرَ ما يقرأ
 * صاحبُه.
 *
 *   node scripts/build-dhikr-asset.js
 */

const fs = require('fs');
const path = require('path');

const seedPath = path.join(__dirname, '..', 'backend', 'src', 'data', 'dhikrSeed.js');
const outPath = path.join(__dirname, '..', 'mobile', 'assets', 'dhikr.json');

// eslint-disable-next-line import/no-dynamic-require
const { VERSION, categories, items } = require(seedPath);

const payload = {
  version: VERSION,
  generatedFrom: 'backend/src/data/dhikrSeed.js',
  categories: categories.map((c) => ({
    key: c.key,
    title: c.title,
    subtitle: c.subtitle || '',
    icon: c.icon || 'auto_awesome',
    // شكلُ القراءة: قائمةً أم صفحةً صفحة — وبدونه يُقرأ متنُ الحفظ
    // في الأصل المرفق قائمةً ويُقرأ من الخادم صفحات: اختلافٌ لا يُفهم
    layout: c.layout === 'page' ? 'page' : 'list',
    // ونثرٌ نصُّه أم نظم — به يُوسَّط الشعرُ ولا تُسوَّى أطرافُه
    kind: c.kind === 'verse' ? 'verse' : 'prose',
    order: c.order ?? 100,
    isActive: c.isActive !== false
  })),
  items: items.map((i) => ({
    key: i.key,
    category: i.category,
    title: i.title || '',
    text: i.text,
    repeat: i.repeat ?? 1,
    source: i.source || '',
    virtue: i.virtue || '',
    audioUrl: i.audioUrl || '',
    order: i.order ?? 100,
    isActive: i.isActive !== false
  }))
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

process.stdout.write(
  `أصل الأذكار: ${payload.categories.length} باباً و${payload.items.length} ذكراً `
  + `(نسخة ${VERSION}) → ${path.relative(process.cwd(), outPath)}\n`
);
