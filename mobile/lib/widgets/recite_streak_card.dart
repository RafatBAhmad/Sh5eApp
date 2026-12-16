import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/recite_days.dart';
import '../providers/ai_provider.dart';
import '../utils/theme.dart';
import 'common.dart';

/// آياتُ اليوم وأيامُ المواظبة.
///
/// **وتُعرَض لمن لا اشتراكَ له.** عدُّ الآيات لا يكلّف تشغيلاً، والمدفوعُ
/// ما يُستهلَك بالثانية. فهذه البطاقةُ في البوّابة نفسِها لا خلف الدفع،
/// وتزيد بالقراءة مع القارئ كما تزيد بالتسميع المصحَّح.
class ReciteStreakCard extends StatelessWidget {
  const ReciteStreakCard({super.key});

  /// أهدافٌ تُختار منها — ولا حقلُ رقمٍ يُكتَب بالأصابع.
  ///
  /// والقفزاتُ متباعدةٌ عمداً: الفرقُ بين خمسٍ وستٍّ لا يعني شيئاً،
  /// والاختيارُ من قائمةٍ قصيرةٍ أسرعُ من لوحةِ مفاتيحٍ تُفتَح وتُغلَق.
  static const List<int> goals = [1, 3, 5, 10, 20, 50, 100];

  Future<void> _pickGoal(BuildContext context, int current) async {
    final provider = context.read<AiProvider>();
    final picked = await showModalBottomSheet<int>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('كم آيةً تريد كلَّ يوم؟',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            for (final goal in goals)
              ListTile(
                title: Text('$goal آية'),
                trailing: goal == current
                    ? const Icon(Icons.check, color: AppTheme.primaryColor)
                    : null,
                onTap: () => Navigator.pop(sheet, goal),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (picked == null || picked == current) return;
    final ok = await provider.setDailyGoal(picked);
    if (!context.mounted) return;
    if (!ok) showAppSnackBar(context, 'تعذّر حفظ الهدف', isError: true);
  }

  @override
  Widget build(BuildContext context) {
    return Consumer<AiProvider>(
      builder: (context, provider, _) {
        final recite = provider.recite;
        final tone = recite.todayMet
            ? AppTheme.successColor
            : Theme.of(context).colorScheme.primary;

        return Container(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          decoration: BoxDecoration(
            color: Theme.of(context).cardColor,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: Colors.grey.withValues(alpha: 0.3)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: _Figure(
                      label: 'آيات اليوم',
                      value: '${recite.todayAyahs} من ${recite.goal}',
                      tone: tone,
                    ),
                  ),
                  Container(
                    width: 1,
                    height: 38,
                    color: Colors.grey.withValues(alpha: 0.3),
                  ),
                  Expanded(
                    child: _Figure(
                      label: 'أيام المواظبة',
                      value: '${recite.streakDays}',
                      tone: recite.streakDays > 0
                          ? Colors.orange
                          : Colors.grey.shade500,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: LinearProgressIndicator(
                  value: recite.goal == 0
                      ? 0
                      : (recite.todayAyahs / recite.goal).clamp(0.0, 1.0),
                  minHeight: 7,
                  backgroundColor: Colors.grey.withValues(alpha: 0.2),
                  valueColor: AlwaysStoppedAnimation<Color>(tone),
                ),
              ),
              if (recite.week.isNotEmpty) ...[
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: [
                    for (final day in recite.week) _DayDot(day: day),
                  ],
                ),
              ],
              const SizedBox(height: 6),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: TextButton.icon(
                  onPressed: () => _pickGoal(context, recite.goal),
                  icon: const Icon(Icons.flag_outlined, size: 17),
                  label: Text(
                    recite.todayMet
                        ? 'بلغتَ هدفَ اليوم — غيِّرْه'
                        : 'بقيت ${recite.remaining} آية — غيِّرِ الهدف',
                    style: const TextStyle(fontSize: 13),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _Figure extends StatelessWidget {
  final String label;
  final String value;
  final Color tone;

  const _Figure({required this.label, required this.value, required this.tone});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          value,
          style: TextStyle(
            fontSize: 22,
            fontWeight: FontWeight.bold,
            color: tone,
          ),
        ),
        const SizedBox(height: 2),
        Text(label, style: TextStyle(fontSize: 12, color: Colors.grey[600])),
      ],
    );
  }
}

/// خانةُ يومٍ في شريط الأسبوع — واليومُ الأخير هو اليوم.
class _DayDot extends StatelessWidget {
  final ReciteDay day;
  const _DayDot({required this.day});

  @override
  Widget build(BuildContext context) {
    final met = day.met;
    return Column(
      children: [
        Container(
          width: 26,
          height: 26,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: met
                ? AppTheme.successColor.withValues(alpha: 0.18)
                : Colors.grey.withValues(alpha: 0.12),
            border: Border.all(
              color: met
                  ? AppTheme.successColor.withValues(alpha: 0.6)
                  : Colors.grey.withValues(alpha: 0.3),
            ),
          ),
          child: met
              ? const Icon(Icons.check,
                  size: 15, color: AppTheme.successColor)
              : Text(
                  '${day.ayahs}',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
        ),
        const SizedBox(height: 3),
        Text(day.letter, style: TextStyle(fontSize: 10, color: Colors.grey[600])),
      ],
    );
  }
}
