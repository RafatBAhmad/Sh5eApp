import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/recitation_check.dart';
import '../../models/tajweed.dart';
import '../../providers/ai_provider.dart';
import '../../services/live_session.dart';
import '../../services/quran_audio_service.dart';
import '../../services/quran_text_service.dart';
import '../../utils/theme.dart';
import '../../widgets/ayah_picker.dart';
import '../../widgets/mistake_sheet.dart';
import '../../widgets/passage_card.dart';
import '../../widgets/tajweed_notice.dart';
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

  /// نصُّ ما سمعه المحرّكُ من تلاوة الطالب — يُحفَظ ليُعرَض مع النتيجة.
  ///
  /// والشريطُ الحيُّ يعرضه في أثناء التلاوة ثم يختفي عند النتيجة، فإذا
  /// حُسبت كلمةٌ قرأها متروكةً لم يبقَ ما يُفرَّق به: أهي المقابلةُ
  /// أخطأت أم التفريغُ لم يسمعها أصلاً؟ وهما عطبان مختلفان.
  String? _heard;

  /// أيقاطعُ المُقرئ الطالبَ عند الخطأ؟
  ///
  /// والاختيارُ له لا لنا: من يسمّع ليختبر حفظَه يريد أن يُقاطَع، ومن
  /// يسمّع ليطمئنّ يريد أن يُتمّ ثم يرى. وافتراضُه المقاطعة، فهي
  /// المقصودةُ من بابٍ اسمه «المُقرئ».
  bool _interrupt = true;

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
      _heard = null;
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
      _heard = null;
    });

    // جلسةُ المحاولة السابقة تُصرَف قبل أن تُفتح هذه: مواردُها أُطلقت
    // في `_finish`، ولكنّ الكائنَ ومستمعَه يبقيان معلّقين بعدد ما أعاد
    _session?.removeListener(_onSession);
    _session?.dispose();

    final session = LiveSession(mode: LiveMode.recite);
    setState(() => _session = session);
    session.addListener(_onSession);
    // المقطعُ يُعطى للجسر قبل البدء: هو يحتجزه حتى تُفتَح القناةُ ثم
    // يرسله. ولا مقاطعةَ في نصٍّ ملصوقٍ ليس من المصحف؟ بل فيه أيضاً:
    // الحكمُ مقابلةُ نصٍّ بنصّ، ولا يعنيه من أين جاء المطلوب.
    if (_interrupt) session.expectPassage(_expectedText);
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
      _heard = heard;
    });
    if (result == null) {
      showAppSnackBar(context, provider.error ?? 'تعذّرت المقابلة',
          isError: true);
    }

    // ويُحسَب المقطعُ في يوم الطالب — بلا زرٍّ يضغطه: من سمّعه مصحَّحاً
    // فقد تلاه، وأن يُطالَب بعد ذلك بإقرارٍ ثانٍ عبثٌ. ولمن ألصق نصّاً
    // بيده لا مقطعَ يُسجَّل: العدُّ بأرقام آيات المصحف لا بالنصوص.
    final selection = _selection;
    if (result != null && selection != null) {
      await provider.markRecited(
        surah: selection.surah,
        from: selection.from,
        to: selection.to,
        source: 'check',
      );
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
        padding: padSafeBottom(context, const EdgeInsets.fromLTRB(16, 16, 16, 28)),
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
            PassageCard(
              selection: _selection,
              quran: _quran,
              onPick: live ? null : _pickAyahs,
              // ومن سمّع ليختبر حفظَه فالنصُّ أمام عينه ليس اختباراً
              canHide: true,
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
                        _heard = null;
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
          const SizedBox(height: 4),
          SwitchListTile(
            value: _interrupt,
            onChanged: live ? null : (v) => setState(() => _interrupt = v),
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: const Text('قاطِعْني عند الخطأ',
                style: TextStyle(fontSize: 14)),
            subtitle: const Text(
              'يُنبّهك فورَ الخطأ ويُريك الصواب، بدل أن تنتظر النتيجة',
              style: TextStyle(fontSize: 12, height: 1.5),
            ),
          ),
          const SizedBox(height: 4),
          if (session != null && session.correction != null)
            _CorrectionCard(
              correction: session.correction!,
              selection: _selection,
              onDone: session.clearCorrection,
            ),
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
              heard: _heard,
            ),
          ],
        ],
      ),
    );
  }
}

/// المقاطعةُ نفسُها: يُوقَف الطالبُ على خطئه ويُرى الصوابَ وقتَه.
///
/// **ولِمَ تُعرَض ولا تُقال بصوت؟** لأنّ الصوتَ الذي يُقاطِع به مُقرئٌ
/// حقيقيٌّ هو **الآيةُ بصوت القارئ**، وهي عندنا من CDN بالآية لا
/// بالكلمة. فيُعرَض الصوابُ مكتوباً وقتَه، ويُترَك له زرُّ «اسمع
/// الآية» إن أراد أن يسمعها — ولا يُولَّد صوتٌ من نموذجٍ ينطق القرآن،
/// فإنّ خطأً في حرفٍ واحدٍ من ذلك أعظمُ من فائدة السماع كلِّها.
class _CorrectionCard extends StatefulWidget {
  final LiveCorrection correction;
  final AyahSelection? selection;
  final VoidCallback onDone;

  const _CorrectionCard({
    required this.correction,
    required this.selection,
    required this.onDone,
  });

  @override
  State<_CorrectionCard> createState() => _CorrectionCardState();
}

class _CorrectionCardState extends State<_CorrectionCard> {
  final QuranAudioService _audio = QuranAudioService.instance;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    // اهتزازةٌ مع الظهور: الطالبُ عينُه في المصحف لا في الشاشة، ومقاطعةٌ
    // لا يُحَسُّ بها ليست مقاطعة
    HapticFeedback.heavyImpact();
  }

  /// أيُّ آيةٍ وقعت فيها الكلمة؟ — و`null` إن لم يكن اختيارٌ من المصحف
  int? get _ayah {
    final selection = widget.selection;
    if (selection == null) return null;
    return QuranTextService.instance
        .placeOfWord(selection.surah, selection.from, selection.to,
            widget.correction.index)
        ?.ayah;
  }

  Future<void> _listen() async {
    final ayah = _ayah;
    final selection = widget.selection;
    if (ayah == null || selection == null || _busy) return;
    setState(() => _busy = true);
    try {
      await _audio.playAyah(selection.surah, ayah);
    } catch (_) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر تشغيل الصوت', isError: true);
      }
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final correction = widget.correction;
    final ayah = _ayah;

    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppTheme.errorColor.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppTheme.errorColor, width: 1.4),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.pan_tool_outlined,
                  size: 18, color: AppTheme.errorColor),
              const SizedBox(width: 6),
              Text(
                switch (correction.kind) {
                  'elsewhere' => 'لستَ في المقطع الذي اخترت',
                  'missed' => 'تركتَ كلمة',
                  // والحركةُ تُسمّى باسمها: الكلمةُ صوابٌ ونطقُها ليس
                  // كذلك، فلو قيل «ليست هكذا» ظنّ أنه قرأ غيرَها
                  'haraka' => 'الحركةُ ليست هكذا',
                  _ => 'ليست هكذا',
                },
                style: TextStyle(
                    color: AppTheme.errorColor,
                    fontWeight: FontWeight.bold,
                    fontSize: 14),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (correction.kind == 'elsewhere')
            Align(
              alignment: Alignment.center,
              child: Text(
                'المنتظَرُ هنا:',
                style: TextStyle(fontSize: 13, color: Colors.grey[700]),
              ),
            ),
          Align(
            alignment: Alignment.center,
            child: Text(
              // في خطأ الحركة الكبيرُ هو **الكلمة**: هي صوابٌ وإنما
              // نطقُها ليس كذلك، فلا يُكبَّر فونيمٌ مجرّدٌ لا يعرفه
              correction.isHaraka && correction.word.isNotEmpty
                  ? correction.word
                  : correction.expected,
              textDirection: TextDirection.rtl,
              style: const TextStyle(
                  fontSize: 26, height: 1.9, fontWeight: FontWeight.bold),
            ),
          ),
          if (correction.isHaraka) ...[
            if (correction.rule.isNotEmpty)
              Align(
                alignment: Alignment.center,
                child: Text(
                  correction.rule,
                  textDirection: TextDirection.rtl,
                  style: TextStyle(fontSize: 13, color: Colors.grey[700]),
                ),
              ),
            if (correction.expected.isNotEmpty)
              Align(
                alignment: Alignment.center,
                child: Text(
                  correction.said == null || correction.said!.isEmpty
                      ? 'المنتظَر: ${correction.expected}'
                      : 'المنتظَر: ${correction.expected} — وقلتَ: '
                          '${correction.said}',
                  textDirection: TextDirection.rtl,
                  style: TextStyle(fontSize: 14, color: Colors.grey[700]),
                ),
              ),
          ]
          // ما قاله مكانها، مشطوباً: يرى الصوابَ وزلّتَه معاً
          else if (correction.said != null)
            Align(
              alignment: Alignment.center,
              child: Text(
                'قلتَ: ${correction.said}',
                textDirection: TextDirection.rtl,
                style: TextStyle(
                  fontSize: 14,
                  color: Colors.grey[700],
                  decoration: TextDecoration.lineThrough,
                ),
              ),
            ),
          const SizedBox(height: 12),
          Row(
            children: [
              if (ayah != null)
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _listen,
                    icon: const Icon(Icons.headphones, size: 18),
                    label: const Text('اسمع الآية',
                        style: TextStyle(fontSize: 14)),
                  ),
                ),
              if (ayah != null) const SizedBox(width: 10),
              Expanded(
                child: FilledButton.icon(
                  onPressed: widget.onDone,
                  icon: const Icon(Icons.play_arrow, size: 18),
                  label: const Text('تابِعْ', style: TextStyle(fontSize: 14)),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'التلاوةُ لم تنقطع — تابِعْ من حيث وقفت، وما بعدها يُسمَع.',
            style: TextStyle(
                fontSize: 11.5, height: 1.6, color: Colors.grey[600]),
          ),
        ],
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
          // أيتابع المُقرئ؟ — ولا يُترَك هذا يُستنتَج من صمت: من لم
          // يُقاطَع لا يدري أسلِمَت تلاوتُه أم أنّ المُقرئ لا يسمع
          Row(
            children: [
              Icon(
                session.watching > 0 ? Icons.visibility : Icons.visibility_off,
                size: 14,
                color: Colors.grey[600],
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  session.watching > 0
                      ? 'المُقرئ يتابعك (${session.watching} كلمة)'
                      : 'المُقرئ لا يتابع — تُقابَل تلاوتُك في النهاية',
                  style: TextStyle(fontSize: 11.5, color: Colors.grey[600]),
                ),
              ),
            ],
          ),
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

  /// نصُّ ما سمعه المحرّك، كما وصل قبل المقابلة.
  final String? heard;

  const _ResultCard({
    required this.result,
    this.recordingPath,
    this.selection,
    this.heard,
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
        // التنقّلُ بين الأخطاء — ويغيب إن لم يكن خطأ
        if (result.mistakeWords.isNotEmpty) ...[
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: FilledButton.tonalIcon(
              onPressed: () => showMistakeSheet(
                context,
                mistakes: result.mistakeWords,
                startAt: 0,
                selection: selection,
                recordingPath: recordingPath,
              ),
              icon: const Icon(Icons.fact_check_outlined, size: 19),
              label: Text(
                'تنقّلْ بين الأخطاء (${result.mistakeWords.length})',
                style: const TextStyle(fontSize: 15),
              ),
            ),
          ),
        ],
        if (recordingPath != null) ...[
          const SizedBox(height: 14),
          _PlaybackRow(path: recordingPath!, selection: selection),
        ],
        // تحليلُ المدود — ويغيب إن لم يُحفَظ تسجيلٌ أو لم يُختَر مقطع
        if (recordingPath != null && selection != null) ...[
          const SizedBox(height: 14),
          _TajweedRow(
            path: recordingPath!,
            selection: selection!,
            recordingPath: recordingPath,
          ),
        ],
        const SizedBox(height: 16),
        _Legend(result: result),
        if (heard != null && heard!.trim().isNotEmpty) ...[
          const SizedBox(height: 10),
          _HeardPanel(heard: heard!),
        ],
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
                // والكلمةُ المخطوءةُ تُضغَط فتُفتَح ورقتُها: من رأى
                // لوناً أحمرَ أراد أن يعرف ما فيه، ويدُه على الكلمة
                // قبل أن تكون على زرٍّ أسفلَ الشاشة
                _TapWord(
                  onTap: word.isOk
                      ? null
                      : () => showMistakeSheet(
                            context,
                            mistakes: result.mistakeWords,
                            startAt: result.mistakeWords.indexOf(word),
                            selection: selection,
                            recordingPath: recordingPath,
                          ),
                  child: Column(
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
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// نصُّ ما سمعه المحرّك، مطويّاً تحت النتيجة.
///
/// **ولِمَ يُعرَض وقد عُرض في أثناء التلاوة؟** لأنّ الشريطَ الحيَّ
/// يختفي عند النتيجة، فمن رأى كلمةً قرأها وقد حُسبت متروكةً لم يبقَ
/// معه ما يُحاكِم به. وهذا النصُّ يفصل في الأمر: فإن لم تكن الكلمةُ فيه
/// فالتفريغُ لم يسمعها، وإن كانت فيه وحُسبت متروكةً فالعطبُ في
/// المقابلة. ولا يُصلَح عطبٌ لا يُعرَف مكانُه.
///
/// ويُطوى لا يُبسَط: النتيجةُ هي المقصودة، وهذا دليلٌ يُطلَب عند الشكّ.
class _HeardPanel extends StatelessWidget {
  final String heard;
  const _HeardPanel({required this.heard});

  @override
  Widget build(BuildContext context) {
    final words = heard.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);

    return Theme(
      // الخطُّ الفاصلُ فوق العنوان وتحته يُشبه خطأً في التخطيط هنا
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: ExpansionTile(
        tilePadding: const EdgeInsets.symmetric(horizontal: 10),
        childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
        leading: Icon(Icons.hearing, size: 19, color: Colors.grey[600]),
        title: Text(
          'ما سمعه المحرّك (${words.length} كلمة)',
          style: TextStyle(fontSize: 14, color: Colors.grey[700]),
        ),
        children: [
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: SelectableText(
              heard.trim(),
              textDirection: TextDirection.rtl,
              style: const TextStyle(fontSize: 15, height: 1.9),
            ),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: Text(
              'هذا نصُّ تفريغِ صوتك كما وصل، وعليه بُنيت المقابلة. فإن '
              'رأيتَ كلمةً حُسبت متروكةً وهي مكتوبةٌ هنا فالخللُ في '
              'المقابلة، وإن لم تكن هنا فالخللُ في السمع.',
              style: TextStyle(
                  fontSize: 12.5, height: 1.7, color: Colors.grey[600]),
            ),
          ),
        ],
      ),
    );
  }
}

/// كلمةٌ تُضغَط إن كان لها ما يُفتَح، وتبقى نصّاً إن لم يكن.
///
/// ولا يُلفّ كلُّ شيءٍ في `InkWell`: الكلمةُ الصحيحةُ لا تُفتَح، ومن
/// ضغطها فلم يحدث شيءٌ ظنّ الشاشةَ عاطلة.
class _TapWord extends StatelessWidget {
  final VoidCallback? onTap;
  final Widget child;

  const _TapWord({required this.onTap, required this.child});

  @override
  Widget build(BuildContext context) {
    if (onTap == null) return child;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2),
        child: child,
      ),
    );
  }
}

/// سماعُ تلاوةِ الطالب، ومقارنتُها بتلاوةِ القارئ.
///
/// **والعلامةُ وحدَها لا تُعلّم.** من قيل له «خمسٌ وسبعون» ورأى كلمةً
/// مشطوبةً لا يعرف كيف نطقها هو ولا كيف تُنطَق. فأن يسمع نفسَه ثم
/// يسمعَ القارئَ على الموضع نفسِه هو الذي يُري الفرق.
///
/// والتلاوةُ على الجهاز: لا تُحفَظ عندنا، وتمحوها التلاوةُ التالية.
/// ولا تُرفَع إلا إن طلب هو تحليلَ مدوده — وذاك زرٌّ يُضغَط قصداً.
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

/// تحليلُ المدود — **البابُ الوحيدُ في هذه الشاشة الذي يُنفِق عند كل
/// ضغطة.**
///
/// والمقابلةُ قبله حسابٌ في الخادم لا ثمنَ له، وهذا يرفع التسجيلَ إلى
/// نموذجٍ يُحاسِب على ثوانيه. فلا يُشغَّل من تلقائه بعد كل تسميع: يُضغَط
/// قصداً، ويُقال في الزرّ إنه مدفوع قبل أن يُضغَط لا بعده.
///
/// **ولا يُقال «تجويدُك سليم».** المقيسُ المدودُ وحدَها: التوقيتُ يقول
/// متى بدأت الكلمةُ ومتى انتهت ولا يقول كيف نُطقت — فلا مخارجَ ولا
/// تفخيمَ ولا غنّة. وهذا مكتوبٌ تحت النتيجة لا في صفحةِ شروط.
class _TajweedRow extends StatefulWidget {
  final String path;
  final AyahSelection selection;
  final String? recordingPath;

  const _TajweedRow({
    required this.path,
    required this.selection,
    required this.recordingPath,
  });

  @override
  State<_TajweedRow> createState() => _TajweedRowState();
}

class _TajweedRowState extends State<_TajweedRow> {
  bool _busy = false;
  TajweedReport? _report;

  Future<void> _analyze() async {
    // التنبيهُ قبل أوّل استعمال — شرطُ رخصة النموذج، ولا يُتجاوَز
    if (!await TajweedNotice.acknowledged()) {
      if (!mounted) return;
      final agreed = await showTajweedNotice(context);
      if (!agreed) return;
    }
    if (!mounted) return;

    setState(() => _busy = true);
    final ai = context.read<AiProvider>();
    try {
      final file = File(widget.path);
      if (!await file.exists()) {
        if (mounted) {
          showAppSnackBar(context, 'لم يُعثَر على تسجيل تلاوتك', isError: true);
        }
        return;
      }
      // والترميزُ على الملفّ كاملاً: التسجيلُ محدودٌ بعشر دقائق في
      // المسجّل نفسِه، والخادمُ يردُّ ما جاوز حدَّه برسالةٍ مفهومة
      final audio = base64Encode(await file.readAsBytes());
      final report = await ai.analyzeTajweed(
        surah: widget.selection.surah,
        from: widget.selection.from,
        to: widget.selection.to,
        audioBase64: audio,
      );
      if (!mounted) return;
      if (report == null) {
        showAppSnackBar(context, ai.error ?? 'تعذّر تحليلُ التجويد',
            isError: true);
        return;
      }
      setState(() => _report = report);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// ورقةٌ واحدةٌ للمحرّكين — فالطالبُ يتنقّل بين مواضعه كما يتنقّل
  /// بين كلماته المتروكة، ولا يُفتَح له بابان لشيءٍ واحد
  void _openFindings() {
    final report = _report;
    if (report == null) return;
    final mistakes = report.isMuaalem
        ? report.errors.map((e) => e.asWord).toList()
        : report.findings.map((f) => f.asWord).toList();
    if (mistakes.isEmpty) return;
    showMistakeSheet(
      context,
      mistakes: mistakes,
      startAt: 0,
      selection: widget.selection,
      recordingPath: widget.recordingPath,
      noun: report.isMuaalem ? 'الموضع' : 'المدّ',
    );
  }

  /// ما قِيسَ فعلاً، لا ما يُظَنّ أنه قِيس
  String get _scope {
    final report = _report;
    if (report != null && report.isMuaalem) {
      return 'المقيسُ هنا الحروفُ وصفاتُها وأحكامُ التجويد. '
          'وهو حكمُ آلةٍ لا حكمُ شيخ — فما أشكل فاعرِضْه على مُقرئ.';
    }
    return 'المقيسُ هنا المدودُ وحدَها — لا المخارجُ ولا التفخيمُ '
        'ولا الغنّة.';
  }

  /// لا يُكتَب «مدفوع» لمن لا يدفع — سكّانُ الدول التي تشترط رخصةُ
  /// النموذج مجّانَها، ومن أقرّ أنه لا يقدر
  String get _priceTag =>
      context.read<AiProvider>().access.tajweedFree ? '' : ' (مدفوع)';

  int get _count {
    final report = _report;
    if (report == null || report.elsewhere) return 0;
    return report.isMuaalem ? report.errors.length : report.findings.length;
  }

  @override
  Widget build(BuildContext context) {
    final report = _report;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OutlinedButton.icon(
          onPressed: _busy ? null : _analyze,
          icon: _busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(Icons.graphic_eq, size: 19),
          label: Text(
            _busy
                ? 'يُحلَّل…'
                : (report == null
                    ? 'حلِّلْ تجويدي$_priceTag'
                    : 'أعِدْ التحليل$_priceTag'),
            style: const TextStyle(fontSize: 15),
          ),
        ),
        if (report != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.teal.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Colors.teal.withValues(alpha: 0.3)),
            ),
            child: Column(
              children: [
                Text(
                  report.verdict,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: 14, fontWeight: FontWeight.bold, height: 1.6),
                ),
                const SizedBox(height: 8),
                Text(
                  _scope,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Colors.grey[700]),
                ),
                if (_count > 0) ...[
                  const SizedBox(height: 10),
                  FilledButton.tonalIcon(
                    onPressed: _openFindings,
                    icon: const Icon(Icons.fact_check_outlined, size: 18),
                    label: Text(report.isMuaalem
                        ? 'تنقّلْ بين المواضع ($_count)'
                        : 'تنقّلْ بين المدود ($_count)'),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}
