import 'dart:async';

import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../utils/theme.dart';
import '../utils/time_format.dart';

/// عدّاد الحلقة القادمة: «حلقة الفجر — الثلاثاء ٤:٠٠ م — بعد ٥ ساعات».
///
/// موعد الحلقة كان مكتوباً في صفحة الحلقة وحدها: من أراد أن يعرف متى
/// حلقته فتحها وقرأ «الثلاثاء ٤:٠٠»، ثم حسب بنفسه كم بقي. وأكثر من
/// يسأل هذا السؤال هم الصغار.
///
/// والاختيار على ساعة **الجهاز** لا الخادم: الخادم يُعطي التقويم
/// (تاريخاً ووقتاً بالحائط)، والبطاقة تختار أوّل ما لم يمضِ بساعة صاحبها
/// — فلا يُحسب الوقت في منطقةٍ ويُعرض في أخرى.
///
/// وهي بمؤقّتها الخاص: العدّاد يتحرّك كل ثانية، ولو كان في الصفحة
/// كلِّها لأُعيد بناؤها كلَّ ثانية بلا حاجة.
class NextSessionCard extends StatefulWidget {
  const NextSessionCard({super.key});

  @override
  State<NextSessionCard> createState() => _NextSessionCardState();
}

class _NextSessionCardState extends State<NextSessionCard> {
  List<Map<String, dynamic>> _slots = const [];
  Timer? _tick;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    _load();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final res =
          await ApiService().get('/groups/my-sessions', requiresAuth: true);
      if (res['success'] == true && mounted) {
        setState(() => _slots = List<Map<String, dynamic>>.from(
            (res['data'] as List? ?? const [])
                .map((e) => (e as Map).cast<String, dynamic>())));
      }
    } catch (_) {
      // بلا موعدٍ لا بطاقة — ولا رسالة خطأ في صفحةٍ رئيسية
    }
  }

  /// وقت الموعد بساعة الجهاز، أو null إن كان السطر معطوباً
  DateTime? _startOf(Map<String, dynamic> slot) {
    final date = DateTime.tryParse('${slot['date'] ?? ''}');
    final parts = '${slot['startTime'] ?? ''}'.split(':');
    if (date == null || parts.length < 2) return null;
    final h = int.tryParse(parts[0]);
    final m = int.tryParse(parts[1]);
    if (h == null || m == null) return null;
    return DateTime(date.year, date.month, date.day, h, m);
  }

  /// نهاية اللقاء إن ضُبطت — وإلا فساعةٌ بعد بدايته تقديراً
  DateTime _endOf(Map<String, dynamic> slot, DateTime start) {
    final parts = '${slot['endTime'] ?? ''}'.split(':');
    if (parts.length >= 2) {
      final h = int.tryParse(parts[0]);
      final m = int.tryParse(parts[1]);
      if (h != null && m != null) {
        final end = DateTime(start.year, start.month, start.day, h, m);
        if (end.isAfter(start)) return end;
      }
    }
    return start.add(const Duration(hours: 1));
  }

  /// أوّل موعدٍ لم ينتهِ بعد — الجاري الآن أولى من القادم
  ({Map<String, dynamic> slot, DateTime start, DateTime end})? get _next {
    for (final slot in _slots) {
      final start = _startOf(slot);
      if (start == null) continue;
      final end = _endOf(slot, start);
      if (end.isAfter(_now)) return (slot: slot, start: start, end: end);
    }
    return null;
  }

  /// «بعد ٣ أيام» / «بعد ٥ ساعات و٢٠ دقيقة» / «بعد ٤:٣٠ دقيقة».
  ///
  /// الدقّة تزيد كلّما قرب الموعد: من بقي له يومان لا يعنيه العدّ
  /// بالثواني، ومن بقي له دقائق لا يكفيه «بعد ساعة».
  String _remaining(Duration left) {
    if (left.inDays >= 1) {
      final days = left.inDays;
      return days == 1 ? 'بعد يوم' : 'بعد $days أيام';
    }
    if (left.inHours >= 1) {
      final h = left.inHours;
      final m = left.inMinutes % 60;
      final hourWord = h == 1 ? 'ساعة' : (h == 2 ? 'ساعتين' : '$h ساعات');
      return m > 0 ? 'بعد $hourWord و$m دقيقة' : 'بعد $hourWord';
    }
    if (left.inMinutes >= 1) {
      final m = left.inMinutes;
      final s = left.inSeconds % 60;
      return 'بعد $m:${s.toString().padLeft(2, '0')} دقيقة';
    }
    return 'بعد ${left.inSeconds} ثانية';
  }

  @override
  Widget build(BuildContext context) {
    final next = _next;
    if (next == null) return const SizedBox.shrink();

    final running = !next.start.isAfter(_now);
    final left = next.start.difference(_now);
    final postponed = next.slot['postponed'] == true;

    return Card(
      color: running
          ? Colors.green.withValues(alpha: 0.12)
          : AppTheme.primaryColor.withValues(alpha: 0.08),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(running ? Icons.play_circle_outline : Icons.timer_outlined,
                color: running ? Colors.green : AppTheme.primaryColor),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    running ? 'حلقتك جارية الآن' : 'حلقتك القادمة',
                    style: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                  Text(
                    '${next.slot['groupName'] ?? 'الحلقة'}'
                    ' • ${_dayLabel(next.start)}'
                    ' ${formatTime12('${next.slot['startTime']}')}'
                    '${next.slot['endTime'] != null ? ' – ${formatTime12('${next.slot['endTime']}')}' : ''}',
                    style: const TextStyle(fontSize: 13),
                  ),
                  // والمنقولُ يُقال من أين نُقل: «مؤجَّل» وحدها تترك
                  // الطالبَ يظنّ موعدَه الأصليَّ قائماً أيضاً
                  if (postponed)
                    Text(
                      next.slot['movedFrom'] != null
                          ? 'مُرحَّلٌ من ${next.slot['movedFrom']}'
                          : 'موعدٌ مؤجَّل',
                      style: const TextStyle(
                          fontSize: 11, color: Colors.orange),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Text(
              running ? 'الآن' : _remaining(left),
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: running ? Colors.green : AppTheme.primaryColor,
              ),
            ),
          ],
        ),
      ),
    );
  }

  static const _days = [
    'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'
  ];

  /// «اليوم» و«غداً» أوضح من اسم اليوم، وما بعدهما يُسمّى
  String _dayLabel(DateTime start) {
    final today = DateTime(_now.year, _now.month, _now.day);
    final day = DateTime(start.year, start.month, start.day);
    final diff = day.difference(today).inDays;
    if (diff == 0) return 'اليوم';
    if (diff == 1) return 'غداً';
    return _days[start.weekday - 1];
  }
}
