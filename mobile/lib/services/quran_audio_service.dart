import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';

import 'api_service.dart';
import 'quran_text_service.dart';

/// قارئٌ ورابطُ تلاوته، كما يصفه الخادم.
@immutable
class Reciter {
  final String key;
  final String name;
  final String note;

  /// قالبُ الرابط، وفيه `{ayah}` موضعُ رقم الآية في الترقيم المتّصل.
  final String urlTemplate;

  const Reciter({
    required this.key,
    required this.name,
    required this.note,
    required this.urlTemplate,
  });

  factory Reciter.fromJson(Map<String, dynamic> j) => Reciter(
        key: '${j['key']}',
        name: '${j['name']}',
        note: '${j['note'] ?? ''}',
        urlTemplate: '${j['url']}',
      );

  String urlForAyah(int continuousNumber) =>
      urlTemplate.replaceAll('{ayah}', '$continuousNumber');
}

/// صوتُ القارئ: من يقرأ، وكيف تُسمَع الآية.
///
/// **ولا يُستضاف الصوتُ على خادمنا.** يُبثّ من شبكةٍ عامّة، فلا نطاقَ
/// تردديّاً يُنفَق ولا ثمنَ يُؤخَذ — ولذلك هي مجّانيةٌ للناس كافّة.
/// وجدولُ القرّاء يُسأل عنه الخادمُ ولا يُكتب في التطبيق: الشبكةُ خارج
/// يدنا، فقارئٌ يُسحَب أو مُضيفٌ يتبدّل يُصلَح في ساعته ولا يُنتظَر له
/// إصدارٌ في متجر.
///
/// **والشاشةُ تحتمل غيابَ الصوت ولا تنكسر به**: مصدرٌ لا نملكه قد
/// يُبطئ أو يُغلق، فيبقى النصُّ والمقابلةُ عاملَين ويُقال للمستخدم إنّ
/// الصوت تعذّر — لا أن تقف الشاشةُ كلُّها على ملفٍّ لم يصل.
class QuranAudioService {
  QuranAudioService._();
  static final QuranAudioService instance = QuranAudioService._();

  final ApiService _api = ApiService();
  final QuranTextService _quran = QuranTextService.instance;
  final AudioPlayer _player = AudioPlayer();

  List<Reciter> _reciters = const [];
  String _defaultKey = '';
  String? _chosenKey;
  Future<void>? _loading;

  List<Reciter> get reciters => _reciters;

  /// القارئُ المختار — وإلا الافتراضيُّ، وإلا أوّلُ من في الجدول.
  Reciter? get reciter {
    if (_reciters.isEmpty) return null;
    for (final key in [_chosenKey, _defaultKey]) {
      if (key == null || key.isEmpty) continue;
      for (final r in _reciters) {
        if (r.key == key) return r;
      }
    }
    return _reciters.first;
  }

  set reciter(Reciter? value) {
    if (value != null) _chosenKey = value.key;
  }

  /// جدولُ القرّاء من الخادم — يُسأل مرّةً في العمر الواحد للتطبيق.
  Future<void> load() {
    if (_reciters.isNotEmpty) return Future.value();
    return _loading ??= _load();
  }

  Future<void> _load() async {
    try {
      final res = await _api.get('/public/quran/reciters');
      if (res['success'] != true) return;
      final data = Map<String, dynamic>.from(res['data'] as Map);
      _reciters = (data['reciters'] as List? ?? [])
          .map((e) => Reciter.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(growable: false);
      _defaultKey = '${data['defaultReciter'] ?? ''}';
    } catch (_) {
      // بلا قرّاء: تُخفى أزرارُ السماع ويبقى سائرُ الشاشة عاملاً
      _reciters = const [];
    } finally {
      _loading = null;
    }
  }

  /// رابطُ تلاوة آيةٍ بعينها، و`null` لما ليس في المصحف أو بلا قارئ.
  String? urlFor(int surah, int ayah) {
    final who = reciter;
    final index = _quran.continuousNumber(surah, ayah);
    if (who == null || index == null) return null;
    return who.urlForAyah(index);
  }

  /// عدّادُ التشغيل — به يُوقَف المقطعُ الجاري حين يُطلَب غيرُه.
  ///
  /// ولولاه لَبقي المقطعُ الأوّل يُتابع آياته في الخلفية بعد أن ضغط
  /// المستخدم «قف» أو اختار مقطعاً آخر: `stop` تقطع الآيةَ الجارية ولا
  /// تقطع الحلقةَ التي تنتظرها.
  int _generation = 0;

  bool get isPlaying => _playing;
  bool _playing = false;

  /// انتظارُ الآية الجارية — يكتمل بانتهائها أو بإيقافها.
  ///
  /// **ويكتمل بالإيقاف كذلك، وهذا موضعُ العطب لو أُهمل**: المشغّلُ
  /// يُشعر بالانتهاء ولا يُشعر به حين يُوقَف، فمن ضغط «قف» تُقطَع
  /// الآيةُ ويبقى الانتظارُ معلّقاً إلى الأبد — فيظلّ الزرُّ يقول
  /// «يُحمَّل…» ولا يعود يعمل.
  Completer<void>? _ayahDone;

  void _releaseWaiter() {
    final waiter = _ayahDone;
    if (waiter != null && !waiter.isCompleted) waiter.complete();
  }

  /// تُسمَع الآية. ويُرفع خطأٌ إن تعذّر، ليُقال للمستخدم ولا يُترك ينتظر.
  Future<void> playAyah(int surah, int ayah) => playRange(surah, ayah, ayah);

  /// تُسمَع آياتُ المقطع واحدةً بعد الأخرى.
  ///
  /// والانتظارُ على `onPlayerComplete` لا على مدّةٍ مقدَّرة: مدّةُ
  /// الآية لا تُعرف قبل تحميلها، والتقديرُ يقطع آخرَها أو يُسكت بينها.
  Future<void> playRange(int surah, int from, int to) async {
    final who = reciter;
    if (who == null) throw const AudioUnavailable();

    final mine = ++_generation;
    _releaseWaiter();
    await _player.stop();
    _playing = true;

    // يُشترَك في الإشعار قبل التشغيل لا بعده: آيةٌ قصيرةٌ قد تنتهي قبل
    // أن يُشترَك، فيُنتظَر إشعارٌ مضى ولا يعود
    final sub = _player.onPlayerComplete.listen((_) => _releaseWaiter());

    try {
      final start = from < to ? from : to;
      final end = from < to ? to : from;
      for (var ayah = start; ayah <= end; ayah += 1) {
        if (mine != _generation) return;
        final url = urlFor(surah, ayah);
        if (url == null) throw const AudioUnavailable();
        _ayahDone = Completer<void>();
        await _player.play(UrlSource(url));
        await _ayahDone!.future;
      }
    } finally {
      await sub.cancel();
      _ayahDone = null;
      if (mine == _generation) _playing = false;
    }
  }

  Future<void> stop() async {
    _generation += 1;
    _playing = false;
    _releaseWaiter();
    await _player.stop();
  }

  Stream<PlayerState> get stateChanges => _player.onPlayerStateChanged;

  void dispose() => _player.dispose();
}

/// لا صوتَ لهذه الآية: لا قارئَ مُحمَّل، أو الآيةُ ليست في المصحف.
class AudioUnavailable implements Exception {
  const AudioUnavailable();

  @override
  String toString() => 'تعذّر صوتُ هذه الآية';
}
