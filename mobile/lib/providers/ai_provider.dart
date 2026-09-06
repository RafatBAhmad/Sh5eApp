import 'package:flutter/material.dart';

import '../models/ai_access.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// اشتراكُ «شيخي AI» ورصيدُه.
class AiProvider with ChangeNotifier {
  final ApiService _api = ApiService();

  AiAccess _access = const AiAccess();
  bool _loading = false;
  String? _error;

  AiAccess get access => _access;
  bool get isLoading => _loading;
  String? get error => _error;
  bool get allowed => _access.allowed;

  Future<void> fetchStatus() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _api.get('/ai/status', requiresAuth: true);
      if (res['success'] == true) {
        _access = AiAccess.fromJson(Map<String, dynamic>.from(res['data'] as Map));
      } else {
        _error = res['message']?.toString();
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب حالة الاشتراك';
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  /// تسجيلُ ما استُهلك في جلسة — يُستدعى عند انتهائها.
  ///
  /// والخصمُ في الخادم لا هنا: الثواني مالٌ، ومن حسبها في الهاتف حسبها
  /// من شاء كيف شاء. وهذا يُخبِر الخادمَ بالمدّة ويأخذ منه الرصيد بعدها.
  Future<bool> consume(int seconds) async {
    if (seconds <= 0) return true;
    try {
      final res = await _api.post(
          '/ai/consume', {'seconds': seconds}, requiresAuth: true);
      if (res['success'] == true) {
        _access = AiAccess.fromJson(Map<String, dynamic>.from(res['data'] as Map));
        notifyListeners();
        return true;
      }
      _error = res['message']?.toString();
      // نفد الرصيد في الأثناء — تُعاد قراءةُ الحال لتُعرَض على صاحبها
      await fetchStatus();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر تسجيل الجلسة';
      return false;
    }
  }
}
