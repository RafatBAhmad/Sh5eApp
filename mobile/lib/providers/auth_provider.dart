import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/user_model.dart';

class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  User? _user;
  bool _isLoading = false;
  String? _error;

  User? get user => _user;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;

  // Request OTP
  Future<bool> requestOTP(String phoneNumber) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post('/auth/request-otp', {
        'phoneNumber': phoneNumber,
      });

      _isLoading = false;
      notifyListeners();

      return response['success'] == true;
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Verify OTP and Login/Register
  Future<bool> verifyOTP({
    required String phoneNumber,
    required String otp,
    String? name,
    String? instituteInviteCode,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final data = {
        'phoneNumber': phoneNumber,
        'otp': otp,
      };

      if (name != null) data['name'] = name;
      if (instituteInviteCode != null) {
        data['instituteInviteCode'] = instituteInviteCode;
      }

      final response = await _apiService.post('/auth/verify-otp', data);

      if (response['success'] == true) {
        final token = response['data']['token'];
        final userData = response['data']['user'];

        await _apiService.saveToken(token);
        _user = User.fromJson(userData);

        _isLoading = false;
        notifyListeners();
        return true;
      }

      _isLoading = false;
      notifyListeners();
      return false;
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  // Get current user
  Future<void> getCurrentUser() async {
    _isLoading = true;
    notifyListeners();

    try {
      final response = await _apiService.get('/auth/me', requiresAuth: true);

      if (response['success'] == true) {
        _user = User.fromJson(response['data']);
      }

      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _error = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
    }
  }

  // Logout
  Future<void> logout() async {
    await _apiService.removeToken();
    _user = null;
    notifyListeners();
  }

  // Clear error
  void clearError() {
    _error = null;
    notifyListeners();
  }
}
