/**
 * متون جاهزة للمسابقات والأنشطة الخارجية.
 *
 * لكل متن وحدة قياس وعدد وحدات، فيصير تقدّم الطالب رقماً يُقاس ويُرتَّب
 * لا كلاماً عاماً: «أنجز 21 حديثاً من 42».
 */
const MATN_PRESETS = [
  { key: 'nawawi40', title: 'الأربعين النووية', unit: 'حديث', units: 42 },
  { key: 'jazariyyah', title: 'المقدمة الجزرية', unit: 'بيت', units: 107 },
  { key: 'tuhfat', title: 'تحفة الأطفال', unit: 'بيت', units: 61 },
  { key: 'baiquniyyah', title: 'المنظومة البيقونية', unit: 'بيت', units: 34 },
  { key: 'rahabiyyah', title: 'الرحبية في الفرائض', unit: 'بيت', units: 176 },
  { key: 'custom', title: 'متن مخصّص', unit: 'وحدة', units: null }
];

const findPreset = (key) => MATN_PRESETS.find((m) => m.key === key) || null;

module.exports = { MATN_PRESETS, findPreset };
