import 'package:flutter/material.dart';
import 'package:intl/intl.dart' as intl;

import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// مساحة قاعدة البيانات: ما استُهلك، وممّن، وحذف ما يُستغنى عنه.
///
/// وسائط المحادثة صارت تُحفظ عندنا لا في Firebase Storage، وهي أثقل ما
/// في القاعدة. فلا بدّ لمن يدير المنصّة أن يرى الرقم ويملك تقليمه قبل
/// أن تمتلئ المساحة فتتوقّف الكتابة كلها.
class StorageTab extends StatefulWidget {
  const StorageTab({super.key});

  @override
  State<StorageTab> createState() => _StorageTabState();
}

class _StorageTabState extends State<StorageTab> {
  final _api = ApiService();

  bool _loading = true;
  String? _error;
  Map<String, dynamic> _usage = const {};
  List<Map<String, dynamic>> _media = const [];

  // التصفية: أكبر الملفات أولاً أم أقدمها
  String _sort = 'largest';
  String? _kindFilter;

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
      final usage = await _api.get('/admin/storage', requiresAuth: true);
      final media = await _api.get(
        '/admin/storage/media',
        requiresAuth: true,
        queryParams: {
          'sort': _sort,
          'limit': '40',
          if (_kindFilter != null) 'kind': _kindFilter!,
        },
      );
      if (!mounted) return;
      setState(() {
        _usage = Map<String, dynamic>.from(usage['data'] ?? const {});
        _media = List<Map<String, dynamic>>.from(media['data'] ?? const []);
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'تعذّر قراءة المساحة';
          _loading = false;
        });
      }
    }
  }

  Future<void> _deleteOne(Map<String, dynamic> item) async {
    final ok = await showConfirmDialog(
      context,
      title: 'حذف الملف',
      message: 'سيُحذف نهائياً (${item['humanSize']}). الرسالة تبقى في '
          'المحادثة ويتعذّر ملفّها.',
      confirmText: 'حذف',
      isDestructive: true,
    );
    if (!ok) return;
    try {
      final res = await _api.delete(
        '/admin/storage/media/${item['id']}',
        requiresAuth: true,
      );
      if (!mounted) return;
      showAppSnackBar(context, res['message'] ?? 'حُذف الملف',
          isError: res['success'] != true);
      _load();
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحذف', isError: true);
    }
  }

  /// حذف ما هو أقدم من مدّة — بمعاينةٍ قبل التنفيذ
  Future<void> _purge() async {
    final daysC = TextEditingController(text: '90');

    final days = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('حذف الوسائط القديمة'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'تُحذف وسائط المحادثات الأقدم من المدّة المحدَّدة. الرسائل '
              'تبقى في المحادثة ويتعذّر فتح ملفّاتها.',
              style: TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: daysC,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'أقدم من (يوماً)',
                hintText: '90',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('إلغاء')),
          ElevatedButton(
            onPressed: () =>
                Navigator.pop(ctx, int.tryParse(daysC.text.trim())),
            child: const Text('معاينة'),
          ),
        ],
      ),
    );
    daysC.dispose();
    if (days == null || days < 1 || !mounted) return;

    // معاينة أولاً: كم ملفاً وكم مساحة — لا حذف بلا علم
    Map<String, dynamic> preview;
    try {
      preview = await _api.post(
        '/admin/storage/media/purge',
        {
          'olderThanDays': days,
          'dryRun': true,
          if (_kindFilter != null) 'kind': _kindFilter,
        },
        requiresAuth: true,
      );
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّرت المعاينة', isError: true);
      return;
    }
    if (!mounted) return;

    final count = (preview['data']?['count'] ?? 0) as int;
    if (count == 0) {
      showAppSnackBar(context, preview['message'] ?? 'لا وسائط أقدم من ذلك');
      return;
    }

    final confirmed = await showConfirmDialog(
      context,
      title: 'تأكيد الحذف',
      message: '${preview['message']}.\nلا رجعة في هذا الحذف.',
      confirmText: 'احذف',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    try {
      final res = await _api.post(
        '/admin/storage/media/purge',
        {
          'olderThanDays': days,
          if (_kindFilter != null) 'kind': _kindFilter,
        },
        requiresAuth: true,
      );
      if (!mounted) return;
      showAppSnackBar(context, res['message'] ?? 'تمّ',
          isError: res['success'] != true);
      _load();
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحذف', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return ErrorRetry(message: _error!, onRetry: _load);
    }

    final db = (_usage['database'] as Map?) ?? const {};
    final media = (_usage['media'] as Map?) ?? const {};
    final byKind = List<Map<String, dynamic>>.from(
        (media['byKind'] as List? ?? const []));
    final byInstitute = List<Map<String, dynamic>>.from(
        (media['byInstitute'] as List? ?? const []));
    final collections = List<Map<String, dynamic>>.from(
        (_usage['collections'] as List? ?? const []));

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          _databaseCard(db),
          const SizedBox(height: 12),
          _mediaCard(media, byKind),
          if (byInstitute.isNotEmpty) ...[
            const SizedBox(height: 12),
            _section('الوسائط بحسب الدار', [
              for (final i in byInstitute)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.mosque_outlined, size: 20),
                  title: Text('${i['name']}'),
                  subtitle: Text('${i['count']} ملفاً'),
                  trailing: Text('${i['humanBytes']}',
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                ),
            ]),
          ],
          if (collections.isNotEmpty) ...[
            const SizedBox(height: 12),
            _section('أثقل المجموعات', [
              for (final c in collections)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.storage_outlined, size: 20),
                  title: Text('${c['name']}'),
                  subtitle: Text('${c['count']} سجلاً'),
                  trailing: Text('${c['humanSize']}',
                      style: const TextStyle(fontSize: 12)),
                ),
            ]),
          ],
          const SizedBox(height: 12),
          _mediaList(),
        ],
      ),
    );
  }

  Widget _databaseCard(Map db) {
    final percent = db['usedPercent'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.dns_outlined, color: AppTheme.primaryColor),
                const SizedBox(width: 8),
                const Text('حجم قاعدة البيانات',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const Spacer(),
                Text('${db['humanTotal'] ?? '—'}',
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.bold)),
              ],
            ),
            if (percent != null) ...[
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: LinearProgressIndicator(
                  value: (percent as num).clamp(0, 100) / 100,
                  minHeight: 8,
                  backgroundColor: Colors.grey.withValues(alpha: 0.25),
                  valueColor: AlwaysStoppedAnimation(
                      percent >= 85 ? Colors.red : AppTheme.primaryColor),
                ),
              ),
              const SizedBox(height: 4),
              Text('$percent٪ من الحدّ المضبوط',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            ] else
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  'اضبط DB_SIZE_LIMIT_BYTES في الخادم ليظهر شريط الامتلاء.',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
              ),
            const SizedBox(height: 6),
            Text('${db['objects'] ?? 0} سجلاً في القاعدة كلها',
                style: TextStyle(fontSize: 12, color: Colors.grey[600])),
          ],
        ),
      ),
    );
  }

  Widget _mediaCard(Map media, List<Map<String, dynamic>> byKind) {
    final oldest = media['oldestAt'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.perm_media_outlined,
                    color: AppTheme.secondaryColor),
                const SizedBox(width: 8),
                const Text('وسائط المحادثات',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const Spacer(),
                Text('${media['humanBytes'] ?? '—'}',
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.bold)),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '${media['count'] ?? 0} ملفاً'
              '${oldest != null ? ' • أقدمها ${_date(oldest)}' : ''}',
              style: TextStyle(fontSize: 12, color: Colors.grey[600]),
            ),
            if (byKind.isNotEmpty) ...[
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  for (final k in byKind)
                    Chip(
                      label: Text(
                          '${_kindName('${k['kind']}')}: ${k['humanBytes']}',
                          style: const TextStyle(fontSize: 11)),
                      backgroundColor:
                          AppTheme.primaryColor.withValues(alpha: 0.08),
                      side: BorderSide.none,
                    ),
                ],
              ),
            ],
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                icon: const Icon(Icons.auto_delete_outlined, size: 18),
                label: const Text('حذف الوسائط الأقدم من مدّة'),
                style: OutlinedButton.styleFrom(foregroundColor: Colors.red),
                onPressed: _purge,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _mediaList() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('الملفات',
                style: TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              children: [
                ChoiceChip(
                  label: const Text('الأكبر', style: TextStyle(fontSize: 12)),
                  selected: _sort == 'largest',
                  onSelected: (_) {
                    setState(() => _sort = 'largest');
                    _load();
                  },
                ),
                ChoiceChip(
                  label: const Text('الأقدم', style: TextStyle(fontSize: 12)),
                  selected: _sort == 'oldest',
                  onSelected: (_) {
                    setState(() => _sort = 'oldest');
                    _load();
                  },
                ),
                const SizedBox(width: 8),
                for (final k in ['image', 'voice', 'sticker'])
                  Padding(
                    padding: const EdgeInsets.only(left: 4),
                    child: FilterChip(
                      label: Text(_kindName(k),
                          style: const TextStyle(fontSize: 12)),
                      selected: _kindFilter == k,
                      onSelected: (on) {
                        setState(() => _kindFilter = on ? k : null);
                        _load();
                      },
                    ),
                  ),
              ],
            ),
            const Divider(),
            if (_media.isEmpty)
              const Padding(
                padding: EdgeInsets.all(20),
                child: Center(child: Text('لا ملفات')),
              )
            else
              for (final m in _media)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(_kindIcon('${m['kind']}'),
                      color: AppTheme.primaryColor),
                  title: Text('${m['humanSize']} — ${_kindName('${m['kind']}')}',
                      style: const TextStyle(fontSize: 13)),
                  subtitle: Text(
                    '${m['institute'] ?? ''}'
                    '${m['uploadedBy'] != null ? ' • ${m['uploadedBy']}' : ''}'
                    ' • ${_date(m['createdAt'])}',
                    style: const TextStyle(fontSize: 11),
                  ),
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline,
                        color: Colors.red, size: 20),
                    onPressed: () => _deleteOne(m),
                  ),
                ),
          ],
        ),
      ),
    );
  }

  Widget _section(String title, List<Widget> children) => Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
              const Divider(),
              ...children,
            ],
          ),
        ),
      );

  String _kindName(String kind) {
    switch (kind) {
      case 'image':
        return 'صور';
      case 'voice':
        return 'صوت';
      case 'sticker':
        return 'ملصقات';
      default:
        return 'ملفات';
    }
  }

  IconData _kindIcon(String kind) {
    switch (kind) {
      case 'image':
        return Icons.image_outlined;
      case 'voice':
        return Icons.mic_none;
      case 'sticker':
        return Icons.emoji_emotions_outlined;
      default:
        return Icons.insert_drive_file_outlined;
    }
  }

  String _date(dynamic value) {
    final d = DateTime.tryParse('$value')?.toLocal();
    return d == null ? '' : intl.DateFormat('yyyy/MM/dd').format(d);
  }
}
