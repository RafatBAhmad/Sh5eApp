import 'package:flutter/material.dart';
import 'package:intl/intl.dart' as intl;

import '../../services/api_service.dart';
import '../../services/term_certificate_pdf_service.dart';
import '../../utils/image_helper.dart';
import '../../widgets/common.dart';

/// شهادة آخر الفصل — كشهادة المدرسة: يراها الطالب ووليّ أمره على
/// صفحتهما، ويطبعها من أراد.
///
/// وهي محسوبةٌ لا مخزَّنة: صورةُ سجلٍّ قائم، فمتى صُحِّحت علامةٌ في
/// الدفتر صُحِّحت فيها.
class TermCertificateScreen extends StatefulWidget {
  final String studentId;
  final String? studentName;

  const TermCertificateScreen({
    super.key,
    required this.studentId,
    this.studentName,
  });

  @override
  State<TermCertificateScreen> createState() => _TermCertificateScreenState();
}

class _TermCertificateScreenState extends State<TermCertificateScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _data;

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
    try {
      final res = await ApiService().get(
        '/reports/students/${widget.studentId}/term-certificate',
        requiresAuth: true,
      );
      if (!mounted) return;
      setState(() {
        _data = res['success'] == true
            ? (res['data'] as Map).cast<String, dynamic>()
            : null;
        _error = res['success'] == true ? null : '${res['message'] ?? 'تعذّر جلب الشهادة'}';
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب الشهادة';
        _loading = false;
      });
    }
  }

  String _date(dynamic iso) {
    final d = DateTime.tryParse('$iso');
    return d == null ? '—' : intl.DateFormat('yyyy/MM/dd').format(d.toLocal());
  }

  static const _statusLabels = {
    'present': 'حاضر',
    'late': 'متأخر',
    'absent': 'غائب',
    'excused': 'مستأذن',
  };

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('شهادة نهاية الفصل'),
        actions: [
          if (_data != null)
            IconButton(
              tooltip: 'طباعة',
              icon: const Icon(Icons.print_outlined),
              onPressed: () =>
                  TermCertificatePdfService.printCertificate(_data!),
            ),
          if (_data != null)
            IconButton(
              tooltip: 'مشاركة',
              icon: const Icon(Icons.share_outlined),
              onPressed: () =>
                  TermCertificatePdfService.shareCertificate(_data!),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? ErrorRetry(message: _error!, onRetry: _load)
              : _buildCertificate(),
    );
  }

  Widget _buildCertificate() {
    final data = _data!;
    final student = (data['student'] as Map?) ?? const {};
    final institute = (data['institute'] as Map?) ?? const {};
    final group = data['group'] as Map?;
    final term = (data['term'] as Map?) ?? const {};
    final summary = (data['summary'] as Map?) ?? const {};
    final meetings = List<Map<String, dynamic>>.from(
        (data['meetings'] as List?) ?? const []);
    final stamp = ImageHelper.decode('${institute['logo'] ?? ''}');

    return ListView(
      padding: padSafeBottom(context, const EdgeInsets.all(16)),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                Row(
                  children: [
                    if (stamp != null)
                      SizedBox(
                          width: 44, height: 44, child: Image.memory(stamp)),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        '${institute['name'] ?? ''}',
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.bold),
                      ),
                    ),
                  ],
                ),
                const Divider(height: 20),
                Text(
                  '${student['name'] ?? widget.studentName ?? ''}',
                  style: const TextStyle(
                      fontSize: 20, fontWeight: FontWeight.bold),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 4),
                Text(
                  [
                    if (group != null) 'حلقة ${group['name']}',
                    if ('${group?['teacherName'] ?? ''}'.isNotEmpty)
                      'الشيخ: ${group!['teacherName']}',
                  ].join('  •  '),
                  style: const TextStyle(fontSize: 12, color: Colors.grey),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 2),
                Text(
                  'الفصل: ${_date(term['from'])} — ${_date(term['to'])}',
                  style: const TextStyle(fontSize: 12, color: Colors.grey),
                ),
                if (term['ended'] != true) ...[
                  const SizedBox(height: 8),
                  // الشهادة قبل انقضاء الفصل كشفٌ مؤقّت لا وثيقةٌ نهائية
                  const Text(
                    'الفصل لم ينتهِ بعد — هذه حصيلته حتى اليوم',
                    style: TextStyle(fontSize: 11, color: Colors.orange),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        GridView.count(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisCount: 4,
          childAspectRatio: 1.1,
          children: [
            _stat('اللقاءات', '${summary['meetings'] ?? 0}'),
            _stat('الحضور', '${summary['attended'] ?? 0}'),
            _stat('الغياب', '${summary['absences'] ?? 0}'),
            _stat('بعذر', '${summary['excused'] ?? 0}'),
            _stat('صفحات الحفظ', '${summary['pagesMemorized'] ?? 0}'),
            _stat('صفحات المراجعة', '${summary['pagesReviewed'] ?? 0}'),
            _stat('معدّل الحفظ', '${summary['memorizationAverage'] ?? '—'}'),
            _stat('معدّل المراجعة', '${summary['reviewAverage'] ?? '—'}'),
          ],
        ),
        const SizedBox(height: 8),
        if (meetings.isEmpty)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: Text('لا لقاءات مسجّلة في هذا الفصل')),
          )
        else
          Card(
            child: Column(
              children: [
                const ListTile(
                  dense: true,
                  title: Text('علامات اللقاءات',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                ),
                ...meetings.map((m) => ListTile(
                      dense: true,
                      title: Text(_date(m['date']),
                          style: const TextStyle(fontSize: 13)),
                      subtitle: Text(
                        _statusLabels['${m['status']}'] ?? '—',
                        style: const TextStyle(fontSize: 11),
                      ),
                      trailing: Text(
                        'حفظ: ${m['memorization']?['grade'] ?? '—'}'
                        '   مراجعة: ${m['review']?['grade'] ?? '—'}',
                        style: const TextStyle(fontSize: 12),
                      ),
                    )),
              ],
            ),
          ),
      ],
    );
  }

  Widget _stat(String label, String value) => Card(
        margin: const EdgeInsets.all(4),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(value,
                style: const TextStyle(
                    fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 2),
            Text(label,
                style: const TextStyle(fontSize: 10, color: Colors.grey),
                textAlign: TextAlign.center),
          ],
        ),
      );
}
