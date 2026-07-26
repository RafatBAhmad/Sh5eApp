import 'package:flutter/material.dart';

import '../../services/api_service.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// إشعارات مركزية مستهدفة للمدير/المشرف: إرسال (عام/حلقات/أفراد) + الأرشيف
class BroadcastScreen extends StatefulWidget {
  const BroadcastScreen({super.key});

  @override
  State<BroadcastScreen> createState() => _BroadcastScreenState();
}

class _BroadcastScreenState extends State<BroadcastScreen> {
  final _api = ApiService();
  final _titleC = TextEditingController();
  final _bodyC = TextEditingController();

  String _target = 'all'; // all | groups | custom
  String? _deepLink; // رابط داخلي اختياري
  final Set<String> _selectedGroups = {};
  final Set<String> _selectedUsers = {};

  List<Map<String, dynamic>> _groups = [];
  List<Map<String, dynamic>> _members = [];
  List<Map<String, dynamic>> _campaigns = [];
  bool _sending = false;

  static const _deepLinks = [
    (null, 'بلا رابط'),
    ('/dues', 'صفحة المستحقات'),
    ('/notifications', 'الإشعارات'),
  ];

  @override
  void initState() {
    super.initState();
    _loadRefs();
    _loadHistory();
  }

  @override
  void dispose() {
    _titleC.dispose();
    _bodyC.dispose();
    super.dispose();
  }

  Future<void> _loadRefs() async {
    try {
      final g = await _api.get('/groups', requiresAuth: true);
      final m = await _api.get('/users',
          requiresAuth: true, queryParams: {'limit': '200'});
      if (!mounted) return;
      setState(() {
        _groups = List<Map<String, dynamic>>.from(g['data'] ?? []);
        _members = List<Map<String, dynamic>>.from(m['data'] ?? []);
      });
    } catch (_) {}
  }

  Future<void> _loadHistory() async {
    try {
      final res = await _api.get('/notifications/campaigns', requiresAuth: true);
      if (mounted && res['success'] == true) {
        setState(() =>
            _campaigns = List<Map<String, dynamic>>.from(res['data'] ?? []));
      }
    } catch (_) {}
  }

  Future<void> _send() async {
    if (_titleC.text.trim().isEmpty || _bodyC.text.trim().isEmpty) {
      showAppSnackBar(context, 'العنوان والنص مطلوبان', isError: true);
      return;
    }
    if (_target == 'groups' && _selectedGroups.isEmpty) {
      showAppSnackBar(context, 'اختر حلقة واحدة على الأقل', isError: true);
      return;
    }
    if (_target == 'custom' && _selectedUsers.isEmpty) {
      showAppSnackBar(context, 'اختر عضواً واحداً على الأقل', isError: true);
      return;
    }

    setState(() => _sending = true);
    try {
      final res = await _api.post('/notifications/campaign', {
        'title': _titleC.text.trim(),
        'body': _bodyC.text.trim(),
        'targetType': _target,
        if (_deepLink != null) 'deepLink': _deepLink,
        if (_target == 'groups') 'groupIds': _selectedGroups.toList(),
        if (_target == 'custom') 'userIds': _selectedUsers.toList(),
      }, requiresAuth: true);
      if (!mounted) return;
      if (res['success'] == true) {
        showAppSnackBar(context, res['message'] ?? 'تم الإرسال');
        _titleC.clear();
        _bodyC.clear();
        setState(() {
          _selectedGroups.clear();
          _selectedUsers.clear();
        });
        _loadHistory();
      } else {
        showAppSnackBar(context, res['message'] ?? 'حدث خطأ', isError: true);
      }
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الإرسال', isError: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('إشعارات الدار')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // تأليف الإشعار
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('إرسال إشعار',
                      style: TextStyle(
                          fontWeight: FontWeight.bold, fontSize: 16)),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _titleC,
                    decoration: const InputDecoration(labelText: 'العنوان'),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _bodyC,
                    maxLines: 3,
                    decoration: const InputDecoration(labelText: 'نص الرسالة'),
                  ),
                  const SizedBox(height: 12),
                  const Text('المستهدفون:',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 6),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'all', label: Text('الكل')),
                      ButtonSegment(value: 'groups', label: Text('حلقات')),
                      ButtonSegment(value: 'custom', label: Text('أفراد')),
                    ],
                    selected: {_target},
                    onSelectionChanged: (s) =>
                        setState(() => _target = s.first),
                  ),
                  const SizedBox(height: 8),
                  if (_target == 'groups') _buildGroupPicker(),
                  if (_target == 'custom') _buildMemberPicker(),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String?>(
                    value: _deepLink,
                    decoration:
                        const InputDecoration(labelText: 'رابط داخلي (اختياري)'),
                    items: _deepLinks
                        .map((d) => DropdownMenuItem(
                            value: d.$1, child: Text(d.$2)))
                        .toList(),
                    onChanged: (v) => setState(() => _deepLink = v),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: _sending ? null : _send,
                      icon: _sending
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.send),
                      label: const Text('إرسال'),
                    ),
                  ),
                ],
              ),
            ),
          ),

          const SizedBox(height: 8),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 4, vertical: 8),
            child: Text('أرشيف الإشعارات المرسلة',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          ),
          if (_campaigns.isEmpty)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: Text('لا إشعارات مرسلة بعد')),
            )
          else
            ..._campaigns.map(_buildHistoryTile),
        ],
      ),
    );
  }

  Widget _buildGroupPicker() {
    if (_groups.isEmpty) return const Text('لا توجد حلقات');
    return Column(
      children: _groups.map((g) {
        final id = (g['_id'] ?? '').toString();
        return CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          dense: true,
          title: Text(g['name'] ?? ''),
          value: _selectedGroups.contains(id),
          onChanged: (v) => setState(() {
            if (v == true) {
              _selectedGroups.add(id);
            } else {
              _selectedGroups.remove(id);
            }
          }),
        );
      }).toList(),
    );
  }

  Widget _buildMemberPicker() {
    if (_members.isEmpty) return const Text('لا يوجد أعضاء');
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 260),
      child: ListView(
        shrinkWrap: true,
        children: _members.map((u) {
          final id = (u['_id'] ?? '').toString();
          return CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: Text(u['name'] ?? ''),
            subtitle: Text(AppConstants.roleName(u['role']?.toString() ?? 'student')),
            value: _selectedUsers.contains(id),
            onChanged: (v) => setState(() {
              if (v == true) {
                _selectedUsers.add(id);
              } else {
                _selectedUsers.remove(id);
              }
            }),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildHistoryTile(Map<String, dynamic> c) {
    final targetType = c['targetType'];
    final targetLabel = {
      'all': 'الكل',
      'groups': 'حلقات محددة',
      'custom': 'أفراد محددون'
    }[targetType] ?? targetType;
    final dt = DateTime.tryParse('${c['createdAt'] ?? ''}')?.toLocal();
    final dateStr = dt != null
        ? '${dt.year}/${dt.month}/${dt.day} ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}'
        : '';
    return Card(
      child: ListTile(
        leading: const Icon(Icons.history, color: AppTheme.primaryColor),
        title: Text(c['title'] ?? '',
            style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Text(
          '${c['body'] ?? ''}\n$targetLabel • ${c['recipientCount'] ?? 0} مستلم'
          '${c['sentBy']?['name'] != null ? ' • ${c['sentBy']['name']}' : ''}'
          '${dateStr.isNotEmpty ? '\n$dateStr' : ''}',
          style: const TextStyle(fontSize: 12),
        ),
        isThreeLine: true,
      ),
    );
  }
}
