import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/grading_rules.dart';
import '../../providers/group_provider.dart';
import '../../services/api_service.dart';
import '../../utils/arabic_plural.dart';
import '../../utils/arabic_search.dart';
import '../../utils/number_input.dart';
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

  // قاعدة العلامات في هذه الدار — بها يُحتسب الخصم من عدد الأخطاء
  GradingRules _rules = const GradingRules();

  // بحث بالاسم: الحلقة قد تضمّ عشرات الطلاب، والتمرير إلى اسمٍ بعينه عناء.
  // البحث يُصفّي المعروض فقط — والحفظ يبقى على كل من في الكشف
  final _searchC = TextEditingController();
  String _query = '';

  List<Map<String, dynamic>> get _visible => _query.trim().isEmpty
      ? _sheet
      : _sheet
          .where((e) => arabicMatches('${e['student']?['name'] ?? ''}', _query))
          .toList();

  static const _statuses = [
    ('present', 'حاضر', Colors.green),
    ('absent', 'غائب', Colors.red),
    ('late', 'متأخر', Colors.orange),
    ('excused', 'مستأذن', Colors.blueGrey),
  ];

  @override
  void initState() {
    super.initState();
    _loadRules();
    _loadSheet();
  }

  /// أوزان الأخطاء وعلامة النجاح — بها تُحسب العلامة أمام الشيخ فوراً
  Future<void> _loadRules() async {
    try {
      final res = await ApiService().get('/institutes/me', requiresAuth: true);
      if (res['success'] == true && mounted) {
        setState(() => _rules = GradingRules.fromJson(
            (res['data']?['gradingRules'] as Map?)?.cast<String, dynamic>()));
      }
    } catch (_) {
      // الافتراضي يكفي — والشيخ يكتب العلامة بيده إن لزم
    }
  }

  @override
  void dispose() {
    _searchC.dispose();
    super.dispose();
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

  /// تعبئةُ مقرّر اليوم من خطة الطالب عند تعليمه حاضراً.
  ///
  /// الخادم يُرسل مع الكشف ما تقوله الخطةُ إنه مستحقٌّ اليوم وما يليه،
  /// فيُنقَل إلى الحقول عند الكبس على «حاضر» — قبل أن تُبنى حقولُ
  /// المقدار، إذ تقرأ قيمتَها الأولى مرّةً واحدة.
  ///
  /// **ولا يُكتب فوق ما كتبه الشيخ**: من عدّل المقدار أو سجّل الجلسة
  /// قبلُ يبقى ما عنده. التعبئة اقتراحٌ لا إملاء.
  void _fillFromPlan(Map<String, dynamic> entry) {
    final plan = entry['plan'];
    if (plan is! Map) return;

    void fill(String track, String portionKey, String nextKey) {
      final side = plan[track];
      if (side is! Map) return;

      final portion = entry[portionKey];
      final due = side['due'];
      if (portion is Map &&
          '${portion['amount'] ?? ''}'.trim().isEmpty &&
          due is Map) {
        portion['amount'] = '${due['label'] ?? ''}';
      }

      final next = side['next'];
      if ('${entry[nextKey] ?? ''}'.trim().isEmpty && next is Map) {
        entry[nextKey] = '${next['label'] ?? ''}';
      }
    }

    fill('memorize', 'memorization', 'nextMemorization');
    fill('review', 'review', 'nextReview');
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
        // «الجميع حاضرون» أكثرُ ما يُكبس في الحلقة، فتلزمه التعبئة نفسها
        if (status == 'present' || status == 'late') _fillFromPlan(entry);
      }
    });
  }

  Future<void> _save() async {
    final records = _sheet
        .where((entry) => entry['status'] != null)
        .map((entry) {
          // الغائب والمستأذن لم يحضرا الجلسة: لا تقييم ولا مقدار ولا علامة.
          // نُفرغها هنا لا في الواجهة وحدها، وإلا بقيت قيم كتبها الشيخ ثم
          // بدّل الحالة إلى «مستأذن» فتُحفظ لمن لم يحضر.
          final attended =
              entry['status'] == 'present' || entry['status'] == 'late';
          return {
            'studentId': entry['student']['_id'],
            'status': entry['status'],
            // نرسل المفتاح دائماً: null يعني «امسح التقييم»
            'rating': attended ? entry['rating'] : null,
            'memorization': {
              'amount': attended
                  ? '${entry['memorization']?['amount'] ?? ''}'
                  : '',
              'grade': attended ? (entry['memorization']?['grade']) : null,
              // عدد الأخطاء يُحفظ كما يُحفظ المقدار — منه تُراجَع العلامة
              'errors':
                  attended ? (entry['memorization']?['errors']) : null,
            },
            'review': {
              'amount': attended ? '${entry['review']?['amount'] ?? ''}' : '',
              'grade': attended ? (entry['review']?['grade']) : null,
              'errors': attended ? (entry['review']?['errors']) : null,
            },
            'nextMemorization':
                attended ? '${entry['nextMemorization'] ?? ''}' : '',
            'nextReview': attended ? '${entry['nextReview'] ?? ''}' : '',
          };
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
                if (_sheet.length > 6)
                  Padding(
                    padding:
                        const EdgeInsets.fromLTRB(12, 8, 12, 0),
                    child: TextField(
                      controller: _searchC,
                      decoration: InputDecoration(
                        hintText: 'ابحث عن طالب',
                        prefixIcon: const Icon(Icons.search),
                        isDense: true,
                        suffixIcon: _query.isEmpty
                            ? null
                            : IconButton(
                                icon: const Icon(Icons.close),
                                onPressed: () {
                                  _searchC.clear();
                                  setState(() => _query = '');
                                },
                              ),
                      ),
                      onChanged: (v) => setState(() => _query = v),
                    ),
                  ),
                Expanded(
                  child: _sheet.isEmpty
                      ? const EmptyState(
                          icon: Icons.groups_outlined,
                          message: 'لا يوجد طلاب في هذه الحلقة',
                        )
                      : _visible.isEmpty
                      ? const EmptyState(
                          icon: Icons.search_off,
                          message: 'لا طالب بهذا الاسم',
                        )
                      : ListView.builder(
                          padding: const EdgeInsets.only(bottom: 88),
                          itemCount: _visible.length,
                          itemBuilder: (context, index) {
                            final entry = _visible[index];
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
                                    // اعتذار الطالب إن قدّمه قبل اللقاء —
                                    // خبرٌ للشيخ لا حالةَ حضور: هو من يقرّر
                                    // «مستأذن» أو «غائب» بعد أن يقرأه
                                    if (entry['excuse'] != null)
                                      _ExcuseNote(
                                        excuse: (entry['excuse'] as Map)
                                            .cast<String, dynamic>(),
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
                                            setState(() {
                                              entry['status'] = s.$1;
                                              // «لما أكبس حاضر يظهر ما
                                              // عليه حفظاً ومراجعةً،
                                              // وواجبُ القادمة يُعبَّأ
                                              // تلقائياً» — والحقول بعدُ
                                              // تُعدَّل كما يشاء
                                              if (s.$1 == 'present' ||
                                                  s.$1 == 'late') {
                                                _fillFromPlan(entry);
                                              }
                                            });
                                          },
                                        );
                                      }).toList(),
                                    ),
                                    // ما أنجزه في هذه الجلسة: حفظ ومراجعة
                                    // بمقدارٍ وعلامة، ثم واجب الحلقة القادمة.
                                    // الغائب والمستأذن لم يحضرا الجلسة أصلاً
                                    // فلا تقييم لهما ولا مقدار ولا علامة.
                                    if (entry['status'] == 'present' ||
                                        entry['status'] == 'late') ...[
                                      const Divider(height: 16),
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
                                      // مفتاحٌ لكل طالب: الحقل يحمل حالته
                                      // (متحكّم النصّ)، وبلا مفتاح يُعاد
                                      // استعماله لطالبٍ آخر عند البحث
                                      // فتظهر علامة غيره
                                      _PortionRow(
                                        key: ValueKey(
                                            'mem_${student['_id']}'),
                                        label: 'الحفظ',
                                        icon: Icons.menu_book_outlined,
                                        entry: entry,
                                        field: 'memorization',
                                        rules: _rules,
                                      ),
                                      const SizedBox(height: 6),
                                      _PortionRow(
                                        key: ValueKey(
                                            'rev_${student['_id']}'),
                                        label: 'المراجعة',
                                        icon: Icons.repeat,
                                        entry: entry,
                                        field: 'review',
                                        rules: _rules,
                                      ),
                                      // **ومن أيّ خطةٍ جاء المقرَّر.**
                                      //
                                      // فللطالب جداولُ لا جدول — فرديةٌ
                                      // وحلقةٌ ودار — ويُعبَّأ من
                                      // أَولاها. وبلا اسمها يقرأ الشيخُ
                                      // مقرَّراً لا يدري من أين، فإن
                                      // خالف ظنَّه لم يعرف أين يُصلحه
                                      _PlanSource(plan: entry['plan']),
                                      const SizedBox(height: 10),
                                      Text('واجب الحلقة القادمة',
                                          style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.bold,
                                              color: Colors.grey[700])),
                                      const SizedBox(height: 4),
                                      Row(
                                        children: [
                                          Expanded(
                                            child: _AssignmentField(
                                              // مفتاحٌ لكل طالب كما في
                                              // حقول المقدار: بلا مفتاح
                                              // يُعاد استعمال الحقل عند
                                              // البحث فيُحفظ واجبُ غيره
                                              key: ValueKey(
                                                  'nm_${student['_id']}'),
                                              hint: 'حفظ: صفحة، سورة…',
                                              initial:
                                                  '${entry['nextMemorization'] ?? ''}',
                                              onChanged: (v) =>
                                                  entry['nextMemorization'] = v,
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: _AssignmentField(
                                              key: ValueKey(
                                                  'nr_${student['_id']}'),
                                              hint: 'مراجعة: جزء، حزب…',
                                              initial:
                                                  '${entry['nextReview'] ?? ''}',
                                              onChanged: (v) =>
                                                  entry['nextReview'] = v,
                                            ),
                                          ),
                                        ],
                                      ),
                                      if (entry['dueFromLastSession'] != null)
                                        Padding(
                                          padding:
                                              const EdgeInsets.only(top: 6),
                                          child: Text(
                                            'واجب الحلقة الماضية: '
                                            '${entry['dueFromLastSession']['memorization']}'
                                            '${(entry['dueFromLastSession']['review'] ?? '').isNotEmpty ? ' • مراجعة: ${entry['dueFromLastSession']['review']}' : ''}',
                                            style: TextStyle(
                                                fontSize: 11,
                                                color: Colors.grey[600]),
                                          ),
                                        ),
                                    ],

                                    // بلا هذا السطر يبدو الكشف كأنه بلا حقول
                                    // حفظ ومراجعة: هي لا تظهر قبل اختيار
                                    // الحالة، ولم يكن شيء يقول ذلك
                                    if (entry['status'] == null ||
                                        entry['status'] == 'excused')
                                      Padding(
                                        padding: const EdgeInsets.only(top: 4),
                                        child: Text(
                                          entry['status'] == 'excused'
                                              ? 'المستأذن لم يحضر الجلسة، '
                                                  'فلا تقييم له ولا مقدار حفظ'
                                              : 'اختر «حاضر» لتسجيل مقدار '
                                                  'الحفظ والمراجعة وعلاماتهما '
                                                  'وواجب الحلقة القادمة',
                                          style: TextStyle(
                                              fontSize: 11,
                                              color: Colors.grey[600]),
                                        ),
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

/// اعتذار الطالب عن اللقاء كما يقرؤه الشيخ في الكشف
class _ExcuseNote extends StatelessWidget {
  final Map<String, dynamic> excuse;

  // بلا `key`: لا يُنشأ إلا في موضعٍ واحد فلا يُمرَّر — ووجودُه بلا
  // مُمرِّرٍ تحذيرٌ يُسقط التحليل
  const _ExcuseNote({required this.excuse});

  @override
  Widget build(BuildContext context) {
    final note = '${excuse['note'] ?? ''}'.trim();
    return Container(
      margin: const EdgeInsets.only(top: 6),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: Colors.blueGrey.withOpacity(0.12),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.mail_outline, size: 16, color: Colors.blueGrey),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              'اعتذر مسبقاً: ${excuse['reasonLabel'] ?? ''}'
              '${note.isEmpty ? '' : ' — $note'}',
              style: const TextStyle(fontSize: 12, color: Colors.blueGrey),
            ),
          ),
        ],
      ),
    );
  }
}

/// سطر «مقدار + علامة» للحفظ أو للمراجعة داخل كشف الحضور
class _PortionRow extends StatefulWidget {
  final String label;
  final IconData icon;
  final Map<String, dynamic> entry;
  final String field;

  /// قاعدة الدار — بها يُحتسب الخصم من عدد الأخطاء
  final GradingRules rules;

  const _PortionRow({
    super.key,
    required this.label,
    required this.icon,
    required this.entry,
    required this.field,
    required this.rules,
  });

  @override
  State<_PortionRow> createState() => _PortionRowState();
}

class _PortionRowState extends State<_PortionRow> {
  late final TextEditingController _gradeC;

  /// خريطة القسم داخل سجلّ الطالب — تُحوَّل مرّةً ثم تُعدَّل في مكانها،
  /// فالحفظ يقرأ الخريطة نفسها التي تكتب فيها الواجهة
  Map<String, dynamic> get _portion {
    final raw = widget.entry[widget.field];
    if (raw is Map<String, dynamic>) return raw;
    final converted = <String, dynamic>{};
    if (raw is Map) {
      raw.forEach((k, v) => converted['$k'] = v);
    }
    widget.entry[widget.field] = converted;
    return converted;
  }

  @override
  void initState() {
    super.initState();
    _gradeC = TextEditingController(
        text: _portion['grade'] == null
            ? ''
            : _fmt(_portion['grade'] as num));
  }

  @override
  void dispose() {
    _gradeC.dispose();
    super.dispose();
  }

  static String _fmt(num v) =>
      v == v.roundToDouble() ? '${v.round()}' : '$v';

  int _count(String key) {
    final v = ((_portion['errors'] as Map?) ?? const {})[key];
    final n = int.tryParse('${v ?? 0}') ?? 0;
    return n < 0 ? 0 : n;
  }

  /// تعديل عدد خطأ وإعادة احتساب العلامة — يرى الشيخ الأثر فوراً
  void _bump(String key, int delta) {
    final errors = Map<String, dynamic>.from(
        (_portion['errors'] as Map?) ?? const {});
    final next = (_count(key) + delta).clamp(0, 99);
    errors[key] = next;
    _portion['errors'] = errors;

    if (widget.rules.enabled) {
      final score = widget.rules.score(
        open: _count('open'),
        hesitation: _count('hesitation'),
        prompt: _count('prompt'),
      );
      _portion['grade'] = score;
      // بلا أصفارٍ زائدة في الحقل: ٩٧ لا ٩٧٫٠
      _gradeC.text = GradingRules.fmt(score);
    }
    setState(() {});
  }

  bool get _hasErrors =>
      _count('open') + _count('hesitation') + _count('prompt') > 0 ||
      (_portion['errors'] as Map?)?.isNotEmpty == true;

  @override
  Widget build(BuildContext context) {
    final portion = _portion;
    final passing = widget.rules.passScore;
    final grade = portion['grade'];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(widget.icon, size: 16, color: AppTheme.primaryColor),
            const SizedBox(width: 6),
            SizedBox(
                width: 52,
                child: Text(widget.label,
                    style: const TextStyle(fontSize: 12))),
            Expanded(
              flex: 3,
              child: TextFormField(
                initialValue: '${portion['amount'] ?? ''}',
                style: const TextStyle(fontSize: 13),
                decoration: const InputDecoration(
                  hintText: 'المقدار',
                  isDense: true,
                  contentPadding:
                      EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                ),
                onChanged: (v) => portion['amount'] = v,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextFormField(
                controller: _gradeC,
                style: const TextStyle(fontSize: 13),
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  hintText: 'من 100',
                  isDense: true,
                  contentPadding:
                      EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                ),
                onChanged: (v) {
                  // parseNumber لا tryParse: من كتب «٩٦٫٥» بالعربية كانت
                  // علامته تسقط صامتةً إلى null
                  final n = parseNumber(v);
                  portion['grade'] =
                      (n == null || n < 0 || n > 100) ? null : n;
                },
              ),
            ),
          ],
        ),
        // عدّ الأخطاء: الشيخ لا يفكّر بعلامةٍ وهو يسمع، بل يعدّ ما وقع
        if (widget.rules.enabled)
          Padding(
            padding: const EdgeInsets.only(right: 74, top: 4),
            child: Wrap(
              spacing: 6,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                // ما وزنُه صفرٌ لا تعدّه هذه الدار، فلا يُعرض عدّاده
                if (widget.rules.countsOpen()) _counter('فتح', 'open'),
                if (widget.rules.countsHesitation())
                  _counter('تعتّة', 'hesitation'),
                if (widget.rules.countsPrompt())
                  _counter('تنبيه', 'prompt'),
                if (_hasErrors && grade is num)
                  Text(
                    grade >= passing ? 'ناجح' : 'راسب',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: grade >= passing ? Colors.green : Colors.red,
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _counter(String label, String key) {
    final n = _count(key);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(
        color: AppTheme.primaryColor.withValues(alpha: n > 0 ? 0.14 : 0.05),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            onTap: n > 0 ? () => _bump(key, -1) : null,
            child: Icon(Icons.remove,
                size: 15, color: n > 0 ? null : Colors.grey[400]),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 5),
            child: Text('$label $n',
                style: const TextStyle(
                    fontSize: 11, fontWeight: FontWeight.bold)),
          ),
          InkWell(
            onTap: () => _bump(key, 1),
            child: const Icon(Icons.add, size: 15),
          ),
        ],
      ),
    );
  }
}

/// حقل واجب الحلقة القادمة (حفظ أو مراجعة)
class _AssignmentField extends StatelessWidget {
  final String hint;
  final String initial;
  final ValueChanged<String> onChanged;

  const _AssignmentField({
    super.key,
    required this.hint,
    required this.initial,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      initialValue: initial,
      style: const TextStyle(fontSize: 13),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(fontSize: 12),
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
      ),
      onChanged: onChanged,
    );
  }
}

/// اسمُ الخطة التي جاء منها مقرَّرُ اليوم — ومَن زاحمها.

/// صيغةُ المعدود تتبع عددها — و«٥ خطةٌ أخرى» لحنٌ يقرؤه الشيخ في كلّ
/// بطاقة. والقاعدةُ مكتوبةٌ مرّةً في `arabicCount`، فلا تُعاد هاهنا:
/// نسختان من قاعدةِ نحوٍ واحدةٍ تفترقان عند أوّل تصحيح.
String _rivals(int n) => arabicCount(
      n,
      one: 'خطةٌ أخرى',
      two: 'خطتان أخريان',
      few: 'خططٍ أخرى',
      many: 'خطةً أخرى',
    );

class _PlanSource extends StatelessWidget {
  final dynamic plan;
  const _PlanSource({required this.plan});

  @override
  Widget build(BuildContext context) {
    if (plan is! Map) return const SizedBox.shrink();
    // ويكفي أحدُ المسارين: هما من خطّةٍ واحدةٍ في الغالب، وإن اختلفا
    // ذُكرا معاً
    final names = <String>{};
    var others = 0;
    for (final track in const ['memorize', 'review']) {
      final side = plan[track];
      if (side is! Map) continue;
      final title = '${side['planTitle'] ?? ''}'.trim();
      if (title.isNotEmpty) names.add(title);
      final n = side['otherPlans'];
      if (n is num && n > others) others = n.toInt();
    }
    if (names.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        children: [
          Icon(Icons.assignment_outlined, size: 12, color: Colors.grey[600]),
          const SizedBox(width: 4),
          Expanded(
            child: Text(
              others > 0
                  ? 'من خطة: ${names.join('، ')} — وله ${_rivals(others)}'
                  : 'من خطة: ${names.join('، ')}',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
