import 'package:flutter/material.dart';

import 'common.dart';
import '../utils/theme.dart';

/// رصيد الطالب قبل التطبيق: ما حفظه وما سرده.
///
/// الدار قائمة على أرض الواقع قبل التطبيق، فالطالب ينضم ومعه حفظٌ لا
/// تسميعات له هنا، وسردٌ أدّاه في حلقته. لو أُغفل الأول لبدت نسبته صفراً،
/// ولو أُغفل الثاني لأُلزم بسرد ما سرده من قبل.

class PriorRecord {
  final List<int> memorized;
  final String note;
  final List<int> sarded;
  final String sardNote;

  const PriorRecord({
    required this.memorized,
    required this.note,
    required this.sarded,
    required this.sardNote,
  });
}

/// يفتح محرّر الرصيد السابق ويعيد ما اختير، أو null إن أُغلق بلا حفظ
Future<PriorRecord?> showPriorRecordSheet(
  BuildContext context, {
  required String studentName,
  List<int> memorized = const [],
  String note = '',
  List<int> sarded = const [],
  String sardNote = '',
}) async {
  final chosen = <int>{...memorized};
  final chosenSard = <int>{...sarded};
  final noteC = TextEditingController(text: note);
  final sardNoteC = TextEditingController(text: sardNote);

  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
      useSafeArea: true,
    builder: (sheetContext) => StatefulBuilder(
      builder: (context, setSheet) => Padding(
        padding: EdgeInsets.only(
            bottom: MediaQuery.of(sheetContext).viewInsets.bottom),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('الرصيد السابق — $studentName',
                  textAlign: TextAlign.center,
                  style: Theme.of(context)
                      .textTheme
                      .titleLarge
                      ?.copyWith(fontWeight: FontWeight.bold)),
              const SizedBox(height: 6),
              Text(
                'ما حفظه وما سرده قبل انضمامه للتطبيق',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: Colors.grey[600]),
              ),
              const SizedBox(height: 16),

              // ===== المحفوظ =====
              const _SheetHeading(
                  icon: Icons.menu_book_outlined, title: 'المحفوظ سابقاً'),
              Text(
                'تُحتسب ضمن نسبة حفظه وتُميَّز عن المسمَّع داخل التطبيق.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
              const SizedBox(height: 10),
              _JuzPicker(
                selected: chosen,
                onToggle: (part, on) => setSheet(() {
                  if (on) {
                    chosen.add(part);
                  } else {
                    chosen.remove(part);
                    // لا يبقى مسروداً ما لم يعد محفوظاً
                    chosenSard.remove(part);
                  }
                }),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: Text('المحدَّد: ${chosen.length} جزءاً',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                  ),
                  TextButton(
                    onPressed: () => setSheet(() {
                      chosen.clear();
                      chosenSard.clear();
                    }),
                    child: const Text('مسح'),
                  ),
                ],
              ),
              TextField(
                controller: noteC,
                maxLength: 300,
                decoration: const InputDecoration(
                  labelText: 'ملاحظة على الحفظ (اختياري)',
                  hintText: 'مثال: حفظ في دار سابقة، مُتقن',
                ),
              ),
              const Divider(height: 28),

              // ===== المسرود =====
              const _SheetHeading(
                  icon: Icons.route_outlined, title: 'المسرود سابقاً'),
              Text(
                'ما سرده في حلقته قبل التطبيق — تُحتسب محطاته منجزةً فلا '
                'يُلزَم بسردها ثانيةً. لا يُختار إلا مما حُفظ.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
              const SizedBox(height: 10),
              if (chosen.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Text('اختر المحفوظ أولاً',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey[600])),
                )
              else
                _JuzPicker(
                  selected: chosenSard,
                  // السرد فرعٌ عن الحفظ: لا يُعرض إلا ما حُفظ
                  only: chosen,
                  color: AppTheme.secondaryColor,
                  onToggle: (part, on) => setSheet(() {
                    if (on) {
                      chosenSard.add(part);
                    } else {
                      chosenSard.remove(part);
                    }
                  }),
                ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: Text('المسرود: ${chosenSard.length} جزءاً',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                  ),
                  if (chosenSard.isNotEmpty)
                    TextButton(
                      onPressed: () => setSheet(chosenSard.clear),
                      child: const Text('مسح'),
                    ),
                ],
              ),
              TextField(
                controller: sardNoteC,
                maxLength: 300,
                decoration: const InputDecoration(
                  labelText: 'ملاحظة على السرد (اختياري)',
                  hintText: 'مثال: سرد الخمسة الأولى أمام الشيخ',
                ),
              ),
              const SizedBox(height: 4),
              ElevatedButton(
                onPressed: () => Navigator.pop(sheetContext, true),
                child: const Padding(
                  padding: EdgeInsets.all(10),
                  child: Text('حفظ'),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );

  // النصّ يُقرأ قبل التخلّص من المتحكّم — قراءته بعده خطأ
  final result = saved == true
      ? PriorRecord(
          memorized: chosen.toList()..sort(),
          note: noteC.text.trim(),
          sarded: chosenSard.toList()..sort(),
          sardNote: sardNoteC.text.trim(),
        )
      : null;

  noteC.dispose();
  sardNoteC.dispose();
  return result;
}

class _SheetHeading extends StatelessWidget {
  final IconData icon;
  final String title;
  const _SheetHeading({required this.icon, required this.title});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: [
          Icon(icon, size: 18, color: AppTheme.primaryColor),
          const SizedBox(width: 6),
          Text(title,
              style:
                  const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
        ],
      ),
    );
  }
}

/// شبكة الأجزاء الثلاثين — أو ما يُسمح به منها
class _JuzPicker extends StatelessWidget {
  final Set<int> selected;
  final Set<int>? only;
  final Color color;
  final void Function(int part, bool on) onToggle;

  const _JuzPicker({
    required this.selected,
    required this.onToggle,
    this.only,
    this.color = AppTheme.primaryColor,
  });

  @override
  Widget build(BuildContext context) {
    final parts = only == null
        ? List.generate(30, (i) => i + 1)
        : (only!.toList()..sort());
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: parts.map((part) {
        final on = selected.contains(part);
        return FilterChip(
          label: Text('$part'),
          selected: on,
          onSelected: (v) => onToggle(part, v),
          selectedColor: color.withValues(alpha: 0.18),
          checkmarkColor: color,
        );
      }).toList(),
    );
  }
}

/// زرّ يفتح المحرّر ويحفظ — يُستعمل حيثما ظهر الطالب لمن يملك تعديله
class PriorRecordButton extends StatelessWidget {
  final String studentName;
  final List<int> memorized;
  final String note;
  final List<int> sarded;
  final String sardNote;

  /// يُعيد رسالة خطأ أو null عند النجاح
  final Future<String?> Function(PriorRecord record) onSave;
  final VoidCallback? onSaved;

  const PriorRecordButton({
    super.key,
    required this.studentName,
    required this.onSave,
    this.memorized = const [],
    this.note = '',
    this.sarded = const [],
    this.sardNote = '',
    this.onSaved,
  });

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      icon: const Icon(Icons.history_edu_outlined, size: 18),
      label: const Text('تعديل الرصيد السابق'),
      onPressed: () async {
        final record = await showPriorRecordSheet(
          context,
          studentName: studentName,
          memorized: memorized,
          note: note,
          sarded: sarded,
          sardNote: sardNote,
        );
        if (record == null) return;
        final err = await onSave(record);
        if (!context.mounted) return;
        showAppSnackBar(context, err ?? 'تم حفظ الرصيد السابق',
            isError: err != null);
        if (err == null) onSaved?.call();
      },
    );
  }
}
