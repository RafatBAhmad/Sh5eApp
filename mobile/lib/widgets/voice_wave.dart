/// **موجةُ الصوت**: أعمدةٌ بارتفاع الصوت، لا خطٌّ يتقدّم.
///
/// والخطُّ لا يقول شيئاً عن الملاحظة: يبدو الصمتُ فيه كالكلام، ولا يُعرف
/// موضعُ الجملة من الملاحظة إلا بالسماع. والأعمدةُ تُري صاحبَها أين علا
/// الصوتُ وأين هدأ، فيقفز إلى موضعه من نظرة.
///
/// ## والقِيَم تُلتقَط عند التسجيل لا تُشتقّ من الملفّ
///
/// اشتقاقُها من الملفّ يقتضي فكَّ ترميز الصوت (m4a) في الهاتف — عملٌ
/// ثقيلٌ يُبطئ فتحَ المحادثة لكلّ ملاحظةٍ فيها. والمسجِّلُ يُعطيها مجّاناً
/// وهو يسجّل (`onAmplitudeChanged`)، فتُحفَظ مع الرسالة عدداً صغيراً من
/// الأعداد الصغيرة.
///
/// ## وما لا موجةَ له لا تُختلَق له موجة
///
/// الملاحظاتُ التي أُرسلت قبل اليوم لا قِيَمَ لها. فتُعرَض بأعمدةٍ
/// **مستوية** — لا بموجةٍ تُشتقّ من رقم الرسالة فتبدو صادقةً وهي مختلَقة.
/// والعمودُ المستوي يقول «لا أعرف شكلَ هذا الصوت»، والمختلَقُ يكذب.
library;

import 'dart:math' as math;

import 'package:flutter/material.dart';

/// أقصى ما يُحفَظ من أعمدة — بها تمتلئ فقاعةُ الملاحظة ولا تزيد
const int kWaveBars = 40;

/// أدنى ديسيبلٍ يُعتدّ به: ما دونه صمتٌ عمليّاً.
///
/// والمسجِّلُ يردّ `-160` للصمت التامّ في بعض المنصّات، فلو قُسّم عليه
/// لَانسحق الكلامُ كلُّه في أسفل الرسم — فالحدُّ ستّون، وهو مدى الصوت
/// البشريّ في تسجيلٍ قريب.
const double kSilenceDb = -60;

/// **تقويمُ الديسيبل إلى نسبةٍ من صفرٍ إلى واحد.**
///
/// والمقياسُ لوغاريتميّ في أصله، فالكلامُ العاديُّ يقع بين ٢٥- و٥-،
/// والصمتُ في القاع. فتُرفَع القيمةُ بجذرها لتتّسع أعلى الرسم: بلا ذلك
/// تبقى الأعمدةُ متقاربةً في الأسفل ولا يُرى فيها اختلاف.
double waveLevelOf(double db) {
  if (db.isNaN || db.isInfinite) return 0;
  final clamped = db.clamp(kSilenceDb, 0.0);
  final linear = (clamped - kSilenceDb) / -kSilenceDb;
  return math.sqrt(linear.clamp(0.0, 1.0));
}

/// **تلخيصُ ما التُقط في [kWaveBars] عموداً.**
///
/// والالتقاطُ يقع كلَّ جزءٍ من الثانية، فملاحظةٌ من دقيقةٍ تُعطي مئتَي
/// قيمة. فتُقسَم على العدد المطلوب ويُؤخَذ **أعلى** كلِّ حزمةٍ لا وسطُها:
/// الوسطُ يُذيب النبرةَ العاليةَ في الصمت الذي حولها، فتخرج موجةٌ ممسوحة
/// لا تدلّ على شيء.
///
/// وتُردّ أعداداً صحيحةً من صفرٍ إلى مئة: تُحفَظ في وثيقة الرسالة، ومئةُ
/// درجةٍ أدقُّ ممّا تُفرّقه العين في عمودٍ ارتفاعُه بضعةُ آلاف من الشعرة.
List<int> summariseWave(List<double> levels, {int bars = kWaveBars}) {
  if (levels.isEmpty || bars < 1) return const [];
  if (levels.length <= bars) {
    return levels.map((l) => (l.clamp(0.0, 1.0) * 100).round()).toList();
  }
  final out = <int>[];
  final per = levels.length / bars;
  for (var i = 0; i < bars; i += 1) {
    final start = (i * per).floor();
    final end = math.min(levels.length, ((i + 1) * per).ceil());
    var peak = 0.0;
    for (var k = start; k < end; k += 1) {
      if (levels[k] > peak) peak = levels[k];
    }
    out.add((peak.clamp(0.0, 1.0) * 100).round());
  }
  return out;
}

/// موجةٌ تُرسَم وتُلمَس: يُقفَز بها إلى موضعٍ من الملاحظة.
///
/// و[progress] نسبةُ ما مضى (٠–١)، و[onSeek] يُنادى بالنسبة التي لُمست.
/// وبلا [onSeek] تُرسَم ولا تُلمَس — كما في شريط التسجيل الجاري.
class VoiceWave extends StatelessWidget {
  const VoiceWave({
    super.key,
    required this.bars,
    required this.progress,
    required this.color,
    this.height = 28,
    this.onSeek,
    this.barWidth = 3,
    this.gap = 2,
  });

  /// أعمدةُ الموجة (٠–١٠٠). وفارغةً تُرسَم أعمدةٌ مستوية
  final List<int> bars;
  final double progress;
  final Color color;
  final double height;
  final ValueChanged<double>? onSeek;
  final double barWidth;
  final double gap;

  @override
  Widget build(BuildContext context) {
    final painter = _WavePainter(
      bars: bars,
      progress: progress.clamp(0.0, 1.0),
      color: color,
      barWidth: barWidth,
      gap: gap,
    );

    final canvas = SizedBox(
      height: height,
      width: double.infinity,
      child: CustomPaint(painter: painter),
    );

    if (onSeek == null) return canvas;

    // ويُقفَز باللمس وبالسحب معاً: الأصبعُ على الموجة كالأصبع على الشريط
    return LayoutBuilder(
      builder: (context, constraints) {
        void report(Offset local) {
          final w = constraints.maxWidth;
          if (w <= 0) return;
          // والاتّجاهُ يتبع لغةَ الشاشة: في العربية يبدأ المدى من يمينها
          final rtl = Directionality.of(context) == TextDirection.rtl;
          final x = rtl ? (w - local.dx) : local.dx;
          onSeek!((x / w).clamp(0.0, 1.0));
        }

        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: (d) => report(d.localPosition),
          onHorizontalDragUpdate: (d) => report(d.localPosition),
          child: canvas,
        );
      },
    );
  }
}

class _WavePainter extends CustomPainter {
  _WavePainter({
    required this.bars,
    required this.progress,
    required this.color,
    required this.barWidth,
    required this.gap,
  });

  final List<int> bars;
  final double progress;
  final Color color;
  final double barWidth;
  final double gap;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.width <= 0 || size.height <= 0) return;

    final step = barWidth + gap;
    final count = math.max(1, (size.width / step).floor());
    final played = (count * progress).round();

    final paint = Paint()
      ..strokeCap = StrokeCap.round
      ..strokeWidth = barWidth
      ..style = PaintingStyle.stroke;

    final mid = size.height / 2;
    // وأدنى ارتفاعٍ للعمود نقطةٌ تُرى: الصمتُ يبقى له أثرٌ في الرسم كي
    // لا تنقطع الموجةُ فتبدو الفقاعةُ معطوبة
    final minH = math.min(3.0, size.height);

    for (var i = 0; i < count; i += 1) {
      final level = _levelAt(i, count);
      final h = math.max(minH, level * size.height);
      final x = i * step + barWidth / 2;
      paint.color = i < played ? color : color.withValues(alpha: 0.32);
      canvas.drawLine(
        Offset(x, mid - h / 2),
        Offset(x, mid + h / 2),
        paint,
      );
    }
  }

  /// ارتفاعُ العمود في موضعه — وما لا قِيَمَ له يُرسَم مستوياً
  double _levelAt(int index, int count) {
    if (bars.isEmpty) return 0.45;
    // الأعمدةُ المحفوظةُ أربعون والمرسومةُ بقدر العرض، فيُقابَل بينهما
    // بالنسبة لا بالفهرس
    final at = ((index / count) * bars.length).floor();
    final v = bars[at.clamp(0, bars.length - 1)];
    return (v.clamp(0, 100)) / 100;
  }

  @override
  bool shouldRepaint(covariant _WavePainter old) =>
      old.progress != progress ||
      old.color != color ||
      old.bars != bars ||
      old.barWidth != barWidth ||
      old.gap != gap;
}
