import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AppTheme {
  /// حالُ أشرطة النظام فوق الواجهة — **ولا تُترَك للصدفة.**
  ///
  /// فمن Android 15 يُرسَم كلُّ تطبيقٍ يستهدف SDK 35 فما فوق **تحت**
  /// شريط الحالة وشريط التنقّل، ولا انسحابَ من ذلك. فإن لم يُقَل للنظام
  /// أيَّ لونٍ يجعل أيقوناتِه اختارها هو، فتظهر ساعةٌ بيضاء على شريطٍ
  /// أبيضَ في أحد الوضعين — لا تُرى.
  ///
  /// وأيقوناتُ شريط الحالة تُقاس على لون شريط التطبيق (وهو غامقٌ في
  /// الوضعين هنا فتكون فاتحة)، وأيقوناتُ شريط التنقّل تُقاس على خلفية
  /// الصفحة (وهي تختلف بينهما).
  static const SystemUiOverlayStyle _lightBars = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark, // iOS يقلبها
    systemNavigationBarColor: Colors.transparent,
    systemNavigationBarIconBrightness: Brightness.dark,
    systemNavigationBarDividerColor: Colors.transparent,
  );

  static const SystemUiOverlayStyle _darkBars = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
    systemNavigationBarColor: Colors.transparent,
    systemNavigationBarIconBrightness: Brightness.light,
    systemNavigationBarDividerColor: Colors.transparent,
  );

  // ألوان "Modern Islamic Minimalist" — أخضر زمردي دافئ + ذهبي + خلفية رملية
  static const Color primaryColor = Color(0xFF1F6E5C); // أخضر زمردي دافئ
  static const Color primaryDark = Color(0xFF124C40);
  static const Color secondaryColor = Color(0xFFCB9A5A); // ذهبي دافئ
  static const Color accentColor = Color(0xFF2A8C7C); // فيروزي
  static const Color errorColor = Color(0xFFC0492F);
  static const Color successColor = Color(0xFF2E7D5B);
  static const Color warmBackground = Color(0xFFF6F2EA); // رملي فاتح مريح

  // تدرّج الهيدر/البطاقات المميزة
  static const List<Color> primaryGradient = [
    Color(0xFF1F6E5C),
    Color(0xFF2A8C7C),
  ];
  static const List<Color> goldGradient = [
    Color(0xFFCB9A5A),
    Color(0xFFB07E3B),
  ];

  // زوايا ناعمة جداً (rounded-2xl / 3xl)
  static const double radiusLg = 22;
  static const double radiusXl = 28;

  static const String fontFamily = 'Cairo';

  static ThemeData lightTheme = ThemeData(
    useMaterial3: true,
    fontFamily: fontFamily,
    primaryColor: primaryColor,
    colorScheme: ColorScheme.fromSeed(
      seedColor: primaryColor,
      primary: primaryColor,
      secondary: secondaryColor,
      error: errorColor,
    ),
    scaffoldBackgroundColor: warmBackground,

    // AppBar
    appBarTheme: const AppBarTheme(
      backgroundColor: primaryColor,
      elevation: 0,
      centerTitle: true,
      systemOverlayStyle: _lightBars,
      iconTheme: IconThemeData(color: Colors.white),
      titleTextStyle: TextStyle(
        color: Colors.white,
        fontSize: 20,
        fontWeight: FontWeight.bold,
        fontFamily: fontFamily,
      ),
    ),

    // Button — زوايا ناعمة
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: primaryColor,
        foregroundColor: Colors.white,
        elevation: 0,
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 15),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
        ),
        textStyle: const TextStyle(
          fontSize: 16,
          fontWeight: FontWeight.bold,
          fontFamily: fontFamily,
        ),
      ),
    ),

    // FAB
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: primaryColor,
      foregroundColor: Colors.white,
    ),

    // Input Decoration — زوايا ناعمة
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(color: Colors.grey[200]!),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: primaryColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
    ),

    // Card — زوايا ناعمة جداً وظل خفيف
    cardTheme: CardThemeData(
      elevation: 0,
      color: Colors.white,
      shadowColor: primaryColor.withValues(alpha: 0.12),
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(radiusLg),
      ),
      margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
    ),

    // Bottom navigation
    bottomNavigationBarTheme: const BottomNavigationBarThemeData(
      selectedItemColor: primaryColor,
      unselectedItemColor: Colors.grey,
      type: BottomNavigationBarType.fixed,
    ),
  );

  // ===== الوضع الليلي =====
  //
  // كان تعريفه ناقصاً (شريط علوي وبطاقة فقط)، فبقيت بقية العناصر على
  // ألوان الوضع النهاري: شريط تنقّل أبيض على أسود لا يكاد يُرى، ولوحات
  // سفلية بيضاء بنصٍّ فاتح، وحقول إدخال بيضاء. هذه ألوانه كاملة.
  static const Color darkBackground = Color(0xFF121212);
  static const Color darkSurface = Color(0xFF1E1E1E);
  static const Color darkSurfaceHigh = Color(0xFF262626);
  static const Color darkText = Color(0xFFE9E6E1);
  static const Color darkTextMuted = Color(0xFF9E9A94);

  static ThemeData darkTheme = ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    fontFamily: fontFamily,
    primaryColor: primaryColor,
    colorScheme: ColorScheme.fromSeed(
      seedColor: primaryColor,
      brightness: Brightness.dark,
      primary: primaryColor,
      secondary: secondaryColor,
      error: errorColor,
      surface: darkSurface,
    ),
    scaffoldBackgroundColor: darkBackground,
    canvasColor: darkBackground,
    cardColor: darkSurface,
    dividerColor: const Color(0xFF333333),

    appBarTheme: const AppBarTheme(
      backgroundColor: darkSurface,
      foregroundColor: darkText,
      elevation: 0,
      centerTitle: true,
      systemOverlayStyle: _darkBars,
      iconTheme: IconThemeData(color: darkText),
      titleTextStyle: TextStyle(
        color: darkText,
        fontSize: 20,
        fontWeight: FontWeight.bold,
        fontFamily: fontFamily,
      ),
    ),

    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: primaryColor,
        foregroundColor: Colors.white,
        elevation: 0,
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 15),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
        ),
        textStyle: const TextStyle(
          fontSize: 16,
          fontWeight: FontWeight.bold,
          fontFamily: fontFamily,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: accentColor),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: darkText,
        side: const BorderSide(color: Color(0xFF3A3A3A)),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
        ),
      ),
    ),

    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: primaryColor,
      foregroundColor: Colors.white,
    ),

    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: darkSurfaceHigh,
      hintStyle: const TextStyle(color: darkTextMuted),
      labelStyle: const TextStyle(color: darkTextMuted),
      helperStyle: const TextStyle(color: darkTextMuted),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: Color(0xFF3A3A3A)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: accentColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
    ),

    cardTheme: CardThemeData(
      elevation: 0,
      color: darkSurface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(radiusLg),
      ),
      margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
    ),

    // شريط التنقّل السفلي: كان يرث ألوان النهار فيختفي على الأسود
    bottomNavigationBarTheme: const BottomNavigationBarThemeData(
      backgroundColor: darkSurface,
      selectedItemColor: secondaryColor,
      unselectedItemColor: darkTextMuted,
      type: BottomNavigationBarType.fixed,
      elevation: 0,
    ),

    // اللوحات السفلية والحوارات: كانت بيضاء بنصٍّ فاتح فوقها
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: darkSurface,
      surfaceTintColor: Colors.transparent,
      modalBackgroundColor: darkSurface,
    ),
    dialogTheme: const DialogThemeData(
      backgroundColor: darkSurface,
      surfaceTintColor: Colors.transparent,
    ),
    popupMenuTheme: const PopupMenuThemeData(color: darkSurfaceHigh),
    listTileTheme: const ListTileThemeData(
      textColor: darkText,
      iconColor: darkTextMuted,
    ),
    dividerTheme: const DividerThemeData(color: Color(0xFF333333)),
    snackBarTheme: const SnackBarThemeData(
      backgroundColor: darkSurfaceHigh,
      contentTextStyle: TextStyle(color: darkText, fontFamily: fontFamily),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? accentColor : null),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: accentColor,
    ),
    iconTheme: const IconThemeData(color: darkText),
    textTheme: const TextTheme(
      bodyLarge: TextStyle(color: darkText),
      bodyMedium: TextStyle(color: darkText),
      bodySmall: TextStyle(color: darkTextMuted),
      titleLarge: TextStyle(color: darkText),
      titleMedium: TextStyle(color: darkText),
      titleSmall: TextStyle(color: darkText),
      labelLarge: TextStyle(color: darkText),
    ).apply(fontFamily: fontFamily),
  );
}
