import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../providers/group_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة تسجيل حضور حلقة ليوم معيّن
class AttendanceScreen extends StatefulWidget {
  final String groupId;
  final String groupName;

  const AttendanceScreen({
    super.key,
    required this.groupId,
    required this.groupName,
  });

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  DateTime _date = DateTime.now();
  bool _loading = true;
  bool _saving = false;

  // studentId -> {student, status}
  List<Map<String, dynamic>> _sheet = [];

  static const _statuses = [
    ('present', 'حاضر', Colors.green),
    ('absent', 'غائب', Colors.red),
    ('late', 'متأخر', Colors.orange),
    ('excused', 'مستأذن', Colors.blueGrey),
  ];

  @override
  void initState() {
    super.initState();
    _loadSheet();
  }

  Future<void> _loadSheet() async {
    setState(() => _loading = true);

    final data = await context
        .read<GroupProvider>()
        .fetchAttendanceSheet(widget.groupId, _date);

    if (!mounted) return;
    setState(() {
      _sheet = data != null
          ? List<Map<String, dynamic>>.from(data['students'] ?? [])
          : [];
      _loading = false;
    });
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime.now().subtract(const Duration(days: 90)),
      lastDate: DateTime.now(),
    );
    if (picked != null) {
      setState(() => _date = picked);
      _loadSheet();
    }
  }

  void _markAll(String status) {
    setState(() {
      for (final entry in _sheet) {
        entry['status'] = status;
      }
    });
  }

  Future<void> _save() async {
    final records = _sheet
        .where((entry) => entry['status'] != null)
        .map((entry) => {
              'studentId': entry['student']['_id'],
              'status': entry['status'],
              if (entry['rating'] != null) 'rating': entry['rating'],
            })
        .toList();

    if (records.isEmpty) {
      showAppSnackBar(context, 'حدد حالة الحضور للطلاب أولاً', isError: true);
      return;
    }

    setState(() => _saving = true);

    final provider = context.read<GroupProvider>();
    final success = await provider.markAttendance(
      groupId: widget.groupId,
      date: _date,
      records: records,
    );

    if (!mounted) return;
    setState(() => _saving = false);

    if (success) {
      showAppSnackBar(context, 'تم حفظ الحضور بنجاح');
      context.pop();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('حضور ${widget.groupName}'),
        actions: [
          IconButton(
            tooltip: 'تغيير التاريخ',
            icon: const Icon(Icons.calendar_today_outlined),
            onPressed: _pickDate,
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                // شريط التاريخ + تحديد الكل
                Container(
                  color: AppTheme.primaryColor.withOpacity(0.06),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  child: Row(
                    children: [
                      Text(
                        intl.DateFormat('yyyy/MM/dd').format(_date),
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      const Spacer(),
                      TextButton(
                        onPressed: () => _markAll('present'),
                        child: const Text('الكل حاضر'),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _sheet.isEmpty
                      ? const EmptyState(
                          icon: Icons.groups_outlined,
                          message: 'لا يوجد طلاب في هذه الحلقة',
                        )
                      : ListView.builder(
                          padding: const EdgeInsets.only(bottom: 88),
                          itemCount: _sheet.length,
                          itemBuilder: (context, index) {
                            final entry = _sheet[index];
                            final student = entry['student'];
                            final status = entry['status'];

                            return Card(
                              margin: const EdgeInsets.symmetric(
                                  horizontal: 12, vertical: 4),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 12, vertical: 8),
                                child: Column(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        AppAvatar(
                                          name: '${student['name'] ?? ''}',
                                          imageData: student['avatar'],
                                          radius: 16,
                                          viewable: true,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            student['name'] ?? '',
                                            style: const TextStyle(
                                                fontWeight: FontWeight.w600),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 8,
                                      children: _statuses.map((s) {
                                        final selected = status == s.$1;
                                        return ChoiceChip(
                                          label: Text(s.$2),
                                          selected: selected,
                                          selectedColor:
                                              s.$3.withOpacity(0.2),
                                          labelStyle: TextStyle(
                                            color: selected ? s.$3 : null,
                                            fontSize: 13,
                                          ),
                                          onSelected: (_) {
                                            setState(() =>
                                                entry['status'] = s.$1);
                                          },
                                        );
                                      }).toList(),
                                    ),
                                    // تقييم الشيخ للطالب في هذه الجلسة —
                                    // يراه كل أعضاء الحلقة بجانب الاسم
                                    Row(
                                      children: [
                                        const Text('التقييم:',
                                            style: TextStyle(fontSize: 12)),
                                        ...List.generate(5, (i) {
                                          final value = i + 1;
                                          final filled =
                                              (entry['rating'] ?? 0) >= value;
                                          return IconButton(
                                            visualDensity:
                                                VisualDensity.compact,
                                            padding: EdgeInsets.zero,
                                            constraints: const BoxConstraints(
                                                minWidth: 34, minHeight: 34),
                                            icon: Icon(
                                              filled
                                                  ? Icons.star
                                                  : Icons.star_border,
                                              color: Colors.amber[700],
                                              size: 22,
                                            ),
                                            onPressed: () => setState(() {
                                              // الضغط على النجمة نفسها يمسح
                                              entry['rating'] =
                                                  entry['rating'] == value
                                                      ? null
                                                      : value;
                                            }),
                                          );
                                        }),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: ElevatedButton(
            onPressed: _saving || _loading ? null : _save,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: _saving
                  ? const SizedBox(
                      height: 24,
                      width: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        valueColor:
                            AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : const Text('حفظ الحضور', style: TextStyle(fontSize: 16)),
            ),
          ),
        ),
      ),
    );
  }
}
