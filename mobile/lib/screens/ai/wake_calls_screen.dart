import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/wake_call.dart';
import '../../providers/ai_provider.dart';
import '../../providers/auth_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// منبّهُ الصلاة بالاتصال الهاتفي.
///
/// وللمنبّه وجهان: أن يَحسب الخادمُ وقتَ الصلاة كلَّ يومٍ من موقع صاحبه
/// (فالعصرُ يتقدّم ويتأخّر)، أو ساعةٌ يكتبها بيده لغرضٍ آخر.
///
/// **والحسابُ في الخادم لا هنا**: الدورةُ التي تُطلق المكالمة تجري هناك
/// كلَّ دقيقة، ولو حُسب هنا لَلزم أن يُرسله الهاتفُ كلَّ ليلة — ومن أغلق
/// هاتفه ليلةً فاته الفجر. والساعةُ المعروضة (`todayTime`) هي التي
/// حسبها الخادمُ نفسُه، فلا يختلف ما يراه عمّا يرنّ.
class WakeCallsScreen extends StatefulWidget {
  const WakeCallsScreen({super.key});

  @override
  State<WakeCallsScreen> createState() => _WakeCallsScreenState();
}

class _WakeCallsScreenState extends State<WakeCallsScreen> {
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final provider = context.read<AiProvider>();
    // والمدنُ تُجلَب مع المنبّهات لا عند فتح النموذج: نموذجٌ يُفتَح على
    // قائمةٍ فارغةٍ ثم تمتلئ تحت الإصبع يُربك
    await Future.wait([provider.fetchAlarms(), provider.fetchAlarmOptions()]);
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _add() async {
    final saved = await showAppSheet<bool>(
      context,
      scrollable: false,
      builder: (_) => const _AlarmForm(),
    );
    if (saved == true && mounted) {
      showAppSnackBar(context, 'تمّت جدولة المنبّه');
    }
  }

  /// كلُّ فعلٍ يُخبِر بنتيجته: مفتاحٌ يعود إلى مكانه بلا كلمةٍ يبدو
  /// كأنّ شيئاً لم يقع، فيظنّ صاحبُه أنّ منبّهه أُطفئ وهو يرنّ
  Future<void> _toggle(WakeCall alarm, bool active) async {
    final provider = context.read<AiProvider>();
    final ok = await provider.setAlarmActive(alarm.id, active);
    if (!mounted || ok) return;
    showAppSnackBar(context, provider.error ?? 'تعذّر الحفظ', isError: true);
  }

  Future<void> _awake(WakeCall alarm) async {
    final provider = context.read<AiProvider>();
    final ok = await provider.markAwake(alarm.id);
    if (!mounted) return;
    showAppSnackBar(
        context, ok ? 'أُوقف الاتصال' : provider.error ?? 'تعذّر الإيقاف',
        isError: !ok);
  }

  Future<void> _delete(WakeCall alarm) async {
    final ok = await showConfirmDialog(
      context,
      title: 'حذف المنبّه',
      message: 'هل تريد حذف منبّه ${alarm.prayerLabel} (${alarm.displayTime})؟',
      confirmText: 'حذف',
      isDestructive: true,
    );
    if (!ok || !mounted) return;
    final provider = context.read<AiProvider>();
    final done = await provider.deleteAlarm(alarm.id);
    if (!mounted) return;
    showAppSnackBar(context, done ? 'تم الحذف' : provider.error ?? 'تعذّر الحذف',
        isError: !done);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(title: const Text('منبّه الصلاة بالاتصال')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _add,
        icon: const Icon(Icons.add_alarm),
        label: const Text('منبّه جديد'),
      ),
      body: Consumer<AiProvider>(
        builder: (context, provider, _) {
          if (_loading) {
            return const Center(child: CircularProgressIndicator());
          }
          return RefreshIndicator(
            onRefresh: provider.fetchAlarms,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
              children: [
                // تعذّر الجلب ≠ لا منبّهات: بلا هذا يرى من انقطع اتصالُه
                // «لا منبّهات بعد» فيظنّ أنها ضاعت
                if (provider.alarmsFailed)
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppTheme.errorColor.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.cloud_off_outlined, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            provider.error ?? 'تعذّر جلب المنبّهات',
                            style: const TextStyle(fontSize: 12, height: 1.6),
                          ),
                        ),
                        TextButton(
                          onPressed: provider.fetchAlarms,
                          child: const Text('إعادة'),
                        ),
                      ],
                    ),
                  ),
                if (!provider.voiceReady)
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppTheme.errorColor.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Text(
                      'خدمةُ الاتصال غير مهيّأة على الخادم بعد — تُحفَظ '
                      'منبّهاتُك ولا تُجرى المكالمات حتى تُهيّأ.',
                      style: TextStyle(fontSize: 12, height: 1.6),
                    ),
                  ),
                if (provider.alarms.isEmpty)
                  const Padding(
                    padding: EdgeInsets.only(top: 60),
                    child: EmptyState(
                      icon: Icons.phone_in_talk_outlined,
                      message: 'لا منبّهات بعد.\nيتّصل بك الهاتف حتى تردّ — '
                          'لا رنّةٌ تُطفأ وأنت نائم.',
                    ),
                  )
                else
                  ...provider.alarms.map((a) => _AlarmCard(
                        alarm: a,
                        onToggle: (v) => _toggle(a, v),
                        onAwake: () => _awake(a),
                        onDelete: () => _delete(a),
                      )),
                const SizedBox(height: 12),
                Text(
                  'وقتُ الصلاة يُحسب كلَّ يومٍ من موقعك — والساعةُ المعروضة '
                  'هي ساعةُ اليوم. ويبقى لك أن تضبط منبّهاً بساعةٍ ثابتة '
                  'لغرضٍ آخر.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _AlarmCard extends StatelessWidget {
  final WakeCall alarm;
  final ValueChanged<bool> onToggle;
  final VoidCallback onAwake;
  final VoidCallback onDelete;

  const _AlarmCard({
    required this.alarm,
    required this.onToggle,
    required this.onAwake,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 8, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(alarm.displayTime,
                    style: const TextStyle(
                        fontSize: 24, fontWeight: FontWeight.bold)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(alarm.prayerLabel,
                          style: const TextStyle(
                              fontSize: 15, fontWeight: FontWeight.bold)),
                      // ويُقال صراحةً إنّ الوقت محسوب: بدونها يظنّ صاحبُه
                      // الساعةَ ثابتةً فيقلق حين يجدها تبدّلت غداً
                      if (alarm.isComputed)
                        Row(
                          children: [
                            Icon(Icons.auto_awesome,
                                size: 11, color: AppTheme.successColor),
                            const SizedBox(width: 3),
                            Text('وقتُ اليوم — محسوب',
                                style: TextStyle(
                                    fontSize: 10,
                                    color: AppTheme.successColor)),
                          ],
                        ),
                    ],
                  ),
                ),
                Switch(value: alarm.isActive, onChanged: onToggle),
                IconButton(
                  icon: const Icon(Icons.delete_outline, color: Colors.red),
                  tooltip: 'حذف',
                  onPressed: onDelete,
                ),
              ],
            ),
            Text(alarm.sourceLabel,
                style: TextStyle(fontSize: 11, color: Colors.grey[700])),
            const SizedBox(height: 2),
            Text(alarm.daysLabel,
                style: TextStyle(fontSize: 12, color: Colors.grey[700])),
            const SizedBox(height: 2),
            Text(alarm.retryLabel,
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            const SizedBox(height: 2),
            Text('يتّصل بـ${alarm.phoneNumber}',
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            // إلحاحٌ جارٍ الآن — ومن استيقظ بالهاتف في يده يُسكته من هنا
            if (alarm.ringing) ...[
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: onAwake,
                  icon: const Icon(Icons.check),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppTheme.successColor,
                  ),
                  label: const Text('استيقظت — أوقِف الاتصال'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// نموذجُ منبّهٍ جديد
class _AlarmForm extends StatefulWidget {
  const _AlarmForm();

  @override
  State<_AlarmForm> createState() => _AlarmFormState();
}

class _AlarmFormState extends State<_AlarmForm> {
  final _phoneC = TextEditingController();
  final _labelC = TextEditingController();

  /// `prayer`: يحسب الخادمُ وقتَه كلَّ يوم. `fixed`: ساعةٌ بيده.
  String _mode = 'prayer';
  String _prayer = 'fajr';
  TimeOfDay _time = const TimeOfDay(hour: 4, minute: 30);
  PrayerLocation? _location;
  String _method = 'jordan';
  String _madhab = 'shafi';
  int _offsetMinutes = 0;
  final Set<String> _days = {};
  int _retryMinutes = 10;
  int _retryEvery = 2;
  bool _saving = false;

  /// الصلواتُ التي لها وقتٌ محسوب — و«تذكير» ليست منها
  static const _computable = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

  @override
  void initState() {
    super.initState();
    // رقمُ الحساب افتراضاً — وأكثرُ الناس يريده هو
    _phoneC.text = context.read<AuthProvider>().user?.phoneNumber ?? '';
    // ومن تعذّر عليه جلبُ المدن لا يُحبَس: تبقى الساعةُ الثابتة
    if (context.read<AiProvider>().prayerLocations.isEmpty) _mode = 'fixed';
  }

  @override
  void dispose() {
    _phoneC.dispose();
    _labelC.dispose();
    super.dispose();
  }

  bool get _computed => _mode == 'prayer';

  String get _timeText =>
      '${_time.hour.toString().padLeft(2, '0')}:'
      '${_time.minute.toString().padLeft(2, '0')}';

  Future<void> _pickTime() async {
    final picked = await showTimePicker(context: context, initialTime: _time);
    if (picked != null) setState(() => _time = picked);
  }

  /// اختيارُ المدينة — وطريقةُ بلدها تُقترَح معها ويبقى له تبديلُها
  Future<void> _pickCity() async {
    final picked = await showModalBottomSheet<PrayerLocation>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _CityPicker(
        locations: context.read<AiProvider>().prayerLocations,
      ),
    );
    if (picked != null) {
      setState(() {
        _location = picked;
        _method = picked.method;
      });
    }
  }

  Future<void> _save() async {
    final phone = _phoneC.text.trim();
    if (!RegExp(r'^\+[1-9]\d{6,14}$').hasMatch(phone)) {
      showAppSnackBar(context, 'الرقم بصيغة دولية تبدأ بـ+', isError: true);
      return;
    }
    // ولا يُحفَظ منبّهٌ محسوبٌ بلا مدينة: يُحفَظ فلا يرنّ ولا يدري صاحبُه
    if (_computed && _location == null) {
      showAppSnackBar(context, 'اختر مدينتك ليُحسب وقتُ الصلاة',
          isError: true);
      return;
    }

    setState(() => _saving = true);
    final provider = context.read<AiProvider>();
    final ok = await provider.addAlarm(
      phoneNumber: phone,
      time: _timeText,
      prayer: _prayer,
      mode: _mode,
      label: _computed ? '' : _labelC.text.trim(),
      latitude: _computed ? _location?.latitude : null,
      longitude: _computed ? _location?.longitude : null,
      cityLabel: _computed ? (_location?.label ?? '') : '',
      method: _method,
      madhab: _madhab,
      offsetMinutes: _computed ? _offsetMinutes : 0,
      days: _days.toList(),
      retryMinutes: _retryMinutes,
      retryEveryMinutes: _retryEvery,
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (ok) {
      Navigator.pop(context, true);
    } else {
      showAppSnackBar(context, provider.error ?? 'تعذّرت الجدولة',
          isError: true);
    }
  }

  Widget _sectionTitle(String text) => Align(
        alignment: Alignment.centerRight,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child:
              Text(text, style: const TextStyle(fontWeight: FontWeight.bold)),
        ),
      );

  /// «قبل الأذان بـ١٥ دقيقة» — أو «عند الأذان»
  String get _offsetText {
    if (_offsetMinutes == 0) return 'عند الأذان تماماً';
    final n = _offsetMinutes.abs();
    return _offsetMinutes < 0
        ? 'قبل الأذان بـ$n دقيقة'
        : 'بعد الأذان بـ$n دقيقة';
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<AiProvider>();
    return Padding(
      padding: EdgeInsets.only(
          bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('منبّه جديد',
                  textAlign: TextAlign.center,
                  style:
                      TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
              const SizedBox(height: 16),

              // وجهُ المنبّه أوّلَ شيء: هو الذي يُبدّل كلَّ ما تحته
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(
                    value: 'prayer',
                    icon: Icon(Icons.mosque_outlined, size: 18),
                    label: Text('وقتُ صلاة'),
                  ),
                  ButtonSegment(
                    value: 'fixed',
                    icon: Icon(Icons.access_time, size: 18),
                    label: Text('ساعةٌ محدّدة'),
                  ),
                ],
                selected: {_mode},
                onSelectionChanged: (v) => setState(() {
                  _mode = v.first;
                  // و«تذكير» لا وقتَ لها يُحسب، فلا تبقى مختارةً في وجه
                  // الحساب — اختيارٌ لا يظهر في الأزرار يُحيّر صاحبَه
                  if (_mode == 'prayer' && _prayer == 'custom') {
                    _prayer = 'fajr';
                  }
                }),
              ),
              const SizedBox(height: 6),
              Text(
                _computed
                    ? 'يَحسب الوقتَ كلَّ يومٍ من موقعك — فالعصرُ يتقدّم '
                        'ويتأخّر، ولا تكتبه بيدك.'
                    : 'ساعةٌ ثابتةٌ لا تتبدّل — للسحور أو وِردٍ أو دواء.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: Colors.grey[700]),
              ),
              const SizedBox(height: 14),

              _sectionTitle(_computed ? 'الصلاة:' : 'نصُّ المكالمة:'),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: WakeCall.prayerNames.entries
                    .where((e) => !_computed || _computable.contains(e.key))
                    .map((e) => ChoiceChip(
                          label: Text(e.value),
                          selected: _prayer == e.key,
                          onSelected: (_) => setState(() => _prayer = e.key),
                        ))
                    .toList(),
              ),
              const SizedBox(height: 14),

              if (_computed) ...[
                InkWell(
                  onTap: provider.prayerLocations.isEmpty ? null : _pickCity,
                  child: InputDecorator(
                    decoration: const InputDecoration(
                      labelText: 'المدينة',
                      prefixIcon: Icon(Icons.location_city),
                    ),
                    child: Text(
                      _location?.label ?? 'اختر مدينتك',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.bold,
                        color: _location == null ? Colors.grey : null,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _method,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'طريقة الحساب',
                    prefixIcon: Icon(Icons.calculate_outlined),
                  ),
                  items: provider.calcMethods
                      .map((m) => DropdownMenuItem(
                            value: m.key,
                            child: Text(m.label,
                                style: const TextStyle(fontSize: 13),
                                overflow: TextOverflow.ellipsis),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _method = v ?? _method),
                ),
                const SizedBox(height: 12),
                // والفرقُ بين المذهبين في العصر قريبٌ من ساعة، فلا يُخفى
                DropdownButtonFormField<String>(
                  initialValue: _madhab,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'العصر على مذهب',
                    prefixIcon: Icon(Icons.schedule),
                  ),
                  items: provider.madhabs
                      .map((m) => DropdownMenuItem(
                            value: m.key,
                            child: Text(m.label,
                                style: const TextStyle(fontSize: 13),
                                overflow: TextOverflow.ellipsis),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _madhab = v ?? _madhab),
                ),
                const SizedBox(height: 14),
                _sectionTitle('متى يتّصل؟ $_offsetText'),
                Slider(
                  value: _offsetMinutes.toDouble(),
                  min: -60,
                  max: 60,
                  divisions: 24,
                  label: '$_offsetMinutes',
                  onChanged: (v) =>
                      setState(() => _offsetMinutes = v.round()),
                ),
              ] else ...[
                InkWell(
                  onTap: _pickTime,
                  child: InputDecorator(
                    decoration: const InputDecoration(
                      labelText: 'وقت الاتصال',
                      prefixIcon: Icon(Icons.access_time),
                    ),
                    child: Text(_timeText,
                        style: const TextStyle(
                            fontSize: 18, fontWeight: FontWeight.bold)),
                  ),
                ),
                const SizedBox(height: 12),
                // واسمُ المنبّه يُقال في المكالمة: «هذا تذكيرُك» لا يُعرَف
                // منها لماذا قام
                TextField(
                  controller: _labelC,
                  maxLength: 40,
                  decoration: const InputDecoration(
                    labelText: 'اسمُ المنبّه (يُقال في المكالمة)',
                    hintText: 'السحور',
                    prefixIcon: Icon(Icons.label_outline),
                    counterText: '',
                  ),
                  // ومن سمّى منبّهه صار «تذكيراً» لا صلاة: الاسمُ هو الذي
                  // يُقال في المكالمة، فلا يُقال معه «حان وقت صلاة الفجر»
                  onChanged: (v) => setState(() {
                    if (v.trim().isNotEmpty) _prayer = 'custom';
                  }),
                ),
              ],
              const SizedBox(height: 12),

              TextField(
                controller: _phoneC,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                decoration: const InputDecoration(
                  labelText: 'الرقم الذي يُتّصل به',
                  hintText: '+970590000000',
                  prefixIcon: Icon(Icons.phone),
                ),
              ),
              const SizedBox(height: 14),
              _sectionTitle('الأيام (اتركها فارغة لكل يوم):'),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: WakeCall.dayNames.entries
                    .map((e) => FilterChip(
                          label: Text(e.value),
                          selected: _days.contains(e.key),
                          onSelected: (on) => setState(() =>
                              on ? _days.add(e.key) : _days.remove(e.key)),
                        ))
                    .toList(),
              ),
              const SizedBox(height: 16),
              // عشرُ دقائق حدٌّ أدنى — والإلحاحُ دون ذلك لا يُوقظ نائماً
              Text('مدّة الإلحاح: $_retryMinutes دقيقة',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Slider(
                value: _retryMinutes.toDouble(),
                min: 10,
                max: 60,
                divisions: 10,
                label: '$_retryMinutes',
                onChanged: (v) => setState(() => _retryMinutes = v.round()),
              ),
              Text('بين المحاولات: $_retryEvery دقيقة',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Slider(
                value: _retryEvery.toDouble(),
                min: 1,
                max: 10,
                divisions: 9,
                label: '$_retryEvery',
                onChanged: (v) => setState(() => _retryEvery = v.round()),
              ),
              const SizedBox(height: 8),
              Text(
                'يُعاد الاتصال حتى تردّ وتضغط أيَّ رقمٍ لتأكيد استيقاظك — '
                'الردُّ وحده لا يكفي.',
                style: TextStyle(fontSize: 12, color: Colors.grey[700]),
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _saving ? null : _save,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: _saving
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2))
                      : const Text('جدولة', style: TextStyle(fontSize: 16)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// منتقي المدينة — بمرشّحٍ بالاسم.
///
/// وبلا مرشّحٍ لا يُنتفَع بقائمةٍ من سبعين مدينة: يمرّ صاحبُها بإصبعه
/// دقيقةً ليجد بلده.
class _CityPicker extends StatefulWidget {
  final List<PrayerLocation> locations;

  const _CityPicker({required this.locations});

  @override
  State<_CityPicker> createState() => _CityPickerState();
}

class _CityPickerState extends State<_CityPicker> {
  final _queryC = TextEditingController();

  @override
  void dispose() {
    _queryC.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _queryC.text.trim();
    final shown = q.isEmpty
        ? widget.locations
        : widget.locations
            .where((l) => l.city.contains(q) || l.country.contains(q))
            .toList();

    return Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SizedBox(
          height: MediaQuery.of(context).size.height * 0.75,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(12),
                child: TextField(
                  controller: _queryC,
                  autofocus: true,
                  decoration: const InputDecoration(
                    hintText: 'ابحث عن مدينتك',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              Expanded(
                child: shown.isEmpty
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(24),
                          child: Text(
                            'لا مدينةَ بهذا الاسم — اختر أقربَ مدينةٍ إليك، '
                            'والفرقُ بين المتجاورتين دقيقةٌ أو دقيقتان.',
                            textAlign: TextAlign.center,
                          ),
                        ),
                      )
                    : ListView.builder(
                        itemCount: shown.length,
                        itemBuilder: (_, i) => ListTile(
                          title: Text(shown[i].city),
                          subtitle: Text(shown[i].country,
                              style: const TextStyle(fontSize: 12)),
                          onTap: () => Navigator.pop(context, shown[i]),
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
