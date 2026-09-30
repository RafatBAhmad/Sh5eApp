import 'package:flutter/material.dart';

import '../utils/theme.dart';

/// **زرُّ المحادثة: ميكروفونٌ ما دام الحقلُ فارغاً، وسهمٌ متى كُتب فيه.**
///
/// وكانا زرّين منفصلين — ميكروفونٌ بين الأيقونات وسهمٌ في الطرف — فكان
/// السهمُ يُكبَس والحقلُ فارغٌ فلا يقع شيءٌ ولا يُقال لماذا.
///
/// **وضمُّهما أورث علّةً ليست في الاثنين**: `_sendText` يُفرِغ الحقلَ قبل
/// أوّلِ انتظارٍ فيه، فالزرُّ يعود ميكروفوناً من فوره — فكبسةٌ ثانيةٌ
/// سريعةٌ على موضع السهم تبدأ تسجيلاً لم يطلبه أحد. فيُحرَس ما بعد
/// الإرسال بلحظة: كبسةٌ تقع فيها على الميكروفون تُهمَل.
///
/// وحارسُه وقتٌ يُقاس عند الكبس، لا مؤقِّتٌ يُنصَب ويُتلَف: لا شيءَ
/// يُنتظَر ولا شيءَ يُنسى في `dispose`.
class ChatSendButton extends StatefulWidget {
  const ChatSendButton({
    super.key,
    required this.controller,
    required this.onSend,
    required this.onRecord,
    this.guard = const Duration(milliseconds: 600),
    this.size = 48,
    this.now,
  });

  /// مُراقِبُ حقل الكتابة — يُستمَع إليه وحدَه، فلا تُعاد بناءُ الشاشة
  /// كلِّها مع كلِّ حرفٍ في محادثةٍ طويلة
  final TextEditingController controller;
  final VoidCallback onSend;
  final VoidCallback onRecord;

  /// مهلةٌ بعد الإرسال لا يبدأ فيها تسجيل
  final Duration guard;
  final double size;

  /// ساعةٌ تُحقَن للاختبار وحدَه.
  ///
  /// **و`DateTime.now` لا يُزيّفه `flutter_test`**: الساعةُ المزيَّفةُ في
  /// الاختبار تُحرّك المؤقِّتات لا التاريخَ، فحارسٌ يقيس بها لا يُجرَّب
  /// إلّا بانتظارٍ حقيقيّ — وانتظارٌ حقيقيٌّ في اختبارٍ يُعلَّق أو
  /// يتذبذب. فتُحقَن الساعةُ ليُقاس الحارسُ على أمرٍ مضبوط.
  final DateTime Function()? now;

  @override
  State<ChatSendButton> createState() => _ChatSendButtonState();
}

class _ChatSendButtonState extends State<ChatSendButton> {
  DateTime? _sentAt;

  DateTime _now() => widget.now?.call() ?? DateTime.now();

  void _tap(bool writing) {
    if (writing) {
      // **والختمُ بعد النداء لا قبلَه** — ويُحسَب قدرُه: لا يَقي إلّا من
      // إلقاءٍ فوريّ أو رجوعٍ مبكِّر في `onSend`. وأمّا `_sendText` فهو
      // غيرُ متزامن، يرجع عند أوّل انتظارٍ فيه، فتعثُّرُ الشبكة بعدَه لا
      // يبلغ ههنا والحارسُ قد ضُرب. وستّمئة جزءٍ من الثانية ثمنُ ذلك
      widget.onSend();
      _sentAt = _now();
      return;
    }
    final sent = _sentAt;
    if (sent != null && _now().difference(sent) < widget.guard) return;
    widget.onRecord();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: widget.controller,
      builder: (context, value, _) {
        final writing = value.text.trim().isNotEmpty;
        return IconButton(
          tooltip: writing ? 'إرسال' : 'تسجيل صوتي',
          onPressed: () => _tap(writing),
          style: IconButton.styleFrom(
            backgroundColor: AppTheme.primaryColor,
            foregroundColor: Colors.white,
            shape: const CircleBorder(),
            fixedSize: Size(widget.size, widget.size),
            padding: EdgeInsets.zero,
          ),
          icon: AnimatedSwitcher(
            duration: const Duration(milliseconds: 150),
            transitionBuilder: (child, anim) =>
                ScaleTransition(scale: anim, child: child),
            // والمفتاحُ لازمٌ: بدونه يرى `AnimatedSwitcher` أيقونةً واحدةً
            // تبدّل حقلُها فلا يُبدِّل شيئاً
            child: Icon(writing ? Icons.send : Icons.mic,
                key: ValueKey<bool>(writing), size: 22),
          ),
        );
      },
    );
  }
}
