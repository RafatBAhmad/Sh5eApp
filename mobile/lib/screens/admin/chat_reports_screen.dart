import 'package:flutter/material.dart';

import '../../services/chat_service.dart';
import '../../widgets/common.dart';

/// بلاغات المحادثات — يراها مالك الدار ومشرفوها ويبتّون فيها.
///
/// الإبلاغ وحده لا يكفي عند المتاجر: تشترط أن يكون للبلاغ **من ينظر
/// فيه** وأن يُسجَّل ما صُنع به. فهذه الشاشة نصف الشرط الآخر.
class ChatReportsScreen extends StatefulWidget {
  const ChatReportsScreen({super.key});

  @override
  State<ChatReportsScreen> createState() => _ChatReportsScreenState();
}

class _ChatReportsScreenState extends State<ChatReportsScreen> {
  final _chat = ChatService.instance;

  List<Map<String, dynamic>> _reports = const [];
  Map<String, dynamic> _pagination = const {};
  String _filter = 'pending';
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
    try {
      final res = await _chat.reports(status: _filter == 'all' ? null : _filter);
      if (!mounted) return;
      setState(() {
        _reports = List<Map<String, dynamic>>.from(res['data'] ?? const []);
        _pagination = Map<String, dynamic>.from(res['pagination'] ?? const {});
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب البلاغات';
        _loading = false;
      });
    }
  }

  Future<void> _review(Map<String, dynamic> report, String status) async {
    final actioned = status == 'actioned';
    final confirmed = await showConfirmDialog(
      context,
      title: actioned ? 'عولج البلاغ' : 'إغلاق البلاغ',
      message: actioned
          ? 'سيُسجَّل أنك عالجت هذا البلاغ (بحذف الرسالة أو كتم العضو '
              'أو إخراجه).'
          : 'سيُسجَّل أنك نظرت في البلاغ ولم تجد ما يستدعي إجراءً.',
      confirmText: actioned ? 'عولج' : 'إغلاق',
    );
    if (!confirmed || !mounted) return;

    try {
      await _chat.reviewReport(report['id'].toString(), status);
      if (!mounted) return;
      showAppSnackBar(context, actioned ? 'سُجّل أنه عولج' : 'أُغلق البلاغ');
      _load();
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر التحديث: $e', isError: true);
    }
  }

  String _date(dynamic raw) {
    final d = DateTime.tryParse(raw?.toString() ?? '');
    if (d == null) return '';
    final l = d.toLocal();
    return '${l.year}/${l.month}/${l.day} — '
        '${l.hour.toString().padLeft(2, '0')}:'
        '${l.minute.toString().padLeft(2, '0')}';
  }

  Widget _statusChip(String status) {
    final (label, color) = switch (status) {
      'actioned' => ('عولج', Colors.green),
      'dismissed' => ('أُغلق', Colors.grey),
      _ => ('معلّق', Colors.orange),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(label,
          style: TextStyle(
              fontSize: 11, color: color, fontWeight: FontWeight.bold)),
    );
  }

  Widget _filters() {
    const options = {
      'pending': 'المعلّقة',
      'actioned': 'المعالَجة',
      'dismissed': 'المغلقة',
      'all': 'الكل',
    };
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      child: Row(
        children: [
          for (final e in options.entries)
            Padding(
              padding: const EdgeInsets.only(left: 8),
              child: ChoiceChip(
                label: Text(e.value),
                selected: _filter == e.key,
                onSelected: (_) {
                  setState(() => _filter = e.key);
                  _load();
                },
              ),
            ),
        ],
      ),
    );
  }

  Widget _card(Map<String, dynamic> r) {
    final text = r['messageText']?.toString() ?? '';
    final media = r['messageMediaUrl']?.toString();
    final status = r['status']?.toString() ?? 'pending';

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'بلاغ على ${r['reportedName'] ?? 'غير معروف'}',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
                _statusChip(status),
              ],
            ),
            const SizedBox(height: 4),
            Text('السبب: ${r['reasonLabel'] ?? r['reason'] ?? ''}',
                style: const TextStyle(fontSize: 13)),
            Text('أبلغ: ${r['reporter'] ?? ''} — ${_date(r['createdAt'])}',
                style: const TextStyle(fontSize: 11, color: Colors.grey)),
            // نصّ الرسالة كما كان وقت الإبلاغ: صاحبها يملك حذفها،
            // فلولا هذه النسخة لنظر المشرف في بلاغٍ بلا دليل. ونُصرّح
            // أنها من المبلِّغ: الخادم لا يقابلها بالرسالة في Firestore،
            // فلا يُبنى عليها وحدها حكمٌ على عضو.
            if (text.isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('نقلاً عن المبلِّغ — راجع المحادثة نفسها',
                        style: TextStyle(fontSize: 10, color: Colors.grey)),
                    const SizedBox(height: 4),
                    Text(text, style: const TextStyle(fontSize: 13)),
                  ],
                ),
              ),
            ],
            if (media != null && media.isNotEmpty) ...[
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.network(
                  media,
                  height: 140,
                  width: double.infinity,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => const Padding(
                    padding: EdgeInsets.all(8),
                    child: Text('تعذّر عرض الوسيطة (ربما حُذفت)',
                        style: TextStyle(fontSize: 12, color: Colors.grey)),
                  ),
                ),
              ),
            ],
            if (r['note'] != null && r['note'].toString().isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('ملاحظة المبلِّغ: ${r['note']}',
                  style: const TextStyle(fontSize: 12)),
            ],
            if (status == 'pending') ...[
              const Divider(height: 20),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  TextButton(
                    onPressed: () => _review(r, 'dismissed'),
                    child: const Text('لا إجراء'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: () => _review(r, 'actioned'),
                    child: const Text('عولج'),
                  ),
                ],
              ),
            ] else if (r['reviewedBy'] != null) ...[
              const SizedBox(height: 6),
              Text('نظر فيه: ${r['reviewedBy']}',
                  style: const TextStyle(fontSize: 11, color: Colors.grey)),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final pending = _pagination['pending'];
    return Scaffold(
      appBar: AppBar(
        title: const Text('بلاغات المحادثات'),
        actions: [
          if (pending != null && pending != 0)
            Center(
              child: Padding(
                padding: const EdgeInsets.only(left: 12),
                child: Text('$pending معلّق',
                    style: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.bold)),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          _filters(),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? EmptyState(
                        icon: Icons.error_outline,
                        message: _error!,
                        action: TextButton(
                          onPressed: _load,
                          child: const Text('إعادة المحاولة'),
                        ),
                      )
                    : _reports.isEmpty
                        ? const EmptyState(
                            icon: Icons.flag_outlined,
                            message: 'لا بلاغات',
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              padding: padSafeBottom(context, const EdgeInsets.all(12)),
                              itemCount: _reports.length,
                              itemBuilder: (context, i) => _card(_reports[i]),
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}
