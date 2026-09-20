import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart' show rootBundle;
import 'package:path_provider/path_provider.dart';

import '../models/dhikr.dart';
import 'api_service.dart';

/// مصدرُ الأذكار: أصلٌ مرفق، ثم نسخةٌ محفوظة، ثم تحديثٌ من الخادم.
///
/// **الترتيب مقصود**: الباب يجب أن يُفتح في المطار وفي القرية وفي أول
/// ثانيةٍ بعد التثبيت. فالنصوص مرفقةٌ في التطبيق نفسه (`assets/dhikr.json`)
/// فلا ينتظر شبكةً ولا حساباً؛ والمحفوظة تعلوها إن كانت أحدث؛ والخادمُ
/// يُسأل في الخلفية فيُحدِّث ما تغيّر وحده ولا يُعطّل عرضاً.
///
/// ولا قاعدةَ بيانات محلية هنا: النصوص ثلاثون ذكراً في ملفٍ واحد، وربطُ
/// Hive أو SQLite بها يُدخل تبعيةً أصيلة (native) في التطبيق ثمناً لما
/// يفعله ملفُ JSON — وكلفةُ ذلك في البناء والمراجعة أكبر من نفعه.
class DhikrService {
  DhikrService._();
  static final DhikrService instance = DhikrService._();

  final ApiService _api = ApiService();

  static const _assetPath = 'assets/dhikr.json';
  static const _cacheFile = 'dhikr_cache.json';
  static const _countersFile = 'dhikr_counters.json';
  static const _prefsFile = 'dhikr_prefs.json';

  DhikrBundle? _memory;

  /// الأذكار جاهزةً للعرض — من الذاكرة إن قُرئت، وإلا من القرص فالأصل.
  Future<DhikrBundle> load() async {
    if (_memory != null) return _memory!;

    final asset = await _readAsset();
    final cached = await _readCache();

    // المحفوظةُ أحدثُ ما لم تكن بذرةُ الأصل قد ارتفعت نسختُها بتحديث
    // التطبيق — حينها يفوز الأصل ويُبنى عليه ما جاء من الخادم بعده
    DhikrBundle bundle;
    if (cached == null || cached.isEmpty) {
      bundle = asset;
    } else if (asset.version > cached.version) {
      bundle = asset.mergedWith(
        categories: cached.categories,
        items: cached.items,
        syncedAt: cached.syncedAt,
      );
    } else {
      bundle = cached;
    }

    _memory = bundle;
    return bundle;
  }

  /// تحديثٌ من الخادم: يسأل عمّا تغيّر بعد آخر مزامنة ويدمجه.
  ///
  /// ويردّ `null` إن لم يتغيّر شيء أو تعذّر الاتصال — وتعذّرُه ليس خطأً
  /// يُعرَض: الباب يعمل بما عنده، والتحديث زيادة.
  Future<DhikrBundle?> refresh() async {
    final current = await load();
    try {
      final since = current.syncedAt;
      final params = since == null ? null : {'since': since};

      final categoriesRes =
          await _api.get('/public/dhikr/categories', queryParams: params);
      final itemsRes =
          await _api.get('/public/dhikr/items', queryParams: params);

      if (categoriesRes['success'] != true || itemsRes['success'] != true) {
        return null;
      }

      final categories = (categoriesRes['data']?['categories'] as List? ?? [])
          .map((e) => DhikrCategory.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      final items = (itemsRes['data']?['items'] as List? ?? [])
          .map((e) => Dhikr.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();

      // أحدثُ الختمين: لو رجع أحدُ الطلبين فارغاً بقي ختمُه القديم،
      // فالأخذُ بالأحدث يمنع إعادة سؤال ما وصل
      final stamp = _newer(
        '${categoriesRes['data']?['syncedAt'] ?? ''}',
        '${itemsRes['data']?['syncedAt'] ?? ''}',
      ) ?? current.syncedAt;

      if (categories.isEmpty && items.isEmpty && stamp == current.syncedAt) {
        return null;
      }

      final merged = current.mergedWith(
        categories: categories,
        items: items,
        syncedAt: stamp,
      );
      _memory = merged;
      await _writeCache(merged);
      return merged;
    } catch (_) {
      // بلا شبكةٍ أو بخادمٍ متعثّر: يبقى ما عندنا ولا يُزعَج القارئ
      return null;
    }
  }

  /// الأحدثُ من ختمَي مزامنةٍ نصّيين (ISO)، أو null إن خلَوَا
  String? _newer(String a, String b) {
    final x = DateTime.tryParse(a);
    final y = DateTime.tryParse(b);
    if (x == null) return y?.toIso8601String();
    if (y == null) return x.toIso8601String();
    return (x.isAfter(y) ? x : y).toIso8601String();
  }

  Future<DhikrBundle> _readAsset() async {
    try {
      final raw = await rootBundle.loadString(_assetPath);
      return DhikrBundle.fromJson(
          Map<String, dynamic>.from(jsonDecode(raw) as Map));
    } catch (_) {
      // أصلٌ مفقود أو تالف: لا يُسقط الشاشة — تُعرَض فارغةً مع رسالة
      return const DhikrBundle();
    }
  }

  Future<File> _cachePath() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/$_cacheFile');
  }

  Future<DhikrBundle?> _readCache() async {
    try {
      final file = await _cachePath();
      if (!await file.exists()) return null;
      final raw = await file.readAsString();
      return DhikrBundle.fromJson(
          Map<String, dynamic>.from(jsonDecode(raw) as Map));
    } catch (_) {
      return null;
    }
  }

  Future<void> _writeCache(DhikrBundle bundle) async {
    try {
      final file = await _cachePath();
      await file.writeAsString(jsonEncode(bundle.toJson()));
    } catch (_) {
      // تعذّر الحفظ: يُقرأ من الأصل في المرّة القادمة ولا شيء يُكسر
    }
  }

  // ===== المسبحة =====

  /// عدّاداتُ اليوم: مفتاحُ الذكر ← كم مرّةً كُبس.
  ///
  /// وتُحفظ **بيوم**: المسبحة تعود إلى الصفر مع كل يومٍ جديد، فذكرُ
  /// الصباح يُقال كلَّ صباح — ولو بقي العدّاد ممتلئاً من أمس لم يجد
  /// صاحبُه ما يعدّه.
  Future<Map<String, int>> loadCounters() async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/$_countersFile');
      if (!await file.exists()) return {};
      final raw = jsonDecode(await file.readAsString());
      if (raw is! Map) return {};
      if ('${raw['day'] ?? ''}' != _today()) return {};
      final counts = raw['counts'];
      if (counts is! Map) return {};
      return counts.map((k, v) => MapEntry('$k', _asInt(v)));
    } catch (_) {
      return {};
    }
  }

  Future<void> saveCounters(Map<String, int> counters) async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/$_countersFile');
      await file.writeAsString(
          jsonEncode({'day': _today(), 'counts': counters}));
    } catch (_) {
      // العدّاد راحةٌ لا سجلّ: ضياعُه لا يستحق إزعاجاً
    }
  }

  // ===== شكلُ التصفّح =====

  /// أيُقرأ الذكرُ صفحةً صفحة أم تُمرَّر الأذكارُ قائمةً؟
  ///
  /// **ويُحفَظ ولا يُنسى مع كلِّ فتحة**: من اختار الرأسيَّ اختاره لأنّه
  /// يريد أن يرى أذكارَه كلَّها بلا كبس، فلو رجع إلى الصفحات في كلِّ
  /// مرّةٍ لَصار الزرُّ مِعْوَلاً يُعاد كلَّ يوم. ولا يُحفَظ مع العدّادات:
  /// تلك تُمحى مع كلِّ يومٍ جديد، وهذا اختيارٌ يبقى.
  Future<bool> loadVerticalPref() async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/$_prefsFile');
      if (!await file.exists()) return false;
      final raw = jsonDecode(await file.readAsString());
      return raw is Map && raw['vertical'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<void> saveVerticalPref(bool vertical) async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/$_prefsFile');
      await file.writeAsString(jsonEncode({'vertical': vertical}));
    } catch (_) {
      // اختيارُ شكلٍ لا سجلٌّ يُحاسَب عليه: ضياعُه يُعيده إلى الأصل
    }
  }

  static int _asInt(dynamic v) => v is num ? v.toInt() : 0;

  static String _today() {
    final now = DateTime.now();
    return '${now.year}-${now.month}-${now.day}';
  }
}
