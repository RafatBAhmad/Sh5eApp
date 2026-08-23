import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/material.dart';

/// خلفية المحادثة: نقوش إسلامية مرسومة، أو صورة يختارها المستخدم، أو سادة.
///
/// النقوش تُرسَم رسماً ولا تُحمَّل صورةً: نقشٌ متكرّر بصيغة صورة يزيد حجم
/// التطبيق بلا داعٍ، والمرسوم يتبع لون الوضع (نهاري/ليلي) من نفسه.
class ChatBackground extends StatelessWidget {
  /// 'pattern' نقوش، 'plain' سادة، أو مسار صورة على الجهاز
  final String mode;
  final Widget child;

  const ChatBackground({super.key, required this.mode, required this.child});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final base = theme.scaffoldBackgroundColor;

    if (mode != 'pattern' && mode != 'plain') {
      final file = File(mode);
      if (file.existsSync()) {
        return Stack(
          fit: StackFit.expand,
          children: [
            Image.file(file, fit: BoxFit.cover),
            // طبقة تُهدّئ الصورة كي يبقى نصّ الرسائل مقروءاً فوقها
            Container(
              color: base.withValues(alpha: theme.brightness == Brightness.dark
                  ? 0.62
                  : 0.55),
            ),
            child,
          ],
        );
      }
    }

    if (mode == 'plain') {
      return ColoredBox(color: base, child: child);
    }

    return CustomPaint(
      painter: _IslamicPatternPainter(
        background: base,
        ink: theme.colorScheme.primary.withValues(
            alpha: theme.brightness == Brightness.dark ? 0.14 : 0.07),
      ),
      child: child,
    );
  }
}

/// نقش هندسي إسلامي بسيط: شبكة نجوم ثمانية متشابكة
class _IslamicPatternPainter extends CustomPainter {
  final Color background;
  final Color ink;

  _IslamicPatternPainter({required this.background, required this.ink});

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = background);

    final pen = Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;

    const cell = 64.0;
    final radius = cell * 0.34;

    for (var y = 0.0; y < size.height + cell; y += cell) {
      for (var x = 0.0; x < size.width + cell; x += cell) {
        _star(canvas, pen, Offset(x, y), radius);
      }
    }
  }

  /// نجمة ثمانية: مربّعان متراكبان بزاوية ٤٥ درجة
  void _star(Canvas canvas, Paint pen, Offset center, double r) {
    for (final turn in [0.0, math.pi / 4]) {
      final path = Path();
      for (var i = 0; i < 4; i++) {
        final a = turn + i * math.pi / 2;
        final p = Offset(
          center.dx + r * math.cos(a),
          center.dy + r * math.sin(a),
        );
        if (i == 0) {
          path.moveTo(p.dx, p.dy);
        } else {
          path.lineTo(p.dx, p.dy);
        }
      }
      path.close();
      canvas.drawPath(path, pen);
    }
  }

  @override
  bool shouldRepaint(_IslamicPatternPainter old) =>
      old.background != background || old.ink != ink;
}
