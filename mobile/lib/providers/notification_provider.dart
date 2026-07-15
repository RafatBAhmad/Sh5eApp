import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/notification_model.dart';
import '../utils/exceptions.dart';

class NotificationProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  final List<AppNotification> _notifications = [];
  int _unreadCount = 0;
  bool _isLoading = false;
  String? _error;
  int _page = 1;
  int _totalPages = 1;

  List<AppNotification> get notifications => _notifications;
  int get unreadCount => _unreadCount;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get hasMore => _page < _totalPages;

  /// جلب الإشعارات (الصفحة الأولى)
  Future<void> fetchNotifications({bool refresh = false}) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/notifications',
        requiresAuth: true,
        queryParams: {'page': '1', 'limit': '20'},
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _notifications
          ..clear()
          ..addAll(data.map((json) => AppNotification.fromJson(json)));
        _unreadCount = response['unreadCount'] ?? 0;
        _page = 1;
        _totalPages = response['pagination']?['pages'] ?? 1;
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الإشعارات';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> loadMore() async {
    if (!hasMore) return;
    try {
      final response = await _apiService.get(
        '/notifications',
        requiresAuth: true,
        queryParams: {'page': '${_page + 1}', 'limit': '20'},
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _notifications.addAll(data.map((json) => AppNotification.fromJson(json)));
        _page += 1;
        _totalPages = response['pagination']?['pages'] ?? _totalPages;
        notifyListeners();
      }
    } catch (_) {}
  }

  /// تحديث عدّاد غير المقروء فقط (خفيف — يُستخدم في الشريط العلوي)
  Future<void> refreshUnreadCount() async {
    try {
      final response = await _apiService.get(
        '/notifications/unread-count',
        requiresAuth: true,
      );
      if (response['success'] == true) {
        _unreadCount = response['data']['unreadCount'] ?? 0;
        notifyListeners();
      }
    } catch (_) {}
  }

  /// تحديد إشعار كمقروء
  Future<void> markAsRead(String notificationId) async {
    final index = _notifications.indexWhere((n) => n.id == notificationId);
    if (index == -1 || _notifications[index].isRead) return;

    _notifications[index] = _notifications[index].copyWith(isRead: true);
    _unreadCount = (_unreadCount - 1).clamp(0, 999999);
    notifyListeners();

    try {
      await _apiService.put(
        '/notifications/$notificationId/read',
        {},
        requiresAuth: true,
      );
    } catch (_) {}
  }

  /// تحديد الكل كمقروء
  Future<void> markAllAsRead() async {
    for (var i = 0; i < _notifications.length; i++) {
      _notifications[i] = _notifications[i].copyWith(isRead: true);
    }
    _unreadCount = 0;
    notifyListeners();

    try {
      await _apiService.put('/notifications/read-all', {}, requiresAuth: true);
    } catch (_) {}
  }

  void clear() {
    _notifications.clear();
    _unreadCount = 0;
    notifyListeners();
  }
}
