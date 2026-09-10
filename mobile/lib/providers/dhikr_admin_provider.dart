import 'package:flutter/foundation.dart';

import '../models/dhikr.dart';
import '../services/api_service.dart';
import '../services/dhikr_service.dart';
import '../utils/exceptions.dart';

/// تحريرُ الأذكار من لوحة المطوّر: الأبوابُ وأذكارُها، إضافةً وتعديلاً
/// وإخفاءً وترتيباً.
///
/// **وهو غير `DhikrProvider`**: ذاك يقرأ ما يُعرَض على الناس — المعروضَ
/// وحده، من الملفّ المرفق ومن نسخة الجهاز — ويعمل بلا شبكة. وهذا يقرأ
/// **ما في الخادم** مخفيَّه ومعروضَه، ولا معنى له بلا شبكة: من يحرّر
/// أذكارَ الناس يحرّرها في مصدرها لا في نسخته.
///
/// وكلُّ فعلٍ هنا يردّ رسالةَ الخطأ أو `null` عند النجاح — كسائر أفعال
/// اللوحة، فالشاشةُ تعرضها ولا تخترع نصّاً.
class DhikrAdminProvider with ChangeNotifier {
  final ApiService _api = ApiService();

  List<DhikrCategory> _categories = [];
  List<Dhikr> _items = [];
  final Map<String, int> _counts = {};
  final Map<String, int> _activeCounts = {};

  bool _isLoading = false;
  String? _error;

  List<DhikrCategory> get categories => _categories;
  List<Dhikr> get items => _items;
  bool get isLoading => _isLoading;
  String? get error => _error;

  /// أذكارُ بابٍ بترتيبها — مخفيُّها ومعروضُها، فالمحرّرُ يرى ما أخفى
  List<Dhikr> itemsOf(String categoryKey) =>
      _items.where((i) => i.category == categoryKey).toList();

  int countOf(String key) => _counts[key] ?? 0;
  int activeCountOf(String key) => _activeCounts[key] ?? 0;

  Future<void> fetchAll() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _api.get('/admin/dhikr', requiresAuth: true);
      if (res['success'] == true) {
        final data = res['data'] as Map? ?? {};
        _categories = (data['categories'] as List? ?? [])
            .map((e) => DhikrCategory.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList();
        _items = (data['items'] as List? ?? [])
            .map((e) => Dhikr.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList();

        _counts.clear();
        _activeCounts.clear();
        for (final c in (data['categories'] as List? ?? [])) {
          final m = Map<String, dynamic>.from(c as Map);
          _counts['${m['key']}'] = (m['itemCount'] as num?)?.toInt() ?? 0;
          _activeCounts['${m['key']}'] =
              (m['activeItemCount'] as num?)?.toInt() ?? 0;
        }
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب الأذكار';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// يُغلَّف كلُّ فعلٍ به: يُنفَّذ، ثمّ يُعاد الجلب فتستوي الشاشةُ على
  /// ما في الخادم لا على ما ظنّته.
  Future<String?> _run(Future<Map<String, dynamic>> Function() call) async {
    try {
      final res = await call();
      if (res['success'] == true) {
        // وما حُرِّر يُعرَض للناس فوراً: نسخةُ هذا الجهاز تُحدَّث معه،
        // فلا يرى المحرِّرُ في شاشة الأذكار خلافَ ما كتب في لوحته.
        //
        // ويُطلبان معاً لا واحداً بعد واحد: مسارانِ مستقلّان (كشفُ
        // اللوحة ومزامنةُ العامّة) لا يقرأ أحدُهما ما يكتبه الآخر،
        // فتتابعُهما يُضاعف انتظارَ المحرِّر بلا سبب.
        // ووسمُ النوع صريحٌ: المسارانِ يردّان نوعين مختلفين، فلا
        // يُترَك الاستنتاجُ يختار
        await Future.wait<void>([
          fetchAll(),
          DhikrService.instance.refresh(),
        ]);
        return null;
      }
      return '${res['message'] ?? 'تعذّر تنفيذ الطلب'}';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر تنفيذ الطلب';
    }
  }

  // ---------- الأبواب ----------

  Future<String?> saveCategory({
    String? key,
    required String title,
    String? subtitle,
    String? icon,
    String? layout,
    String? kind,
    bool? isActive,
  }) {
    final body = {
      'title': title,
      if (subtitle != null) 'subtitle': subtitle,
      if (icon != null) 'icon': icon,
      if (layout != null) 'layout': layout,
      if (kind != null) 'kind': kind,
      if (isActive != null) 'isActive': isActive,
    };
    return _run(() => key == null
        ? _api.post('/admin/dhikr/categories', body, requiresAuth: true)
        : _api.put('/admin/dhikr/categories/$key', body, requiresAuth: true));
  }

  /// إخفاءُ الباب وأذكارِه — والوثائقُ تبقى فيُمكن ردُّها
  Future<String?> hideCategory(String key) =>
      _run(() => _api.delete('/admin/dhikr/categories/$key', requiresAuth: true));

  Future<String?> restoreCategory(String key) => _run(() => _api.put(
      '/admin/dhikr/categories/$key', {'isActive': true}, requiresAuth: true));

  Future<String?> reorderCategories(List<String> keys) => _run(() => _api.put(
      '/admin/dhikr/categories/order', {'keys': keys}, requiresAuth: true));

  // ---------- الأذكار ----------

  Future<String?> saveItem({
    String? key,
    required String category,
    required String text,
    String? title,
    int? repeat,
    String? source,
    String? virtue,
    String? audioUrl,
    bool? isActive,
  }) {
    final body = {
      'category': category,
      'text': text,
      if (title != null) 'title': title,
      if (repeat != null) 'repeat': repeat,
      if (source != null) 'source': source,
      if (virtue != null) 'virtue': virtue,
      if (audioUrl != null) 'audioUrl': audioUrl,
      if (isActive != null) 'isActive': isActive,
    };
    return _run(() => key == null
        ? _api.post('/admin/dhikr/items', body, requiresAuth: true)
        : _api.put('/admin/dhikr/items/$key', body, requiresAuth: true));
  }

  Future<String?> hideItem(String key) =>
      _run(() => _api.delete('/admin/dhikr/items/$key', requiresAuth: true));

  Future<String?> restoreItem(String key) => _run(() =>
      _api.put('/admin/dhikr/items/$key', {'isActive': true}, requiresAuth: true));

  Future<String?> reorderItems(String category, List<String> keys) =>
      _run(() => _api.put('/admin/dhikr/items/order',
          {'category': category, 'keys': keys}, requiresAuth: true));
}
