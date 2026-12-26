import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/ai_provider.dart';
import '../../services/quran_text_service.dart';
import '../../widgets/ayah_picker.dart';
import '../../widgets/common.dart';
import '../../widgets/passage_card.dart';
import '../../widgets/recite_streak_card.dart';

/// القراءةُ مع القارئ — **وهي مجّانيةٌ لكل أحد.**
///
/// المصحفُ مرفقٌ في التطبيق، وصوتُ القارئ يُبَثّ من شبكةٍ عامّة: لا
/// ثانيةَ تُستهلَك على خادمنا ولا حوسبة. فلا حارسَ اشتراكٍ على هذا
/// الباب، وهو بابُ من لا دارَ له ولا رصيد.
///
/// **والفرقُ بينها وبين التسميع أن هذه لا تُصحَّح.** التصحيحُ يحتاج
/// تفريغَ الصوت نصّاً، وهو المدفوع. فهنا يقرأ الطالبُ مع القارئ ثم
/// يُقرّ بما أتمّه بيده — إقرارٌ منه لا قياسٌ عليه، ولا مالَ في الأمر
/// ولا شهادةَ تُبنى عليه: هذه مواظبةُ المرء مع نفسه.
class ReadAlongScreen extends StatefulWidget {
  const ReadAlongScreen({super.key});

  @override
  State<ReadAlongScreen> createState() => _ReadAlongScreenState();
}

class _ReadAlongScreenState extends State<ReadAlongScreen> {
  final QuranTextService _quran = QuranTextService.instance;
  AyahSelection? _selection;
  bool _marking = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<AiProvider>().fetchRecite();
    });
  }

  Future<void> _pickAyahs() async {
    final picked = await showAyahPicker(context, initial: _selection);
    if (picked == null || !mounted) return;
    setState(() => _selection = picked);
  }

  Future<void> _markDone() async {
    final selection = _selection;
    if (selection == null) return;
    setState(() => _marking = true);
    final added = await context.read<AiProvider>().markRecited(
          surah: selection.surah,
          from: selection.from,
          to: selection.to,
          source: 'read',
        );
    if (!mounted) return;
    setState(() => _marking = false);
    if (added == null) {
      showAppSnackBar(context, 'تعذّر تسجيل التلاوة', isError: true);
      return;
    }
    // ومن أعاد ما تلاه اليومَ يُقال له ذلك: صفرٌ بلا كلمةٍ يُقرأ عطباً
    showAppSnackBar(
      context,
      added == 0
          ? 'هذه الآياتُ محسوبةٌ لك اليومَ من قبلُ'
          : 'أُضيفت $added آية إلى يومك',
    );
  }

  @override
  Widget build(BuildContext context) {
    final selection = _selection;

    return Scaffold(
      appBar: AppBar(title: const Text('اقرأ مع القارئ')),
      body: RefreshIndicator(
        onRefresh: context.read<AiProvider>().fetchRecite,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: padSafeBottom(context, const EdgeInsets.fromLTRB(16, 16, 16, 28)),
          children: [
            const ReciteStreakCard(),
            const SizedBox(height: 18),
            PassageCard(
              selection: selection,
              quran: _quran,
              onPick: _pickAyahs,
            ),
            const SizedBox(height: 18),
            if (selection != null)
              SizedBox(
                height: 52,
                child: FilledButton.icon(
                  onPressed: _marking ? null : _markDone,
                  icon: _marking
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.done_all),
                  label: Text(
                    _marking ? 'يُسجَّل…' : 'أتممتُ تلاوتها',
                    style: const TextStyle(fontSize: 16),
                  ),
                ),
              ),
            const SizedBox(height: 14),
            Text(
              'اسمعِ القارئَ وردِّدْ معه، فإذا أتممتَ المقطعَ سجِّلْه '
              'ليُحسَب في يومك. ولتصحيحِ تلاوتك كلمةً كلمةً، التسميعُ '
              'الفوريُّ في بوّابة شيخي AI.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12,
                height: 1.8,
                color: Colors.grey[600],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
