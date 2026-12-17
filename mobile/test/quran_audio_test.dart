import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/quran_audio_service.dart';
import 'package:sh5eapp/services/quran_text_service.dart';

/// صوتُ القارئ: الترقيمُ الذي تُسمَّى به ملفّاتُه، وقالبُ رابطه.
///
/// **وموضعُ الخطر الترقيم.** ملفّاتُ التلاوة على الشبكة مُسمّاةٌ بالترقيم
/// المتّصل من الفاتحة، فإن أخطأ التطبيقُ الرقمَ بواحدٍ أسمع الطالبَ
/// الآيةَ التي قبل آيته أو التي بعدها — وهو يقرأ ويُقارن بما ليس نصَّه.
/// ولا يُكتشف ذلك باختبارٍ يفحص أنّ الرابط «يعمل»: الرابطُ الخطأ يعمل.
void main() {
  final quran = QuranTextService.instance;

  setUpAll(() {
    final raw = File('assets/quran.json').readAsStringSync();
    quran.adopt(Map<String, dynamic>.from(jsonDecode(raw) as Map));
  });

  group('الترقيم المتّصل', () {
    test('يبدأ بالواحد وينتهي بـ٦٢٣٦', () {
      expect(quran.continuousNumber(1, 1), 1);
      expect(quran.continuousNumber(114, 6), 6236);
    });

    /// البقرةُ تبدأ بعد سبع آياتٍ من الفاتحة، والكهفُ عند ٢١٤١.
    test('يجمع ما قبل السورة من آيات', () {
      expect(quran.continuousNumber(2, 1), 8);
      expect(quran.continuousNumber(18, 1), 2141);
    });

    test('وما ليس في المصحف بلا رقم', () {
      expect(quran.continuousNumber(18, 111), isNull);
      expect(quran.continuousNumber(115, 1), isNull);
      expect(quran.continuousNumber(1, 0), isNull);
    });
  });

  group('قالب رابط القارئ', () {
    const reciter = Reciter(
      key: 'husary',
      name: 'محمود خليل الحصري',
      note: 'مرتّل',
      urlTemplate: 'https://example.net/quran/128/ar.husary/{ayah}.mp3',
    );

    test('يُركَّب رقمُ الآية في موضعه', () {
      expect(reciter.urlForAyah(1),
          'https://example.net/quran/128/ar.husary/1.mp3');
      expect(reciter.urlForAyah(6236),
          'https://example.net/quran/128/ar.husary/6236.mp3');
    });

    test('يُقرأ من جواب الخادم كما هو', () {
      final parsed = Reciter.fromJson(const {
        'key': 'alafasy',
        'name': 'مشاري العفاسي',
        'note': 'مرتّل',
        'url': 'https://example.net/a/{ayah}.mp3',
      });
      expect(parsed.key, 'alafasy');
      expect(parsed.urlForAyah(8), 'https://example.net/a/8.mp3');
    });

    /// قارئٌ بلا `{ayah}` في رابطه يُسمع الآيةَ نفسها دائماً. والجدولُ
    /// في الخادم فيُحرَس هناك، ولكنّ هذا يُبيّن أثرَه لو مرّ.
    test('رابطٌ بلا موضعٍ للرقم لا يتغيّر بتغيّر الآية', () {
      const broken = Reciter(
        key: 'x', name: 'x', note: '',
        urlTemplate: 'https://example.net/a.mp3',
      );
      expect(broken.urlForAyah(1), broken.urlForAyah(6236));
    });
  });
}
