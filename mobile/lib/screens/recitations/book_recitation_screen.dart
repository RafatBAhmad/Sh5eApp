import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/plan_schedule.dart';
import '../../models/user_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../providers/report_provider.dart';
import '../../utils/time_format.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/member_picker.dart';

/// شاشة حجز موعد تسميع
class BookRecitationScreen extends StatefulWidget {
  const BookRecitationScreen({super.key});

  @override
  State<BookRecitationScreen> createState() => _BookRecitationScreenState();
}

class _BookRecitationScreenState extends State<BookRecitationScreen> {
  final _notesController = TextEditingController();

  User? _selectedStudent;
  User? _selectedTeacher;
  DateTime _selectedDate = DateTime.now().add(const Duration(days: 1));
  TimeOfDay _selectedTime = const TimeOfDay(hour: 10, minute: 0);
  final Set<int> _selectedParts = {};
  bool _submitting = false;

  // نوع الجلسة: memorization (حفظ) أو block_review أو cumulative_review (سرد)
  String _kind = 'memorization';
  int _reviewFrom = 1;
  int _reviewTo = 5;

  // حالة مسار السرد للطالب المختار — لاقتراح السرد المستحق
  Map<String, dynamic>? _sard;

  /// لقاء اليوم من جدول الخطة — تُملأ منه المادّة فيضع الشيخ العلامة فقط
  List<PlanProgress> _planNext = const [];
  /// اللقاء الذي طُبِّق — به تُربط الجلسة فتُختم علامتُها في الجدول
  PlanProgress? _appliedPlan;
  bool _loadingSard = false;

  // وضع محتوى التسميع: أجزاء أو مقاطع (سورة/آيات)
  bool _passagesMode = false;
  final List<Map<String, dynamic>> _passages = [];
  final _surahController = TextEditingController();
  final _fromAyahController = TextEditingController();
  final _toAyahController = TextEditingController();

  List<User> _students = [];
  List<User> _teachers = [];
  bool _loadingMembers = true;

  bool get _isReview => _kind != 'memorization';

  /// السرد المستحق على الطالب الآن (يمنع الانتقال للجزء التالي قبل اجتيازه)
  Map? get _dueSard {
    if (_sard?['isBlocked'] != true) return null;
    final due = _sard?['blockedBy'];
    return due is Map ? due : null;
  }

  Future<void> _loadSard() async {
    final student = _selectedStudent;
    if (student == null) {
      setState(() => _sard = null);
      return;
    }
    setState(() {
      _sard = null;
      _loadingSard = true;
    });
    final sard = await context.read<ReportProvider>().fetchStudentSard(student.id);
    if (!mounted) return;
    setState(() {
      _sard = sard;
      _loadingSard = false;
    });
    await _loadPlanNext(student.id);
  }

  /// جلبُ لقاء اليوم من الجدول — بأفضل جهد: من لا خطّة له يحجز كما كان
  Future<void> _loadPlanNext(String studentId) async {
    final list = await context.read<StudyPlanProvider>().nextItems(studentId);
    if (!mounted) return;
    setState(() {
      _planNext = list;
      _appliedPlan = null;
    });
  }

  /// تطبيق مادّة اللقاء: الجدول بالصفحات والحجز بالأجزاء، فنختار
  /// أجزاء المدى — والصفحات تُرسَل كما هي فيُعرف ما سُمّع بالضبط
  void _applyPlanItem(PlanProgress s) {
    final item = s.next;
    if (item == null) return;
    setState(() {
      _kind = 'memorization';
      _passagesMode = false;
      _selectedParts
        ..clear()
        ..addAll({
          for (var p = item.fromPage; p <= item.toPage; p++) _partOfPage(p)
        });
      _appliedPlan = s;
    });
  }

  /// رقم الجزء الذي تقع فيه الصفحة — أوائل صفحات الأجزاء في مصحف
  /// المدينة (الأجزاء متفاوتة، فلا تُقسَّم ٦٠٤ على ٣٠)
  static const _partStarts = [
    1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
    201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
    402, 422, 442, 462, 482, 502, 522, 542, 562, 582
  ];

  static int _partOfPage(int page) {
    for (var n = 30; n >= 1; n--) {
      if (page >= _partStarts[n - 1]) return n;
    }
    return 1;
  }

  /// يملأ الشاشة بالسرد المستحق مباشرة
  void _applyDueSard() {
    final due = _dueSard;
    if (due == null) return;
    setState(() {
      _kind = due['type'] == 'cumulative_review'
          ? 'cumulative_review'
          : 'block_review';
      _reviewFrom = (due['from'] as num?)?.toInt() ?? 1;
      _reviewTo = (due['to'] as num?)?.toInt() ?? _reviewFrom;
    });
  }

  /// فكّ ربط لقاء الخطة متى مُسّت المادّة بيد الشيخ.
  ///
  /// الربط يختم علامة الجلسة في اللقاء المربوط. فلو طبّق الشيخ مادّة
  /// اللقاء ثم بدّل الأجزاء أو نوع الجلسة، لخُتمت علامةُ ما سُمّع
  /// فعلاً في لقاءٍ مادّتُه غيرُها. فالربط لا يبقى إلا ما بقيت مادّته.
  void _unlinkPlan() {
    if (_appliedPlan != null) _appliedPlan = null;
  }

  void _changeKind(String kind) {
    setState(() {
      _unlinkPlan();
      _kind = kind;
      if (kind == 'cumulative_review') {
        // السرد التراكمي يبدأ دائماً من الجزء الأول
        _reviewFrom = 1;
        if (_reviewTo < 1) _reviewTo = 10;
      }
      if (_reviewTo < _reviewFrom) _reviewTo = _reviewFrom;
    });
  }

  void _addPassage() {
    final surah = _surahController.text.trim();
    if (surah.isEmpty) {
      showAppSnackBar(context, 'اكتب اسم السورة', isError: true);
      return;
    }
    setState(() {
      _unlinkPlan();
      _passages.add({
        'surah': surah,
        if (_fromAyahController.text.trim().isNotEmpty)
          'fromAyah': int.tryParse(_fromAyahController.text.trim()),
        if (_toAyahController.text.trim().isNotEmpty)
          'toAyah': int.tryParse(_toAyahController.text.trim()),
      });
      _surahController.clear();
      _fromAyahController.clear();
      _toAyahController.clear();
    });
  }

  @override
  void initState() {
    super.initState();
    _loadMembers();
  }

  @override
  void dispose() {
    _notesController.dispose();
    _surahController.dispose();
    _fromAyahController.dispose();
    _toAyahController.dispose();
    super.dispose();
  }

  Future<void> _loadMembers() async {
    final memberProvider = context.read<MemberProvider>();
    final auth = context.read<AuthProvider>();

    // من يجوز حجز جلسة معهم — يحسبها الخادم بنطاق العضو، وتشمل الشيخ
    // الذي ينتسب طالباً لحلقة غيره (وكان لا يظهر في قائمة الطلاب)
    await memberProvider.fetchPartners();
    if (!mounted) return;

    final me = auth.user;
    final self = me == null
        ? null
        : User(
            id: me.id,
            name: '${me.name} (أنت)',
            phoneNumber: me.phoneNumber,
            role: me.role,
          );

    setState(() {
      // الطرفان من القائمة نفسها: التسميع بين عضوين لا بين دورين
      final all = <User>[if (self != null) self, ...memberProvider.partners];
      _students = all;
      _teachers = all;

      // الافتراض المعقول: من ليس إدارةً غالباً طرفٌ في الجلسة —
      // الشيخ يستمع، والطالب يسمّع. ويبقى للجميع تغييره.
      if (self != null && me?.canManage != true) {
        if (me?.isTeacher == true) {
          _selectedTeacher = self;
        } else {
          _selectedStudent = self;
        }
      }
      _loadingMembers = false;
    });
  }

  /// عضوٌ في صورة عنصر منتقٍ — بصورته ودوره ليُميَّز المتشابهون بالأسماء
  PickerItem _asItem(User u) => PickerItem(
        id: u.id,
        name: u.name,
        subtitle: u.roleArabic,
        avatar: u.avatar,
      );

  User? _byId(List<User> from, String id) {
    for (final u in from) {
      if (u.id == id) return u;
    }
    return null;
  }

  String get _timeString {
    final h = _selectedTime.hour.toString().padLeft(2, '0');
    final m = _selectedTime.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  Future<void> _submit() async {
    if (_selectedStudent == null) {
      showAppSnackBar(context, 'اختر من يُسمِّع', isError: true);
      return;
    }
    if (_selectedTeacher == null) {
      showAppSnackBar(context, 'اختر من يستمع', isError: true);
      return;
    }
    if (_selectedStudent!.id == _selectedTeacher!.id) {
      showAppSnackBar(context, 'لا يسمّع العضو لنفسه — اختر مستمعاً آخر',
          isError: true);
      return;
    }
    if (_isReview) {
      if (_reviewFrom > _reviewTo) {
        showAppSnackBar(context, 'نطاق السرد غير صحيح: «من» أكبر من «إلى»',
            isError: true);
        return;
      }
    } else if (_passagesMode && _passages.isEmpty) {
      showAppSnackBar(context, 'أضف مقطعاً واحداً على الأقل (سورة/آيات)',
          isError: true);
      return;
    } else if (!_passagesMode && _selectedParts.isEmpty) {
      showAppSnackBar(context, 'اختر جزءاً واحداً على الأقل', isError: true);
      return;
    }

    setState(() => _submitting = true);

    final provider = context.read<RecitationProvider>();
    final success = await provider.createRecitation(
      studentId: _selectedStudent!.id,
      teacherId: _selectedTeacher!.id,
      partNumbers: (_isReview || _passagesMode)
          ? const []
          : (_selectedParts.toList()..sort()),
      passages: (_isReview || !_passagesMode) ? const [] : _passages,
      scheduledDate: _selectedDate,
      scheduledTime: _timeString,
      notes: _notesController.text.trim(),
      kind: _kind,
      reviewFrom: _isReview ? _reviewFrom : null,
      reviewTo: _isReview ? _reviewTo : null,
      pageFrom: _appliedPlan?.next?.fromPage,
      pageTo: _appliedPlan?.next?.toPage,
      planProgressId: _appliedPlan?.id,
      planItemIndex: _appliedPlan?.next?.index,
    );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (success) {
      showAppSnackBar(context, 'تم حجز موعد التسميع بنجاح');
      context.pop();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('حجز موعد تسميع')),
      body: _loadingMembers
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: padSafeBottom(context, const EdgeInsets.all(16)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // اختيار الطالب — بحثٌ بالاسم، فالدار فيها عشرات الطلاب
                  MemberPickerField(
                    label: 'من يُسمِّع',
                    helperText: 'الطالب أو الشيخ — التسميع بين أي عضوين',
                    icon: Icons.school_outlined,
                    pickerTitle: 'من يُسمِّع',
                    value: _selectedStudent == null
                        ? null
                        : _asItem(_selectedStudent!),
                    // من اختير مستمعاً لا يُعرض مسمِّعاً: لا يسمّع المرء لنفسه
                    items: _students
                        .where((s) => s.id != _selectedTeacher?.id)
                        .map(_asItem)
                        .toList(),
                    onChanged: (picked) {
                      setState(() =>
                          _selectedStudent = _byId(_students, picked.id));
                      _loadSard();
                    },
                  ),
                  const SizedBox(height: 16),

                  // اختيار الشيخ
                  MemberPickerField(
                    label: 'من يستمع',
                    icon: Icons.hearing_outlined,
                    pickerTitle: 'من يستمع',
                    value: _selectedTeacher == null
                        ? null
                        : _asItem(_selectedTeacher!),
                    items: _teachers
                        .where((t) => t.id != _selectedStudent?.id)
                        .map(_asItem)
                        .toList(),
                    onChanged: (picked) => setState(
                        () => _selectedTeacher = _byId(_teachers, picked.id)),
                  ),
                  const SizedBox(height: 16),

                  // التاريخ والوقت
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          icon: const Icon(Icons.calendar_today, size: 18),
                          label: Text(intl.DateFormat('yyyy/MM/dd')
                              .format(_selectedDate)),
                          onPressed: () async {
                            final picked = await showDatePicker(
                              context: context,
                              initialDate: _selectedDate,
                              firstDate: DateTime.now(),
                              lastDate: DateTime.now()
                                  .add(const Duration(days: 365)),
                            );
                            if (picked != null) {
                              setState(() => _selectedDate = picked);
                            }
                          },
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: OutlinedButton.icon(
                          icon: const Icon(Icons.access_time, size: 18),
                          label: Text(formatHourMinute12(
                              _selectedTime.hour, _selectedTime.minute)),
                          onPressed: () async {
                            final picked = await showTimePicker(
                              context: context,
                              initialTime: _selectedTime,
                              builder: (c, child) => MediaQuery(
                                data: MediaQuery.of(c)
                                    .copyWith(alwaysUse24HourFormat: false),
                                child: child!,
                              ),
                            );
                            if (picked != null) {
                              setState(() => _selectedTime = picked);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // نوع الجلسة: تسميع حفظ أم سرد (كتلة/تراكمي)
                  Text(
                    'نوع الجلسة',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                  ),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(
                        value: 'memorization',
                        label: Text('حفظ'),
                        icon: Icon(Icons.menu_book_outlined, size: 16),
                      ),
                      ButtonSegment(
                        value: 'block_review',
                        label: Text('سرد كتلة'),
                        icon: Icon(Icons.layers_outlined, size: 16),
                      ),
                      ButtonSegment(
                        value: 'cumulative_review',
                        label: Text('سرد تراكمي'),
                        icon: Icon(Icons.all_inclusive, size: 16),
                      ),
                    ],
                    selected: {_kind},
                    showSelectedIcon: false,
                    onSelectionChanged: (s) => _changeKind(s.first),
                  ),

                  // السرد المستحق على الطالب — يقترحه بضغطة واحدة
                  if (_loadingSard)
                    const Padding(
                      padding: EdgeInsets.only(top: 12),
                      child: LinearProgressIndicator(minHeight: 2),
                    )
                  else if (_dueSard != null)
                    _DueSardBanner(due: _dueSard!, onApply: _applyDueSard),
                  // مادّة اليوم من الخطة — تُطبَّق بكبسة فلا يبحث الشيخ
                  // عن موضع الطالب في كل لقاء
                  for (final s in _planNext)
                    _PlanNextBanner(
                      schedule: s,
                      applied: _appliedPlan?.id == s.id,
                      onApply: () => _applyPlanItem(s),
                    ),
                  const SizedBox(height: 16),

                  if (_isReview) ...[
                    Text(
                      'نطاق السرد',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<int>(
                            value: _reviewFrom,
                            decoration: const InputDecoration(
                                labelText: 'من الجزء', isDense: true),
                            items: List.generate(30, (i) => i + 1)
                                .map((n) => DropdownMenuItem(
                                    value: n, child: Text('$n')))
                                .toList(),
                            // السرد التراكمي يبدأ دائماً من الجزء الأول
                            onChanged: _kind == 'cumulative_review'
                                ? null
                                : (v) => setState(() {
                                      _reviewFrom = v ?? 1;
                                      if (_reviewTo < _reviewFrom) {
                                        _reviewTo = _reviewFrom;
                                      }
                                    }),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: DropdownButtonFormField<int>(
                            value: _reviewTo,
                            decoration: const InputDecoration(
                                labelText: 'إلى الجزء', isDense: true),
                            items: List.generate(30, (i) => i + 1)
                                .map((n) => DropdownMenuItem(
                                    value: n, child: Text('$n')))
                                .toList(),
                            onChanged: (v) => setState(() {
                              _reviewTo = v ?? _reviewFrom;
                              if (_reviewTo < _reviewFrom) {
                                _reviewFrom = _reviewTo;
                              }
                            }),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      _kind == 'cumulative_review'
                          ? 'سرد تراكمي: يسرد الطالب من الجزء 1 إلى $_reviewTo في جلسة واحدة.'
                          : 'سرد كتلة: يسرد الطالب الأجزاء $_reviewFrom–$_reviewTo في جلسة واحدة.',
                      style: TextStyle(fontSize: 12, color: Colors.grey[700]),
                    ),
                  ] else ...[
                    // محتوى التسميع: أجزاء أو مقاطع (سورة/آيات)
                    Text(
                      'محتوى التسميع',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                    ),
                    const SizedBox(height: 8),
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: false, label: Text('أجزاء')),
                        ButtonSegment(
                            value: true, label: Text('سورة / آيات')),
                      ],
                      selected: {_passagesMode},
                      onSelectionChanged: (s) =>
                          setState(() {
                            _unlinkPlan();
                            _passagesMode = s.first;
                          }),
                    ),
                    const SizedBox(height: 12),

                    if (!_passagesMode) ...[
                      Text('الأجزاء المراد تسميعها (${_selectedParts.length})',
                          style: TextStyle(color: Colors.grey[700])),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: List.generate(30, (i) {
                          final partNumber = i + 1;
                          final selected = _selectedParts.contains(partNumber);
                          return FilterChip(
                            label: Text('$partNumber'),
                            tooltip: AppConstants.juzNames[partNumber],
                            selected: selected,
                            onSelected: (value) {
                              setState(() {
                                if (value) {
                                  _unlinkPlan();
                                  _selectedParts.add(partNumber);
                                } else {
                                  _unlinkPlan();
                                  _selectedParts.remove(partNumber);
                                }
                              });
                            },
                            selectedColor: AppTheme.primaryColor.withOpacity(0.2),
                            checkmarkColor: AppTheme.primaryColor,
                          );
                        }),
                      ),
                    ] else ...[
                      // إدخال مقطع: سورة + من آية + إلى آية
                      Row(
                        children: [
                          Expanded(
                            flex: 3,
                            child: TextField(
                              controller: _surahController,
                              decoration: const InputDecoration(
                                labelText: 'السورة',
                                hintText: 'البقرة',
                                isDense: true,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _fromAyahController,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(
                                  labelText: 'من', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _toAyahController,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(
                                  labelText: 'إلى', isDense: true),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.add_circle,
                                color: AppTheme.primaryColor),
                            onPressed: _addPassage,
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: _passages.asMap().entries.map((e) {
                          final p = e.value;
                          final range = (p['fromAyah'] != null)
                              ? ' ${p['fromAyah']}${p['toAyah'] != null ? '-${p['toAyah']}' : ''}'
                              : '';
                          return Chip(
                            label: Text('${p['surah']}$range'),
                            onDeleted: () =>
                                setState(() {
                                  _unlinkPlan();
                                  _passages.removeAt(e.key);
                                }),
                          );
                        }).toList(),
                      ),
                    ],
                  ],
                  const SizedBox(height: 20),

                  // ملاحظات
                  TextFormField(
                    controller: _notesController,
                    decoration: const InputDecoration(
                      labelText: 'ملاحظات (اختياري)',
                      prefixIcon: Icon(Icons.notes_outlined),
                    ),
                    maxLines: 2,
                    maxLength: 500,
                  ),
                  const SizedBox(height: 16),

                  ElevatedButton(
                    onPressed: _submitting ? null : _submit,
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: _submitting
                          ? const SizedBox(
                              height: 24,
                              width: 24,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.5,
                                valueColor: AlwaysStoppedAnimation<Color>(
                                    Colors.white),
                              ),
                            )
                          : const Text('تأكيد الحجز',
                              style: TextStyle(fontSize: 16)),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}

/// تنبيه بالسرد المستحق على الطالب — لا ينتقل للجزء التالي قبل اجتيازه
class _DueSardBanner extends StatelessWidget {
  final Map due;
  final VoidCallback onApply;
  const _DueSardBanner({required this.due, required this.onApply});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.orange.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          const Icon(Icons.pending_actions, color: Colors.orange, size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('سردٌ مستحق على الطالب',
                    style: TextStyle(fontSize: 11, color: Colors.orange[800])),
                Text('${due['label'] ?? ''}',
                    style: const TextStyle(
                        fontSize: 13, fontWeight: FontWeight.bold)),
              ],
            ),
          ),
          TextButton(onPressed: onApply, child: const Text('احجزه')),
        ],
      ),
    );
  }
}

/// مادّة اليوم من جدول الخطة — تُطبَّق بكبسة.
///
/// الجدول يقسّم بالصفحات والحجز يختار الأجزاء، فالتطبيق يختار أجزاء
/// المدى ويُرسل الصفحات معها: بها يُعرف ما سُمّع بالضبط، وبها تُختم
/// علامة الجلسة في الجدول فلا يضعها الشيخ مرّتين.
class _PlanNextBanner extends StatelessWidget {
  final PlanProgress schedule;
  final bool applied;
  final VoidCallback onApply;

  const _PlanNextBanner({
    required this.schedule,
    required this.applied,
    required this.onApply,
  });

  @override
  Widget build(BuildContext context) {
    final item = schedule.next;
    if (item == null) return const SizedBox.shrink();

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: applied
          ? AppTheme.successColor.withValues(alpha: 0.10)
          : AppTheme.primaryColor.withValues(alpha: 0.07),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  applied ? Icons.check_circle : Icons.event_note_outlined,
                  size: 18,
                  color: applied
                      ? AppTheme.successColor
                      : AppTheme.primaryColor,
                ),
                const SizedBox(width: 6),
                Text('مادّة اليوم — ${schedule.trackLabel}',
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 14)),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'اللقاء ${item.index}: ${item.title} — ${item.rangeWithSurah}'
              ' (${item.pages} صفحة)',
              style: const TextStyle(fontSize: 13),
            ),
            if (item.newLabel != null)
              Text(item.newLabel!,
                  style: TextStyle(fontSize: 12, color: Colors.grey[700])),
            const SizedBox(height: 8),
            if (applied)
              const Text('طُبِّقت — تُختم علامتها في الجدول تلقائياً',
                  style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic))
            else
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: onApply,
                  icon: const Icon(Icons.playlist_add_check, size: 18),
                  label: const Text('طبّقها'),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
