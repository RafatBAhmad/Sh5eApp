import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/recitation_model.dart';
import 'package:sh5eapp/models/user_model.dart';
import 'package:sh5eapp/utils/constants.dart';

void main() {
  group('User model', () {
    test('parses populated institute object', () {
      final user = User.fromJson({
        'id': 'u1',
        'name': 'محمد',
        'phoneNumber': '+966500000000',
        'role': 'teacher',
        'institute': {'_id': 'i1', 'name': 'دار النور'},
        'needsOnboarding': false,
      });

      expect(user.instituteId, 'i1');
      expect(user.instituteName, 'دار النور');
      expect(user.roleArabic, 'شيخ');
      expect(user.isTeacher, true);
      expect(user.needsOnboarding, false);
    });

    test('needsOnboarding defaults to true without institute', () {
      final user = User.fromJson({
        'id': 'u2',
        'name': 'أحمد',
        'phoneNumber': '+966500000001',
        'role': 'student',
      });

      expect(user.needsOnboarding, true);
    });
  });

  group('Recitation model', () {
    test('parses parts and result with English grades', () {
      final recitation = Recitation.fromJson({
        '_id': 'r1',
        'student': {'_id': 's1', 'name': 'طالب'},
        'teacher': {'_id': 't1', 'name': 'شيخ'},
        'parts': [
          {'partNumber': 30, 'partName': 'جزء عم'},
        ],
        'scheduledDate': '2030-01-15T00:00:00.000Z',
        'scheduledTime': '10:00',
        'status': 'completed',
        'result': {
          'passed': true,
          'grade': 'excellent',
          'score': 95,
        },
      });

      expect(recitation.parts.length, 1);
      expect(recitation.parts.first.partNumber, 30);
      expect(recitation.statusArabic, 'مكتمل');
      expect(recitation.result!.gradeArabic, 'ممتاز');
      expect(recitation.result!.score, 95);
    });
  });

  group('Constants', () {
    test('grade names map English enum to Arabic', () {
      expect(AppConstants.gradeName('excellent'), 'ممتاز');
      expect(AppConstants.gradeName('very_good'), 'جيد جداً');
      expect(AppConstants.gradeName('fail'), 'ضعيف');
    });

    test('juz names cover all 30 parts', () {
      expect(AppConstants.juzNames.length, 30);
      expect(AppConstants.juzNames[30], 'جزء عم');
    });
  });
}
