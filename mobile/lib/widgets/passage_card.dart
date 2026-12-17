import 'package:flutter/material.dart';

import '../services/quran_audio_service.dart';
import '../services/quran_text_service.dart';
import '../utils/theme.dart';
import 'ayah_picker.dart';
import 'common.dart';

/// بطاقةُ المقطع المختار: اسمُه ونصُّه بالرسم العثماني.
///
/// ويُعرَض النصُّ كاملاً لا اسمُ المقطع وحده: من اختار «الكهف ١–٥» ثم
/// رأى اسمَها فقط لا يدري أأصاب الموضعَ أم جاوزه، فيبدأ التلاوة على شكّ.
class PassageCard extends StatefulWidget {
  final AyahSelection? selection;
  final QuranTextService quran;
  final VoidCallback? onPick;

  const PassageCard({
    required this.selection,
    required this.quran,
    required this.onPick,
  });

  @override
  State<PassageCard> createState() => _PassageCardState();
}

class _PassageCardState extends State<PassageCard> {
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
