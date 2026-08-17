/**
 * التحقق من الاسم الرباعي بالعربية.
 *
 * سياسة الدور: يُسجَّل العضو باسمه الرباعي كاملاً وبالعربية — لا حروف
 * لاتينية ولا أرقام ولا رموز — كي تتطابق السجلات مع الشهادات الورقية
 * وكي لا يتكرر «محمد» في القوائم بلا تمييز.
 */

// الحروف العربية + التشكيل + المدّة والهمزات، والمسافة فاصلاً
const ARABIC_ONLY = /^[ء-غف-يٰٱً-ْ\s]+$/;

const MIN_PARTS = 4;

/** يوحّد المسافات ويحذف الزوائد */
const normalizeName = (value) =>
  String(value || '').replace(/\s+/g, ' ').trim();

/**
 * يتحقق من الاسم ويُعيد { ok, name, message }.
 * name هو الاسم بعد توحيد المسافات (يُخزَّن هو).
 */
const validateArabicFullName = (value) => {
  const name = normalizeName(value);

  if (!name) {
    return { ok: false, name, message: 'الاسم مطلوب' };
  }
  if (!ARABIC_ONLY.test(name)) {
    return {
      ok: false,
      name,
      message: 'اكتب الاسم بالعربية فقط — بلا حروف لاتينية أو أرقام'
    };
  }

  const parts = name.split(' ').filter(Boolean);
  if (parts.length < MIN_PARTS) {
    return {
      ok: false,
      name,
      message: 'أدخل الاسم الرباعي كاملاً (اسمك واسم أبيك وجدّك وعائلتك)'
    };
  }
  if (parts.some((p) => p.length < 2)) {
    return {
      ok: false,
      name,
      message: 'كل جزء من الاسم حرفان على الأقل'
    };
  }
  if (name.length > 80) {
    return { ok: false, name, message: 'الاسم طويل جداً' };
  }

  return { ok: true, name, message: null };
};

module.exports = { validateArabicFullName, normalizeName, MIN_PARTS };
