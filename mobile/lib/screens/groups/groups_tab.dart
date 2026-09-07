import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/group_provider.dart';
import '../../providers/member_provider.dart';
import '../../utils/image_helper.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/member_picker.dart';

/// تبويب/شاشة الحلقات
class GroupsTab extends StatefulWidget {
  const GroupsTab({super.key});

  @override
  State<GroupsTab> createState() => _GroupsTabState();
}

class _GroupsTabState extends State<GroupsTab> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<GroupProvider>().fetchGroups();
    });
  }

  Future<void> _showCreateGroupSheet() async {
    // جلب المشايخ أولاً (المعلّمون + المشرفون + مدير الدار يمكن أن يكونوا شيوخاً)
    final memberProvider = context.read<MemberProvider>();
    await memberProvider.fetchMembers(role: 'teacher,admin,super_admin');
    if (!mounted) return;

    final teachers = memberProvider.sheikhCandidates;
    if (teachers.isEmpty) {
      showAppSnackBar(
        context,
        'أضف شيخاً أولاً قبل إنشاء حلقة',
        isError: true,
      );
      return;
    }

    final nameController = TextEditingController();
    String? teacherId = teachers.first.id;

    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (sheetContext) => Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.of(sheetContext).viewInsets.bottom,
        ),
        child: StatefulBuilder(
          builder: (context, setSheetState) => Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'إنشاء حلقة جديدة',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: nameController,
                  decoration: const InputDecoration(
                    labelText: 'اسم الحلقة',
                    hintText: 'مثال: حلقة الفجر',
                    prefixIcon: Icon(Icons.groups_outlined),
                  ),
                ),
                const SizedBox(height: 16),
                MemberPickerField(
                  label: 'الشيخ المسؤول',
                  icon: Icons.person_outline,
                  pickerTitle: 'اختر الشيخ',
                  value: () {
                    for (final t in teachers) {
                      if (t.id == teacherId) {
                        return PickerItem(
                            id: t.id,
                            name: t.name,
                            subtitle: t.roleArabic,
                            avatar: t.avatar);
                      }
                    }
                    return null;
                  }(),
                  items: teachers
                      .map((t) => PickerItem(
                            id: t.id,
                            name: t.name,
                            subtitle: t.roleArabic,
                            avatar: t.avatar,
                          ))
                      .toList(),
                  onChanged: (picked) =>
                      setSheetState(() => teacherId = picked.id),
                ),
                const SizedBox(height: 20),
                ElevatedButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Padding(
                    padding: EdgeInsets.all(12),
                    child: Text('إنشاء', style: TextStyle(fontSize: 16)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (confirmed != true || !mounted) return;
    if (nameController.text.trim().isEmpty || teacherId == null) {
      showAppSnackBar(context, 'أدخل اسم الحلقة', isError: true);
      return;
    }

    final provider = context.read<GroupProvider>();
    final success = await provider.createGroup(
      name: nameController.text.trim(),
      teacherId: teacherId!,
    );

    if (!mounted) return;
    showAppSnackBar(
      context,
      success ? 'تم إنشاء الحلقة' : provider.error ?? 'حدث خطأ',
      isError: !success,
    );
  }

  /// صورة الحلقة كـ ImageProvider (Data URI أو رابط)
  ImageProvider? _groupImage(String? image) {
    if (image == null || image.isEmpty) return null;
    if (image.startsWith('http')) return NetworkImage(image);
    final bytes = ImageHelper.decode(image);
    return bytes == null ? null : MemoryImage(bytes);
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canManage = auth.user?.canManage == true;

    return Scaffold(
      body: Consumer<GroupProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading && provider.groups.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }

          if (provider.groups.isEmpty) {
            return EmptyState(
              icon: Icons.groups_outlined,
              message: 'لا توجد حلقات بعد',
              action: canManage
                  ? ElevatedButton.icon(
                      onPressed: _showCreateGroupSheet,
                      icon: const Icon(Icons.add),
                      label: const Text('إنشاء حلقة'),
                    )
                  : null,
            );
          }

          return RefreshIndicator(
            onRefresh: () => provider.fetchGroups(),
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.only(top: 8, bottom: 88),
              itemCount: provider.groups.length,
              itemBuilder: (context, index) {
                final group = provider.groups[index];
                return Card(
                  margin:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: AppTheme.accentColor.withOpacity(0.1),
                      backgroundImage: _groupImage(group.image),
                      child: group.image == null
                          ? const Icon(Icons.groups,
                              color: AppTheme.accentColor)
                          : null,
                    ),
                    title: Text(group.name,
                        style:
                            const TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: Text(
                        'الشيخ ${group.teacherName} • ${group.studentsCount} طالب'),
                    trailing: const Icon(Icons.chevron_left),
                    onTap: () => context.push('/groups/${group.id}'),
                  ),
                );
              },
            ),
          );
        },
      ),
      floatingActionButton: canManage
          ? FloatingActionButton.extended(
              onPressed: _showCreateGroupSheet,
              icon: const Icon(Icons.add),
              label: const Text('حلقة جديدة'),
            )
          : null,
    );
  }
}
