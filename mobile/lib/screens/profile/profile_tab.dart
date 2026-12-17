import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../services/chat_service.dart';
import '../../services/push_notification_service.dart';
import '../../utils/image_helper.dart';
import '../../utils/theme.dart';
import '../../utils/whatsapp.dart';
import '../../widgets/common.dart';
import '../../widgets/tajweed_notice.dart';

/// تبويب حسابي: بيانات المستخدم + بيانات الدار + رمز الدعوة + الخروج
class ProfileTab extends StatefulWidget {
  const ProfileTab({super.key});

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  Map<String, dynamic>? _institute;

  @override
  void initState() {
    super.initState();
    _loadInstitute();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadBiometric());
  }

  Future<void> _loadInstitute() async {
    // **ولا تُسأل دارٌ لِمن لا دارَ له.** الشاشةُ تُفتح الآن بلا انتساب
    // (مسار `/account`)، و`/institutes/me` يردّ عندئذٍ ٤٠٣ يُبتلَع في
    // `catch` — طلبٌ يُرسَل ليفشل، ويملأ السجلَّ بما لا يدلّ على عطب.
    if (!mounted) return;
    final user = context.read<AuthProvider>().user;
    if (user?.instituteId == null) return;
    try {
      final response =
          await ApiService().get('/institutes/me', requiresAuth: true);
      if (response['success'] == true && mounted) {
        setState(() => _institute = response['data']);
      }
    } catch (_) {}
  }

  bool _uploadingAvatar = false;
  bool _uploadingLogo = false;

  /// حالُ الدخول بالبصمة — تُقرأ مرّةً عند فتح الشاشة
  bool _biometricAvailable = false;
  bool _biometricOn = false;
  bool _biometricBusy = false;
  String _biometricLabel = 'البصمة';

  Future<void> _loadBiometric() async {
    final auth = context.read<AuthProvider>();
    final available = await auth.biometricAvailable();
    final on = await auth.biometricEnabled();
    final label = available ? await auth.biometricLabel() : 'البصمة';
    if (!mounted) return;
    setState(() {
      _biometricAvailable = available;
      _biometricOn = on;
      _biometricLabel = label;
    });
  }

  Future<void> _toggleBiometric(bool want) async {
    setState(() => _biometricBusy = true);
    final auth = context.read<AuthProvider>();
    if (want) {
      final ok = await auth.enableBiometric();
      if (!mounted) return;
      setState(() {
        _biometricOn = ok;
        _biometricBusy = false;
      });
      showAppSnackBar(
        context,
        ok
            ? 'فُعِّل الدخول بـ$_biometricLabel على هذا الجهاز'
            : (auth.error ?? 'لم يُؤكَّد $_biometricLabel'),
        isError: !ok,
      );
      return;
    }
    await auth.disableBiometric();
    if (!mounted) return;
    setState(() {
      _biometricOn = false;
      _biometricBusy = false;
    });
    showAppSnackBar(context, 'أُطفئ الدخول بـ$_biometricLabel');
  }

  /// الدعم الفني: يختار المشرف/المدير بين محادثة داخل التطبيق مع المطوّر
  /// أو محادثة واتساب معه
  /// **فحصُ الإشعارات — يقول أين تنقطع لا أنّها منقطعة.**
  ///
  /// «سمحتُ بالإشعارات ولا يصلني شيء» شكوى لا يُجاب عنها بالظنّ:
  /// السلسلةُ فيها أربعُ حلقاتٍ صامتة — إذنُ النظام، ورمزُ APNs من آبل،
  /// ورمزُ فايربيس المسجَّل في الخادم، ومفتاحُ APNs في لوحة فايربيس.
  /// وانقطاعُ أيّها يُنتج الصمتَ نفسَه بلا خطأ في مكان.
  ///
  /// فيُقرأ ما على الجهاز هنا، ويُسأل الخادمُ عمّا عنده، ويُجمَعان في
  /// لوحةٍ واحدة يقرؤها صاحبُ الهاتف ويُرسلها إن شاء.
  Future<void> _runNotificationTest() async {
    // ويُمسَك الموجِّهُ قبل الانتظار: الدوّارُ لا يُصرَف إلّا به، ولو
    // انتُظر ثم سُئل `context` بعد زوال الشاشة لَبقي الدوّار معلّقاً على
    // المكدّس — شاشةٌ سوداء تدور ولا تنتهي
    final navigator = Navigator.of(context);
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (_) => const Center(child: CircularProgressIndicator()),
    );

    final lines = <String>[];
    String hint = '';
    // الرمزُ كاملاً يُنسَخ ولا يُعرَض: به يُرسَل إشعارٌ تجريبيّ من لوحة
    // فايربيس مباشرةً، فيُعرَف أفي الخادم العلّةُ أم في ما قبله
    String fullToken = '';
    try {
      final push = PushNotificationService();
      await push.init();
      lines.add(push.isEnabled
          ? '• التطبيق: مهيَّأ للإشعارات'
          : '• التطبيق: تعذّرت التهيئة على هذا الجهاز');

      // **رمزُ آبل أوّلاً**: هو أصلُ السلسلة، وإن لم يصدر فما بعده لغو.
      // ولا يصدر إلّا إذا أجاز ملفُّ التزويد استحقاقَ الإشعارات — انظر
      // `PushNotificationService.apnsToken`
      final apns = await push.apnsToken();
      if (apns != '') {
        lines.add(apns == null || apns.isEmpty
            ? '• رمز آبل (APNs): لم يصدر ← خاصيّة الإشعارات غير مُجازة '
                'في ملفّ التزويد'
            : '• رمز آبل (APNs): صدر');
      }

      final token = await push.getToken();
      fullToken = token ?? '';
      lines.add(token == null || token.isEmpty
          ? '• رمز الجهاز: لم يصدر بعدُ'
          : '• رمز الجهاز: صدر (${token.length} حرفاً)');

      // ويُعاد تسجيلُه قبل السؤال: رمزٌ صدر ولم يبلغ الخادمَ يبدو غياباً
      await push.registerDeviceToken();

      // ويُرسَل رمزُ هذا الجهاز مع السؤال: بلا ذلك يردّ الخادمُ مجموعَ
      // الحساب كلِّه — «أُرسل إلى خمسة عشر من أربعين» — ولا يقول لصاحب
      // الهاتف ما يسأل عنه: أوَصَل إليّ أنا؟
      final res = await ApiService().post(
        '/notifications/self-test',
        {if (fullToken.isNotEmpty) 'fcmToken': fullToken},
        requiresAuth: true,
      );
      final data = res['data'] as Map<String, dynamic>?;
      if (res['success'] == true && data != null) {
        // **جوابُ هذا الجهاز أوّلاً** — فهو السؤال، وما بعده سياق
        final mine = data['mine'] as Map<String, dynamic>?;
        if (mine != null && mine['asked'] == true) {
          if (mine['known'] != true) {
            lines.add('• هذا الجهاز: رمزُه لم يبلغ الخادمَ بعدُ');
          } else if (mine['sent'] == true) {
            lines.add('• هذا الجهاز: ✅ أُرسل إليه');
          } else if (mine['code'] != null) {
            lines.add('• هذا الجهاز: ❌ تعذّر — ${mine['code']}');
          } else {
            // ومسجَّلٌ بلا حكم: لم يبلغ الإرسالُ مرحلةَ الأجوبة أصلاً —
            // لا اعتمادَ للخادم أو تعثّر. والإرشادُ أدناه يقول لِمَ، فلا
            // يُقال هنا «لم يبلغ الخادم» فيُكذِّب ما تحته
            lines.add('• هذا الجهاز: رمزُه مسجَّل — ولم يجرِ الإرسالُ');
          }
        }
        lines.add('• أجهزةٌ مسجَّلة للحساب: ${data['devices']}');
        lines.add('• أُرسل إلى: ${data['sent']}');
        // والأخطاءُ تُعَدّ ولا تُسرَد: خمسةٌ وعشرون سطراً متطابقاً تملأ
        // الشاشةَ وتُخفي ما تحتها، ومعناها كلِّها معنى سطرٍ واحد.
        // والعددُ يُقرأ من `failureCounts`، ويُرجَع إلى `failures` لخادمٍ
        // لم يُحدَّث بعدُ — فالتطبيقُ يسبق الخادمَ إلى الأجهزة
        final counts = data['failureCounts'] as Map<String, dynamic>?;
        if (counts != null && counts.isNotEmpty) {
          lines.add('• تعذّر التسليم إلى:');
          counts.forEach((code, n) => lines.add('    $code — $n'));
        } else {
          final failures = (data['failures'] as List?) ?? const [];
          if (failures.isNotEmpty) {
            lines.add('• الخطأ: ${failures.toSet().join('، ')}');
          }
        }
        hint = '${data['hint'] ?? ''}';
      } else {
        hint = '${res['message'] ?? 'تعذّر سؤال الخادم'}';
      }
    } catch (e) {
      hint = 'تعذّر الفحص: $e';
    }

    // الدوّارُ يُصرَف على كلّ حال — نجح الفحصُ أو تعثّر، بقيت الشاشةُ أو
    // زالت. أمّا عرضُ النتيجة فيحتاج شاشةً قائمة
    if (navigator.mounted) navigator.pop();
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        // وتُمرَّر إن طالت: الشاشةُ الصغيرة كانت تقطع آخرَ السطور —
        // **وآخرُها هو الإرشاد**، أي الذي يُقرأ الفحصُ كلُّه لأجله
        scrollable: true,
        title: const Text('فحص الإشعارات'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final line in lines)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text(line, style: const TextStyle(fontSize: 13)),
              ),
            if (hint.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(hint,
                  style: const TextStyle(
                      fontSize: 13, fontWeight: FontWeight.bold)),
            ],
          ],
        ),
        actions: [
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(
                  text: '${lines.join('\n')}\n$hint'
                      '${fullToken.isEmpty ? '' : '\n\nرمز الجهاز:\n$fullToken'}'));
              showAppSnackBar(ctx, 'نُسخت نتيجةُ الفحص ورمزُ الجهاز');
            },
            child: const Text('انسخ'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('إغلاق'),
          ),
        ],
      ),
    );
  }

  Future<void> _openSupport() async {
    Map<String, dynamic>? contact;
    try {
      final response =
          await ApiService().get('/support/contact', requiresAuth: true);
      if (response['success'] == true) {
        contact = Map<String, dynamic>.from(response['data']);
      }
    } catch (_) {}

    if (!mounted) return;
    if (contact == null) {
      showAppSnackBar(context, 'تعذّر جلب بيانات الدعم، حاول لاحقاً',
          isError: true);
      return;
    }

    final developer = contact['developer'] as Map?;
    final developerId = developer?['id']?.toString() ?? '';
    final developerName = developer?['name']?.toString() ?? 'الدعم الفني';
    final whatsapp = contact['whatsapp']?.toString();
    final chatAvailable =
        contact['chatAvailable'] == true && developerId.isNotEmpty;

    if (!chatAvailable && (whatsapp == null || whatsapp.isEmpty)) {
      showAppSnackBar(context, 'لا توجد وسيلة تواصل مضبوطة بعد', isError: true);
      return;
    }

    final choice = await showAppSheet<String>(
      context,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(
              leading: Icon(Icons.support_agent,
                  color: AppTheme.secondaryColor),
              title: Text('الدعم الفني',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text('اختر وسيلة التواصل مع مطوّر التطبيق'),
            ),
            const Divider(height: 1),
            if (chatAvailable)
              ListTile(
                leading: const Icon(Icons.forum_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('محادثة داخل التطبيق'),
                subtitle: Text(developerName),
                onTap: () => Navigator.pop(sheetContext, 'chat'),
              ),
            if (whatsapp != null && whatsapp.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.chat, color: Color(0xFF25D366)),
                title: const Text('محادثة واتساب'),
                subtitle: const Text('تفتح واتساب برسالة جاهزة'),
                onTap: () => Navigator.pop(sheetContext, 'whatsapp'),
              ),
          ],
        ),
      ),
    );

    if (choice == null || !mounted) return;

    if (choice == 'whatsapp') {
      final auth = context.read<AuthProvider>();
      final darName = _institute?['name'] ?? '';
      await openWhatsApp(
        context,
        whatsapp,
        message: 'السلام عليكم، أنا ${auth.user?.name ?? ''} '
            '${darName.isNotEmpty ? 'من دار $darName' : ''} — '
            'أحتاج دعماً فنياً في تطبيق شيخي.',
      );
      return;
    }

    // محادثة داخل التطبيق مع المطوّر
    final chat = ChatService.instance;
    if (!chat.isReady && !await chat.init()) {
      if (mounted) {
        showAppSnackBar(context, chat.initError ?? 'المحادثات غير متاحة',
            isError: true);
      }
      return;
    }
    try {
      final id = await chat.openPrivate(developerId, developerName);
      if (mounted) context.push('/chat/$id');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر فتح المحادثة: $e', isError: true);
      }
    }
  }

  /// تعديل اسم الملف الحالي بسهولة من الإعدادات
  Future<void> _renameSelf() async {
    final auth = context.read<AuthProvider>();
    final controller = TextEditingController(text: auth.user?.name ?? '');
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل الاسم'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'الاسم'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, controller.text.trim()),
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || !mounted) return;
    final ok = await auth.updateProfile(name: name);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم تحديث الاسم' : (auth.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  /// ربط/تعديل رقم واتساب ليظهر بجانب الاسم للتواصل السريع
  /// تغيير كلمة السر: الحالية (لمن له كلمة) ثم الجديدة مرتين
  Future<void> _changePassword() async {
    final currentC = TextEditingController();
    final newC = TextEditingController();
    final confirmC = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final hasPassword = context.read<AuthProvider>().user?.hasPassword ?? true;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تغيير كلمة السر'),
        content: Form(
          key: formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (hasPassword) ...[
                  TextFormField(
                    controller: currentC,
                    obscureText: true,
                    decoration: const InputDecoration(
                        labelText: 'كلمة السر الحالية'),
                    validator: (v) => (v == null || v.isEmpty)
                        ? 'أدخل كلمة السر الحالية'
                        : null,
                  ),
                  const SizedBox(height: 8),
                ] else
                  const Padding(
                    padding: EdgeInsets.only(bottom: 8),
                    child: Text(
                      'لا كلمة سر لحسابك بعد — عيّنها الآن.',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                TextFormField(
                  controller: newC,
                  obscureText: true,
                  decoration: const InputDecoration(
                      labelText: 'كلمة السر الجديدة',
                      helperText: '6 أحرف على الأقل'),
                  validator: (v) =>
                      (v == null || v.length < 6) ? '6 أحرف على الأقل' : null,
                ),
                const SizedBox(height: 8),
                TextFormField(
                  controller: confirmC,
                  obscureText: true,
                  decoration:
                      const InputDecoration(labelText: 'تأكيد كلمة السر'),
                  validator: (v) =>
                      v != newC.text ? 'الكلمتان غير متطابقتين' : null,
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
            onPressed: () {
              if (formKey.currentState?.validate() != true) return;
              Navigator.pop(ctx, true);
            },
            child: const Text('حفظ'),
          ),
        ],
      ),
    );

    if (ok != true || !mounted) return;
    final auth = context.read<AuthProvider>();
    final done = await auth.changePassword(
      currentPassword: hasPassword ? currentC.text : null,
      newPassword: newC.text,
    );
    if (!mounted) return;
    showAppSnackBar(
        context,
        done ? 'تم تغيير كلمة السر' : (auth.error ?? 'تعذّر تغيير كلمة السر'),
        isError: !done);
  }

  Future<void> _editWhatsApp() async {
    final auth = context.read<AuthProvider>();
    final controller =
        TextEditingController(text: auth.user?.whatsapp ?? '');
    final number = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('ربط واتساب'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'أدخل رقم واتساب بصيغة دولية بدون + أو أصفار (مثال: 966501234567). سيظهر بجانب اسمك لتواصل الأعضاء معك.',
              style: TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              autofocus: true,
              keyboardType: TextInputType.phone,
              textDirection: TextDirection.ltr,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(
                labelText: 'رقم واتساب',
                hintText: '966501234567',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, controller.text.trim()),
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
    if (number == null || !mounted) return;
    final ok = await auth.updateProfile(whatsapp: number);
    if (!mounted) return;
    showAppSnackBar(
        context,
        ok
            ? (number.isEmpty ? 'تم إلغاء ربط واتساب' : 'تم ربط واتساب')
            : (auth.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  /// اختيار وتحديث الصورة الشخصية للمستخدم
  Future<void> _changeAvatar() async {
    final dataUri = await ImageHelper.pickAsDataUri();
    if (dataUri == null || !mounted) return;
    setState(() => _uploadingAvatar = true);
    final auth = context.read<AuthProvider>();
    final ok = await auth.updateProfile(avatar: dataUri);
    if (!mounted) return;
    setState(() => _uploadingAvatar = false);
    showAppSnackBar(context, ok ? 'تم تحديث الصورة' : (auth.error ?? 'تعذّر التحديث'),
        isError: !ok);
  }

  /// اختيار وتحديث شعار الدار (للمشرف/المدير)
  Future<void> _changeInstituteLogo() async {
    final dataUri = await ImageHelper.pickAsDataUri();
    if (dataUri == null || !mounted) return;
    setState(() => _uploadingLogo = true);
    final auth = context.read<AuthProvider>();
    final ok = await auth.updateInstituteLogo(dataUri);
    if (!mounted) return;
    setState(() => _uploadingLogo = false);
    if (ok) {
      setState(() => _institute?['logo'] = dataUri);
    }
    showAppSnackBar(context, ok ? 'تم تحديث شعار الدار' : (auth.error ?? 'تعذّر التحديث'),
        isError: !ok);
  }

  /// بطاقة اشتراك الدار: الخطة، الرسوم الشهرية، الحالة، وتاريخ التجديد
  Widget _buildSubscriptionCard() {
    final sub = (_institute?['subscription'] as Map?) ?? {};
    final plan = sub['plan'] ?? 'trial';
    final fee = (sub['monthlyFee'] ?? 0);
    final suspended = sub['status'] == 'suspended';
    final expiry = sub['expiresAt'];
    final expiryDt = DateTime.tryParse('${expiry ?? ''}')?.toLocal();
    final planName =
        {'paid': 'مدفوع', 'free': 'مجاني', 'trial': 'تجريبي'}[plan] ?? plan;
    final isPaid = (fee is num && fee > 0) || plan == 'paid';

    // تنبيه قرب انتهاء الاشتراك (خلال 7 أيام)
    final daysLeft = expiryDt == null
        ? null
        : expiryDt.difference(DateTime.now()).inDays;
    final expiringSoon = daysLeft != null && daysLeft >= 0 && daysLeft <= 7;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  suspended ? Icons.block : Icons.card_membership_outlined,
                  color: suspended ? Colors.red : AppTheme.primaryColor,
                ),
                const SizedBox(width: 8),
                const Text('اشتراك الدار',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const Spacer(),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: (isPaid ? Colors.green : AppTheme.accentColor)
                        .withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(planName,
                      style: TextStyle(
                          fontSize: 12,
                          color: isPaid ? Colors.green : AppTheme.accentColor)),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (isPaid)
              Text('الرسوم الشهرية: $fee',
                  style: const TextStyle(fontSize: 14))
            else
              const Text('هذه الدار مجانية — لا رسوم',
                  style: TextStyle(fontSize: 14, color: Colors.green)),
            if (expiryDt != null) ...[
              const SizedBox(height: 6),
              Text(
                'تاريخ التجديد: ${expiryDt.year}/${expiryDt.month}/${expiryDt.day}',
                style: TextStyle(
                  fontSize: 13,
                  color: expiringSoon ? Colors.orange[800] : Colors.grey[700],
                  fontWeight:
                      expiringSoon ? FontWeight.bold : FontWeight.normal,
                ),
              ),
            ],
            if (suspended) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.red.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'الاشتراك موقوف — تواصل مع إدارة التطبيق لإعادة التفعيل',
                  style: TextStyle(fontSize: 12, color: Colors.red),
                ),
              ),
            ] else if (expiringSoon) ...[
              const SizedBox(height: 8),
              Text(
                daysLeft == 0
                    ? 'ينتهي الاشتراك اليوم — جدّد لتفادي الإيقاف'
                    : 'يتبقّى $daysLeft يوم على انتهاء الاشتراك',
                style: TextStyle(
                    fontSize: 12,
                    color: Colors.orange[800],
                    fontWeight: FontWeight.bold),
              ),
            ],
          ],
        ),
      ),
    );
  }

  String _formatExpiry(dynamic iso) {
    final dt = DateTime.tryParse(iso ?? '')?.toLocal();
    if (dt == null) return '';
    return '${dt.month}/${dt.day} ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  /// توليد رمز دعوة جديد صالح 24 ساعة — يُبطل الرمز القديم فوراً
  Future<void> _regenerateInviteCode() async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'توليد رمز دعوة جديد',
      message:
          'سيُبطل الرمز الحالي فوراً، والرمز الجديد صالح 24 ساعة. من انضم سابقاً لا يتأثر. متابعة؟',
      confirmText: 'توليد رمز جديد',
    );
    if (!confirmed || !mounted) return;

    try {
      final response = await ApiService().post(
        '/institutes/me/regenerate-invite',
        {},
        requiresAuth: true,
      );
      if (!mounted) return;
      if (response['success'] == true) {
        showAppSnackBar(context, 'تم توليد رمز دعوة جديد');
        _loadInstitute();
      } else {
        showAppSnackBar(context, response['message'] ?? 'حدث خطأ',
            isError: true);
      }
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذر توليد الرمز', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user!;

    // **ومن دارُه لم تُقبل بعدُ ليس مديراً لها اليوم.**
    //
    // الشاشةُ تُفتح الآن بلا انتساب (مسار `/account`)، وأبوابُ الإدارة
    // فيها معلَّقةٌ بالدور وحده. فيراها صاحبُ الدار المعلَّقة — إعلاناتُ
    // الدار ورمزُ الدعوة والاشتراكُ والدعمُ الفنّي — والخادمُ يردُّها
    // بـ٤٠٣، فيُقرأ الردُّ «تعذّر… حاول لاحقاً» وليس فيها عطبٌ ولا
    // تأخير: دارُه لم تُقبل، وهذا كلُّ ما في الأمر.
    final manages = user.canManage && !auth.institutePending;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // بطاقة المستخدم
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                GestureDetector(
                  onTap: _uploadingAvatar ? null : _changeAvatar,
                  child: Stack(
                    alignment: Alignment.bottomLeft,
                    children: [
                      AppAvatar(
                        name: user.name,
                        imageData: user.avatar,
                        radius: 40,
                      ),
                      Container(
                        padding: const EdgeInsets.all(5),
                        decoration: BoxDecoration(
                          color: AppTheme.primaryColor,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 2),
                        ),
                        child: _uploadingAvatar
                            ? const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2, color: Colors.white),
                              )
                            : const Icon(Icons.camera_alt,
                                size: 14, color: Colors.white),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Flexible(
                      child: Text(
                        user.name,
                        style: Theme.of(context).textTheme.titleLarge?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.edit_outlined, size: 18),
                      tooltip: 'تعديل الاسم',
                      onPressed: _renameSelf,
                    ),
                  ],
                ),
                Text(user.roleArabic,
                    style: TextStyle(color: Colors.grey[600])),
                const SizedBox(height: 4),
                Text(
                  user.phoneNumber,
                  textDirection: TextDirection.ltr,
                  style: TextStyle(color: Colors.grey[600]),
                ),
              ],
            ),
          ),
        ),

        // ربط واتساب — يظهر بجانب الاسم لتواصل الأعضاء
        Card(
          child: ListTile(
            leading: const Icon(Icons.chat, color: Color(0xFF25D366)),
            title: const Text('ربط واتساب',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text(
              (user.whatsapp != null && user.whatsapp!.isNotEmpty)
                  ? user.whatsapp!
                  : 'اربط رقمك ليتواصل معك الأعضاء عبر واتساب',
              textDirection:
                  (user.whatsapp != null && user.whatsapp!.isNotEmpty)
                      ? TextDirection.ltr
                      : TextDirection.rtl,
            ),
            trailing: const Icon(Icons.edit_outlined, size: 18),
            onTap: _editWhatsApp,
          ),
        ),

        // تغيير كلمة السر — كلمة السر تخصّ الحساب لا الملف
        Card(
          child: ListTile(
            leading: const Icon(Icons.lock_outline,
                color: AppTheme.primaryColor),
            title: const Text('تغيير كلمة السر',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle: const Text('كلمة سر الحساب — تدخل بها كل ملفاتك'),
            trailing: const Icon(Icons.chevron_left),
            onTap: _changePassword,
          ),
        ),

        /**
         * **الدخولُ بالبصمة** — ولا تُحفَظ كلمةُ السر لأجله.
         *
         * جلسةُ المستخدم تنقضي بعد أيّامٍ من تركها فيُطلَب منه كتابتُها،
         * فيُمنَح الجهازُ رمزاً يُحفَظ خلف بصمته. ويُبطَل الرمزُ وحدَه إن
         * ضاع الجهاز — بخلاف كلمة السر التي لا تُبطَل إلّا بتغييرها كلِّها.
         *
         * ولا يُعرَض إلّا لمن في جهازه بصمةٌ مُسجَّلة: عرضُ مفتاحٍ لا يعمل
         * وعدٌ بما لا يقع.
         */
        if (_biometricAvailable)
          Card(
            child: SwitchListTile(
              secondary: const Icon(Icons.fingerprint,
                  color: AppTheme.primaryColor),
              title: Text('الدخول بـ$_biometricLabel',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text(
                _biometricOn
                    ? 'تدخل بلمسةٍ بدل كتابة كلمة السر. ولا تُحفَظ كلمةُ '
                        'سرك في الجهاز.'
                    : 'بدل كتابة كلمة السر في كل مرة',
                style: const TextStyle(fontSize: 11),
              ),
              value: _biometricOn,
              onChanged: _biometricBusy ? null : _toggleBiometric,
            ),
          ),

        // الملفات المتعددة (أشخاص مختلفون تحت نفس الحساب) + تبديل بينها
        Card(
          child: ListTile(
            leading: const Icon(Icons.switch_account_outlined,
                color: AppTheme.primaryColor),
            title: const Text('الملفات وتبديل الحساب',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle:
                const Text('عدة أشخاص بأسماء مختلفة تحت نفس الرقم وكلمة السر'),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/profiles'),
          ),
        ),

        // الأذكار — بابٌ عامّ لا يخصّ داراً، ولذلك جاء قبل بطاقتها
        Card(
          child: ListTile(
            leading: const Icon(Icons.auto_awesome,
                color: AppTheme.secondaryColor),
            title: const Text('الأذكار والأدعية',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle: const Text(
                'أذكار الصباح والمساء والنوم والاستخارة — تعمل بلا إنترنت'),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/dhikr'),
          ),
        ),

        // شيخي AI — يخصّ الشخص لا الدار، فهو هنا لا في إدارة الدار
        Card(
          child: ListTile(
            leading: const Icon(Icons.auto_awesome_motion_outlined,
                color: AppTheme.accentColor),
            title: const Text('شيخي AI',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle: const Text(
                'تسميعٌ وتصحيحٌ فوريّ، ومحادثةٌ صوتية، ومنبّه صلاة'),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/ai'),
          ),
        ),

        // بطاقة الدار
        if (_institute != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      // شعار الدار — قابل للتغيير من المشرف/المدير
                      GestureDetector(
                        onTap: (manages && !_uploadingLogo)
                            ? _changeInstituteLogo
                            : null,
                        child: Stack(
                          alignment: Alignment.bottomLeft,
                          children: [
                            AppAvatar(
                              name: _institute!['name'] ?? 'الدار',
                              imageData: _institute!['logo'],
                              radius: 22,
                            ),
                            if (manages)
                              Container(
                                padding: const EdgeInsets.all(3),
                                decoration: BoxDecoration(
                                  color: AppTheme.primaryColor,
                                  shape: BoxShape.circle,
                                  border:
                                      Border.all(color: Colors.white, width: 1.5),
                                ),
                                child: _uploadingLogo
                                    ? const SizedBox(
                                        width: 10,
                                        height: 10,
                                        child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                            color: Colors.white),
                                      )
                                    : const Icon(Icons.camera_alt,
                                        size: 10, color: Colors.white),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          _institute!['name'] ?? '',
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ),
                  if (_institute!['description'] != null &&
                      '${_institute!['description']}'.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text('${_institute!['description']}'),
                  ],

                  // رمز الدعوة (للمشرفين) — صالح 24 ساعة من توليده
                  if (manages &&
                      _institute!['inviteCode'] != null) ...[
                    const Divider(height: 24),
                    Row(
                      children: [
                        Text('رمز الدعوة',
                            style: TextStyle(
                                fontSize: 12, color: Colors.grey[600])),
                        const SizedBox(width: 8),
                        if (_institute!['inviteCodeValid'] == true)
                          Text(
                            'صالح حتى ${_formatExpiry(_institute!['inviteCodeExpiresAt'])}',
                            style: const TextStyle(
                                fontSize: 11, color: Colors.green),
                          )
                        else
                          const Text(
                            'منتهي الصلاحية — ولّد رمزاً جديداً',
                            style:
                                TextStyle(fontSize: 11, color: Colors.red),
                          ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Expanded(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 16, vertical: 10),
                            decoration: BoxDecoration(
                              color:
                                  AppTheme.primaryColor.withOpacity(0.08),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              _institute!['inviteCode'],
                              textDirection: TextDirection.ltr,
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                                letterSpacing: 2,
                                color: AppTheme.primaryColor,
                              ),
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'نسخ',
                          icon: const Icon(Icons.copy_outlined),
                          onPressed: () {
                            Clipboard.setData(ClipboardData(
                                text: _institute!['inviteCode']));
                            showAppSnackBar(context, 'تم نسخ رمز الدعوة');
                          },
                        ),
                        IconButton(
                          tooltip: 'توليد رمز جديد صالح 24 ساعة',
                          icon: const Icon(Icons.refresh),
                          onPressed: _regenerateInviteCode,
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'الرمز صالح 24 ساعة من توليده — شاركه مع من تريد ضمّه، وزر التحديث يولّد رمزاً جديداً ويُبطل القديم',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey[600]),
                    ),
                  ],
                ],
              ),
            ),
          ),

        // دوري (عضويات متعددة — التبديل بين الدور)
        if (user.memberships.length > 1)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Text('دوري',
                        style: TextStyle(
                            fontSize: 13, color: Colors.grey[600])),
                  ),
                  ...user.memberships.map((m) {
                    final isActive = m.instituteId == user.instituteId;
                    return ListTile(
                      dense: true,
                      leading: Icon(
                        isActive
                            ? Icons.radio_button_checked
                            : Icons.radio_button_off,
                        color: isActive ? AppTheme.primaryColor : Colors.grey,
                      ),
                      title: Text(m.instituteName,
                          style: TextStyle(
                              fontWeight: isActive
                                  ? FontWeight.bold
                                  : FontWeight.normal)),
                      subtitle: Text(m.roleArabic,
                          style: const TextStyle(fontSize: 12)),
                      onTap: isActive
                          ? null
                          : () async {
                              final auth = context.read<AuthProvider>();
                              final ok = await auth
                                  .switchInstitute(m.instituteId);
                              if (!context.mounted) return;
                              if (ok) {
                                showAppSnackBar(context,
                                    'تم التبديل إلى ${m.instituteName}');
                                _loadInstitute();
                              } else {
                                showAppSnackBar(
                                    context, auth.error ?? 'حدث خطأ',
                                    isError: true);
                              }
                            },
                    );
                  }),
                ],
              ),
            ),
          ),

        // الانضمام لدار أخرى أو إنشاء دار
        Card(
          child: ListTile(
            leading:
                const Icon(Icons.add_business_outlined, color: AppTheme.primaryColor),
            title: const Text('الانضمام لدار أخرى / إنشاء دار'),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/onboarding'),
          ),
        ),

        // مغادرة الدار (لغير مدير الدار)
        if (user.role != 'super_admin' && user.instituteId != null)
          Card(
            child: ListTile(
              leading:
                  const Icon(Icons.exit_to_app, color: Colors.orange),
              title: const Text('مغادرة الدار الحالية'),
              onTap: () async {
                final confirmed = await showConfirmDialog(
                  context,
                  title: 'مغادرة الدار',
                  message:
                      'ستخرج من هذه الدار وتفقد الوصول لبياناتها. حسابك يبقى ويمكنك الانضمام لأي دار أو إنشاء دارك. متابعة؟',
                  confirmText: 'مغادرة',
                  isDestructive: true,
                );
                if (!confirmed || !context.mounted) return;
                final auth = context.read<AuthProvider>();
                final ok = await auth.leaveInstitute();
                if (!context.mounted) return;
                if (ok) {
                  showAppSnackBar(context, 'تمت مغادرة الدار');
                } else {
                  showAppSnackBar(context, auth.error ?? 'حدث خطأ',
                      isError: true);
                }
              },
            ),
          ),

        // بطاقة الاشتراك والرسوم (لمدير/مشرف الدار)
        if (manages && _institute != null) _buildSubscriptionCard(),

        // إعدادات الدار (الفصل، الإعلان، القوانين) — للمدير/المشرف
        if (manages)
          Card(
            child: ListTile(
              leading: const Icon(Icons.tune, color: AppTheme.primaryColor),
              title: const Text('إعدادات الدار',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('الفصل الدراسي، الإعلان العام، قوانين الدار'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/dar-settings'),
            ),
          ),

        // بلاغات المحادثات — للمدير/المشرف. لا يكفي أن يُبلِّغ العضو:
        // تشترط المتاجر أن يكون للبلاغ من ينظر فيه.
        if (manages)
          Card(
            child: ListTile(
              leading: const Icon(Icons.flag_outlined, color: Colors.orange),
              title: const Text('بلاغات المحادثات',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('ما أبلغ عنه الأعضاء من رسائل مسيئة'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/chat-reports'),
            ),
          ),

        // إشعارات الدار المستهدفة — للمدير/المشرف
        if (manages)
          Card(
            child: ListTile(
              leading: const Icon(Icons.notifications_active_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('إشعارات الدار',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('إرسال إشعار للكل/حلقات/أفراد + الأرشيف'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/broadcast'),
            ),
          ),

        // فحصُ الإشعارات — لكلّ أحد: يخصّ جهازَه هو
        Card(
          child: ListTile(
            leading: const Icon(Icons.notifications_paused_outlined,
                color: AppTheme.secondaryColor),
            title: const Text('فحص الإشعارات',
                style: TextStyle(fontWeight: FontWeight.bold)),
            subtitle:
                const Text('لا تصلك الإشعارات؟ اكبس ليُرسَل إشعارٌ تجريبيّ'),
            trailing: const Icon(Icons.chevron_left),
            onTap: _runNotificationTest,
          ),
        ),

        // الدعم الفني — لإدارة الدار وحدها (المشرف ومدير الدار)
        if (manages)
          Card(
            child: ListTile(
              leading: const Icon(Icons.support_agent,
                  color: AppTheme.secondaryColor),
              title: const Text('الدعم الفني',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('تواصل مع مطوّر التطبيق — محادثة أو واتساب'),
              trailing: const Icon(Icons.chevron_left),
              onTap: _openSupport,
            ),
          ),

        // مطبعة الدار (لمدير/مشرف الدار) — ربط الشهادات بمطبعة
        if (manages)
          Card(
            child: ListTile(
              leading:
                  const Icon(Icons.print_outlined, color: AppTheme.primaryColor),
              title: const Text('مطبعة الدار',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle:
                  const Text('اربط دارك بمطبعة لإرسال الشهادات للطباعة'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/dar-press'),
            ),
          ),

        // لوحة المطبعة (لمن يملك مطبعة) أو إنشاء مطبعة
        Card(
          child: ListTile(
            leading: const Icon(Icons.print_rounded, color: Colors.brown),
            title: Text(user.ownsPress ? 'لوحة المطبعة' : 'إنشاء مطبعة',
                style: const TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text(user.ownsPress
                ? 'إدارة الدور المرتبطة وطلبات الطباعة'
                : 'أنشئ مطبعة لاستقبال شهادات الدور وطباعتها'),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/press'),
          ),
        ),

        // لوحة المطوّر (لمطوّري المنصة فقط)
        if (user.isPlatformAdmin)
          Card(
            child: ListTile(
              leading: const Icon(Icons.developer_mode,
                  color: AppTheme.accentColor),
              title: const Text('لوحة المطوّر',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('إحصائيات المنصة، الاشتراكات، الإشعارات العامة'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/developer'),
            ),
          ),

        const SizedBox(height: 8),

        // المحظورون — تشترط المتاجر أن يجد العضو حظرَه موضعاً يراجعه فيه
        Card(
          child: ListTile(
            leading: const Icon(Icons.block),
            title: const Text('المحظورون'),
            subtitle: const Text('من لا تصلك رسائلهم',
                style: TextStyle(fontSize: 12)),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => context.push('/blocked'),
          ),
        ),

        /**
         * تنبيهُ «شيخي AI» — **مكانُه هنا شرطُ رخصةِ نموذج التجويد.**
         *
         * الرخصةُ تُلزم بأن يبقى التنبيهُ مبلوغاً في كلّ وقتٍ من القائمة
         * الرئيسة أو شاشة «عن التطبيق» أو المساعدة، لا أن يُعرَض مرّةً
         * عند أوّل استعمالٍ ثم يُنسى. وإخفاؤه أو تصغيرُه خرقٌ لها نصّاً.
         */
        Card(
          child: ListTile(
            leading: const Icon(Icons.info_outline),
            title: const Text('عن شيخي AI'),
            subtitle: const Text('ما هو، وما حدودُه',
                style: TextStyle(fontSize: 12)),
            trailing: const Icon(Icons.chevron_left),
            onTap: () => showTajweedNotice(context, mustAcknowledge: false),
          ),
        ),

        // تسجيل الخروج
        Card(
          child: ListTile(
            leading: const Icon(Icons.logout, color: Colors.red),
            title: const Text('تسجيل الخروج',
                style: TextStyle(color: Colors.red)),
            onTap: () async {
              final confirmed = await showConfirmDialog(
                context,
                title: 'تسجيل الخروج',
                message: 'هل أنت متأكد من تسجيل الخروج؟',
                confirmText: 'خروج',
                isDestructive: true,
              );
              if (confirmed && context.mounted) {
                await context.read<AuthProvider>().logout();
              }
            },
          ),
        ),

        // حذف الحساب نهائياً — إلزامي لمتاجر التطبيقات (App Store 5.1.1(v))
        Card(
          child: ListTile(
            leading: const Icon(Icons.delete_forever_outlined, color: Colors.red),
            title: const Text('حذف الحساب',
                style: TextStyle(color: Colors.red)),
            subtitle: const Text('حذف نهائي لحسابك وكل بياناتك',
                style: TextStyle(fontSize: 12)),
            trailing: const Icon(Icons.chevron_left, color: Colors.red),
            onTap: () => context.push('/delete-account'),
          ),
        ),

        const SizedBox(height: 16),
        Center(
          child: Text(
            'تطبيق شيخي — الإصدار 1.1.8',
            style: TextStyle(fontSize: 12, color: Colors.grey[500]),
          ),
        ),
      ],
    );
  }
}
