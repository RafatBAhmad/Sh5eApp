import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/user_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/group_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/report_provider.dart';
import '../../services/chat_service.dart';
import '../../utils/arabic_search.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../utils/whatsapp.dart';
import '../../widgets/common.dart';

/// شاشة إدارة أعضاء الدار
class MembersScreen extends StatefulWidget {
  const MembersScreen({super.key});

  @override
  State<MembersScreen> createState() => _MembersScreenState();
}

class _MembersScreenState extends State<MembersScreen> {
  String? _roleFilter;
  String _search = '';
  final _searchC = TextEditingController();

  @override
  void dispose() {
    _searchC.dispose();
    super.dispose();
  }

  /// تصفية لحظية بالاسم أو رقم الهاتف أو الدور (عربي/إنجليزي)
  List<User> _filterMembers(List<User> members) {
    final q = _search.trim().toLowerCase();
    if (q.isEmpty) return members;
    return members.where((m) {
      // البحث بالاسم متسامح مع صور الهمزة والتاء المربوطة والتشكيل
      return arabicMatches(m.name, q) ||
          m.phoneNumber.toLowerCase().contains(q) ||
          m.roleArabic.contains(q) ||
          m.role.toLowerCase().contains(q);
    }).toList();
  }

  static const _filters = [
    (null, 'الكل'),
    ('student', 'الطلاب'),
    ('teacher', 'المشايخ'),
    ('admin', 'المشرفون'),
    ('parent', 'أولياء الأمور'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<MemberProvider>().fetchMembers();
    });
  }

  Future<void> _showAddMemberSheet() async {
    final result = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      builder: (context) => const _AddMemberSheet(),
    );
    if (result == null || !mounted) return;

    final provider = context.read<MemberProvider>();
    final success = await provider.addMember(
      name: result['name']!,
      phoneNumber: result['phoneNumber']!,
      role: result['role']!,
    );

    if (!mounted) return;
    if (success) {
      showAppSnackBar(context, 'تمت إضافة العضو، يمكنه الدخول برقم هاتفه');
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  /// تسجيل الأجزاء التي حفظها الطالب قبل انضمامه للتطبيق.
  /// الدار تعمل على أرض الواقع قبل التطبيق، فرصيد الطالب لا تسميعات له هنا.
  Future<void> _editPriorMemorization(User member) async {
    final provider = context.read<MemberProvider>();
    final current = <int>{...(member.priorParts ?? const <int>[])};
    final noteC = TextEditingController(text: member.priorNote ?? '');

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, setSheetState) => Padding(
          padding: EdgeInsets.only(
              bottom: MediaQuery.of(sheetContext).viewInsets.bottom),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('المحفوظ السابق — ${member.name}',
                    textAlign: TextAlign.center,
                    style: Theme.of(context)
                        .textTheme
                        .titleLarge
                        ?.copyWith(fontWeight: FontWeight.bold)),
                const SizedBox(height: 6),
                Text(
                  'اختر الأجزاء التي حفظها قبل الانضمام. تُحتسب ضمن نسبة '
                  'حفظه وتُميَّز عن الأجزاء المسمَّعة داخل التطبيق.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                ),
                const SizedBox(height: 14),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: List.generate(30, (i) {
                    final part = i + 1;
                    final selected = current.contains(part);
                    return FilterChip(
                      label: Text('$part'),
                      selected: selected,
                      onSelected: (v) => setSheetState(() {
                        if (v) {
                          current.add(part);
                        } else {
                          current.remove(part);
                        }
                      }),
                      selectedColor:
                          AppTheme.primaryColor.withValues(alpha: 0.18),
                      checkmarkColor: AppTheme.primaryColor,
                    );
                  }),
                ),
                const SizedBox(height: 10),
                Text('المحدَّد: ${current.length} جزءاً',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 10),
                TextField(
                  controller: noteC,
                  maxLength: 300,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظة (اختياري)',
                    hintText: 'مثال: حفظ في دار سابقة، مُتقن',
                  ),
                ),
                Row(
                  children: [
                    Expanded(
                      child: TextButton(
                        onPressed: () =>
                            setSheetState(() => current.clear()),
                        child: const Text('مسح الكل'),
                      ),
                    ),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => Navigator.pop(sheetContext, true),
                        child: const Text('حفظ'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );

    noteC.dispose();
    if (saved != true || !mounted) return;

    final err = await provider.setPriorMemorization(
      member.id,
      current.toList()..sort(),
      note: noteC.text.trim(),
    );
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم حفظ المحفوظ السابق', isError: err != null);
  }

  Future<void> _showMemberActions(User member) async {
    final auth = context.read<AuthProvider>();
    final isSuperAdmin = auth.user?.role == 'super_admin';
    final canManage = isSuperAdmin || auth.user?.role == 'admin';
    // الشيخ والمشرف والمدير يسجّلون السلوك
    final canRecordBehavior = canManage || auth.user?.role == 'teacher';

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => _GlassSheet(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const CircleAvatar(child: Icon(Icons.person)),
              title: Text(member.name),
              subtitle: Text('${member.roleArabic} • ${member.phoneNumber}'),
            ),
            const Divider(height: 1),
            // تعديل اسم العضو — لمدير الدار والمشرف (والمشرف لا يمسّ المدير)
            if (canManage &&
                !(member.role == 'super_admin' &&
                    auth.user?.role != 'super_admin'))
              ListTile(
                leading: const Icon(Icons.drive_file_rename_outline,
                    color: AppTheme.primaryColor),
                title: const Text('تعديل الاسم'),
                subtitle: Text(member.name,
                    style: const TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _renameMember(member);
                },
              ),
            // محادثة خاصة مع العضو (لا تظهر للمستخدم مع نفسه)
            if (member.id != auth.user?.id)
              ListTile(
                leading: const Icon(Icons.chat_bubble_outline,
                    color: AppTheme.primaryColor),
                title: const Text('محادثة خاصة'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _openPrivateChat(member);
                },
              ),
            ListTile(
              leading: const Icon(Icons.bar_chart_outlined),
              title: Text(member.role == 'parent'
                  ? 'تقرير تقدم الأبناء'
                  : 'تقرير التقدم'),
              onTap: () {
                Navigator.pop(sheetContext);
                _openProgressReport(member);
              },
            ),
            // المحفوظ قبل الانضمام للتطبيق — للدور القائمة قبل استخدامه
            if (member.role == 'student' && canRecordBehavior)
              ListTile(
                leading: const Icon(Icons.history_edu_outlined,
                    color: AppTheme.secondaryColor),
                title: const Text('المحفوظ السابق'),
                subtitle: const Text(
                    'أجزاء حفظها قبل الانضمام للتطبيق',
                    style: TextStyle(fontSize: 11)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _editPriorMemorization(member);
                },
              ),
            // الخطة الدراسية للطالب (عرض + تخصيص خطة فردية)
            if (member.role == 'student')
              ListTile(
                leading: const Icon(Icons.assignment_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('الخطة الدراسية'),
                subtitle: const Text('الخطة الحالية + تخصيص خطة فردية',
                    style: TextStyle(fontSize: 11)),
                onTap: () {
                  Navigator.pop(sheetContext);
                  context.push(
                      '/student-plan/${member.id}?name=${Uri.encodeComponent(member.name)}');
                },
              ),
            if (member.role != 'super_admin')
              ListTile(
                leading: const Icon(Icons.swap_horiz_outlined),
                title: const Text('تغيير الدور'),
                onTap: () async {
                  Navigator.pop(sheetContext);
                  final roles = isSuperAdmin
                      ? ['admin', 'teacher', 'student', 'parent']
                      : ['teacher', 'student', 'parent'];
                  final newRole = await showDialog<String>(
                    context: context,
                    builder: (context) => SimpleDialog(
                      title: Text('تغيير دور ${member.name}'),
                      children: roles
                          .map((role) => SimpleDialogOption(
                                onPressed: () =>
                                    Navigator.pop(context, role),
                                child: Text(AppConstants.roleName(role)),
                              ))
                          .toList(),
                    ),
                  );
                  if (newRole == null || !mounted) return;
                  final provider = context.read<MemberProvider>();
                  final success =
                      await provider.changeRole(member.id, newRole);
                  if (!mounted) return;
                  showAppSnackBar(
                    context,
                    success
                        ? 'تم تغيير الدور'
                        : provider.error ?? 'حدث خطأ',
                    isError: !success,
                  );
                },
              ),
            // تسجيل ملاحظة سلوك للطالب (الشيخ/المشرف/المدير)
            if (member.role == 'student' && canRecordBehavior)
              ListTile(
                leading: const Icon(Icons.emoji_events_outlined,
                    color: Colors.amber),
                title: const Text('تسجيل سلوك'),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _recordBehavior(member);
                },
              ),
            // المستحقات المالية والتجميد (المشرف والمدير فقط)
            if (member.role == 'student' && canManage)
              ListTile(
                leading: Icon(
                    member.accountFrozen
                        ? Icons.lock_outline
                        : Icons.account_balance_wallet_outlined,
                    color: member.accountFrozen ? Colors.red : Colors.orange),
                title: const Text('المستحقات والتجميد'),
                subtitle: member.duesAmount > 0 || member.accountFrozen
                    ? Text(
                        '${member.duesAmount > 0 ? 'مستحق: ${member.duesAmount}' : ''}'
                        '${member.accountFrozen ? ' • مجمّد' : ''}')
                    : null,
                onTap: () {
                  Navigator.pop(sheetContext);
                  _manageDues(member);
                },
              ),
            // حلقات العضو — الطالب قد يكون في أكثر من حلقة، والشيخ قد
            // ينتسب طالباً لحلقة غيره
            if (canManage &&
                (member.role == 'student' || member.role == 'teacher'))
              ListTile(
                leading: const Icon(Icons.groups_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('حلقاته'),
                subtitle: Text(
                  member.groupIds.isEmpty
                      ? 'بلا حلقة'
                      : '${member.groupIds.length} حلقة',
                ),
                onTap: () {
                  Navigator.pop(sheetContext);
                  _editGroups(member);
                },
              ),
            // ربط ولي أمر — لأي عضو، فالمشرف أو الشيخ قد يكون ولي أمر ابنه
            if (member.role == 'student' && canManage)
              ListTile(
                leading: const Icon(Icons.family_restroom),
                title: Text(member.parentId != null
                    ? 'تغيير ولي الأمر'
                    : 'تعيين ولي أمر'),
                subtitle: member.parentName != null
                    ? Text(member.parentName!)
                    : null,
                trailing: member.parentId != null
                    ? IconButton(
                        icon: const Icon(Icons.link_off, color: Colors.red),
                        tooltip: 'إزالة الربط',
                        onPressed: () async {
                          Navigator.pop(sheetContext);
                          final provider = context.read<MemberProvider>();
                          final success =
                              await provider.setParent(member.id, null);
                          if (!mounted) return;
                          showAppSnackBar(
                            context,
                            success
                                ? 'تمت إزالة ربط ولي الأمر'
                                : provider.error ?? 'حدث خطأ',
                            isError: !success,
                          );
                        },
                      )
                    : null,
                onTap: () {
                  Navigator.pop(sheetContext);
                  _assignParent(member);
                },
              ),
            if (member.role != 'super_admin')
              ListTile(
                leading:
                    const Icon(Icons.person_remove_outlined, color: Colors.red),
                title: const Text('إزالة من الدار',
                    style: TextStyle(color: Colors.red)),
                onTap: () async {
                  Navigator.pop(sheetContext);
                  final confirmed = await showConfirmDialog(
                    context,
                    title: 'إزالة عضو',
                    message: 'هل أنت متأكد من إزالة ${member.name} من الدار؟',
                    confirmText: 'إزالة',
                    isDestructive: true,
                  );
                  if (!confirmed || !mounted) return;
                  final provider = context.read<MemberProvider>();
                  final success = await provider.removeMember(member.id);
                  if (!mounted) return;
                  showAppSnackBar(
                    context,
                    success ? 'تمت الإزالة' : provider.error ?? 'حدث خطأ',
                    isError: !success,
                  );
                },
              ),
          ],
        ),
      ),
    );
  }

  /// فتح محادثة خاصة مع العضو (تُنشأ إن لم تكن موجودة)
  Future<void> _openPrivateChat(User member) async {
    final chat = ChatService.instance;
    // قد لا تكون الخدمة مهيّأة إن لم يفتح المستخدم شاشة المحادثات بعد
    if (!chat.isReady) {
      final ok = await chat.init();
      if (!mounted) return;
      if (!ok) {
        showAppSnackBar(
            context, chat.initError ?? 'خدمة المحادثات غير مُهيّأة',
            isError: true);
        return;
      }
    }
    try {
      final chatId = await chat.openPrivate(member.id, member.name);
      if (!mounted) return;
      context.push('/chat/$chatId');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر فتح المحادثة: $e', isError: true);
      }
    }
  }

  /// فتح تقرير التقدم. إن كان العضو وليّ أمر نحلّه إلى أبنائه:
  /// ابن واحد → نفتح تقريره مباشرة، عدّة أبناء → شاشة اختيار.
  Future<void> _openProgressReport(User member) async {
    // من له تقرير حفظ: الطالب، ومن انتسب لحلقة ولو كان شيخاً أو مشرفاً
    final isLearner = member.role == 'student' || member.groupIds.isNotEmpty;
    final hasChildren = member.children.isNotEmpty || member.role == 'parent';

    if (isLearner && !hasChildren) {
      context.push(
          '/reports/student/${member.id}?name=${Uri.encodeComponent(member.name)}');
      return;
    }

    if (!isLearner && !hasChildren) {
      // مدير الدار أو المشرف أو الشيخ غير المنتسب لحلقة: لا حفظ له يُقاس
      showAppSnackBar(
        context,
        'لا يوجد تقرير حفظ لهذا العضو — ليس منتسباً لحلقة ولا مرتبطاً بأبناء',
        isError: true,
      );
      return;
    }

    // منتسب لحلقة وله أبناء معاً: يختار أيّ التقريرين
    if (isLearner && hasChildren) {
      final choice = await showModalBottomSheet<String>(
        context: context,
        builder: (ctx) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.person_outline,
                    color: AppTheme.primaryColor),
                title: Text('تقرير ${member.name}'),
                subtitle: const Text('حفظه هو في حلقته'),
                onTap: () => Navigator.pop(ctx, 'self'),
              ),
              ListTile(
                leading: const Icon(Icons.family_restroom,
                    color: AppTheme.secondaryColor),
                title: const Text('تقارير الأبناء'),
                onTap: () => Navigator.pop(ctx, 'children'),
              ),
            ],
          ),
        ),
      );
      if (choice == null || !mounted) return;
      if (choice == 'self') {
        context.push(
            '/reports/student/${member.id}?name=${Uri.encodeComponent(member.name)}');
        return;
      }
    }

    // ولي أمر — نجلب أبناءه
    final report = context.read<ReportProvider>();
    final children = await report.fetchChildren(member.id);
    if (!mounted) return;

    if (children.isEmpty) {
      showAppSnackBar(context, 'لا يوجد أبناء مرتبطون بهذا الحساب', isError: true);
      return;
    }

    if (children.length == 1) {
      final c = children.first;
      context.push(
          '/reports/student/${c['id']}?name=${Uri.encodeComponent(c['name'] ?? '')}');
      return;
    }

    // عدّة أبناء — قائمة اختيار
    final selected = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _GlassSheet(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('اختر الابن لعرض تقريره',
                  style:
                      TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            const Divider(height: 1),
            ...children.map((c) => ListTile(
                  leading: CircleAvatar(
                    child: Text((c['name'] as String?)?.isNotEmpty == true
                        ? (c['name'] as String)[0]
                        : '؟'),
                  ),
                  title: Text(c['name'] ?? ''),
                  subtitle: c['phoneNumber'] != null
                      ? Text(c['phoneNumber'])
                      : null,
                  trailing: const Icon(Icons.chevron_left),
                  onTap: () => Navigator.pop(context, c),
                )),
          ],
        ),
      ),
    );

    if (selected == null || !mounted) return;
    context.push(
        '/reports/student/${selected['id']}?name=${Uri.encodeComponent(selected['name'] ?? '')}');
  }

  /// إدارة المستحقات المالية وتجميد/فك تجميد حساب الطالب
  Future<void> _manageDues(User student) async {
    final amountC =
        TextEditingController(text: student.duesAmount > 0 ? '${student.duesAmount}' : '');
    final noteC = TextEditingController(text: student.duesNote);
    bool frozen = student.accountFrozen;

    final result = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text('مستحقات ${student.name}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: amountC,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: 'المبلغ المستحق'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: noteC,
                  maxLines: 2,
                  decoration:
                      const InputDecoration(labelText: 'ملاحظة (اختياري)'),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('تجميد الحساب'),
                  subtitle: const Text('يقيّد صلاحيات الطالب حتى فك التجميد',
                      style: TextStyle(fontSize: 12)),
                  value: frozen,
                  onChanged: (v) => setLocal(() => frozen = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('حفظ')),
          ],
        ),
      ),
    );

    if (result != true || !mounted) return;
    final provider = context.read<MemberProvider>();
    final ok = await provider.setDues(
      student.id,
      amount: double.tryParse(amountC.text.trim()) ?? 0,
      frozen: frozen,
      note: noteC.text.trim(),
    );
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم تحديث المستحقات' : (provider.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  /// تسجيل ملاحظة سلوك لطالب: تصنيف + ملاحظة اختيارية
  Future<void> _recordBehavior(User student) async {
    final noteController = TextEditingController();
    String category = 'excellent';

    const categories = [
      ('excellent', 'سلوك ممتاز', Icons.star, Colors.green),
      ('good', 'سلوك جيد', Icons.thumb_up_alt_outlined, Colors.teal),
      ('warning', 'تنبيه', Icons.warning_amber_outlined, Colors.orange),
      ('violation', 'مخالفة', Icons.report_gmailerrorred_outlined, Colors.red),
    ];

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text('تسجيل سلوك لـ ${student.name}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ...categories.map((c) => RadioListTile<String>(
                      contentPadding: EdgeInsets.zero,
                      value: c.$1,
                      groupValue: category,
                      onChanged: (v) => setLocal(() => category = v!),
                      secondary: Icon(c.$3, color: c.$4),
                      title: Text(c.$2),
                    )),
                const SizedBox(height: 8),
                TextField(
                  controller: noteController,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظة (اختياري)',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('تسجيل')),
          ],
        ),
      ),
    );

    if (confirmed != true || !mounted) return;
    final provider = context.read<ReportProvider>();
    final ok = await provider.addBehavior(
      studentId: student.id,
      category: category,
      note: noteController.text.trim(),
    );
    if (!mounted) return;
    showAppSnackBar(
      context,
      ok ? 'تم تسجيل الملاحظة' : (provider.error ?? 'حدث خطأ'),
      isError: !ok,
    );
  }

  /// تعديل اسم عضو في الدار (لمدير الدار والمشرف)
  Future<void> _renameMember(User member) async {
    final controller = TextEditingController(text: member.name);
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل اسم العضو'),
        content: TextField(
          controller: controller,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          maxLength: 60,
          decoration: const InputDecoration(
            labelText: 'الاسم',
            hintText: 'الاسم كما يظهر في الدار',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('تراجع'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, controller.text.trim()),
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || name == member.name || !mounted) return;

    final provider = context.read<MemberProvider>();
    final err = await provider.renameMember(member.id, name);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تعديل الاسم', isError: err != null);
  }

  /// ضبط حلقات العضو — يجوز أن ينتسب لأكثر من حلقة، والشيخ قد يكون
  /// طالباً في حلقة غير حلقته
  Future<void> _editGroups(User member) async {
    final groupProvider = context.read<GroupProvider>();
    if (groupProvider.groups.isEmpty) await groupProvider.fetchGroups();
    if (!mounted) return;

    final all = groupProvider.groups
        .where((g) => !(member.role == 'teacher' && g.teacherId == member.id))
        .toList();
    if (all.isEmpty) {
      showAppSnackBar(context, 'لا توجد حلقات في الدار بعد', isError: true);
      return;
    }

    final selected = member.groupIds.toSet();
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  children: [
                    Text('حلقات ${member.name}',
                        style: Theme.of(ctx)
                            .textTheme
                            .titleLarge
                            ?.copyWith(fontWeight: FontWeight.bold)),
                    const SizedBox(height: 4),
                    Text(
                      member.role == 'teacher'
                          ? 'حلقات ينتسب إليها طالباً — لا حلقته التي يشرف عليها'
                          : 'يجوز أن ينتسب الطالب لأكثر من حلقة',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  children: all
                      .map((g) => CheckboxListTile(
                            title: Text(g.name),
                            subtitle: Text('الشيخ ${g.teacherName}',
                                style: const TextStyle(fontSize: 12)),
                            value: selected.contains(g.id),
                            onChanged: (v) => setSheet(() {
                              if (v == true) {
                                selected.add(g.id);
                              } else {
                                selected.remove(g.id);
                              }
                            }),
                          ))
                      .toList(),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: () => Navigator.pop(sheetContext, true),
                    child: const Padding(
                      padding: EdgeInsets.all(10),
                      child: Text('حفظ'),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (saved != true || !mounted) return;
    final provider = context.read<MemberProvider>();
    final err = await provider.setGroups(member.id, selected.toList());
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تحديث حلقات العضو', isError: err != null);
  }

  /// اختيار ولي أمر من قائمة أولياء الأمور في الدار وربطه بالطالب
  Future<void> _assignParent(User student) async {
    final provider = context.read<MemberProvider>();

    // جلب أولياء الأمور
    final parents = await provider.fetchParents();
    if (!mounted) return;

    if (parents.isEmpty) {
      showAppSnackBar(
        context,
        'لا يوجد أعضاء يصلحون ولي أمر في الدار بعد.',
        isError: true,
      );
      return;
    }

    final selected = await showDialog<User>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text('اختر ولي أمر لـ ${student.name}'),
        children: parents
            .map((parent) => SimpleDialogOption(
                  onPressed: () => Navigator.pop(context, parent),
                  child: Row(
                    children: [
                      AppAvatar(
                          name: parent.name,
                          imageData: parent.avatar,
                          radius: 16),
                      const SizedBox(width: 12),
                      Expanded(child: Text(parent.name)),
                    ],
                  ),
                ))
            .toList(),
      ),
    );

    if (selected == null || !mounted) return;
    final success = await provider.setParent(student.id, selected.id);
    if (!mounted) return;
    showAppSnackBar(
      context,
      success
          ? 'تم تعيين ${selected.name} ولياً لأمر ${student.name}'
          : provider.error ?? 'حدث خطأ',
      isError: !success,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('أعضاء الدار')),
      body: Column(
        children: [
          // بحث لحظي: الاسم، رقم الهاتف، أو الدور
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
            child: TextField(
              controller: _searchC,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                isDense: true,
                hintText: 'ابحث بالاسم أو رقم الهاتف أو الدور',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.isEmpty
                    ? null
                    : IconButton(
                        icon: const Icon(Icons.close),
                        tooltip: 'مسح',
                        onPressed: () {
                          _searchC.clear();
                          setState(() => _search = '');
                        },
                      ),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(AppTheme.radiusLg),
                ),
              ),
              onChanged: (v) => setState(() => _search = v),
            ),
          ),
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              children: _filters.map((filter) {
                final selected = _roleFilter == filter.$1;
                return Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: FilterChip(
                    label: Text(filter.$2),
                    selected: selected,
                    onSelected: (_) {
                      setState(() => _roleFilter = filter.$1);
                      context
                          .read<MemberProvider>()
                          .fetchMembers(role: filter.$1);
                    },
                    selectedColor: AppTheme.primaryColor.withOpacity(0.15),
                    checkmarkColor: AppTheme.primaryColor,
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: Consumer<MemberProvider>(
              builder: (context, provider, child) {
                if (provider.isLoading && provider.members.isEmpty) {
                  return const Center(child: CircularProgressIndicator());
                }

                if (provider.members.isEmpty) {
                  return EmptyState(
                    icon: Icons.people_outline,
                    message: 'لا يوجد أعضاء بعد\nأضف الأعضاء أو شارك رمز الدعوة',
                    action: ElevatedButton.icon(
                      onPressed: _showAddMemberSheet,
                      icon: const Icon(Icons.person_add),
                      label: const Text('إضافة عضو'),
                    ),
                  );
                }

                final shown = _filterMembers(provider.members);
                if (shown.isEmpty) {
                  return EmptyState(
                    icon: Icons.search_off,
                    message: 'لا نتائج مطابقة لـ "$_search"',
                  );
                }

                return RefreshIndicator(
                  onRefresh: () => provider.fetchMembers(role: _roleFilter),
                  child: ListView.builder(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.only(bottom: 88),
                    itemCount: shown.length,
                    itemBuilder: (context, index) {
                      final member = shown[index];
                      return Card(
                        margin: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 4),
                        child: ListTile(
                          leading: AppAvatar(
                              name: member.name,
                              imageData: member.avatar,
                              radius: 22,
                              viewable: true),
                          title: Row(
                            children: [
                              Flexible(
                                child: Text(member.name,
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w600)),
                              ),
                              WhatsAppButton(number: member.whatsapp),
                            ],
                          ),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${member.roleArabic}'
                                '${member.groupName != null ? ' • ${member.groupName}' : ''}',
                              ),
                              // اسم ولي الأمر تحت الطالب
                              if (member.parentName != null)
                                Padding(
                                  padding: const EdgeInsets.only(top: 2),
                                  child: Row(
                                    children: [
                                      Icon(Icons.family_restroom,
                                          size: 13, color: Colors.grey[500]),
                                      const SizedBox(width: 4),
                                      Text('ولي الأمر: ${member.parentName}',
                                          style: TextStyle(
                                              fontSize: 12,
                                              color: Colors.grey[600])),
                                    ],
                                  ),
                                ),
                              // أسماء الأبناء تحت ولي الأمر
                              if (member.children.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 2),
                                  child: Row(
                                    children: [
                                      Icon(Icons.school_outlined,
                                          size: 13, color: Colors.grey[500]),
                                      const SizedBox(width: 4),
                                      Flexible(
                                        child: Text(
                                          'الأبناء: ${member.children.join('، ')}',
                                          style: TextStyle(
                                              fontSize: 12,
                                              color: Colors.grey[600]),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                            ],
                          ),
                          isThreeLine: member.parentName != null ||
                              member.children.isNotEmpty,
                          trailing: const Icon(Icons.more_vert),
                          onTap: () => _showMemberActions(member),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _showAddMemberSheet,
        icon: const Icon(Icons.person_add),
        label: const Text('إضافة عضو'),
      ),
    );
  }
}

/// نموذج إضافة عضو جديد
class _AddMemberSheet extends StatefulWidget {
  const _AddMemberSheet();

  @override
  State<_AddMemberSheet> createState() => _AddMemberSheetState();
}

class _AddMemberSheetState extends State<_AddMemberSheet> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  String _countryCode = AppConstants.defaultCountryCode;
  String _role = 'student';

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'إضافة عضو جديد',
                style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _nameController,
                decoration: const InputDecoration(
                  labelText: 'الاسم',
                  prefixIcon: Icon(Icons.person_outline),
                ),
                validator: (v) =>
                    (v == null || v.trim().isEmpty) ? 'الاسم مطلوب' : null,
              ),
              const SizedBox(height: 16),
              Row(
                textDirection: TextDirection.ltr,
                children: [
                  SizedBox(
                    width: 100,
                    child: DropdownButtonFormField<String>(
                      value: _countryCode,
                      items: AppConstants.countryCodes
                          .map((code) => DropdownMenuItem(
                                value: code,
                                child: Text(code,
                                    textDirection: TextDirection.ltr),
                              ))
                          .toList(),
                      onChanged: (v) => setState(() => _countryCode = v!),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextFormField(
                      controller: _phoneController,
                      decoration: const InputDecoration(
                        labelText: 'رقم الجوال',
                        hintText: '5xxxxxxxx',
                      ),
                      keyboardType: TextInputType.phone,
                      textDirection: TextDirection.ltr,
                      inputFormatters: [
                        FilteringTextInputFormatter.digitsOnly
                      ],
                      validator: (v) => (v == null || v.trim().length < 7)
                          ? 'رقم غير صحيح'
                          : null,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                value: _role,
                decoration: const InputDecoration(
                  labelText: 'الدور',
                  prefixIcon: Icon(Icons.badge_outlined),
                ),
                items: ['student', 'teacher', 'parent', 'admin']
                    .map((role) => DropdownMenuItem(
                          value: role,
                          child: Text(AppConstants.roleName(role)),
                        ))
                    .toList(),
                onChanged: (v) => setState(() => _role = v!),
              ),
              const SizedBox(height: 20),
              ElevatedButton(
                onPressed: () {
                  if (!_formKey.currentState!.validate()) return;
                  var number = _phoneController.text.trim();
                  if (number.startsWith('0')) number = number.substring(1);
                  Navigator.pop(context, {
                    'name': _nameController.text.trim(),
                    'phoneNumber': '$_countryCode$number',
                    'role': _role,
                  });
                },
                child: const Padding(
                  padding: EdgeInsets.all(12),
                  child: Text('إضافة', style: TextStyle(fontSize: 16)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// غلاف زجاجي (Glassmorphism) للقوائم المنبثقة السفلية.
/// يمنع الفيض (overflow) بتمرير المحتوى داخل SingleChildScrollView،
/// مع مقبض سحب علوي وحواف دائرية وطمس خلفي أنيق.
class _GlassSheet extends StatelessWidget {
  const _GlassSheet({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final maxH = MediaQuery.of(context).size.height * 0.85;
    return ClipRRect(
      borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          decoration: BoxDecoration(
            color: Theme.of(context)
                .scaffoldBackgroundColor
                .withValues(alpha: 0.92),
            borderRadius:
                const BorderRadius.vertical(top: Radius.circular(28)),
            border: Border.all(color: Colors.white.withValues(alpha: 0.35)),
          ),
          constraints: BoxConstraints(maxHeight: maxH),
          child: SafeArea(
            top: false,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const SizedBox(height: 10),
                  Container(
                    width: 44,
                    height: 5,
                    decoration: BoxDecoration(
                      color: Colors.grey.withValues(alpha: 0.4),
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                  const SizedBox(height: 6),
                  child,
                  const SizedBox(height: 8),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
