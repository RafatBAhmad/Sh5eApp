import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/recitation_model.dart';

class RecitationProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  List<Recitation> _recitations = [];
  bool _isLoading = false;
  String? _error;

  List<Recitation> get recitations => _recitations;
  bool get isLoading => _isLoading;
  String? get error => _error;

  // Get all recitations
  Future<void> fetchRecitations({
    String? status,
    String? studentId,
    String? teacherId,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final queryParams = <String, String>{};
      if (status != null) queryParams['status'] = status;
      if (studentId != null) queryParams['studentId'] = studentId;
      if (teacherId != null) queryParams['teacherId'] = teacherId;

      final response = await _apiService.get(
        '/recitations',
        requiresAuth: true,
        queryParams: queryParams.isNotEmpty ? queryParams : null,
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _recitations = data.map((json) => Recitation.fromJson(json)).toList();
      }

      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
    }
  }

  // Create recitation booking
  Future<bool> createRecitation({
    required String studentId,
    required String teacherId,
    required List<Map<String, dynamic>> parts,
    required DateTime scheduledDate,
    required String scheduledTime,
    String? notes,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post(
        '/recitations',
        {
          'studentId': studentId,
          'teacherId': teacherId,
          'parts': parts,
          'scheduledDate': scheduledDate.toIso8601String(),
          'scheduledTime': scheduledTime,
          if (notes != null) 'notes': notes,
        },
        requiresAuth: true,
      );

      _isLoading = false;
      notifyListeners();

      if (response['success'] == true) {
        // Refresh recitations list
        await fetchRecitations();
        return true;
      }

      return false;
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Update recitation result
  Future<bool> updateRecitationResult({
    required String recitationId,
    required bool passed,
    required String grade,
    double? score,
    String? notes,
    List<Map<String, String>>? mistakes,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.put(
        '/recitations/$recitationId/result',
        {
          'passed': passed,
          'grade': grade,
          if (score != null) 'score': score,
          if (notes != null) 'notes': notes,
          if (mistakes != null) 'mistakes': mistakes,
        },
        requiresAuth: true,
      );

      _isLoading = false;
      notifyListeners();

      if (response['success'] == true) {
        // Refresh recitations list
        await fetchRecitations();
        return true;
      }

      return false;
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Clear error
  void clearError() {
    _error = null;
    notifyListeners();
  }
}
