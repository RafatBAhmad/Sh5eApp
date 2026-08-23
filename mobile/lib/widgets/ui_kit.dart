import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../utils/theme.dart';

/// ===== زخرفة هندسية إسلامية خفيفة جداً (Subtle Pattern) =====
class IslamicPatternPainter extends CustomPainter {
  final Color color;
  final double opacity;
  final double tile;

  IslamicPatternPainter({
    this.color = Colors.white,
    this.opacity = 0.06,
    this.tile = 46,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color.withValues(alpha: opacity)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.1;

    for (double y = -tile; y < size.height + tile; y += tile) {
      for (double x = -tile; x < size.width + tile; x += tile) {
        _star8(canvas, Offset(x + tile / 2, y + tile / 2), tile * 0.42, paint);
      }
    }
  }

  // نجمة ثمانية (رمز هندسي إسلامي) مكوّنة من مربّعين متقاطعين
  void _star8(Canvas canvas, Offset c, double r, Paint p) {
    Path square(double rot) {
      final path = Path();
      for (int i = 0; i < 4; i++) {
        final a = rot + i * math.pi / 2;
        final point = Offset(c.dx + r * math.cos(a), c.dy + r * math.sin(a));
        if (i == 0) {
          path.moveTo(point.dx, point.dy);
        } else {
          path.lineTo(point.dx, point.dy);
        }
      }
      path.close();
      return path;
    }

    canvas.drawPath(square(0), p);
    canvas.drawPath(square(math.pi / 4), p);
  }

  @override
  bool shouldRepaint(covariant IslamicPatternPainter old) =>
      old.opacity != opacity || old.color != color;
}

/// خلفية بزخرفة خفيفة خلف [child]
class PatternBackground extends StatelessWidget {
  final Widget child;
  final Color color;
  final double opacity;
  const PatternBackground({
    super.key,
    required this.child,
    this.color = Colors.white,
    this.opacity = 0.06,
  });

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: CustomPaint(
            painter: IslamicPatternPainter(color: color, opacity: opacity),
          ),
        ),
        child,
      ],
    );
  }
}

/// ===== بطاقة زجاجية مضبّبة (Glassmorphic Card) =====
class GlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final EdgeInsetsGeometry? margin;
  final double blur;
  final Color? tint;
  final double radius;
  final VoidCallback? onTap;

  const GlassCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.margin,
    this.blur = 14,
    this.tint,
    this.radius = AppTheme.radiusLg,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    // في الليل تُبنى البطاقة من سطح داكن لا من أبيض شفّاف: الأبيض ولو
    // بشفافية 10% يُفتّح الخلفية فيصير النصّ الفاتح فوقه بلا تباين
    final base = tint ?? (dark ? AppTheme.darkSurfaceHigh : Colors.white);
    final card = ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: blur, sigmaY: blur),
        child: Material(
          color: base.withValues(alpha: dark ? 0.92 : 0.65),
          child: InkWell(
            onTap: onTap,
            child: Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(radius),
                border: Border.all(
                    color: Colors.white.withValues(alpha: dark ? 0.06 : 0.35),
                    width: 1),
              ),
              padding: padding,
              child: child,
            ),
          ),
        ),
      ),
    );
    if (margin == null) return card;
    return Padding(padding: margin!, child: card);
  }
}

/// ===== ظهور انسيابي من الأسفل (Fade-in-up) مع تأخير اختياري =====
class FadeInUp extends StatefulWidget {
  final Widget child;
  final Duration delay;
  final Duration duration;
  final double offset;
  const FadeInUp({
    super.key,
    required this.child,
    this.delay = Duration.zero,
    this.duration = const Duration(milliseconds: 420),
    this.offset = 24,
  });

  @override
  State<FadeInUp> createState() => _FadeInUpState();
}

class _FadeInUpState extends State<FadeInUp>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c =
      AnimationController(vsync: this, duration: widget.duration);
  late final Animation<double> _a =
      CurvedAnimation(parent: _c, curve: Curves.easeOutCubic);

  @override
  void initState() {
    super.initState();
    Future.delayed(widget.delay, () {
      if (mounted) _c.forward();
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _a,
      builder: (context, child) => Opacity(
        opacity: _a.value,
        child: Transform.translate(
          offset: Offset(0, (1 - _a.value) * widget.offset),
          child: child,
        ),
      ),
      child: widget.child,
    );
  }
}

/// ===== حلقة إنجاز الحفظ نحو هدف (Milestone Ring) =====
class MilestoneRing extends StatelessWidget {
  final int value; // الأجزاء المحفوظة
  final int target; // الهدف (مثل 15)
  final double size;
  const MilestoneRing({
    super.key,
    required this.value,
    this.target = 15,
    this.size = 168,
  });

  @override
  Widget build(BuildContext context) {
    final progress = (value / target).clamp(0.0, 1.0);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: progress),
      duration: const Duration(milliseconds: 900),
      curve: Curves.easeOutCubic,
      builder: (context, p, _) => SizedBox(
        width: size,
        height: size,
        child: CustomPaint(
          painter: _RingPainter(p),
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('$value',
                    style: const TextStyle(
                        fontSize: 40,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor)),
                Text('من $target جزءاً',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600])),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  final double progress;
  _RingPainter(this.progress);

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final radius = size.width / 2 - 10;
    final bg = Paint()
      ..color = AppTheme.primaryColor.withValues(alpha: 0.10)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 14
      ..strokeCap = StrokeCap.round;
    canvas.drawCircle(center, radius, bg);

    final rect = Rect.fromCircle(center: center, radius: radius);
    final fg = Paint()
      ..shader = const SweepGradient(
        colors: AppTheme.primaryGradient,
      ).createShader(rect)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 14
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, -math.pi / 2, 2 * math.pi * progress, false, fg);
  }

  @override
  bool shouldRepaint(covariant _RingPainter old) => old.progress != progress;
}

/// ===== انفجار احتفالي (Confetti) يُشغَّل مرة عند الظهور =====
class ConfettiBurst extends StatefulWidget {
  final double height;
  const ConfettiBurst({super.key, this.height = 220});

  @override
  State<ConfettiBurst> createState() => _ConfettiBurstState();
}

class _ConfettiBurstState extends State<ConfettiBurst>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 1800))
    ..forward();
  late final List<_Particle> _particles = _make();

  List<_Particle> _make() {
    final r = math.Random();
    const colors = [
      AppTheme.secondaryColor,
      AppTheme.primaryColor,
      AppTheme.accentColor,
      Color(0xFFE0B872),
    ];
    return List.generate(40, (_) {
      final angle = -math.pi / 2 + (r.nextDouble() - 0.5) * math.pi * 0.9;
      final speed = 0.5 + r.nextDouble() * 0.6;
      return _Particle(
        angle: angle,
        speed: speed,
        color: colors[r.nextInt(colors.length)],
        size: 5 + r.nextDouble() * 6,
        spin: (r.nextDouble() - 0.5) * 8,
      );
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: SizedBox(
        height: widget.height,
        width: double.infinity,
        child: AnimatedBuilder(
          animation: _c,
          builder: (context, _) => CustomPaint(
            painter: _ConfettiPainter(_particles, _c.value),
          ),
        ),
      ),
    );
  }
}

class _Particle {
  final double angle, speed, size, spin;
  final Color color;
  _Particle(
      {required this.angle,
      required this.speed,
      required this.color,
      required this.size,
      required this.spin});
}

class _ConfettiPainter extends CustomPainter {
  final List<_Particle> particles;
  final double t; // 0..1
  _ConfettiPainter(this.particles, this.t);

  @override
  void paint(Canvas canvas, Size size) {
    final origin = Offset(size.width / 2, size.height * 0.35);
    final paint = Paint();
    for (final p in particles) {
      final dist = p.speed * size.height * t;
      final gravity = 0.5 * 380 * t * t;
      final dx = origin.dx + math.cos(p.angle) * dist;
      final dy = origin.dy + math.sin(p.angle) * dist + gravity;
      paint.color = p.color.withValues(alpha: (1 - t).clamp(0.0, 1.0));
      canvas.save();
      canvas.translate(dx, dy);
      canvas.rotate(p.spin * t);
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
              center: Offset.zero, width: p.size, height: p.size * 0.6),
          const Radius.circular(2),
        ),
        paint,
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(covariant _ConfettiPainter old) => old.t != t;
}
