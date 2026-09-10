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

import '../models/chat_models.dart' show kWaveBars;

/// **أقصى ما يُمسَك من قِيَمٍ وهو يسجّل** — وما زاد يُطوى.
///
/// والالتقاطُ ثمانٍ في الثانية، فتسجيلٌ نُسي في جيبٍ ساعةً يبلغ ثلاثين
/// ألفَ قيمة، و`summariseWave` تمسحها كلَّها في كلّ نبضة — فيثقل العملُ
/// كلّما طال التسجيل. فإذا بلغت الحدَّ **طُويت إلى نصفها** (`foldWave`):
/// يبقى العددُ محدوداً وتبقى الموجةُ على شكلها من أوّل التسجيل إلى آخره،
/// وإنّما تخشن دقّتُها في الزمن — وذلك ما لا يُرى في أربعين عموداً.
const int kMaxWaveSamples = 1024;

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

/// **طيُّ القِيَم إلى نصفها** — يُؤخَذ أعلى كلِّ زوجٍ لا وسطُه.
///
/// وهو ما يُبقي التقاطَ التسجيل الطويل محدوداً بلا أن يُقَصّ أوّلُه:
/// القَصُّ يُضيّع صدرَ الملاحظة، والطيُّ يُبقيه بدقّةٍ أخشن. و**الأعلى**
/// لا الوسط للعلّة نفسِها التي في [summariseWave]: الوسطُ يُذيب النبرةَ
/// العاليةَ في الصمت الذي حولها.
///
/// ويُطوى في موضعه (`in place`) فلا يُنسَخ ألفُ قيمةٍ في كلّ طيّ —
/// **فالقائمةُ ناميةٌ لا محدودةُ الطول**: يُحذَف ذيلُها بعد الطيّ،
/// و`List.filled` بلا `growable` تأبى الحذفَ فترمي.
void foldWave(List<double> levels) {
  final n = levels.length;
  if (n < 2) return;
  final half = (n + 1) ~/ 2;
  for (var i = 0; i < half; i += 1) {
    final a = levels[i * 2];
    // والفردُ الأخيرُ لا يُسقَط: يُطوى على نفسه
    final b = (i * 2 + 1 < n) ? levels[i * 2 + 1] : a;
    levels[i] = a > b ? a : b;
  }
  levels.removeRange(half, n);
}

/// موجةٌ تُرسَم وتُلمَس: يُقفَز بها إلى موضعٍ من الملاحظة.
///
/// و[progress] نسبةُ ما مضى (٠–١)، و[onSeek] يُنادى بالنسبة التي لُمست.
/// وبلا [onSeek] تُرسَم ولا تُلمَس — كما في شريط التسجيل الجاري.
class VoiceWave extends StatefulWidget {
  const VoiceWave({
    super.key,
    required this.bars,
    required this.progress,
    required this.color,
    this.height = 28,
    this.onSeek,
    this.onScrub,
    this.barWidth = 3,
    this.gap = 2,
  });

  /// أعمدةُ الموجة (٠–١٠٠). وفارغةً تُرسَم أعمدةٌ مستوية
  final List<int> bars;
  final double progress;
  final Color color;
  final double height;

  /// **القفزُ المحسوم**: لمسةٌ، أو رفعُ الأصبع بعد سحب.
  final ValueChanged<double>? onSeek;

  /// **والأصبعُ يجرّ**: يُنادى بكلّ حركةٍ ليتقدّم المؤشّر تحت الأصبع.
  ///
  /// وفُصل عن [onSeek] لأنّ القفز الحقيقيّ في المشغّل عملٌ غيرُ متزامن:
  /// سحبةٌ سريعةٌ كانت تُطلق عشراتِ الطلبات المتداخلة إليه فيتلعثم. فصار
  /// السحبُ يحرّك الرسمَ وحدَه، والقفزُ عند رفع الأصبع مرّةً واحدة.
  ///
  /// **ومن تركه نُودي [onSeek] في كلّ حركة** ثمّ نُودي عند رفع الأصبع
  /// بالنسبة نفسِها — فالمنادى واحدٌ ولا موضعَ لغيره. وهو ما كان قبل
  /// الفصل، وليس له اليومَ مستدعٍ: من يُخاطب مشغّلاً فليُعطِ الاثنين.
  final ValueChanged<double>? onScrub;

  final double barWidth;
  final double gap;

  @override
  State<VoiceWave> createState() => _VoiceWaveState();
}

class _VoiceWaveState extends State<VoiceWave> {
  /// آخرُ نسبةٍ بلغها الأصبع — تُحسَم عند رفعه.
  ///
  /// و`onHorizontalDragEnd` لا يحمل موضعاً، فيُمسَك آخرُ ما مرّ.
  double? _last;

  @override
  Widget build(BuildContext context) {
    final painter = _WavePainter(
      bars: widget.bars,
      progress: widget.progress.clamp(0.0, 1.0),
      color: widget.color,
      barWidth: widget.barWidth,
      gap: widget.gap,
    );

    final canvas = SizedBox(
      height: widget.height,
      width: double.infinity,
      child: CustomPaint(painter: painter),
    );

    if (widget.onSeek == null) return canvas;

    // ويُقفَز باللمس وبالسحب معاً: الأصبعُ على الموجة كالأصبع على الشريط
    return LayoutBuilder(
      builder: (context, constraints) {
        double? fractionAt(Offset local) {
          final w = constraints.maxWidth;
          if (w <= 0) return null;
          // والاتّجاهُ يتبع لغةَ الشاشة: في العربية يبدأ المدى من يمينها
          final rtl = Directionality.of(context) == TextDirection.rtl;
          final x = rtl ? (w - local.dx) : local.dx;
          return (x / w).clamp(0.0, 1.0);
        }

        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          // واللمسةُ محسومةٌ من أوّلها: لا سحبَ بعدها يُنتظَر
          onTapDown: (d) {
            final f = fractionAt(d.localPosition);
            if (f != null) widget.onSeek!(f);
          },
          // والسحبُ يحرّك الرسمَ وحدَه — ولا يُقفَز في المشغّل إلّا مرّةً
          // عند رفع الأصبع
          onHorizontalDragUpdate: (d) {
            final f = fractionAt(d.localPosition);
            if (f == null) return;
            _last = f;
            (widget.onScrub ?? widget.onSeek)!(f);
          },
          onHorizontalDragEnd: (_) {
            final f = _last;
            _last = null;
            if (f != null) widget.onSeek!(f);
          },
          // وإن أُلغي السحبُ (تنازعَ عليه مُمرِّرُ القائمة) فما مضى
          // يُحسَم كذلك: أسوأُ منه أن يبقى الرسمُ في موضعٍ لا صوتَ فيه
          onHorizontalDragCancel: () {
            final f = _last;
            _last = null;
            if (f != null) widget.onSeek!(f);
          },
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
