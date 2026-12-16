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

/// ما يفتحه الاشتراك — يُقال قبل الدفع لا بعده
class _FeatureList extends StatelessWidget {
  const _FeatureList();

  static const _items = [
    (
      Icons.record_voice_over_outlined,
      'التسميع والتصحيح الفوري',
      'تقرأ فيُنبَّه على الكلمة المتروكة والمبدَلة في حينها'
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

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text('ما يفتحه لك:',
            style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 10),
        ..._items.map((f) => Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(f.$1, color: AppTheme.primaryColor, size: 22),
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
