import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/chat_models.dart' show kWaveBars;
import 'package:sh5eapp/widgets/voice_wave.dart';

/// حسابُ موجة الملاحظة الصوتية: تقويمُ الديسيبل، وتلخيصُ ما التُقط في
/// أربعين عموداً، وطيُّ ما زاد على الحدّ.
///
/// كلُّها دوالُّ خالصةٌ لا تمسّ شاشةً ولا مسجِّلاً — ويسهل أن تُخطئ
/// بصمت: موجةٌ ممسوحةٌ تبدو موجةً، ورقمٌ مقلوبٌ لا يُسقط شيئاً.
void main() {
  group('تقويمُ الديسيبل', () {
    test('الصمتُ في القاع والأعلى في الذروة', () {
      expect(waveLevelOf(0), 1.0);
      expect(waveLevelOf(kSilenceDb), 0.0);
      // وما دون حدِّ الصمت لا ينزل تحته
      expect(waveLevelOf(-160), 0.0);
    });

    test('ويُرفَع بجذره فيتّسع أعلى الرسم', () {
      // نصفُ المدى يقع فوق النصف بالجذر — ولولاه لَانسحق الكلامُ أسفلَه
      final mid = waveLevelOf(kSilenceDb / 2);
      expect(mid, greaterThan(0.5));
      expect(mid, lessThan(1.0));
    });

    test('والقيمةُ المعطوبةُ صفرٌ لا عطبٌ في الرسم', () {
      expect(waveLevelOf(double.nan), 0.0);
      expect(waveLevelOf(double.infinity), 0.0);
      expect(waveLevelOf(double.negativeInfinity), 0.0);
    });
  });

  group('تلخيصُ الموجة', () {
    test('ولا قِيَمَ فلا أعمدة — ولا تُختلَق', () {
      expect(summariseWave(const []), isEmpty);
      expect(summariseWave(const [0.5], bars: 0), isEmpty);
    });

    test('وما قلَّ عن العدد يمرّ كما هو', () {
      expect(summariseWave(const [0.0, 0.5, 1.0], bars: 10), [0, 50, 100]);
    });

    test('**ويُؤخَذ أعلى الحزمة لا وسطُها**', () {
      // نبرةٌ عاليةٌ واحدةٌ بين تسعٍ خافتة: الوسطُ يُذيبها فتُقرأ ١٤،
      // والأعلى يُبقيها فتُرى في مكانها
      final levels = List<double>.filled(10, 0.05);
      levels[3] = 1.0;
      final out = summariseWave(levels, bars: 2);
      expect(out, [100, 5]);
    });

    test('وتُقيَّد بين صفرٍ ومئة مهما جاءها', () {
      expect(summariseWave(const [-3.0, 7.0], bars: 2), [0, 100]);
    });

    test('والعددُ المطلوبُ هو ما يخرج', () {
      final levels = List<double>.generate(500, (i) => (i % 100) / 100);
      expect(summariseWave(levels).length, kWaveBars);
      expect(summariseWave(levels, bars: 28).length, 28);
    });
  });

  group('طيُّ الموجة', () {
    test('يُنصِّف العدد ويُبقي الذروة', () {
      final levels = <double>[0.1, 0.9, 0.2, 0.3, 0.8, 0.05];
      foldWave(levels);
      expect(levels, [0.9, 0.3, 0.8]);
    });

    test('والفردُ الأخيرُ لا يُسقَط', () {
      final levels = <double>[1, 2, 3, 4, 5];
      foldWave(levels);
      expect(levels, [2, 4, 5]);
    });

    test('وما دون اثنين لا يُطوى', () {
      final one = <double>[0.5];
      foldWave(one);
      expect(one, [0.5]);
      final none = <double>[];
      foldWave(none);
      expect(none, isEmpty);
    });

    test('**والذروةُ تبقى وإن طُوي مراراً**', () {
      // تسجيلٌ طويل: الحدُّ يُبلَغ فيُطوى، ثمّ يُبلَغ فيُطوى — والنبرةُ
      // العاليةُ التي وقعت في أوّله تبقى ظاهرةً في الموجة المرسلة
      // ونامية: `foldWave` يطوي في موضعه فيحذف ذيلَ القائمة
      final levels = List<double>.filled(kMaxWaveSamples, 0.1, growable: true);
      levels[7] = 1.0;
      foldWave(levels);
      expect(levels.length, kMaxWaveSamples ~/ 2);
      foldWave(levels);
      expect(levels.length, kMaxWaveSamples ~/ 4);
      expect(levels.reduce((a, b) => a > b ? a : b), 1.0);
      // وموضعُها من الموجة لا ينزاح: أوّلُها يبقى أوّلَها
      expect(summariseWave(levels, bars: 4).first, 100);
    });
  });
}
