/**
 * **بابُ الانضمام إلى دار — في موضعٍ واحد.**
 *
 * كان الشرطُ مكتوباً مرّتين: في `joinInstitute` لمن له حسابٌ فيدخل
 * برمز، وفي `resolveInviteCode` لمن يُنشئ حسابَه والرمزُ معه. وافترقا:
 *
 *   - `joinInstitute` يفحص `allowStudentRegistration`
 *   - و`resolveInviteCode` **لا يفحصه**
 *
 * فمن أغلق التسجيلَ في داره منع القديمَ ولم يمنع الجديد: يُنشئ حساباً
 * بالرمز نفسِه فيدخل. **والإغلاقُ الذي يُتجاوَز أسوأُ من عدمه**، لأنّ
 * صاحبَ الدار يحسب بابَه مغلقاً.
 *
 * فجُمع الشرطُ ههنا، خالصاً بلا قاعدةٍ ولا طلب: يُمرَّر إليه وثيقةُ
 * الدار فيقول السبب — ويُنادى من الموضعين.
 */

/**
 * ما الذي يمنع الانضمامَ إلى هذه الدار؟
 *
 * @param {?object} institute وثيقةُ الدار (أو null إن لم تُوجد)
 * @returns {?string} 'invalid' | 'expired' | 'unapproved' | 'closed'، وnull إن لم يُمنع
 */
const joinRejection = (institute) => {
  if (!institute || institute.isActive === false) return 'invalid';

  // الرمزُ المنتهي يُفصَل عن غير الموجود: لصاحبه بابٌ يُقال له
  // («اطلب رمزاً جديداً») وللآخر لا باب
  if (typeof institute.isInviteCodeValid === 'function') {
    if (!institute.isInviteCodeValid()) return 'expired';
  } else if (
    !institute.inviteCodeExpiresAt ||
    new Date(institute.inviteCodeExpiresAt) <= new Date()
  ) {
    // وثيقةٌ `lean()` بلا توابع — يُحسَب الشرطُ ههنا بعينه
    return 'expired';
  }

  // **والدارُ القديمةُ بلا قيمةٍ مقبولةٌ** — وهو عينُ تساهُل
  // `requireInstitute`. ولو شُدِّد لَأُقفلت كلُّ دارٍ أُنشئت قبل
  // بابِ الموافقة على أهلها، وهم لم يُذنبوا.
  if (institute.approvalStatus && institute.approvalStatus !== 'approved') {
    return 'unapproved';
  }

  // `settings` له افتراضٌ في النموذج، ويُحتاط لوثيقةٍ ناقصة:
  // **والغيابُ لا يُقرأ إغلاقاً** فتُقفل دارٌ لم تُغلِق
  const settings = institute.settings || {};
  if (settings.allowStudentRegistration === false) return 'closed';

  return null;
};

/** ما يُقال لصاحب الطلب — ولا يُفشى منه ما لا يَعنيه */
const JOIN_MESSAGES = {
  invalid: 'رمز الدعوة غير صحيح',
  expired: 'انتهت صلاحية رمز الدعوة — اطلب من إدارة الدار رمزاً جديداً',
  unapproved: 'هذه الدار بانتظار موافقة إدارة التطبيق — لا يمكن الانضمام إليها بعد',
  closed: 'التسجيل في هذه الدار مغلق حالياً'
};

/** رمزُ الحالة الموافقُ للسبب */
const JOIN_STATUS = {
  invalid: 404,
  expired: 400,
  unapproved: 403,
  closed: 403
};

module.exports = { joinRejection, JOIN_MESSAGES, JOIN_STATUS };
