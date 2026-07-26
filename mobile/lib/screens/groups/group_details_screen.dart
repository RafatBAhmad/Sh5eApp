import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/group_provider.dart';
import '../../providers/member_provider.dart';
import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تفاصيل الحلقة: الطلاب + إسناد طلاب + الانتقال لتسجيل الحضور
class GroupDetailsScreen extends StatefulWidget {
  final String groupId;

  const GroupDetailsScreen({super.key, required this.groupId});

  @override
  State<GroupDetailsScreen> createState() => _GroupDetailsScreenState();
}

class _GroupDetailsScreenState extends State<GroupDetailsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<GroupProvider>().fetchGroupDetails(widget.groupId);
    });
  }

  /// إلغاء لقاء الحلقة في تاريخ محدد → إشعار طلاب الحلقة
  Future<void> _cancelSession() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: now.subtract(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 90)),
    );
    if (date == null || !mounted) return;

    final noteC = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('إلغاء لقاء ${date.year}/${date.month}/${date.day}'),
        content: TextField(
          controller: noteC,
          maxLines: 2,
          decoration: const InputDecoration(
              labelText: 'سبب/ملاحظة (اختياري)',
              hintText: 'سيصل إشعار لطلاب الحلقة'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('تراجع')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('إلغاء اللقاء')),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    try {
      final res = await ApiService().post(
        '/groups/${widget.groupId}/cancel',
        {
          'date': date.toIso8601String(),
          'note': noteC.text.trim(),
        },
        requiresAuth: true,
      );
      if (!mounted) return;
      showAppSnackBar(context, res['message'] ?? 'تم إلغاء اللقاء',
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر إلغاء اللقاء', isError: true);
    }
  }

  Future<void> _assignStudents() async {
    final memberProvider = context.read<MemberProvider>();
    await memberProvider.fetchMembers(role: 'student');
    if (!mounted) return;

    final group = context.read<GroupProvider>().selectedGroup;
    final currentIds = group?.students.map((s) => s.id).toSet() ?? {};
    final candidates = memberProvider.students
        .where((s) => !currentIds.contains(s.id))
        .toList();

    if (candidates.isEmpty) {
      showAppSnackBar(context, 'لا يوجد طلاب متاحون للإسناد', isError: true);
      return;
    }

    final selected = <String>{};
    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, setSheetState) => DraggableScrollableSheet(
          initialChildSize: 0.7,
          expand: false,
          builder: (context, scrollController) => Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  'إسناد طلاب للحلقة (${selected.length})',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                ),
              ),
              Expanded(
                child: ListView.builder(
                  controller: scrollController,
                  itemCount: candidates.length,
                  itemBuilder: (context, index) {
                    final student = candidates[index];
                    final isSelected = selected.contains(student.id);
                    return CheckboxListTile(
                      value: isSelected,
                      title: Text(student.name),
                      subtitle: student.groupName != null
                          ? Text('حالياً في: ${student.groupName}')
                          : null,
                      onChanged: (value) {
                        setSheetState(() {
                          if (value == true) {
                            selected.add(student.id);
                          } else {
                            selected.remove(student.id);
                          }
                        });
                      },
                    );
                  },
                ),
              ),
              SafeArea(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: selected.isEmpty
                          ? null
                          : () => Navigator.pop(sheetContext, true),
                      child: const Text('إسناد'),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (confirmed != true || selected.isEmpty || !mounted) return;

    final provider = context.read<GroupProvider>();
    final success =
        await provider.assignStudents(widget.groupId, selected.toList());

    if (!mounted) return;
    showAppSnackBar(
      context,
      success ? 'تم إسناد الطلاب' : provider.error ?? 'حدث خطأ',
      isError: !success,
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canManage = auth.user?.canManage == true;
    final isTeacherOrAdmin = canManage || auth.user?.isTeacher == true;

    return Scaffold(
      appBar: AppBar(
        title: const Text('تفاصيل الحلقة'),
        actions: [
          if (isTeacherOrAdmin)
            IconButton(
              tooltip: 'إلغاء لقاء',
              icon: const Icon(Icons.event_busy_outlined),
              onPressed: _cancelSession,
            ),
          if (isTeacherOrAdmin)
            Consumer<GroupProvider>(
              builder: (context, provider, child) {
                final group = provider.selectedGroup;
                if (group == null) return const SizedBox.shrink();
                return IconButton(
                  tooltip: 'تسجيل الحضور',
                  icon: const Icon(Icons.fact_check_outlined),
                  onPressed: () => context.push(
                      '/groups/${widget.groupId}/attendance?name=${Uri.encodeComponent(group.name)}'),
                );
              },
            ),
        ],
      ),
      body: Consumer<GroupProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading) {
            return const Center(child: CircularProgressIndicator());
          }

          final group = provider.selectedGroup;
          if (group == null) {
            return ErrorRetry(
              message: provider.error ?? 'تعذر تحميل الحلقة',
              onRetry: () => provider.fetchGroupDetails(widget.groupId),
            );
          }

          return RefreshIndicator(
            onRefresh: () => provider.fetchGroupDetails(widget.groupId),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(12),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          group.name,
                          style: Theme.of(context)
                              .textTheme
                              .titleLarge
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 4),
                        Text('الشيخ: ${group.teacherName}'),
                        Text(
                            'الطلاب: ${group.studentsCount} / ${group.maxStudents}'),
                        if (group.description != null &&
                            group.description!.isNotEmpty)
                          Text(group.description!),
                        if (group.schedule.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            children: group.schedule
                                .map((s) => Chip(
                                      label: Text(
                                        '${s.dayArabic}${s.startTime != null ? ' ${s.startTime}' : ''}',
                                        style: const TextStyle(fontSize: 12),
                                      ),
                                    ))
                                .toList(),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'الطلاب',
                      style: Theme.of(context)
                          .textTheme
                          .titleMedium
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    if (canManage)
                      TextButton.icon(
                        onPressed: _assignStudents,
                        icon: const Icon(Icons.person_add_alt, size: 20),
                        label: const Text('إسناد طلاب'),
                      ),
                  ],
                ),
                if (group.students.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: Text('لا يوجد طلاب في الحلقة')),
                  )
                else
                  ...group.students.map(
                    (student) => Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor:
                              AppTheme.primaryColor.withOpacity(0.1),
                          child: Text(
                            student.name.isNotEmpty
                                ? student.name.substring(0, 1)
                                : '؟',
                            style: const TextStyle(
                                color: AppTheme.primaryColor),
                          ),
                        ),
                        title: Text(student.name),
                        trailing: canManage
                            ? IconButton(
                                tooltip: 'إخراج من الحلقة',
                                icon: const Icon(
                                    Icons.person_remove_outlined,
                                    color: Colors.red),
                                onPressed: () async {
                                  final confirmed = await showConfirmDialog(
                                    context,
                                    title: 'إخراج طالب',
                                    message:
                                        'إخراج ${student.name} من الحلقة؟',
                                    confirmText: 'إخراج',
                                    isDestructive: true,
                                  );
                                  if (!confirmed || !mounted) return;
                                  await provider.removeStudent(
                                      widget.groupId, student.id);
                                },
                              )
                            : null,
                        onTap: () => context.push(
                            '/reports/student/${student.id}?name=${Uri.encodeComponent(student.name)}'),
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}
