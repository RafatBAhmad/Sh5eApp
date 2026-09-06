import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
// ببادئةٍ لا بلا: `record` و`flutter_pcm_sound` كلتاهما تُصدّر اسمَ
// `IosAudioCategory`، فيلتبس على المحلّل ويقف عنده
import 'package:flutter_pcm_sound/flutter_pcm_sound.dart' as pcm;
import 'package:record/record.dart';
import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import 'api_service.dart';
import 'secure_storage_service.dart';

/// وضعُ الجلسة.
///
/// و[LiveMode.recite] ليس محادثةً صامتة: هو استعمالُ الواجهة الحيّة
/// لشيءٍ واحدٍ فقط — تحويلُ تلاوة الطالب نصّاً. فأمّا الحكمُ على التلاوة
/// فبمقابلة النصّ بالنصّ في الخادم، لا بحكم النموذج.
enum LiveMode { talk, recite }

/// طورُ الجلسة كما تُريه الشاشة.
enum LivePhase {
  idle,

  /// تُفتح القناةُ ويُنتظر إقرارُ الإعداد
  connecting,

  /// الميكروفون يعمل والطالب يتكلّم (أو يسكت)
  listening,

  /// المساعد يتكلّم — والمقاطعةُ مفتوحة في هذا الطور
  speaking,

  /// انتهت: بإغلاقٍ أو بخطأ
  ended,
}


/// طابورُ عيّنات التشغيل: يدخله ما يصل من الجسر، ويخرج منه ما يُدفَع
/// إلى السمّاعة.
///
/// وأُفرد لأنه **حسابٌ خالص** لا يلزمه ميكروفونٌ ولا سمّاعة: قِطَعٌ
/// متلاحقة، وموضعٌ في أوّلها، وأخذٌ يعبر حدودَ القطعة الواحدة. وحسابُ
/// الموضع هذا هو ما يُخطئ فيه المرء بلا أن يظهر — فيُسمَع تشويشٌ أو
/// تُبتَر كلمة، ولا يدري أحدٌ من أين جاء.
@visibleForTesting
class PcmQueue {
  final List<Int16List> _chunks = [];

  /// موضعُ ما لم يُؤخَذ بعدُ من القطعة الأولى
  int _head = 0;

  bool get isEmpty => _chunks.isEmpty;

  int get frames {
    var total = -_head;
    for (final chunk in _chunks) {
      total += chunk.length;
    }
    return total < 0 ? 0 : total;
  }

  /// PCM ١٦ بت صغيرةَ النهاية كما تصل من الواجهة الحيّة.
  ///
  /// ولا تُقرأ بـ`buffer.asInt16List`: `base64Decode` قد تُعطي منظاراً
  /// بإزاحةٍ لا تقبلها المحاذاة، فترمي أو تقرأ من غير موضعها.
  void add(Uint8List bytes) {
    final count = bytes.lengthInBytes ~/ 2;
    if (count == 0) return;
    final data = ByteData.sublistView(bytes);
    final samples = Int16List(count);
    for (var i = 0; i < count; i++) {
      samples[i] = data.getInt16(i * 2, Endian.little);
    }
    _chunks.add(samples);
  }

  /// يأخذ [wanted] عيّنةً أو ما بقي — عابراً حدودَ القِطَع
  List<int> take(int wanted) {
    final out = <int>[];
    while (out.length < wanted && _chunks.isNotEmpty) {
      final head = _chunks.first;
      final size = math.min(wanted - out.length, head.length - _head);
      out.addAll(head.getRange(_head, _head + size));
      _head += size;
      if (_head >= head.length) {
        _chunks.removeAt(0);
        _head = 0;
      }
    }
    return out;
  }

  void clear() {
    _chunks.clear();
    _head = 0;
  }
}

/// جلسةُ صوتٍ حيّة مع «شيخي AI».
///
/// **ولا تتّصل هذه بـGemini.** تتّصل بجسر الخادم (`/ws/ai/live`)، وهو
/// الذي يحمل المفتاح ويفحص الاشتراك ويقيس المدّة. ولذلك لا خصمَ هنا:
/// من عدّ ثوانيه في الهاتف عدّها من شاء كيف شاء، والخصمُ حيث تُفتح
/// القناةُ وتُغلق. وكلُّ ما على هذه الشاشة بعد الإغلاق أن تُعيد قراءة
/// الرصيد لتعرضه على صاحبه.
class LiveSession with ChangeNotifier {
  LiveSession({this.mode = LiveMode.talk});

  final LiveMode mode;

  /// معدّلُ الالتقاط ومعدّلُ التشغيل — وهما مختلفان عمداً: الواجهةُ
  /// الحيّة تستقبل ١٦ كيلوهرتز وتُخرج ٢٤. ولو شُغّل الخارجُ على معدّل
  /// الداخل لَسُمع الصوتُ أبطأ وأغلظ.
  static const int micRate = 16000;
  static const int speakerRate = 24000;

  /// عُشرُ ثانية: قدرُ ما يُجمَع من الميكروفون قبل الإرسال، وقدرُ ما
  /// يُدفَع إلى السمّاعة في المرّة.
  ///
  /// وصِغَرُه مقصود في الاتجاهين: كِبَرُه في الإرسال يُبطئ ردَّ المساعد،
  /// وكِبَرُه في التشغيل يُطيل ذيلَ الصوت بعد المقاطعة (انظر [_clearAudio]).
  static const int _micChunkBytes = micRate ~/ 10 * 2;
  static const int _feedFrames = speakerRate ~/ 10;

  WebSocketChannel? _channel;
  StreamSubscription? _socketSub;
  AudioRecorder? _recorder;
  StreamSubscription<Uint8List>? _micSub;
  Timer? _ticker;

  final BytesBuilder _micBuffer = BytesBuilder(copy: false);
  final PcmQueue _playQueue = PcmQueue();
  bool _pumpIdle = true;
  bool _audioReady = false;
  bool _closed = false;

  LivePhase _phase = LivePhase.idle;
  String? _error;

  /// سببُ المنع كما يقوله الجسر: 'no_access' | 'expired' | 'insufficient'
  String? _deniedCode;

  DateTime? _startedAt;
  final StringBuffer _heard = StringBuffer();
  final StringBuffer _said = StringBuffer();

  /// آخرُ ما قِيس من علوّ الصوت — تُرسَم به الموجة.
  /// و`growable` ليست زينة: `List.filled` ثابتةُ الطول ترمي عند `removeAt`.
  final List<double> _levels = List<double>.filled(48, 0, growable: true);

  LivePhase get phase => _phase;
  String? get error => _error;
  String? get deniedCode => _deniedCode;
  bool get isLive =>
      _phase == LivePhase.listening || _phase == LivePhase.speaking;

  /// ما سمعه الجسرُ من الطالب نصّاً — هو مدخلُ المقابلة في التسميع
  String get heard => _heard.toString().trim();

  /// ما قاله المساعد نصّاً — تُعرَض به الترجمةُ تحت الموجة
  String get said => _said.toString().trim();

  List<double> get levels => List.unmodifiable(_levels);

  Duration get elapsed =>
      _startedAt == null ? Duration.zero : DateTime.now().difference(_startedAt!);

  // ===== فتحُ الجلسة =====

  /// عنوانُ الجسر مشتقٌّ من عنوان الواجهة نفسِه.
  ///
  /// ولا يُكتب مستقلاًّ: من غيّر `API_URL` في بيئته ثم وجد الصوت يقصد
  /// خادماً آخر لا يدري لماذا — وهذا صنفٌ من العطب لا يُرى إلا في الميدان.
  @visibleForTesting
  static Uri bridgeUri(LiveMode mode) {
    final base = Uri.parse(ApiService.baseUrl);
    final segments = List<String>.from(base.pathSegments)
      ..removeWhere((s) => s.isEmpty);
    // `/api` في آخر العنوان تخصّ مسارات HTTP وحدها
    if (segments.isNotEmpty && segments.last == 'api') segments.removeLast();

    return base.replace(
      scheme: base.scheme == 'http' ? 'ws' : 'wss',
      pathSegments: [...segments, 'ws', 'ai', 'live'],
      queryParameters: {'mode': mode == LiveMode.recite ? 'recite' : 'talk'},
    );
  }

  Future<void> start() async {
    if (_phase != LivePhase.idle && _phase != LivePhase.ended) return;
    _error = null;
    _deniedCode = null;
    _closed = false;
    _heard.clear();
    _said.clear();
    _setPhase(LivePhase.connecting);

    final recorder = AudioRecorder();
    _recorder = recorder;
    if (!await recorder.hasPermission()) {
      await _fail('لا تعمل الجلسةُ بلا إذن الميكروفون — امنحه من إعدادات الجهاز');
      return;
    }
    if (_closed) return;

    final token = await ApiService().getAccessToken();
    if (token == null || token.isEmpty) {
      await _fail('انتهت جلستُك — سجّل الدخول من جديد');
      return;
    }
    if (_closed) return;

    // الملفُّ النشط: الرصيدُ يخصّ الملفَّ لا مالكَ الحساب، فلولا هذه
    // الترويسة لَجرى في الصوت غيرُ ما يجري في كل طلبٍ آخر — يُحاسَب
    // المالكُ عن جلسةِ ابنه، ويُمنَع الابنُ وله رصيد
    final profileId = await SecureStorageService().getActiveProfile();

    /**
     * وهذا آخرُ موضعٍ يُسأل فيه: **بعده تُفتح قناةٌ تُحاسَب.**
     *
     * وثلاثةُ انتظاراتٍ قبله — إذنُ الميكروفون، وقراءةُ الرمز، وقراءةُ
     * الملفّ النشط — يجري في أثنائها ما يجري: يخرج المستخدمُ من الشاشة
     * فتُصرَف الجلسة، فتضع `stop` علامتَها وتمضي. ثم تعود هذه من
     * انتظارها فلا ترى شيئاً يمنعها، **فتفتح قناةً مدفوعةً لا أحدَ
     * يراها ولا يملك إغلاقَها** — ولا تنتهي إلا بسقف الساعة في الخادم
     * أو بنفاد الرصيد.
     *
     * وسائرُ هذا الصنف يسأل عن `_closed` (انظر `_onMicChunk` و`_onFeed`
     * و`_send`)، ونسيتُه هنا وحده — وهو أغلاها.
     */
    if (_closed) return;

    try {
      // الرمزُ في الترويسة لا في العنوان: ما في العنوان يُكتب في سجلّات
      // الوسيط كما هو، فيبقى رمزُ دخولٍ صالحاً مكتوباً في ملفٍّ نصّي
      _channel = IOWebSocketChannel.connect(
        bridgeUri(mode),
        headers: {
          'Authorization': 'Bearer $token',
          if (profileId != null && profileId.isNotEmpty)
            'X-Active-Profile': profileId,
        },
        pingInterval: const Duration(seconds: 20),
      );
    } catch (_) {
      await _fail('تعذّر الاتصال بالمساعد — تحقّق من الشبكة');
      return;
    }

    _socketSub = _channel!.stream.listen(
      _onFrame,
      onError: (_) => _fail('انقطع الاتصال بالمساعد'),
      onDone: () => stop(),
      cancelOnError: false,
    );
  }

  // ===== ما يصل من الجسر =====

  void _onFrame(dynamic raw) {
    Map<String, dynamic> msg;
    try {
      final text = raw is String
          ? raw
          : utf8.decode(raw as List<int>, allowMalformed: true);
      final decoded = jsonDecode(text);
      if (decoded is! Map) return;
      msg = Map<String, dynamic>.from(decoded);
    } catch (_) {
      // إطارٌ لا نفهمه لا يُسقط الجلسة — الصمتُ عنه أسلمُ من قطعها
      return;
    }

    if (isBridgeFrame(msg)) {
      _onBridgeFrame('${msg['type'] ?? ''}', msg);
      return;
    }

    if (msg['setupComplete'] != null) {
      _beginSpeaking();
      return;
    }

    final content = msg['serverContent'];
    if (content is Map) _onServerContent(Map<String, dynamic>.from(content));
  }

  /// أهذا إطارٌ من الجسر أم من Gemini؟
  ///
  /// والقناةُ واحدة يمرّ فيها الاثنان، والعلامةُ اسمٌ نملكه نحن
  /// (`bridge`) لا مجرّدُ وجودِ `type` — فلو أضافت Google هذا الاسمَ
  /// إلى صيغتها يوماً لَابتُلعت إطاراتُها هنا فسكت الصوتُ بلا خطأ.
  @visibleForTesting
  static bool isBridgeFrame(Map<String, dynamic> msg) =>
      msg['bridge'] == true && msg['type'] is String;

  void _onBridgeFrame(String type, Map<String, dynamic> msg) {
    switch (type) {
      case 'denied':
        _deniedCode = '${msg['code'] ?? 'no_access'}';
        _fail(deniedMessage(_deniedCode!));
        break;
      case 'error':
        _fail('${msg['message'] ?? 'تعذّر الاتصال بالمساعد'}');
        break;
      case 'ready':
        // الجسرُ وصل إلى Gemini وأرسل الإعداد — ننتظر إقراره
        break;
    }
  }

  @visibleForTesting
  static String deniedMessage(String code) {
    switch (code) {
      case 'expired':
        return 'انتهت مدّة اشتراكك — جدّدها لتُكمل';
      case 'insufficient':
        return 'نفد رصيدك — اشحنه لتُكمل';
      case 'inactive':
        return 'حسابك موقوف';
      case 'unauthorized':
        return 'انتهت جلستُك — سجّل الدخول من جديد';
      case 'replaced':
        // فُتحت جلسةٌ أحدثُ في جهازٍ آخر بالحساب نفسه
        return 'فُتحت جلسةٌ في جهازٍ آخر — الصوتُ هناك الآن';
      case 'session_limit':
        return 'بلغت الجلسةُ حدَّها — ابدأ جلسةً جديدة';
      case 'busy':
        return 'الجلسات ممتلئة الآن — أعِدْ المحاولة بعد قليل';
      case 'rate_limited':
        return 'محاولاتٌ كثيرة — تمهّلْ قليلاً ثم أعِدْ';
      default:
        return 'هذه ميزةٌ مدفوعة — اشترك أو اشحن رصيدك';
    }
  }

  void _onServerContent(Map<String, dynamic> content) {
    // المقاطعة أوّلاً: كلُّ تأخيرٍ هنا صوتٌ يُسمَع بعد أن سكت صاحبُه
    if (content['interrupted'] == true) _clearAudio();

    final turn = content['modelTurn'];
    if (turn is Map) {
      for (final part in (turn['parts'] as List? ?? const [])) {
        if (part is! Map) continue;
        final inline = part['inlineData'];
        if (inline is Map && inline['data'] is String) {
          _enqueueAudio(base64Decode(inline['data'] as String));
        }
        final text = part['text'];
        if (text is String && text.isNotEmpty) _appendSaid(text);
      }
    }

    final input = content['inputTranscription'];
    if (input is Map && input['text'] is String) {
      _heard.write(input['text'] as String);
      notifyListeners();
    }

    final output = content['outputTranscription'];
    if (output is Map && output['text'] is String) {
      _appendSaid(output['text'] as String);
    }

    if (content['turnComplete'] == true && _phase == LivePhase.speaking) {
      _setPhase(LivePhase.listening);
    }
  }

  void _appendSaid(String text) {
    _said.write(text);
    if (_phase == LivePhase.listening) {
      _setPhase(LivePhase.speaking);
    } else {
      notifyListeners();
    }
  }

  // ===== الميكروفون =====

  /// يبدأ الالتقاط بعد إقرار الإعداد لا قبله: ما يُرسَل قبل
  /// `setupComplete` يُرفض، فيضيع أوّلُ ما يقوله الطالب — وهو أسوأُ ما
  /// يضيع، إذ يظنّ أن الجهاز لم يسمعه فيُعيد من أوّله.
  Future<void> _beginSpeaking() async {
    if (_closed || _recorder == null) return;
    _startedAt = DateTime.now();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!_closed) notifyListeners();
    });

    /**
     * ولا تُهيَّأ السمّاعةُ في التسميع.
     *
     * فالجسرُ يطلب من Gemini نصّاً لا صوتاً في هذا الوضع
     * (`responseModalities: ['TEXT']`)، فلا يصل شيءٌ يُشغَّل أصلاً.
     * وتهيئتُها مع ذلك تأخذ جلسةَ صوتٍ من النظام بلا حاجة —
     * و`playAndRecord` على iOS تقطع على التطبيقات الأخرى صوتَها. فمن
     * كان يسمع تلاوةً في تطبيقٍ آخر ثم فتح التسميعَ انقطعت عليه بلا
     * أن نُشغّل نحن شيئاً.
     */
    try {
      if (mode == LiveMode.talk) {
        await pcm.FlutterPcmSound.setup(
          sampleRate: speakerRate,
          channelCount: 1,
          // التشغيلُ والالتقاط معاً: لولا هذه لَخَرَس أحدُهما على iOS
          iosAudioCategory: pcm.IosAudioCategory.playAndRecord,
        );
        await pcm.FlutterPcmSound.setFeedThreshold(_feedFrames);
        pcm.FlutterPcmSound.setFeedCallback(_onFeed);
        _audioReady = true;
      }
    } catch (_) {
      // بلا سمّاعةٍ تبقى الجلسةُ نافعةً في التسميع (نصٌّ لا صوت)،
      // فلا تُقطع — ولكن يُقال للمستخدم إن كان ينتظر جواباً مسموعاً
      if (mode == LiveMode.talk) {
        _error = 'تعذّر تشغيل الصوت — الجلسةُ تعمل بلا سماع';
      }
    }

    try {
      final stream = await _recorder!.startStream(
        const RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: micRate,
          numChannels: 1,
          // بلا كبتِ الصدى يعود صوتُ المساعد إلى الميكروفون فيقاطع نفسَه:
          // يتكلّم، فيسمع كلامَه، فيظنّ الطالبَ قاطعه، فيسكت
          echoCancel: true,
          noiseSuppress: true,
          autoGain: true,
        ),
      );
      _micSub = stream.listen(_onMicChunk, onError: (_) {});
    } catch (_) {
      await _fail('تعذّر تشغيل الميكروفون');
      return;
    }

    _setPhase(LivePhase.listening);
  }

  void _onMicChunk(Uint8List chunk) {
    if (_closed) return;
    _measure(chunk);
    _micBuffer.add(chunk);
    if (_micBuffer.length < _micChunkBytes) return;

    // الإخطارُ مرّةً في العُشر لا مرّةً في كل قطعة: المسجّل يُخرج قِطَعاً
    // أصغرَ من ذلك بكثير، ورسمُ الموجة عشرين مرّةً في الثانية إجهادٌ
    // للشاشة لا تراه العين
    notifyListeners();

    final bytes = _micBuffer.takeBytes();
    _send({
      'realtimeInput': {
        'mediaChunks': [
          {
            'mimeType': 'audio/pcm;rate=$micRate',
            'data': base64Encode(bytes),
          }
        ]
      }
    });
  }

  /// جذرُ متوسّط المربّعات — علوُّ الصوت في هذه القطعة، مُعايَراً إلى ٠..١.
  ///
  /// ويُحسَب هنا ولا يُسأل عنه المسجّل: `getAmplitude` رحلةٌ إلى الطبقة
  /// الأصلية في كل مرّة، والعيّناتُ بين أيدينا أصلاً.
  void _measure(Uint8List chunk) {
    final frames = chunk.lengthInBytes ~/ 2;
    if (frames == 0) return;
    final data = ByteData.sublistView(chunk);
    var sum = 0.0;
    // خطوةٌ من ثماني عيّنات: الموجةُ للعين لا للقياس، ودقّةُ الثُمن تكفيها
    var counted = 0;
    for (var i = 0; i < frames; i += 8) {
      final v = data.getInt16(i * 2, Endian.little) / 32768.0;
      sum += v * v;
      counted++;
    }
    final rms = math.sqrt(sum / counted);
    // جذرٌ آخرُ يرفع الهمسَ إلى ما يُرى: السمعُ لوغاريتميّ والعينُ ليست
    final level = math.min(1.0, math.sqrt(rms) * 1.6);

    _levels.removeAt(0);
    _levels.add(level);
  }

  // ===== السمّاعة =====

  void _enqueueAudio(Uint8List bytes) {
    _playQueue.add(bytes);
    if (_playQueue.isEmpty) return;

    // المضخّةُ تتوقّف حين يفرغ الطابور، فلا تُوقظها إلا وصولُ صوتٍ جديد
    if (_pumpIdle && _audioReady) {
      _pumpIdle = false;
      _onFeed(0);
    }
  }

  void _onFeed(int remaining) {
    if (_closed || !_audioReady) return;
    final batch = _playQueue.take(_feedFrames);
    if (batch.isEmpty) {
      _pumpIdle = true;
      return;
    }
    _pumpIdle = false;
    // بلا `catchError` يصير تعثّرُ الدفعِ استثناءً بلا مُلتقِط يُسقط
    // التطبيق كلَّه — والجلسةُ تحتمل قطعةً ضائعة ولا تحتمل ذلك
    pcm.FlutterPcmSound
        .feed(pcm.PcmArrayInt16.fromList(batch))
        .catchError((_) {});
  }

  /// المقاطعة: يُفرَّغ ما لم يُدفَع بعدُ إلى السمّاعة.
  ///
  /// **ويبقى ذيلٌ لا نملكه**: ما دُفع فعلاً إلى الطبقة الأصلية يُكمل
  /// طريقه — لا واجهةَ في المكتبة لإفراغه. ولذلك لا يُدفَع إليها إلا
  /// عُشرُ ثانية في المرّة، فيكون الذيلُ في حدود ذلك: يُسمَع كمن يقطع
  /// كلمتَه، لا كمن يُكمل جملتَه بعد أن قوطع.
  void _clearAudio() {
    _playQueue.clear();
    _said.clear();
    if (_phase == LivePhase.speaking) _setPhase(LivePhase.listening);
  }

  // ===== الإغلاق =====

  void _send(Map<String, dynamic> payload) {
    final channel = _channel;
    if (channel == null || _closed) return;
    try {
      channel.sink.add(jsonEncode(payload));
    } catch (_) {
      // القناةُ أُغلقت بيننا — `onDone` تتولّى ما بعدها
    }
  }

  Future<void> _fail(String message) async {
    _error = message;
    await stop();
  }

  /// إنهاءُ الجلسة. والخصمُ يقع في الخادم عند إغلاق القناة، لا هنا.
  Future<void> stop() async {
    if (_closed) return;
    _closed = true;

    _ticker?.cancel();
    _ticker = null;
    await _micSub?.cancel();
    _micSub = null;
    try {
      await _recorder?.stop();
    } catch (_) {
      // مسجّلٌ لم يبدأ أصلاً
    }
    await _recorder?.dispose();
    _recorder = null;

    if (_audioReady) {
      pcm.FlutterPcmSound.setFeedCallback(null);
      try {
        await pcm.FlutterPcmSound.release();
      } catch (_) {
        // لم تُهيّأ أصلاً
      }
      _audioReady = false;
    }
    _playQueue.clear();

    await _socketSub?.cancel();
    _socketSub = null;
    try {
      await _channel?.sink.close();
    } catch (_) {
      // أُغلقت قبلُ
    }
    _channel = null;

    _setPhase(LivePhase.ended);
  }

  void _setPhase(LivePhase next) {
    _phase = next;
    notifyListeners();
  }

  @override
  void notifyListeners() {
    // بعد `dispose` تبقى قطعُ الصوت في الطريق ثوانيَ — والإخطارُ بعدها
    // يرمي استثناءً يُسقط الشاشة التي غادرها المستخدم للتوّ
    if (_disposed) return;
    super.notifyListeners();
  }

  bool _disposed = false;

  @override
  void dispose() {
    // `stop` غيرُ متزامنة ولا تُنتظَر هنا، والترتيبُ مقصود: ما قبل أوّل
    // `await` فيها يجري الآن (فتُقطَع الاشتراكات فوراً)، وما بعده يجري
    // وقد صار `_disposed` صحيحاً — فتصير `notifyListeners` لا شيء. ولو
    // عُكس السطران لَأخطَرت `stop` بعد `dispose` فرمت.
    stop();
    _disposed = true;
    super.dispose();
  }
}
