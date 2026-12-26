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
///
/// **وفيها زرُّ إخفاء النصّ.** ومن سمّع ليختبر حفظَه فالنصُّ أمام عينه
/// ليس اختباراً: يقرأ منه ولا يدري أحَفِظ أم قرأ. وكان الإخفاءُ
/// الوحيدُ أن يغمض عينيه أو يقلب هاتفَه. فيُخفى النصُّ بضغطةٍ ويبقى
/// اسمُ المقطع وصوتُ القارئ — ويُستأنَف إظهارُه بضغطةٍ أخرى متى عسر
/// عليه موضع.
class PassageCard extends StatefulWidget {
  final AyahSelection? selection;
  final QuranTextService quran;
  final VoidCallback? onPick;

  /// أيُعرَض زرُّ الإخفاء؟ — في التسميع نعم، وفي القراءة لا: تلك
  /// صفحةٌ موضوعُها أن يُقرأ النصُّ لا أن يُحفظ عنه
  final bool canHide;

  const PassageCard({
    required this.selection,
    required this.quran,
    required this.onPick,
    this.canHide = false,
  });

  @override
  State<PassageCard> createState() => _PassageCardState();
}

class _PassageCardState extends State<PassageCard> {
  final QuranAudioService _audio = QuranAudioService.instance;
  bool _soundBusy = false;

  /// أمخفيٌّ النصُّ الآن؟ — والاختيارُ يبقى ما بقيت الشاشةُ مفتوحة
  bool _hidden = false;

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
                // والزرُّ يعمل في أثناء التلاوة كما يعمل قبلها: الإخفاءُ
                // إنّما يُطلَب حين يبدأ التسميع لا قبله
                if (widget.canHide)
                  IconButton(
                    onPressed: () => setState(() => _hidden = !_hidden),
                    visualDensity: VisualDensity.compact,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                    tooltip: _hidden ? 'أظهِرِ الآيات' : 'أخفِ الآيات',
                    icon: Icon(
                      _hidden ? Icons.visibility_off : Icons.visibility,
                      size: 18,
                      color: AppTheme.primaryColor,
                    ),
                  ),
                if (widget.canHide && widget.onPick != null)
                  const SizedBox(width: 10),
                if (widget.onPick != null)
                  const Icon(Icons.edit, size: 16, color: Colors.grey),
              ],
            ),
            const SizedBox(height: 10),
            if (_hidden)
              // ولا يُترَك موضعُ النصّ فراغاً: من أخفاه يحتاج أن يعرف
              // أنه مخفيٌّ لا أنّ المقطعَ لم يُحمَّل
              InkWell(
                onTap: () => setState(() => _hidden = false),
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 26),
                  child: Column(
                    children: [
                      Icon(Icons.visibility_off,
                          size: 22, color: Colors.grey[500]),
                      const SizedBox(height: 8),
                      Text(
                        'الآياتُ مخفيّة — اقرأْ من حفظك',
                        style: TextStyle(fontSize: 13, color: Colors.grey[600]),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'اضغط لإظهارها',
                        style: TextStyle(fontSize: 11.5, color: Colors.grey[500]),
                      ),
                    ],
                  ),
                ),
              )
            else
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
