import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import '../../services/dhikr_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// أذكارُ بابٍ واحد — **ذكرٌ واحدٌ ملءَ الشاشة، والشاشةُ كلُّها مسبحة**.
///
/// والقائمةُ التي تُمرَّر لا تصلح للذكر: الذاكرُ يُكرّر النصَّ مئةً وعينُه
/// عليه لا على موضع إصبعه، فإن زاحمه ما قبلَه وما بعدَه تشتّت، وإن كان
/// زرُّ العدّ زاويةً صغيرةً نظرَ إليها في كلِّ كبسة. فالنصُّ وحدَه، ومساحةُ
/// الكبس الشاشةُ كلُّها، والعددُ يتناقص أمامه فيعرف كم بقي بلا حساب.
///
/// **وتبقى القائمةُ خياراً** («التصفّح الرأسيّ»): من أراد أن يرى أذكارَ
/// البابِ كلَّها مسروداً وجدها، ومن أراد أن يذكر صفحةً صفحةً فهو الأصل.
/// واختيارُه يُحفَظ فلا يُعاد في كلِّ فتحة.
class DhikrItemsScreen extends StatefulWidget {
  final String categoryKey;
  final String categoryName;

  const DhikrItemsScreen({
    super.key,
    required this.categoryKey,
    this.categoryName = '',
  });

  @override
  State<DhikrItemsScreen> createState() => _DhikrItemsScreenState();
}

class _DhikrItemsScreenState extends State<DhikrItemsScreen> {
  final _pages = PageController();

  /// **لا يُنشَأ إلّا عند أوّل استماع.** وإنشاؤه في `initState` يفتح
  /// مشغّلاً في المنصّة لكلِّ فتحةِ باب — وأكثرُ الأذكار لا صوتَ لها —
  /// ويُسقط اختبارَ الواجهة حيث لا منصّةَ تُجيب.
  AudioPlayer? _audio;

  int _at = 0;
  bool _vertical = false;
  String? _playing;
  StreamSubscription<void>? _completion;

  /// مؤقّتُ الانتقالِ بعد تمامِ العدد — يُلغى إن خرجت الشاشةُ أو قلَبها
  /// صاحبُها بيده، وإلّا انتقلت به بعد أن غادر
  Timer? _advance;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
    DhikrService.instance.loadVerticalPref().then((vertical) {
      if (mounted && vertical) setState(() => _vertical = true);
    });
  }

  @override
  void dispose() {
    _advance?.cancel();
    _completion?.cancel();
    _pages.dispose();
    _audio?.dispose();
    super.dispose();
  }

  Future<void> _resetAll() async {
    final ok = await showConfirmDialog(
      context,
      title: 'إعادة العدّ',
      message: 'هل تريد إعادة عدّاد هذا الباب إلى الصفر؟',
      confirmText: 'إعادة',
    );
    if (!ok || !mounted) return;
    _advance?.cancel();
    context.read<DhikrProvider>().resetCategory(widget.categoryKey);
  }

  void _toggleLayout() {
    _advance?.cancel();
    setState(() => _vertical = !_vertical);
    DhikrService.instance.saveVerticalPref(_vertical);
  }

  void _go(int to, int count) {
    if (to < 0 || to >= count || !_pages.hasClients) return;
    _advance?.cancel();
    HapticFeedback.selectionClick();
    _pages.animateToPage(
      to,
      duration: const Duration(milliseconds: 240),
      curve: Curves.easeOut,
    );
  }

  /// كبسةٌ على المسبحة. و**الانتقالُ التالي لا يقع إلّا في وضع الصفحات**:
  /// في القائمة يبقى القارئُ حيث هو، فالانتقالُ هناك تمريرٌ بيده.
  void _tap(DhikrProvider provider, List<Dhikr> items, int index) {
    final dhikr = items[index];
    if (provider.isDone(dhikr)) return;
    HapticFeedback.selectionClick();
    provider.tap(dhikr);

    if (_vertical || !provider.isDone(dhikr)) return;
    if (index >= items.length - 1) return;
    // مهلةٌ يرى فيها الذاكرُ أنّ عددَه تمّ قبل أن تُقلَب الصفحة — ولو
    // قُلبت في اللحظة نفسها لَشكّ أكمَل أم أخطأ الكبس
    _advance?.cancel();
    _advance = Timer(const Duration(milliseconds: 550), () {
      if (!mounted || !_pages.hasClients) return;
      _pages.animateToPage(
        index + 1,
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOut,
      );
    });
  }

  /// سماعُ الذكر — ولا يظهر زرُّه إلّا لذكرٍ له صوتٌ مرفوع
  Future<void> _listen(Dhikr dhikr) async {
    final player = _audio ??= AudioPlayer();
    // وينتهي الصوتُ فيعود الزرُّ إلى حاله: لو بقي «يُشتغَل» بعد أن سكت
    // لَظنّ الناظرُ أنّ الكبسةَ لم تُسمع
    _completion ??= player.onPlayerComplete.listen((_) {
      if (mounted) setState(() => _playing = null);
    });

    if (_playing == dhikr.key) {
      await player.stop();
      if (mounted) setState(() => _playing = null);
      return;
    }
    try {
      await player.stop();
      await player.play(UrlSource(dhikr.audioUrl.trim()));
      if (mounted) setState(() => _playing = dhikr.key);
    } catch (_) {
      if (!mounted) return;
      setState(() => _playing = null);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذّر تشغيل الصوت')),
      );
    }
  }

  /// القفزُ إلى ذكرٍ بعينه — ومن كان في بابٍ فيه ثلاثون لا يُمرَّر إليه
  Future<void> _jump(List<Dhikr> items, DhikrProvider provider) async {
    final picked = await showAppSheet<int>(
      context,
      scrollable: false,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(14),
              child: Text('انتقل إلى',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            ),
            const Divider(height: 1),
            Flexible(
              child: ListView.builder(
                itemCount: items.length,
                itemBuilder: (_, i) {
                  final done = provider.isDone(items[i]);
                  return ListTile(
                    dense: true,
                    selected: i == _at,
                    leading: CircleAvatar(
                      radius: 14,
                      backgroundColor: (done
                              ? AppTheme.successColor
                              : AppTheme.primaryColor)
                          .withValues(alpha: 0.14),
                      child: done
                          ? const Icon(Icons.check,
                              size: 14, color: AppTheme.successColor)
                          : Text('${i + 1}',
                              style: const TextStyle(fontSize: 12)),
                    ),
                    title: Text(
                      items[i].title.isEmpty ? items[i].text : items[i].title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: items[i].title.isEmpty
                        ? null
                        : Text(items[i].text,
                            maxLines: 1, overflow: TextOverflow.ellipsis),
                    onTap: () => Navigator.pop(c, i),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
    if (picked != null && mounted && _pages.hasClients) {
      _advance?.cancel();
      _pages.jumpToPage(picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title:
            Text(widget.categoryName.isEmpty ? 'الأذكار' : widget.categoryName),
        actions: [
          IconButton(
            tooltip: 'إعادة العدّ',
            icon: const Icon(Icons.restart_alt),
            onPressed: _resetAll,
          ),
        ],
      ),
      body: Consumer<DhikrProvider>(
        builder: (context, provider, _) {
          final items = provider.bundle.itemsOf(widget.categoryKey);
          if (provider.isLoading && items.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          if (items.isEmpty) {
            return const EmptyState(
              icon: Icons.auto_awesome_outlined,
              message: 'لا أذكار في هذا الباب بعد.',
            );
          }

          final done = items.where(provider.isDone).length;

          if (_vertical) {
            return Column(
              children: [
                _Totals(done: done, count: items.length),
                Expanded(
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 28),
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (_, i) => _DhikrCard(
                      dhikr: items[i],
                      count: provider.countOf(items[i].key),
                      onTap: () => _tap(provider, items, i),
                      onReset: () => provider.resetOne(items[i].key),
                    ),
                  ),
                ),
                _Actions(
                  vertical: true,
                  playing: false,
                  dhikr: null,
                  onLayout: _toggleLayout,
                  onListen: null,
                  onReset: null,
                ),
              ],
            );
          }

          final at = _at.clamp(0, items.length - 1);
          final current = items[at];

          return Column(
            children: [
              _Totals(done: done, count: items.length),
              Expanded(
                child: PageView.builder(
                  controller: _pages,
                  itemCount: items.length,
                  onPageChanged: (i) {
                    _advance?.cancel();
                    setState(() => _at = i);
                  },
                  itemBuilder: (_, i) => _DhikrPage(
                    // مفتاحُ الذكر لا موضعُه: بلا مفتاحٍ تُعاد عناصرُ
                    // الصفحات فيبقى «إظهار الدليل» مفتوحاً على ذكرٍ لم
                    // يُفتَح دليلُه، أو يُنسَب دليلُ هذا إلى ذاك إن تغيّر
                    // ترتيبُ الأذكار بتحديثٍ من الخادم
                    key: ValueKey(items[i].key),
                    dhikr: items[i],
                    count: provider.countOf(items[i].key),
                    onTap: () => _tap(provider, items, i),
                  ),
                ),
              ),
              _Pager(
                at: at,
                count: items.length,
                onPrev: () => _go(at - 1, items.length),
                onNext: () => _go(at + 1, items.length),
                onJump: () => _jump(items, provider),
              ),
              _Actions(
                vertical: false,
                playing: _playing == current.key,
                dhikr: current,
                onLayout: _toggleLayout,
                onListen:
                    current.hasAudio ? () => _listen(current) : null,
                onReset: provider.countOf(current.key) > 0
                    ? () {
                        _advance?.cancel();
                        provider.resetOne(current.key);
                      }
                    : null,
              ),
            ],
          );
        },
      ),
    );
  }
}

/// «إجمالي الأذكار ٢ / ٢٨» — كم أُتمّ من البابِ اليوم
class _Totals extends StatelessWidget {
  final int done;
  final int count;

  const _Totals({required this.done, required this.count});

  @override
  Widget build(BuildContext context) {
    final all = count > 0 && done >= count;
    final color = all ? AppTheme.successColor : AppTheme.primaryColor;
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 2),
      child: Row(
        children: [
          Icon(all ? Icons.verified : Icons.auto_awesome_outlined,
              size: 16, color: color),
          const SizedBox(width: 6),
          Text(
            'إجمالي الأذكار  $done / $count',
            style: TextStyle(
                fontSize: 12.5, fontWeight: FontWeight.bold, color: color),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: count == 0 ? 0 : done / count,
                minHeight: 4,
                color: color,
                backgroundColor: color.withValues(alpha: 0.14),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// صفحةُ ذكرٍ واحد: نصُّه، ومسبحتُه، ودليلُه خلفَ كبسة.
///
/// **والصفحةُ كلُّها زرُّ العدّ** — لا دائرةٌ صغيرةٌ في أسفلها: الذاكرُ
/// يُكرّر مئةً، فلو لزمه أن يُصيب موضعاً بعينه في كلِّ مرّةٍ انشغل بإصبعه
/// عن ذكره.
class _DhikrPage extends StatefulWidget {
  final Dhikr dhikr;
  final int count;
  final VoidCallback onTap;

  const _DhikrPage({
    super.key,
    required this.dhikr,
    required this.count,
    required this.onTap,
  });

  @override
  State<_DhikrPage> createState() => _DhikrPageState();
}

class _DhikrPageState extends State<_DhikrPage> {
  bool _proof = false;

  @override
  Widget build(BuildContext context) {
    final dhikr = widget.dhikr;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final done = widget.count >= dhikr.repeat;
    final color = done ? AppTheme.successColor : AppTheme.primaryColor;
    // ما بقي لا ما مضى: الذاكرُ يسأل «كم بقي» لا «كم قلت»
    final left = (dhikr.repeat - widget.count).clamp(0, dhikr.repeat);
    final hasProof = dhikr.source.isNotEmpty || dhikr.virtue.isNotEmpty;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: done ? null : widget.onTap,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (dhikr.title.isNotEmpty) ...[
              Text(
                dhikr.title,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: color,
                ),
              ),
              const SizedBox(height: 12),
            ],
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: done
                    ? AppTheme.successColor.withValues(alpha: dark ? .14 : .07)
                    : Theme.of(context).cardColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: color.withValues(alpha: done ? .45 : (dark ? .22 : .14)),
                ),
              ),
              child: Text(
                dhikr.text,
                textAlign: TextAlign.center,
                // الذكرُ يُقرأ بخطٍّ فسيح: السطرُ المزدحم يُخطئ فيه البصر
                style: const TextStyle(fontSize: 19, height: 2.1),
              ),
            ),
            const SizedBox(height: 18),
            _Beads(left: left, repeat: dhikr.repeat, done: done, color: color),
            if (hasProof) ...[
              const SizedBox(height: 14),
              Center(
                child: TextButton.icon(
                  onPressed: () => setState(() => _proof = !_proof),
                  icon: Icon(
                    _proof ? Icons.expand_less : Icons.expand_more,
                    size: 18,
                  ),
                  label: Text(_proof ? 'إخفاء الدليل' : 'إظهار الدليل'),
                ),
              ),
              if (_proof)
                Container(
                  margin: const EdgeInsets.only(top: 2),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppTheme.secondaryColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (dhikr.source.isNotEmpty)
                        Text(
                          dhikr.source,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: Colors.grey[dark ? 300 : 700],
                          ),
                        ),
                      if (dhikr.source.isNotEmpty && dhikr.virtue.isNotEmpty)
                        const SizedBox(height: 8),
                      if (dhikr.virtue.isNotEmpty)
                        Text(
                          dhikr.virtue,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12.5,
                            height: 1.8,
                            color: Colors.grey[dark ? 400 : 700],
                          ),
                        ),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 10),
          ],
        ),
      ),
    );
  }
}

/// المسبحة: دائرةٌ فيها ما بقي، وتحتها بيانُ ما هي.
///
/// ولا تُعرَض لذكرٍ يُقال مرّةً واحدة — الدائرةُ هناك عدٌّ لا معنى له،
/// وإنّما تُعرَض علامةُ «قيل» أو «لم يُقَل».
class _Beads extends StatelessWidget {
  final int left;
  final int repeat;
  final bool done;
  final Color color;

  const _Beads({
    required this.left,
    required this.repeat,
    required this.done,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    if (repeat <= 1) {
      return Column(
        children: [
          Icon(
            done ? Icons.check_circle : Icons.touch_app_outlined,
            size: 44,
            color: done ? AppTheme.successColor : color.withValues(alpha: 0.6),
          ),
          const SizedBox(height: 8),
          Text(
            done ? 'تمّ' : 'اكبس في أيّ موضعٍ لتعدّ',
            style: TextStyle(
                fontSize: 12,
                color: done ? AppTheme.successColor : Colors.grey[600]),
          ),
        ],
      );
    }

    return Column(
      children: [
        Container(
          width: 108,
          height: 108,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: color.withValues(alpha: 0.12),
            border: Border.all(color: color.withValues(alpha: 0.45), width: 3),
          ),
          child: done
              ? const Icon(Icons.check_rounded,
                  size: 46, color: AppTheme.successColor)
              : Text(
                  '$left',
                  style: TextStyle(
                    fontSize: 38,
                    fontWeight: FontWeight.bold,
                    color: color,
                  ),
                ),
        ),
        const SizedBox(height: 8),
        Text(
          done ? 'تمّ العدد' : 'عدد مرّات الذكر  $repeat',
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.bold,
            color: done ? AppTheme.successColor : Colors.grey[600],
          ),
        ),
      ],
    );
  }
}

/// شريطُ التنقّل: سابقٌ ولاحقٌ وموضعٌ يُكبَس فيُقفَز منه.
///
/// **والاتجاه اتجاهُ المصحف**: السهمُ إلى اليمين يرجع إلى ما قبل، وإلى
/// اليسار يتقدّم إلى ما بعد. و`PageView` في واجهةٍ عربية يقلب اتجاهه
/// بنفسه، فالتمريرُ يوافق الأزرار ولا يخالفها.
class _Pager extends StatelessWidget {
  final int at;
  final int count;
  final VoidCallback onPrev;
  final VoidCallback onNext;
  final VoidCallback onJump;

  const _Pager({
    required this.at,
    required this.count,
    required this.onPrev,
    required this.onNext,
    required this.onJump,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: [
          IconButton.filledTonal(
            tooltip: 'السابق',
            onPressed: at == 0 ? null : onPrev,
            icon: const Icon(Icons.chevron_right),
          ),
          Expanded(
            child: TextButton(
              onPressed: onJump,
              child: Text(
                '${at + 1} من $count',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ),
          IconButton.filledTonal(
            tooltip: 'التالي',
            onPressed: at >= count - 1 ? null : onNext,
            icon: const Icon(Icons.chevron_left),
          ),
        ],
      ),
    );
  }
}

/// شريطُ الأفعال أسفلَ الشاشة.
///
/// **ولا يُعرَض فيه فعلٌ لا يعمل**: لا «حذفٌ» ولا «تعديل» — النصوصُ
/// تُحرَّر من لوحة المطوّر لا من يدِ الذاكر — ولا «صيغٌ أخرى»، إذ لا
/// صيغةَ ثانيةً في البذرة يُنتقل إليها. وزرٌّ يُعرَض ثم لا يفعل شيئاً
/// أسوأُ من زرٍّ لا يُعرَض.
class _Actions extends StatelessWidget {
  final bool vertical;
  final bool playing;
  final Dhikr? dhikr;
  final VoidCallback onLayout;
  final VoidCallback? onListen;
  final VoidCallback? onReset;

  const _Actions({
    required this.vertical,
    required this.playing,
    required this.dhikr,
    required this.onLayout,
    required this.onListen,
    required this.onReset,
  });

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Container(
        decoration: BoxDecoration(
          border: Border(
            top: BorderSide(
              color: Theme.of(context).dividerColor.withValues(alpha: 0.5),
            ),
          ),
        ),
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            if (onListen != null)
              _Action(
                icon: playing ? Icons.stop_circle_outlined : Icons.volume_up_outlined,
                label: playing ? 'إيقاف' : 'الاستماع',
                onTap: onListen,
              ),
            _Action(
              icon: vertical
                  ? Icons.auto_stories_outlined
                  : Icons.view_agenda_outlined,
              label: vertical ? 'صفحةً صفحة' : 'التصفّح الرأسيّ',
              onTap: onLayout,
            ),
            if (!vertical)
              _Action(
                icon: Icons.refresh,
                label: 'إعادة العدّ',
                onTap: onReset,
              ),
          ],
        ),
      ),
    );
  }
}

class _Action extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  const _Action({required this.icon, required this.label, this.onTap});

  @override
  Widget build(BuildContext context) {
    final off = onTap == null;
    final color = off ? Theme.of(context).disabledColor : AppTheme.primaryColor;
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 21, color: color),
              const SizedBox(height: 3),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 10.5, color: color),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// بطاقةُ ذكرٍ في التصفّح الرأسيّ — والبطاقةُ كلُّها زرُّ العدّ
class _DhikrCard extends StatelessWidget {
  final Dhikr dhikr;
  final int count;
  final VoidCallback onTap;
  final VoidCallback onReset;

  const _DhikrCard({
    required this.dhikr,
    required this.count,
    required this.onTap,
    required this.onReset,
  });

  @override
  Widget build(BuildContext context) {
    final done = count >= dhikr.repeat;
    final color = done ? AppTheme.successColor : AppTheme.primaryColor;
    final dark = Theme.of(context).brightness == Brightness.dark;

    return Material(
      color: done
          ? AppTheme.successColor.withValues(alpha: dark ? 0.16 : 0.08)
          : Theme.of(context).cardColor,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: done ? null : onTap,
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: color.withValues(alpha: done ? 0.5 : 0.2)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (dhikr.title.isNotEmpty) ...[
                Text(dhikr.title,
                    style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                        color: color)),
                const SizedBox(height: 6),
              ],
              Text(
                dhikr.text,
                textAlign: TextAlign.justify,
                style: const TextStyle(fontSize: 17, height: 1.9),
              ),
              if (dhikr.virtue.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppTheme.secondaryColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(dhikr.virtue,
                      style: const TextStyle(fontSize: 12, height: 1.6)),
                ),
              ],
              const SizedBox(height: 12),
              Row(
                children: [
                  if (dhikr.source.isNotEmpty)
                    Expanded(
                      child: Text(
                        dhikr.source,
                        style: TextStyle(
                            fontSize: 11, color: Colors.grey[600]),
                      ),
                    )
                  else
                    const Spacer(),
                  if (count > 0)
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: 'إعادة العدّ',
                      icon: const Icon(Icons.refresh, size: 18),
                      onPressed: onReset,
                    ),
                  const SizedBox(width: 4),
                  _Counter(count: count, total: dhikr.repeat, color: color),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// عدّادُ الذكر في البطاقة: «٣ / ١٠٠»، وعلامةُ إتمامٍ حين يكتمل
class _Counter extends StatelessWidget {
  final int count;
  final int total;
  final Color color;

  const _Counter({
    required this.count,
    required this.total,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    if (total <= 1) {
      return Icon(
        count > 0 ? Icons.check_circle : Icons.radio_button_unchecked,
        color: count > 0 ? AppTheme.successColor : Colors.grey,
        size: 24,
      );
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        '$count / $total',
        style: TextStyle(
            fontWeight: FontWeight.bold, fontSize: 13, color: color),
      ),
    );
  }
}
