/**
 * تنسيق التواريخ العربية في نصوص الإشعارات.
 *
 * كان مكتوباً في متحكّم التسميع وحده، ثم احتاجه متحكّم الحضور — ونسخُه
 * يجعل تاريخ إشعارٍ يُكتب بصيغةٍ وتاريخَ إشعارٍ آخر بصيغةٍ سواها.
 *
 * وTimeZone: 'UTC' مقصودة: المواعيد تُخزَّن تواريخَ تقويميةً محضة
 * (normalizeScheduledDate)، فتحويلها بمنطقة الخادم يُنقص يوماً أو يزيده.
 */
const formatDateArabic = (date) =>
  new Date(date).toLocaleDateString('ar-SA-u-ca-gregory', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  });

module.exports = { formatDateArabic };
