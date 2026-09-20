import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../utils/arabic_name.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة الدخول:
///  - الوضع الاعتيادي: رقم الجوال + كلمة السر
///  - رمز التحقق SMS: للتسجيل الجديد أو استعادة كلمة السر فقط
class LoginScreen extends StatefulWidget {
  /// عند القدوم من شاشة الترحيب بزر «إنشاء حساب» تُفتح في وضع التسجيل مباشرة
  final bool registerMode;

  const LoginScreen({super.key, this.registerMode = false});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  final _otpController = TextEditingController();
  final _nameController = TextEditingController();
  // ملفات إضافية تحت الحساب نفسه (اختيارية) — أخ أو ابن يشارك الرقم
  final List<TextEditingController> _extraProfiles = [];
  final _newPasswordController = TextEditingController();
  final _inviteCodeController = TextEditingController();

  String _countryCode = AppConstants.defaultCountryCode;

  /// password = دخول اعتيادي | otp = تسجيل جديد / استعادة كلمة سر
  String _mode = 'password';

  /// register = حساب جديد | reset = استعادة/تعيين كلمة سر
  String _otpPurpose = 'register';
  bool _otpSent = false;
  bool _obscurePassword = true;

  int _resendCooldown = 0;
  Timer? _resendTimer;

  // عدّاد إعادة الإرسال: 3 دقائق (رسائل SMS قد تتأخر بالوصول)
  static const _resendCooldownSeconds = 180;

  /// أَمُفعَّلٌ الدخولُ بالبصمة على هذا الجهاز؟ وبأيّ اسمٍ يُدعى؟
  bool _biometricReady = false;
  String _biometricLabel = 'البصمة';

  @override
  void initState() {
    super.initState();
    if (widget.registerMode) {
      _mode = 'otp';
      _otpPurpose = 'register';
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _prepareEntry());
  }

  /// **رقمُه يُعبَّأ، وزرُّ البصمة يظهر إن كان مُفعَّلاً.**
  ///
  /// ورقمُ الهاتف ليس سرّاً، فيُحفَظ بلا شرطٍ ولا سؤال — وكتابتُه في كلّ
  /// مرّة عملٌ لا معنى له. وأمّا كلمةُ السر فلا تُحفَظ: يُغني عنها رمزُ
  /// الجهاز خلف البصمة.
  Future<void> _prepareEntry() async {
    final auth = context.read<AuthProvider>();
    final phone = await auth.lastPhone();
    final enabled = await auth.biometricEnabled();
    final label = enabled ? await auth.biometricLabel() : 'البصمة';
    if (!mounted) return;
    setState(() {
      if (phone != null && _phoneController.text.trim().isEmpty) {
        _phoneController.text = phone;
      }
      _biometricReady = enabled;
      _biometricLabel = label;
    });
  }

  Future<void> _loginWithBiometric() async {
    final auth = context.read<AuthProvider>();
    final ok = await auth.loginWithBiometric();
    if (!mounted) return;
    if (ok) return; // الموجّهُ ينقله، فلا رسالة
    // وإن سقط الرمزُ اختفى الزرّ: أُبطل أو انقضى أجلُه
    final still = await auth.biometricEnabled();
    if (!mounted) return;
    setState(() => _biometricReady = still);
    if (auth.error != null) {
      showAppSnackBar(context, auth.error!, isError: true);
    }
  }

  @override
  void dispose() {
    _resendTimer?.cancel();
    _phoneController.dispose();
    _passwordController.dispose();
    _otpController.dispose();
    _nameController.dispose();
    for (final c in _extraProfiles) {
      c.dispose();
    }
    _newPasswordController.dispose();
    _inviteCodeController.dispose();
    super.dispose();
  }

  /// الرقم الكامل بصيغة E.164
  String get _fullPhoneNumber {
    var number = _phoneController.text.trim();
    if (number.startsWith('0')) {
      number = number.substring(1);
    }
    return '$_countryCode$number';
  }

  void _startResendCooldown() {
    _resendTimer?.cancel();
    setState(() => _resendCooldown = _resendCooldownSeconds);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_resendCooldown <= 1) {
        timer.cancel();
      }
      if (mounted) setState(() => _resendCooldown -= 1);
    });
  }

  String get _cooldownText {
    final m = _resendCooldown ~/ 60;
    final s = (_resendCooldown % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  void _enterOtpMode(String purpose) {
    setState(() {
      _mode = 'otp';
      _otpPurpose = purpose;
      _otpSent = false;
      _otpController.clear();
    });
  }

  // ---------- الدخول بكلمة السر ----------
  Future<void> _loginWithPassword() async {
    if (!_formKey.currentState!.validate()) return;

    final auth = context.read<AuthProvider>();
    final result = await auth.loginWithPassword(
      phoneNumber: _fullPhoneNumber,
      password: _passwordController.text,
    );

    if (!mounted) return;

    if (result == PasswordLoginResult.needsPasswordSetup) {
      _enterOtpMode('reset');
      showAppSnackBar(context,
          'لا توجد كلمة سر لهذا الحساب بعد — ادخل بالكود وعيّن كلمة سرك');
    } else if (result == PasswordLoginResult.failed) {
      showAppSnackBar(context, auth.error ?? 'بيانات الدخول غير صحيحة',
          isError: true);
    }
    // النجاح: الـ router يوجّه تلقائياً
  }

  // ---------- مسار الكود ----------
  Future<void> _requestOTP() async {
    if (_phoneController.text.trim().length < 7) {
      showAppSnackBar(context, 'أدخل رقم الجوال أولاً', isError: true);
      return;
    }

    final auth = context.read<AuthProvider>();
    final success =
        await auth.requestOTP(_fullPhoneNumber, intent: _otpPurpose);

    if (!mounted) return;

    if (success) {
      setState(() => _otpSent = true);
      _startResendCooldown();
      showAppSnackBar(context, 'تم إرسال رمز التحقق إلى $_fullPhoneNumber');
    } else if (auth.errorCode == 'PHONE_ALREADY_REGISTERED') {
      // ليس خطأً يُعرض ويُنسى: نأخذه إلى حسابه بدل أن يقف عند الرسالة
      _alreadyRegistered();
    } else {
      showAppSnackBar(context, auth.error ?? 'حدث خطأ في إرسال الرمز',
          isError: true);
    }
  }

  /// الرقم له حساب: نعرض عليه الدخول بكلمة سره أو استعادتها بالكود.
  /// رمز الدعوة الذي كتبه يبقى في مكانه، فينضمّ به إلى الدار عند دخوله
  /// بالكود بدل أن يضيع منه.
  Future<void> _alreadyRegistered() async {
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('هذا الرقم له حساب بالفعل'),
        content: const Text(
            'لا حاجة لإنشاء حساب جديد — ادخل إلى حسابك بكلمة سرك، '
            'أو استعدها برمز تحقق إن نسيتها.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, 'reset'),
            child: const Text('نسيت كلمة السر'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, 'password'),
            child: const Text('الدخول بكلمة السر'),
          ),
        ],
      ),
    );
    if (!mounted || choice == null) return;
    setState(() {
      if (choice == 'password') {
        _mode = 'password';
        _otpSent = false;
        _otpController.clear();
      } else {
        _otpPurpose = 'reset';
        _otpSent = false;
        _otpController.clear();
      }
    });
  }

  Future<void> _submitOtp() async {
    if (!_formKey.currentState!.validate()) return;

    final auth = context.read<AuthProvider>();
    final isRegister = _otpPurpose == 'register';

    final success = await auth.verifyOTP(
      phoneNumber: _fullPhoneNumber,
      otp: _otpController.text.trim(),
      // النيّة تصل الخادم كي يرفض إنشاء حساب برقم له حساب
      intent: _otpPurpose,
      name: isRegister
          ? normalizeArabicName(_nameController.text)
          : null,
      password: isRegister ? _newPasswordController.text : null,
      newPassword: isRegister ? null : _newPasswordController.text,
      // رمز الدعوة يُرسَل في المسارين: من له حساب وأدخل رمز داره ينضمّ
      // إليها عند دخوله، وكان الرمز يُهمَل خارج مسار التسجيل فيدخله
      // المستخدم ولا ينضمّ لشيء ولا يُخبَر بذلك.
      instituteInviteCode: _inviteCodeController.text.trim().isNotEmpty
          ? _inviteCodeController.text.trim()
          : null,
    );

    if (!mounted) return;

    if (success && isRegister) {
      // الملفات الإضافية تُنشأ بعد نجاح التسجيل (الملف الأول هو المالك)
      for (final c in _extraProfiles) {
        final extra = normalizeArabicName(c.text);
        if (extra.isEmpty) continue;
        final ok = await auth.createProfile(extra);
        if (!mounted) return;
        if (!ok) {
          showAppSnackBar(context,
              'تعذّر إنشاء ملف «$extra»: ${auth.error ?? 'خطأ'}',
              isError: true);
        }
      }
      return;
    }

    // انضمّ لدار برمز الدعوة الآن — نُخبره بها بدل صمتٍ مربك
    final joined = auth.joinedInstitute;
    if (success && joined != null && joined.isNotEmpty) {
      showAppSnackBar(context, 'تم دخولك وانضمامك إلى $joined');
      return;
    }

    if (!success) {
      final error = auth.error ?? 'حدث خطأ في التحقق من الرمز';
      if (auth.errorCode == 'PHONE_ALREADY_REGISTERED') {
        _alreadyRegistered();
      } else if (error.contains('الاسم مطلوب')) {
        // الرقم غير مسجل — حوّله لمسار التسجيل
        setState(() => _otpPurpose = 'register');
        showAppSnackBar(context, 'هذا الرقم غير مسجل — أكمل بيانات التسجيل');
      } else {
        showAppSnackBar(context, error, isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();

    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        foregroundColor: AppTheme.primaryColor,
        leading: IconButton(
          icon: const Icon(Icons.arrow_forward),
          onPressed: () =>
              context.canPop() ? context.pop() : context.go('/welcome'),
        ),
      ),
      body: SafeArea(
        child: ResponsiveCenter(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24.0),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: 32),
                  // شعار التطبيق (يسقط للأيقونة الافتراضية إن لم يوجد الملف)
                  Image.asset(
                    'assets/icons/app_icon.png',
                    height: 110,
                    errorBuilder: (context, error, stack) => const Icon(
                      Icons.menu_book_rounded,
                      size: 80,
                      color: AppTheme.primaryColor,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'تطبيق شيخي',
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: AppTheme.primaryColor,
                        ),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _mode == 'password'
                        ? 'إدارة دور القرآن الكريم'
                        : _otpPurpose == 'register'
                            ? 'إنشاء حساب جديد'
                            : 'استعادة كلمة السر',
                    style: Theme.of(context).textTheme.bodyLarge,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 32),

                  // رقم الهاتف مع رمز الدولة (مشترك بين الوضعين)
                  Row(
                    textDirection: TextDirection.ltr,
                    children: [
                      SizedBox(
                        width: 110,
                        child: DropdownButtonFormField<String>(
                          value: _countryCode,
                          items: AppConstants.countryCodes
                              .map((code) => DropdownMenuItem(
                                    value: code,
                                    child: Text(code,
                                        textDirection: TextDirection.ltr),
                                  ))
                              .toList(),
                          onChanged: _otpSent
                              ? null
                              : (value) =>
                                  setState(() => _countryCode = value!),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextFormField(
                          controller: _phoneController,
                          decoration: const InputDecoration(
                            labelText: 'رقم الجوال',
                            hintText: '59xxxxxxx',
                            prefixIcon: Icon(Icons.phone_android),
                          ),
                          keyboardType: TextInputType.phone,
                          textDirection: TextDirection.ltr,
                          inputFormatters: [
                            FilteringTextInputFormatter.digitsOnly,
                          ],
                          enabled: !_otpSent,
                          validator: (value) {
                            if (value == null || value.trim().isEmpty) {
                              return 'أدخل رقم الجوال';
                            }
                            if (value.trim().length < 7) {
                              return 'رقم غير صحيح';
                            }
                            return null;
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  if (_mode == 'password')
                    ..._buildPasswordMode(auth)
                  else
                    ..._buildOtpMode(auth),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  // ---------- واجهة الدخول بكلمة السر ----------
  List<Widget> _buildPasswordMode(AuthProvider auth) {
    return [
      // **وزرُّ البصمة قبل كلمة السر** — فمن فعّله لا يريد كتابتها
      if (_biometricReady) ...[
        OutlinedButton.icon(
          onPressed: auth.isLoading ? null : _loginWithBiometric,
          icon: const Icon(Icons.fingerprint),
          label: Padding(
            padding: const EdgeInsets.all(12),
            child: Text('الدخول بـ$_biometricLabel',
                style: const TextStyle(fontSize: 16)),
          ),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            const Expanded(child: Divider()),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text('أو بكلمة السر',
                  style: TextStyle(fontSize: 12, color: Colors.grey[600])),
            ),
            const Expanded(child: Divider()),
          ],
        ),
        const SizedBox(height: 16),
      ],
      TextFormField(
        controller: _passwordController,
        decoration: InputDecoration(
          labelText: 'كلمة السر',
          prefixIcon: const Icon(Icons.lock_outline),
          suffixIcon: IconButton(
            icon: Icon(
                _obscurePassword ? Icons.visibility_off : Icons.visibility),
            onPressed: () =>
                setState(() => _obscurePassword = !_obscurePassword),
          ),
        ),
        obscureText: _obscurePassword,
        validator: (value) =>
            (value == null || value.isEmpty) ? 'أدخل كلمة السر' : null,
      ),
      const SizedBox(height: 24),
      ElevatedButton(
        onPressed: auth.isLoading ? null : _loginWithPassword,
        child: Padding(
          padding: const EdgeInsets.all(12.0),
          child: auth.isLoading
              ? const SizedBox(
                  height: 24,
                  width: 24,
                  child: CircularProgressIndicator(
                    strokeWidth: 2.5,
                    valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                  ),
                )
              : const Text('تسجيل الدخول', style: TextStyle(fontSize: 16)),
        ),
      ),
      const SizedBox(height: 16),
      Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          TextButton(
            onPressed: () => _enterOtpMode('register'),
            child: const Text('حساب جديد'),
          ),
          const Text('|'),
          TextButton(
            onPressed: () => _enterOtpMode('reset'),
            child: const Text('نسيت كلمة السر؟'),
          ),
        ],
      ),
    ];
  }

  // ---------- واجهة مسار الكود (تسجيل / استعادة) ----------
  List<Widget> _buildOtpMode(AuthProvider auth) {
    final isRegister = _otpPurpose == 'register';

    return [
      if (!_otpSent) ...[
        Text(
          isRegister
              ? 'سنرسل رمز تحقق لرقمك لإنشاء الحساب'
              : 'سنرسل رمز تحقق لرقمك لتعيين كلمة سر جديدة',
          style: TextStyle(color: Colors.grey[600], fontSize: 13),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 16),
        ElevatedButton(
          onPressed: auth.isLoading ? null : _requestOTP,
          child: Padding(
            padding: const EdgeInsets.all(12.0),
            child: auth.isLoading
                ? const SizedBox(
                    height: 24,
                    width: 24,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.5,
                      valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                    ),
                  )
                : const Text('إرسال رمز التحقق',
                    style: TextStyle(fontSize: 16)),
          ),
        ),
      ] else ...[
        TextFormField(
          controller: _otpController,
          decoration: const InputDecoration(
            labelText: 'رمز التحقق',
            hintText: '######',
            prefixIcon: Icon(Icons.sms_outlined),
            counterText: '',
          ),
          keyboardType: TextInputType.number,
          textDirection: TextDirection.ltr,
          textAlign: TextAlign.center,
          maxLength: 6,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          autofocus: true,
          validator: (value) {
            if (value == null || value.trim().length != 6) {
              return 'أدخل رمز التحقق المكوّن من 6 أرقام';
            }
            return null;
          },
        ),
        const SizedBox(height: 16),
        if (isRegister) ...[
          TextFormField(
            controller: _nameController,
            decoration: const InputDecoration(
              labelText: 'الاسم الرباعي بالعربية',
              hintText: 'مثال: محمد أديب عثمان الأحمد',
              helperText: 'اسمك واسم أبيك وجدّك وعائلتك — بالعربية',
              prefixIcon: Icon(Icons.person_outline),
            ),
            textInputAction: TextInputAction.next,
            validator: (value) {
              if (_otpPurpose != 'register') return null;
              return validateArabicFullName(value);
            },
          ),
          const SizedBox(height: 16),

          // ملفات إضافية تحت الحساب نفسه — اختيارية
          ..._extraProfiles.asMap().entries.map((e) => Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: TextFormField(
                  controller: e.value,
                  decoration: InputDecoration(
                    labelText: 'اسم الملف ${e.key + 2} (رباعي بالعربية)',
                    prefixIcon: const Icon(Icons.person_add_alt_1_outlined),
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.close, color: Colors.red),
                      tooltip: 'حذف هذا الملف',
                      onPressed: () => setState(() {
                        _extraProfiles.removeAt(e.key).dispose();
                      }),
                    ),
                  ),
                  validator: (value) {
                    if (value == null || value.trim().isEmpty) return null;
                    return validateArabicFullName(value);
                  },
                ),
              )),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: () => setState(
                  () => _extraProfiles.add(TextEditingController())),
              icon: const Icon(Icons.add_circle_outline, size: 20),
              label: Text(_extraProfiles.isEmpty
                  ? 'إضافة ملف آخر لنفس الحساب (اختياري)'
                  : 'إضافة ملف آخر'),
            ),
          ),
          const SizedBox(height: 8),
        ],
        TextFormField(
          controller: _newPasswordController,
          decoration: InputDecoration(
            labelText: isRegister ? 'كلمة السر' : 'كلمة السر الجديدة',
            helperText: '6 أحرف على الأقل',
            prefixIcon: const Icon(Icons.lock_outline),
            suffixIcon: IconButton(
              icon: Icon(
                  _obscurePassword ? Icons.visibility_off : Icons.visibility),
              onPressed: () =>
                  setState(() => _obscurePassword = !_obscurePassword),
            ),
          ),
          obscureText: _obscurePassword,
          validator: (value) {
            if (value == null || value.length < 6) {
              return 'كلمة السر 6 أحرف على الأقل';
            }
            return null;
          },
        ),
        // يظهر في التسجيل، وفي الاستعادة أيضاً إن كان يحمل رمزاً كتبه
        // المستخدم قبل أن نكتشف أن له حساباً — فينضمّ به لداره
        if (isRegister || _inviteCodeController.text.trim().isNotEmpty) ...[
          const SizedBox(height: 16),
          TextFormField(
            controller: _inviteCodeController,
            decoration: const InputDecoration(
              labelText: 'رمز دعوة الدار (اختياري)',
              helperText: 'إن كان لديك رمز دعوة من دار، أدخله للانضمام مباشرة',
              prefixIcon: Icon(Icons.qr_code),
            ),
            textCapitalization: TextCapitalization.characters,
          ),
        ],
        const SizedBox(height: 20),
        ElevatedButton(
          onPressed: auth.isLoading ? null : _submitOtp,
          child: Padding(
            padding: const EdgeInsets.all(12.0),
            child: auth.isLoading
                ? const SizedBox(
                    height: 24,
                    width: 24,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.5,
                      valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                    ),
                  )
                : Text(
                    isRegister ? 'إنشاء الحساب' : 'تعيين كلمة السر والدخول',
                    style: const TextStyle(fontSize: 16),
                  ),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            TextButton(
              onPressed: _resendCooldown > 0 ? null : _requestOTP,
              child: Text(
                _resendCooldown > 0
                    ? 'إعادة الإرسال بعد $_cooldownText'
                    : 'إعادة إرسال الرمز',
              ),
            ),
          ],
        ),
      ],
      const SizedBox(height: 8),
      TextButton.icon(
        onPressed: () => setState(() {
          _mode = 'password';
          _otpSent = false;
          _otpController.clear();
        }),
        icon: const Icon(Icons.arrow_forward, size: 18),
        label: const Text('العودة لتسجيل الدخول'),
      ),
    ];
  }
}
