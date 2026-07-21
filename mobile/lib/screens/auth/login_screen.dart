import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة الدخول: رقم الهاتف ← رمز تحقق SMS ← دخول/تسجيل
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _nameController = TextEditingController();
  final _inviteCodeController = TextEditingController();

  // رمز الدولة الافتراضي
  String _countryCode = AppConstants.defaultCountryCode;
  bool _otpSent = false;
  bool _showNewUserFields = false;
  int _resendCooldown = 0;
  Timer? _resendTimer;

  @override
  void dispose() {
    _resendTimer?.cancel();
    _phoneController.dispose();
    _otpController.dispose();
    _nameController.dispose();
    _inviteCodeController.dispose();
    super.dispose();
  }

  /// الرقم الكامل بصيغة E.164
  String get _fullPhoneNumber {
    var number = _phoneController.text.trim();
    // إزالة الصفر في البداية إن وُجد (مثل 05xxxxxxxx)
    if (number.startsWith('0')) {
      number = number.substring(1);
    }
    return '$_countryCode$number';
  }

  // عدّاد إعادة الإرسال: 3 دقائق (رسائل SMS قد تتأخر بالوصول)
  static const _resendCooldownSeconds = 180;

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

  Future<void> _requestOTP() async {
    if (!_formKey.currentState!.validate()) return;

    final authProvider = Provider.of<AuthProvider>(context, listen: false);
    final success = await authProvider.requestOTP(_fullPhoneNumber);

    if (!mounted) return;

    if (success) {
      setState(() => _otpSent = true);
      _startResendCooldown();
      showAppSnackBar(context, 'تم إرسال رمز التحقق إلى $_fullPhoneNumber');
    } else {
      showAppSnackBar(
        context,
        authProvider.error ?? 'حدث خطأ في إرسال الرمز',
        isError: true,
      );
    }
  }

  Future<void> _verifyOTP() async {
    if (!_formKey.currentState!.validate()) return;

    final authProvider = Provider.of<AuthProvider>(context, listen: false);
    final success = await authProvider.verifyOTP(
      phoneNumber: _fullPhoneNumber,
      otp: _otpController.text.trim(),
      name: _nameController.text.trim().isNotEmpty
          ? _nameController.text.trim()
          : null,
      instituteInviteCode: _inviteCodeController.text.trim().isNotEmpty
          ? _inviteCodeController.text.trim()
          : null,
    );

    if (!mounted) return;

    if (!success) {
      final error = authProvider.error ?? 'حدث خطأ في التحقق من الرمز';
      // مستخدم جديد يحتاج إدخال الاسم
      if (error.contains('الاسم مطلوب')) {
        setState(() => _showNewUserFields = true);
        showAppSnackBar(context, 'مرحباً بك! أدخل اسمك لإكمال التسجيل');
      } else {
        showAppSnackBar(context, error, isError: true);
      }
    }
    // عند النجاح: الـ router يوجّه تلقائياً للرئيسية أو onboarding
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24.0),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 40),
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
                const SizedBox(height: 16),
                Text(
                  'تطبيق شيخي',
                  style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor,
                      ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Text(
                  'إدارة دور القرآن الكريم',
                  style: Theme.of(context).textTheme.bodyLarge,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 40),

                // رقم الهاتف مع رمز الدولة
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
                          hintText: '5xxxxxxxx',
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

                // حقل رمز التحقق
                if (_otpSent) ...[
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

                  // حقول المستخدم الجديد
                  if (_showNewUserFields) ...[
                    TextFormField(
                      controller: _nameController,
                      decoration: const InputDecoration(
                        labelText: 'الاسم الكامل',
                        prefixIcon: Icon(Icons.person_outline),
                      ),
                      validator: (value) {
                        if (_showNewUserFields &&
                            (value == null || value.trim().isEmpty)) {
                          return 'أدخل اسمك الكامل';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _inviteCodeController,
                      decoration: const InputDecoration(
                        labelText: 'رمز دعوة الدار (اختياري)',
                        helperText:
                            'إن كان لديك رمز دعوة من دار، أدخله للانضمام مباشرة',
                        prefixIcon: Icon(Icons.qr_code),
                      ),
                      textCapitalization: TextCapitalization.characters,
                    ),
                    const SizedBox(height: 16),
                  ],
                ],

                const SizedBox(height: 8),

                // زر الإرسال/الدخول
                Consumer<AuthProvider>(
                  builder: (context, auth, child) {
                    return ElevatedButton(
                      onPressed: auth.isLoading
                          ? null
                          : (_otpSent ? _verifyOTP : _requestOTP),
                      child: Padding(
                        padding: const EdgeInsets.all(12.0),
                        child: auth.isLoading
                            ? const SizedBox(
                                height: 24,
                                width: 24,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.5,
                                  valueColor: AlwaysStoppedAnimation<Color>(
                                      Colors.white),
                                ),
                              )
                            : Text(
                                _otpSent ? 'تسجيل الدخول' : 'إرسال رمز التحقق',
                                style: const TextStyle(fontSize: 16),
                              ),
                      ),
                    );
                  },
                ),

                // إعادة إرسال / تغيير الرقم
                if (_otpSent) ...[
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
                      const Text(' | '),
                      TextButton(
                        onPressed: () {
                          setState(() {
                            _otpSent = false;
                            _showNewUserFields = false;
                            _otpController.clear();
                          });
                        },
                        child: const Text('تغيير الرقم'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
