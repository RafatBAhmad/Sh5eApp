import 'package:flutter/material.dart';
import 'package:intl/intl.dart' as intl;

import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// كشف لقاءات الطالب بين تاريخين: علاماته وما طُلب منه في كل يوم.
///
/// «كيف كان ابني في رمضان؟» و«ماذا طُلب منه يوم كذا؟» سؤالان لا يجيب
/// عنهما منحنىً عام. يقرؤه الطالب ووليّه كما يقرؤه الشيخ.
class StudentLogScreen extends StatefulWidget {
  final String studentId;
  final String? studentName;

  const StudentLogScreen({
    super.key,
    required this.studentId,
    this.studentName,
  });

  @override
  State<StudentLogScreen> createState() => _StudentLogScreenState();
}

class _StudentLogScreenState extends State<StudentLogScreen> {
  final _api = ApiService();

  late DateTime _from = DateTime.now().subtract(const Duration(days: 30));
  late DateTime _to = DateTime.now();

  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _days = const [];
  List<Map<String, dynamic>> _recitations = const [];
  Map<String, dynamic> _summary = const {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// تاريخٌ مجرّد (YYYY-MM-DD): الخادم يقرؤه منتصفَ ليلٍ عالميّاً كما
  /// تُخزَّن أيام الحضور. ولو أرسلنا وقتاً بلا منطقة لاختلف حدّ اليوم
  /// بين جهازٍ وخادم
  String _iso(DateTime d) => '${d.year.toString().padLeft(4, '0')}-'
      '${d.month.toString().padLeft(2, '0')}-'
      '${d.day.toString().padLeft(2, '0')}';

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _api.get(
        '/reports/students/${widget.studentId}/log',
        requiresAuth: true,
        queryParams: {'from': _iso(_from), 'to': _iso(_to)},
      );
      if (!mounted) return;
      if (res['success'] == true) {
        final d = res['data'] ?? {};
        setState(() {
          _days = List<Map<String, dynamic>>.from(d['days'] ?? const []);
          _recitations =
              List<Map<String, dynamic>>.from(d['recitations'] ?? const []);
          _summary = Map<String, dynamic>.from(d['summary'] ?? const {});
          _loading = false;
        });
      } else {
        setState(() {
          _error = res['message'] ?? 'تعذّر جلب الكشف';
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'تعذّر جلب الكشف';
          _loading = false;
        });
      }
    }
  }

  Future<void> _pick({required bool start}) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: start ? _from : _to,
      firstDate: DateTime(now.year - 3),
      lastDate: now,
      helpText: start ? 'من تاريخ' : 'إلى تاريخ',
    );
    if (picked == null) return;
    setState(() {
      if (start) {
        _from = picked;
        if (_to.isBefore(_from)) _to = _from;
      } else {
        _to = picked;
        if (_to.isBefore(_from)) _from = _to;
      }
    });
    _load();
  }

  /// مدىً جاهز بضغطة — أكثر ما يُسأل عنه
  void _quick(int days) {
    setState(() {
      _to = DateTime.now();
      _from = _to.subtract(Duration(days: days));
    });
    _load();
  }

  String _fmt(DateTime d) => intl.DateFormat('yyyy/MM/dd').format(d);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('كشف ${widget.studentName ?? 'الطالب'}')),
      body: Column(
        children: [
          _rangeBar(),
          if (!_loading && _error == null) _summaryBar(),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? ErrorRetry(message: _error!, onRetry: _load)
                    : (_days.isEmpty && _recitations.isEmpty)
                        ? const EmptyState(
                            icon: Icons.event_busy_outlined,
                            message: 'لا لقاءات في هذا المدى',
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView(
                              padding: padSafeBottom(context, const EdgeInsets.fromLTRB(12, 8, 12, 24)),
                              children: [
                                ..._days.map(_dayCard),
                                if (_recitations.isNotEmpty) ...[
                                  const Padding(
                                    padding: EdgeInsets.fromLTRB(4, 16, 4, 8),
                                    child: Text('جلسات التسميع في المدى',
                                        style: TextStyle(
                                            fontWeight: FontWeight.bold)),
                                  ),
                                  ..._recitations.map(_recitationTile),
                                ],
                              ],
                            ),
                          ),
          ),
        ],
      ),
    );
  }

  Widget _rangeBar() {
    return Container(
      color: AppTheme.primaryColor.withValues(alpha: 0.06),
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.calendar_today, size: 16),
                  label: Text('من ${_fmt(_from)}',
                      style: const TextStyle(fontSize: 13)),
                  onPressed: () => _pick(start: true),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.event, size: 16),
                  label: Text('إلى ${_fmt(_to)}',
                      style: const TextStyle(fontSize: 13)),
                  onPressed: () => _pick(start: false),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            children: [
              ActionChip(
                  label: const Text('أسبوع', style: TextStyle(fontSize: 12)),
                  onPressed: () => _quick(7)),
              ActionChip(
                  label: const Text('شهر', style: TextStyle(fontSize: 12)),
                  onPressed: () => _quick(30)),
              ActionChip(
                  label: const Text('٣ أشهر', style: TextStyle(fontSize: 12)),
                  onPressed: () => _quick(90)),
              ActionChip(
                  label: const Text('سنة', style: TextStyle(fontSize: 12)),
                  onPressed: () => _quick(365)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _summaryBar() {
    final mem = _summary['memorizationAverage'];
    final rev = _summary['reviewAverage'];
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
      child: Wrap(
        spacing: 8,
        runSpacing: 6,
        children: [
          _chip('اللقاءات', '${_summary['sessions'] ?? 0}'),
          _chip('حضور', '${_summary['attended'] ?? 0}'),
          if ((_summary['absences'] ?? 0) != 0)
            _chip('غياب', '${_summary['absences']}'),
          // المتوسط المعدوم ليس صفراً — فلا نعرضه رقماً كاذباً
          if (mem != null) _chip('متوسط الحفظ', '$mem/100'),
          if (rev != null) _chip('متوسط المراجعة', '$rev/100'),
        ],
      ),
    );
  }

  Widget _chip(String label, String value) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: AppTheme.primaryColor.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Text('$label: $value',
            style:
                const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
      );

  Widget _dayCard(Map<String, dynamic> day) {
    final date = DateTime.tryParse('${day['date']}')?.toLocal();
    final attended = day['attended'] == true;
    final mem = (day['memorization'] as Map?) ?? const {};
    final rev = (day['review'] as Map?) ?? const {};
    final next = (day['nextAssignment'] as Map?) ?? const {};

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  attended ? Icons.event_available : Icons.event_busy,
                  size: 18,
                  color: attended ? AppTheme.primaryColor : Colors.red,
                ),
                const SizedBox(width: 8),
                Text(date == null ? '' : _fmt(date),
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const Spacer(),
                Text(_statusName('${day['status']}'),
                    style: TextStyle(
                        fontSize: 12,
                        color: attended ? Colors.grey[600] : Colors.red)),
              ],
            ),
            if (attended) ...[
              const SizedBox(height: 8),
              _portionLine('الحفظ', Icons.menu_book_outlined, mem),
              _portionLine('المراجعة', Icons.repeat, rev),
              if ('${next['memorization'] ?? ''}'.isNotEmpty ||
                  '${next['review'] ?? ''}'.isNotEmpty) ...[
                const Divider(height: 16),
                Text('المطلوب للقاء التالي',
                    style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: Colors.grey[700])),
                if ('${next['memorization'] ?? ''}'.isNotEmpty)
                  Text('حفظ: ${next['memorization']}',
                      style: const TextStyle(fontSize: 13)),
                if ('${next['review'] ?? ''}'.isNotEmpty)
                  Text('مراجعة: ${next['review']}',
                      style: const TextStyle(fontSize: 13)),
              ],
            ],
            if ('${day['notes'] ?? ''}'.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text('${day['notes']}',
                    style: TextStyle(
                        fontSize: 11,
                        fontStyle: FontStyle.italic,
                        color: Colors.grey[600])),
              ),
          ],
        ),
      ),
    );
  }

  Widget _portionLine(String label, IconData icon, Map portion) {
    final amount = '${portion['amount'] ?? ''}';
    final grade = portion['grade'];
    if (amount.isEmpty && grade == null) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: [
          Icon(icon, size: 15, color: AppTheme.secondaryColor),
          const SizedBox(width: 6),
          SizedBox(
              width: 54,
              child: Text(label, style: const TextStyle(fontSize: 12))),
          Expanded(
            child: Text(amount.isEmpty ? '—' : amount,
                style: const TextStyle(fontSize: 13)),
          ),
          if (grade != null)
            Text('$grade/100',
                style: const TextStyle(
                    fontSize: 13, fontWeight: FontWeight.bold)),
        ],
      ),
    );
  }

  Widget _recitationTile(Map<String, dynamic> r) {
    final date = DateTime.tryParse('${r['date']}')?.toLocal();
    final passed = r['passed'] == true;
    return Card(
      margin: const EdgeInsets.only(bottom: 6),
      child: ListTile(
        dense: true,
        leading: Icon(passed ? Icons.check_circle : Icons.cancel,
            color: passed ? Colors.green : Colors.red, size: 20),
        title: Text('${r['label'] ?? ''}',
            style: const TextStyle(fontSize: 13)),
        subtitle: Text(date == null ? '' : _fmt(date),
            style: const TextStyle(fontSize: 11)),
        trailing: r['score'] == null
            ? null
            : Text('${r['score']}/100',
                style: const TextStyle(
                    fontSize: 13, fontWeight: FontWeight.bold)),
      ),
    );
  }

  String _statusName(String status) {
    switch (status) {
      case 'present':
        return 'حاضر';
      case 'late':
        return 'متأخر';
      case 'absent':
        return 'غائب';
      case 'excused':
        return 'مستأذن';
      default:
        return '';
    }
  }
}
