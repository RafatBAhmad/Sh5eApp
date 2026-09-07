import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/recitation_check.dart';
import '../../providers/ai_provider.dart';
import '../../services/live_session.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// التسميعُ الفوري: تكتب ما ستتلوه، ثم تتلوه، فتُقابَل تلاوتُك بنصّه.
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
  LiveSession? _session;
  RecitationCheck? _result;
  bool _checking = false;

  @override
  void dispose() {
    _expected.dispose();
    _session?.removeListener(_onSession);
    _session?.dispose();
    super.dispose();
  }

  Future<void> _startListening() async {
    if (_expected.text.trim().isEmpty) {
      showAppSnackBar(context, 'اكتب أوّلاً ما ستتلوه', isError: true);
      return;
    }
    setState(() => _result = null);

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

    if (!mounted) return;
    if (heard.isEmpty) {
      setState(() => _checking = false);
      showAppSnackBar(context, 'لم يصل شيءٌ من تلاوتك — أعِدْ المحاولة',
          isError: true);
      return;
    }

    final provider = context.read<AiProvider>();
    final result = await provider.checkRecitation(
      expected: _expected.text,
      actual: heard,
    );
    if (!mounted) return;

    setState(() {
      _checking = false;
      _result = result;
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
            'اكتب ما ستتلوه — آيةً أو مقطعاً — ثم اقرأه، فتُقابَل تلاوتُك بنصّه كلمةً كلمة.',
            style: TextStyle(fontSize: 13, height: 1.7),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _expected,
            maxLines: 6,
            minLines: 3,
            enabled: !live,
            textDirection: TextDirection.rtl,
            decoration: const InputDecoration(
              hintText: 'ألصِقْ هنا نصّ ما ستسمّعه…',
              border: OutlineInputBorder(),
              alignLabelWithHint: true,
            ),
          ),
          const SizedBox(height: 16),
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
            _ResultCard(result: _result!),
          ],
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
  const _ResultCard({required this.result});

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
