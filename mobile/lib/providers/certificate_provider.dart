import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/certificate_model.dart';
import '../utils/exceptions.dart';

class CertificateProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  final List<Certificate> _certificates = [];
  bool _isLoading = false;
  String? _error;
  String? _statusFilter;

  List<Certificate> get certificates => _certificates;
  bool get isLoading => _isLoading;
  String? get error => _error;
  String? get statusFilter => _statusFilter;

  Future<void> fetchCertificates({String? status}) async {
    _isLoading = true;
    _error = null;
    _statusFilter = status;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/certificates',
        requiresAuth: true,
        queryParams: {
          'limit': '50',
          if (status != null) 'status': status,
        },
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _certificates
          ..clear()
          ..addAll(data.map((json) => Certificate.fromJson(json)));
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الشهادات';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// استدراك دروع السرد المستحقة — لجلسات سُجّلت قبل إضافة الدرع.
  /// يعيد رسالة الخادم (أو الخطأ) ليعرضها الطالب لها
  Future<String?> backfillShields() async {
    _error = null;
    try {
      final response = await _apiService.post(
        '/certificates/shields/backfill',
        {},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchCertificates(status: _statusFilter);
        return response['message'] ?? 'تمّ';
      }
      _error = response['message'] ?? 'تعذّر استدراك الدروع';
      return null;
    } on AppException catch (e) {
      _error = e.message;
      return null;
    } catch (e) {
      _error = 'تعذّر استدراك الدروع';
      return null;
    }
  }

  /// جلب شهادة واحدة بتفاصيلها الكاملة (للطباعة)
  Future<Certificate?> fetchCertificate(String id) async {
    try {
      final response =
          await _apiService.get('/certificates/$id', requiresAuth: true);

      if (response['success'] == true) {
        return Certificate.fromJson(response['data']);
      }
      return null;
    } catch (e) {
      _error = 'حدث خطأ في جلب الشهادة';
      notifyListeners();
      return null;
    }
  }

  /// تحديث حالة الشهادة (تدفق المطبعة)
  Future<bool> updateStatus(String certificateId, String status) async {
    _error = null;

    try {
      final response = await _apiService.put(
        '/certificates/$certificateId/status',
        {'status': status},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchCertificates(status: _statusFilter);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تحديث حالة الشهادة';
      notifyListeners();
      return false;
    }
  }

  /// حذف شهادة مسلَّمة من القائمة — سجل التسميع وإحصاءاته تبقى كما هي.
  /// تُعيد null عند النجاح ونص الخطأ عند الفشل.
  Future<String?> deleteCertificate(String certificateId) async {
    _error = null;
    try {
      final response = await _apiService
          .delete('/certificates/$certificateId', requiresAuth: true);
      if (response['success'] == true) {
        _certificates.removeWhere((c) => c.id == certificateId);
        notifyListeners();
        await fetchCertificates(status: _statusFilter);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في حذف الشهادة';
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
