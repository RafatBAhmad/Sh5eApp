import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/report_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة الإحصائيات الشاملة — أفضل الطلاب (حفظ/حضور/سلوك) لفترة مختارة.
/// النتائج محصورة حسب دور المستخدم (يتكفّل بها الخادم).
class StatisticsScreen extends StatefulWidget {
  const StatisticsScreen({super.key});

  @override
  State<StatisticsScreen> createState() => _StatisticsScreenState();
}

class _StatisticsScreenState extends State<StatisticsScreen> {
  // الفترة المختارة بالأيام (30 افتراضياً)
  int _days = 30;

  static const _periods = [
    (7, 'أسبوع'),
    (30, 'شهر'),
    (90, '3 أشهر'),
    (365, 'سنة'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final to = DateTime.now();
    final from = to.subtract(Duration(days: _days));
    final provider = context.read<ReportProvider>();
    await provider.fetchStats(from: from, to: to);
    // وتيرة الدار والمتعثرون — للمدير والمشرف فقط
    if (mounted && context.read<AuthProvider>().user?.canManage == true) {
      await provider.fetchOverview();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('الإحصائيات')),
      body: Column(
        children: [
          // اختيار الفترة
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              children: _periods.map((p) {
                final selected = _days == p.$1;
                return Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: ChoiceChip(
                    label: Text(p.$2),
                    selected: selected,
                    onSelected: (_) {
                      setState(() => _days = p.$1);
                      _load();
                    },
                    selectedColor: AppTheme.primaryColor.withValues(alpha: 0.15),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: Consumer<ReportProvider>(
              builder: (context, provider, child) {
                if (provider.statsLoading && provider.stats == null) {
                  return const Center(child: CircularProgressIndicator());
                }
                final stats = provider.stats;
                if (stats == null) {
                  return ErrorRetry(
                    message: provider.error ?? 'تعذر تحميل الإحصائيات',
                    onRetry: _load,
                  );
                }

                final summary = stats['summary'] ?? {};
                final topMem = List<Map<String, dynamic>>.from(
                    stats['topMemorization'] ?? []);
                final topAtt = List<Map<String, dynamic>>.from(
                    stats['topAttendance'] ?? []);
                final topBeh = List<Map<String, dynamic>>.from(
                    stats['topBehavior'] ?? []);
                final breakdown =
                    (stats['breakdown'] ?? const {}) as Map<String, dynamic>;

                return RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: padSafeBottom(context, const EdgeInsets.all(16)),
                    children: [
                      // ملخص الفترة
                      Row(
                        children: [
                          Expanded(
                            child: StatCard(
                              title: 'الطلاب',
                              value: '${summary['students'] ?? 0}',
                              icon: Icons.school_outlined,
                              color: AppTheme.primaryColor,
                            ),
                          ),
                          Expanded(
                            child: StatCard(
                              title: 'نسبة النجاح',
                              value: summary['passRate'] != null
                                  ? '${summary['passRate']}%'
                                  : '—',
                              icon: Icons.verified_outlined,
                              color: Colors.green,
                            ),
                          ),
                          Expanded(
                            child: StatCard(
                              title: 'نسبة الحضور',
                              value: summary['attendanceRate'] != null
                                  ? '${summary['attendanceRate']}%'
                                  : '—',
                              icon: Icons.event_available_outlined,
                              color: Colors.teal,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),

                      // تفصيل حسب الدور: الشيخ يرى حلقته، المدير/المشرف الدار
                      if (breakdown.isNotEmpty) _BreakdownSection(b: breakdown),

                      // وتيرة الدار والمتعثرون (للمدير والمشرف)
                      if (provider.overview != null) ...[
                        _InstitutePace(
                            pace: (provider.overview!['pace'] as Map?) ??
                                const {}),
                        _SlumpCard(
                            slump: (provider.overview!['slump'] as Map?) ??
                                const {}),
                      ],

                      _LeaderCard(
                        title: 'الأوائل في الحفظ',
                        icon: Icons.menu_book_outlined,
                        color: AppTheme.primaryColor,
                        emptyText: 'لا تسميعات ناجحة في هذه الفترة',
                        entries: topMem,
                        valueBuilder: (e) => '${e['partsCount']} جزء',
                      ),
                      _LeaderCard(
                        title: 'الأوائل في الحضور',
                        icon: Icons.event_available_outlined,
                        color: Colors.teal,
                        emptyText: 'لا سجلّات حضور كافية في هذه الفترة',
                        entries: topAtt,
                        valueBuilder: (e) => '${e['rate']}%',
                      ),
                      _LeaderCard(
                        title: 'الأوائل في السلوك',
                        icon: Icons.emoji_events_outlined,
                        color: Colors.amber[800]!,
                        emptyText: 'لا ملاحظات سلوك في هذه الفترة',
                        entries: topBeh,
                        valueBuilder: (e) => '${e['points']} نقطة',
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// بطاقة قائمة الأوائل في محور معيّن (حفظ/حضور/سلوك)
class _LeaderCard extends StatelessWidget {
  final String title;
  final IconData icon;
  final Color color;
  final String emptyText;
  final List<Map<String, dynamic>> entries;
  final String Function(Map<String, dynamic>) valueBuilder;

  const _LeaderCard({
    required this.title,
    required this.icon,
    required this.color,
    required this.emptyText,
    required this.entries,
    required this.valueBuilder,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, color: color, size: 20),
                const SizedBox(width: 8),
                Text(title,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 15)),
              ],
            ),
            const SizedBox(height: 8),
            if (entries.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(emptyText,
                    style: TextStyle(color: Colors.grey[600], fontSize: 13)),
              )
            else
              ...entries.take(5).toList().asMap().entries.map((item) {
                final rank = item.key + 1;
                final e = item.value;
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _RankBadge(rank: rank),
                      const SizedBox(width: 6),
                      AppAvatar(
                        name: '${e['name'] ?? ''}',
                        imageData: e['avatar'],
                        radius: 16,
                      ),
                    ],
                  ),
                  title: Text('${e['name'] ?? ''}',
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                  trailing: Text(
                    valueBuilder(e),
                    style: TextStyle(
                        fontWeight: FontWeight.bold, color: color),
                  ),
                  onTap: () => context.push(
                      '/reports/student/${e['id']}?name=${Uri.encodeComponent('${e['name'] ?? ''}')}'),
                );
              }),
          ],
        ),
      ),
    );
  }
}

/// وسام الترتيب (ذهبي/فضي/برونزي لأول ثلاثة)
class _RankBadge extends StatelessWidget {
  final int rank;
  const _RankBadge({required this.rank});

  @override
  Widget build(BuildContext context) {
    final colors = {
      1: Colors.amber[700],
      2: Colors.blueGrey[300],
      3: Colors.brown[400],
    };
    final bg = colors[rank] ?? Colors.grey[300];
    return Container(
      width: 24,
      height: 24,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: bg, shape: BoxShape.circle),
      child: Text('$rank',
          style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.bold,
              fontSize: 12)),
    );
  }
}

/// تفصيل الإحصائيات حسب الدور:
/// - الشيخ: طلاب حلقته، متوسط الدرجات، وتوزيع الحفظ على الأجزاء.
/// - المدير/المشرف: أعداد الأدوار في الدار + الإنجاز التراكمي + التوزيع.
class _BreakdownSection extends StatelessWidget {
  final Map<String, dynamic> b;
  const _BreakdownSection({required this.b});

  @override
  Widget build(BuildContext context) {
    final roleCounts = b['roleCounts'] as Map<String, dynamic>?;
    final mastered = (b['mastered'] ?? const {}) as Map<String, dynamic>;
    final dist =
        List<Map<String, dynamic>>.from(b['partsDistribution'] ?? const []);
    final isManager = roleCounts != null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // ===== أعداد الدار (للمدير/المشرف) أو ملخص الحلقة (للشيخ) =====
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(isManager ? Icons.apartment_outlined : Icons.groups_2_outlined,
                        color: AppTheme.primaryColor, size: 20),
                    const SizedBox(width: 8),
                    Text(isManager ? 'نظرة عامة على الدار' : 'ملخص حلقتي',
                        style: const TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 15)),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 20,
                  runSpacing: 12,
                  children: [
                    if (isManager) ...[
                      _Metric(
                          label: 'الطلاب',
                          value: '${roleCounts['students'] ?? 0}'),
                      _Metric(
                          label: 'المشايخ',
                          value: '${roleCounts['teachers'] ?? 0}'),
                      _Metric(
                          label: 'المشرفون',
                          value: '${roleCounts['admins'] ?? 0}'),
                      _Metric(
                          label: 'أولياء الأمور',
                          value: '${roleCounts['parents'] ?? 0}'),
                    ],
                    if (b['groups'] != null)
                      _Metric(
                          label: isManager ? 'الحلقات' : 'حلقاتي',
                          value: '${b['groups']}'),
                    _Metric(
                      label: 'متوسط الدرجات',
                      value: b['averageScore'] != null
                          ? '${b['averageScore']}'
                          : '—',
                    ),
                  ],
                ),
                if (mastered['percent'] != null) ...[
                  const Divider(height: 24),
                  Text(
                    isManager
                        ? 'نسبة إنجاز الأجزاء في الدار'
                        : 'نسبة إنجاز الأجزاء في الحلقة',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: LinearProgressIndicator(
                      value: ((mastered['percent'] ?? 0) as num) / 100,
                      minHeight: 10,
                      backgroundColor: Colors.grey.withValues(alpha: 0.2),
                      valueColor: const AlwaysStoppedAnimation(
                          AppTheme.primaryColor),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${mastered['pairs'] ?? 0} من ${mastered['capacity'] ?? 0} '
                    '(${mastered['percent']}%) — مجموع الأجزاء المُتقنة لكل الطلاب',
                    style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                  ),
                ],
              ],
            ),
          ),
        ),

        // ===== توزيع الحفظ على الأجزاء الثلاثين =====
        if (dist.any((d) => (d['students'] ?? 0) > 0))
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: const [
                      Icon(Icons.bar_chart, color: AppTheme.primaryColor, size: 20),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text('توزيع الحفظ على الأجزاء',
                            style: TextStyle(
                                fontWeight: FontWeight.bold, fontSize: 15)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text('عدد الطلاب الذين أتقنوا كل جزء',
                      style: TextStyle(fontSize: 11, color: Colors.grey[600])),
                  const SizedBox(height: 12),
                  _PartsBars(dist: dist),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _Metric extends StatelessWidget {
  final String label;
  final String value;
  const _Metric({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(value,
            style: const TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.bold,
                color: AppTheme.primaryColor)),
        Text(label, style: const TextStyle(fontSize: 11)),
      ],
    );
  }
}

/// أعمدة أفقية بسيطة لتوزيع الحفظ (بلا مكتبات إضافية)
class _PartsBars extends StatelessWidget {
  final List<Map<String, dynamic>> dist;
  const _PartsBars({required this.dist});

  @override
  Widget build(BuildContext context) {
    final maxV = dist.fold<int>(
        0, (m, d) => ((d['students'] ?? 0) as num).toInt() > m
            ? ((d['students'] ?? 0) as num).toInt()
            : m);
    if (maxV == 0) return const SizedBox.shrink();

    return Column(
      children: dist.map((d) {
        final part = d['part'];
        final n = ((d['students'] ?? 0) as num).toInt();
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            children: [
              SizedBox(
                width: 46,
                child: Text('ج$part',
                    style: const TextStyle(fontSize: 11),
                    textAlign: TextAlign.center),
              ),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: n / maxV,
                    minHeight: 12,
                    backgroundColor: Colors.grey.withValues(alpha: 0.15),
                    valueColor: AlwaysStoppedAnimation(
                      n == 0
                          ? Colors.transparent
                          : AppTheme.primaryColor.withValues(alpha: 0.75),
                    ),
                  ),
                ),
              ),
              SizedBox(
                width: 34,
                child: Text('$n',
                    style: const TextStyle(
                        fontSize: 11, fontWeight: FontWeight.bold),
                    textAlign: TextAlign.center),
              ),
            ],
          ),
        );
      }).toList(),
    );
  }
}

/// وتيرة الدار: كم جزءاً أنجزت الدار كل شهر وكم طالباً كان نشِطاً.
class _InstitutePace extends StatelessWidget {
  final Map pace;
  const _InstitutePace({required this.pace});

  static const _short = [
    'ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون',
    'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'
  ];

  @override
  Widget build(BuildContext context) {
    final months = List<Map<String, dynamic>>.from(
        (pace['months'] as List? ?? const [])
            .map((e) => Map<String, dynamic>.from(e)));
    if (months.isEmpty) return const SizedBox.shrink();

    final maxParts = months.fold<int>(
        0, (mx, m) => ((m['parts'] ?? 0) as int) > mx ? m['parts'] as int : mx);
    final best = pace['bestMonth'] as Map?;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.insights_outlined,
                    color: AppTheme.primaryColor, size: 20),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text('وتيرة الدار',
                      style: TextStyle(
                          fontWeight: FontWeight.bold, fontSize: 15)),
                ),
                Text('${pace['totalPartsThisYear'] ?? 0} جزءاً / سنة',
                    style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor)),
              ],
            ),
            const SizedBox(height: 14),
            SizedBox(
              height: 96,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: months.map((m) {
                  final parts = (m['parts'] ?? 0) as int;
                  final active = (m['activeStudents'] ?? 0) as int;
                  final h = maxParts == 0 ? 0.0 : (parts / maxParts) * 60.0;
                  return Expanded(
                    child: Tooltip(
                      message: '${m['month']}\n$parts جزءاً · $active طالباً نشِطاً',
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          if (parts > 0)
                            Text('$parts',
                                style: const TextStyle(
                                    fontSize: 9,
                                    fontWeight: FontWeight.bold)),
                          Container(
                            margin:
                                const EdgeInsets.symmetric(horizontal: 1.5),
                            height: h < 3 ? 3 : h,
                            decoration: BoxDecoration(
                              color: parts == 0
                                  ? Colors.grey[300]
                                  : AppTheme.primaryColor,
                              borderRadius: BorderRadius.circular(3),
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            _short[((m['monthNumber'] ?? 1) as int) - 1],
                            style: TextStyle(
                                fontSize: 8, color: Colors.grey[600]),
                          ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
            const SizedBox(height: 6),
            Text(
              best != null && (best['parts'] ?? 0) > 0
                  ? 'الأجزاء المُنجَزة شهرياً — أفضل شهر ${best['month']} '
                      'بـ ${best['parts']} جزءاً'
                  : 'الأجزاء المُنجَزة شهرياً — آخر 12 شهراً',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ],
        ),
      ),
    );
  }
}

/// الطلاب المتعثرون: من لم يُنجز جزءاً منذ المدة التي يحدّدها الخادم.
class _SlumpCard extends StatelessWidget {
  final Map slump;
  const _SlumpCard({required this.slump});

  @override
  Widget build(BuildContext context) {
    final count = (slump['count'] ?? 0) as int;
    final total = (slump['totalStudents'] ?? 0) as int;
    if (total == 0) return const SizedBox.shrink();

    final days = slump['thresholdDays'] ?? 30;
    final percent = slump['percent'] ?? 0;
    final students = List<Map<String, dynamic>>.from(
        (slump['students'] as List? ?? const [])
            .map((e) => Map<String, dynamic>.from(e)));
    final ok = count == 0;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: ok
          ? Colors.green.withValues(alpha: 0.06)
          : Colors.orange.withValues(alpha: 0.08),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  ok ? Icons.check_circle_outline : Icons.warning_amber_rounded,
                  color: ok ? Colors.green : Colors.orange,
                  size: 20,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    ok
                        ? 'كل الطلاب نشِطون'
                        : '$count من $total طالباً بلا إنجاز منذ $days يوماً',
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 14),
                  ),
                ),
                if (!ok)
                  Text('$percent%',
                      style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          color: Colors.orange,
                          fontSize: 16)),
              ],
            ),
            if (!ok) ...[
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: students
                    .map((st) => ActionChip(
                          label: Text('${st['name']}',
                              style: const TextStyle(fontSize: 12)),
                          avatar: const Icon(Icons.person_outline, size: 15),
                          onPressed: () => context.push(
                              '/reports/student/${st['id']}'
                              '?name=${Uri.encodeComponent('${st['name']}')}'),
                        ))
                    .toList(),
              ),
              if (count > students.length) ...[
                const SizedBox(height: 6),
                Text('و${count - students.length} طالباً آخرين',
                    style: TextStyle(fontSize: 11, color: Colors.grey[700])),
              ],
              const SizedBox(height: 8),
              Text('اضغط على اسم الطالب لفتح تقريره ومتابعة سبب الفتور',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            ],
          ],
        ),
      ),
    );
  }
}
