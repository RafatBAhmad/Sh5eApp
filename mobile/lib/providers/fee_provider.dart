import 'package:flutter/foundation.dart';

import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// **رسومُ الطلاب — من دفع، ومن تأخّر، وكم بقي.**
///
/// والشهرُ يُحمَل صريحاً (`year`/`month`) لا يُشتقّ من اليوم: صاحبُ
/// الدار يُراجع شهراً مضى فيقرأ حالَه كما كان، ويُسجّل عنه دفعةً
/// تأخّرت.
class FeeProvider extends ChangeNotifier {
  final ApiService _api = ApiService();

  bool _loading = false;
  String? _error;
  bool get isLoading => _loading;
  String? get error => _error;

  int _year = DateTime.now().year;
  int _month = DateTime.now().month;
  int get year => _year;
  int get month => _month;

  Map<String, dynamic> _settings = const {};
  List<Map<String, dynamic>> _rows = const [];
  Map<String, dynamic> _summary = const {};

  /// إعدادُ الدار: `enabled` و`amount` و`currency` و`dueDay`
  Map<String, dynamic> get settings => _settings;
  List<Map<String, dynamic>> get rows => _rows;
  Map<String, dynamic> get summary => _summary;

  bool get enabled => _settings['enabled'] == true;
  String get currency => '${_settings['currency'] ?? ''}';

  /// صفوفُ حالٍ بعينها — «من لم يدفع» و«المتأخّرون» تُبنى منها
  List<Map<String, dynamic>> whereState(Set<String> states) =>
      _rows.where((r) => states.contains('${r['state']}')).toList();

  void _set(bool v) {
    _loading = v;
    notifyListeners();
  }

  /// مبلغٌ يُقرأ: «١٢٠ شيكل»، و«—» لما لا مبلغَ له
  String money(dynamic value) {
    final n = num.tryParse('${value ?? ''}');
    if (n == null) return '—';
    // ولا كسرَ في العدد الصحيح: «١٠٠» لا «١٠٠٫٠»
    final text = n == n.roundToDouble() ? '${n.round()}' : '$n';
    return currency.isEmpty ? text : '$text $currency';
  }

  Future<void> load({int? year, int? month}) async {
    if (year != null) _year = year;
    if (month != null) _month = month;
    _error = null;
    _set(true);
    try {
      final res = await _api.get(
        '/fees/status',
        queryParams: {'year': '$_year', 'month': '$_month'},
        requiresAuth: true,
      );
      if (res['success'] == true) {
        final d = res['data'] ?? const {};
        _settings = Map<String, dynamic>.from(d['settings'] ?? const {});
        _rows = List<Map<String, dynamic>>.from(d['rows'] ?? const []);
        _summary = Map<String, dynamic>.from(d['summary'] ?? const {});
      } else {
        _error = '${res['message'] ?? 'تعذّر جلب حال الرسوم'}';
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب حال الرسوم';
    } finally {
      _set(false);
    }
  }

  /// تسجيلُ دفعة. و`amount` فارغاً يعني **الباقي عليه** — يحسبه الخادم.
  Future<bool> pay(String studentId, {num? amount, String? note}) async {
    _error = null;
    try {
      final res = await _api.post(
        '/fees/pay',
        {
          'studentId': studentId,
          'year': _year,
          'month': _month,
          if (amount != null) 'amount': amount,
          if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        },
        requiresAuth: true,
      );
      if (res['success'] == true) {
        await load();
        return true;
      }
      _error = '${res['message'] ?? 'تعذّر تسجيل الدفعة'}';
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر تسجيل الدفعة';
      return false;
    }
  }

  /// تذكيرُ المتأخّرين — كلِّهم، أو من اختِيروا بأعيانهم.
  /// @returns عددُ من ذُكِّر، و`null` إن تعذّر
  Future<int?> remind({List<String>? studentIds}) async {
    _error = null;
    try {
      final res = await _api.post(
        '/fees/remind',
        {
          'year': _year,
          'month': _month,
          if (studentIds != null) 'studentIds': studentIds,
        },
        requiresAuth: true,
      );
      if (res['success'] == true) {
        return (res['data']?['reminded'] as num?)?.toInt() ?? 0;
      }
      _error = '${res['message'] ?? 'تعذّر إرسال التذكير'}';
      return null;
    } on AppException catch (e) {
      _error = e.message;
      return null;
    } catch (_) {
      _error = 'تعذّر إرسال التذكير';
      return null;
    }
  }

  /// إعدادُ الرسوم — للإدارة
  Future<bool> saveSettings({
    bool? enabled,
    num? amount,
    String? currency,
    int? dueDay,
  }) async {
    _error = null;
    try {
      final res = await _api.put(
        '/fees/settings',
        {
          if (enabled != null) 'enabled': enabled,
          if (amount != null) 'amount': amount,
          if (currency != null) 'currency': currency,
          if (dueDay != null) 'dueDay': dueDay,
        },
        requiresAuth: true,
      );
      if (res['success'] == true) {
        _settings = Map<String, dynamic>.from(
            res['data']?['settings'] ?? _settings);
        notifyListeners();
        await load();
        return true;
      }
      _error = '${res['message'] ?? 'تعذّر حفظ الإعداد'}';
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر حفظ الإعداد';
      return false;
    }
  }

  /// **رسمُ طالبٍ خاصّ** — `null` يُرجعه إلى رسم الدار، و`0` يُعفيه
  Future<bool> setStudentFee(String studentId, num? amount) async {
    _error = null;
    try {
      final res = await _api.put(
        '/fees/student/$studentId',
        {'amount': amount},
        requiresAuth: true,
      );
      if (res['success'] == true) {
        await load();
        return true;
      }
      _error = '${res['message'] ?? 'تعذّر حفظ الرسم'}';
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر حفظ الرسم';
      return false;
    }
  }
}
