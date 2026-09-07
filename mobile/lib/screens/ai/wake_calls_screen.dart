import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/wake_call.dart';
import '../../providers/ai_provider.dart';
import '../../providers/auth_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// منبّهُ الصلاة بالاتصال الهاتفي.
///
/// **ولا تُحسب أوقاتُ الصلاة هنا**: حسابُها يحتاج موقعاً وطريقةَ حسابٍ
/// تختلف بها المذاهب والبلدان، وخطؤها في الفجر ليس هيّناً. فيختار
/// صاحبُه الوقت بيده ويُسمّيه باسم الصلاة.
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
    await context.read<AiProvider>().fetchAlarms();
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _add() async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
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
      message: 'هل تريد حذف منبّه ${alarm.prayerLabel} (${alarm.time})؟',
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
                  'أوقاتُ الصلاة تختارها بنفسك — التطبيق لا يحسبها، '
                  'فحسابُها يختلف بالموقع والمذهب.',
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
                Text(alarm.time,
                    style: const TextStyle(
                        fontSize: 24, fontWeight: FontWeight.bold)),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(alarm.prayerLabel,
                      style: const TextStyle(
                          fontSize: 15, fontWeight: FontWeight.bold)),
                ),
                Switch(value: alarm.isActive, onChanged: onToggle),
                IconButton(
                  icon: const Icon(Icons.delete_outline, color: Colors.red),
                  tooltip: 'حذف',
                  onPressed: onDelete,
                ),
              ],
            ),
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
  String _prayer = 'fajr';
  TimeOfDay _time = const TimeOfDay(hour: 4, minute: 30);
  final Set<String> _days = {};
  int _retryMinutes = 10;
  int _retryEvery = 2;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    // رقمُ الحساب افتراضاً — وأكثرُ الناس يريده هو
    _phoneC.text = context.read<AuthProvider>().user?.phoneNumber ?? '';
  }

  @override
  void dispose() {
    _phoneC.dispose();
    super.dispose();
  }

  String get _timeText =>
      '${_time.hour.toString().padLeft(2, '0')}:'
      '${_time.minute.toString().padLeft(2, '0')}';

  Future<void> _pickTime() async {
    final picked = await showTimePicker(context: context, initialTime: _time);
    if (picked != null) setState(() => _time = picked);
  }

  Future<void> _save() async {
    final phone = _phoneC.text.trim();
    if (!RegExp(r'^\+[1-9]\d{6,14}$').hasMatch(phone)) {
      showAppSnackBar(context, 'الرقم بصيغة دولية تبدأ بـ+', isError: true);
      return;
    }
    setState(() => _saving = true);
    final provider = context.read<AiProvider>();
    final ok = await provider.addAlarm(
      phoneNumber: phone,
      time: _timeText,
      prayer: _prayer,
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

  @override
  Widget build(BuildContext context) {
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
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الصلاة:',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: WakeCall.prayerNames.entries
                    .map((e) => ChoiceChip(
                          label: Text(e.value),
                          selected: _prayer == e.key,
                          onSelected: (_) => setState(() => _prayer = e.key),
                        ))
                    .toList(),
              ),
              const SizedBox(height: 14),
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
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الأيام (اتركها فارغة لكل يوم):',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const SizedBox(height: 6),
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
