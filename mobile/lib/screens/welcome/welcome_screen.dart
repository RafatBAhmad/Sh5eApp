import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة الترحيب (وضع الضيف) — تُعرض قبل تسجيل الدخول.
/// تستعرض مميزات التطبيق العامة، ثم يختار المستخدم الدخول أو إنشاء حساب.
/// (تلبّي متطلب Apple: عرض المحتوى/المميزات دون إجبار على التسجيل فوراً)
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  final _pageController = PageController();
  int _page = 0;

  static const _slides = [
    _Slide(
      icon: Icons.menu_book_rounded,
      title: 'تطبيق شيخي',
      text: 'نظام متكامل لإدارة دور تحفيظ القرآن الكريم — يجمع الإدارة والمشايخ والطلاب وأولياء الأمور في مكان واحد.',
    ),
    _Slide(
      icon: Icons.event_available_outlined,
      title: 'حجز التسميع وتسجيل النتائج',
      text: 'احجز مواعيد التسميع، اختر الأجزاء والشيخ، وسجّل النتائج والتقديرات — مع منع تعارض المواعيد تلقائياً.',
    ),
    _Slide(
      icon: Icons.workspace_premium_outlined,
      title: 'الشهادات والحضور والتقارير',
      text: 'شهادات إتمام بصيغة PDF، تسجيل الحضور، وتقارير تقدّم الطالب في حفظ الأجزاء الثلاثين.',
    ),
    _Slide(
      icon: Icons.notifications_active_outlined,
      title: 'إشعارات فورية',
      text: 'يصل الطالب وولي أمره إشعار فوري عند حجز موعد، أو نشر نتيجة، أو جاهزية شهادة.',
    ),
  ];

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ResponsiveCenter(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                Expanded(
                  child: PageView.builder(
                    controller: _pageController,
                    onPageChanged: (i) => setState(() => _page = i),
                    itemCount: _slides.length,
                    itemBuilder: (context, i) => _slides[i].build(context),
                  ),
                ),
                // مؤشر الصفحات
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: List.generate(_slides.length, (i) {
                    final active = i == _page;
                    return AnimatedContainer(
                      duration: const Duration(milliseconds: 250),
                      margin: const EdgeInsets.symmetric(horizontal: 4),
                      width: active ? 22 : 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: active
                            ? AppTheme.primaryColor
                            : Colors.grey.shade300,
                        borderRadius: BorderRadius.circular(4),
                      ),
                    );
                  }),
                ),
                const SizedBox(height: 28),
                // أزرار الدخول / إنشاء حساب
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: () => context.go('/login'),
                    child: const Padding(
                      padding: EdgeInsets.all(12),
                      child: Text('تسجيل الدخول', style: TextStyle(fontSize: 16)),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton(
                    onPressed: () => context.go('/login?mode=register'),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.all(16),
                      side: const BorderSide(color: AppTheme.primaryColor),
                    ),
                    child: const Text('إنشاء حساب جديد',
                        style: TextStyle(
                            fontSize: 16, color: AppTheme.primaryColor)),
                  ),
                ),
                const SizedBox(height: 6),
                // الأذكار مفتوحةٌ للناس كافّة — تُقرأ قبل الحساب وقبل
                // الانتساب إلى دار، فمدخلُها هنا حيث يقف من لم يدخل بعد
                TextButton.icon(
                  onPressed: () => context.push('/dhikr'),
                  icon: const Icon(Icons.auto_awesome, size: 18),
                  label: const Text('الأذكار والأدعية — بلا تسجيل'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Slide {
  final IconData icon;
  final String title;
  final String text;

  const _Slide({required this.icon, required this.title, required this.text});

  Widget build(BuildContext context) {
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Container(
          padding: const EdgeInsets.all(28),
          decoration: BoxDecoration(
            color: AppTheme.primaryColor.withOpacity(0.08),
            shape: BoxShape.circle,
          ),
          child: Icon(icon, size: 72, color: AppTheme.primaryColor),
        ),
        const SizedBox(height: 32),
        Text(
          title,
          style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.bold,
                color: AppTheme.primaryColor,
              ),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 16),
        Text(
          text,
          style: Theme.of(context)
              .textTheme
              .bodyLarge
              ?.copyWith(color: Colors.grey[700], height: 1.6),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
