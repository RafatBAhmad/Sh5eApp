import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/term_plan.dart';
import '../../providers/auth_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/arabic_plural.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// لقاءات الطالب في فصله، بطاقةً بطاقة.
///
/// وهذا ما وصفته الدار: «اللقاءات العشرون كبطاقاتٍ تحت بعض، المنجزُ
/// الحاضرُ بالأخضر ولونٌ عاديّ مع إشارةٍ للقاء الذي لم يأتِ بعد، وداخل
/// البطاقة تفاصيل اللقاء كاملة».
///
/// وحفظُ اللقاء ومراجعتُه في بطاقةٍ واحدة لأنهما لقاءٌ واحد: الطالب لا
/// يحضر مرّتين. ومن سمّع أحدَهما دون الآخر فبطاقتُه «منجَزة جزئياً» —
/// حالٌ ثالثةٌ لا هي إتمامٌ ولا غياب.
class MeetingsScreen extends StatefulWidget {
  final String studentId;
  final String studentName;

  const MeetingsScreen({
    super.key,
    required this.studentId,
    this.studentName = '',
  });

  @override
  State<MeetingsScreen> createState() => _MeetingsScreenState();
}

class _MeetingsScreenState extends State<MeetingsScreen> {
  MeetingsReport? _report;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// من يعدّل اللقاء: المدير والمشرف والشيخ — والخادمُ يفصل، وإخفاءُ
  /// الزرّ راحةٌ للعين لا حماية
  bool get _canEdit {
    final role = context.read<AuthProvider>().user?.role ?? '';
    return role == 'super_admin' || role == 'admin' || role == 'teacher';
  }

  /// **تعديلُ اللقاء بكبسةٍ مطوّلة على بطاقته.**
  ///
  /// وكان لا يُعدَّل إلّا من شاشة الخطة: يقرأ الشيخُ البطاقةَ فيرى فيها
  /// ما يريد تصحيحه ولا سبيلَ له إليه من موضعه. واللقاءُ مسارانِ قد
  /// يفترقان، فيُسأل عن أيّهما قبل أن يُعدَّل.
  Future<void> _edit(MeetingCard meeting) async {
    final sides = <String, MeetingSide>{
      if (meeting.memorize != null) 'الحفظ': meeting.memorize!,
      if (meeting.review != null) 'المراجعة': meeting.review!,
    };
    if (sides.isEmpty) return;

    MeetingSide? side;
    if (sides.length == 1) {
      side = sides.values.first;
    } else {
      side = await showAppSheet<MeetingSide>(
        context,
        builder: (ctx) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: Text('اللقاء ${meeting.index} — أيَّ مسارٍ تعدّل؟',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
              ),
              const Divider(height: 1),
              for (final e in sides.entries)
                ListTile(
                  leading: Icon(
                    e.key == 'الحفظ'
                        ? Icons.menu_book_outlined
                        : Icons.replay_outlined,
                    color: AppTheme.primaryColor,
                  ),
                  title: Text(e.key),
                  subtitle: Text(e.value.rangeWithSurah),
                  onTap: () => Navigator.pop(ctx, e.value),
                ),
            ],
          ),
        ),
      );
    }
    if (side == null || !mounted) return;
    await _sideActions(meeting, side);
  }

  Future<void> _sideActions(MeetingCard meeting, MeetingSide side) async {
    final provider = context.read<StudyPlanProvider>();
    await showAppSheet(
      context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 14),
              child: Text(
                'اللقاء ${meeting.index} — ${side.rangeWithSurah}',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.grade_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('وضع العلامة'),
              subtitle: Text(side.score != null
                  ? 'العلامة الآن ${side.score}'
                  : 'من صفر إلى مئة — والكسور مقبولة'),
              onTap: () {
                Navigator.pop(ctx);
                _scoreDialog(meeting, side);
              },
            ),
            ListTile(
              leading: const Icon(Icons.edit_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('تعديل المدى'),
              subtitle: Text('المدى الآن ${side.rangeLabel}'),
              onTap: () {
                Navigator.pop(ctx);
                _rangeDialog(meeting, side);
              },
            ),
            /// **«سمّع أقلَّ من مقرَّره».**
            ///
            /// وكان الشيخُ لا يجد لها باباً: حقلا المدى صحيحان لا كسرَ
            /// فيهما، فمن قُرِّرت لطالبه صفحةٌ فحفظ نصفَها إمّا أن
            /// يُتمَّه على صفحةٍ كاملة — **فيضيع النقصُ وتسبق الخطةُ
            /// صاحبَها** — أو يَدَع اللقاءَ معلَّقاً وليس كذلك.
            if (side.pages > 0.5)
              ListTile(
                leading: const Icon(Icons.hourglass_bottom_outlined,
                    color: AppTheme.secondaryColor),
                title: const Text('سمّع أقلَّ من مقرَّره'),
                subtitle: const Text('يُرحَّل الباقي إلى اللقاء الذي يليه',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(ctx);
                  _partialDialog(meeting, side);
                },
              ),
            /// **«سمّع آياتٍ معدودة».**
            ///
            /// قال صاحبُ الدار: «الطالبُ لا يفهم نصفَ صفحة». والصفحةُ
            /// فيها عشرُ آياتٍ وقد حفظ ثمانياً، فالنقصُ آيتان — **وقد
            /// تكونان سطراً وقد تكونان نصفَ صفحةٍ أو أكثر**، فلا يَصدُق
            /// فيهما مكيالُ النصف. ورقمُ الآية مكتوبٌ في مصحفه.
            ///
            /// ولا يُفتَح لمقرَّرٍ طرفُه نصفُ صفحة: لا تُعرَف آياتُه
            /// يقيناً (`assignedAyahs == null`)، فلا يُعرَض بابٌ يُردّ.
            if ((side.assignedAyahs ?? 0) > 1)
              ListTile(
                leading: const Icon(Icons.format_list_numbered_rtl,
                    color: AppTheme.secondaryColor),
                title: const Text('سمّع آياتٍ معدودة'),
                subtitle: Text(
                    'مقرَّرُه ${ayahCount(side.assignedAyahs!)} — ويُرحَّل الباقي',
                    style: const TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(ctx);
                  _ayahDialog(meeting, side);
                },
              ),
            // **«تمّ» بلا علامة.**
            //
            // وكان وضعُ العلامة هو البابَ الوحيد إلى إتمام اللقاء —
            // والخادمُ يُتمّه بها. فمن أراد أن يُثبت أنّ طالبَه سمّع ولا
            // يريد أن يضع له رقماً لم يجد له باباً، فيضع رقماً لا يعنيه
            // أو يَدَع اللقاءَ معلَّقاً وليس كذلك.
            if (side.status != 'done')
              ListTile(
                leading: const Icon(Icons.check_circle_outline,
                    color: AppTheme.primaryColor),
                title: const Text('تسجيله منجَزاً'),
                subtitle: const Text('بلا علامة — وتُوضَع بعدُ إن شئت',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(ctx);
                  _apply(() => provider.updateItem(
                      side.progressId, meeting.index, status: 'done'));
                },
              ),
            ListTile(
              leading:
                  const Icon(Icons.event_busy_outlined, color: Colors.orange),
              title: const Text('تسجيل غياب'),
              subtitle: const Text(
                  'المادّة لا تضيع — تُقسَم على اللقاءات المتبقية',
                  style: TextStyle(fontSize: 12)),
              onTap: () {
                Navigator.pop(ctx);
                _apply(() => provider.updateItem(
                    side.progressId, meeting.index, status: 'absent'));
              },
            ),
            if (side.status != 'pending')
              ListTile(
                leading: const Icon(Icons.undo, color: Colors.grey),
                title: const Text('إرجاعه غير منفَّذ'),
                onTap: () {
                  Navigator.pop(ctx);
                  _apply(() => provider.updateItem(
                      side.progressId, meeting.index,
                      status: 'pending', clearScore: true));
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _scoreDialog(MeetingCard meeting, MeetingSide side) async {
    final controller =
        TextEditingController(text: side.score?.toString() ?? '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('علامة اللقاء ${meeting.index}'),
        content: TextField(
          controller: controller,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(labelText: 'من ١٠٠'),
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
    );
    if (ok != true || !mounted) return;
    final text = controller.text.trim();
    final n = num.tryParse(text);
    if (text.isNotEmpty && (n == null || n < 0 || n > 100)) {
      showAppSnackBar(context, 'العلامة من صفر إلى مئة', isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(() => provider.updateItem(side.progressId, meeting.index,
        score: n, clearScore: text.isEmpty));
  }

  /// **تسجيلُ ما حفظه الطالبُ فعلاً — وقد يكون أقلَّ من مقرَّره.**
  ///
  /// والمكيالُ النصف: هو ما يراه الشيخُ والطالبُ في المصحف — سبعةُ
  /// أسطرٍ ثمّ ستّة — وهو المكيالُ القائمُ في الخطط المقسومة أنصافاً،
  /// فلا يُستحدَث مكيالٌ جديد.
  ///
  /// والباقي يُرحَّل: اللقاءُ الذي يليه يبدأ من حيث وقف، **فلا يُعيد
  /// الطالبُ ما حفظ** ولا يضيع النقص.
  Future<void> _partialDialog(MeetingCard meeting, MeetingSide side) async {
    final assigned = side.pages;
    // أنصافُ مقرَّره: من نصفٍ إلى ما قُرِّر له كلِّه
    final steps = <num>[];
    for (var h = 1; h <= (assigned * 2).round(); h += 1) {
      steps.add(h / 2);
    }
    if (steps.isEmpty) return;
    num done = steps.first;
    final scoreC = TextEditingController();

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: Text('ما حفظه في اللقاء ${meeting.index}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('المقرَّر: ${side.rangeLabel} — ${side.pagesLabel}',
                  style: TextStyle(fontSize: 12, color: Colors.grey[600])),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final s in steps)
                    ChoiceChip(
                      label: Text(pageCount(s),
                          style: const TextStyle(fontSize: 12)),
                      selected: done == s,
                      onSelected: (_) => setInner(() => done = s),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: scoreC,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  labelText: 'العلامة (اختياري)',
                  hintText: 'من ١٠٠',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                done >= assigned
                    ? 'سمّع مقرَّرَه كاملاً'
                    : 'ويُرحَّل ${pageCount(assigned - done)} إلى ما بعده',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
            ],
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
    if (go != true || !mounted) return;

    final text = scoreC.text.trim();
    final n = num.tryParse(text);
    if (text.isNotEmpty && (n == null || n < 0 || n > 100)) {
      showAppSnackBar(context, 'العلامة من صفر إلى مئة', isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(() => provider.updateItem(side.progressId, meeting.index,
        donePages: done, score: n));
  }

  /// **ما حفظه الطالبُ فعلاً — بالآية.**
  ///
  /// «الخطةُ صفحةٌ بكلّ لقاء، أتى الطالبُ وعليه صفحةٌ داخلها عشرُ آياتٍ
  /// وهو حافظٌ ثمانياً فقط — فكيف أسجّلها؟»
  ///
  /// فيختار الشيخُ العددَ الذي حفظه من مقرَّره، ويُقال له كم يُرحَّل.
  /// **والعددُ من بداية مقرَّره لا من أوّل الصفحة** — يحسبه الخادم.
  Future<void> _ayahDialog(MeetingCard meeting, MeetingSide side) async {
    final assigned = side.assignedAyahs ?? 0;
    if (assigned < 1) return;
    // يبدأ من منتصف مقرَّره: أقربُ ما يُظَنّ، ويُعدَّل بكبسة
    // ولا `clamp`: نوعُها المُعلَن `num` فلا تُسنَد إلى `int` بلا تحويل،
    // و`assigned ≥ 2` ههنا (شرطُ فتح الباب) فالقسمةُ في المدى أصلاً
    int done = (assigned / 2).round();
    final scoreC = TextEditingController();

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: Text('ما حفظه في اللقاء ${meeting.index}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('المقرَّر: ${side.rangeLabel}',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600])),
                Text('وفيه ${ayahCount(assigned)}',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600])),
                const SizedBox(height: 10),
                Row(
                  children: [
                    IconButton(
                      tooltip: 'أنقص',
                      icon: const Icon(Icons.remove_circle_outline),
                      onPressed: done <= 0
                          ? null
                          : () => setInner(() => done -= 1),
                    ),
                    Expanded(
                      child: Text(
                        ayahCount(done),
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                            fontSize: 18, fontWeight: FontWeight.bold),
                      ),
                    ),
                    IconButton(
                      tooltip: 'زِد',
                      icon: const Icon(Icons.add_circle_outline),
                      onPressed: done >= assigned
                          ? null
                          : () => setInner(() => done += 1),
                    ),
                  ],
                ),
                // والمنزلقُ لمن مقرَّرُه كثيرٌ: ثلاثون آيةً لا تُبلَغ كبسةً كبسة
                if (assigned > 1)
                  Slider(
                    value: done.toDouble(),
                    min: 0,
                    max: assigned.toDouble(),
                    divisions: assigned,
                    label: '$done',
                    onChanged: (v) => setInner(() => done = v.round()),
                  ),
                TextField(
                  controller: scoreC,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'العلامة (اختياري)',
                    hintText: 'من ١٠٠',
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  done >= assigned
                      ? 'سمّع مقرَّرَه كاملاً'
                      : done == 0
                          ? 'حضر ولم يُسمِّع — تعود مادّتُه كلُّها'
                          : 'ويُرحَّل ${ayahCount(assigned - done)} '
                              'إلى اللقاء الذي يليه',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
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
    if (go != true || !mounted) return;

    final text = scoreC.text.trim();
    final n = num.tryParse(text);
    if (text.isNotEmpty && (n == null || n < 0 || n > 100)) {
      showAppSnackBar(context, 'العلامة من صفر إلى مئة', isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(() => provider.updateItem(side.progressId, meeting.index,
        doneAyahs: done, score: n));
  }

  /// اختيارُ نصفِ الصفحة — أعلاها أو أسفلها، كما يراه في المصحف
  Widget _halfPick(String label, int value, ValueChanged<int> onPick) => Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Row(
          children: [
            SizedBox(
              width: 86,
              child: Text(label, style: const TextStyle(fontSize: 12)),
            ),
            for (final v in [0, 1])
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text(v == 0 ? 'الأعلى' : 'الأسفل',
                      style: const TextStyle(fontSize: 12)),
                  selected: value == v,
                  onSelected: (_) => onPick(v),
                ),
              ),
          ],
        ),
      );

  Future<void> _rangeDialog(MeetingCard meeting, MeetingSide side) async {
    final from = TextEditingController(
        text: '${side.newFromPage ?? side.fromPage}');
    final to =
        TextEditingController(text: '${side.newToPage ?? side.toPage}');
    /// **ومواضعُ الأنصاف تُكتَب مع المدى.**
    ///
    /// فمقرَّرٌ يبدأ من أسفل صفحةٍ أو ينتهي عند أعلاها أمرٌ قائمٌ في
    /// الجداول المقسومة أنصافاً، وكان التحريرُ يمحوها ويُعيد الصفحةَ
    /// كاملةً — فيُرفَع المقرَّرُ على صاحبه بنصفٍ لم يُرِده الشيخ.
    ///
    /// و«الصفحة كاملةً» تمحوهما جميعاً، فيرجع المقرَّرُ صفحاتٍ تامّة.
    bool halves = side.fromHalf != null && side.toHalf != null;
    int fh = side.fromHalf ?? 0;
    int th = side.toHalf ?? 1;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: Text('مدى اللقاء ${meeting.index}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: from,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'من صفحة'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: to,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'إلى صفحة'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                value: halves,
                onChanged: (v) => setInner(() => halves = v),
                title: const Text('تحديد أنصاف الصفحات',
                    style: TextStyle(fontSize: 13)),
              ),
              if (halves) ...[
                _halfPick('يبدأ من', fh, (v) => setInner(() => fh = v)),
                _halfPick('ينتهي عند', th, (v) => setInner(() => th = v)),
              ],
            ],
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
    if (ok != true || !mounted) return;
    final a = int.tryParse(from.text.trim());
    final b = int.tryParse(to.text.trim());
    if (a == null || b == null || a < 1 || b > 604 || a > b) {
      showAppSnackBar(context, 'المدى من ١ إلى ٦٠٤ والبداية قبل النهاية',
          isError: true);
      return;
    }
    // ونصفٌ ينتهي قبل أن يبدأ لا مدىً له
    if (halves && (a * 2 + fh) > (b * 2 + th)) {
      showAppSnackBar(context, 'النهاية قبل البداية — راجِع الأنصاف',
          isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(() => provider.updateItem(side.progressId, meeting.index,
        fromPage: a, toPage: b,
        fromHalf: halves ? fh : null,
        toHalf: halves ? th : null,
        clearHalves: !halves));
  }

  /// يُنفَّذ التعديلُ ثم يُعاد تحميلُ البطاقات: إعادةُ التوزيع قد تُزحزح
  /// لقاءاتٍ أخرى، فلا تُحدَّث بطاقةٌ ويبقى ما حولها على قديمه
  Future<void> _apply(Future<bool> Function() action) async {
    final ok = await action();
    if (!mounted) return;
    if (!ok) {
      showAppSnackBar(
          context,
          context.read<StudyPlanProvider>().error ?? 'تعذّر التعديل',
          isError: true);
      return;
    }
    await _load();
    if (mounted) showAppSnackBar(context, 'تم الحفظ');
  }

  /// **اللقاءاتُ التي فاتت ولم تُسجَّل** — معلَّقةٌ ومضى تاريخُها.
  ///
  /// وهي حالُ المنضمِّ في منتصف الفصل: يجد أمامه لقاءاتٍ لم تُعقَد له،
  /// وحالُ من غاب ولم يُسجَّل غيابُه.
  List<MeetingCard> get _overdue {
    final all = _report?.meetings ?? const <MeetingCard>[];
    final today = DateTime.now();
    return all.where((m) {
      if (!m.isPending && !m.isPartial) return false;
      final at = m.plannedDate;
      if (at == null) return false;
      // والتاريخُ مبنيٌّ بـUTC، فيُقارَن بيومٍ مثلِه
      return at.isBefore(DateTime.utc(today.year, today.month, today.day));
    }).toList();
  }

  /// **استدراكُ ما فات دفعةً واحدة.**
  ///
  /// «سمّع له السبقَ مرّةً واحدةً وجمعهنّ» — وكان ذلك يلزمه كبسةً
  /// لكلّ لقاءٍ ولكلّ مسار: تسعةُ لقاءاتٍ فاتت في مسارَين ثمانيةَ عشرَ
  /// حواراً. فيُجمَع في واحد.
  Future<void> _catchUp() async {
    final due = _overdue;
    if (due.isEmpty) return;
    final controller = TextEditingController();
    var upTo = due.length;

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: const Text('استدراك ما فات'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'فاتَه ${due.length} لقاءً مضى تاريخُها ولم تُسجَّل — '
                'من اللقاء ${due.first.index} إلى ${due.last.index}.',
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 12),
              // ولا يُلزَم باستدراكها كلِّها: قد يكون سمّع بعضَها
              // ولا مُنزلِقَ لواحد: `Slider` يشترط أن يكون أدناه دون
              // أقصاه، ولو استويا لَسقط
              if (due.length > 1) ...[
                Text('كم لقاءً تستدرك؟ (من أوّلها)',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600])),
                Slider(
                  value: upTo.toDouble(),
                  min: 1,
                  max: due.length.toDouble(),
                  divisions: due.length - 1,
                  label: '$upTo',
                  onChanged: (v) => setInner(() => upTo = v.round()),
                ),
              ],
              const SizedBox(height: 4),
              TextField(
                controller: controller,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  labelText: 'علامةٌ لها جميعاً (اختياري)',
                  hintText: 'من ١٠٠ — واتركها فارغةً لتُسجَّل بلا علامة',
                  isDense: true,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('تسجيلها منجَزة')),
          ],
        ),
      ),
    );
    if (go != true || !mounted) return;

    final text = controller.text.trim();
    final n = num.tryParse(text);
    if (text.isNotEmpty && (n == null || n < 0 || n > 100)) {
      showAppSnackBar(context, 'العلامة من صفر إلى مئة', isError: true);
      return;
    }

    final provider = context.read<StudyPlanProvider>();
    var failed = 0;
    // **ويُستدرَك المساران معاً**: اللقاءُ الواحد حفظٌ ومراجعة، ومن
    // استدرك أحدَهما بقي الآخرُ معلَّقاً فبقيت الفجوةُ على حالها
    for (final m in due.take(upTo)) {
      for (final side in [m.memorize, m.review]) {
        if (side == null || side.status != 'pending') continue;
        final ok = await provider.updateItem(
          side.progressId,
          m.index,
          status: 'done',
          score: n,
        );
        if (!ok) failed += 1;
      }
    }
    if (!mounted) return;
    await _load();
    if (!mounted) return;
    showAppSnackBar(
      context,
      failed == 0
          ? 'استُدرِك ما فات'
          : 'استُدرِك ما أمكن — وتعذّر $failed منها',
      isError: failed > 0,
    );
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final provider = context.read<StudyPlanProvider>();
    final report = await provider.fetchMeetings(widget.studentId);
    if (!mounted) return;
    setState(() {
      _loading = false;
      _report = report;
      _error = report == null ? (provider.error ?? 'تعذّر جلب اللقاءات') : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text(widget.studentName.isEmpty
            ? 'اللقاءات'
            : 'لقاءات ${widget.studentName}'),
        actions: [
          if (_canEdit && _overdue.isNotEmpty)
            IconButton(
              tooltip: 'استدراك ما فات',
              icon: const Icon(Icons.playlist_add_check),
              onPressed: _catchUp,
            ),
        ],
      ),
      body: _body(),
    );
  }

  Widget _body() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return ErrorRetry(message: _error!, onRetry: _load);
    }
    final report = _report;
    if (report == null || report.isEmpty) {
      return const EmptyState(
        icon: Icons.event_note_outlined,
        message: 'لا لقاءات بعد.\nتُنشأ حين تُسنَد خطةُ الحلقة إلى الطالب.',
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: padSafeBottom(context, const EdgeInsets.fromLTRB(12, 12, 12, 24)),
        itemCount: report.meetings.length + 1,
        // مسافةٌ بين البطاقات كما طُلب — تُقرأ كلُّ بطاقةٍ وحدها
        separatorBuilder: (_, __) => const SizedBox(height: 10),
        itemBuilder: (_, i) => i == 0
            ? _Summary(report: report)
            : _MeetingCardTile(
                meeting: report.meetings[i - 1],
                onEdit: _canEdit ? () => _edit(report.meetings[i - 1]) : null,
              ),
      ),
    );
  }
}

/// حصيلةُ الفصل فوق البطاقات: كم انعقد وكم بقي
class _Summary extends StatelessWidget {
  final MeetingsReport report;
  const _Summary({required this.report});

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (report.termTitle.isNotEmpty)
              Text(report.termTitle,
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 15)),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: LinearProgressIndicator(
                value: report.progress,
                minHeight: 8,
                backgroundColor: Colors.grey.withValues(alpha: 0.2),
                valueColor: const AlwaysStoppedAnimation(AppTheme.primaryColor),
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                _pill('${report.total} لقاءً', AppTheme.primaryColor),
                _pill('${report.done} منجَز', AppTheme.successColor),
                if (report.partial > 0)
                  _pill('${report.partial} جزئي', AppTheme.secondaryColor),
                if (report.absent > 0)
                  _pill('${report.absent} غياب', AppTheme.errorColor),
                _pill('${report.pending} باقٍ', Colors.blueGrey),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _pill(String text, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Text(text,
            style: TextStyle(
                fontSize: 12, color: color, fontWeight: FontWeight.bold)),
      );
}

/// بطاقةُ لقاءٍ واحد: حالُه ولونُه، وتفاصيلُ مسارَيه داخلَه
class _MeetingCardTile extends StatelessWidget {
  final MeetingCard meeting;

  /// كبسةٌ مطوّلة تفتح تعديلَ اللقاء — و`null` لمن لا يملك التعديل
  final VoidCallback? onEdit;

  const _MeetingCardTile({required this.meeting, this.onEdit});

  /// لونُ الحال: الأخضر للمنجَز، والأحمر للغياب، والذهبي للجزئي،
  /// واللون العاديّ لما لم يأتِ بعد
  Color get _color {
    if (meeting.isDone) return AppTheme.successColor;
    if (meeting.isAbsent) return AppTheme.errorColor;
    if (meeting.isPartial) return AppTheme.secondaryColor;
    return meeting.isNext ? AppTheme.accentColor : Colors.blueGrey;
  }

  IconData get _icon {
    if (meeting.isDone) return Icons.check_circle;
    if (meeting.isAbsent) return Icons.cancel_outlined;
    if (meeting.isPartial) return Icons.adjust;
    return meeting.isNext ? Icons.play_circle_outline : Icons.schedule;
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final color = _color;
    final when = meeting.whenLabel;

    // **وتُفتَح بكبسةٍ عاديّةٍ كما تُفتَح بمطوّلة.**
    //
    // وكانت المطوّلةُ وحدَها، ودليلُها سطرٌ رماديٌّ بحجم ١٠٫٥ أسفلَ
    // البطاقة. فمن كبس كبسةً عاديّةً لم يقع شيءٌ فظنّ التعديلَ ممتنعاً.
    return GestureDetector(
      onTap: onEdit,
      onLongPress: onEdit,
      child: Container(
        decoration: BoxDecoration(
          color: meeting.isPending && !meeting.isNext
              ? Theme.of(context).cardColor
              : color.withValues(alpha: dark ? 0.16 : 0.08),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: meeting.isNext
                ? color
                : color.withValues(alpha: meeting.isPending ? 0.25 : 0.5),
            // إشارةُ اللقاء القادم: إطارٌ أعرض — تُرى قبل أن يُقرأ النص
            width: meeting.isNext ? 2 : 1,
          ),
        ),
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(_icon, color: color, size: 22),
                const SizedBox(width: 8),
                Text('اللقاء ${meeting.index}',
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 15)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    meeting.statusLabel,
                    style: TextStyle(
                        fontSize: 12,
                        color: color,
                        fontWeight: FontWeight.bold),
                  ),
                ),
                if (meeting.score != null)
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: color.withValues(alpha: 0.18),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text('${meeting.score}',
                        style: TextStyle(
                            fontSize: 12,
                            color: color,
                            fontWeight: FontWeight.bold)),
                  ),
              ],
            ),
            // **وموعدُ اللقاء تحت رقمه**: «الخميس ٢٠٢٦/٠٧/٠٢». وكان يُقرأ
            // «اللقاء ٧» ولا يُدرى متى هو، وإنّما كان يظهر تاريخُ ما انعقد
            // منها فقط — فالباقي أرقامٌ بلا مواعيد.
            if (when.isNotEmpty) ...[
              const SizedBox(height: 4),
              Row(
                children: [
                  Icon(Icons.event_outlined, size: 13, color: Colors.grey[600]),
                  const SizedBox(width: 4),
                  Text(
                    when,
                    style: TextStyle(fontSize: 11.5, color: Colors.grey[600]),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 10),
            _side('الحفظ', Icons.menu_book_outlined, meeting.memorize),
            if (meeting.memorize != null && meeting.review != null)
              const SizedBox(height: 8),
            _side('المراجعة', Icons.replay_outlined, meeting.review),
            if (onEdit != null) ...[
              const SizedBox(height: 6),
              Text('اكبس للتعديل',
                  style: TextStyle(fontSize: 10.5, color: Colors.grey[500])),
            ],
          ],
        ),
      ),
    );
  }

  /// تفاصيلُ مسارٍ داخل البطاقة — المدى والكمية والعلامة والملاحظة
  Widget _side(String label, IconData icon, MeetingSide? side) {
    if (side == null) return const SizedBox.shrink();
    final sideColor = side.isDone
        ? AppTheme.successColor
        : (side.isAbsent ? AppTheme.errorColor : Colors.blueGrey);

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 16, color: sideColor),
        const SizedBox(width: 6),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text('$label: ',
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.bold)),
                  Expanded(
                    child: Text(
                      // ومعه اسمُ السورة: «الصفحة ٥٤٢ — المجادلة».
                      // فبطاقةُ اللقاء تقول ما يُحفَظ لا رقمَه وحده
                      side.isTest
                          ? 'اختبار ${side.testNumber ?? ''} — ${side.rangeWithSurah}'
                          : side.rangeWithSurah,
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                  if (side.score != null)
                    Text('${side.score}',
                        style: TextStyle(
                            fontSize: 12,
                            color: sideColor,
                            fontWeight: FontWeight.bold)),
                ],
              ),
              Row(
                children: [
                  Text(side.pagesLabel,
                      style: TextStyle(fontSize: 11, color: Colors.grey[600])),
                  if (side.part != null) ...[
                    const SizedBox(width: 8),
                    Text('الجزء ${side.part}',
                        style:
                            TextStyle(fontSize: 11, color: Colors.grey[600])),
                  ],
                  if (side.edited) ...[
                    const SizedBox(width: 8),
                    Text('عُدّل',
                        style: TextStyle(
                            fontSize: 11, color: AppTheme.secondaryColor)),
                  ],
                ],
              ),
              if (side.note.isNotEmpty)
                Text(side.note,
                    style: TextStyle(fontSize: 11, color: Colors.grey[700])),
            ],
          ),
        ),
      ],
    );
  }
}
