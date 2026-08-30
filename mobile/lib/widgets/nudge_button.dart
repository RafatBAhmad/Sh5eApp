import 'package:flutter/material.dart';

import '../services/api_service.dart';
import 'common.dart';

/// موضوع التنبيه اليدويّ — يحدّد من يصله ونصَّه الافتراضي في الخادم
enum NudgeSubject { recitation, group, student }

extension on NudgeSubject {
  String get wire => switch (this) {
        NudgeSubject.recitation => 'recitation',
        NudgeSubject.group => 'group',
        NudgeSubject.student => 'student',
      };

  String get who => switch (this) {
        NudgeSubject.recitation => 'الطالب ووليّه والشيخ والبديل',
        NudgeSubject.group => 'طلاب الحلقة وأولياء أمورهم',
        NudgeSubject.student => 'الطالب ووليّ أمره',
      };
}

/// ورقة «أرسل تنبيهاً» — نصٌّ اختياري، فإن تُرك كتب الخادم نصّاً يصف
/// الموضوع نفسه (موعد التسميع، اسم الحلقة…).
///
/// وهي تُفتح من أي شاشة: الزرّ يُكبَس متى شاء صاحبه ومهما شاء — لا
/// مفتاح يمنع تكراره، لأن التكرار هو المقصود: يُحجز التسميع فيصل إشعارٌ
/// واحد ثم يمرّ أسبوع فينساه الطالب.
Future<void> showNudgeSheet(
  BuildContext context, {
  required NudgeSubject subject,
  required String id,
  String? hintTitle,
}) async {
  final titleC = TextEditingController(text: hintTitle ?? '');
  final bodyC = TextEditingController();

  final send = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('إرسال تنبيه'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('يصل: ${subject.who}',
              style: const TextStyle(fontSize: 12, color: Colors.grey)),
          const SizedBox(height: 8),
          TextField(
            controller: titleC,
            maxLength: 120,
            decoration: const InputDecoration(
              labelText: 'العنوان (اختياري)',
              counterText: '',
            ),
          ),
          TextField(
            controller: bodyC,
            maxLines: 3,
            maxLength: 500,
            decoration: const InputDecoration(
              labelText: 'النص (اختياري)',
              hintText: 'اتركه فارغاً ليُكتب تلقائياً',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('تراجع')),
        ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('إرسال')),
      ],
    ),
  );

  if (send != true || !context.mounted) return;

  try {
    final res = await ApiService().post(
      '/notifications/nudge',
      {
        'subject': subject.wire,
        'id': id,
        'title': titleC.text.trim(),
        'body': bodyC.text.trim(),
      },
      requiresAuth: true,
    );
    if (!context.mounted) return;
    showAppSnackBar(context, res['message'] ?? 'تم إرسال التنبيه',
        isError: res['success'] != true);
  } catch (_) {
    if (context.mounted) {
      showAppSnackBar(context, 'تعذّر إرسال التنبيه', isError: true);
    }
  }
}

/// زرّ التنبيه اليدويّ — يوضع في شريط أي شاشة لها موضوع يُنبَّه عليه
class NudgeButton extends StatelessWidget {
  final NudgeSubject subject;
  final String id;
  final String? hintTitle;

  const NudgeButton({
    super.key,
    required this.subject,
    required this.id,
    this.hintTitle,
  });

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: 'إرسال تنبيه',
      icon: const Icon(Icons.notifications_active_outlined),
      onPressed: () =>
          showNudgeSheet(context, subject: subject, id: id, hintTitle: hintTitle),
    );
  }
}
