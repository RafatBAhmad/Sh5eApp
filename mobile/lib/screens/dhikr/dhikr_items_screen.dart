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
/// الكبس الشاشةُ كلُّها ومعها مسبحةٌ ثابتةٌ أسفلَها تعدّ صاعدةً إلى العدد.
///
/// **وتبقى القائمةُ خياراً** («التصفّح الرأسيّ»): من أراد أن يرى أذكارَ
/// البابِ كلَّها مسروداً وجدها، ومن أراد أن يذكر صفحةً صفحةً فهو الأصل.
/// واختيارُه يُحفَظ فلا يُعاد في كلِّ فتحة.
///
/// **ولا يُخلَط هذا بـ`DhikrCategory.isPaged`** وإن اشتركا في لفظ
/// «الصفحة»، فبينهما فرقان:
///
/// - `isPaged` **حكمُ البابِ نفسِه** يأتي من الخادم، وبه يُصرَف البابُ
///   كلُّه إلى `DhikrReaderScreen` — وتلك شاشةُ **متونٍ تُحفَظ** لا
///   أذكارٍ تُعَدّ، فلا مسبحةَ فيها أصلاً.
/// - و«التصفّح الرأسيّ» ههنا **اختيارُ قارئٍ** في جهازه، لا يُعرَف عند
///   الخادم، وإنّما يقلب هذه الشاشةَ وحدَها بين الصفحةِ والقائمة.
///
/// فلا يُوحَّد البابان: الأوّلُ يختار شاشة، والثاني يختار شكلاً فيها.
///
/// **والاختيارُ عامٌّ لا لكلِّ بابٍ اختيارُه**: من أحبّ السردَ أحبّه في
/// الصباحِ والمساءِ جميعاً — وهو هيئةُ قراءةٍ لا ضبطُ بابٍ بعينه. ولو
/// أُريد لكلِّ بابٍ حكمُه لَلزم أن يُفهرَس المحفوظُ بمفتاح البابِ.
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

  /// **مفتاحُ الذكر الذي نحن عليه، لا موضعُه وحدَه.**
  ///
  /// فالموضعُ رقمٌ في قائمةٍ تُرتَّب بـ`order`، ومزامنةٌ صامتةٌ قد
  /// تُبدّل ترتيبَ ذكرٍ أو تُقحم بينها جديداً — فيقع الرقمُ على غير
  /// صاحبه، وينتقل القارئُ من ذكره وهو لم يتحرّك. فيُحفَظ المفتاحُ
  /// ليُردَّ الموضعُ إليه إن زاغ.
  String? _atKey;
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

  /// **يُسكَت الصوتُ متى فارقنا ذِكرَه.**
  ///
  /// وإلّا بقي صوتُ ذكرٍ يُسمَع ونحن في غيره: فزرُّ الصفحةِ التي نحن
  /// فيها يقول «الاستماع» — إذ `_playing` لذِكرٍ آخر — فلا يجد السامعُ
  /// ما يُسكِت به ما يسمع. وفي التصفّحِ الرأسيِّ لا زرَّ استماعٍ أصلاً،
  /// فيبقى الصوتُ لا يُدرَك له مُطفِئ.
  void _hush() {
    if (_playing == null) return;
    _audio?.stop();
    setState(() => _playing = null);
  }

  void _toggleLayout() {
    _advance?.cancel();
    _hush();
    final wasVertical = _vertical;
    setState(() => _vertical = !_vertical);
    DhikrService.instance.saveVerticalPref(_vertical);

    // **والرجوعُ إلى الصفحاتِ يُعيدنا إلى الذكر الذي كنّا عليه.**
    //
    // فـ`PageView` يُنزَع من الشجرة في التصفّح الرأسيّ ويُعاد بناؤه عند
    // الرجوع، وقد يعود مُسيّرُه إلى أوّل صفحةٍ بينما `_at` لا يزال على
    // موضعنا القديم — فيُعَدّ الذِكرُ المعروضُ بعدّادِ ذكرٍ غيرِه.
    // فيُلزَم الاثنان أن يتّفقا بعد أن يُبنى.
    if (!wasVertical) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_pages.hasClients) return;
      if ((_pages.page ?? 0).round() != _at) _pages.jumpToPage(_at);
    });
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
    //
    // **ويُحفَظ مفتاحُ التالي لا رقمُه.** فالمهلةُ نصفُ ثانيةٍ تكفي
    // مزامنةً صامتةً أن تُقحم ذكراً أو تُبدّل ترتيباً، فيقع الرقمُ على
    // غير من قصدناه. وهو حكمُ `_atKey` نفسُه في موضعٍ آخر.
    final nextKey = items[index + 1].key;
    _advance?.cancel();
    _advance = Timer(const Duration(milliseconds: 550), () {
      if (!mounted || !_pages.hasClients) return;
      final now = provider.bundle.itemsOf(widget.categoryKey);
      final to = now.indexWhere((d) => d.key == nextKey);
      if (to < 0) return;
      _pages.animateToPage(
        to,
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

    // **يُعلَن المُشتغِلُ قبل الانتظار لا بعده.**
    //
    // فـ`play` تُهيّئ المصدرَ وتنتظر، وقد يطول ذلك برابطٍ بعيد. فلو
    // أُعلن بعدها لَمرّ من انتقل في أثناء التهيئة بـ`_hush` وهو يرى
    // `_playing` فارغاً فلا يُسكِت شيئاً، ثمّ ينطق الصوتُ لذكرٍ
    // فارقناه — ولعلّ الصفحةَ التي صرنا إليها لا زرَّ استماعٍ فيها،
    // فلا يُدرَك له مُطفِئ.
    setState(() => _playing = dhikr.key);
    try {
      await player.stop();
      await player.play(UrlSource(dhikr.audioUrl.trim()));
      if (!mounted) return;
      // وإن أُسكِتَ في أثناء التهيئة فقد بطل أمرُه: يُوقَف ما بدأ الآن
      if (_playing != dhikr.key) await player.stop();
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
                _Totals(done: done, total: items.length),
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
                  onLayout: _toggleLayout,
                  onListen: null,
                  onReset: null,
                ),
              ],
            );
          }

          final at = _at.clamp(0, items.length - 1);
          // أوّلُ ذكرٍ لا يمرّ بـ`onPageChanged` — لا يُنادى إلّا عند
          // انتقال — فيُتبنّى ههنا. ولا `setState`: لا يُغيّر هذا شيئاً
          // ممّا يُرسَم في هذا الإطار
          _atKey ??= items[at].key;
          // فإن بدّلت مزامنةٌ صامتةٌ الترتيبَ وقعنا على غير ذكرِنا،
          // فنُردّ إليه. ولو ذهب الذكرُ نفسُه (أُطفئ) بقينا حيث نحن:
          // ردُّ القارئ إلى أوّل الباب أسوأُ من إبقائه قريباً منه
          if (items[at].key != _atKey) {
            final moved = items.indexWhere((d) => d.key == _atKey);
            if (moved >= 0 && moved != at) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted && _pages.hasClients) _pages.jumpToPage(moved);
              });
            }
          }
          final current = items[at];

          return Column(
            children: [
              Expanded(
                child: PageView.builder(
                  controller: _pages,
                  itemCount: items.length,
                  onPageChanged: (i) {
                    _advance?.cancel();
                    // وهنا مجمعُ كلِّ انتقال: السحبُ باليد، والسهمان،
                    // والقفزُ من القائمة، والقلبُ بعد تمام العدد — كلُّها
                    // تمرّ بهذا، فيكفي أن يُسكَت الصوتُ فيه مرّةً واحدة
                    _hush();
                    setState(() {
                      _at = i;
                      _atKey = i < items.length ? items[i].key : null;
                    });
                  },
                  itemBuilder: (_, i) => _DhikrPage(
                    dhikr: items[i],
                    onTap: () => _tap(provider, items, i),
                  ),
                ),
              ),
              _CounterPanel(
                count: provider.countOf(current.key),
                repeat: current.repeat,
                done: done,
                total: items.length,
                onTap: () => _tap(provider, items, at),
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

/// «إجمالي الأذكار ٢ / ٢٨» في التصفّح الرأسيّ — إذ لا لوحَ عدٍّ هناك
/// يحمله، والبطاقاتُ تعدّ كلٌّ لنفسها
class _Totals extends StatelessWidget {
  final int done;
  final int total;

  const _Totals({required this.done, required this.total});

  @override
  Widget build(BuildContext context) {
    final all = total > 0 && done >= total;
    final color = all ? AppTheme.successColor : AppTheme.primaryColor;
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 2),
      child: Row(
        children: [
          Icon(all ? Icons.verified : Icons.auto_awesome_outlined,
              size: 16, color: color),
          const SizedBox(width: 6),
          Text(
            'إجمالي الأذكار  $done / $total',
            style: TextStyle(
                fontSize: 12.5, fontWeight: FontWeight.bold, color: color),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: total == 0 ? 0 : done / total,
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

/// صفحةُ ذكرٍ واحد: نصُّه، ثم مصدرُه، ثم فضلُه — ثلاثتُها ظاهرة.
///
/// **ولا يُخبَّأ المصدرُ خلفَ كبسة**: الذاكرُ يقرأ «[الإخلاص: ١-٤]»
/// فيعرف ما يقرأ، و«[من قالها ثلاثاً حين يمسي كفاه اللهُ من كلِّ
/// شيء]» فيعرف لِمَ يقرأ — وهما من الذكر لا حاشيةٌ عليه.
///
/// **والصفحةُ كلُّها زرُّ العدّ** مع الدائرةِ أسفلَها: الذاكرُ يُكرّر
/// مئةً، فلو لزمه أن يُصيب موضعاً بعينه في كلِّ مرّةٍ انشغل بإصبعه
/// عن ذكره.
class _DhikrPage extends StatelessWidget {
  final Dhikr dhikr;
  final VoidCallback onTap;

  const _DhikrPage({required this.dhikr, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final muted = Colors.grey[dark ? 400 : 700];

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (dhikr.title.isNotEmpty) ...[
              Text(
                dhikr.title,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: AppTheme.primaryColor,
                ),
              ),
              const SizedBox(height: 14),
            ],
            Text(
              dhikr.text,
              textAlign: TextAlign.center,
              // الذكرُ يُقرأ بخطٍّ فسيح: السطرُ المزدحم يُخطئ فيه البصر
              style: const TextStyle(fontSize: 20, height: 2.2),
            ),
            if (dhikr.source.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(
                '[${dhikr.source}]',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, height: 1.8, color: muted),
              ),
            ],
            if (dhikr.virtue.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                '[${dhikr.virtue}]',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13.5, height: 1.9, color: muted),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// لوحُ العدّ الثابتُ أسفلَ النصّ: إجمالي البابِ يساراً، والمسبحةُ
/// وسطاً، وعددُ مرّاتِ الذكر يميناً.
///
/// **وهو ثابتٌ لا يُمرَّر مع النصّ**: الذاكرُ يكبس وعينُه على عدده،
/// فلو ذهب العدّادُ مع التمرير لبحث عنه في كلِّ ذكرٍ طال نصُّه.
///
/// **والدائرةُ تعدّ صاعدةً**: تبدأ من صفرٍ وتبلغ العدد. وهي كالمسبحةِ
/// في اليد يُحصي بها ما قال، لا عدّاً تنازليّاً لما بقي.
class _CounterPanel extends StatelessWidget {
  /// كم قيل من هذا الذكر
  final int count;

  /// كم يُقال — «عدد مرّات الذكر»
  final int repeat;

  /// كم أُتمّ من أذكار البابِ اليوم، ومن كم
  final int done;
  final int total;

  final VoidCallback onTap;

  const _CounterPanel({
    required this.count,
    required this.repeat,
    required this.done,
    required this.total,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final complete = count >= repeat;
    final color = complete ? AppTheme.successColor : AppTheme.primaryColor;

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
      child: Row(
        children: [
          Expanded(
            child: _Side(
              label: 'عدد مرّات الذكر',
              value: '$repeat',
              color: AppTheme.primaryColor,
            ),
          ),
          _Bead(count: count, complete: complete, color: color, onTap: onTap),
          Expanded(
            child: _Side(
              label: 'إجمالي الأذكار',
              value: '$done / $total',
              color: done >= total && total > 0
                  ? AppTheme.successColor
                  : AppTheme.primaryColor,
            ),
          ),
        ],
      ),
    );
  }
}

/// عمودُ بيانٍ إلى جانب المسبحة: عنوانٌ فوقَ رقمه
class _Side extends StatelessWidget {
  final String label;
  final String value;
  final Color color;

  const _Side({
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          textAlign: TextAlign.center,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: 11.5, color: Colors.grey[600]),
        ),
        const SizedBox(height: 4),
        Text(
          value,
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.bold,
            color: color,
          ),
        ),
      ],
    );
  }
}

/// المسبحة نفسُها — دائرةٌ تُكبَس فتزيد، وتقف عند العدد
class _Bead extends StatelessWidget {
  final int count;
  final bool complete;
  final Color color;
  final VoidCallback onTap;

  const _Bead({
    required this.count,
    required this.complete,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: color.withValues(alpha: 0.12),
      shape: CircleBorder(
        side: BorderSide(color: color.withValues(alpha: 0.5), width: 3),
      ),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: complete ? null : onTap,
        child: SizedBox(
          width: 96,
          height: 96,
          child: Center(
            child: complete
                ? const Icon(Icons.check_rounded,
                    size: 42, color: AppTheme.successColor)
                : Text(
                    '$count',
                    style: TextStyle(
                      fontSize: 34,
                      fontWeight: FontWeight.bold,
                      color: color,
                    ),
                  ),
          ),
        ),
      ),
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
  final VoidCallback onLayout;
  final VoidCallback? onListen;
  final VoidCallback? onReset;

  const _Actions({
    required this.vertical,
    required this.playing,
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
