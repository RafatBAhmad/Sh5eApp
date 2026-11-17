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
 * @returns {?string} 'invalid' | 'expired' | 'rejected' | 'closed'، وnull إن لم يُمنع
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

  /**
   * **والمرفوضةُ وحدَها تُمنَع، لا المنتظِرة.**
   *
   * كنتُ منعتُ `pending` أيضاً، فكسر ذلك مسارَ الدور المتعدّدة:
   * الدارُ تُنشَأ `pending` بالضرورة، فمن أنشأ داراً ثانيةً لم يستطع
   * أحدٌ أن ينضمّ إليها حتى تُوافِق الإدارة — وفحصُ `membership`
   * كشفه (٤٠٣ مكان ٢٠٠).
   *
   * **ولا يُكسَب بالمنع شيء**: `requireInstitute` يحجب الدارَ
   * المنتظِرةَ عن كلّ مسارٍ أصلاً، فالمنضمُّ إليها يدخل باباً
   * مسدوداً لا بابَ وصولٍ مفتوح. وكنتُ قلتُ ذلك عند التحقّق ثمّ
   * بنيتُ على خلافه — والفحصُ أصدقُ منّي.
   *
   * وتبقى **المرفوضة**: دارٌ رُدَّ طلبُها فلا تُستأنَف بضمّ أعضاء.
   * **والدارُ القديمةُ بلا قيمةٍ مقبولةٌ** — تساهُلُ `requireInstitute`
   * نفسُه، وبدونه تُقفل كلُّ دارٍ أُنشئت قبل باب الموافقة على أهلها.
   */
  if (institute.approvalStatus === 'rejected') return 'rejected';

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
  rejected: 'رُفض طلبُ هذه الدار من إدارة التطبيق — لا يمكن الانضمام إليها',
  closed: 'التسجيل في هذه الدار مغلق حالياً'
};

/** رمزُ الحالة الموافقُ للسبب */
const JOIN_STATUS = {
  invalid: 404,
  expired: 400,
  rejected: 403,
  closed: 403
};

module.exports = { joinRejection, JOIN_MESSAGES, JOIN_STATUS };
