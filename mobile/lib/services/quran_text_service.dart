import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;

/// سورةٌ كما يحتاجها المنتقي: رقمُها واسمُها وعددُ آياتها وأوّلُ صفحاتها.
@immutable
class SurahInfo {
  final int number;
  final String name;
  final int ayahs;
  final int firstPage;

  const SurahInfo({
    required this.number,
    required this.name,
    required this.ayahs,
    required this.firstPage,
  });

  factory SurahInfo.fromJson(Map<String, dynamic> j) => SurahInfo(
        number: (j['n'] as num).toInt(),
        name: '${j['name']}',
        ayahs: (j['ayahs'] as num).toInt(),
        firstPage: (j['page'] as num).toInt(),
      );
}

/// المصحفُ المرفق بالتطبيق: نصّان لكلّ آية، أحدهما يُعرَض والآخر يُقابَل.
///
/// **ولمَ نصّان؟** مطبّعُ المقابلة في الخادم يُسقط التشكيل، والألفُ
/// الخنجرية (ـٰ) تشكيلٌ تسقط معه. فالرسمُ العثماني «ٱلصِّرَٰطَ» يصير
/// «الصرط»، والطالبُ يقول «الصراط» — فيُحسَب عليه خطأٌ لم يقع. وهي في
/// ١٢٪ من كلمات المصحف وتُفرّق ٦١٪ من الآيات، فلا يصلح الواحدُ للأمرين:
/// العثمانيُّ يُرى، والإملائيُّ يُقابَل.
///
/// **ولا شبكةَ هنا.** المصحفُ لا يتغيّر، فيُرفَق في التطبيق مرّةً
/// واحدةً: يُفتح الباب في الطائرة وفي القرية وفي أوّل ثانيةٍ بعد
/// التثبيت، ولا تُنفَق رحلةُ شبكةٍ قبل كلّ تلاوة.
///
/// والنصّ من مشروع تنزيل (tanzil.net) بترخيص Creative Commons
/// Attribution 3.0 — وكتلةُ ترخيصه مرفقةٌ في الأصل نفسه وتُعرَض في
/// التطبيق، كما يشترط.
class QuranTextService {
  QuranTextService._();
  static final QuranTextService instance = QuranTextService._();

  static const _assetPath = 'assets/quran.json';

  List<SurahInfo>? _surahs;
  List<String>? _uthmani;
  List<String>? _simple;
  List<int>? _offsets;
  String _license = '';
  int _basmalaWords = 4;
  Future<void>? _loading;

  bool get isLoaded => _surahs != null;

  /// كتلةُ ترخيص النصّ — تُعرَض للمستخدم، وهي شرطُ استعماله.
  String get license => _license;

  List<SurahInfo> get surahs => _surahs ?? const [];

  /// قراءةُ الأصل مرّةً واحدة.
  ///
  /// والتحليلُ في عزلةٍ أخرى (`compute`): مليونان ونصفٌ من الحروف
  /// تُحلَّل في الخيط الرئيس فتُجمّد الواجهةَ جزءاً من الثانية — يراه
  /// المستخدمُ تقطيعاً في اللحظة التي يفتح فيها المنتقي.
  Future<void> load() {
    if (_surahs != null) return Future.value();
    return _loading ??= _load();
  }

  Future<void> _load() async {
    final raw = await rootBundle.loadString(_assetPath);
    adopt(await compute(_decode, raw));
  }

  /// تركيبُ الأصل بعد قراءته — مفصولٌ عن القراءة ليُختبَر بلا حزمة أصول.
  @visibleForTesting
  void adopt(Map<String, dynamic> data) {
    _surahs = (data['surahs'] as List)
        .map((e) => SurahInfo.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList(growable: false);
    _uthmani = (data['uthmani'] as List).cast<String>();
    _simple = (data['simple'] as List).cast<String>();
    _license = '${data['license'] ?? ''}';
    _basmalaWords = (data['basmalaWords'] as num?)?.toInt() ?? 4;

    // فهرسُ أوّل آيةٍ من كلّ سورة — يُحسَب مرّةً، ولولاه لَجُمعت أعدادُ
    // ما قبلها في كلّ مرّةٍ تُطلب فيها آية
    final offsets = <int>[];
    var running = 0;
    for (final s in _surahs!) {
      offsets.add(running);
      running += s.ayahs;
    }
    _offsets = offsets;
  }

  static Map<String, dynamic> _decode(String raw) =>
      Map<String, dynamic>.from(jsonDecode(raw) as Map);

  SurahInfo? surah(int number) {
    final list = _surahs;
    if (list == null || number < 1 || number > list.length) return null;
    return list[number - 1];
  }

  /// رقمُ الآية في الترقيم المتّصل من الفاتحة (١–٦٢٣٦).
  ///
  /// وهو ما تُسمَّى به ملفّاتُ التلاوة على الشبكة التي تُبثّ منها، فلا
  /// جدولَ تحويلٍ بين ترقيمنا وترقيمها.
  int? continuousNumber(int surahNumber, int ayah) {
    final index = _indexOf(surahNumber, ayah);
    return index == null ? null : index + 1;
  }

  /// موضعُ الآية في الترقيم المتّصل، و`null` لما ليس في المصحف.
  int? _indexOf(int surahNumber, int ayah) {
    final offsets = _offsets;
    final info = surah(surahNumber);
    if (offsets == null || info == null) return null;
    if (ayah < 1 || ayah > info.ayahs) return null;
    return offsets[surahNumber - 1] + ayah - 1;
  }

  /// نصُّ الآية بالرسم العثماني — للعرض.
  String? uthmani(int surahNumber, int ayah) =>
      _at(_uthmani, surahNumber, ayah);

  /// نصُّ الآية بالرسم الإملائي — للمقابلة.
  String? simple(int surahNumber, int ayah) => _at(_simple, surahNumber, ayah);

  String? _at(List<String>? list, int surahNumber, int ayah) {
    final index = _indexOf(surahNumber, ayah);
    if (list == null || index == null) return null;
    return _withoutBasmala(list[index], surahNumber, ayah);
  }

  /// البسملةُ مُقحَمةٌ في أوّل كلِّ سورةٍ سوى الفاتحة والتوبة — هكذا
  /// يُصدر تنزيل نصَّه، ويُترك الملفُّ كما هو (شرطُ ترخيصه أن يُنقل
  /// حرفياً)، وتُفصَل هنا عند القراءة.
  ///
  /// **وتُفصَل بعدد الكلمات لا بمطابقة نصّ الفاتحة**: في التين والقدر
  /// تُكتب «بِّسْمِ» بشدّةٍ على الباء إدغاماً لما قبلها، فالمطابقةُ
  /// الحرفية تخطئهما. والعددُ مُتحقَّقٌ منه في المولِّد
  /// (`scripts/build-quran-asset.js`) على السور كلِّها.
  String _withoutBasmala(String text, int surahNumber, int ayah) {
    if (ayah != 1 || surahNumber == 1 || surahNumber == 9) return text;
    final words = text.split(' ');
    if (words.length <= _basmalaWords) return text;
    return words.sublist(_basmalaWords).join(' ');
  }

  /// آياتُ مقطعٍ متتابعة — وتُقلَب الحدودُ إن جاءت مقلوبة.
  List<int> _range(int surahNumber, int from, int to) {
    final info = surah(surahNumber);
    if (info == null) return const [];
    var start = from < to ? from : to;
    var end = from < to ? to : from;
    if (start < 1) start = 1;
    if (end > info.ayahs) end = info.ayahs;
    if (start > end) return const [];
    return [for (var a = start; a <= end; a += 1) a];
  }

  /// نصُّ المقطع بالرسم العثماني — ما يراه الطالب قبل أن يتلو.
  String display(int surahNumber, int from, int to) => _range(surahNumber, from, to)
      .map((a) => uthmani(surahNumber, a) ?? '')
      .where((t) => t.isNotEmpty)
      .join(' ');

  /// موضعُ كلمةٍ من نصّ المقابلة: في أيّ آيةٍ هي، وأين منها.
  ///
  /// `wordIndex` ترتيبُها في `forMatching` — وهو عينُ الترتيب الذي
  /// يردّه الخادمُ في `index`، إذ يقسم النصَّ على المسافات كما يُقسَم
  /// هنا.
  ///
  /// **و`wordInAyah` قد يعود `null` وذلك مقصود.** الرسمان لا يتّفقان
  /// على عدد الكلمات: المنادى يُوصَل في العثماني («يَٰبَنِىٓ») ويُفصَل
  /// في الإملائي («يَا بَنِي»). وقِيس ذلك على المصحف كلِّه فاختلف
  /// العددُ في ٣٦٣ آيةً من ٦٢٣٦ (٥٫٨٪). فإذا اختلف لم يُعرَف أيُّ
  /// كلمةٍ من العثماني تقابل كلمةَ الخطأ — **وإضاءةُ كلمةٍ غير التي
  /// أخطأ فيها أسوأُ من ألّا يُضاء شيء**، إذ تُريه زلّةً لم تقع.
  WordPlace? placeOfWord(int surahNumber, int from, int to, int wordIndex) {
    if (wordIndex < 0) return null;
    var seen = 0;
    for (final ayah in _range(surahNumber, from, to)) {
      final matching = simple(surahNumber, ayah);
      if (matching == null || matching.isEmpty) continue;
      final words = _words(matching);
      if (wordIndex < seen + words) {
        final shown = _words(uthmani(surahNumber, ayah) ?? '');
        return WordPlace(
          ayah: ayah,
          wordInAyah: shown == words ? wordIndex - seen : null,
        );
      }
      seen += words;
    }
    return null;
  }

  static int _words(String text) =>
      text.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).length;

  /// نصُّ المقطع بالرسم الإملائي — ما يُرسَل إلى الخادم ليُقابَل.
  String forMatching(int surahNumber, int from, int to) =>
      _range(surahNumber, from, to)
          .map((a) => simple(surahNumber, a) ?? '')
          .where((t) => t.isNotEmpty)
          .join(' ');
}

/// موضعُ كلمةٍ في المصحف: آيتُها، وترتيبُها فيها إن أمكن.
class WordPlace {
  final int ayah;

  /// ترتيبُ الكلمة في الآية بالرسم العثماني، و`null` إن اختلف
  /// الرسمان في عدد كلماتها (انظر [QuranTextService.placeOfWord]).
  final int? wordInAyah;

  const WordPlace({required this.ayah, this.wordInAyah});
}
