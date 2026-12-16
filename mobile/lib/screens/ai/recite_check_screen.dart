import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/recitation_check.dart';
import '../../providers/ai_provider.dart';
import '../../services/live_session.dart';
import '../../services/quran_audio_service.dart';
import '../../services/quran_text_service.dart';
import '../../utils/theme.dart';
import '../../widgets/ayah_picker.dart';
import '../../widgets/common.dart';

/// التسميعُ الفوري: تختار ما ستتلوه من المصحف، ثم تتلوه، فتُقابَل
/// تلاوتُك بنصّه.
///
/// **والمصحفُ في التطبيق لا عند المستخدم.** كان يُطالَب بأن يأتي بالنصّ
/// بنفسه فيلصقه قبل أن يفتح فمه، ومن أراد أن يسمّع الكهف لزمه أن يجده
/// في مكانٍ آخر أوّلاً. وبابُ اللصق باقٍ لمن يسمّع متناً أو غيرَ قرآن.
///
/// **والحَكَمُ حسابٌ لا نموذج.** الواجهةُ الحيّة تُستعمل هنا لشيءٍ واحد:
/// تحويلُ الصوت نصّاً. ثم يُقابَل النصُّ بالنصّ في الخادم بمسافة تحريرٍ
/// على مستوى الكلمات — جوابُها واحدٌ في كل مرّة ولا يُهلوس. ولو تُرك
/// الحكمُ للنموذج لَصحّح آيةً بما ليس منها أو تساهل مع خطأ، والمصحفُ لا
/// يُصحَّح بالظنّ.
class ReciteCheckScreen extends StatefulWidget {
  const ReciteCheckScreen({super.key});

  @override
  State<ReciteCheckScreen> createState() => _ReciteCheckScreenState();
}

class _ReciteCheckScreenState extends State<ReciteCheckScreen> {
  final TextEditingController _expected = TextEditingController();
  final QuranTextService _quran = QuranTextService.instance;
  LiveSession? _session;
  RecitationCheck? _result;
  bool _checking = false;

  /// مسارُ تلاوةِ الطالب الأخيرة على الجهاز — تبقى حتى التلاوة التالية.
  String? _recordingPath;

  /// المقطعُ المختار من المصحف — و`null` لمن ألصق نصّاً بيده.
  AyahSelection? _selection;

  /// بابُ اللصق: يُفتح بطلبٍ لا بالافتراض. وأكثرُ ما يُسمَّع قرآنٌ،
  /// والمصحفُ بين يديه الآن — ولكنّ المتونَ تُسمَّع كذلك، فلا يُسدّ.
  bool _pasting = false;

  @override
  void dispose() {
    _expected.dispose();
    _session?.removeListener(_onSession);
    _session?.dispose();
    super.dispose();
  }

  /// النصُّ الذي تُقابَل به التلاوة.
  ///
  /// **وهو الرسمُ الإملائيُّ لا العثماني** حين يُختار من المصحف:
  /// المقابلةُ تُسقط التشكيل، والألفُ الخنجرية تسقط معه — فـ«ٱلصِّرَٰطَ»
  /// تصير «الصرط» والطالبُ يقول «الصراط»، فيُحسَب عليه خطأٌ لم يقع.
  String get _expectedText {
    final selection = _selection;
    if (selection == null) return _expected.text.trim();
    return _quran.forMatching(selection.surah, selection.from, selection.to);
  }

  Future<void> _pickAyahs() async {
    final picked = await showAyahPicker(context, initial: _selection);
    if (picked == null || !mounted) return;
    setState(() {
      _selection = picked;
      _pasting = false;
      _result = null;
      _recordingPath = null;
    });
  }

  Future<void> _startListening() async {
    if (_expectedText.isEmpty) {
      showAppSnackBar(context, 'اختر الآيات أوّلاً', isError: true);
      return;
    }
    setState(() {
      _result = null;
      _recordingPath = null;
    });

    // جلسةُ المحاولة السابقة تُصرَف قبل أن تُفتح هذه: مواردُها أُطلقت
    // في `_finish`، ولكنّ الكائنَ ومستمعَه يبقيان معلّقين بعدد ما أعاد
    _session?.removeListener(_onSession);
    _session?.dispose();

    final session = LiveSession(mode: LiveMode.recite);
    setState(() => _session = session);
    session.addListener(_onSession);
    await session.start();
  }

  void _onSession() {
    if (mounted) setState(() {});
  }

  /// إنهاءُ التلاوة ثم المقابلة.
  ///
  /// وتُغلَق القناةُ قبل المقابلة عمداً: بإغلاقها يقف عدّادُ الثواني في
  /// الخادم، فلا يُحسَب على الطالب انتظارُه للنتيجة.
  ///
  /// ولكنّها تبقى مفتوحةً في أثناء [LiveSession.finishInput] وحدها —
  /// ثوانٍ معدودةٍ يُخرج فيها المحرّكُ آخرَ ما فرّغ. وذاك يُحسَب عليه،
  /// وهو ثمنُ ألّا تضيع آخرُ كلماته.
  Future<void> _finish() async {
    final session = _session;
    if (session == null) return;

    // يُعلَن انتهاءُ الصوت ويُنتظَر آخرُ التفريغ قبل قراءته.
    //
    // وكان يُقرأ ثم تُغلَق القناةُ في السطر التالي، فيضيع ما لم يكن قد
    // وصل بعد — وآخرُ الكلام أبطأُ ما يصل.
    setState(() => _checking = true);
    await session.finishInput();
    final heard = session.heard;
    await session.stop();
    // بعد الإغلاق وحدَه يُقرأ المسار: الملفُّ قبله بلا ترويسةٍ تقول طولَه
    final recording = session.recordingPath;

    if (!mounted) return;
    if (heard.isEmpty) {
      setState(() => _checking = false);
      showAppSnackBar(context, 'لم يصل شيءٌ من تلاوتك — أعِدْ المحاولة',
          isError: true);
      return;
    }

    final provider = context.read<AiProvider>();
    final result = await provider.checkRecitation(
      expected: _expectedText,
      actual: heard,
    );
    if (!mounted) return;

    setState(() {
      _checking = false;
      _result = result;
      _recordingPath = recording;
    });
    if (result == null) {
      showAppSnackBar(context, provider.error ?? 'تعذّرت المقابلة',
          isError: true);
    }
    // الرصيدُ خُصم في الخادم عند إغلاق القناة — تُعاد قراءتُه ليُرى
    provider.fetchStatus();
  }

  @override
  Widget build(BuildContext context) {
    final session = _session;
    final live = session != null && session.isLive;

    return Scaffold(
      appBar: AppBar(title: const Text('التسميع الفوري')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
        children: [
          const Text(
            'اختر ما ستتلوه من المصحف — آيةً أو مقطعاً — ثم اقرأه، '
            'فتُقابَل تلاوتُك بنصّه كلمةً كلمة.',
            style: TextStyle(fontSize: 13, height: 1.7),
          ),
          const SizedBox(height: 14),
          if (_pasting)
            TextField(
              controller: _expected,
              maxLines: 6,
              minLines: 3,
              enabled: !live,
              textDirection: TextDirection.rtl,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'ألصِقْ هنا نصّ ما ستسمّعه…',
                border: OutlineInputBorder(),
                alignLabelWithHint: true,
              ),
            )
          else
            _PassageCard(
              selection: _selection,
              quran: _quran,
              onPick: live ? null : _pickAyahs,
            ),
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: live
                  ? null
                  : () => setState(() {
                        _pasting = !_pasting;
                        _result = null;
                        // ولا يُترك اختيارٌ معلّقاً خلف الحقل: من فتح
                        // اللصق يُقابَل بما لصق، ومن أغلقه يُقابَل بما
                        // اختار — ولا يُقابَل بما لا يرى
                        if (_pasting) _selection = null;
                      }),
              icon: Icon(_pasting ? Icons.menu_book : Icons.content_paste,
                  size: 18),
              label: Text(
                _pasting ? 'اختر من المصحف' : 'أو ألصِقْ نصّاً (متناً أو غيره)',
                style: const TextStyle(fontSize: 13),
              ),
            ),
          ),
          const SizedBox(height: 8),
          if (session != null) _SessionStrip(session: session),
          const SizedBox(height: 12),
          if (_checking)
            const Center(child: Padding(
              padding: EdgeInsets.all(20),
              child: CircularProgressIndicator(),
            ))
          else
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: live ? _finish : _startListening,
                style: ElevatedButton.styleFrom(
                  padding: const EdgeInsets.all(16),
                  backgroundColor: live ? AppTheme.errorColor : null,
                ),
                icon: Icon(live ? Icons.stop : Icons.mic),
                label: Text(
                  live ? 'انتهيتُ — قابِلْ تلاوتي' : 'ابدأ التلاوة',
                  style: const TextStyle(fontSize: 16),
                ),
              ),
            ),
          if (_result != null) ...[
            const SizedBox(height: 22),
            _ResultCard(
              result: _result!,
              recordingPath: _recordingPath,
              selection: _selection,
            ),
          ],
        ],
      ),
    );
  }
}

/// بطاقةُ المقطع المختار: اسمُه ونصُّه بالرسم العثماني.
///
/// ويُعرَض النصُّ كاملاً لا اسمُ المقطع وحده: من اختار «الكهف ١–٥» ثم
/// رأى اسمَها فقط لا يدري أأصاب الموضعَ أم جاوزه، فيبدأ التلاوة على شكّ.
class _PassageCard extends StatefulWidget {
  final AyahSelection? selection;
  final QuranTextService quran;
  final VoidCallback? onPick;

  const _PassageCard({
    required this.selection,
    required this.quran,
    required this.onPick,
  });

  @override
  State<_PassageCard> createState() => _PassageCardState();
}

class _PassageCardState extends State<_PassageCard> {
  final QuranAudioService _audio = QuranAudioService.instance;
  bool _soundBusy = false;

  @override
  void initState() {
    super.initState();
    // الأصلُ يُقرأ هنا لا عند فتح المنتقي: فيُعرَض النصُّ أوّلَ ما
    // يُختار بلا انتظار، ويُعرَف عطبُ الأصل قبل أن يُفتح المنتقي
    if (!widget.quran.isLoaded) {
      widget.quran.load().then((_) {
        if (mounted) setState(() {});
      }).catchError((_) {});
    }
    // وجدولُ القرّاء كذلك: إن تعذّر بقيت الشاشةُ عاملةً بلا أزرار سماع
    _audio.load().then((_) {
      if (mounted) setState(() {});
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _audio.stop();
    super.dispose();
  }

  Future<void> _toggleSound(AyahSelection selection) async {
    if (_audio.isPlaying) {
      await _audio.stop();
      if (mounted) setState(() => _soundBusy = false);
      return;
    }
    setState(() => _soundBusy = true);
    try {
      await _audio.playRange(selection.surah, selection.from, selection.to);
    } catch (_) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر صوتُ القارئ — جرّب ثانيةً',
            isError: true);
      }
    } finally {
      if (mounted) setState(() => _soundBusy = false);
    }
  }

  Future<void> _pickReciter() async {
    final chosen = await showModalBottomSheet<Reciter>(
      context: context,
      useSafeArea: true,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text('اختر القارئ',
                  style:
                      TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
            ),
            for (final r in _audio.reciters)
              ListTile(
                title: Text(r.name),
                subtitle: r.note.isEmpty ? null : Text(r.note),
                trailing: r.key == _audio.reciter?.key
                    ? const Icon(Icons.check, size: 18)
                    : null,
                onTap: () => Navigator.of(context).pop(r),
              ),
          ],
        ),
      ),
    );
    if (chosen == null || !mounted) return;
    await _audio.stop();
    setState(() => _audio.reciter = chosen);
  }

  @override
  Widget build(BuildContext context) {
    final selection = widget.selection;
    final surah = selection == null
        ? null
        : widget.quran.surah(selection.surah);

    if (selection == null || surah == null) {
      return OutlinedButton.icon(
        onPressed: widget.onPick,
        style: OutlinedButton.styleFrom(
          padding: const EdgeInsets.all(18),
        ),
        icon: const Icon(Icons.menu_book),
        label: const Text('اختر السورة والآيات', style: TextStyle(fontSize: 15)),
      );
    }

    final label = selection.from == selection.to
        ? '${surah.name} — الآية ${selection.from}'
        : '${surah.name} — الآيات ${selection.from} إلى ${selection.to}';

    return InkWell(
      onTap: widget.onPick,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppTheme.primaryColor.withValues(alpha: 0.05),
          borderRadius: BorderRadius.circular(14),
          border:
              Border.all(color: AppTheme.primaryColor.withValues(alpha: 0.3)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    label,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 14),
                  ),
                ),
                if (widget.onPick != null)
                  const Icon(Icons.edit, size: 16, color: Colors.grey),
              ],
            ),
            const SizedBox(height: 10),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 220),
              child: SingleChildScrollView(
                child: Text(
                  widget.quran
                      .display(selection.surah, selection.from, selection.to),
                  textAlign: TextAlign.center,
                  textDirection: TextDirection.rtl,
                  style: const TextStyle(fontSize: 19, height: 2.1),
                ),
              ),
            ),
            // أزرارُ السماع تظهر إن جاء جدولُ القرّاء، وتغيب إن تعذّر —
            // ولا يُعرَض زرٌّ لا يعمل
            if (_audio.reciter != null) ...[
              const Divider(height: 22),
              Row(
                children: [
                  TextButton.icon(
                    onPressed: () => _toggleSound(selection),
                    icon: Icon(
                      _audio.isPlaying ? Icons.stop : Icons.headphones,
                      size: 18,
                    ),
                    label: Text(
                      _audio.isPlaying
                          ? 'قِف'
                          : (_soundBusy ? 'يُحمَّل…' : 'اسمع القارئ'),
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                  const Spacer(),
                  TextButton(
                    onPressed: _pickReciter,
                    child: Text(
                      _audio.reciter!.name,
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// شريطُ الجلسة في أثناء التلاوة: ما سُمع منك حتى الآن.
///
/// ويُعرَض النصُّ وهو يُكتب لا بعد انتهائه: من رأى كلامَه يظهر عرف أن
/// الجهاز يسمعه — ومن لم يرَ شيئاً عرف أن ثمّة خطباً قبل أن يُتمّ حزبَه.
class _SessionStrip extends StatelessWidget {
  final LiveSession session;
  const _SessionStrip({required this.session});

  @override
  Widget build(BuildContext context) {
    if (session.error != null) {
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppTheme.errorColor.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Text(session.error!,
            style: TextStyle(color: AppTheme.errorColor, height: 1.6)),
      );
    }

    if (session.phase == LivePhase.connecting) {
      return const Text('يُفتح الاتصال…',
          style: TextStyle(color: Colors.grey, fontSize: 13));
    }
    if (!session.isLive) return const SizedBox.shrink();

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppTheme.successColor.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppTheme.successColor.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.mic, size: 16, color: AppTheme.successColor),
              const SizedBox(width: 6),
              Text('أسمعك',
                  style: TextStyle(
                      color: AppTheme.successColor,
                      fontWeight: FontWeight.bold,
                      fontSize: 13)),
            ],
          ),
          const SizedBox(height: 8),
          // مقياسُ الصوت الداخل — **وبه يُفرَّق الصمتُ عن العطب.**
          //
          // كان الشريطُ يعرض النصَّ وحده، فإن لم يصل نصٌّ رأى الطالبُ
          // «…» ولا يدري: أميكروفونُه صامتٌ أم التفريغُ لا يعمل؟ وهما
          // عطبان مختلفان وعلاجاهما مختلفان. فإن تحرّك المقياسُ فالصوتُ
          // يخرج، والخللُ فيما بعده.
          _LevelBar(levels: session.levels),
          const SizedBox(height: 8),
          Text(
            session.heard.isEmpty ? '…' : session.heard,
            style: const TextStyle(fontSize: 15, height: 1.9),
          ),
        ],
      ),
    );
  }
}

/// موجةُ ما يدخل من الميكروفون — آخرُ ما قِيس من علوّ الصوت.
class _LevelBar extends StatelessWidget {
  final List<double> levels;
  const _LevelBar({required this.levels});

  @override
  Widget build(BuildContext context) {
    // آخرُ ثُلثٍ يكفي للعين، وأعرضُ من ذلك يصير خيوطاً لا تُقرأ
    final shown = levels.length > 24
        ? levels.sublist(levels.length - 24)
        : levels;
    return SizedBox(
      height: 22,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          for (final level in shown)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 1),
                child: Container(
                  // حدٌّ أدنى يُرى: عمودٌ بلا ارتفاعٍ لا يُفرَّق عن غيابه
                  height: 3 + level * 19,
                  decoration: BoxDecoration(
                    color: AppTheme.successColor
                        .withValues(alpha: 0.25 + level * 0.75),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// النتيجة: العلامةُ ثم النصُّ ملوّناً كلمةً كلمة.
class _ResultCard extends StatelessWidget {
  final RecitationCheck result;

  /// تلاوةُ الطالب على الجهاز — و`null` إن تعذّر حفظُها.
  final String? recordingPath;

  /// المقطعُ المختار — به وحده تُعرَف آياتُ القارئ للمقارنة.
  final AyahSelection? selection;

  const _ResultCard({
    required this.result,
    this.recordingPath,
    this.selection,
  });

  static Color _colorFor(String type) => switch (type) {
        'missed' => AppTheme.errorColor,
        'wrong' => Colors.orange,
        'extra' => Colors.blueGrey,
        _ => AppTheme.successColor,
      };

  @override
  Widget build(BuildContext context) {
    final score = result.score;
    final tone = score >= 90
        ? AppTheme.successColor
        : (score >= 60 ? Colors.orange : AppTheme.errorColor);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: tone.withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: tone.withValues(alpha: 0.3)),
          ),
          child: Column(
            children: [
              Text(
                // العلامةُ بلا كسورٍ إن كانت صحيحة: «٧٥» لا «٧٥٫٠»
                score == score.roundToDouble()
                    ? '${score.round()}'
                    : score.toStringAsFixed(1),
                style: TextStyle(
                    fontSize: 40, fontWeight: FontWeight.bold, color: tone),
              ),
              Text('من ١٠٠', style: TextStyle(color: Colors.grey[600])),
              const SizedBox(height: 10),
              Text(result.verdict,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: 15, fontWeight: FontWeight.bold, height: 1.6)),
            ],
          ),
        ),
        if (recordingPath != null) ...[
          const SizedBox(height: 14),
          _PlaybackRow(path: recordingPath!, selection: selection),
        ],
        const SizedBox(height: 16),
        _Legend(result: result),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Theme.of(context).cardColor,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: Colors.grey.withValues(alpha: 0.3)),
          ),
          child: Wrap(
            alignment: WrapAlignment.center,
            textDirection: TextDirection.rtl,
            spacing: 6,
            runSpacing: 10,
            children: [
              for (final word in result.diff)
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      word.display,
                      style: TextStyle(
                        fontSize: 19,
                        height: 1.9,
                        color: _colorFor(word.type),
                        fontWeight:
                            word.isOk ? FontWeight.normal : FontWeight.bold,
                        decoration: word.type == 'extra'
                            ? TextDecoration.lineThrough
                            : (word.isOk ? null : TextDecoration.underline),
                      ),
                    ),
                    // ما قاله في موضع المبدَلة، تحتها مشطوباً: يرى
                    // الصوابَ وزلّتَه معاً فيعرف أين وقعت
                    if (word.saidInstead != null)
                      Text(
                        word.saidInstead!,
                        style: TextStyle(
                          fontSize: 13,
                          height: 1.2,
                          color: Colors.grey[600],
                          decoration: TextDecoration.lineThrough,
                        ),
                      ),
                  ],
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// سماعُ تلاوةِ الطالب، ومقارنتُها بتلاوةِ القارئ.
///
/// **والعلامةُ وحدَها لا تُعلّم.** من قيل له «خمسٌ وسبعون» ورأى كلمةً
/// مشطوبةً لا يعرف كيف نطقها هو ولا كيف تُنطَق. فأن يسمع نفسَه ثم
/// يسمعَ القارئَ على الموضع نفسِه هو الذي يُري الفرق.
///
/// والتلاوةُ على الجهاز وحده: لا تُرفَع ولا تُحفَظ عندنا، وتمحوها
/// التلاوةُ التالية.
class _PlaybackRow extends StatefulWidget {
  final String path;
  final AyahSelection? selection;

  const _PlaybackRow({required this.path, required this.selection});

  @override
  State<_PlaybackRow> createState() => _PlaybackRowState();
}

/// ما يُسمَع الآن.
enum _Hearing { none, mine, reciter }

class _PlaybackRowState extends State<_PlaybackRow> {
  final AudioPlayer _mine = AudioPlayer();
  final QuranAudioService _audio = QuranAudioService.instance;
  StreamSubscription<void>? _done;

  _Hearing _hearing = _Hearing.none;

  /// رقمُ الطلب: كلُّ ضغطةٍ تُبطل ما قبلها. ومقارنةُ القارئ ثم النفسِ
  /// انتظارانِ متتاليان، فلولا هذا لَعاد الأوّلُ بعد أن بدأ الثاني
  /// فشغّل تلاوتَين معاً.
  int _run = 0;

  @override
  void initState() {
    super.initState();
    _done = _mine.onPlayerComplete.listen((_) {
      if (mounted && _hearing == _Hearing.mine) {
        setState(() => _hearing = _Hearing.none);
      }
    });
  }

  @override
  void dispose() {
    _done?.cancel();
    _mine.dispose();
    _audio.stop();
    super.dispose();
  }

  Future<void> _stop() async {
    _run += 1;
    await _audio.stop();
    await _mine.stop();
    if (mounted) setState(() => _hearing = _Hearing.none);
  }

  Future<void> _playMine() async {
    final mine = ++_run;
    await _audio.stop();
    await _mine.stop();
    if (!mounted || mine != _run) return;
    setState(() => _hearing = _Hearing.mine);
    await _mine.play(DeviceFileSource(widget.path));
  }

  /// القارئُ أوّلاً ثم تلاوةُ الطالب — بلا ضغطتَين ولا انتظارٍ يُقدَّر.
  Future<void> _compare() async {
    final selection = widget.selection;
    if (selection == null) return;
    final mine = ++_run;
    await _mine.stop();
    if (!mounted || mine != _run) return;
    setState(() => _hearing = _Hearing.reciter);
    try {
      await _audio.playRange(selection.surah, selection.from, selection.to);
    } catch (_) {
      if (!mounted || mine != _run) return;
      setState(() => _hearing = _Hearing.none);
      showAppSnackBar(context, 'تعذّر صوتُ القارئ', isError: true);
      return;
    }
    if (!mounted || mine != _run) return;
    setState(() => _hearing = _Hearing.mine);
    await _mine.play(DeviceFileSource(widget.path));
  }

  @override
  Widget build(BuildContext context) {
    final busy = _hearing != _Hearing.none;
    // ولا تُعرَض المقارنةُ لمن ألصق نصّاً بيده: لا آيةَ تُطلَب من القارئ
    final canCompare = widget.selection != null && _audio.reciter != null;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: _hearing == _Hearing.mine ? _stop : _playMine,
                icon: Icon(
                  _hearing == _Hearing.mine ? Icons.stop : Icons.person_outline,
                  size: 18,
                ),
                label: Text(
                  _hearing == _Hearing.mine ? 'قِفْ' : 'اسمع قراءتي',
                ),
              ),
              if (canCompare)
                OutlinedButton.icon(
                  onPressed: _hearing == _Hearing.reciter ? _stop : _compare,
                  icon: Icon(
                    _hearing == _Hearing.reciter
                        ? Icons.stop
                        : Icons.compare_arrows,
                    size: 18,
                  ),
                  label: Text(
                    _hearing == _Hearing.reciter
                        ? 'قِفْ — القارئُ يتلو'
                        : 'قارِنْ بالقارئ',
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            busy && _hearing == _Hearing.reciter
                ? 'يتلو القارئُ المقطعَ، ثم تُسمَع تلاوتُك بعده'
                : 'تلاوتُك محفوظةٌ على جهازك وحده، وتمحوها التلاوةُ التالية',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, color: Colors.grey[600]),
          ),
        ],
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  final RecitationCheck result;
  const _Legend({required this.result});

  @override
  Widget build(BuildContext context) {
    final items = <(String, Color, int)>[
      ('مُصابة', AppTheme.successColor, result.correct),
      ('متروكة', AppTheme.errorColor, result.missed.length),
      ('مُبدَلة', Colors.orange, result.wrong.length),
      ('زائدة', Colors.blueGrey, result.extra.length),
    ];

    return Wrap(
      alignment: WrapAlignment.center,
      spacing: 14,
      runSpacing: 8,
      children: [
        for (final (label, color, count) in items)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(color: color, shape: BoxShape.circle),
              ),
              const SizedBox(width: 5),
              Text('$label $count',
                  style: TextStyle(fontSize: 12, color: Colors.grey[700])),
            ],
          ),
      ],
    );
  }
}
