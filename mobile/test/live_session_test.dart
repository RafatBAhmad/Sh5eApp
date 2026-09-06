import 'dart:typed_data';

import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/recitation_check.dart';
import 'package:sh5eapp/services/live_session.dart';

/// ما يُختبَر من جلسة الصوت بلا ميكروفونٍ ولا سمّاعةٍ ولا شبكة.
///
/// وأكثرُ الملفّ لا يُختبَر هكذا: التقاطُ الصوت وتشغيلُه يحتاجان جهازاً.
/// ولكنّ فيه ثلاثةً هي حسابٌ خالص — واشتقاقُ العنوان وحسابُ الموضع في
/// الطابور هما بالضبط ما ينكسر في إعادة كتابةٍ لاحقة بلا أن يظهر: لا
/// يسقط بناءٌ ولا يُرمى استثناء، وإنما يقصد الصوتُ خادماً آخر أو
/// يُسمَع تشويش.
void main() {
  group('اشتقاقُ عنوان الجسر', () {
    /// يُضبَط `API_URL` كما يُضبَط في بيئةٍ حقيقية، فيُقاس الاشتقاقُ
    /// على عنوانٍ معلومٍ لا على الاحتياطيّ
    void withApi(String url) =>
        dotenv.testLoad(fileInput: 'API_URL=$url');

    test('يبني wss من https ويُسقط /api', () {
      // `/api` تخصّ مسارات HTTP وحدها، والجسرُ على جذر الخادم
      withApi('https://sh5e.example.com/api');
      final uri = LiveSession.bridgeUri(LiveMode.talk);

      expect(uri.toString(),
          'wss://sh5e.example.com/ws/ai/live?mode=talk');
    });

    test('و`ws` من `http` — فبيئةُ التطوير المحلّية لا TLS فيها', () {
      withApi('http://10.0.2.2:5000/api');
      final uri = LiveSession.bridgeUri(LiveMode.recite);

      expect(uri.scheme, 'ws');
      expect(uri.host, '10.0.2.2');
      expect(uri.port, 5000);
      expect(uri.path, '/ws/ai/live');
    });

    test('وخادمٌ في مسارٍ فرعيّ يبقى في مساره', () {
      // من وضع الواجهةَ خلف وسيطٍ على مسار: الجسرُ تحته لا على الجذر
      withApi('https://example.com/sh5e/api');
      expect(LiveSession.bridgeUri(LiveMode.talk).path,
          '/sh5e/ws/ai/live');
    });

    test('ويحمل الوضعَ في العنوان', () {
      withApi('https://sh5e.example.com/api');
      expect(LiveSession.bridgeUri(LiveMode.talk).queryParameters['mode'],
          'talk');
      expect(LiveSession.bridgeUri(LiveMode.recite).queryParameters['mode'],
          'recite');
    });
  });

  group('رسائلُ المنع', () {
    test('لكلِّ سببٍ كلمتُه — ولا يُقال لمن انقضى اشتراكُه «نفد رصيدك»', () {
      final expired = LiveSession.deniedMessage('expired');
      final broke = LiveSession.deniedMessage('insufficient');

      expect(expired, contains('اشتراك'));
      expect(broke, contains('رصيد'));
      expect(expired, isNot(broke));
    });

    test('وسببٌ لا نعرفه لا يُترك فارغاً', () {
      final unknown = LiveSession.deniedMessage('شيءٌ لم يُكتب بعد');
      expect(unknown.trim(), isNotEmpty);
    });

    test('ولكلِّ سببٍ يُرسله الجسرُ رسالةٌ تخصّه', () {
      // الأسبابُ كما في `geminiBridge`: من زاد فيها هناك ولم يزد هنا
      // رأى المستخدمُ رسالةً عامّةً لا تصف حاله
      const codes = [
        'expired', 'insufficient', 'inactive', 'unauthorized',
        'replaced', 'session_limit', 'busy', 'rate_limited',
      ];
      final messages = codes.map(LiveSession.deniedMessage).toSet();
      expect(messages.length, codes.length);
    });
  });

  group('فصلُ إطارات الجسر عن إطارات Gemini', () {
    test('ما وُسم بـ`bridge` فمن الجسر', () {
      expect(LiveSession.isBridgeFrame({'bridge': true, 'type': 'denied'}),
          isTrue);
    });

    test('وما لم يُوسَم فمن Gemini ولو حمل `type`', () {
      // الحارسُ الحقيقيّ: لو أضافت Google `type` إلى صيغتها لَابتُلعت
      // إطاراتُها في معالج الجسر، فسكت الصوتُ بلا خطأٍ ولا سبب
      expect(
        LiveSession.isBridgeFrame({'type': 'audio', 'serverContent': {}}),
        isFalse,
      );
      expect(LiveSession.isBridgeFrame({'setupComplete': {}}), isFalse);
      expect(LiveSession.isBridgeFrame({'serverContent': {}}), isFalse);
    });

    test('ووسمٌ بلا نوعٍ لا يُقبَل', () {
      expect(LiveSession.isBridgeFrame({'bridge': true}), isFalse);
    });
  });

  group('عرضُ الكلمة في الفرق', () {
    RecitationWord word(String type, {String? expected, String? actual}) =>
        RecitationWord(type: type, index: 0, expected: expected, actual: actual);

    test('المبدَلةُ تُري الصوابَ وما قيل مكانَه', () {
      // الشيخُ يقول «قلتَ ملك، والصواب ربّ» لا «الصواب ربّ» وحدها
      final w = word('wrong', expected: 'رب', actual: 'ملك');
      expect(w.display, 'رب');
      expect(w.saidInstead, 'ملك');
    });

    test('وما عداها لا وجهَ ثانٍ له', () {
      expect(word('missed', expected: 'رب').saidInstead, isNull);
      expect(word('extra', actual: 'زيادة').saidInstead, isNull);
      expect(word('ok', expected: 'رب', actual: 'رب').saidInstead, isNull);
    });

    test('والمتروكةُ تُعرَض بالمطلوب والزائدةُ بما قيل', () {
      expect(word('missed', expected: 'رب').display, 'رب');
      expect(word('extra', actual: 'زيادة').display, 'زيادة');
    });
  });

  group('طابورُ عيّنات التشغيل', () {
    /// عيّناتٌ بترميز PCM ١٦ بت صغيرِ النهاية — كما تصل من الجسر
    Uint8List pcm(List<int> samples) {
      final bytes = Uint8List(samples.length * 2);
      final view = ByteData.sublistView(bytes);
      for (var i = 0; i < samples.length; i++) {
        view.setInt16(i * 2, samples[i], Endian.little);
      }
      return bytes;
    }

    test('يقرأ العيّنات بإشارتها لا بأرقامٍ موجبةٍ كلِّها', () {
      final queue = PcmQueue()..add(pcm([-32768, -1, 0, 1, 32767]));
      expect(queue.take(5), [-32768, -1, 0, 1, 32767]);
    });

    test('وبايتٌ فردٌ زائد لا يُفسد ما قبله', () {
      // قطعةٌ مبتورةٌ في آخرها: تُقرأ العيّناتُ التامّة ويُترك الباقي
      final queue = PcmQueue()..add(Uint8List.fromList([1, 0, 2, 0, 3]));
      expect(queue.frames, 2);
    });

    test('والأخذُ يعبر حدودَ القطعة الواحدة', () {
      // ثلاثُ قِطَعٍ صغار، وطلبٌ واحدٌ يعبرها كلَّها — وهذا هو الموضعُ
      // الذي يُخطئ فيه حسابُ الإزاحة
      final queue = PcmQueue()
        ..add(pcm([1, 2]))
        ..add(pcm([3, 4, 5]))
        ..add(pcm([6]));

      expect(queue.take(4), [1, 2, 3, 4]);
      expect(queue.frames, 2);
      expect(queue.take(10), [5, 6]);
      expect(queue.isEmpty, isTrue);
    });

    test('وأخذٌ من فارغٍ يعود فارغاً ولا يرمي', () {
      final queue = PcmQueue();
      expect(queue.take(100), isEmpty);
      expect(queue.frames, 0);
    });

    test('ولا تُقرأ عيّنةٌ مرّتين ولا تُتخطّى واحدة', () {
      final queue = PcmQueue();
      for (var i = 0; i < 10; i++) {
        queue.add(pcm(List.generate(7, (j) => i * 7 + j)));
      }

      final read = <int>[];
      while (!queue.isEmpty) {
        read.addAll(queue.take(3));
      }
      expect(read, List.generate(70, (i) => i));
    });

    /// المقاطعة: ما لم يُدفَع بعدُ يُطرَح كلُّه.
    ///
    /// ولو بقي منه شيءٌ لَسُمع بعد أن سكت صاحبُه — وذاك نقضُ المقاطعة
    /// نفسِها، وهي أهمُّ ما في المحادثة.
    test('والتفريغُ لا يُبقي شيئاً ولو كان في وسط قطعة', () {
      final queue = PcmQueue()
        ..add(pcm([1, 2, 3, 4, 5]));
      queue.take(2);

      queue.clear();
      expect(queue.isEmpty, isTrue);
      expect(queue.frames, 0);
      expect(queue.take(5), isEmpty);

      // ويُستأنَف بعدها من الصفر
      queue.add(pcm([9, 8]));
      expect(queue.take(5), [9, 8]);
    });
  });
}
