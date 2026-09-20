import 'package:flutter/material.dart';

import '../models/dhikr.dart';
import '../services/dhikr_service.dart';

/// حالُ الأذكار في الشاشة: النصوص، والمسبحة، وتحديثٌ صامت في الخلفية.
class DhikrProvider with ChangeNotifier {
  final DhikrService _service = DhikrService.instance;

  DhikrBundle _bundle = const DhikrBundle();
  Map<String, int> _counters = {};
  bool _loading = false;
  bool _loaded = false;

  /// بذرةُ الاختبار لا تسأل الشبكة: `unawaitedRefresh` يُطلَق ولا يُنتظَر،
  /// فلو سأل الخادمَ في اختبارِ واجهةٍ لَبقي طلبٌ معلّقٌ بعد انتهاء
  /// الاختبار — وذاك عطبٌ يظهر في اختبارٍ آخرَ لا في هذا.
  ///
  /// **وليس هذا خبراً عن انقطاع الشبكة**: لا يرفعه إلّا `seedForTest`،
  /// ولا شأنَ له بجهازٍ بلا اتصال — ذاك يُعالَج في `refresh` نفسِها.
  bool _skipNetworkRefresh = false;

  DhikrBundle get bundle => _bundle;
  bool get isLoading => _loading;
  bool get isEmpty => _bundle.isEmpty;
  List<DhikrCategory> get categories => _bundle.visibleCategories;

  /// وضعُ أذكارٍ جاهزةٍ بلا أصلٍ مرفق ولا قرص — للاختبار وحده.
  ///
  /// قواعدُ المسبحة (الوقوفُ عند العدد، وعدُّ ما تمّ في الباب) تُختبَر
  /// بها، ولولاها لَلزم تشغيلُ حزم الأصول والملفات في اختبار وحدة.
  @visibleForTesting
  void seedForTest(DhikrBundle bundle, {Map<String, int>? counters}) {
    _bundle = bundle;
    if (counters != null) _counters = Map.of(counters);
    _loaded = true;
    _skipNetworkRefresh = true;
  }

  /// كم مرّةً كُبس هذا الذكر اليوم
  int countOf(String key) => _counters[key] ?? 0;

  /// هل أُتمّ عددُه؟
  bool isDone(Dhikr dhikr) => countOf(dhikr.key) >= dhikr.repeat;

  /// كم أُتمّ من أذكار هذا الباب اليوم — يُعرَض على بطاقته
  int doneIn(String categoryKey) => _bundle
      .itemsOf(categoryKey)
      .where(isDone)
      .length;

  /// أوّلُ فتحٍ للشاشة: يُعرَض المرفقُ فوراً ثم يُطلَب التحديث بلا انتظار.
  ///
  /// والترتيب مقصود: القارئ يرى أذكارَه في أول إطار، والشبكةُ تلحق.
  Future<void> load() async {
    if (_loaded) {
      unawaitedRefresh();
      return;
    }
    _loading = true;
    notifyListeners();

    _bundle = await _service.load();
    _counters = await _service.loadCounters();
    _loading = false;
    _loaded = true;
    notifyListeners();

    unawaitedRefresh();
  }

  /// تحديثٌ صامت — لا يُظهر دوّارةً ولا يُعلن خطأً
  void unawaitedRefresh() {
    if (_skipNetworkRefresh) return;
    _service.refresh().then((fresh) {
      if (fresh == null) return;
      _bundle = fresh;
      notifyListeners();
    });
  }

  /// تحديثٌ بطلب القارئ (سحبٌ للأسفل) — يُنتظَر ليُرى أثرُه
  Future<void> refresh() async {
    final fresh = await _service.refresh();
    if (fresh != null) _bundle = fresh;
    notifyListeners();
  }

  /// كبسةٌ على المسبحة — وتقف عند العدد فلا تتجاوزه
  void tap(Dhikr dhikr) {
    final now = countOf(dhikr.key);
    if (now >= dhikr.repeat) return;
    _counters[dhikr.key] = now + 1;
    notifyListeners();
    _service.saveCounters(_counters);
  }

  /// إعادةُ ذكرٍ إلى الصفر
  void resetOne(String key) {
    _counters.remove(key);
    notifyListeners();
    _service.saveCounters(_counters);
  }

  /// إعادةُ بابٍ كاملٍ إلى الصفر
  void resetCategory(String categoryKey) {
    for (final item in _bundle.itemsOf(categoryKey)) {
      _counters.remove(item.key);
    }
    notifyListeners();
    _service.saveCounters(_counters);
  }
}
