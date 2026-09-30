/// ثوابت التطبيق: الأدوار، التقديرات، حالات التسميع، أسماء الأجزاء

class AppConstants {
  AppConstants._();

  // ----- رموز الدول (فلسطين أولاً — الجمهور الأساسي) -----
  // +970 و+972 كلاهما مستخدم لأرقام الجوال الفلسطينية (شبكتان).
  static const List<String> countryCodes = [
    '+970', '+972', '+966', '+971', '+965', '+974', '+973', '+968', '+962', '+20', '+90', '+1'
  ];
  static const String defaultCountryCode = '+970';

  // ----- الأدوار -----
  static const Map<String, String> roleNames = {
    'super_admin': 'مدير الدار',
    'admin': 'مشرف',
    'teacher': 'شيخ',
    'student': 'طالب',
    'parent': 'ولي أمر',
  };

  // ----- التقديرات (تُخزَّن بالإنجليزية وتُعرض بالعربية) -----
  static const Map<String, String> gradeNames = {
    'excellent': 'ممتاز',
    'very_good': 'جيد جداً',
    'good': 'جيد',
    'acceptable': 'مقبول',
    'fail': 'ضعيف',
  };

  // ----- حالات التسميع -----
  static const Map<String, String> recitationStatusNames = {
    'scheduled': 'محجوز',
    'completed': 'مكتمل',
    'failed': 'راسب',
    'cancelled': 'ملغي',
    'rescheduled': 'معاد جدولته',
  };

  // ----- حالات الشهادة -----
  // **و`requested` لا تعني أنّها أُرسلت** — هي حالةُ كلِّ شهادةٍ تُصدَر،
  // ويعود إليها الطلبُ الملغى. وكان اسمُها «بانتظار الطباعة»، فقرأها
  // صاحبُ الدار «عند المطبعة تنتظر» وهي لم تُرسَل قطّ — فشكا أنّ
  // المطبعة لا يصلها شيء وعنده إحدى عشرة بهذا الوسم وعندها طلبٌ واحد.
  //
  // وخبرُ الإرسال يُقرأ من `printOrder` على البطاقة، لا من هذا الوسم.
  static const Map<String, String> certificateStatusNames = {
    'requested': 'لم تُطبع بعد',
    'in_printing': 'قيد الطباعة',
    'printed': 'تمت الطباعة',
    'delivered': 'تم التسليم',
  };

  // ----- حالات الحضور -----
  static const Map<String, String> attendanceStatusNames = {
    'present': 'حاضر',
    'absent': 'غائب',
    'late': 'متأخر',
    'excused': 'مستأذن',
  };

  // ----- أيام الأسبوع -----
  static const Map<String, String> dayNames = {
    'sunday': 'الأحد',
    'monday': 'الاثنين',
    'tuesday': 'الثلاثاء',
    'wednesday': 'الأربعاء',
    'thursday': 'الخميس',
    'friday': 'الجمعة',
    'saturday': 'السبت',
  };

  // ----- أسماء أجزاء القرآن -----
  static const Map<int, String> juzNames = {
    1: 'الجزء الأول (الم)',
    2: 'الجزء الثاني (سيقول)',
    3: 'الجزء الثالث (تلك الرسل)',
    4: 'الجزء الرابع (لن تنالوا)',
    5: 'الجزء الخامس (والمحصنات)',
    6: 'الجزء السادس (لا يحب الله)',
    7: 'الجزء السابع (وإذا سمعوا)',
    8: 'الجزء الثامن (ولو أننا)',
    9: 'الجزء التاسع (قال الملأ)',
    10: 'الجزء العاشر (واعلموا)',
    11: 'الجزء الحادي عشر (يعتذرون)',
    12: 'الجزء الثاني عشر (وما من دابة)',
    13: 'الجزء الثالث عشر (وما أبرئ)',
    14: 'الجزء الرابع عشر (ربما)',
    15: 'الجزء الخامس عشر (سبحان الذي)',
    16: 'الجزء السادس عشر (قال ألم)',
    17: 'الجزء السابع عشر (اقترب للناس)',
    18: 'الجزء الثامن عشر (قد أفلح)',
    19: 'الجزء التاسع عشر (وقال الذين)',
    20: 'الجزء العشرون (أمّن خلق)',
    21: 'الجزء الحادي والعشرون (اتل ما أوحي)',
    22: 'الجزء الثاني والعشرون (ومن يقنت)',
    23: 'الجزء الثالث والعشرون (وما لي)',
    24: 'الجزء الرابع والعشرون (فمن أظلم)',
    25: 'الجزء الخامس والعشرون (إليه يرد)',
    26: 'الجزء السادس والعشرون (حم)',
    27: 'الجزء السابع والعشرون (قال فما خطبكم)',
    28: 'الجزء الثامن والعشرون (قد سمع الله)',
    29: 'جزء تبارك',
    30: 'جزء عم',
  };

  static String roleName(String role) => roleNames[role] ?? role;
  static String gradeName(String? grade) => gradeNames[grade] ?? (grade ?? '');
  static String recitationStatusName(String status) =>
      recitationStatusNames[status] ?? status;
  static String certificateStatusName(String status) =>
      certificateStatusNames[status] ?? status;
}
