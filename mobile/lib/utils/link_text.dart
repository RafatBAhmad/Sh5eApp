import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../widgets/common.dart';

/// الروابط داخل النصوص: كشفها وفتحها وعرضها قابلةً للضغط.
///
/// كان الرابط يُعرض نصاً ميّتاً — لا يُفتح بالضغط ولا يُنسخ — فيضطر من
/// يريده إلى كتابته بيده حرفاً حرفاً.

/// http(s):// أو www. حتى أول فراغ أو أول حرف عربي.
/// حدّ الحرف العربي مقصود: النصّ عربيّ والرابط يُلصق به بلا مسافة كثيراً،
/// فبلا هذا الحدّ ابتلع الرابطُ ما بعده من كلام.
final RegExp _urlPattern = RegExp(
    r'(https?://|www\.)[^\s\u0600-\u06FF]*',
    caseSensitive: false);

/// علامات ترقيم تلتصق بآخر الرابط في الكلام ولا تكون منه
const String _trailing = '.,;:!?،؛؟)]}»"\'';

String _trim(String url) {
  var end = url.length;
  while (end > 0 && _trailing.contains(url[end - 1])) {
    end--;
  }
  return url.substring(0, end);
}

/// الروابط الواردة في نصّ (مقصوصة من الترقيم اللاحق)
List<String> extractLinks(String text) => _urlPattern
    .allMatches(text)
    .map((m) => _trim(m.group(0)!))
    .where((u) => u.isNotEmpty)
    .toList();

/// فتح رابط في المتصفح — يُكمل البادئة إن كُتب بـwww وحدها
Future<void> openLink(BuildContext context, String raw) async {
  // المقارنة بلا حساسية للحالة: رابطٌ كُتب HTTPS:// كان يُسبَق بـhttps://
  // مرّةً أخرى فيصير عنواناً معطوباً
  final url =
      raw.toLowerCase().startsWith('http') ? raw : 'https://$raw';
  var ok = false;
  try {
    ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
  } catch (_) {
    ok = false;
  }
  if (!ok && context.mounted) {
    showAppSnackBar(context, 'تعذّر فتح الرابط', isError: true);
  }
}

/// نصّ تُبرَز فيه الروابط ويُفتح كلٌّ منها بالضغط، مع إبراز الإشارات @.
///
/// المقاطع تُبنى مرة عند تغيّر النصّ لا في كل بناء: كل رابط يحمل مُلتقِط
/// ضغطٍ يجب التخلّص منه، وبناؤه في build يُسرّب واحداً مع كل رسالة تصل.
class LinkedText extends StatefulWidget {
  final String text;
  final TextStyle style;
  final Color linkColor;

  /// أسماء الأعضاء التي تُبرَز إن سبقتها @ (الأطول أولاً)
  final List<String> mentions;
  final Color mentionColor;

  const LinkedText({
    super.key,
    required this.text,
    required this.style,
    required this.linkColor,
    required this.mentionColor,
    this.mentions = const [],
  });

  @override
  State<LinkedText> createState() => _LinkedTextState();
}

/// هل ينتهي الاسم عند [at] بحدّ كلمة (نهاية النصّ أو فراغ أو ترقيم)؟
bool _endsWord(String rest, int at) {
  if (at >= rest.length) return true;
  final c = rest[at];
  return c == ' ' || c == '\n' || c == '\t' || _trailing.contains(c);
}

class _LinkedTextState extends State<LinkedText> {
  final List<TapGestureRecognizer> _recognizers = [];
  List<TextSpan> _spans = const [];

  @override
  void initState() {
    super.initState();
    _build();
  }

  @override
  void didUpdateWidget(LinkedText old) {
    super.didUpdateWidget(old);
    if (old.text != widget.text ||
        old.mentions != widget.mentions ||
        old.linkColor != widget.linkColor ||
        old.mentionColor != widget.mentionColor) {
      _build();
    }
  }

  @override
  void dispose() {
    _clearRecognizers();
    super.dispose();
  }

  void _clearRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  void _build() {
    _clearRecognizers();
    final text = widget.text;
    final links = {
      for (final m in _urlPattern.allMatches(text)) m.start: _trim(m.group(0)!)
    };

    final spans = <TextSpan>[];
    void plain(String s) {
      // نضمّ الحروف العادية إلى آخر مقطع بدل مقطع لكل حرف
      if (spans.isNotEmpty && spans.last.style == null) {
        spans[spans.length - 1] = TextSpan(text: '${spans.last.text}$s');
      } else {
        spans.add(TextSpan(text: s));
      }
    }

    var i = 0;
    while (i < text.length) {
      final link = links[i];
      if (link != null && link.isNotEmpty) {
        final recognizer = TapGestureRecognizer()
          ..onTap = () => openLink(context, link);
        _recognizers.add(recognizer);
        spans.add(TextSpan(
          text: link,
          style: TextStyle(
            color: widget.linkColor,
            decoration: TextDecoration.underline,
            decorationColor: widget.linkColor,
          ),
          recognizer: recognizer,
        ));
        i += link.length;
        continue;
      }

      if (text[i] == '@') {
        final rest = text.substring(i + 1);
        // نشترط انتهاء الاسم عند حدّ كلمة: بلا ذلك يُبرَز «@علي» داخل
        // «@علي محمد» فيُقتطع الاسم في منتصفه
        final hit = widget.mentions.firstWhere(
          (n) => n.isNotEmpty && rest.startsWith(n) && _endsWord(rest, n.length),
          orElse: () => '',
        );
        if (hit.isNotEmpty) {
          spans.add(TextSpan(
            text: '@$hit',
            style: TextStyle(
                fontWeight: FontWeight.bold, color: widget.mentionColor),
          ));
          i += hit.length + 1;
          continue;
        }
      }

      plain(text[i]);
      i++;
    }

    _spans = spans;
  }

  @override
  Widget build(BuildContext context) {
    return RichText(text: TextSpan(style: widget.style, children: _spans));
  }
}
