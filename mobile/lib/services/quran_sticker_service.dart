import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';

/// ملصقات جاهزة تخصّ القرآن ومجالسه.
///
/// لوحة الملصقات كانت لا تمتلئ إلا بما يستورده صاحبها من ملفات واتساب —
/// وهو طريقٌ يعرفه القليل. ودارُ تحفيظٍ يُكثر أهلها من «ما شاء الله»
/// و«جزاك الله خيراً» و«تقبّل الله» أولى بأن تجدها بكبسة.
///
/// وهي **مرسومةٌ لا مستورَدة**: نصٌّ يُرسم على الجهاز عند أول إرسال
/// فيصير صورةً — فلا صورَ تُحمَّل مع التطبيق، ولا حقوقَ لأحدٍ فيها،
/// وتظهر بخط الدار نفسه.
class QuranStickerService {
  QuranStickerService._();
  static final QuranStickerService instance = QuranStickerService._();

  /// ضلع الملصق بالبكسل — كملصقات واتساب (512×512)
  static const int side = 512;

  static const List<QuranSticker> presets = [
    QuranSticker('mashallah', 'ما شاء الله', 'تبارك الرحمن',
        Color(0xFF1B5E20), Color(0xFFE8F5E9)),
    QuranSticker('barakallah', 'بارك الله فيك', '',
        Color(0xFF00695C), Color(0xFFE0F2F1)),
    QuranSticker('jazak', 'جزاك الله خيراً', '',
        Color(0xFF283593), Color(0xFFE8EAF6)),
    QuranSticker('taqabbal', 'تقبّل الله', 'منّا ومنك',
        Color(0xFF4E342E), Color(0xFFEFEBE9)),
    QuranSticker('ahsant', 'أحسنت', 'واصِل ولا تنقطع',
        Color(0xFFB8860B), Color(0xFFFFF8E1)),
    QuranSticker('hayyak', 'حيّاك الله', '',
        Color(0xFF0277BD), Color(0xFFE1F5FE)),
    QuranSticker('allahumma', 'اللهم بارك', '',
        Color(0xFF6A1B9A), Color(0xFFF3E5F5)),
    QuranSticker('sabr', 'راجِع ولا تملّ', 'فالحفظ صبر',
        Color(0xFF37474F), Color(0xFFECEFF1)),
    QuranSticker('yassarna', '﴿ وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ ﴾', '',
        Color(0xFF1B5E20), Color(0xFFF1F8E9)),
    QuranSticker('khayrukum', 'خيركم من تعلّم القرآن وعلّمه', 'حديث شريف',
        Color(0xFF00695C), Color(0xFFE0F2F1)),
    QuranSticker('rattil', 'ورتّل القرآن ترتيلاً', '',
        Color(0xFF283593), Color(0xFFE8EAF6)),
    QuranSticker('mubarak', 'مبارك الجزء الجديد', '',
        Color(0xFFB8860B), Color(0xFFFFFDE7)),
  ];

  Directory? _dir;

  Future<Directory> _folder() async {
    final cached = _dir;
    if (cached != null) return cached;
    final base = await getApplicationDocumentsDirectory();
    // مجلدٌ مستقل عن لوحة المستخدم: الجاهزة لا تُخلط بما استورده هو،
    // ولا تظهر في لوحته فتزحمها
    final d = Directory('${base.path}/quran_stickers');
    if (!await d.exists()) await d.create(recursive: true);
    _dir = d;
    return d;
  }

  /// ملف الملصق جاهزاً للإرسال — يُرسم مرّة ثم يُعاد استعماله
  Future<File> fileFor(QuranSticker sticker) async {
    final d = await _folder();
    final file = File('${d.path}/${sticker.id}.png');
    if (await file.exists()) return file;
    final bytes = await render(sticker);
    await file.writeAsBytes(bytes);
    return file;
  }

  /// رسم الملصق صورةً شفافة الأطراف — بطاقةٌ مستديرة بإطارٍ ونصّ
  Future<Uint8List> render(QuranSticker sticker) async {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    const size = Size(512, 512);

    const inset = 24.0;
    final card = RRect.fromRectAndRadius(
      Rect.fromLTWH(inset, inset, size.width - inset * 2, size.height - inset * 2),
      const Radius.circular(56),
    );

    canvas.drawRRect(card, Paint()..color = sticker.background);
    canvas.drawRRect(
      card,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 8
        ..color = sticker.foreground,
    );
    // إطارٌ داخليّ رفيع — كزخرفة حواشي المصحف
    canvas.drawRRect(
      card.deflate(18),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..color = sticker.foreground.withValues(alpha: 0.45),
    );

    final texts = <TextPainter>[];
    texts.add(_painter(
      sticker.text,
      color: sticker.foreground,
      size: sticker.text.length > 26 ? 40 : 58,
      bold: true,
      maxWidth: size.width - inset * 2 - 64,
    ));
    if (sticker.subtitle.isNotEmpty) {
      texts.add(_painter(
        sticker.subtitle,
        color: sticker.foreground.withValues(alpha: 0.75),
        size: 30,
        bold: false,
        maxWidth: size.width - inset * 2 - 64,
      ));
    }

    final gap = texts.length > 1 ? 16.0 : 0.0;
    final total =
        texts.fold<double>(0, (a, p) => a + p.height) + gap * (texts.length - 1);
    var dy = (size.height - total) / 2;
    for (final p in texts) {
      p.paint(canvas, Offset((size.width - p.width) / 2, dy));
      dy += p.height + gap;
    }

    final image = await recorder
        .endRecording()
        .toImage(side, side);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    return data!.buffer.asUint8List();
  }

  TextPainter _painter(String text,
      {required Color color,
      required double size,
      required bool bold,
      required double maxWidth}) {
    final painter = TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          color: color,
          fontSize: size,
          height: 1.5,
          fontFamily: 'Cairo',
          fontWeight: bold ? FontWeight.w700 : FontWeight.w400,
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.rtl,
    );
    painter.layout(maxWidth: maxWidth);
    return painter;
  }
}

/// ملصقٌ جاهز: نصّه ولونا بطاقته
class QuranSticker {
  final String id;
  final String text;
  final String subtitle;

  /// لون الخطّ والإطار
  final Color foreground;

  /// لون البطاقة
  final Color background;

  const QuranSticker(
      this.id, this.text, this.subtitle, this.foreground, this.background);
}
