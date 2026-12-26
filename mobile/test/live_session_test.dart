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

  /// من أيّ قناةٍ يُقرأ نصُّ التلاوة.
  ///
  /// وهذا ما أعطب التسميعَ في أوّل تجربةٍ حقيقية: بُني على
  /// `inputTranscription` وحدها، ونموذجُ التفريغ يردّ النصَّ ردّاً لا
  /// ترجمةَ إدخال — فيقع في الحقل المجاور، ويُقال للطالب «لم يصل شيءٌ
  /// من تلاوتك» وقد وصلت كلُّها.
  group('قناةُ نصّ التلاوة', () {
    test('ترجمةُ الإدخال هي الأصل حين تأتي', () {
      expect(
        LiveSession.pickTranscript('الم ذلك الكتاب', 'شيءٌ آخر',
            LiveMode.recite),
        'الم ذلك الكتاب',
      );
    });

    test('وردُّ النموذج يقوم مقامها في التسميع حين تغيب', () {
      expect(
        LiveSession.pickTranscript('', 'الم ذلك الكتاب', LiveMode.recite),
        'الم ذلك الكتاب',
      );
    });

    test('ولا يُجمعان — فتُحسَب التلاوةُ مرّتين', () {
      // لو جُمعا لَظهر نصفُ الآية «زائداً» في المقابلة، والطالبُ لم يزد
      final both = LiveSession.pickTranscript('الم', 'الم', LiveMode.recite);
      expect(both, 'الم');
    });

    test('وفي المحادثة لا يُقرأ ردُّ المساعد على أنه كلامُ الطالب', () {
      // وإلّا لَصار ما قاله «شيخي» جزءاً ممّا سمعه منه
      expect(
        LiveSession.pickTranscript('', 'وعليكم السلام', LiveMode.talk),
        isEmpty,
      );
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
    /// (يبقى ذيلٌ في المخزن الأصليّ لا سبيل إليه — لا `clear` في المكتبة.)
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

  /// ملءُ مخزن السمّاعة — وهو موضعُ التقطّع الذي شُكي منه.
  ///
  /// وكلُّ ما فيه حسابٌ بعددين، ولا يظهر خطؤه في الشاشة ولا في سجلّ:
  /// يُسمَع الصوتُ مقطَّعاً وحسب، فلا يُدرى أمن الشبكة أم من هنا.
  group('ملءُ مخزن السمّاعة', () {
    // ٢٤ كيلوهرتز: ٢٤٠٠ إطارٍ عُشرُ ثانية
    const high = 12000; // ٥٠٠ms
    const preroll = 7200; // ٣٠٠ms

    test('يُملأ إلى الحدّ الأعلى لا بمقدارٍ ثابت', () {
      // العطبُ القديم: يُدفَع ٢٤٠٠ مهما كان في المخزن وفي الطابور،
      // فيبقى المخزنُ عند قاعه أبداً ولو كانت عندنا ثوانٍ مجموعة
      expect(LiveSession.feedSize(2400, 100000), high - 2400);
      expect(LiveSession.feedSize(0, 100000), high);
    });

    test('ولا يُدفَع أكثرُ ممّا في الطابور', () {
      expect(LiveSession.feedSize(0, 500), 500);
      expect(LiveSession.feedSize(6000, 1000), 1000);
    });

    test('وطابورٌ فارغٌ لا يُدفَع منه شيء', () {
      expect(LiveSession.feedSize(0, 0), 0);
      expect(LiveSession.feedSize(6000, 0), 0);
    });

    test('ومخزنٌ بلغ حدَّه لا يُزاد', () {
      // ولا يعود بسالبٍ يُفسد `take`
      expect(LiveSession.feedSize(high, 5000), 0);
      expect(LiveSession.feedSize(high + 3000, 5000), 0);
    });

    test('والتشغيلُ لا يبدأ على أوّل قطعةٍ تصل', () {
      // بدؤه عليها يجمع السوأتين: يبدأ مبكّراً ثم ينقطع
      expect(LiveSession.shouldStartPump(2400, false), isFalse);
      expect(LiveSession.shouldStartPump(preroll - 1, false), isFalse);
      expect(LiveSession.shouldStartPump(preroll, false), isTrue);
    });

    test('وينتهي الدورُ فيُدفَع ما بقي ولو قلّ', () {
      // «نعم» أو «أحسنت» قد لا تبلغ ثلاثَ مئة مليّ ثانية — ولو انتُظرت
      // لَما سُمعت أبداً
      expect(LiveSession.shouldStartPump(800, true), isTrue);
    });

    test('ولا يُشغَّل فراغٌ ولو انتهى الدور', () {
      expect(LiveSession.shouldStartPump(0, true), isFalse);
      expect(LiveSession.shouldStartPump(0, false), isFalse);
    });

    /// الحارسُ على المقايضة نفسِها.
    ///
    /// فذيلُ المقاطعة هو ما دخل المخزنَ الأصليّ، ولا سبيل إلى إفراغه.
    /// فمن رفع الحدَّ الأعلى إلى ثانيتين طلباً لسلاسةٍ أكثر أطال الذيلَ
    /// إلى ثانيتين — فيُكمل «شيخي» جملتَه بعد أن قاطعه الطالب، وذاك نقضُ
    /// المحادثة.
    test('والحدُّ الأعلى لا يتجاوز نصفَ الثانية', () {
      // ويُقرأ من الدالّة نفسِها لا من رقمٍ مكتوبٍ هنا: طابورٌ لا ينفد
      // يُعيد الحدَّ كما هو
      final actualHigh = LiveSession.feedSize(0, 1 << 30);
      expect(actualHigh, high);
      expect(actualHigh, lessThanOrEqualTo(LiveSession.speakerRate ~/ 2));
    });

    test('والتجميعُ دون الحدّ الأعلى — وإلا لم يُبلَغ أبداً', () {
      // لو صار التجميعُ فوق ما يسع المخزنَ لَانتُظر ما لا يأتي
      expect(LiveSession.shouldStartPump(high, false), isTrue);
    });
  });

  /// **حدُّ الدور — وهو سببُ البطء الذي شكا منه رأفت.**
  ///
  /// نموذجُ التفريغ لا يُخرج نصّاً إلا في آخر الدور، والدورُ بيد
  /// التطبيق. فإن لم تُكتشَف وقفةٌ لم يُقطَع دورٌ، ولم يصل تفريغٌ،
  /// ولم يملك المُقرئُ أن يقاطع.
  group('حدُّ الدور في التسميع', () {
    test('الوقفةُ تقطع الدورَ وإن قصُر', () {
      expect(
        LiveSession.shouldCutTurn(
          paused: true,
          sinceCut: const Duration(milliseconds: 600),
          voicing: false,
        ),
        isTrue,
      );
    });

    test('ولا يُقطَع دورٌ قصيرٌ بلا وقفة', () {
      expect(
        LiveSession.shouldCutTurn(
          paused: false,
          sinceCut: const Duration(seconds: 2),
          voicing: true,
        ),
        isFalse,
      );
    });

    /// ولو قُطع في وسط الكلمة لَشُطرت شطرين في التفريغ، فحُسبا خطأين
    /// لم يقعا — فيُنتظَر أوّلُ هدأة
    test('وطولُ الوصل يُنتظَر به هدأةٌ لا يُقطَع في وسط الكلمة', () {
      expect(
        LiveSession.shouldCutTurn(
          paused: false,
          sinceCut: const Duration(seconds: 6),
          voicing: true,
        ),
        isFalse,
      );
      expect(
        LiveSession.shouldCutTurn(
          paused: false,
          sinceCut: const Duration(seconds: 6),
          voicing: false,
        ),
        isTrue,
      );
    });

    test('ولا يُنتظَر إلى ما لا نهاية: يُقطَع ولو لم يسكت', () {
      expect(
        LiveSession.shouldCutTurn(
          paused: false,
          sinceCut: const Duration(seconds: 12),
          voicing: true,
        ),
        isTrue,
      );
    });
  });

  /// **عتبةُ الكلام تتكيّف — وبغيرها لا تُكتشَف وقفةٌ أصلاً.**
  ///
  /// كانت عدداً ثابتاً، والمسجّلُ يعمل بتكبيرٍ تلقائيّ يرفع الصمتَ
  /// فوقها، فلا وقفةَ ولا تفريغَ حتى يُقطَع الدورُ بحدّ الطول.
  group('أرضيّةُ الضجيج', () {
    test('تهبط سريعاً إلى السكون', () {
      var floor = 0.05;
      for (var i = 0; i < 20; i++) {
        floor = LiveSession.nextFloor(floor, 0.002);
      }
      expect(floor, lessThan(0.005));
    });

    test('وترتفع بطيئاً فلا يرفعها صوتُ التلاوة نفسُه', () {
      var floor = 0.01;
      // ثانيةٌ من تلاوةٍ عاليةٍ (عشرُ قياساتٍ في الثانية)
      for (var i = 0; i < 10; i++) {
        floor = LiveSession.nextFloor(floor, 0.3);
      }
      expect(LiveSession.voiceThreshold(floor), lessThan(0.3));
    });

    test('ولا تهبط العتبةُ تحت حارسها مهما سكن المكان', () {
      var floor = 0.05;
      for (var i = 0; i < 200; i++) {
        floor = LiveSession.nextFloor(floor, 0.0);
      }
      expect(LiveSession.voiceThreshold(floor), greaterThan(0.01));
    });
  });
}
