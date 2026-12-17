import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/ai_access.dart';
import '../../providers/ai_provider.dart';
import '../../utils/theme.dart';
import '../../utils/whatsapp.dart';
import '../../widgets/common.dart';
import '../../widgets/recite_streak_card.dart';

/// بوّابةُ «شيخي AI»: تُريه ما عنده، وتفتح له ما دُفع ثمنُه.
///
/// وهي **الشاشة الوحيدة** التي تُفتح لمن لا اشتراك له: كلُّ شاشات
/// الذكاء تمرّ من هنا، فلا يجد نفسَه في جلسةٍ ثم يُقال له «ادفع».
class AiPaywallScreen extends StatefulWidget {
  const AiPaywallScreen({super.key});

  @override
  State<AiPaywallScreen> createState() => _AiPaywallScreenState();
}

class _AiPaywallScreenState extends State<AiPaywallScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final provider = context.read<AiProvider>();
      provider.fetchStatus();
      // والمواظبةُ تُجلَب معها: لا اشتراكَ عليها، فتُعرَض لكل من فتح
      // البوّابة ولو لم يدفع
      provider.fetchRecite();
    });
  }

  /// التواصل للدفع — بالمعينة نفسها التي يفتح بها اشتراكُ الدار واتساب،
  /// فإصلاحُ الرابط أو تغييرُ نصّه يقع في موضعٍ واحد
  Future<void> _contact(String number) async {
    if (number.trim().isEmpty) {
      showAppSnackBar(context, 'رقم التواصل غير متاح الآن', isError: true);
      return;
    }
    await openWhatsApp(context, number,
        message: 'السلام عليكم، أريد الاشتراك في شيخي AI');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(title: const Text('شيخي AI')),
      body: Consumer<AiProvider>(
        builder: (context, provider, _) {
          if (provider.isLoading) {
            return const Center(child: CircularProgressIndicator());
          }
          if (provider.error != null) {
            return ErrorRetry(
              message: provider.error!,
              onRetry: provider.fetchStatus,
            );
          }
          return RefreshIndicator(
            onRefresh: provider.fetchStatus,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
              children: [
                _StatusCard(access: provider.access),
                const SizedBox(height: 16),
                const ReciteStreakCard(),
                const SizedBox(height: 12),
                // **وهذا البابُ مفتوحٌ لكل أحد.** المصحفُ مرفقٌ وصوتُ
                // القارئ من شبكةٍ عامّة، فلا ثانيةَ تُستهلَك على خادمنا.
                // ومن لا اشتراكَ له يقرأ ويُواظب — ولولا هذا لَرأى
                // عدّادَ الآيات صفراً أبداً ولا سبيلَ له إليه.
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () => context.push('/ai/read'),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.all(14),
                    ),
                    icon: const Icon(Icons.menu_book_outlined),
                    label: const Text('اقرأ مع القارئ — مجّاناً',
                        style: TextStyle(fontSize: 15)),
                  ),
                ),
                const SizedBox(height: 18),
                // أبوابُ الجلسات تُعرض لمن دفع فقط: من لا رصيدَ له لو
                // ضغطها لَفُتحت قناةٌ يردّها الجسرُ بعد لحظة — وذاك
                // وعدٌ يُخلَف، وأسوأُ من بابٍ مغلق
                if (provider.access.allowed) ...[
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () => context.push('/ai/talk'),
                      style: ElevatedButton.styleFrom(
                        padding: const EdgeInsets.all(16),
                      ),
                      icon: const Icon(Icons.graphic_eq),
                      label: const Text('ابدأ محادثةً صوتية',
                          style: TextStyle(fontSize: 16)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => context.push('/ai/recite'),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.all(14),
                      ),
                      icon: const Icon(Icons.record_voice_over_outlined),
                      label: const Text('سمّعْ وصحّحْ فوراً',
                          style: TextStyle(fontSize: 15)),
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
                const _FeatureList(),
                const SizedBox(height: 20),
                if (!provider.access.subscribed) ...[
                  // **قبل السعر لا بعده**: رخصةُ نموذج التجويد تشترط أن
                  // يكون السبيلُ المجّانيُّ ظاهراً قبل أن يُطلَب الدفع
                  const _FreeTajweedPath(),
                  const SizedBox(height: 12),
                  _PriceCard(access: provider.access),
                  if (provider.access.hasPrice) const SizedBox(height: 12),
                ],
                if (!provider.access.subscribed)
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () => _contact(provider.access.contactWhatsapp),
                      icon: const Icon(Icons.chat_outlined),
                      style: ElevatedButton.styleFrom(
                        padding: const EdgeInsets.all(16),
                      ),
                      label: Text(
                        provider.access.reason == 'expired'
                            ? 'جدّد الاشتراك'
                            : 'اشترك أو اشحن رصيدك',
                        style: const TextStyle(fontSize: 16),
                      ),
                    ),
                  ),
                const SizedBox(height: 14),
                // منبّه الصلاة يُفتح ولو انقضى الاشتراك: من انقضى اشتراكه
                // يرى منبّهاته ويُطفئها — ولا يُحبَس عنها لأنه لم يدفع
                OutlinedButton.icon(
                  onPressed: () => context.push('/ai/wake-calls'),
                  icon: const Icon(Icons.phone_in_talk_outlined, size: 18),
                  label: const Text('منبّه الصلاة بالاتصال'),
                ),
                const SizedBox(height: 14),
                Text(
                  'يُخصَم الرصيد بقدر ما تتكلّم فعلاً — بالثانية لا بالدقيقة.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _StatusCard extends StatelessWidget {
  final AiAccess access;
  const _StatusCard({required this.access});

  @override
  Widget build(BuildContext context) {
    final color = access.allowed ? AppTheme.successColor : AppTheme.primaryColor;
    final dark = Theme.of(context).brightness == Brightness.dark;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: color.withValues(alpha: dark ? 0.16 : 0.08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withValues(alpha: 0.3)),
      ),
      child: Column(
        children: [
          Icon(
            access.allowed ? Icons.verified_outlined : Icons.lock_outline,
            size: 42,
            color: color,
          ),
          const SizedBox(height: 12),
          Text(
            access.title,
            textAlign: TextAlign.center,
            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
          ),
          const SizedBox(height: 6),
          Text(
            access.subtitle,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 13, height: 1.6),
          ),
          if (access.usedSeconds > 0) ...[
            const SizedBox(height: 10),
            Text(
              'استعملتَ ${access.usedSeconds ~/ 60} دقيقة حتى الآن',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ],
        ],
      ),
    );
  }
}

/// ما هو مدفوعٌ وما هو مجّاني — **يُقال قبل الدفع لا بعده.**
///
/// وكان يُقال «ما يفتحه لك» فحسب، فلا يعرف من فتح البوّابةَ أيُّ هذه
/// الأبواب يلزمه له مال. وقد صار في شيخي AI مجّانيٌّ كثير — المصحفُ
/// وصوتُ القارئ والقراءةُ معه والمواظبةُ وسماعُ تلاوتك — فالخلطُ بينهما
/// يُفقد المجّانيَّ قدرَه ويجعل المدفوعَ مفاجأة.
///
/// **والقاعدةُ في القسمة واحدة**: ما يُستهلَك بالثانية أو بالحوسبة
/// مدفوع، وما لا يكلّف تشغيلاً مجّاني.
class _FeatureList extends StatelessWidget {
  const _FeatureList();

  static const _paid = [
    (
      Icons.record_voice_over_outlined,
      'التسميع والتصحيح الفوري',
      'تتلو فيُقابَل كلامُك بنصّ المصحف كلمةً كلمة — ويُحاسَب بالدقيقة'
    ),
    (
      Icons.graphic_eq,
      'تحليل التجويد',
      'قياسُ المدود والسكتات على تلاوتك المحفوظة'
    ),
    (
      Icons.forum_outlined,
      'محادثةٌ صوتية بالعربية',
      'تسأل وتُجاب، وتقاطعه فيسكت كما يفعل معلّمُك'
    ),
    (
      Icons.phone_in_talk_outlined,
      'منبّه الصلاة بالاتصال',
      'يتّصل بك حتى تردّ — لا رنّةٌ تُطفأ وأنت نائم'
    ),
  ];

  static const _free = [
    (
      Icons.menu_book_outlined,
      'المصحف كاملاً في التطبيق',
      'تختار السورة والآيات بلا أن تأتي بالنصّ من مكانٍ آخر'
    ),
    (
      Icons.headphones_outlined,
      'صوت سبعة قرّاء',
      'تسمع المقطع وتردّد معه — ويُبَثّ من شبكةٍ عامّة لا من خادمنا'
    ),
    (
      Icons.local_fire_department_outlined,
      'آيات اليوم وأيام المواظبة',
      'هدفٌ يوميٌّ تضبطه، وسلسلةٌ لا تنكسر ما واظبت'
    ),
  ];

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Group(
          title: 'يحتاج اشتراكاً أو رصيداً',
          badge: 'مدفوع',
          tone: AppTheme.primaryColor,
          items: _paid,
        ),
        const SizedBox(height: 18),
        _Group(
          title: 'مجّانٌ لكل مستخدم',
          badge: 'مجّاني',
          tone: AppTheme.successColor,
          items: _free,
        ),
      ],
    );
  }
}

class _Group extends StatelessWidget {
  final String title;
  final String badge;
  final Color tone;
  final List<(IconData, String, String)> items;

  const _Group({
    required this.title,
    required this.badge,
    required this.tone,
    required this.items,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(title,
                style: const TextStyle(
                    fontWeight: FontWeight.bold, fontSize: 14)),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: tone.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: tone.withValues(alpha: 0.4)),
              ),
              child: Text(
                badge,
                style: TextStyle(
                    fontSize: 11, fontWeight: FontWeight.bold, color: tone),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        ...items.map((f) => Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(f.$1, color: tone, size: 22),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(f.$2,
                            style: const TextStyle(
                                fontWeight: FontWeight.bold, fontSize: 14)),
                        Text(f.$3,
                            style: TextStyle(
                                fontSize: 12,
                                height: 1.5,
                                color: Colors.grey[700])),
                      ],
                    ),
                  ),
                ],
              ),
            )),
      ],
    );
  }
}

/// السعرُ مكتوباً — **لا «تواصلْ لتعرف».**
///
/// من لا يعرف الثمنَ لا يضغط زرَّ الاشتراك، ومن ضغطه ليسأل عن الثمن ثم
/// وجده فوق ما قدّر انصرف وقد أخذ من وقتك ووقته. والسعرُ يأتي من الخادم
/// (`aiPricing` في إعدادات المنصة)، فتغييرُه لا يحتاج إصداراً في المتجر.
class _PriceCard extends StatelessWidget {
  final AiAccess access;
  const _PriceCard({required this.access});

  @override
  Widget build(BuildContext context) {
    if (!access.hasPrice) return const SizedBox.shrink();

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppTheme.primaryColor.withValues(alpha: 0.06),
        borderRadius: BorderRadius.circular(14),
        border:
            Border.all(color: AppTheme.primaryColor.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // الباقاتُ أوّلاً: هي ما يُباع، والسطرُ النصّيُّ تحتها شرحٌ له
          if (access.packs.isNotEmpty) ...[
            const Text(
              'باقاتُ الدقائق',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: AppTheme.primaryColor,
              ),
            ),
            const SizedBox(height: 10),
            ...access.packs.map((pack) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          pack.title,
                          style: const TextStyle(fontSize: 15),
                        ),
                      ),
                      Text(
                        pack.priceLabel,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: AppTheme.primaryColor,
                        ),
                      ),
                    ],
                  ),
                )),
            if (access.monthlyPrice.isNotEmpty ||
                access.priceNote.isNotEmpty)
              const SizedBox(height: 4),
          ],
          if (access.monthlyPrice.isNotEmpty)
            Text(
              access.monthlyPrice,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.bold,
                color: AppTheme.primaryColor,
              ),
            ),
          if (access.packPrice.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'أو ${access.packPrice}',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 14),
            ),
          ],
          if (access.priceNote.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              access.priceNote,
              textAlign: TextAlign.center,
              style: TextStyle(
                  fontSize: 12, height: 1.6, color: Colors.grey[700]),
            ),
          ],
        ],
      ),
    );
  }
}
\n
/// السبيلُ المجّانيُّ لتصحيح التجويد — **شرطٌ في رخصة النموذج.**
///
/// رخصةُ «معلّم القرآن» (QML 1.0 §2.3(b)) تُلزم من أخذ أجراً أن يفتح
/// سبيلاً مجّانياً واضحاً لما يقدّمه النموذج: تلقائياً لسكّان الاقتصادات
/// منخفضة ومتوسطة الدخل الدنيا، وبإقرارٍ ذاتيٍّ لمن لا يستطيع في أيّ
/// بلدٍ كان — **بلا تحقّقٍ ولا اختبارِ حالٍ ولا مراجعةِ دعم**، وظاهراً
/// **قبل** أن يُطلَب الدفع.
///
/// ولذلك هو فوق بطاقة السعر لا تحتها، وزرُّه يفتح البابَ في ضغطةٍ لا
/// يفتح محادثةً مع أحد.
class _FreeTajweedPath extends StatefulWidget {
  const _FreeTajweedPath();

  @override
  State<_FreeTajweedPath> createState() => _FreeTajweedPathState();
}

class _FreeTajweedPathState extends State<_FreeTajweedPath> {
  bool _busy = false;

  Future<void> _declare() async {
    setState(() => _busy = true);
    final err = await context.read<AiProvider>().declareCannotAfford(true);
    if (!mounted) return;
    setState(() => _busy = false);
    showAppSnackBar(
      context,
      err ?? 'فُتح لك تصحيحُ التجويد — ولا شيءَ عليك',
      isError: err != null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final access = context.watch<AiProvider>().access;

    if (access.tajweedFree) {
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppTheme.successColor.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(12),
          border:
              Border.all(color: AppTheme.successColor.withValues(alpha: 0.3)),
        ),
        child: Row(
          children: [
            const Icon(Icons.volunteer_activism_outlined,
                size: 20, color: AppTheme.successColor),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                access.tajweedFreeReason == 'declared'
                    ? 'تصحيحُ التجويد مفتوحٌ لك مجّاناً بإقرارك'
                    : 'تصحيحُ التجويد مجّانيٌّ في بلدك',
                style: const TextStyle(fontSize: 13, height: 1.6),
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'ومن لا يستطيع الدفعَ فتصحيحُ التجويد مفتوحٌ له — إقرارٌ منه '
          'يكفي، ولا يُسأل عن سببٍ ولا يُراجَع.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12, height: 1.7, color: Colors.grey[700]),
        ),
        const SizedBox(height: 6),
        TextButton.icon(
          onPressed: _busy ? null : _declare,
          icon: const Icon(Icons.volunteer_activism_outlined, size: 18),
          label: Text(_busy ? 'يُفتَح…' : 'لا أستطيع الدفع — افتحْه لي'),
        ),
      ],
    );
  }
}
