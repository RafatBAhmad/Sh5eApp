import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';

import '../models/recitation_check.dart';
import '../services/quran_audio_service.dart';
import '../services/quran_text_service.dart';
import '../utils/theme.dart';
import 'ayah_picker.dart';
import 'common.dart';

/// ورقةُ الخطأ: خطأٌ واحدٌ أمام عينيه، ويتنقّل بينها.
///
/// **والقائمةُ المُلوَّنةُ وحدَها لا تُعلّم.** الطالبُ يرى في بطاقة
/// النتيجة كلماتٍ حمراء وبرتقالية، فيعرف أنّ ثمّة خطأً ولا يعرف ما
/// هو: أتَرَكَ الكلمةَ أم أبدلها؟ وأين هي من السورة؟ وكيف تُنطَق؟
/// فتُفرَد لكل خطأٍ ورقةٌ تقول ذلك، ومعها الصوتُ: آيةُ القارئ،
/// وتلاوتُه هو.
///
/// والتنقّلُ بالسهمين لا بالعودة إلى القائمة في كل مرّة: من أخطأ في
/// أربعٍ يريد أن يمرّ عليها أربعاً.
Future<void> showMistakeSheet(
  BuildContext context, {
  required List<RecitationWord> mistakes,
  required int startAt,
  AyahSelection? selection,
  String? recordingPath,
  String noun = 'الخطأ',
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => MistakeSheet(
      mistakes: mistakes,
      startAt: startAt,
      selection: selection,
      recordingPath: recordingPath,
      noun: noun,
    ),
  );
}

class MistakeSheet extends StatefulWidget {
  final List<RecitationWord> mistakes;
  final int startAt;
  final AyahSelection? selection;
  final String? recordingPath;

  /// ما تُسمّى به هذه المواضعُ في شريط التنقّل.
  ///
  /// فالمدُّ المقصَّرُ ليس خطأً في النصّ، ومن قيل له «الخطأ ١ من ٣»
  /// وهو لم يُخطئ في حرفٍ واحد ظنّ تلاوتَه مغلوطة.
  final String noun;

  const MistakeSheet({
    super.key,
    required this.mistakes,
    required this.startAt,
    this.selection,
    this.recordingPath,
    this.noun = 'الخطأ',
  });

  @override
  State<MistakeSheet> createState() => _MistakeSheetState();
}

class _MistakeSheetState extends State<MistakeSheet> {
  final QuranTextService _quran = QuranTextService.instance;
  final QuranAudioService _audio = QuranAudioService.instance;
  final AudioPlayer _mine = AudioPlayer();

  late int _at = widget.startAt.clamp(0, widget.mistakes.length - 1);
  bool _inMushaf = false;
  bool _busy = false;

  @override
  void dispose() {
    _mine.dispose();
    _audio.stop();
    super.dispose();
  }

  RecitationWord get _word => widget.mistakes[_at];

  WordPlace? get _place {
    final selection = widget.selection;
    if (selection == null) return null;
    return _quran.placeOfWord(
      selection.surah,
      selection.from,
      selection.to,
      _word.index,
    );
  }

  void _go(int step) {
    final next = _at + step;
    if (next < 0 || next >= widget.mistakes.length) return;
    _audio.stop();
    _mine.stop();
    setState(() {
      _at = next;
      _busy = false;
    });
  }

  Future<void> _hearAyah() async {
    final selection = widget.selection;
    final place = _place;
    if (selection == null || place == null) return;
    setState(() => _busy = true);
    try {
      await _mine.stop();
      await _audio.playRange(selection.surah, place.ayah, place.ayah);
    } catch (_) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر صوتُ القارئ', isError: true);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _hearMine() async {
    final path = widget.recordingPath;
    if (path == null) return;
    await _audio.stop();
    await _mine.stop();
    await _mine.play(DeviceFileSource(path));
  }

  static ({String name, Color tone, String how}) _kindOf(String type) =>
      switch (type) {
        'missed' => (
            name: 'كلمةٌ متروكة',
            tone: AppTheme.errorColor,
            how: 'لم تُسمَع هذه الكلمةُ في تلاوتك. اقرأِ الآيةَ ثانيةً '
                'على مهلٍ ولا تصِلْها بما بعدها.',
          ),
        'wrong' => (
            name: 'كلمةٌ مُبدَلة',
            tone: Colors.orange,
            how: 'قلتَ غيرَ المكتوب. اسمعِ الآيةَ من القارئ ثم أعِدْها، '
                'وقابِلْ ما قلتَه بما يقوله.',
          ),
        'madd' => (
            name: 'مدٌّ قُصِّر',
            tone: Colors.teal,
            how: 'قصّرتَ هذا المدَّ عن مقداره. اسمعِ الآيةَ من القارئ '
                'وأعِدْها، وامدُدْ حتى تُتمَّ عدده.',
          ),
        _ => (
            name: 'كلمةٌ زائدة',
            tone: Colors.blueGrey,
            how: 'هذه الكلمةُ ليست من النصّ. وأكثرُ ما يقع هذا من وصلِ '
                'آيةٍ بأخرى أو من ترديدِ ما قبلها.',
          ),
      };

  @override
  Widget build(BuildContext context) {
    final kind = _kindOf(_word.type);
    final selection = widget.selection;
    final place = _place;
    final surah = selection == null ? null : _quran.surah(selection.surah);

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.62,
      maxChildSize: 0.92,
      builder: (context, controller) => ListView(
        controller: controller,
        padding: padSafeBottom(context, const EdgeInsets.fromLTRB(18, 10, 18, 24)),
        children: [
          Center(
            child: Container(
              width: 42,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(height: 14),

          // شريطُ التنقّل: «الخطأ ١ من ٤» وسهماه
          Row(
            children: [
              IconButton(
                onPressed: _at > 0 ? () => _go(-1) : null,
                icon: const Icon(Icons.chevron_right),
                tooltip: '${widget.noun} السابق',
              ),
              Expanded(
                child: Text(
                  '${widget.noun} ${_at + 1} من ${widget.mistakes.length}',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 14),
                ),
              ),
              IconButton(
                onPressed:
                    _at < widget.mistakes.length - 1 ? () => _go(1) : null,
                icon: const Icon(Icons.chevron_left),
                tooltip: '${widget.noun} التالي',
              ),
            ],
          ),

          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kind.tone.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: kind.tone.withValues(alpha: 0.3)),
            ),
            child: Column(
              children: [
                Text(
                  kind.name,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: kind.tone,
                  ),
                ),
                const SizedBox(height: 10),
                Text(
                  _word.display,
                  textDirection: TextDirection.rtl,
                  style: const TextStyle(fontSize: 28, height: 1.8),
                ),
                // المبدَلةُ لها وجهان: الصوابُ وما قيل مكانه
                if (_word.saidInstead != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    'وقلتَ مكانها: ${_word.saidInstead}',
                    textDirection: TextDirection.rtl,
                    style: TextStyle(fontSize: 14, color: Colors.grey[700]),
                  ),
                ],
                if (place != null && surah != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    '${surah.name} — الآية ${place.ayah}',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),

          Text(
            // وشرحُ الموضع بعينه يَغلِب شرحَ نوعه: مقدارُ المدّ يختلف
            _word.note ?? kind.how,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 13, height: 1.9),
          ),
          const SizedBox(height: 16),

          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: [
              if (place != null && _audio.reciter != null)
                OutlinedButton.icon(
                  onPressed: _busy ? null : _hearAyah,
                  icon: const Icon(Icons.headphones, size: 18),
                  label: Text(_busy ? 'يُحمَّل…' : 'اسمع الآية'),
                ),
              if (widget.recordingPath != null)
                OutlinedButton.icon(
                  onPressed: _hearMine,
                  icon: const Icon(Icons.person_outline, size: 18),
                  label: const Text('اسمع قراءتي'),
                ),
              if (place != null)
                OutlinedButton.icon(
                  onPressed: () => setState(() => _inMushaf = !_inMushaf),
                  icon: const Icon(Icons.menu_book_outlined, size: 18),
                  label: Text(_inMushaf ? 'أخفِ المصحف' : 'أرني في المصحف'),
                ),
            ],
          ),

          if (_inMushaf && place != null && selection != null) ...[
            const SizedBox(height: 14),
            _AyahInMushaf(
              text: _quran.uthmani(selection.surah, place.ayah) ?? '',
              highlight: place.wordInAyah,
              tone: kind.tone,
            ),
          ],
        ],
      ),
    );
  }
}

/// الآيةُ بالرسم العثماني، والكلمةُ المخطوءة مُضاءةٌ فيها.
///
/// **وتُعرَض بلا إضاءةٍ إن لم يُعرَف موضعُها.** الرسمان لا يتّفقان على
/// عدد الكلمات في ٥٫٨٪ من الآيات، وإضاءةُ كلمةٍ غير التي أخطأ فيها
/// تُريه زلّةً لم تقع — وذاك أسوأُ من ألّا يُضاء شيء.
class _AyahInMushaf extends StatelessWidget {
  final String text;
  final int? highlight;
  final Color tone;

  const _AyahInMushaf({
    required this.text,
    required this.highlight,
    required this.tone,
  });

  @override
  Widget build(BuildContext context) {
    final words = text.split(' ').where((w) => w.isNotEmpty).toList();
    final at = highlight;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.withValues(alpha: 0.3)),
      ),
      child: Column(
        children: [
          RichText(
            textAlign: TextAlign.center,
            textDirection: TextDirection.rtl,
            text: TextSpan(
              style: DefaultTextStyle.of(context)
                  .style
                  .copyWith(fontSize: 21, height: 2.2),
              children: [
                for (var i = 0; i < words.length; i++)
                  TextSpan(
                    text: i == words.length - 1 ? words[i] : '${words[i]} ',
                    style: i == at
                        ? TextStyle(
                            color: tone,
                            fontWeight: FontWeight.bold,
                            backgroundColor: tone.withValues(alpha: 0.14),
                          )
                        : null,
                  ),
              ],
            ),
          ),
          if (at == null) ...[
            const SizedBox(height: 10),
            Text(
              'الآيةُ كاملةً — وموضعُ الكلمة فيها لا يُحدَّد بدقّةٍ هنا، '
              'لاختلاف الرسمين العثماني والإملائي في عدّ كلماتها.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ],
        ],
      ),
    );
  }
}
