import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../services/api_service.dart';
import '../../services/chat_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة «طالب الشهر» — كانت تملأ الصفحة الرئيسية، فنُقلت إلى شاشة تُفتح
/// بضغطة كما المسابقات والأنشطة.
class AwardsScreen extends StatefulWidget {
  const AwardsScreen({super.key});

  @override
  State<AwardsScreen> createState() => _AwardsScreenState();
}

class _AwardsScreenState extends State<AwardsScreen> {
  Map<String, dynamic>? _awards;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ApiService().get('/reports/awards', requiresAuth: true);
      if (!mounted) return;
      setState(() {
        _awards = Map<String, dynamic>.from(res['data'] ?? {});
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('طالب الشهر')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? ErrorRetry(message: _error!, onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: padSafeBottom(context, const EdgeInsets.all(12)),
                    children: [_AwardsCard(awards: _awards ?? const {})],
                  ),
                ),
    );
  }
}

/// طالب الشهر — أوائل الدار وأوائل حلقة العضو لا غير.
///
/// الطالب لا يرى أوائل الحلقات الأخرى: لا شأن له بها، ولا معنى لعرض أسماء
/// لا يعرفها. ثلاث فئات في كل نطاق: الحفظ (نسبة إنجاز الخطة)، وكمية الحفظ
/// (عدد الأجزاء)، والسلوك والانضباط (نقاط السلوك مع نسبة الحضور).
class _AwardsCard extends StatelessWidget {
  final Map<String, dynamic> awards;
  const _AwardsCard({required this.awards});

  /// قراءة متسامحة: `as List?` على شكل مختلف تُسقط الودجة كلها، فتبدو
  /// الصفحة مربعاً رمادياً بلا سبب مفهوم — وهذا ما يحدث حين يسبق الخادمُ
  /// التطبيقَ بتغيير شكل الاستجابة.
  static List<Map<String, dynamic>> _list(Map? scope, String key) {
    final raw = scope?[key];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map(Map<String, dynamic>.from).toList();
  }

  static bool _empty(Map? scope) =>
      _list(scope, 'memorization').isEmpty &&
      _list(scope, 'quantity').isEmpty &&
      _list(scope, 'behaviour').isEmpty;

  List<Widget> _categories(Map? scope) => [
        _AwardCategory(
          title: 'الأوائل في الحفظ',
          icon: Icons.menu_book_outlined,
          entries: _list(scope, 'memorization'),
          empty: 'لا خطة شهرية بعد',
        ),
        _AwardCategory(
          title: 'الأوائل في كمية الحفظ',
          icon: Icons.auto_stories_outlined,
          entries: _list(scope, 'quantity'),
          empty: 'لا أجزاء مُجازة هذا الشهر',
        ),
        _AwardCategory(
          title: 'الأوائل سلوكاً وانضباطاً',
          icon: Icons.volunteer_activism_outlined,
          entries: _list(scope, 'behaviour'),
          empty: 'لا نقاط سلوك هذا الشهر',
        ),
      ];

  @override
  Widget build(BuildContext context) {
    final rawInstitute = awards['institute'];
    final rawCircle = awards['circle'];
    final institute = rawInstitute is Map ? rawInstitute : null;
    final circle = rawCircle is Map ? rawCircle : null;
    final withoutPlan = (awards['withoutPlan'] as num?)?.toInt() ?? 0;

    if (_empty(institute) && _empty(circle)) {
      // نقول السبب صراحةً بدل شاشة فارغة تبدو معطّلة
      return const Padding(
        padding: EdgeInsets.only(top: 48),
        child: EmptyState(
          icon: Icons.emoji_events_outlined,
          message: 'طالب الشهر يُحسب من الحفظ والكمية والسلوك.\n'
              'لم تُسجَّل بيانات كافية هذا الشهر بعد.',
        ),
      );
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: const [
                  Icon(Icons.emoji_events, color: Colors.amber),
                  SizedBox(width: 8),
                  Text('طالب الشهر',
                      style: TextStyle(
                          fontWeight: FontWeight.bold, fontSize: 15)),
                ],
              ),

              _ScopeTitle(
                  icon: Icons.account_balance_outlined,
                  label: 'على مستوى الدار'),
              ..._categories(institute),

              if (circle != null) ...[
                _ScopeTitle(
                    icon: Icons.groups_outlined,
                    label: 'في حلقتك: ${circle['groupName'] ?? ''}'),
                ..._categories(circle),
              ],

              if (withoutPlan > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    '$withoutPlan طالباً بلا خطة شهرية فلم يدخلوا تقييم الحفظ',
                    style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                  ),
                ),
            ],
          ),
        ),
      );
  }
}

/// فاصل يميّز نطاق الجوائز: الدار أم الحلقة
class _ScopeTitle extends StatelessWidget {
  final IconData icon;
  final String label;
  const _ScopeTitle({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 14, bottom: 2),
      child: Row(
        children: [
          Icon(icon, size: 18, color: AppTheme.secondaryColor),
          const SizedBox(width: 6),
          Text(label,
              style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: AppTheme.secondaryColor)),
        ],
      ),
    );
  }
}

/// فئة واحدة من جوائز الشهر
class _AwardCategory extends StatelessWidget {
  final String title;
  final IconData icon;
  final List<Map<String, dynamic>> entries;
  final String empty;

  const _AwardCategory({
    required this.title,
    required this.icon,
    required this.entries,
    required this.empty,
  });

  static const _medals = ['🥇', '🥈', '🥉'];

  /// الضغط على فائز من حلقة أخرى لا يفتح محادثة — الخادم يقرّر ذلك
  Future<void> _message(
      BuildContext context, Map<String, dynamic> e) async {
    final chat = ChatService.instance;
    if (!chat.isReady && !await chat.init()) return;
    final id = await chat.openPrivate('${e['id']}', '${e['name']}');
    if (context.mounted) context.push('/chat/$id');
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 16, color: AppTheme.primaryColor),
              const SizedBox(width: 6),
              Text(title,
                  style: const TextStyle(
                      fontSize: 13, fontWeight: FontWeight.bold)),
            ],
          ),
          if (entries.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4, right: 22),
              child: Text(empty,
                  style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            )
          else
            ...entries.asMap().entries.map((row) {
              final e = row.value;
              final canMessage = e['canMessage'] == true;
              return Padding(
                padding: const EdgeInsets.only(top: 6, right: 22),
                child: Row(
                  children: [
                    if (row.key < _medals.length) ...[
                      Text(_medals[row.key],
                          style: const TextStyle(fontSize: 15)),
                      const SizedBox(width: 6),
                    ],
                    AppAvatar(
                      name: '${e['name']}',
                      imageData: e['avatar'],
                      radius: 13,
                      viewable: true,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${e['name']}',
                              style: const TextStyle(fontSize: 13),
                              overflow: TextOverflow.ellipsis),
                        ],
                      ),
                    ),
                    // القيمة ثم سطر يفسّرها («٦ من ٨ تسميع»، «حضور ٩٠٪»)
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text('${e['value']}${e['unit'] == '%' ? '%' : ' ${e['unit']}'}',
                            style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: AppTheme.primaryColor)),
                        if ('${e['detail'] ?? ''}'.isNotEmpty)
                          Text('${e['detail']}',
                              style: TextStyle(
                                  fontSize: 10, color: Colors.grey[600])),
                      ],
                    ),
                    if (canMessage)
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        padding: EdgeInsets.zero,
                        constraints:
                            const BoxConstraints(minWidth: 32, minHeight: 32),
                        tooltip: 'مراسلة',
                        icon: const Icon(Icons.chat_bubble_outline, size: 16),
                        onPressed: () => _message(context, e),
                      ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
