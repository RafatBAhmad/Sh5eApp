import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// لوحة إعدادات الدار للمدير/المشرف: إعدادات الفصل + الإعلان + القوانين
class DarSettingsScreen extends StatefulWidget {
  const DarSettingsScreen({super.key});

  @override
  State<DarSettingsScreen> createState() => _DarSettingsScreenState();
}

class _DarSettingsScreenState extends State<DarSettingsScreen> {
  final _api = ApiService();
  bool _loading = true;

  // إعدادات الفصل
  final _thresholdC = TextEditingController();
  final _belowMonthsC = TextEditingController();
  final _belowSessionsC = TextEditingController();
  final _aboveMonthsC = TextEditingController();
  final _aboveSessionsC = TextEditingController();

  // تواريخ الفصل الدراسي الحالي
  DateTime? _termStart;
  DateTime? _termEnd;

  // قاعدة العلامات: الشيخ يعدّ الأخطاء والتطبيق يحسب العلامة
  final _passScoreC = TextEditingController();
  final _openC = TextEditingController();
  final _hesitationC = TextEditingController();
  final _promptC = TextEditingController();
  bool _gradingEnabled = true;

  // الإعلان
  final _bannerTitleC = TextEditingController();
  final _bannerBodyC = TextEditingController();
  bool _bannerActive = false;

  // القوانين
  List<String> _rules = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [
      _thresholdC, _belowMonthsC, _belowSessionsC, _aboveMonthsC,
      _aboveSessionsC, _passScoreC, _openC, _hesitationC, _promptC,
      _bannerTitleC, _bannerBodyC
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final res = await _api.get('/institutes/me', requiresAuth: true);
      if (res['success'] == true && mounted) {
        final d = res['data'] ?? {};
        final sr = d['semesterRules'] ?? {};
        _thresholdC.text = '${sr['thresholdJuz'] ?? 15}';
        _belowMonthsC.text = '${sr['belowMonths'] ?? 4}';
        _belowSessionsC.text = '${sr['belowSessions'] ?? 24}';
        _aboveMonthsC.text = '${sr['atOrAboveMonths'] ?? 2}';
        _aboveSessionsC.text = '${sr['atOrAboveSessions'] ?? 12}';
        _termStart = _parseDate(sr['termStartDate']);
        _termEnd = _parseDate(sr['termEndDate']);
        final gr = d['gradingRules'] ?? {};
        _passScoreC.text = '${gr['passScore'] ?? 60}';
        _openC.text = '${gr['openPenalty'] ?? 5}';
        _hesitationC.text = '${gr['hesitationPenalty'] ?? 3}';
        _promptC.text = '${gr['promptPenalty'] ?? 2}';
        _gradingEnabled = gr['enabled'] != false;
        final banner = d['banner'] ?? {};
        _bannerTitleC.text = (banner['title'] ?? '').toString();
        _bannerBodyC.text = (banner['body'] ?? '').toString();
        _bannerActive = banner['active'] == true;
        _rules = (d['rules'] as List?)
                ?.map((r) => (r['text'] ?? '').toString())
                .where((t) => t.isNotEmpty)
                .toList() ??
            [];
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  DateTime? _parseDate(dynamic v) {
    if (v == null) return null;
    return DateTime.tryParse(v.toString())?.toLocal();
  }

  String _fmtDate(DateTime? d) {
    if (d == null) return 'غير محدّد';
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/${d.day.toString().padLeft(2, '0')}';
  }

  Future<void> _pickDate({required bool isStart}) async {
    final now = DateTime.now();
    final initial = isStart
        ? (_termStart ?? now)
        : (_termEnd ?? _termStart ?? now);
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(now.year - 2),
      lastDate: DateTime(now.year + 3),
      helpText: isStart ? 'تاريخ بداية الفصل' : 'تاريخ نهاية الفصل',
    );
    if (picked == null) return;
    setState(() {
      if (isStart) {
        _termStart = picked;
        // إن كانت النهاية قبل البداية نُلغيها
        if (_termEnd != null && !_termEnd!.isAfter(picked)) _termEnd = null;
      } else {
        _termEnd = picked;
      }
    });
  }

  Future<void> _saveSemester() async {
    if (_termStart != null && _termEnd != null &&
        !_termEnd!.isAfter(_termStart!)) {
      showAppSnackBar(context, 'تاريخ نهاية الفصل يجب أن يكون بعد بدايته',
          isError: true);
      return;
    }
    try {
      final res = await _api.put('/institutes/me/semester-rules', {
        'thresholdJuz': int.tryParse(_thresholdC.text) ?? 15,
        'belowMonths': int.tryParse(_belowMonthsC.text) ?? 4,
        'belowSessions': int.tryParse(_belowSessionsC.text) ?? 24,
        'atOrAboveMonths': int.tryParse(_aboveMonthsC.text) ?? 2,
        'atOrAboveSessions': int.tryParse(_aboveSessionsC.text) ?? 12,
        'termStartDate': _termStart?.toIso8601String(),
        'termEndDate': _termEnd?.toIso8601String(),
      }, requiresAuth: true);
      if (!mounted) return;
      showAppSnackBar(context,
          res['success'] == true ? 'تم حفظ إعدادات الفصل' : (res['message'] ?? 'خطأ'),
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحفظ', isError: true);
    }
  }

  Future<void> _saveGrading() async {
    try {
      final res = await _api.put('/institutes/me/grading-rules', {
        // double لا int: الوزن قد يكون رُبعَ درجة
        'passScore': double.tryParse(_passScoreC.text) ?? 60,
        'openPenalty': double.tryParse(_openC.text) ?? 5,
        'hesitationPenalty': double.tryParse(_hesitationC.text) ?? 3,
        'promptPenalty': double.tryParse(_promptC.text) ?? 2,
        'enabled': _gradingEnabled,
      }, requiresAuth: true);
      if (!mounted) return;
      showAppSnackBar(
          context,
          res['success'] == true
              ? 'تم حفظ قاعدة العلامات'
              : (res['message'] ?? 'خطأ'),
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحفظ', isError: true);
    }
  }

  /// مثالٌ حيّ بالأوزان المكتوبة الآن — يرى المشرف أثر ضبطه قبل حفظه
  String get _gradingExample {
    final open = double.tryParse(_openC.text) ?? 0;
    final hes = double.tryParse(_hesitationC.text) ?? 0;
    final prompt = double.tryParse(_promptC.text) ?? 0;
    final pass = double.tryParse(_passScoreC.text) ?? 60;
    final raw = (100 - (2 * open + hes + prompt)).clamp(0, 100).toDouble();
    // بلا أصفارٍ زائدة: ٩٧ لا ٩٧٫٠، و٩٧٫٢٥ كما هي
    final score = raw == raw.roundToDouble()
        ? raw.toStringAsFixed(0)
        : raw.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '');
    return 'مثال: فتحان وتعتّة وتنبيه ← $score من 100 '
        '(${raw >= pass ? 'ناجح' : 'راسب'})';
  }

  /// حقل وزنٍ في قاعدة العلامات — يُعيد بناء المثال الحيّ مع كل حرف.
  ///
  /// يقبل الكسر: دارٌ تجعل التنبيه رُبعَ درجة، وdigitsOnly كانت تمنع
  /// النقطة أصلاً فلا تُكتب ٠٫٢٥. ويقبل الصفر: وزنٌ معدوم يعني أن الدار
  /// لا تعدّ هذا النوع، فيختفي عدّاده من صفحة التسميع.
  Widget _gradeField(TextEditingController c, String label, String hint) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: TextField(
          controller: c,
          keyboardType:
              const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            // رقمٌ عشريّ بنقطةٍ واحدة على الأكثر وخانتين بعدها
            FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d{0,2}')),
          ],
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: label,
            helperText: hint,
            isDense: true,
          ),
        ),
      );

  Widget _dateField(String label, DateTime? value,
      {required VoidCallback onPick, VoidCallback? onClear}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(child: Text(label)),
          if (value != null && onClear != null)
            IconButton(
              icon: const Icon(Icons.close, size: 18, color: Colors.red),
              tooltip: 'مسح',
              onPressed: onClear,
            ),
          OutlinedButton.icon(
            icon: const Icon(Icons.event, size: 18),
            label: Text(_fmtDate(value)),
            onPressed: onPick,
          ),
        ],
      ),
    );
  }

  Future<void> _saveBanner() async {
    try {
      final res = await _api.put('/institutes/me/banner', {
        'title': _bannerTitleC.text.trim(),
        'body': _bannerBodyC.text.trim(),
        'active': _bannerActive,
      }, requiresAuth: true);
      if (!mounted) return;
      showAppSnackBar(context,
          res['success'] == true ? 'تم حفظ الإعلان' : (res['message'] ?? 'خطأ'),
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحفظ', isError: true);
    }
  }

  Future<void> _saveRules() async {
    try {
      final res = await _api.put('/institutes/me/rules', {
        'rules': _rules
            .asMap()
            .entries
            .map((e) => {'text': e.value, 'order': e.key})
            .toList(),
      }, requiresAuth: true);
      if (!mounted) return;
      showAppSnackBar(context,
          res['success'] == true ? 'تم حفظ القوانين' : (res['message'] ?? 'خطأ'),
          isError: res['success'] != true);
    } catch (_) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحفظ', isError: true);
    }
  }

  Future<void> _addOrEditRule({int? index}) async {
    final controller = TextEditingController(text: index != null ? _rules[index] : '');
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(index != null ? 'تعديل قانون' : 'إضافة قانون'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLines: 3,
          decoration: const InputDecoration(hintText: 'نص القانون'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, controller.text.trim()),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (text == null || text.isEmpty) return;
    setState(() {
      if (index != null) {
        _rules[index] = text;
      } else {
        _rules.add(text);
      }
    });
  }

  Widget _numField(String label, TextEditingController c) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(child: Text(label)),
          SizedBox(
            width: 80,
            child: TextField(
              controller: c,
              keyboardType: TextInputType.number,
              textAlign: TextAlign.center,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(isDense: true),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('إعدادات الدار')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // إعدادات الفصل
                _sectionCard(
                  icon: Icons.calendar_month_outlined,
                  title: 'إعدادات الفصل الدراسي',
                  child: Column(
                    children: [
                      const Text(
                        'قواعد افتراضية حسب عدد الأجزاء المحفوظة (قابلة للتجاوز لكل حلقة/طالب).',
                        style: TextStyle(fontSize: 12, color: Colors.grey),
                      ),
                      const SizedBox(height: 8),
                      _numField('حدّ الأجزاء الفاصل', _thresholdC),
                      const Divider(),
                      const Align(
                        alignment: Alignment.centerRight,
                        child: Text('أقل من الحدّ:',
                            style: TextStyle(fontWeight: FontWeight.bold)),
                      ),
                      _numField('عدد الأشهر', _belowMonthsC),
                      _numField('عدد اللقاءات', _belowSessionsC),
                      const Divider(),
                      const Align(
                        alignment: Alignment.centerRight,
                        child: Text('الحدّ فأكثر:',
                            style: TextStyle(fontWeight: FontWeight.bold)),
                      ),
                      _numField('عدد الأشهر', _aboveMonthsC),
                      _numField('عدد اللقاءات', _aboveSessionsC),
                      const Divider(),
                      const Align(
                        alignment: Alignment.centerRight,
                        child: Text('تواريخ الفصل الحالي:',
                            style: TextStyle(fontWeight: FontWeight.bold)),
                      ),
                      const Align(
                        alignment: Alignment.centerRight,
                        child: Text(
                          'تُستخدم لحساب اللقاءات المنقضية والمتبقية.',
                          style: TextStyle(fontSize: 11, color: Colors.grey),
                        ),
                      ),
                      _dateField('بداية الفصل', _termStart,
                          onPick: () => _pickDate(isStart: true),
                          onClear: () => setState(() => _termStart = null)),
                      _dateField('نهاية الفصل', _termEnd,
                          onPick: () => _pickDate(isStart: false),
                          onClear: () => setState(() => _termEnd = null)),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                            onPressed: _saveSemester,
                            child: const Text('حفظ إعدادات الفصل')),
                      ),
                    ],
                  ),
                ),

                // قاعدة العلامات
                _sectionCard(
                  icon: Icons.rule_outlined,
                  title: 'احتساب العلامة من الأخطاء',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        'الشيخ يعدّ ما وقع في التسميع، والتطبيق يحسب العلامة '
                        'من 100 ويحكم بالنجاح.',
                        style:
                            TextStyle(fontSize: 12, color: Colors.grey[600]),
                      ),
                      const SizedBox(height: 12),
                      _gradeField(_passScoreC, 'علامة النجاح',
                          'ما دونها راسب'),
                      _gradeField(_openC, 'خصم الفتح',
                          'توقّف فلقّنه الشيخ الكلمة التالية'),
                      _gradeField(_hesitationC, 'خصم التعتّة',
                          'تردّد وتلعثم ثم مضى'),
                      _gradeField(_promptC, 'خصم التنبيه',
                          'نبّهه على لحنٍ يسير فصحّحه'),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color:
                              AppTheme.primaryColor.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(_gradingExample,
                            style: const TextStyle(
                                fontSize: 12, fontWeight: FontWeight.bold)),
                      ),
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text('الاحتساب التلقائي'),
                        subtitle: const Text(
                            'إن أُطفئ كتب الشيخ العلامة بيده',
                            style: TextStyle(fontSize: 11)),
                        value: _gradingEnabled,
                        onChanged: (v) => setState(() => _gradingEnabled = v),
                      ),
                      ElevatedButton(
                          onPressed: _saveGrading,
                          child: const Text('حفظ قاعدة العلامات')),
                    ],
                  ),
                ),

                // الإعلان العام
                _sectionCard(
                  icon: Icons.campaign_outlined,
                  title: 'الإعلان العام',
                  child: Column(
                    children: [
                      TextField(
                        controller: _bannerTitleC,
                        decoration: const InputDecoration(labelText: 'العنوان'),
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _bannerBodyC,
                        maxLines: 3,
                        decoration: const InputDecoration(labelText: 'نص الإعلان'),
                      ),
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text('تفعيل الإعلان'),
                        value: _bannerActive,
                        onChanged: (v) => setState(() => _bannerActive = v),
                      ),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                            onPressed: _saveBanner,
                            child: const Text('حفظ الإعلان')),
                      ),
                    ],
                  ),
                ),

                // القوانين
                _sectionCard(
                  icon: Icons.gavel_outlined,
                  title: 'قوانين الدار',
                  child: Column(
                    children: [
                      ..._rules.asMap().entries.map((e) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            dense: true,
                            leading: Text('${e.key + 1}',
                                style: const TextStyle(
                                    fontWeight: FontWeight.bold)),
                            title: Text(e.value),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                    icon: const Icon(Icons.edit_outlined, size: 20),
                                    onPressed: () => _addOrEditRule(index: e.key)),
                                IconButton(
                                    icon: const Icon(Icons.delete_outline,
                                        size: 20, color: Colors.red),
                                    onPressed: () =>
                                        setState(() => _rules.removeAt(e.key))),
                              ],
                            ),
                          )),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton.icon(
                          onPressed: () => _addOrEditRule(),
                          icon: const Icon(Icons.add),
                          label: const Text('إضافة قانون'),
                        ),
                      ),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                            onPressed: _saveRules,
                            child: const Text('حفظ القوانين')),
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }

  Widget _sectionCard(
      {required IconData icon, required String title, required Widget child}) {
    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, color: AppTheme.primaryColor),
                const SizedBox(width: 8),
                Text(title,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 16)),
              ],
            ),
            const SizedBox(height: 12),
            child,
          ],
        ),
      ),
    );
  }
}
