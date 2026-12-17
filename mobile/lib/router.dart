import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'providers/auth_provider.dart';
import 'screens/splash_screen.dart';
import 'screens/welcome/welcome_screen.dart';
import 'screens/auth/login_screen.dart';
import 'screens/onboarding/onboarding_screen.dart';
import 'screens/onboarding/pending_approval_screen.dart';
import 'screens/home/home_shell.dart';
import 'screens/recitations/book_recitation_screen.dart';
import 'screens/recitations/recitation_details_screen.dart';
import 'screens/notifications/notifications_screen.dart';
import 'screens/members/members_screen.dart';
import 'screens/groups/group_details_screen.dart';
import 'screens/groups/attendance_screen.dart';
import 'screens/certificates/certificates_screen.dart';
import 'screens/certificates/term_certificate_screen.dart';
import 'screens/developer/developer_screen.dart';
import 'screens/press/press_screen.dart';
import 'screens/press/dar_press_screen.dart';
import 'screens/profile/profile_tab.dart';
import 'screens/profile/profiles_screen.dart';
import 'screens/profile/delete_account_screen.dart';
import 'screens/profile/blocked_users_screen.dart';
import 'screens/admin/chat_reports_screen.dart';
import 'screens/admin/fees_screen.dart';
import 'screens/reports/student_log_screen.dart';
import 'screens/reports/student_report_screen.dart';
import 'screens/reports/statistics_screen.dart';
import 'screens/admin/dar_settings_screen.dart';
import 'screens/admin/broadcast_screen.dart';
import 'screens/profile/dues_screen.dart';
import 'screens/chat/chats_list_screen.dart';
import 'screens/chat/chat_room_screen.dart';
import 'screens/chat/chat_info_screen.dart';
import 'screens/admin/study_plans_screen.dart';
import 'screens/admin/subscription_screen.dart';
import 'screens/members/student_plan_screen.dart';
import 'screens/ai/ai_paywall_screen.dart';
import 'screens/ai/live_talk_screen.dart';
import 'screens/ai/read_along_screen.dart';
import 'screens/ai/recite_check_screen.dart';
import 'screens/ai/wake_calls_screen.dart';
import 'screens/dhikr/dhikr_categories_screen.dart';
import 'screens/dhikr/dhikr_category_screen.dart';
import 'screens/plans/meetings_screen.dart';
import 'screens/plans/plan_schedule_screen.dart';
import 'screens/chat/new_chat_screen.dart';
import 'screens/awards/awards_screen.dart';
import 'screens/competitions/competitions_screen.dart';

/// المسارات المفتوحة للناس كافّة — بلا تسجيل دخولٍ ولا انتساب دار.
///
/// وهي قائمةٌ مقصورةٌ على ما لا خصوصية فيه: نصوصُ الأذكار منشورةٌ في كل
/// كتاب. ومن زاد فيها مساراً يقرأ بيانات أحدٍ فقد فتح ما لا يُفتح.
const _publicPrefixes = ['/dhikr'];

/// هل هذا المسار من المفتوحة؟ — يُطابَق البادئةَ ليشمل `/dhikr/morning`
bool isPublicRoute(String location) =>
    _publicPrefixes.any((p) => location == p || location.startsWith('$p/'));

/// **حسابُ المستخدم — يخصّه هو لا دارَه.**
///
/// اسمُه وصورتُه وكلمةُ سرّه وملفّاتُه وحذفُ حسابه: كلُّها تخصّ صاحبَها،
/// فلا تُحبَس خلف انتسابٍ لم يتمّ ولا خلف مراجعةٍ لم تُبَتّ. ومن طالت
/// مراجعةُ داره كان لا يستطيع تغيير كلمة سرّه ولا حذفَ حسابه — وحذفُ
/// الحساب حقٌّ تشترطه المتاجر أن يكون في متناوله.
///
/// وهي بخلاف المفتوحة: تشترط تسجيلَ الدخول، ولا تشترط داراً.
const _accountRoutes = ['/account', '/profiles', '/delete-account'];

bool isAccountRoute(String location) => _accountRoutes.contains(location);

/// إنشاء الـ router مع حراسة المسارات حسب حالة المصادقة والـ onboarding
GoRouter createRouter(AuthProvider authProvider) {
  return GoRouter(
    initialLocation: '/splash',
    refreshListenable: authProvider,
    redirect: (context, state) {
      final isAuth = authProvider.isAuthenticated;
      final initialized = authProvider.initialized;
      final needsOnboarding = authProvider.needsOnboarding;
      final institutePending = authProvider.institutePending;
      final location = state.matchedLocation;

      // ما زلنا نتحقق من الجلسة
      if (!initialized) {
        return location == '/splash' ? null : '/splash';
      }

      // **الأذكار مفتوحةٌ للناس كافّة** — تمرّ من فوق الحرّاس كلِّهم:
      // لا تسجيلَ دخولٍ يُشترط، ولا انتسابَ دار، ولا انتظارَ موافقة.
      // ولذلك وُضع هذا الفحص قبلها جميعاً لا بينها.
      if (isPublicRoute(location)) return null;

      // غير مسجل دخول → شاشة الترحيب (وضع الضيف)، والدخول متاح منها
      if (!isAuth) {
        const guestRoutes = ['/welcome', '/login'];
        return guestRoutes.contains(location) ? null : '/welcome';
      }

      // **وأيُّ ملفٍّ أنت؟**
      //
      // حسابٌ فيه أكثرُ من ملفٍّ ولم يُسأل صاحبُه بعد الدخول يقع على
      // المالك صامتاً. وأبٌ أنشأ لابنه حساباً من هاتفه ثمّ جعل نفسَه
      // ملفّاً فرعيّاً فيه يدخل برقمه **فيقع على ابنه** — فيرى طالباً
      // واحداً ويظنّ بقيّة أبنائه ضاعوا من التطبيق. وقد وقعت.
      //
      // وموضعُه قبل حارسَي الانتظار والانتساب **عمداً**: الدارُ تابعةٌ
      // للملفّ لا للحساب، فلو سُئل عن الانتساب قبل أن يُعرَف مَن هو
      // لَرُدَّ إلى انتسابٍ لا يلزمه — مالكُ الحساب قد يكون بلا دار
      // وملفُّه الفرعيُّ في دارٍ عامرة.
      if (authProvider.needsProfileChoice && location != '/profiles') {
        return '/profiles';
      }

      // دار المستخدم بانتظار موافقة الإدارة → شاشة الانتظار
      // (مطوّر المنصة مستثنى — يدير كل شيء)
      if (institutePending && authProvider.user?.isPlatformAdmin != true) {
        // ولها منفذان، وإلّا صارت حبساً: المراجعةُ قد تطول، والردُّ قد
        // يأتي بالرفض، فلا يُوقَف التطبيقُ كلُّه على دارٍ لم تُقبل بعد.
        //   - `/onboarding` — لينضمّ بدعوةٍ إلى دارٍ قائمة (وبابُ إنشاء
        //     دارٍ ثانية مُغلَقٌ هناك ما دامت الأولى معلّقة).
        //   - `/ai` — اشتراكٌ يخصّ الشخص لا الدار، كحال من لا دارَ له.
        // والأذكارُ مرّت قبل هذا كلِّه مع المسارات العامة.
        if (location == '/onboarding') return null;
        if (location == '/ai' || location.startsWith('/ai/')) return null;
        //   - `/account` — حسابُه يخصّه هو لا دارَه
        if (isAccountRoute(location)) return null;
        return location == '/pending' ? null : '/pending';
      }

      // مسجل لكن بلا دار → onboarding
      // (مطوّر المنصة يستطيع فتح لوحة المطوّر حتى بدون دار)
      if (needsOnboarding) {
        // **وشيخي AI يخصّ الشخص لا الدار** — فمن لا دارَ له يشترك
        // ويستعمل. ولولا هذا الاستثناء لَرُدّ إلى الانتساب قبل أن يرى
        // البوّابة، والخادمُ يفتحها له صراحةً: تناقضٌ بين الطرفين.
        //
        // وبالبادئة لا بالمساواة، ليشمل شاشاتِه الداخلية كمنبّه الصلاة
        if (location == '/ai' || location.startsWith('/ai/')) return null;
        // وحسابُه كذلك — انظر `/pending` أعلاه
        if (isAccountRoute(location)) return null;
        final isDevRoute = location == '/developer';
        if (isDevRoute && authProvider.user?.isPlatformAdmin == true) {
          return null;
        }
        return location == '/onboarding' ? null : '/onboarding';
      }

      // مسجل ومكتمل — امنع الرجوع لصفحات الدخول/الترحيب
      // (/onboarding تبقى متاحة: تُستخدم أيضاً للانضمام لدار إضافية)
      if (location == '/splash' || location == '/login' || location == '/welcome') {
        return '/';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/welcome',
        builder: (context, state) => const WelcomeScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => LoginScreen(
          registerMode: state.uri.queryParameters['mode'] == 'register',
        ),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => OnboardingScreen(
          initialMode: state.uri.queryParameters['mode'],
        ),
      ),
      GoRoute(
        path: '/pending',
        builder: (context, state) => const PendingApprovalScreen(),
      ),
      // شيخي AI — مدفوعٌ ويخصّ الشخص لا الدار، فبوّابتُه تُفتح لكل
      // مسجَّلٍ ولو لم ينتسب إلى دار
      GoRoute(
        path: '/ai',
        builder: (context, state) => const AiPaywallScreen(),
      ),
      // القراءةُ مع القارئ — **بلا رصيدٍ ولا اشتراك.** المصحفُ مرفق
      // وصوتُ القارئ من شبكةٍ عامّة، فلا ثانيةَ تُستهلَك على خادمنا.
      // وهي بابُ المواظبة لمن لا دارَ له ولا اشتراك.
      GoRoute(
        path: '/ai/read',
        builder: (context, state) => const ReadAlongScreen(),
      ),
      // محادثةٌ صوتية حيّة — تُفتح من البوّابة بعد التحقّق من الرصيد،
      // والجسرُ في الخادم يردّها بـ«denied» إن نفد في الأثناء
      GoRoute(
        path: '/ai/talk',
        builder: (context, state) => const LiveTalkScreen(),
      ),
      // التسميع الفوري — تلاوةٌ تُحوَّل نصّاً ثم تُقابَل بنصّها
      GoRoute(
        path: '/ai/recite',
        builder: (context, state) => const ReciteCheckScreen(),
      ),
      // منبّه الصلاة — يُفتح من بوّابة الذكاء، ويُقرَأ ولو انقضى
      // الاشتراك: من انقضى اشتراكه يرى منبّهاته ويُطفئها
      GoRoute(
        path: '/ai/wake-calls',
        builder: (context, state) => const WakeCallsScreen(),
      ),
      // الأذكار والأدعية — مفتوحةٌ للناس كافّة (انظر `isPublicRoute`)
      GoRoute(
        path: '/dhikr',
        builder: (context, state) => const DhikrCategoriesScreen(),
      ),
      GoRoute(
        path: '/dhikr/:category',
        // والشاشةُ تُختار من شكل الباب لا من الرابط — انظر الموزِّع
        builder: (context, state) => DhikrCategoryScreen(
          categoryKey: state.pathParameters['category']!,
          categoryName: state.uri.queryParameters['name'] ?? '',
        ),
      ),
      GoRoute(
        path: '/',
        builder: (context, state) => const HomeShell(),
      ),
      GoRoute(
        path: '/recitations/book',
        builder: (context, state) => const BookRecitationScreen(),
      ),
      GoRoute(
        path: '/recitations/:id',
        builder: (context, state) => RecitationDetailsScreen(
          recitationId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/members',
        builder: (context, state) => const MembersScreen(),
      ),
      GoRoute(
        path: '/groups/:id',
        builder: (context, state) => GroupDetailsScreen(
          groupId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/groups/:id/attendance',
        builder: (context, state) => AttendanceScreen(
          groupId: state.pathParameters['id']!,
          groupName: state.uri.queryParameters['name'] ?? 'الحلقة',
        ),
      ),
      GoRoute(
        path: '/awards',
        builder: (context, state) => const AwardsScreen(),
      ),
      GoRoute(
        path: '/competitions',
        builder: (context, state) => const CompetitionsScreen(),
      ),
      GoRoute(
        path: '/certificates',
        builder: (context, state) => const CertificatesScreen(),
      ),
      GoRoute(
        path: '/developer',
        builder: (context, state) => const DeveloperScreen(),
      ),
      GoRoute(
        path: '/press',
        builder: (context, state) => const PressScreen(),
      ),
      GoRoute(
        path: '/dar-press',
        builder: (context, state) => const DarPressScreen(),
      ),
      // **حسابي — يُفتح بلا دار.** اسمُ صاحبه وصورتُه وكلمةُ سرّه
      // وملفّاتُه وحذفُ حسابه كلُّها تخصّه هو لا دارَه، فلا تُحبَس خلف
      // انتسابٍ لم يتمّ. و`ProfileTab` نفسُها تُعرَض هنا في إطارها: هي
      // تُخفي بطاقةَ الدار حين لا دار، فلا تُكتب مرّتين فتفترقا.
      GoRoute(
        path: '/account',
        builder: (context, state) => Scaffold(
          appBar: AppBar(title: const Text('حسابي')),
          body: const ProfileTab(),
        ),
      ),
      GoRoute(
        path: '/profiles',
        builder: (context, state) => const ProfilesScreen(),
      ),
      // حذف الحساب نهائياً — متطلّب App Store 5.1.1(v)
      GoRoute(
        path: '/delete-account',
        builder: (context, state) => const DeleteAccountScreen(),
      ),
      // الحظر والبلاغات — تشترطهما المتاجر على تطبيقات المحتوى الذي
      // ينشئه المستخدمون
      GoRoute(
        path: '/blocked',
        builder: (context, state) => const BlockedUsersScreen(),
      ),
      // رسوم الطلاب — من دفع ومن تأخّر وكم بقي
      GoRoute(
        path: '/fees',
        builder: (context, state) => const FeesScreen(),
      ),
      GoRoute(
        path: '/chat-reports',
        builder: (context, state) => const ChatReportsScreen(),
      ),
      GoRoute(
        path: '/reports/student/:id',
        builder: (context, state) => StudentReportScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'],
        ),
      ),
      // كشف اللقاءات بين تاريخين: العلامات وما طُلب في كل يوم
      GoRoute(
        path: '/reports/student/:id/log',
        builder: (context, state) => StudentLogScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'],
        ),
      ),
      // لقاءات الفصل بطاقاتٍ: المنجَز والغياب وما لم يأتِ بعد
      GoRoute(
        path: '/reports/student/:id/meetings',
        builder: (context, state) => MeetingsScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'] ?? '',
        ),
      ),
      // شهادة آخر الفصل — يفتحها الطالب ووليّه وشيخه، وتُطبع
      GoRoute(
        path: '/reports/student/:id/term-certificate',
        builder: (context, state) => TermCertificateScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'],
        ),
      ),
      GoRoute(
        path: '/statistics',
        builder: (context, state) => const StatisticsScreen(),
      ),
      GoRoute(
        path: '/dar-settings',
        builder: (context, state) => const DarSettingsScreen(),
      ),
      GoRoute(
        path: '/broadcast',
        builder: (context, state) => const BroadcastScreen(),
      ),
      GoRoute(
        path: '/dues',
        builder: (context, state) => const DuesScreen(),
      ),
      GoRoute(
        path: '/chats',
        builder: (context, state) => const ChatsListScreen(),
      ),
      GoRoute(
        path: '/chat-new',
        builder: (context, state) => const NewChatScreen(),
      ),
      GoRoute(
        path: '/chat/:id',
        builder: (context, state) =>
            ChatRoomScreen(chatId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/chat-info/:id',
        builder: (context, state) =>
            ChatInfoScreen(chatId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/subscription',
        builder: (context, state) => const SubscriptionScreen(),
      ),
      GoRoute(
        path: '/study-plans',
        // ?group=<id>&name=<اسم> لعرض خطط حلقة بعينها
        builder: (context, state) => StudyPlansScreen(
          groupId: state.uri.queryParameters['group'],
          groupName: state.uri.queryParameters['name'],
        ),
      ),
      GoRoute(
        path: '/student-plan/:id',
        builder: (context, state) => StudentPlanScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'],
        ),
      ),
      // جدول لقاءات الطالب — عرضاً وتعديلاً
      GoRoute(
        path: '/plan-schedule/:id',
        builder: (context, state) => PlanScheduleScreen(
          studentId: state.pathParameters['id']!,
          studentName: state.uri.queryParameters['name'] ?? '',
        ),
      ),
    ],
    errorBuilder: (context, state) => Scaffold(
      body: Center(child: Text('الصفحة غير موجودة: ${state.uri}')),
    ),
  );
}
