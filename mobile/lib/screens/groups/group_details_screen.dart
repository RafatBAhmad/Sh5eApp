import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/group_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/group_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../services/api_service.dart';
import '../../services/chat_service.dart';
import '../../utils/time_format.dart';
import '../../utils/image_helper.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/member_picker.dart';
import '../../widgets/nudge_button.dart';

/// تفاصيل الحلقة: الشيخ والطلاب + محادثة الحلقة + إسناد طلاب وتسجيل الحضور.
/// الطالب يرى حلقته ومن فيها، ويفتح محادثة خاصة بالضغط على أي اسم.
class GroupDetailsScreen extends StatefulWidget {
  final String groupId;

  const GroupDetailsScreen({super.key, required this.groupId});

  @override
  State<GroupDetailsScreen> createState() => _GroupDetailsScreenState();
}

/// «الأحد ٤:٠٠ م – ٦:٠٠ م» — أو بلا نهايةٍ إن لم تُضبط
String _slotLabel(GroupScheduleEntry s) {
  final start = formatTime12(s.startTime);
  final end = formatTime12(s.endTime);
  if (start.isEmpty) return s.dayArabic;
  return end.isEmpty
      ? '${s.dayArabic} $start'
      : '${s.dayArabic} $start – $end';
}

/// أيام الأسبوع كما يخزّنها الخادم مع أسمائها العربية
const _weekDays = [
  ('sunday', 'الأحد'),
  ('monday', 'الاثنين'),
  ('tuesday', 'الثلاثاء'),
  ('wednesday', 'الأربعاء'),
  ('thursday', 'الخميس'),
  ('friday', 'الجمعة'),
  ('saturday', 'السبت'),
];

class _GroupDetailsScreenState extends State<GroupDetailsScreen> {
  /// نصيبُ الأسبوع الذي تقتضيه خطةُ الحلقة الفصلية — يُقرأ من الخطة
  /// نفسها ليُعرَض عند اختيار الأيام، فالعددُ والأيامُ قرارٌ واحد
  int? _perWeekNeeded;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<GroupProvider>().fetchGroupDetails(widget.groupId);
      _loadTermNeed();
    });
  }

  Future<void> _loadTermNeed() async {
    // قراءةٌ مجرّدة لا تبدّل نطاق المزوّد المشترك
    final need = await context
        .read<StudyPlanProvider>()
        .groupMeetingsPerWeek(widget.groupId);
    if (!mounted || need == null) return;
    setState(() => _perWeekNeeded = need);
  }

  /// فتح محادثة خاصة مع عضو في الحلقة (كما في واتساب: اضغط الاسم فتُفتح)
  /// بابُ الطالب من حلقته: تقريرُه، وخطتُه الفردية، وجدولُ لقاءاته.
  ///
  /// وكانت الضغطةُ تذهب إلى التقرير وحده. وشاشةُ الخطة الفردية
  /// (`/student-plan/:id`) لا يصلها في التطبيق كلِّه إلا **مسارٌ واحد**:
  /// قائمةُ الأعضاء. فمن دخل من حلقته — وهو المدخل الطبيعيّ للشيخ —
  /// لم يبلغها أبداً. وهذه علّةٌ تتكرّر هنا: بابٌ يُبنى ولا يُدَلّ عليه.
  void _openStudent(String studentId, String name) {
    final encoded = Uri.encodeComponent(name);
    showAppSheet<void>(
      context,
      builder: (sheetCtx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text(name,
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 16)),
            ),
            ListTile(
              leading: const Icon(Icons.assessment_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('تقرير الطالب'),
              subtitle: const Text('حضوره وعلاماته وتقدّمه'),
              onTap: () {
                Navigator.pop(sheetCtx);
                context.push('/reports/student/$studentId?name=$encoded');
              },
            ),
            ListTile(
              leading: const Icon(Icons.assignment_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('خطته الدراسية'),
              subtitle: const Text('خطة حلقته، وخطةٌ فردية تُنشأ أو تُعدَّل'),
              onTap: () {
                Navigator.pop(sheetCtx);
                context.push('/student-plan/$studentId?name=$encoded');
              },
            ),
            ListTile(
              leading: const Icon(Icons.checklist_rtl,
                  color: AppTheme.primaryColor),
              title: const Text('جدول لقاءاته'),
              subtitle: const Text('مادّة كل لقاء واختباراته'),
              onTap: () {
                Navigator.pop(sheetCtx);
                context.push('/plan-schedule/$studentId?name=$encoded');
              },
            ),
            // **«يفتح التطبيقَ عند اسمه ويكبس زرَّ دفع الرسوم».**
            //
            // ويُفتَح شهرُ الرسوم الجاري، فيجد الشيخُ الطالبَ في بابه
            // (متأخّرٌ أو لم يدفع) وبجانبه زرُّ الدفع. **والقصرُ في
            // الخادم**: الشيخُ يرى طلابَ حلقاته لا طلابَ غيره.
            ListTile(
              leading: const Icon(Icons.payments_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('رسومه'),
              subtitle: const Text('ما عليه هذا الشهر، وتسجيلُ ما قبضتَه'),
              onTap: () {
                Navigator.pop(sheetCtx);
                context.push('/fees');
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  Future<void> _openChatWith(String userId, String name) async {
    final chat = ChatService.instance;
    if (!chat.isReady && !await chat.init()) {
      if (mounted) {
        showAppSnackBar(context, chat.initError ?? 'المحادثات غير متاحة',
            isError: true);
      }
      return;
    }
    try {
      final id = await chat.openPrivate(userId, name);
      if (mounted) context.push('/chat/$id');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر فتح المحادثة: $e', isError: true);
      }
    }
  }

  /// فتح محادثة الحلقة — نطلب من الخادم تهيئتها أولاً كي يجدها الطالب
  /// جاهزة وفيها اسمها وأعضاؤها ولو لم تُنشأ من قبل
  Future<void> _openCircleChat() async {
    final chat = ChatService.instance;
    if (!chat.isReady && !await chat.init()) {
      if (mounted) {
        showAppSnackBar(context, chat.initError ?? 'المحادثات غير متاحة',
            isError: true);
      }
      return;
    }
    try {
      final id = await chat.openCircleRoom(widget.groupId);
      if (mounted) context.push('/chat/$id');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر فتح محادثة الحلقة: $e', isError: true);
      }
    }
  }

  String _fmtDate(DateTime d) =>
      '${d.year}/${d.month.toString().padLeft(2, '0')}/'
      '${d.day.toString().padLeft(2, '0')}';

  /// صورة الحلقة كـ ImageProvider (Data URI أو رابط)
  ImageProvider? _imageProvider(String? image) {
    if (image == null || image.isEmpty) return null;
    if (image.startsWith('http')) return NetworkImage(image);
    final bytes = ImageHelper.decode(image);
    return bytes == null ? null : MemoryImage(bytes);
  }

  /// تعديل اسم الحلقة
  Future<void> _renameGroup(Group group) async {
    final controller = TextEditingController(text: group.name);
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('اسم الحلقة'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 60,
          decoration: const InputDecoration(hintText: 'مثال: حلقة النور'),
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
    if (name == null || name.isEmpty || !mounted) return;

    final provider = context.read<GroupProvider>();
    final err = await provider.updateGroupSettings(widget.groupId, name: name);
    if (!mounted) return;
    if (err == null) await provider.fetchGroups();
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تغيير اسم الحلقة', isError: err != null);
  }

  /// اختيار صورة للحلقة أو حذفها
  Future<void> _editImage(Group group) async {
    final choice = await showAppSheet<String>(
      context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('اختيار صورة من المعرض'),
              onTap: () => Navigator.pop(ctx, 'pick'),
            ),
            if (group.image != null)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title: const Text('حذف الصورة',
                    style: TextStyle(color: Colors.red)),
                onTap: () => Navigator.pop(ctx, 'clear'),
              ),
          ],
        ),
      ),
    );
    if (choice == null || !mounted) return;

    final provider = context.read<GroupProvider>();
    String? err;
    if (choice == 'clear') {
      err = await provider.updateGroupSettings(widget.groupId, clearImage: true);
    } else {
      final dataUri = await ImageHelper.pickAsDataUri();
      if (dataUri == null || !mounted) return;
      err = await provider.updateGroupSettings(widget.groupId, image: dataUri);
    }
    if (!mounted) return;
    if (err == null) await provider.fetchGroups();
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تحديث صورة الحلقة', isError: err != null);
  }

  /// ضبط مواعيد دوام الحلقة (أيام وساعات) — تظهر لكل أعضاء الحلقة
  Future<void> _editSchedule(Group group) async {
    // نسخة قابلة للتعديل: يوم → (بداية، نهاية)
    final picked = <String, (String?, String?)>{
      for (final e in group.schedule)
        e.day: (e.startTime, e.endTime),
    };

    Future<String?> pickTime(BuildContext ctx, String? current) async {
      final parts = (current ?? '').split(':');
      final initial = parts.length == 2
          ? TimeOfDay(
              hour: int.tryParse(parts[0]) ?? 16,
              minute: int.tryParse(parts[1]) ?? 0)
          : const TimeOfDay(hour: 16, minute: 0);
      final t = await showTimePicker(
        context: ctx,
        initialTime: initial,
        builder: (c, child) => MediaQuery(
          data: MediaQuery.of(c).copyWith(alwaysUse24HourFormat: false),
          child: child!,
        ),
      );
      if (t == null) return current;
      return '${t.hour.toString().padLeft(2, '0')}:'
          '${t.minute.toString().padLeft(2, '0')}';
    }

    final saved = await showAppSheet<bool>(
      context,
      scrollable: false,
      builder: (sheetContext) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('مواعيد دوام الحلقة',
                    textAlign: TextAlign.center,
                    style: Theme.of(ctx)
                        .textTheme
                        .titleLarge
                        ?.copyWith(fontWeight: FontWeight.bold)),
                const SizedBox(height: 4),
                Text('اختر أيام اللقاء وساعاته — تظهر لكل أعضاء الحلقة',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12, color: Colors.grey[600])),
                // ما تقتضيه خطةُ الفصل: «يعيّن الشيخ العدد الكلي فينتج
                // أمامه نصيبُ الأسبوع، ثم يختار الأيام» — فيُعرَض هنا
                // حيث يختار، لا في شاشةٍ أخرى يحفظها عن ظهر قلب
                if (_perWeekNeeded != null) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: picked.length >= _perWeekNeeded!
                          ? AppTheme.successColor.withValues(alpha: 0.12)
                          : AppTheme.secondaryColor.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'خطة الفصل تقتضي $_perWeekNeeded لقاءً في الأسبوع — '
                      'اخترتَ ${picked.length}.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                ..._weekDays.map((d) {
                  final on = picked.containsKey(d.$1);
                  final times = picked[d.$1];
                  final fromLabel = formatTime12(times?.$1);
                  final toLabel = formatTime12(times?.$2);
                  return Column(
                    children: [
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        title: Text(d.$2),
                        value: on,
                        onChanged: (v) => setSheet(() {
                          if (v == true) {
                            picked[d.$1] = ('16:00', '17:30');
                          } else {
                            picked.remove(d.$1);
                          }
                        }),
                      ),
                      if (on)
                        Padding(
                          padding: const EdgeInsets.only(right: 32, bottom: 6),
                          child: Row(
                            children: [
                              Expanded(
                                child: OutlinedButton.icon(
                                  icon: const Icon(Icons.schedule, size: 16),
                                  label: Text(
                                      'من ${fromLabel.isEmpty ? '—' : fromLabel}'),
                                  onPressed: () async {
                                    final t =
                                        await pickTime(ctx, times?.$1);
                                    setSheet(() =>
                                        picked[d.$1] = (t, times?.$2));
                                  },
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: OutlinedButton.icon(
                                  icon: const Icon(Icons.schedule, size: 16),
                                  label: Text(
                                      'إلى ${toLabel.isEmpty ? '—' : toLabel}'),
                                  onPressed: () async {
                                    final t =
                                        await pickTime(ctx, times?.$2);
                                    setSheet(() =>
                                        picked[d.$1] = (times?.$1, t));
                                  },
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  );
                }),
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Padding(
                    padding: EdgeInsets.all(10),
                    child: Text('حفظ المواعيد'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (saved != true || !mounted) return;

    final schedule = picked.entries
        .map((e) => {
              'day': e.key,
              if (e.value.$1 != null) 'startTime': e.value.$1,
              if (e.value.$2 != null) 'endTime': e.value.$2,
            })
        .toList();

    final provider = context.read<GroupProvider>();
    final err = await provider.updateGroupSettings(widget.groupId,
        schedule: schedule);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم حفظ المواعيد', isError: err != null);
  }

  /// ضبط بداية فصل الحلقة ونهايته (تتجاوز تواريخ الدار)
  Future<void> _editTerm(Group group) async {
    final now = DateTime.now();
    final start = await showDatePicker(
      context: context,
      initialDate: group.termStart ?? now,
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 3),
      helpText: 'بداية الفصل',
    );
    if (start == null || !mounted) return;

    final end = await showDatePicker(
      context: context,
      initialDate: group.termEnd ?? start.add(const Duration(days: 120)),
      firstDate: start,
      lastDate: DateTime(now.year + 3),
      helpText: 'نهاية الفصل',
    );
    if (end == null || !mounted) return;

    final provider = context.read<GroupProvider>();
    final err = await provider.updateGroupSettings(widget.groupId,
        termStart: start, termEnd: end);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم حفظ تواريخ الفصل', isError: err != null);
  }

  /// حذف الحلقة نهائياً — المدير والمشرف لأي حلقة، والشيخ لحلقته هو فقط
  Future<void> _deleteGroup(String name) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'حذف الحلقة',
      message: 'ستُحذف حلقة «$name» ومحادثتها، ويُفصل طلابها عنها '
          '(حساباتهم وسجلّاتهم تبقى). لا يمكن التراجع.',
      confirmText: 'حذف الحلقة',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    final provider = context.read<GroupProvider>();
    final ok = await provider.deleteGroup(widget.groupId);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
      showAppSnackBar(context, 'تم حذف الحلقة');
    } else {
      showAppSnackBar(context, provider.error ?? 'تعذّر حذف الحلقة',
          isError: true);
    }
  }

  /// تأجيل لقاء الحلقة أو إلغاؤه في تاريخ محدد → إشعار طلاب الحلقة.
  ///
  /// التأجيل خيارٌ قائم بذاته: من تأخّر ساعةً لم يكن أمامه إلا أن يُلغي
  /// اللقاء كلَّه، فيُحرَم الطلاب لقاءً كان يمكن أن يقع.
  ///
  /// **وينتقل إلى يومٍ آخر لا إلى ساعةٍ من يومه وحده**: الأعذارُ التي
  /// تنقل اللقاءَ يوماً أكثرُ من التي تؤخّره ساعة — سفرٌ أو مرضٌ أو
  /// عطلة. وكان الشيخُ في هذه كلِّها لا يجد إلا الإلغاء.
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
    TimeOfDay? newTime;
    DateTime? newDate;
    String two(int n) => n.toString().padLeft(2, '0');
    String ymd(DateTime d) => '${d.year}-${two(d.month)}-${two(d.day)}';

    // 'postpone' أو 'cancel' أو لا شيء
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => AlertDialog(
          title: Text('لقاء ${date.year}/${date.month}/${date.day}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.schedule),
                title: const Text('الساعة الجديدة'),
                subtitle: Text(newTime == null
                    ? 'اختر الوقت — وهو المطلوب للتأجيل'
                    : '${two(newTime!.hour)}:${two(newTime!.minute)}'),
                onTap: () async {
                  final picked = await showTimePicker(
                    context: ctx,
                    initialTime: TimeOfDay.now(),
                  );
                  if (picked != null) setSheet(() => newTime = picked);
                },
              ),
              // ويومٌ آخر إن شاء — واتركه ليبقى في يومه
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.event_repeat),
                title: const Text('اليوم الجديد (اختياري)'),
                subtitle: Text(newDate == null
                    ? 'يبقى في يومه — اضغط لنقله إلى يومٍ آخر'
                    : 'يُنقَل إلى ${ymd(newDate!)}'),
                trailing: newDate == null
                    ? null
                    : IconButton(
                        icon: const Icon(Icons.close, size: 18),
                        tooltip: 'إلغاء النقل',
                        onPressed: () => setSheet(() => newDate = null),
                      ),
                onTap: () async {
                  final picked = await showDatePicker(
                    context: ctx,
                    initialDate: date.add(const Duration(days: 1)),
                    firstDate: DateTime.now(),
                    lastDate: DateTime.now().add(const Duration(days: 90)),
                  );
                  if (picked != null) setSheet(() => newDate = picked);
                },
              ),
              TextField(
                controller: noteC,
                maxLines: 2,
                decoration: const InputDecoration(
                    labelText: 'سبب/ملاحظة (اختياري)',
                    hintText: 'سيصل إشعار لطلاب الحلقة'),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, null),
                child: const Text('تراجع')),
            TextButton(
                onPressed: () => Navigator.pop(ctx, 'cancel'),
                child: const Text('إلغاء اللقاء',
                    style: TextStyle(color: Colors.red))),
            ElevatedButton(
                onPressed: newTime == null
                    ? null
                    : () => Navigator.pop(ctx, 'postpone'),
                child: Text(newDate == null ? 'تأجيل' : 'نقل')),
          ],
        ),
      ),
    );
    if (action == null || !mounted) return;

    final at = newTime;
    final to = newDate;
    try {
      final res = await ApiService().post(
        '/groups/${widget.groupId}/cancel',
        {
          // اليومُ تقويميٌّ محض: لو أُرسل بالساعة والمنطقة انزاح يوماً
          // كاملاً عند الطرفين
          'date': ymd(date),
          'note': noteC.text.trim(),
          if (action == 'postpone' && at != null)
            'postponedTo': '${two(at.hour)}:${two(at.minute)}',
          if (action == 'postpone' && to != null) 'postponedDate': ymd(to),
        },
        requiresAuth: true,
      );
      if (!mounted) return;
      showAppSnackBar(context, res['message'] ?? 'تم',
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر تنفيذ الطلب', isError: true);
    }
  }

  /// اعتذار الطالب عن لقاءٍ قبل وقوعه — يصل شيخَه فوراً.
  ///
  /// وهو إخبارٌ لا إذن: الشيخ يراه في كشف الحضور فيقرّر «مستأذن» أو
  /// «غائب». فالدفتر يبقى بيده.
  Future<void> _excuseSession() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: now,
      lastDate: now.add(const Duration(days: 60)),
    );
    if (date == null || !mounted) return;

    const reasons = [
      ('sick', 'مرض'),
      ('occasion', 'مناسبة'),
      ('travel', 'سفر'),
      ('other', 'سبب آخر'),
    ];
    String reason = 'sick';
    final noteC = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => AlertDialog(
          title: Text('اعتذار عن لقاء ${date.year}/${date.month}/${date.day}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Wrap(
                spacing: 8,
                children: reasons
                    .map((r) => ChoiceChip(
                          label: Text(r.$2),
                          selected: reason == r.$1,
                          onSelected: (_) => setSheet(() => reason = r.$1),
                        ))
                    .toList(),
              ),
              TextField(
                controller: noteC,
                maxLines: 2,
                decoration: InputDecoration(
                  labelText: reason == 'other'
                      ? 'اكتب السبب (مطلوب)'
                      : 'تفصيل (اختياري)',
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('تراجع')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('إرسال الاعتذار')),
          ],
        ),
      ),
    );
    if (confirmed != true || !mounted) return;

    if (reason == 'other' && noteC.text.trim().isEmpty) {
      showAppSnackBar(context, 'اكتب سبب الاعتذار', isError: true);
      return;
    }

    try {
      final res = await ApiService().post(
        '/attendance/excuse',
        {
          'groupId': widget.groupId,
          'date': date.toIso8601String().substring(0, 10),
          'reason': reason,
          'note': noteC.text.trim(),
        },
        requiresAuth: true,
      );
      if (!mounted) return;
      showAppSnackBar(context, res['message'] ?? 'وصل اعتذارك إلى الشيخ',
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر إرسال الاعتذار', isError: true);
      }
    }
  }

  Future<void> _assignStudents() async {
    final memberProvider = context.read<MemberProvider>();
    // بلا فلترة بالدور: الشيخ قد ينتسب طالباً لحلقة غيره
    await memberProvider.fetchMembers();
    if (!mounted) return;

    final group = context.read<GroupProvider>().selectedGroup;
    final currentIds = group?.students.map((s) => s.id).toSet() ?? {};
    final candidates = memberProvider.circleCandidates
        .where((s) => !currentIds.contains(s.id) && s.id != group?.teacherId)
        .toList();

    if (candidates.isEmpty) {
      showAppSnackBar(context, 'لا يوجد أعضاء متاحون للإسناد', isError: true);
      return;
    }

    // منتقٍ ببحث: التمرير في عشرات الأسماء يُتعب، والبحث يبلغ المراد بحرفين
    final selected = await showMembersPicker(
      context,
      title: 'ضمّ أعضاء إلى الحلقة',
      confirmText: 'إسناد',
      items: candidates
          .map((s) => PickerItem(
                id: s.id,
                name: s.name,
                subtitle: s.groupName != null
                    ? 'حالياً في: ${s.groupName}'
                    : s.roleArabic,
                avatar: s.avatar,
              ))
          .toList(),
    );

    if (selected == null || selected.isEmpty || !mounted) return;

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
          // تنبيهٌ يدويّ لطلاب الحلقة وأوليائهم — على غير موعدٍ ولا حدث
          if (isTeacherOrAdmin)
            NudgeButton(
              subject: NudgeSubject.group,
              id: widget.groupId,
            ),
          if (isTeacherOrAdmin)
            IconButton(
              tooltip: 'تأجيل لقاء أو إلغاؤه',
              icon: const Icon(Icons.event_busy_outlined),
              onPressed: _cancelSession,
            ),
          // الطالب يعتذر عن لقاءٍ قادم — لا يملك إلغاءه ولا تأجيله
          if (!isTeacherOrAdmin)
            IconButton(
              tooltip: 'أعتذر عن لقاء',
              icon: const Icon(Icons.event_busy_outlined),
              onPressed: _excuseSession,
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
          // الحذف: المدير والمشرف لأي حلقة، والشيخ لحلقته هو فقط
          Consumer<GroupProvider>(
            builder: (context, provider, child) {
              final group = provider.selectedGroup;
              if (group == null) return const SizedBox.shrink();
              final isOwnCircle = group.teacherId == auth.user?.id;
              if (!canManage && !(auth.user?.isTeacher == true && isOwnCircle)) {
                return const SizedBox.shrink();
              }
              return IconButton(
                tooltip: 'حذف الحلقة',
                icon: const Icon(Icons.delete_outline),
                onPressed: () => _deleteGroup(group.name),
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
              padding: padSafeBottom(context, const EdgeInsets.all(12)),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // صورة الحلقة واسمها — يراهما كل أعضاء الحلقة، لا
                        // شيخها وحده كما كان (كانت داخل بطاقة الإعدادات)
                        Row(
                          children: [
                            if (group.image != null) ...[
                              GestureDetector(
                                onTap: () => showAvatarViewer(
                                  context,
                                  name: group.name,
                                  imageData: group.image,
                                ),
                                child: CircleAvatar(
                                  radius: 28,
                                  backgroundColor: AppTheme.primaryColor
                                      .withValues(alpha: 0.1),
                                  backgroundImage: _imageProvider(group.image),
                                ),
                              ),
                              const SizedBox(width: 12),
                            ],
                            Expanded(
                              child: Text(
                                group.name,
                                style: Theme.of(context)
                                    .textTheme
                                    .titleLarge
                                    ?.copyWith(fontWeight: FontWeight.bold),
                              ),
                            ),
                          ],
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
                          const Text('أوقات الدوام',
                              style: TextStyle(
                                  fontSize: 12, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 8,
                            runSpacing: 4,
                            // البداية والنهاية معاً: «الأحد ٤:٠٠ م» تقول
                            // متى يحضر ولا تقول متى ينصرف
                            children: group.schedule
                                .map((s) => Chip(
                                      label: Text(
                                        _slotLabel(s),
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

                // ===== إعدادات الحلقة (لشيخها وللإدارة) =====
                if (canManage ||
                    (auth.user?.isTeacher == true &&
                        group.teacherId == auth.user?.id)) ...[
                  Card(
                    child: Column(
                      children: [
                        ListTile(
                          leading: const Icon(Icons.drive_file_rename_outline,
                              color: AppTheme.primaryColor),
                          title: const Text('اسم الحلقة',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(group.name,
                              style: const TextStyle(fontSize: 12)),
                          trailing: const Icon(Icons.edit_outlined, size: 18),
                          onTap: () => _renameGroup(group),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: CircleAvatar(
                            radius: 16,
                            backgroundColor:
                                AppTheme.primaryColor.withOpacity(0.1),
                            backgroundImage: _imageProvider(group.image),
                            child: group.image == null
                                ? const Icon(Icons.photo_camera_outlined,
                                    size: 16, color: AppTheme.primaryColor)
                                : null,
                          ),
                          title: const Text('صورة الحلقة',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(
                            group.image == null
                                ? 'لم تُضَف بعد'
                                : 'اضغط لتغييرها أو حذفها',
                            style: const TextStyle(fontSize: 12),
                          ),
                          trailing: const Icon(Icons.edit_outlined, size: 18),
                          onTap: () => _editImage(group),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: const Icon(Icons.schedule,
                              color: AppTheme.primaryColor),
                          title: const Text('مواعيد الدوام',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(
                            group.schedule.isEmpty
                                ? 'لم تُضبط بعد — تظهر لكل أعضاء الحلقة'
                                : group.schedule.map(_slotLabel).join('، '),
                            style: const TextStyle(fontSize: 12),
                          ),
                          trailing: const Icon(Icons.edit_outlined, size: 18),
                          onTap: () => _editSchedule(group),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: const Icon(Icons.date_range,
                              color: AppTheme.primaryColor),
                          title: const Text('الفصل الدراسي',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(
                            (group.termStart == null || group.termEnd == null)
                                ? 'لم يُحدَّد — تُستخدم تواريخ الدار'
                                : 'من ${_fmtDate(group.termStart!)} '
                                    'إلى ${_fmtDate(group.termEnd!)}',
                            style: const TextStyle(fontSize: 12),
                          ),
                          trailing: const Icon(Icons.edit_outlined, size: 18),
                          onTap: () => _editTerm(group),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: const Icon(Icons.assignment_outlined,
                              color: AppTheme.primaryColor),
                          title: const Text('خطة الحلقة',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: const Text(
                              'خطة عامة لكل طلاب الحلقة + خطط فردية',
                              style: TextStyle(fontSize: 12)),
                          trailing: const Icon(Icons.chevron_left),
                          onTap: () => context.push(
                              '/study-plans?group=${widget.groupId}'
                              '&name=${Uri.encodeComponent(group.name)}'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 4),
                ],

                // ===== محادثة الحلقة (تلقائية — كل من في الحلقة عضو فيها) =====
                Card(
                  color: AppTheme.primaryColor.withValues(alpha: 0.07),
                  child: ListTile(
                    leading: const CircleAvatar(
                      backgroundColor: AppTheme.primaryColor,
                      child: Icon(Icons.forum, color: Colors.white),
                    ),
                    title: const Text('محادثة الحلقة',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: Text(
                        'مجموعة تضم الشيخ و${group.studentsCount} طالباً',
                        style: const TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_left),
                    onTap: _openCircleChat,
                  ),
                ),

                // ===== شيخ الحلقة =====
                const SizedBox(height: 4),
                Card(
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor:
                          AppTheme.secondaryColor.withValues(alpha: 0.15),
                      child: const Icon(Icons.person,
                          color: AppTheme.secondaryColor),
                    ),
                    title: Text(group.teacherName,
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: const Text('شيخ الحلقة',
                        style: TextStyle(fontSize: 12)),
                    trailing: group.teacherId == ChatService.instance.myUid
                        ? null
                        : const Icon(Icons.chat_bubble_outline,
                            color: AppTheme.primaryColor, size: 20),
                    onTap: group.teacherId == ChatService.instance.myUid
                        ? null
                        : () => _openChatWith(
                            group.teacherId, group.teacherName),
                  ),
                ),

                const SizedBox(height: 4),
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
                    if (canManage ||
                        (auth.user?.isTeacher == true &&
                            group.teacherId == auth.user?.id))
                      TextButton.icon(
                        onPressed: _assignStudents,
                        icon: const Icon(Icons.person_add_alt, size: 20),
                        label: const Text('ضمّ أعضاء'),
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
                        leading: AppAvatar(
                          name: student.name,
                          imageData: student.avatar,
                          radius: 20,
                          viewable: true,
                        ),
                        title: Row(
                          children: [
                            Expanded(child: Text(student.name)),
                            if (student.rating != null)
                              _StarsBadge(rating: student.rating!),
                          ],
                        ),
                        subtitle: student.id == ChatService.instance.myUid
                            ? const Text('أنت',
                                style: TextStyle(fontSize: 12))
                            : (student.role == 'teacher'
                                ? const Text('شيخ منتسب للحلقة',
                                    style: TextStyle(fontSize: 12))
                                : null),
                        trailing: (canManage ||
                                (auth.user?.isTeacher == true &&
                                    group.teacherId == auth.user?.id))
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
                            : (student.id == ChatService.instance.myUid
                                ? null
                                : const Icon(Icons.chat_bubble_outline,
                                    color: AppTheme.primaryColor, size: 20)),
                        // الإدارة والشيخ يفتحون بابَ الطالب كلَّه؛ والطالب
                        // يفتح محادثة خاصة مع زميله بضغطة على اسمه.
                        onTap: student.id == ChatService.instance.myUid
                            ? null
                            : isTeacherOrAdmin
                                ? () => _openStudent(student.id, student.name)
                                : () => _openChatWith(
                                    student.id, student.name),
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

/// شارة تقييم الشيخ: نجمة ممتلئة لكل درجة ومتوسط رقمي بجانبها
class _StarsBadge extends StatelessWidget {
  final double rating;
  const _StarsBadge({required this.rating});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        ...List.generate(5, (i) {
          final filled = rating >= i + 1;
          final half = !filled && rating > i && rating < i + 1;
          return Icon(
            half
                ? Icons.star_half
                : (filled ? Icons.star : Icons.star_border),
            size: 15,
            color: Colors.amber[700],
          );
        }),
        const SizedBox(width: 4),
        Text(
          rating.toStringAsFixed(1),
          style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.bold,
              color: Colors.amber[800]),
        ),
      ],
    );
  }
}
