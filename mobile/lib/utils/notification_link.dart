/// وجهة الإشعار داخل التطبيق.
///
/// الخادم يرفق `deepLink` بكل إشعار جديد، لكن الإشعارات المخزَّنة قبل ذلك
/// لا تحمل إلا مفتاحها الخاص (certificateId، competitionId، orderId ...).
/// نشتقّ الوجهة من الاثنين معاً هنا، ويستعملها مسارا الضغط كلاهما: قائمة
/// الإشعارات داخل التطبيق، وإشعار النظام الذي يفتح التطبيق — فلا يفترقان.
String? notificationDestination(Map<String, dynamic> data) {
  final deepLink = data['deepLink']?.toString();
  if (deepLink != null && deepLink.startsWith('/')) return deepLink;

  String? id(String key) {
    final v = data[key];
    if (v == null) return null;
    final s = v.toString();
    return s.isEmpty ? null : s;
  }

  final recitation = id('recitationId');
  if (recitation != null) return '/recitations/$recitation';

  if (id('certificateId') != null) return '/certificates';
  if (id('competitionId') != null) return '/competitions';
  // orderId وحده لا يكفي: يستلمه صاحب الدار ومالك المطبعة وشاشتاهما
  // مختلفتان، فالخادم يرفق deepLink صريحاً لكلٍّ منهما
  if (id('pressId') != null) return '/press';

  final student = id('studentId');
  if (student != null) return '/reports/student/$student';

  final group = id('groupId');
  if (group != null) return '/groups/$group';

  return null;
}
