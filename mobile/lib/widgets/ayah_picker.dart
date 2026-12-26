import 'package:flutter/material.dart';

import '../services/quran_text_service.dart';
import '../utils/arabic_search.dart';
import '../utils/theme.dart';

/// مقطعٌ مختار من المصحف: سورةٌ ومدى آيات.
@immutable
class AyahSelection {
  final int surah;
  final int from;
  final int to;

  const AyahSelection({
    required this.surah,
    required this.from,
    required this.to,
  });

  int get count => to - from + 1;
}

/// منتقي السورة والآيات.
///
/// **ولمَ لزم؟** كان الطالب يُطالَب بأن يأتي بنصّ ما سيتلوه بنفسه،
/// فيلصقه في حقلٍ قبل أن يفتح فمه. وذاك أوّلُ بابٍ يُغلَق في وجهه: من
/// أراد أن يسمّع الكهف لزمه أن يجد الكهف أولاً في مكانٍ آخر. والمصحفُ
/// في التطبيق الآن، فلا يُسأل عنه صاحبُه.
Future<AyahSelection?> showAyahPicker(
  BuildContext context, {
  AyahSelection? initial,
}) {
  return showModalBottomSheet<AyahSelection>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _AyahPickerSheet(initial: initial),
  );
}

class _AyahPickerSheet extends StatefulWidget {
  final AyahSelection? initial;
  const _AyahPickerSheet({this.initial});

  @override
  State<_AyahPickerSheet> createState() => _AyahPickerSheetState();
}

class _AyahPickerSheetState extends State<_AyahPickerSheet> {
  final QuranTextService _quran = QuranTextService.instance;
  final TextEditingController _search = TextEditingController();

  bool _loading = true;
  String? _error;
  SurahInfo? _surah;
  int _from = 1;
  int _to = 1;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _prepare() async {
    try {
      await _quran.load();
      if (!mounted) return;
      final initial = widget.initial;
      setState(() {
        _loading = false;
        if (initial != null) {
          _surah = _quran.surah(initial.surah);
          _from = initial.from;
          _to = initial.to;
        }
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'تعذّرت قراءة المصحف المرفق';
      });
    }
  }

  void _pickSurah(SurahInfo surah) {
    setState(() {
      _surah = surah;
      _from = 1;
      // خمسُ آياتٍ مبدئياً أو ما دونها: مقطعٌ يُتلى في نفَسٍ واحد،
      // ولا يُفتح المنتقي على سورةٍ كاملةٍ يتلوها من لم يُردْ ذلك
      _to = surah.ayahs < 5 ? surah.ayahs : 5;
    });
  }

  @override
  Widget build(BuildContext context) {
    final height = MediaQuery.of(context).size.height * 0.85;
    return SizedBox(
      height: height,
      // **وزرُّ «اخترتُ» كان يقع تحت شريط تنقّل النظام.**
      //
      // و`useSafeArea` في `showModalBottomSheet` لا تتّقي إلّا أعلى
      // الشاشة — هكذا كُتبت — والقائمةُ هنا عمودٌ آخرُه زرٌّ مثبَّت، لا
      // يُمرَّر فيُرفع: فيبقى نصفُه مقصوصاً تحت الشريط، يراه صاحبُه
      // ولا يبلغه. فتُتّقى الحافّةُ السفليّةُ ههنا.
      child: SafeArea(
        top: false,
        child: Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 42,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(height: 12),
            Expanded(child: _body()),
          ],
        ),
      ),
    );
  }

  Widget _body() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_error!, style: TextStyle(color: AppTheme.errorColor)),
        ),
      );
    }
    return _surah == null ? _surahList() : _rangeStep(_surah!);
  }

  Widget _surahList() {
    final query = _search.text;
    final surahs = _quran.surahs
        .where((s) => query.isEmpty || arabicMatches(s.name, query))
        .toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
          child: TextField(
            controller: _search,
            textDirection: TextDirection.rtl,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
              hintText: 'ابحث عن سورة…',
              prefixIcon: Icon(Icons.search),
              border: OutlineInputBorder(),
              isDense: true,
            ),
          ),
        ),
        if (surahs.isEmpty)
          const Expanded(
            child: Center(child: Text('لا سورةَ بهذا الاسم')),
          )
        else
          Expanded(
            child: ListView.separated(
              itemCount: surahs.length,
              separatorBuilder: (_, __) => const Divider(height: 1),
              itemBuilder: (_, i) {
                final s = surahs[i];
                return ListTile(
                  leading: CircleAvatar(
                    radius: 16,
                    backgroundColor:
                        AppTheme.primaryColor.withValues(alpha: 0.12),
                    child: Text(
                      '${s.number}',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                  title: Text(s.name,
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Text('${s.ayahs} آية'),
                  onTap: () => _pickSurah(s),
                );
              },
            ),
          ),
      ],
    );
  }

  Widget _rangeStep(SurahInfo surah) {
    final preview = _quran.display(surah.number, _from, _to);
    final count = (_to - _from + 1).abs();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ListTile(
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            tooltip: 'سورةٌ أخرى',
            onPressed: () => setState(() => _surah = null),
          ),
          title: Text(surah.name,
              style: const TextStyle(fontWeight: FontWeight.bold)),
          subtitle: Text('${surah.ayahs} آية'),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              Expanded(
                child: _ayahDropdown(
                  label: 'من الآية',
                  value: _from,
                  max: surah.ayahs,
                  onChanged: (v) => setState(() {
                    _from = v;
                    if (_to < _from) _to = _from;
                  }),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _ayahDropdown(
                  label: 'إلى الآية',
                  value: _to,
                  max: surah.ayahs,
                  min: _from,
                  onChanged: (v) => setState(() => _to = v),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Expanded(
          child: Container(
            margin: const EdgeInsets.symmetric(horizontal: 16),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppTheme.primaryColor.withValues(alpha: 0.05),
              borderRadius: BorderRadius.circular(12),
            ),
            child: SingleChildScrollView(
              child: Text(
                preview,
                textAlign: TextAlign.center,
                textDirection: TextDirection.rtl,
                style: const TextStyle(fontSize: 20, height: 2.1),
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
          child: ElevatedButton(
            style: ElevatedButton.styleFrom(
              padding: const EdgeInsets.all(15),
            ),
            onPressed: () => Navigator.of(context).pop(
              AyahSelection(surah: surah.number, from: _from, to: _to),
            ),
            child: Text(
              count == 1 ? 'اخترتُ هذه الآية' : 'اخترتُ هذه الآيات ($count)',
              style: const TextStyle(fontSize: 15),
            ),
          ),
        ),
      ],
    );
  }

  Widget _ayahDropdown({
    required String label,
    required int value,
    required int max,
    required ValueChanged<int> onChanged,
    int min = 1,
  }) {
    final safe = value < min ? min : (value > max ? max : value);
    return DropdownButtonFormField<int>(
      value: safe,
      isExpanded: true,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
        isDense: true,
      ),
      items: [
        for (var a = min; a <= max; a += 1)
          DropdownMenuItem(value: a, child: Text('$a')),
      ],
      onChanged: (v) {
        if (v != null) onChanged(v);
      },
    );
  }
}
