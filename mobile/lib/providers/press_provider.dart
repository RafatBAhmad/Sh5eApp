import 'package:flutter/foundation.dart';

import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// إدارة نظام المطبعة (الجانبان: مالك المطبعة، ومدير الدار).
class PressProvider extends ChangeNotifier {
  final ApiService _api = ApiService();

  bool _loading = false;
  String? _error;
  bool get isLoading => _loading;
  String? get error => _error;

  // ---- جانب المطبعة ----
  Map<String, dynamic>? _myPress; // معلومات مطبعتي (أو null)
  List<dynamic> _linkedDars = [];
  List<dynamic> _orders = [];
  Map<String, dynamic>? get myPress => _myPress;
  List<dynamic> get linkedDars => _linkedDars;
  List<dynamic> get orders => _orders;

  // ---- جانب الدار ----
  Map<String, dynamic>? _darPress; // مطبعة داري (أو null)
  Map<String, dynamic>? get darPress => _darPress;

  void _set(bool v) {
    _loading = v;
    notifyListeners();
  }

  // ============ جانب المطبعة ============

  Future<void> loadMyPress() async {
    _set(true);
    try {
      final res = await _api.get('/press/me', requiresAuth: true);
      _myPress = res['data'];
    } catch (e) {
      _error = 'تعذّر جلب المطبعة';
    } finally {
      _set(false);
    }
  }

  Future<bool> createPress({required String name, String? description}) async {
    _error = null;
    try {
      final res = await _api.post(
        '/press',
        {'name': name, if (description != null && description.isNotEmpty) 'description': description},
        requiresAuth: true,
      );
      if (res['success'] == true) {
        _myPress = res['data'];
        notifyListeners();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إنشاء المطبعة';
      notifyListeners();
      return false;
    }
  }

  Future<bool> regenerateLink() async {
    try {
      final res = await _api.post('/press/me/regenerate-link', {}, requiresAuth: true);
      if (res['success'] == true) {
        _myPress?['linkCode'] = res['data']['linkCode'];
        _myPress?['linkCodeExpiresAt'] = res['data']['linkCodeExpiresAt'];
        _myPress?['linkCodeValid'] = true;
        notifyListeners();
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> loadLinkedDars() async {
    _set(true);
    try {
      final res = await _api.get('/press/me/dars', requiresAuth: true);
      _linkedDars = res['data'] ?? [];
    } catch (_) {
      _error = 'تعذّر جلب الدور';
    } finally {
      _set(false);
    }
  }

  Future<bool> unlinkDar(String instituteId) async {
    try {
      final res = await _api.delete('/press/me/dars/$instituteId', requiresAuth: true);
      if (res['success'] == true) {
        _linkedDars.removeWhere((d) => d['id'] == instituteId);
        notifyListeners();
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  /// **تُجلَب الطلباتُ كلُّها لا صفحتُها الأولى.**
  ///
  /// كان الخادمُ يقصّ عند مئتين بلا خبر، فتغيب عن المطبعة أقدمُ
  /// طلباتها وكأنّها لم تُرسَل — وهي شكواها. فصار يُصفَّح ويُردّ معه
  /// `total`، ويُمشى على صفحاته حتى تتمّ.
  ///
  /// وبحدٍّ أعلى للصفحات: خادمٌ يردّ `hasMore` أبداً — لخللٍ أو لعبثٍ —
  /// لا يُترك يستدرج التطبيقَ إلى دورةٍ لا تنتهي.
  static const _maxOrderPages = 20;

  Future<void> loadOrders({String? status}) async {
    _set(true);
    try {
      final all = <dynamic>[];
      for (var page = 1; page <= _maxOrderPages; page += 1) {
        final res = await _api.get(
          '/press/me/orders',
          requiresAuth: true,
          queryParams: {
            if (status != null) 'status': status,
            'page': '$page',
            'limit': '200',
          },
        );
        final chunk = res['data'];
        if (chunk is! List || chunk.isEmpty) break;
        all.addAll(chunk);
        if (res['hasMore'] != true) break;
      }
      _orders = all;
    } catch (_) {
      _error = 'تعذّر جلب الطلبات';
    } finally {
      _set(false);
    }
  }

  Future<bool> updateOrderStatus(String orderId, String status) async {
    try {
      final res = await _api.put('/press/me/orders/$orderId', {'status': status}, requiresAuth: true);
      if (res['success'] == true) {
        final i = _orders.indexWhere((o) => o['id'] == orderId);
        if (i >= 0) _orders[i]['status'] = status;
        notifyListeners();
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  // ============ جانب الدار ============

  Future<void> loadDarPress() async {
    _set(true);
    try {
      final res = await _api.get('/press/my-dar', requiresAuth: true);
      _darPress = res['data'];
    } catch (_) {
      _error = 'تعذّر جلب المطبعة المرتبطة';
    } finally {
      _set(false);
    }
  }

  Future<bool> linkToPress(String linkCode) async {
    _error = null;
    try {
      final res = await _api.post('/press/link', {'linkCode': linkCode}, requiresAuth: true);
      if (res['success'] == true) {
        _darPress = res['data'];
        notifyListeners();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في الارتباط بالمطبعة';
      notifyListeners();
      return false;
    }
  }

  Future<bool> unlinkFromPress() async {
    try {
      final res = await _api.delete('/press/link', requiresAuth: true);
      if (res['success'] == true) {
        _darPress = null;
        notifyListeners();
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> sendCertificate(String certificateId, {String? notes}) async {
    _error = null;
    try {
      final res = await _api.post(
        '/press/orders',
        {'certificateId': certificateId, if (notes != null && notes.isNotEmpty) 'notes': notes},
        requiresAuth: true,
      );
      if (res['success'] == true) return true;
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إرسال الشهادة';
      notifyListeners();
      return false;
    }
  }
}
