import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/term_plan.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// لقاءات الطالب في فصله، بطاقةً بطاقة.
///
/// وهذا ما وصفته الدار: «اللقاءات العشرون كبطاقاتٍ تحت بعض، المنجزُ
/// الحاضرُ بالأخضر ولونٌ عاديّ مع إشارةٍ للقاء الذي لم يأتِ بعد، وداخل
/// البطاقة تفاصيل اللقاء كاملة».
///
/// وحفظُ اللقاء ومراجعتُه في بطاقةٍ واحدة لأنهما لقاءٌ واحد: الطالب لا
/// يحضر مرّتين. ومن سمّع أحدَهما دون الآخر فبطاقتُه «منجَزة جزئياً» —
/// حالٌ ثالثةٌ لا هي إتمامٌ ولا غياب.
class MeetingsScreen extends StatefulWidget {
  final String studentId;
  final String studentName;

  const MeetingsScreen({
    super.key,
    required this.studentId,
    this.studentName = '',
  });

  @override
  State<MeetingsScreen> createState() => _MeetingsScreenState();
}

class _MeetingsScreenState extends State<MeetingsScreen> {
  MeetingsReport? _report;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final provider = context.read<StudyPlanProvider>();
    final report = await provider.fetchMeetings(widget.studentId);
    if (!mounted) return;
    setState(() {
      _loading = false;
      _report = report;
      _error = report == null ? (provider.error ?? 'تعذّر جلب اللقاءات') : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text(widget.studentName.isEmpty
            ? 'اللقاءات'
            : 'لقاءات ${widget.studentName}'),
      ),
      body: _body(),
    );
  }

  Widget _body() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return ErrorRetry(message: _error!, onRetry: _load);
    }
    final report = _report;
    if (report == null || report.isEmpty) {
      return const EmptyState(
        icon: Icons.event_note_outlined,
        message: 'لا لقاءات بعد.\nتُنشأ حين تُسنَد خطةُ الحلقة إلى الطالب.',
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
        itemCount: report.meetings.length + 1,
        // مسافةٌ بين البطاقات كما طُلب — تُقرأ كلُّ بطاقةٍ وحدها
        separatorBuilder: (_, __) => const SizedBox(height: 10),
        itemBuilder: (_, i) => i == 0
            ? _Summary(report: report)
            : _MeetingCardTile(meeting: report.meetings[i - 1]),
      ),
    );
  }
}

/// حصيلةُ الفصل فوق البطاقات: كم انعقد وكم بقي
class _Summary extends StatelessWidget {
  final MeetingsReport report;
  const _Summary({required this.report});

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (report.termTitle.isNotEmpty)
              Text(report.termTitle,
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 15)),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: LinearProgressIndicator(
                value: report.progress,
                minHeight: 8,
                backgroundColor: Colors.grey.withValues(alpha: 0.2),
                valueColor: const AlwaysStoppedAnimation(AppTheme.primaryColor),
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                _pill('${report.total} لقاءً', AppTheme.primaryColor),
                _pill('${report.done} منجَز', AppTheme.successColor),
                if (report.partial > 0)
                  _pill('${report.partial} جزئي', AppTheme.secondaryColor),
                if (report.absent > 0)
                  _pill('${report.absent} غياب', AppTheme.errorColor),
                _pill('${report.pending} باقٍ', Colors.blueGrey),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _pill(String text, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Text(text,
            style: TextStyle(
                fontSize: 12, color: color, fontWeight: FontWeight.bold)),
      );
}

/// بطاقةُ لقاءٍ واحد: حالُه ولونُه، وتفاصيلُ مسارَيه داخلَه
class _MeetingCardTile extends StatelessWidget {
  final MeetingCard meeting;
  const _MeetingCardTile({required this.meeting});

  /// لونُ الحال: الأخضر للمنجَز، والأحمر للغياب، والذهبي للجزئي،
  /// واللون العاديّ لما لم يأتِ بعد
  Color get _color {
    if (meeting.isDone) return AppTheme.successColor;
    if (meeting.isAbsent) return AppTheme.errorColor;
    if (meeting.isPartial) return AppTheme.secondaryColor;
    return meeting.isNext ? AppTheme.accentColor : Colors.blueGrey;
  }

  IconData get _icon {
    if (meeting.isDone) return Icons.check_circle;
    if (meeting.isAbsent) return Icons.cancel_outlined;
    if (meeting.isPartial) return Icons.adjust;
    return meeting.isNext ? Icons.play_circle_outline : Icons.schedule;
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final color = _color;
    final held = meeting.heldAt;

    return Container(
      decoration: BoxDecoration(
        color: meeting.isPending && !meeting.isNext
            ? Theme.of(context).cardColor
            : color.withValues(alpha: dark ? 0.16 : 0.08),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: meeting.isNext
              ? color
              : color.withValues(alpha: meeting.isPending ? 0.25 : 0.5),
          // إشارةُ اللقاء القادم: إطارٌ أعرض — تُرى قبل أن يُقرأ النص
          width: meeting.isNext ? 2 : 1,
        ),
      ),
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(_icon, color: color, size: 22),
              const SizedBox(width: 8),
              Text('اللقاء ${meeting.index}',
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 15)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  meeting.statusLabel,
                  style: TextStyle(
                      fontSize: 12,
                      color: color,
                      fontWeight: FontWeight.bold),
                ),
              ),
              if (meeting.score != null)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text('${meeting.score}',
                      style: TextStyle(
                          fontSize: 12,
                          color: color,
                          fontWeight: FontWeight.bold)),
                ),
            ],
          ),
          if (held != null) ...[
            const SizedBox(height: 4),
            Text(
              '${held.year}/${held.month}/${held.day}',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ],
          const SizedBox(height: 10),
          _side('الحفظ', Icons.menu_book_outlined, meeting.memorize),
          if (meeting.memorize != null && meeting.review != null)
            const SizedBox(height: 8),
          _side('المراجعة', Icons.replay_outlined, meeting.review),
        ],
      ),
    );
  }

  /// تفاصيلُ مسارٍ داخل البطاقة — المدى والكمية والعلامة والملاحظة
  Widget _side(String label, IconData icon, MeetingSide? side) {
    if (side == null) return const SizedBox.shrink();
    final sideColor = side.isDone
        ? AppTheme.successColor
        : (side.isAbsent ? AppTheme.errorColor : Colors.blueGrey);

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 16, color: sideColor),
        const SizedBox(width: 6),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text('$label: ',
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.bold)),
                  Expanded(
                    child: Text(
                      // ومعه اسمُ السورة: «الصفحة ٥٤٢ — المجادلة».
                      // فبطاقةُ اللقاء تقول ما يُحفَظ لا رقمَه وحده
                      side.isTest
                          ? 'اختبار ${side.testNumber ?? ''} — ${side.rangeWithSurah}'
                          : side.rangeWithSurah,
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                  if (side.score != null)
                    Text('${side.score}',
                        style: TextStyle(
                            fontSize: 12,
                            color: sideColor,
                            fontWeight: FontWeight.bold)),
                ],
              ),
              Row(
                children: [
                  Text(side.pagesLabel,
                      style: TextStyle(fontSize: 11, color: Colors.grey[600])),
                  if (side.part != null) ...[
                    const SizedBox(width: 8),
                    Text('الجزء ${side.part}',
                        style:
                            TextStyle(fontSize: 11, color: Colors.grey[600])),
                  ],
                  if (side.edited) ...[
                    const SizedBox(width: 8),
                    Text('عُدّل',
                        style: TextStyle(
                            fontSize: 11, color: AppTheme.secondaryColor)),
                  ],
                ],
              ),
              if (side.note.isNotEmpty)
                Text(side.note,
                    style: TextStyle(fontSize: 11, color: Colors.grey[700])),
            ],
          ),
        ),
      ],
    );
  }
}
