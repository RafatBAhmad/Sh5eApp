import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'providers/auth_provider.dart';
import 'providers/certificate_provider.dart';
import 'providers/developer_provider.dart';
import 'providers/dhikr_admin_provider.dart';
import 'providers/group_provider.dart';
import 'providers/member_provider.dart';
import 'providers/notification_provider.dart';
import 'providers/press_provider.dart';
import 'providers/recitation_provider.dart';
import 'providers/report_provider.dart';
import 'providers/settings_provider.dart';
import 'providers/competition_provider.dart';
import 'providers/fee_provider.dart';
import 'providers/study_plan_provider.dart';
import 'providers/dhikr_provider.dart';
import 'providers/ai_provider.dart';
import 'router.dart';
import 'services/dhikr_reminders.dart';
import 'services/dhikr_service.dart';
import 'services/push_notification_service.dart';
import 'services/secure_storage_service.dart';
import 'utils/notification_link.dart';
import 'utils/theme.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // الرسمُ من حافةٍ إلى حافة — وهو فرضٌ لا اختيار من Android 15 لمن
  // يستهدف SDK 35 فما فوق. ويُطلَب صراحةً ليكون سلوكُ النسخ الأقدم
  // كسلوك الأحدث، فلا يختلف الشكلُ باختلاف الجهاز. وحسابُ الحوافّ
  // تتولّاه `Scaffold` و`SafeArea` في الشاشات، وألوانُ الأيقونات في
  // `AppTheme`.
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);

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
  late final SettingsProvider _settings;
  late final GoRouter _router;

  /// وجهة إشعار وصلت قبل جاهزية الجلسة — تُنفَّذ حين تجهز
  String? _pendingDeepLink;

  /// الملف الذي وصله الإشعار (قد لا يكون الملف المفتوح الآن)
  String? _pendingProfileId;

  bool _consuming = false;

  /// تنفيذ وجهة الإشعار متى جهزت الجلسة.
  ///
  /// كانت الوجهة تُمحى حتى لو تعذّر تنفيذها، فإن وصلت قبل استعادة الجلسة
  /// ضاعت ولم يفتح الإشعارُ شيئاً. الآن تبقى محفوظة حتى تُنفَّذ فعلاً،
  /// ونحاول تنفيذها مع كل تغيّر في حالة المصادقة.
  Future<void> _consumePendingDeepLink() async {
    final to = _pendingDeepLink;
    if (to == null || _consuming) return;
    if (!_authProvider.initialized) return;
    // والمفتوحةُ تُنفَّذ بلا جلسة: تذكيرُ الأذكار يقوم على الجهاز وحده
    // ويصل من لم يسجّل دخولاً — فلو اشترطنا له جلسةً لَبقيت ضغطتُه
    // معلّقةً أبداً ولم تفتح شيئاً
    if (!_authProvider.isAuthenticated && !isPublicRoute(to)) return;

    _consuming = true;
    try {
      // الإشعار قد يخصّ ملفاً آخر تحت الحساب نفسه (أخاً أو ابناً): فتح
      // الوجهة بهوية الملف المفتوح تُظهر محادثة لا يملكها فتبدو فارغة أو
      // ممنوعة — فنبدّل إلى صاحب الإشعار أولاً.
      final wanted = _pendingProfileId;
      if (wanted != null && wanted.isNotEmpty && wanted != _authProvider.user?.id) {
        if (_authProvider.profiles.isEmpty) await _authProvider.loadProfiles();
        final match = _authProvider.profiles.firstWhere(
          (p) => '${p['id']}' == wanted,
          orElse: () => null,
        );
        if (match != null) {
          await _authProvider.switchProfile(
              match['isOwner'] == true ? null : wanted);
        }
      }

      _pendingDeepLink = null;
      _pendingProfileId = null;
      // go تستبدل المكدّس كلّه بالوجهة فلا يبقى تحتها شيء — فالرجوع من
      // محادثةٍ فُتحت بإشعار كان يخرج من التطبيق بدل أن يعود إلى قائمة
      // المحادثات. نضع الرئيسية أساساً ثم ندفع الوجهة فوقها.
      _router.go('/');
      if (to != '/') _router.push(to);
    } finally {
      _consuming = false;
    }
  }

  /// **مواقيتُ الأذكار تُعاد جدولتُها في كلّ إقلاع.**
  ///
  /// فالنظامُ يمحو ما جُدول عند التحديث وعند إفراغ بيانات التطبيق، ولأنّ
  /// الجدولة تقع بتوقيت غرينتش فإنّ إعادتها تُصلح انحرافَ الساعة الذي
  /// يُحدثه تبديلُ التوقيت الصيفيّ. والعناوينُ تُقرأ من الأصل المرفق
  /// فلا تنتظر شبكةً ولا حساباً.
  ///
  /// **وبعد تهيئة الإشعارات لا قبلها**: المواقيتُ المعتادة قائمةٌ من أوّل
  /// مرّة، والتهيئةُ هي التي تستأذن النظامَ في العرض. فلو سبقتها الجدولةُ
  /// لَجُدولت مواعيدُ اليوم الأوّل قبل أن يُبَتّ الإذن.
  Future<void> _rescheduleDhikrReminders() async {
    try {
      await PushNotificationService().init();
      final bundle = await DhikrService.instance.load();
      await DhikrReminders.instance.rescheduleAll({
        for (final c in bundle.categories) c.key: c.title,
      });
    } catch (_) {
      // تذكيرٌ فات لا يُسقط إقلاعاً
    }
  }

  @override
  void initState() {
    super.initState();
    _authProvider = AuthProvider();
    _settings = SettingsProvider()..load();
    _router = createRouter(_authProvider);

    // الانتقال للوجهة عند الضغط على إشعار.
    //
    // كان يفهم recitationId وحده ويتجاهل deepLink، فحتى إشعار الرسائل
    // يُنزل المستخدم في قائمة الإشعارات بدل المحادثة. وإن كان التطبيق
    // مغلقاً تماماً فقد يصل الضغط قبل أن تُستعاد الجلسة، فيُلقى بالمستخدم
    // في شاشة الدخول وتضيع الوجهة — لذا نحتفظ بها ونطبّقها بعد الجاهزية.
    PushNotificationService().onNotificationTap = (data) {
      final map = Map<String, dynamic>.from(data);
      _pendingDeepLink = notificationDestination(map) ?? '/notifications';
      _pendingProfileId = map['profileId']?.toString();
      _consumePendingDeepLink();
    };

    // كل تغيّر في حالة المصادقة فرصةٌ لتنفيذ وجهة مؤجَّلة — لا مرّةً واحدة
    // بعد فحص الجلسة: الضغط على إشعارٍ فتح التطبيق قد يصل بعده بلحظات.
    _authProvider.addListener(_consumePendingDeepLink);

    // التحقق من الجلسة المحفوظة عند الإقلاع، ثم تنفيذ وجهة مؤجَّلة إن وُجدت
    _authProvider.checkAuth().then((_) {
      _consumePendingDeepLink();
      // **ورمزُ الجهاز يُجدَّد في كلّ إقلاع لا عند الدخول وحده.**
      //
      // كان لا يُسجَّل إلا في لحظة تسجيل الدخول، ومن دخل مرّةً وبقي
      // داخلاً سنةً لا يُسجَّل رمزُه ثانيةً أبداً. وفي تلك اللحظة بعينها
      // قد لا يكون الرمزُ صالحاً: iOS يمنح رمزَ APNs بعد الإقلاع بلحظات
      // (انظر `_awaitApnsToken`)، وقد يتبدّل الرمزُ بعدها فلا يبلغ
      // الخادمَ إن كان التطبيق مغلقاً حين تبدّل.
      //
      // فيبقى عند الخادم رمزٌ ميّت، ويُرسِل إليه فلا يصل شيء — والتطبيق
      // في يد صاحبه يعمل ويعرض إشعاراته من الواجهة فيظنّ الأمرَ بخير.
      if (_authProvider.isAuthenticated) {
        PushNotificationService().registerDeviceToken();
      }
    });

    // تهيئة الإشعارات بعد رسم أول إطار حتى لا تُبطئ ظهور الواجهة
    WidgetsBinding.instance.addPostFrameCallback((_) {
      PushNotificationService().init();
      // وهذه تنتظر تلك في داخلها — و`init` تُنفَّذ مرّةً واحدة مهما
      // نودِيت، فنداؤها هنا إفصاحٌ لا تكرار
      _rescheduleDhikrReminders();
    });
  }

  @override
  void dispose() {
    _authProvider.removeListener(_consumePendingDeepLink);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: _authProvider),
        ChangeNotifierProvider.value(value: _settings),
        ChangeNotifierProvider(create: (_) => RecitationProvider()),
        ChangeNotifierProvider(create: (_) => NotificationProvider()),
        ChangeNotifierProvider(create: (_) => MemberProvider()),
        ChangeNotifierProvider(create: (_) => GroupProvider()),
        ChangeNotifierProvider(create: (_) => CertificateProvider()),
        ChangeNotifierProvider(create: (_) => ReportProvider()),
        ChangeNotifierProvider(create: (_) => DeveloperProvider()),
        ChangeNotifierProvider(create: (_) => DhikrAdminProvider()),
        ChangeNotifierProvider(create: (_) => PressProvider()),
        ChangeNotifierProvider(create: (_) => StudyPlanProvider()),
        ChangeNotifierProvider(create: (_) => FeeProvider()),
        ChangeNotifierProvider(create: (_) => CompetitionProvider()),
        // الأذكار — يُنشأ لكل من فتح التطبيق ولو لم يسجّل دخولاً
        ChangeNotifierProvider(create: (_) => DhikrProvider()),
        // شيخي AI — اشتراكٌ يخصّ الشخص لا الدار
        ChangeNotifierProvider(create: (_) => AiProvider()),
      ],
      // الوضع (نهاري/ليلي) يتبدّل من زرّ الصفحة الرئيسية، فيُبنى التطبيق
      // من جديد عند تغيّره
      child: Consumer<SettingsProvider>(
        builder: (context, settings, _) => MaterialApp.router(
        title: 'تطبيق شيخي',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: settings.themeMode,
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
      ),
    );
  }
}
