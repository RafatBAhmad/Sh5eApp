import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/router.dart';

/// المسارات المفتوحة للناس كافّة.
///
/// `isPublicRoute` سطرٌ واحد يقرّر: أيمرّ هذا المسار من فوق الحرّاس أم
/// يُردّ إلى شاشة الترحيب؟ وهو أخطرُ ما في الباب في الاتجاهين — إن ضاق
/// أُغلق البابُ على الناس وقد وُعدوا به مفتوحاً، وإن اتّسع سهواً نفذ منه
/// مسارٌ يقرأ بيانات أحد.
void main() {
  group('الأذكار مفتوحة', () {
    test('البابُ نفسُه', () {
      expect(isPublicRoute('/dhikr'), isTrue);
    });

    test('وأبوابُه الداخلية', () {
      expect(isPublicRoute('/dhikr/morning'), isTrue);
      expect(isPublicRoute('/dhikr/istikhara'), isTrue);
    });
  });

  group('وما سواها محروس', () {
    test('الجذرُ وشاشاتُ الدار', () {
      expect(isPublicRoute('/'), isFalse);
      expect(isPublicRoute('/welcome'), isFalse);
      expect(isPublicRoute('/chat/abc'), isFalse);
      expect(isPublicRoute('/study-plans'), isFalse);
      expect(isPublicRoute('/developer'), isFalse);
    });

    test('ومسارٌ يبدأ بالحروف نفسها لا يمرّ', () {
      // `/dhikrat` ليس `/dhikr` — والمطابقة بالبادئة لا بالاحتواء،
      // وإلا لفُتح كلُّ مسارٍ وقع فيه الاسم
      expect(isPublicRoute('/dhikrat'), isFalse);
      expect(isPublicRoute('/dhikr-admin'), isFalse);
    });

    test('ولا يُخدَع بالاسم في وسط المسار', () {
      expect(isPublicRoute('/admin/dhikr'), isFalse);
      expect(isPublicRoute('/reports/dhikr/secret'), isFalse);
    });
  });
}
