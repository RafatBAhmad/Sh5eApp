import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'providers/auth_provider.dart';
import 'providers/certificate_provider.dart';
import 'providers/developer_provider.dart';
import 'providers/group_provider.dart';
import 'providers/member_provider.dart';
import 'providers/notification_provider.dart';
import 'providers/press_provider.dart';
import 'providers/recitation_provider.dart';
import 'providers/report_provider.dart';
import 'providers/competition_provider.dart';
import 'providers/study_plan_provider.dart';
import 'router.dart';
import 'services/push_notification_service.dart';
import 'services/secure_storage_service.dart';
import 'utils/notification_link.dart';
import 'utils/theme.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // تحميل إعدادات البيئة (.env) — يتجاهل الخطأ إن لم يوجد الملف
  try {
    await dotenv.load(fileName: '.env');
  } catch (_) {
    dotenv.testLoad(fileInput: '');
  }

  // تهيئة التخزين الآمن (متزامنة وسريعة)
  SecureStorageService().init();

  // ملاحظة: تهيئة الإشعارات (Firebase + طلب الإذن) تُؤجَّل لما بعد رسم أول
  // إطار — كانت تحجب الإقلاع لثوانٍ لأن Firebase.initializeApp وطلب الإذن
  // وgetInitialMessage كلها تنتظر قنوات المنصّة قبل ظهور أي واجهة.

  // ودجة بديلة عن أي ودجة تسقط أثناء البناء.
  //
  // في نسخة الإصدار يستبدلها Flutter بمستطيل رمادي صامت بلا أي نصّ، فتبدو
  // الشاشة معطوبة بلا سبب مفهوم ويتعذّر تشخيصها من صورة. هذه تُظهر رسالة
  // مفهومة ونصّ الخطأ، وترتفع بقدر محتواها فلا تبتلع الصفحة.
  ErrorWidget.builder = (FlutterErrorDetails details) => Padding(
        padding: const EdgeInsets.all(12),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: const Color(0xFFFDECEA),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFE0B4AE)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('تعذّر عرض هذا القسم',
                    style: TextStyle(
                        fontWeight: FontWeight.bold, color: Color(0xFFC0492F))),
                const SizedBox(height: 4),
                Text(
                  '${details.exception}',
                  maxLines: 6,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11),
                ),
              ],
            ),
          ),
        ),
      );

  // معالجات الأخطاء العامة
  FlutterError.onError = (FlutterErrorDetails details) {
    FlutterError.presentError(details);
    if (kDebugMode) {
      debugPrint('Flutter Error: ${details.exception}');
    }
    // TODO: عند تفعيل Firebase أضف:
    // FirebaseCrashlytics.instance.recordFlutterFatalError(details);
  };

  PlatformDispatcher.instance.onError = (error, stack) {
    if (kDebugMode) {
      debugPrint('Platform Error: $error');
    }
    // TODO: FirebaseCrashlytics.instance.recordError(error, stack, fatal: true);
    return true;
  };

  runApp(const Sh5eApp());
}

class Sh5eApp extends StatefulWidget {
  const Sh5eApp({super.key});

  @override
  State<Sh5eApp> createState() => _Sh5eAppState();
}

class _Sh5eAppState extends State<Sh5eApp> {
  late final AuthProvider _authProvider;
  late final GoRouter _router;

  /// وجهة إشعار وصلت قبل جاهزية الجلسة — تُنفَّذ حين تجهز
  String? _pendingDeepLink;

  void _consumePendingDeepLink() {
    final to = _pendingDeepLink;
    if (to == null) return;
    _pendingDeepLink = null;
    if (_authProvider.isAuthenticated) _router.go(to);
  }

  @override
  void initState() {
    super.initState();
    _authProvider = AuthProvider();
    _router = createRouter(_authProvider);

    // الانتقال للوجهة عند الضغط على إشعار.
    //
    // كان يفهم recitationId وحده ويتجاهل deepLink، فحتى إشعار الرسائل
    // يُنزل المستخدم في قائمة الإشعارات بدل المحادثة. وإن كان التطبيق
    // مغلقاً تماماً فقد يصل الضغط قبل أن تُستعاد الجلسة، فيُلقى بالمستخدم
    // في شاشة الدخول وتضيع الوجهة — لذا نحتفظ بها ونطبّقها بعد الجاهزية.
    PushNotificationService().onNotificationTap = (data) {
      final to = notificationDestination(Map<String, dynamic>.from(data))
          ?? '/notifications';
      if (_authProvider.initialized && _authProvider.isAuthenticated) {
        _router.go(to);
      } else {
        _pendingDeepLink = to;
      }
    };

    // التحقق من الجلسة المحفوظة عند الإقلاع، ثم تنفيذ وجهة مؤجَّلة إن وُجدت
    _authProvider.checkAuth().then((_) => _consumePendingDeepLink());

    // تهيئة الإشعارات بعد رسم أول إطار حتى لا تُبطئ ظهور الواجهة
    WidgetsBinding.instance.addPostFrameCallback((_) {
      PushNotificationService().init();
    });
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: _authProvider),
        ChangeNotifierProvider(create: (_) => RecitationProvider()),
        ChangeNotifierProvider(create: (_) => NotificationProvider()),
        ChangeNotifierProvider(create: (_) => MemberProvider()),
        ChangeNotifierProvider(create: (_) => GroupProvider()),
        ChangeNotifierProvider(create: (_) => CertificateProvider()),
        ChangeNotifierProvider(create: (_) => ReportProvider()),
        ChangeNotifierProvider(create: (_) => DeveloperProvider()),
        ChangeNotifierProvider(create: (_) => PressProvider()),
        ChangeNotifierProvider(create: (_) => StudyPlanProvider()),
        ChangeNotifierProvider(create: (_) => CompetitionProvider()),
      ],
      child: MaterialApp.router(
        title: 'تطبيق شيخي',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: ThemeMode.light,
        routerConfig: _router,

        // دعم RTL والعربية
        locale: const Locale('ar'),
        supportedLocales: const [
          Locale('ar'),
          Locale('en'),
        ],
        localizationsDelegates: const [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
      ),
    );
  }
}
