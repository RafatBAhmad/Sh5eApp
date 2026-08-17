import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/competition_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// المسابقات والأنشطة الخارجية: حفظ المتون (الأربعين النووية، الجزرية…)
/// والأنشطة العامة (رحلة، محاضرة) — يُنشئها الشيخ أو الإدارة ويشترك فيها
/// الطلاب، ويُسجَّل تقدّم كل مشترك بالوحدات فتظهر لوحة ترتيب.
class CompetitionsScreen extends StatefulWidget {
  const CompetitionsScreen({super.key});

  @override
  State<CompetitionsScreen> createState() => _CompetitionsScreenState();
}

class _CompetitionsScreenState extends State<CompetitionsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<CompetitionProvider>().fetchCompetitions();
      context.read<CompetitionProvider>().fetchPresets();
    });
  }

  String _fmt(String? iso) {
    if (iso == null || iso.isEmpty) return '';
    final d = DateTime.tryParse(iso);
    if (d == null) return '';
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/'
        '${d.day.toString().padLeft(2, '0')}';
  }

  Future<void> _create() async {
    final provider = context.read<CompetitionProvider>();
    await provider.fetchPresets();
    if (!mounted) return;

    final titleC = TextEditingController();
    final unitsC = TextEditingController();
    final descC = TextEditingController();
    String kind = 'matn';
    String matnKey =
        provider.presets.isNotEmpty ? '${provider.presets.first['key']}' : 'custom';
    DateTime? end;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
          child: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('مسابقة أو نشاط جديد',
                      textAlign: TextAlign.center,
                      style: Theme.of(ctx)
                          .textTheme
                          .titleLarge
                          ?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 12),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'matn', label: Text('حفظ متن')),
                      ButtonSegment(value: 'activity', label: Text('نشاط')),
                    ],
                    selected: {kind},
                    showSelectedIcon: false,
                    onSelectionChanged: (s) => setSheet(() => kind = s.first),
                  ),
                  const SizedBox(height: 12),
                  if (kind == 'matn') ...[
                    DropdownButtonFormField<String>(
                      value: matnKey,
                      decoration: const InputDecoration(labelText: 'المتن'),
                      items: provider.presets
                          .map((p) => DropdownMenuItem(
                                value: '${p['key']}',
                                child: Text('${p['title']}'
                                    '${p['units'] != null ? ' (${p['units']} ${p['unit']})' : ''}'),
                              ))
                          .toList(),
                      onChanged: (v) => setSheet(() {
                        matnKey = v ?? 'custom';
                        final p = provider.presets.firstWhere(
                            (e) => '${e['key']}' == matnKey,
                            orElse: () => <String, dynamic>{});
                        if (p['units'] != null) {
                          unitsC.text = '${p['units']}';
                          titleC.text = '${p['title']}';
                        }
                      }),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: titleC,
                    decoration: InputDecoration(
                      labelText: kind == 'matn' ? 'اسم المسابقة' : 'اسم النشاط',
                      hintText: kind == 'matn'
                          ? 'مسابقة الأربعين النووية'
                          : 'رحلة الدار السنوية',
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (kind == 'matn')
                    TextField(
                      controller: unitsC,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'عدد الوحدات (أحاديث/أبيات)',
                        helperText: 'يُملأ تلقائياً للمتون الجاهزة',
                      ),
                    ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: descC,
                    maxLines: 2,
                    decoration:
                        const InputDecoration(labelText: 'تفاصيل (اختياري)'),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.event, size: 18),
                    label: Text(end == null
                        ? 'تاريخ الانتهاء (اختياري)'
                        : 'ينتهي: ${_fmt(end!.toIso8601String())}'),
                    onPressed: () async {
                      final now = DateTime.now();
                      final picked = await showDatePicker(
                        context: ctx,
                        initialDate: now.add(const Duration(days: 30)),
                        firstDate: now,
                        lastDate: DateTime(now.year + 2),
                      );
                      if (picked != null) setSheet(() => end = picked);
                    },
                  ),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: () => Navigator.pop(sheetContext, true),
                    child: const Padding(
                      padding: EdgeInsets.all(10),
                      child: Text('إنشاء'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    if (saved != true || !mounted) return;
    if (titleC.text.trim().isEmpty) {
      showAppSnackBar(context, 'اكتب اسم المسابقة', isError: true);
      return;
    }

    final err = await provider.createCompetition({
      'title': titleC.text.trim(),
      'description': descC.text.trim(),
      'kind': kind,
      if (kind == 'matn') 'matnKey': matnKey,
      if (kind == 'matn' && unitsC.text.trim().isNotEmpty)
        'totalUnits': int.tryParse(unitsC.text.trim()),
      if (end != null) 'endDate': end!.toIso8601String(),
    });
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم إنشاء المسابقة', isError: err != null);
  }

  Future<void> _open(Map<String, dynamic> competition) async {
    final provider = context.read<CompetitionProvider>();
    final details = await provider.fetchCompetition('${competition['_id']}');
    if (!mounted || details == null) return;

    final auth = context.read<AuthProvider>();
    final canRecord =
        auth.user?.canManage == true || auth.user?.isTeacher == true;
    final leaderboard = List<Map<String, dynamic>>.from(
        (details['leaderboard'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e)));

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => DraggableScrollableSheet(
        initialChildSize: 0.75,
        expand: false,
        builder: (c, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.all(16),
          children: [
            Text('${details['title']}',
                textAlign: TextAlign.center,
                style: Theme.of(c)
                    .textTheme
                    .titleLarge
                    ?.copyWith(fontWeight: FontWeight.bold)),
            if ('${details['description'] ?? ''}'.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('${details['description']}',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Colors.grey[700])),
            ],
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (details['totalUnits'] != null)
                  Chip(
                    label: Text('${details['totalUnits']} ${details['unit']}'),
                    avatar: const Icon(Icons.list_alt, size: 16),
                  ),
                const SizedBox(width: 8),
                Chip(
                  label: Text('${details['participants']} مشترك'),
                  avatar: const Icon(Icons.groups_outlined, size: 16),
                ),
              ],
            ),
            const Divider(height: 24),
            const Text('لوحة الترتيب',
                style: TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            if (leaderboard.isEmpty)
              const Padding(
                padding: EdgeInsets.all(16),
                child: Center(child: Text('لا مشتركين بعد')),
              )
            else
              ...leaderboard.asMap().entries.map((e) {
                final row = e.value;
                final student = Map<String, dynamic>.from(row['student'] ?? {});
                final total = details['totalUnits'];
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: CircleAvatar(
                    backgroundColor: e.key < 3
                        ? Colors.amber.withValues(alpha: 0.25)
                        : Colors.grey.withValues(alpha: 0.15),
                    child: Text('${e.key + 1}'),
                  ),
                  title: Text('${student['name'] ?? ''}'),
                  subtitle: total != null
                      ? Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const SizedBox(height: 4),
                            ClipRRect(
                              borderRadius: BorderRadius.circular(6),
                              child: LinearProgressIndicator(
                                value: ((row['progress'] ?? 0) as num) / total,
                                minHeight: 6,
                                backgroundColor: Colors.grey[300],
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${row['progress']} من $total ${details['unit']}'
                              '${row['average'] != null ? ' • معدّل ${row['average']}' : ''}',
                              style: const TextStyle(fontSize: 11),
                            ),
                          ],
                        )
                      : Text(row['attending'] == true ? 'سيحضر' : 'لن يحضر'),
                  trailing: canRecord && details['kind'] == 'matn'
                      ? IconButton(
                          tooltip: 'تسجيل تسميع',
                          icon: const Icon(Icons.add_task,
                              color: AppTheme.primaryColor),
                          onPressed: () {
                            Navigator.pop(ctx);
                            _recordProgress(details, student);
                          },
                        )
                      : null,
                );
              }),
          ],
        ),
      ),
    );
  }

  Future<void> _recordProgress(
      Map<String, dynamic> competition, Map<String, dynamic> student) async {
    final fromC = TextEditingController();
    final toC = TextEditingController();
    final gradeC = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('تسميع ${student['name']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: fromC,
                    keyboardType: TextInputType.number,
                    decoration:
                        InputDecoration(labelText: 'من ${competition['unit']}'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextField(
                    controller: toC,
                    keyboardType: TextInputType.number,
                    decoration:
                        InputDecoration(labelText: 'إلى ${competition['unit']}'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            TextField(
              controller: gradeC,
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'العلامة من 10'),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('تراجع')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('حفظ')),
        ],
      ),
    );

    if (ok != true || !mounted) return;
    final from = int.tryParse(fromC.text.trim());
    final to = int.tryParse(toC.text.trim());
    if (from == null || to == null) {
      showAppSnackBar(context, 'أدخل نطاقاً صحيحاً', isError: true);
      return;
    }

    final err = await context.read<CompetitionProvider>().recordProgress(
          '${competition['_id']}',
          studentId: '${student['_id']}',
          from: from,
          to: to,
          grade: double.tryParse(gradeC.text.trim()),
        );
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تسجيل التقدّم', isError: err != null);
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canCreate =
        auth.user?.canManage == true || auth.user?.isTeacher == true;

    return Scaffold(
      appBar: AppBar(title: const Text('المسابقات والأنشطة')),
      body: Consumer<CompetitionProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading && provider.competitions.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          if (provider.competitions.isEmpty) {
            return const EmptyState(
              icon: Icons.emoji_events_outlined,
              message: 'لا مسابقات ولا أنشطة حالياً',
            );
          }

          return RefreshIndicator(
            onRefresh: provider.fetchCompetitions,
            child: ListView.builder(
              padding: const EdgeInsets.only(bottom: 88, top: 8),
              itemCount: provider.competitions.length,
              itemBuilder: (context, index) {
                final c = provider.competitions[index];
                final entry = c['myEntry'] as Map?;
                final total = c['totalUnits'];
                final isMatn = c['kind'] == 'matn';

                return Card(
                  margin:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor:
                          AppTheme.secondaryColor.withValues(alpha: 0.15),
                      child: Icon(
                        isMatn ? Icons.menu_book : Icons.event,
                        color: AppTheme.secondaryColor,
                      ),
                    ),
                    title: Text('${c['title']}',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          [
                            if (isMatn && total != null) '$total ${c['unit']}',
                            '${c['participants']} مشترك',
                            if (c['endDate'] != null)
                              'ينتهي ${_fmt('${c['endDate']}')}',
                          ].join(' • '),
                          style: const TextStyle(fontSize: 12),
                        ),
                        if (entry != null && isMatn && total != null) ...[
                          const SizedBox(height: 4),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(6),
                            child: LinearProgressIndicator(
                              value: ((entry['progress'] ?? 0) as num) / total,
                              minHeight: 6,
                              backgroundColor: Colors.grey[300],
                            ),
                          ),
                          Text('أنجزت ${entry['progress']} من $total',
                              style: const TextStyle(fontSize: 11)),
                        ],
                      ],
                    ),
                    trailing: entry == null
                        ? TextButton(
                            onPressed: () async {
                              final err = await provider.join('${c['_id']}');
                              if (!mounted) return;
                              showAppSnackBar(
                                  context, err ?? 'تم تسجيلك في المسابقة',
                                  isError: err != null);
                            },
                            child: const Text('سجّلني'),
                          )
                        : const Icon(Icons.chevron_left),
                    onTap: () => _open(c),
                  ),
                );
              },
            ),
          );
        },
      ),
      floatingActionButton: canCreate
          ? FloatingActionButton.extended(
              onPressed: _create,
              icon: const Icon(Icons.add),
              label: const Text('مسابقة جديدة'),
            )
          : null,
    );
  }
}
