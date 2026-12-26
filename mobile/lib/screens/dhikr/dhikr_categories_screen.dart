import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import '../../services/dhikr_reminders.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// أبوابُ الأذكار — أوّلُ شاشةٍ في الباب المفتوح للناس كافّة.
///
/// تُفتح لمن لم يسجّل دخولاً ولمن لا دارَ له: لا حارسَ عليها في الموجّه،
/// ولا طلبَ شبكةٍ يمنع عرضها — النصوص مرفقةٌ في التطبيق.
class DhikrCategoriesScreen extends StatefulWidget {
  const DhikrCategoriesScreen({super.key});

  @override
  State<DhikrCategoriesScreen> createState() => _DhikrCategoriesScreenState();
}

class _DhikrCategoriesScreenState extends State<DhikrCategoriesScreen> {
  Map<String, DhikrReminder> _reminders = const {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
    _loadReminders();
  }

  Future<void> _loadReminders() async {
    final all = await DhikrReminders.instance.load();
    if (mounted) setState(() => _reminders = Map.of(all));
  }

  Future<void> _openReminders() async {
    final categories = context.read<DhikrProvider>().categories;
    if (categories.isEmpty) return;
    await showAppSheet<void>(
      context,
      scrollable: false,
      builder: (_) => _RemindersSheet(categories: categories),
    );
    await _loadReminders();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: const Text('الأذكار والأدعية'),
        actions: [
          IconButton(
            tooltip: 'مواقيت التذكير',
            icon: const Icon(Icons.notifications_active_outlined),
            onPressed: _openReminders,
          ),
        ],
      ),
      body: Consumer<DhikrProvider>(
        builder: (context, provider, _) {
          if (provider.isLoading && provider.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          final categories = provider.categories;
          if (categories.isEmpty) {
            return const EmptyState(
              icon: Icons.auto_awesome_outlined,
              message: 'لا أذكار بعد.\nتأكّد من الاتصال ثم أعد المحاولة.',
            );
          }

          return RefreshIndicator(
            onRefresh: provider.refresh,
            child: GridView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: padSafeBottom(context, const EdgeInsets.all(14)),
              gridDelegate:
                  const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                childAspectRatio: 0.95,
              ),
              itemCount: categories.length,
              itemBuilder: (_, i) => _CategoryCard(
                category: categories[i],
                total: provider.bundle.countOf(categories[i].key),
                done: provider.doneIn(categories[i].key),
                reminder: _reminders[categories[i].key],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// أيقونةُ الباب.
///
/// جدولٌ ثابت لا `IconData(codePoint)`: فلاتر يقصّ الأيقوناتِ غيرَ
/// المذكورة في الشيفرة عند البناء، فأيقونةٌ تُبنى من رقمٍ جاء من الخادم
/// تظهر مربّعاً فارغاً في نسخة الإصدار وحدها — عطبٌ لا يُرى في التطوير.
/// أسماءُ الأيقونات التي يعرفها الجدولُ أدناه — وما سواها يعود إلى
/// الأصل صامتاً. وتُقرأ في لوحة المطوّر ليُختار منها لا ليُكتَب اسمٌ
/// باليد فيسقط إلى الأصل ولا يُدرى لِمَ.
const List<String> dhikrIconNames = [
  'auto_awesome',
  'wb_twilight',
  'nights_stay',
  'mosque',
  'bedtime',
  'help_outline',
  'radio_button_checked',
  'menu_book',
  'auto_stories',
  'favorite',
];

IconData dhikrIcon(String name) {
  switch (name) {
    case 'wb_twilight':
      return Icons.wb_twilight;
    case 'nights_stay':
      return Icons.nights_stay;
    case 'mosque':
      return Icons.mosque;
    case 'bedtime':
      return Icons.bedtime;
    case 'help_outline':
      return Icons.help_outline;
    case 'radio_button_checked':
      return Icons.radio_button_checked;
    case 'menu_book':
      return Icons.menu_book;
    case 'auto_stories':
      return Icons.auto_stories;
    case 'favorite':
      return Icons.favorite;
    default:
      return Icons.auto_awesome;
  }
}

class _CategoryCard extends StatelessWidget {
  final DhikrCategory category;
  final int total;
  final int done;

  /// موقيتُ التذكير إن كان قائماً — ليُرى على البطاقة بلا فتح شيء
  final DhikrReminder? reminder;

  const _CategoryCard({
    required this.category,
    required this.total,
    required this.done,
    this.reminder,
  });

  @override
  Widget build(BuildContext context) {
    final complete = !category.isPaged && total > 0 && done >= total;
    final color = complete ? AppTheme.successColor : AppTheme.primaryColor;

    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: () => context.push('/dhikr/${category.key}'
          '?name=${Uri.encodeComponent(category.title)}'),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: color.withValues(alpha: 0.25)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(dhikrIcon(category.icon), color: color, size: 26),
                const Spacer(),
                if (reminder?.enabled == true) ...[
                  Icon(Icons.notifications_active, color: color, size: 14),
                  const SizedBox(width: 3),
                  Text(
                    reminder!.label,
                    style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.bold,
                        color: color),
                  ),
                  const SizedBox(width: 6),
                ],
                if (complete)
                  const Icon(Icons.check_circle,
                      color: AppTheme.successColor, size: 20),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              category.title,
              style: const TextStyle(
                  fontWeight: FontWeight.bold, fontSize: 15),
            ),
            if (category.subtitle.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                category.subtitle,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11, color: Colors.grey[700]),
              ),
            ],
            const Spacer(),
            // ولا مسبحةَ لمتن الحفظ: «٠ من ٤٢» تُقرأ تقصيراً، والمتنُ
            // لا يُعَدّ بل يُحفَظ. فيُقال عددُه وحده
            if (category.isPaged)
              Text('$total نصّاً',
                  style: TextStyle(fontSize: 11, color: Colors.grey[700]))
            else if (total > 0) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: total == 0 ? 0 : done / total,
                  minHeight: 5,
                  backgroundColor: Colors.grey.withValues(alpha: 0.2),
                  valueColor: AlwaysStoppedAnimation(color),
                ),
              ),
              const SizedBox(height: 5),
              Text('$done من $total',
                  style: TextStyle(fontSize: 11, color: Colors.grey[700])),
            ],
          ],
        ),
      ),
    );
  }
}

/// **مواقيتُ التذكير** — لكلِّ بابٍ ساعةٌ يُنبَّه فيها.
///
/// والتذكيرُ يقوم على الجهاز وحده لا على الخادم: بابُ الأذكار مفتوحٌ لمن
/// لا حسابَ له ولا دار، فلو عُلِّق تذكيرُه بالخادم لَحُرمه من فتح
/// التطبيق ليقرأ وحده (انظر `DhikrReminders`).
class _RemindersSheet extends StatefulWidget {
  final List<DhikrCategory> categories;

  const _RemindersSheet({required this.categories});

  @override
  State<_RemindersSheet> createState() => _RemindersSheetState();
}

class _RemindersSheetState extends State<_RemindersSheet> {
  Map<String, DhikrReminder> _all = const {};
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final all = await DhikrReminders.instance.load();
    if (!mounted) return;
    setState(() {
      _all = Map.of(all);
      _loading = false;
    });
  }

  DhikrReminder _of(String key) =>
      _all[key] ?? const DhikrReminder(hour: 12, minute: 0, enabled: false);

  Future<void> _save(DhikrCategory category, DhikrReminder reminder) async {
    // وقد تُغلق اللوحةُ والاختيارُ في الطريق — منتقي الوقت فوقها،
    // أو «أعِد المواقيت» يمرّ على الأبواب واحداً بعد واحد. فلا يُرسَم
    // ما لا شاشةَ له، **ويُحفَظ الاختيارُ على كلّ حال**: إغلاقُ اللوحة
    // ليس عدولاً عمّا اختار.
    _all = {..._all, category.key: reminder};
    if (mounted) setState(() {});
    await DhikrReminders.instance
        .save(category.key, reminder, title: category.title);
  }

  Future<void> _pickTime(DhikrCategory category) async {
    final current = _of(category.key);
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: current.hour, minute: current.minute),
    );
    if (picked == null) return;
    // واختيارُ الوقت إشعالٌ ضمناً: من ضبط الساعة أرادها
    await _save(
      category,
      current.copyWith(
          hour: picked.hour, minute: picked.minute, enabled: true),
    );
  }

  /// ردُّ الصباحِ والمساءِ والنومِ إلى ساعاتها المعتادة — لمن أطفأها
  /// كلَّها ثم عاد يريدها
  Future<void> _enableDefaults() async {
    for (final category in widget.categories) {
      final preset = DhikrReminders.defaults[category.key];
      if (preset == null) continue;
      await _save(category, preset.copyWith(enabled: true));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(40),
        child: Center(child: CircularProgressIndicator()),
      );
    }

    final anyOn = widget.categories.any((c) =>
        DhikrReminders.defaults.containsKey(c.key) && _of(c.key).enabled);

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(20, 18, 20, 4),
          child: Text('مواقيت التذكير',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
          child: Text(
            'يُنبِّهك الجهازُ في وقته كلَّ يوم — بلا اتصالٍ ولا حساب.\n'
            'والمواقيتُ المعتادة قائمةٌ، فبدِّلها أو أطفئها كما تشاء.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, color: Colors.grey[600]),
          ),
        ),
        if (!anyOn)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
            child: SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                icon: const Icon(Icons.alarm_add_outlined, size: 18),
                label: const Text('أعِد المواقيت المعتادة'),
                onPressed: _enableDefaults,
              ),
            ),
          ),
        const Divider(height: 1),
        Flexible(
          child: ListView.separated(
            shrinkWrap: true,
            padding: const EdgeInsets.only(bottom: 12),
            itemCount: widget.categories.length,
            separatorBuilder: (_, __) => const Divider(height: 1),
            itemBuilder: (_, i) {
              final category = widget.categories[i];
              final reminder = _of(category.key);
              return ListTile(
                leading: Icon(dhikrIcon(category.icon),
                    color: reminder.enabled
                        ? AppTheme.primaryColor
                        : Colors.grey[500]),
                title: Text(category.title,
                    style: const TextStyle(fontSize: 14)),
                subtitle: Text(
                  reminder.enabled ? 'كلَّ يوم ${reminder.label}' : 'بلا تذكير',
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
                onTap: () => _pickTime(category),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextButton(
                      onPressed: () => _pickTime(category),
                      child: Text(reminder.label),
                    ),
                    Switch(
                      value: reminder.enabled,
                      onChanged: (on) =>
                          _save(category, reminder.copyWith(enabled: on)),
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}
