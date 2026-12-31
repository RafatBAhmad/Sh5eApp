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
import 'recitation_recording.dart';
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

  /// عُشرُ ثانية: قدرُ ما يُجمَع من الميكروفون قبل الإرسال. وصِغَرُه
  /// مقصود: كِبَرُه يُبطئ ردَّ المساعد.
  static const int _micChunkBytes = micRate ~/ 10 * 2;

  /// حدودُ ما يُحتفَظ به في مخزن السمّاعة — **وهنا كان التقطّع.**
  ///
  /// كان يُدفَع عُشرُ ثانيةٍ في المرّة والعتبةُ عُشرٌ كذلك، فيبقى مخزنُ
  /// السمّاعة عند مئة مليّ ثانيةٍ **دائماً**: كلَّما هبط عنها طُلبت دفعةٌ
  /// جديدة، فيُنتظَر ردُّ قناة المنصّة، فيُدفَع عُشرٌ آخر. أي أننا كنّا
  /// نُجوّع السمّاعةَ عمداً — ولو كان في طابورنا ثوانٍ مجموعة.
  ///
  /// وأيُّ تأخّرٍ يتجاوز ذلك العُشر يُسمَع فجوةً: تعثُّرُ شبكةٍ، أو جمعُ
  /// مهملات، أو إعادةُ بناءِ الموجة على الشاشة — وكلُّها تقع في العشر
  /// مرّاتٍ في الثانية التي يعمل فيها الميكروفون على الخيط نفسِه.
  ///
  /// فصار المخزنُ يُملأ إلى [_highWaterFrames] كلَّما هبط دون
  /// [_lowWaterFrames]، ويُستعمَل `remaining` الذي كان يصلنا ونُهمله.
  ///
  /// والثمنُ ذيلُ المقاطعة (انظر [_clearAudio]): ما دخل المخزنَ الأصليّ
  /// لا سبيل إلى إفراغه — لا `clear` في المكتبة ولا `stop`. فكان الذيلُ
  /// في حدود عُشر، وصار في حدود نصفِ ثانية. وهذه مقايضةٌ مقصودة: نصفُ
  /// ثانيةٍ بعد أن يبدأ الطالبُ كلامَه أمرٌ يقع في كل مكالمةٍ هاتفية،
  /// أمّا الصوتُ المقطَّع فيجعل الميزةَ كلَّها لا تُحتمَل.
  static const int _lowWaterFrames = speakerRate ~/ 4; // ٢٥٠ms
  static const int _highWaterFrames = speakerRate ~/ 2; // ٥٠٠ms

  /// ولا يبدأ التشغيلُ على أوّل قطعةٍ تصل.
  ///
  /// كان يبدأ، فيسابق الصوتُ الشبكةَ من أوّل نَفَس: تُشغَّل مئةُ مليّ
  /// ثانيةٍ وصلت، ثم يُنتظَر ما بعدها. وهذا يجمع بين سوأتين — يبدأ
  /// مبكّراً ثم ينقطع. فيُجمَع هذا القدرُ أوّلاً ثم يُدفَع.
  static const int _prerollFrames = speakerRate * 3 ~/ 10; // ٣٠٠ms

  WebSocketChannel? _channel;
  StreamSubscription? _socketSub;
  AudioRecorder? _recorder;
  StreamSubscription<Uint8List>? _micSub;
  Timer? _ticker;

  final BytesBuilder _micBuffer = BytesBuilder(copy: false);

  /// نسخةُ التلاوة على القرص — في التسميع وحده (انظر [_beginSpeaking]).
  RecitationRecording? _recording;
  String? _recordingPath;
  final PcmQueue _playQueue = PcmQueue();
  bool _pumpIdle = true;
  bool _audioReady = false;
  bool _closed = false;

  /// أانتهى دورُ المساعد؟ — به يُفتَح قفلُ [_prerollFrames].
  ///
  /// فردٌّ قصير («نعم» أو «أحسنت») قد لا يبلغ ثلاثَ مئة مليّ ثانيةٍ
  /// أصلاً، فلو انتُظرت لَما شُغّل شيءٌ البتّة. وانتهاءُ الدور يقول:
  /// هذا كلُّ ما سيأتي، فادفعْ ما عندك.
  bool _turnDone = false;

  LivePhase _phase = LivePhase.idle;
  String? _error;

  /// سببُ المنع كما يقوله الجسر: 'no_access' | 'expired' | 'insufficient'
  String? _deniedCode;

  /// آخرُ خطأٍ قاطَع به الجسرُ الطالبَ، أو `null` إن لم يكن.
  LiveCorrection? _correction;

  /// أأخذ الجسرُ المقطعَ وصار يتابع؟ — و٠ إن لم يكن
  int _watching = 0;

  DateTime? _startedAt;
  final StringBuffer _heard = StringBuffer();
  final StringBuffer _said = StringBuffer();

  /// آخرُ ما قِيس من علوّ الصوت — تُرسَم به الموجة.
  /// و`growable` ليست زينة: `List.filled` ثابتةُ الطول ترمي عند `removeAt`.
  final List<double> _levels = List<double>.filled(48, 0, growable: true);

  /// مسارُ ملفِّ تلاوةِ الطالب بعد انتهائها، أو `null` إن لم تُحفَظ.
  ///
  /// ولا يُملأ إلا بعد [finishInput] أو [stop]: الملفُّ قبل إغلاقه بلا
  /// ترويسةٍ تقول طولَه، فلا يفتحه مشغّل.
  String? get recordingPath => _recordingPath;

  /// طولُ ما سُجّل من التلاوة.
  Duration get recordedLength => _recording?.duration ?? Duration.zero;

  /// الخطأُ الذي يُقاطَع به الآن — تمحوه الشاشةُ بـ[clearCorrection].
  LiveCorrection? get correction => _correction;

  /// كم كلمةً يتابعها المُقرئ؟ — و٠ إن لم يكن يتابع
  int get watching => _watching;

  /// تُمحى المقاطعةُ بعد أن يراها الطالب ويُتمّ.
  void clearCorrection() {
    if (_correction == null) return;
    _correction = null;
    notifyListeners();
  }

  /// يُخبَر الجسرُ بالمقطع الذي اختاره الطالب، فيصير مُقرئاً يقاطع.
  ///
  /// ويُرسَل بعد `ready` لا قبله: ما يُرسَل قبل أن يُفتَح الاتصالُ
  /// يضيع. والجسرُ يحتجزه ولا يرفعه إلى Google: الحكمُ حسابٌ قاطعٌ
  /// عندنا لا ظنُّ نموذج.
  void expectPassage(String text) {
    if (text.trim().isEmpty) return;
    _expected = text;
    if (_phase == LivePhase.listening || _phase == LivePhase.speaking) {
      _sendExpected();
    }
  }

  String? _expected;

  void _sendExpected() {
    final text = _expected;
    if (text == null) return;
    // و`sh5e` أوّلُ المفاتيح عمداً: الجسرُ يعرف الإطارَ بأوّل حروفه
    // لئلّا يُفكَّك JSON لكلّ قطعة صوت
    _send({'sh5e': 'expect', 'text': text});
  }

  LivePhase get phase => _phase;
  String? get error => _error;
  String? get deniedCode => _deniedCode;
  bool get isLive =>
      _phase == LivePhase.listening || _phase == LivePhase.speaking;

  /// ما سمعه الجسرُ من الطالب نصّاً — هو مدخلُ المقابلة في التسميع.
  ///
  /// **وللتفريغ قناتان، لا واحدة — وهذا ما أعطب التسميع.**
  ///
  /// بنيتُ الوضعَ على `inputTranscription`: ترجمةُ ما يدخل، مستقلّةً عن
  /// ردّ النموذج. وهي الصحيحةُ في نموذج محادثةٍ يُنصت ثم يُجيب.
  ///
  /// أمّا نموذجُ التفريغ فالتفريغُ **هو ردُّه**: يصل في
  /// `modelTurn.parts[].text` لا في ترجمة الإدخال. وذاك يمضي إلى
  /// [said] — فيبقى [heard] فارغاً، ويُقال للطالب «لم يصل شيءٌ من
  /// تلاوتك» **وقد وصل كلُّه** وهو في الحقل المجاور.
  ///
  /// فيُقرأ من القناتين: ترجمةُ الإدخال أولاً إن جاءت، وإلا فردُّ
  /// النموذج. ولا يُجمعان لئلّا يُحسَب النصُّ مرّتين لو جاءتا معاً،
  /// فتمتلئ المقابلةُ بكلماتٍ «زائدة» لا وجودَ لها.
  String get heard => pickTranscript(
        _heard.toString().trim(),
        _said.toString().trim(),
        mode,
      );

  /// أيُّ القناتين تُقرأ؟ — قاعدةٌ خالصة تُختبَر بلا شبكةٍ ولا ميكروفون.
  ///
  /// وهي في دالّةٍ لتُختبَر: خطؤها لا يُرى في شاشةٍ ولا يرمي استثناءً،
  /// وإنما يُقال للطالب «لم يصل شيءٌ من تلاوتك» وقد وصلت كلُّها.
  @visibleForTesting
  static String pickTranscript(String input, String reply, LiveMode mode) =>
      (input.isNotEmpty || mode != LiveMode.recite) ? input : reply;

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
    _heardAnything = false;
    _deniedCode = null;
    _correction = null;
    _watching = 0;
    _voiceAt = null;
    _voiceSinceCut = false;
    _voicingNow = false;
    // وأرضيّةُ الضجيج تُستأنف لكلّ جلسة: المكانُ يتبدّل بين تلاوةٍ وأخرى
    _floor = 0.01;
    _cutAt = DateTime.now();
    _closed = false;
    _heard.clear();
    _said.clear();
    // وحالُ المضخّة تُردّ إلى أوّلها: `stop` تُفرغ الطابور ولا تلمس هذين،
    // فجلسةٌ ثانيةٌ على الكائن نفسِه كانت تبدأ بمضخّةٍ تحسب نفسَها تعمل
    // فلا تُوقَظ أبداً — ولا يُسمَع في الثانية صوت
    _pumpIdle = true;
    _turnDone = false;
    _playQueue.clear();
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
      // **وجلسةٌ ماتت قبل أن تحيا ليست جلسةً تمّت.**
      //
      // كانت القناةُ إذا أُغلقت قبل أن يصل شيءٌ انتهت الجلسةُ في صمت،
      // فيرى الطالبُ «تم حفظ التسجيل» وحدَها ويظنّ أنه أخطأ أو أنّ
      // صوتَه لم يُسمَع. والصمتُ أسوأُ من رسالة عطل.
      onDone: () {
        if (!_closed && !_heardAnything) {
          _fail('انقطعت الجلسةُ قبل أن تبدأ — العطلُ من الخدمة لا منك');
          return;
        }
        stop();
      },
      cancelOnError: false,
    );
  }

  // ===== ما يصل من الجسر =====

  /// أوصل من الجلسة شيءٌ قطُّ؟ به يُفرَّق العطلُ من الانتهاء السويّ
  bool _heardAnything = false;

  void _onFrame(dynamic raw) {
    _heardAnything = true;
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
        // الجسرُ وصل إلى Gemini وأرسل الإعداد — ننتظر إقراره.
        // والمقطعُ يُرسَل الآن: قبل هذا لا قناةَ يمضي فيها.
        _sendExpected();
        break;
      case 'watching':
        _watching = msg['words'] is int ? msg['words'] as int : 0;
        notifyListeners();
        break;
      case 'correct':
        // **ولا تُزاحم مقاطعةٌ مقاطعة**: من رأى الأولى لم يُتمّها بعد،
        // وإبدالُها بالثانية يُريه خطأً ثانياً ولم يفهم الأول.
        if (_correction == null) {
          _correction = LiveCorrection(
            kind: '${msg['kind'] ?? 'missed'}',
            expected: '${msg['expected'] ?? ''}',
            said: msg['said'] is String ? msg['said'] as String : null,
            index: msg['index'] is int ? msg['index'] as int : 0,
            word: msg['word'] is String ? msg['word'] as String : '',
            rule: msg['rule'] is String ? msg['rule'] as String : '',
          );
          notifyListeners();
        }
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

    // **وحدُّ الدور فراغٌ في النصّ.**
    //
    // نصُّ كلِّ دورٍ يصل وحدَه، وكان يُلصَق بالذي قبله كما هو — فتندمج
    // آخرُ كلمةٍ في الدور بأوّل كلمةٍ في الذي يليه: «الرحيمالكوثر».
    // وكلمةٌ ملتصقةٌ تُحسَب خطأً مرّتين: متروكةٌ وزائدة. فيُفصَل.
    if (content['generationComplete'] == true
        || content['turnComplete'] == true) {
      _separate();
    }

    if (content['turnComplete'] == true) {
      // انتهى ما سيأتي، فيُدفَع الباقي ولو كان دون عتبة التجميع —
      // وبلا هذا يبقى ردٌّ قصيرٌ في الطابور لا يُسمَع أبداً
      _turnDone = true;
      _startPumpIfReady();
      // ومن ينتظر آخرَ التفريغ يُوقَظ الآن لا بانقضاء المهلة
      if (_finalWait != null && !_finalWait!.isCompleted) {
        _finalWait!.complete();
      }
      if (_phase == LivePhase.speaking) _setPhase(LivePhase.listening);
    }
  }

  /// فراغٌ يُفصَل به دورٌ عن دور — ولا يُكرَّر ولا يُبدأ به.
  void _separate() {
    for (final buffer in [_heard, _said]) {
      final text = buffer.toString();
      if (text.isEmpty || text.endsWith(' ') || text.endsWith('\n')) continue;
      buffer.write(' ');
    }
  }

  /// إنهاءُ الإدخال وانتظارُ ما تبقّى من التفريغ — قبل الإغلاق.
  ///
  /// **وكانت القناةُ تُغلق فوراً**، فيُقرأ ما وصل حتى تلك اللحظة ويضيع
  /// ما بعده. والتفريغُ يتأخّر عن الصوت بطبعه: آخرُ كلمةٍ تُنطق تحتاج
  /// أن يفرغ منها المحرّك. فمن أنهى تلاوتَه وضغط فوراً فقَدَ آخرَها،
  /// **ومن تلا في صمتٍ ثم ضغط بسرعةٍ لم يجد شيئاً البتّة.**
  ///
  /// و`audioStreamEnd` هو ما يقول للمحرّك: انتهى الصوت، فأخرِجْ ما
  /// عندك (والوثيقة تشترط له كشفَ النشاط التلقائي، وهو الأصل).
  Future<void> finishInput({
    Duration wait = const Duration(seconds: 5),
  }) async {
    if (_closed) return;

    // يُقطَع الميكروفون أولاً: ما يُرسَل بعد إعلان انتهاء الصوت يفتح
    // مجرىً جديداً فينتظر المحرّكُ كلاماً لا يأتي
    await _micSub?.cancel();
    _micSub = null;
    try {
      await _recorder?.stop();
    } catch (_) {
      // مسجّلٌ لم يبدأ
    }
    await _sealRecording();

    // ويُقال `audioStreamEnd` في الوضعين: الجسرُ هو الذي يعرف أعُطِّل
    // الكشفُ التلقائيُّ أم لا، وهو يترجمه إلى `activityEnd` إن لزم.
    // ولا يُعلَّق عملُ التسميع على نسخةِ التطبيق في جهاز الطالب.
    _send({
      'realtimeInput': {'audioStreamEnd': true}
    });

    final waiter = Completer<void>();
    _finalWait = waiter;
    try {
      await waiter.future.timeout(wait);
    } catch (_) {
      // انقضت المهلة ولم يُعلَن انتهاء الدور: يُؤخَذ ما وصل، ولا
      // تُحبَس الشاشةُ على محرّكٍ لا يردّ
    }
    _finalWait = null;
  }

  /// من ينتظر انتهاء الدور بعد [finishInput]
  Completer<void>? _finalWait;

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
        await pcm.FlutterPcmSound.setFeedThreshold(_lowWaterFrames);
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

    // ونسخةُ التلاوةِ للتسميع وحده: في المحادثة كلامٌ لا يُسمَّع فلا
    // يُحفَظ، وحفظُ صوتِ الناس بلا أن ينفعهم ليس من شأننا
    if (mode == LiveMode.recite) {
      _recording = await RecitationRecording.open(sampleRate: micRate);
      if (_closed) {
        await _recording?.close();
        _recording = null;
        return;
      }
    }

    try {
      // ولا `const` هنا: التكبيرُ يتبع الوضع، والوضعُ لا يُعرَف
      // قبل التشغيل
      final stream = await _recorder!.startStream(
        RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: micRate,
          numChannels: 1,
          // بلا كبتِ الصدى يعود صوتُ المساعد إلى الميكروفون فيقاطع نفسَه:
          // يتكلّم، فيسمع كلامَه، فيظنّ الطالبَ قاطعه، فيسكت
          echoCancel: true,
          noiseSuppress: true,
          // **والتكبيرُ التلقائيُّ يُطفأ في التسميع.**
          //
          // هو يرفع الداخلَ حتى يبلغ مستوىً صالحاً، فيرفع الصمتَ معه
          // — فلا يبقى في الموجة فرقٌ بين الوقفة والتلاوة، ولا
          // تُكتشَف وقفةٌ تُقطَع عندها دورٌ، ولا يصل التفريغ. وأمّا
          // المحادثةُ فلا وقفاتٍ تُقاس فيها، والرفعُ فيها نافع.
          autoGain: mode == LiveMode.talk,
        ),
      );
      _micSub = stream.listen(_onMicChunk, onError: (_) {});
    } catch (_) {
      await _fail('تعذّر تشغيل الميكروفون');
      return;
    }

    _setPhase(LivePhase.listening);
  }

  /// آخرُ لحظةٍ سُمع فيها صوتٌ فوق عتبة الكلام
  DateTime? _voiceAt;

  /// أوصل صوتٌ منذ آخر حدِّ دور؟ — لا تُقطَع دورٌ فارغ
  bool _voiceSinceCut = false;

  /// متى قُطع الدورُ آخرَ مرّة؟
  DateTime _cutAt = DateTime.now();

  /// أدنى ما يُعَدُّ كلاماً مهما هبط ضجيجُ المكان — حارسٌ أسفلُ لا عتبة.
  ///
  /// فالعتبةُ الحقيقيّةُ متكيّفة (انظر [_floor])، ولولا هذا الحارس
  /// لَانحدرت في غرفةٍ ساكنةٍ حتى يصير أنينُ الهواء كلاماً.
  static const double _minVoiceRms = 0.012;

  /// أرضيّةُ الضجيج كما تُقاس من المكان نفسِه — **وبها عُرف الصمتُ أصلاً.**
  ///
  /// كانت العتبةُ عدداً ثابتاً (٠٫٠٢)، وكان المسجّلُ يعمل بتكبيرٍ
  /// تلقائيّ (`autoGain`) يرفع كلَّ ما يدخل حتى يبلغ مستوىً صالحاً —
  /// **فيرتفع الصمتُ نفسُه فوق العتبة**. فلا تُكتشَف وقفةٌ قطّ، ولا
  /// يُقطَع دورٌ إلا بحدّ الطول، فلا يصل التفريغُ إلا كلَّ اثنتي عشرةَ
  /// ثانية. وهو عينُ ما شكا منه رأفت: «بطيءٌ في تحويل الصوت كلمات».
  ///
  /// فأُطفئ التكبيرُ في التسميع، وصارت العتبةُ تتبع أهدأَ ما يُسمَع في
  /// المكان: تهبط سريعاً إلى السكون وترتفع بطيئاً، فلا يرفعها نَفَسُ
  /// التلاوة نفسُه.
  double _floor = 0.01;

  /// عتبةُ الكلام الآن: ضِعفا أرضيّة الضجيج، ولا تقلّ عن الحارس
  double get _voiceRms => voiceThreshold(_floor);

  /// وقفةٌ بهذا الطول تُعَدُّ انتهاءَ عبارة.
  ///
  /// وهي وقفةُ القارئ على رأس الآية — وتُقاس بأقصرَ منها عمداً: ما
  /// بين نَفَسين في التلاوة المرتَّلة أقلُّ من نصف ثانيةٍ كثيراً، ومن
  /// انتظر الطويلَ منها لم يُفرَّغ له شيءٌ حتى يفرغ من المقطع كلِّه.
  static const Duration _pause = Duration(milliseconds: 420);

  /// وكلامٌ متّصلٌ بهذا الطول يُقطَع عند أوّل هدأةٍ تقع بعده
  static const Duration _maxTurn = Duration(seconds: 5);

  /// وهذا سقفٌ لا يُنتظَر عنده شيء: يُقطَع ولو في وسط الكلمة.
  ///
  /// **والفرقُ بين الحدّين ليس زينة**: القطعُ في وسط كلمةٍ يشطرها
  /// شطرين في التفريغ، فيُحسَبان خطأين لم يقعا. فيُنتظَر أوّلُ هدأةٍ
  /// بعد الخمس، ولا يُنتظَر إلى ما لا نهاية.
  static const Duration _hardTurn = Duration(seconds: 9);

  /// أكان آخرُ ما قِيس كلاماً؟ — به يُعرَف موضعُ القطع الآمن
  bool _voicingNow = false;

  /// **التفريغُ لا يصل إلّا في آخر الدور**، والدورُ هنا بيدنا.
  ///
  /// فلو تُركت التلاوةُ دوراً واحداً لَما وصل حرفٌ قبل «انتهيتُ»: يرى
  /// الطالبُ «…» في شريط «أسمعك» طولَ تلاوته، ولا يملك المُقرئُ أن
  /// يقاطع لأنه لا يسمع شيئاً بعد. وهذا ما وقع فعلاً.
  ///
  /// فيُقطَع الدورُ عند وقفة الطالب — وهي موضعُ المقاطعة الطبيعيّ:
  /// المُقرئ يُصحّح عند رأس الآية لا في وسط الكلمة. ويُقطَع كذلك إن
  /// طال الوصلُ، لئلّا يتلوَ صفحةً كاملةً بلا تصحيح.
  void _cutTurnIfPaused() {
    if (mode != LiveMode.recite || _closed) return;
    final now = DateTime.now();
    final voiceAt = _voiceAt;

    final paused = _voiceSinceCut &&
        voiceAt != null &&
        now.difference(voiceAt) >= _pause;
    // **وحدُّ الطول لا يُعلَّق على سماع صوت.**
    //
    // فعتبةُ الصوت ظنٌّ مهما تكيّفت: طالبٌ يُسِرُّ بالتلاوة في مكانٍ
    // ضاجٍّ قد لا يبلغها قطّ، فلا يُقطَع دورٌ أبداً، فلا يصل من
    // التفريغ حرفٌ، فلا يُقاطَع ولا يُرى في «أسمعك» شيءٌ — ويعود
    // العطبُ الذي أُصلح كأنّ شيئاً لم يكن، ولا دليلَ عليه في الشاشة.
    //
    // فيُقطَع على كلّ حال: عند أوّل هدأةٍ بعد [_maxTurn]، وبلا هدأةٍ
    // عند [_hardTurn].
    if (!shouldCutTurn(
      paused: paused,
      sinceCut: now.difference(_cutAt),
      voicing: _voicingNow,
    )) {
      return;
    }

    _voiceSinceCut = false;
    _cutAt = now;
    _send({'sh5e': 'segment'});
  }

  /// أيُقطَع الدورُ الآن؟ — حسابٌ خالصٌ أُفرد ليُختبَر بلا ميكروفون.
  ///
  /// وثلاثةُ أبوابٍ له: وقفةُ الطالب، وطولُ الوصل مع هدأةٍ تقع، وطولٌ
  /// لا يُنتظَر بعده شيء. وخطؤه لا يرمي استثناءً ولا يُرى في الشاشة:
  /// يبطُؤ التفريغُ وحدَه، أو تُشطَر كلمةٌ شطرين.
  @visibleForTesting
  static bool shouldCutTurn({
    required bool paused,
    required Duration sinceCut,
    required bool voicing,
  }) {
    if (paused) return true;
    if (sinceCut >= _hardTurn) return true;
    return sinceCut >= _maxTurn && !voicing;
  }

  /// أرضيّةُ الضجيج بعد هذه القياسة — تهبط سريعاً وترتفع بطيئاً.
  ///
  /// وأُفردت لتُختبَر: سرعةُ الهبوط وبطءُ الصعود هما كلُّ الفرق بين
  /// عتبةٍ تتبع سكونَ الغرفة وأخرى يرفعها نَفَسُ التلاوة نفسُه.
  @visibleForTesting
  static double nextFloor(double floor, double rms) => rms < floor
      ? floor * 0.7 + rms * 0.3
      : floor * 0.995 + rms * 0.005;

  /// عتبةُ الكلام عند أرضيّةٍ بعينها
  @visibleForTesting
  static double voiceThreshold(double floor) =>
      math.max(_minVoiceRms, floor * 2.5);

  void _onMicChunk(Uint8List chunk) {
    if (_closed) return;
    _measure(chunk);
    // تُكتَب كلُّ قطعةٍ هنا لا بعد العتبة: ما دون العشر الأخيرِ من
    // الثانية يُرسَل عند الإنهاء ويُحسَب في المقابلة، فلو كُتب بعد
    // العتبةِ وحدَها لَسمع الطالبُ تلاوتَه مبتورةَ الآخر
    _recording?.add(chunk);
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

    // وبعد الصوت لا قبلَه: حدُّ الدور يقع خلف ما سُمع، لا أمامه
    _cutTurnIfPaused();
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
    // به يُعرَف الكلامُ من الصمت، فتُقطَع الأدوارُ عند الوقفات
    // أرضيّةُ الضجيج قبل الحكم: تهبط سريعاً وترتفع بطيئاً، فتتبع
    // أهدأَ ما في المكان لا متوسّطَ ما فيه
    _floor = nextFloor(_floor, rms);
    _voicingNow = rms >= _voiceRms;
    if (_voicingNow) {
      _voiceAt = DateTime.now();
      _voiceSinceCut = true;
    }
    // جذرٌ آخرُ يرفع الهمسَ إلى ما يُرى: السمعُ لوغاريتميّ والعينُ ليست
    final level = math.min(1.0, math.sqrt(rms) * 1.6);

    _levels.removeAt(0);
    _levels.add(level);
  }

  // ===== السمّاعة =====

  /// كم عيّنةً تُدفَع الآن، وفي المخزن [remaining] وفي الطابور [queued]؟
  ///
  /// حسابٌ خالصٌ أُفرد ليُختبَر: هو الفرقُ بين سمّاعةٍ ممتلئةٍ وأخرى
  /// تُجوَّع، ولا شيءَ في الشاشة يقول أيَّهما جرى.
  @visibleForTesting
  static int feedSize(int remaining, int queued) {
    final room = _highWaterFrames - remaining;
    if (room <= 0) return 0;
    return math.min(room, queued);
  }

  /// أيبدأ التشغيلُ الآن؟ — إمّا اجتمع ما يكفي، وإمّا انتهى الدورُ فلا
  /// مزيدَ يُنتظَر.
  @visibleForTesting
  static bool shouldStartPump(int queued, bool turnDone) =>
      queued >= _prerollFrames || (turnDone && queued > 0);

  void _enqueueAudio(Uint8List bytes) {
    // أوّلُ صوتٍ يصل والمضخّةُ ساكنةٌ بعد دورٍ انتهى: هذا دورٌ جديد،
    // فيُستأنَف التجميعُ قبل التشغيل
    if (_turnDone && _pumpIdle) _turnDone = false;

    _playQueue.add(bytes);
    _startPumpIfReady();
  }

  /// المضخّةُ تتوقّف حين يفرغ الطابور، فلا تُوقظها إلا هذه
  void _startPumpIfReady() {
    if (!_pumpIdle || !_audioReady || _closed) return;
    if (!shouldStartPump(_playQueue.frames, _turnDone)) return;
    _pumpIdle = false;
    _onFeed(0);
  }

  void _onFeed(int remaining) {
    if (_closed || !_audioReady) return;
    final batch = _playQueue.take(feedSize(remaining, _playQueue.frames));
    if (batch.isEmpty) {
      // ولا يُعاد نداؤنا بعد هذا: المكتبةُ تُسلّح الحدثَ مع كل `feed`
      // لا مع كل نداء — فمن لم يدفع لم يُوقَظ، و[_startPumpIfReady] هي
      // البابُ الوحيد للعودة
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
    // ولا يُمحى النصُّ في التسميع: هو التلاوةُ نفسُها لا ترجمةُ صوتٍ
    // قُوطِع. ومحوُه هناك يُتلف ما جُمع من حزب الطالب في لحظة
    if (mode == LiveMode.talk) _said.clear();
    // وما يأتي بعد المقاطعة دورٌ جديد يُجمَّع قبل تشغيله كسائر الأدوار
    _turnDone = false;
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

    // من ينتظر آخرَ التفريغ لا يُترك ينتظر قناةً أُغلقت — انقطاعُ
    // الاتصال جوابٌ كانتهاء الدور، وأسرعُ من المهلة
    if (_finalWait != null && !_finalWait!.isCompleted) {
      _finalWait!.complete();
    }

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
    await _sealRecording();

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

  /// يُغلَق ملفُّ التلاوةِ وتُكتَب ترويستُه — مرّةً واحدةً ولو نودي
  /// مرّتين: [finishInput] تسبق [stop] في الشاشة، وقد تُستدعى [stop]
  /// وحدَها إذا أُلغيت الجلسةُ قبل تمامها.
  Future<void> _sealRecording() async {
    final recording = _recording;
    if (recording == null) return;
    _recordingPath = await recording.close();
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

/// خطأٌ قاطَع به المُقرئُ الطالبَ في أثناء تلاوته.
///
/// والحكمُ فيه حسابٌ قاطعٌ في الخادم (`liveCorrector`) لا ظنُّ نموذج:
/// يُقابَل نصُّ التفريغ بنصّ المصحف كلمةً بكلمة، ولا يُقاطَع على كلمةٍ
/// حتى تُؤكَّد بما بعدها.
class LiveCorrection {
  /// 'missed' كلمةٌ تُركت، أو 'wrong' كلمةٌ أُبدلت بغيرها، أو
  /// 'elsewhere' تلاوةٌ من غير المقطع، أو **'haraka'** حركةٌ أو حرفٌ
  /// لم يُنطَق كما كُتب — وهذه وحدَها من محرّك التجويد لا من النصّ
  final String kind;

  /// الكلمةُ الصوابُ بالرسم العثماني — وفي الحركة: الفونيمُ المنتظَر
  final String expected;

  /// ما قاله الطالبُ مكانَها، و`null` في المتروكة
  final String? said;

  /// موضعُ الكلمة من المقطع المختار
  final int index;

  /// الكلمةُ التي وقع فيها خطأُ الحركة بالرسم العثماني — وفارغةٌ في
  /// أخطاء النصّ: هي نفسُها [expected] هناك
  final String word;

  /// اسمُ الحكم إن كان للخطأ حكمٌ يُسمّى
  final String rule;

  const LiveCorrection({
    required this.kind,
    required this.expected,
    required this.said,
    required this.index,
    this.word = '',
    this.rule = '',
  });

  bool get isMissed => kind == 'missed';

  /// أهذا خطأُ نطقٍ لا خطأُ نصّ؟ — يُعرَض عرضاً آخر
  bool get isHaraka => kind == 'haraka';
}
