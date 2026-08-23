import 'package:flutter/material.dart';

import '../services/secure_storage_service.dart';

/// تفضيلات العرض التي يختارها المستخدم على جهازه: الوضع الليلي، وخلفية
/// المحادثات. تُحفظ محليّاً — تفضيلُ عرضٍ يخصّ الجهاز لا بيانات دار تُرفع.
class SettingsProvider extends ChangeNotifier {
  static const _themeKey = 'ui_theme_mode';
  static const _chatBgKey = 'chat_background';

  final _storage = SecureStorageService();

  ThemeMode _themeMode = ThemeMode.light;
  ThemeMode get themeMode => _themeMode;
  bool get isDark => _themeMode == ThemeMode.dark;

  /// خلفية المحادثة: 'pattern' نقوش إسلامية (الافتراضية)، أو 'plain' سادة،
  /// أو مسار صورة اختارها المستخدم من جهازه.
  String _chatBackground = 'pattern';
  String get chatBackground => _chatBackground;

  bool get chatBackgroundIsImage =>
      _chatBackground != 'pattern' && _chatBackground != 'plain';

  /// قراءة التفضيلات المحفوظة (تُستدعى عند الإقلاع، وأخطاؤها لا تُعطّل شيئاً)
  Future<void> load() async {
    try {
      final theme = await _storage.readValue(_themeKey);
      if (theme == 'dark') _themeMode = ThemeMode.dark;
      final bg = await _storage.readValue(_chatBgKey);
      if (bg != null && bg.isNotEmpty) _chatBackground = bg;
      notifyListeners();
    } catch (_) {}
  }

  Future<void> toggleTheme() async {
    _themeMode = isDark ? ThemeMode.light : ThemeMode.dark;
    notifyListeners();
    try {
      await _storage.writeValue(_themeKey, isDark ? 'dark' : 'light');
    } catch (_) {}
  }

  Future<void> setChatBackground(String value) async {
    _chatBackground = value;
    notifyListeners();
    try {
      await _storage.writeValue(_chatBgKey, value);
    } catch (_) {}
  }
}
