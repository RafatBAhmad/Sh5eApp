import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../utils/time_format.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تبويب التسميعات — قائمة مع فلاتر وpagination
class RecitationsTab extends StatefulWidget {
  const RecitationsTab({super.key});

  @override
  State<RecitationsTab> createState() => _RecitationsTabState();
}

class _RecitationsTabState extends State<RecitationsTab> {
  final _scrollController = ScrollController();
  String? _statusFilter;

  static const _filters = [
    (null, 'الكل'),
    ('scheduled', 'محجوز'),
    ('completed', 'مكتمل'),
    ('failed', 'راسب'),
    ('cancelled', 'ملغي'),
  ];

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<RecitationProvider>().fetchRecitations(refresh: true);
    });
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (_scrollController.position.pixels >=
        _scrollController.position.maxScrollExtent - 200) {
      context.read<RecitationProvider>().loadMore();
    }
  }

  /// الحالات التي يجوز إخفاؤها دفعة واحدة (المنتهية فقط)
  static const _bulkStatuses = ['completed', 'failed', 'cancelled'];

  String _statusLabel(String status) =>
      _filters.firstWhere((f) => f.$1 == status, orElse: () => (status, status)).$2;

  Widget _filterBar() {
    return ListView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      children: _filters.map((filter) {
        final selected = _statusFilter == filter.$1;
        return Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: FilterChip(
            label: Text(filter.$2),
            selected: selected,
            onSelected: (_) {
              setState(() => _statusFilter = filter.$1);
              context
                  .read<RecitationProvider>()
                  .fetchRecitations(status: filter.$1, refresh: true);
            },
            selectedColor: AppTheme.primaryColor.withOpacity(0.15),
            checkmarkColor: AppTheme.primaryColor,
          ),
        );
      }).toList(),
    );
  }

  /// إخفاء موعد واحد من القائمة — سجلّه وأثره في الإحصائيات يبقيان
  Future<void> _hide(Recitation recitation) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('إخفاء الموعد من القائمة'),
        content: Text(
          'سيختفي موعد ${recitation.studentName} من القائمة.\n'
          'سجلّه وأثره في إحصائيات الطالب يبقيان كما هما.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('تراجع'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: TextButton.styleFrom(foregroundColor: Colors.red),
            child: const Text('إخفاء'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final err = await provider.archiveRecitation(recitation.id);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'أُخفي الموعد من القائمة',
        isError: err != null);
  }

  /// إخفاء كل مواعيد الحالة المعروضة دفعة واحدة
  Future<void> _hideAll(String status) async {
    final label = _statusLabel(status);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('إخفاء كل «$label»'),
        content: const Text(
          'تختفي هذه المواعيد من القائمة، وتبقى سجلاتها وأثرها في '
          'الإحصائيات كما هي.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('تراجع'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: TextButton.styleFrom(foregroundColor: Colors.red),
            child: const Text('إخفاء الكل'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final err = await provider.archiveByStatus(status);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'أُخفيت المواعيد من القائمة',
        isError: err != null);
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    // الحجز صار لكل عضو: الطالب يحجز جلسةً يسمّع فيها لزميله أو لشيخه،
    // والخادم يتحقق أنه أحد طرفيها وأن الطرف الآخر في نطاقه.
    final canBook = auth.user?.role != 'parent';
    // الإخفاء متاح لمن يحجز: الإدارة لكل المواعيد، والشيخ لمواعيده
    final canHide = canBook;

    return Scaffold(
      body: Column(
        children: [
          // شريط الفلاتر + تنظيف القائمة من مواعيد الحالة المعروضة
          SizedBox(
            height: 56,
            child: Row(
              children: [
                Expanded(child: _filterBar()),
                if (canHide && _bulkStatuses.contains(_statusFilter))
                  IconButton(
                    tooltip: 'إخفاء كل «${_statusLabel(_statusFilter!)}»',
                    icon: const Icon(Icons.cleaning_services_outlined),
                    onPressed: () => _hideAll(_statusFilter!),
                  ),
              ],
            ),
          ),

          // القائمة
          Expanded(
            child: Consumer<RecitationProvider>(
              builder: (context, provider, child) {
                if (provider.isLoading && provider.recitations.isEmpty) {
                  return const Center(child: CircularProgressIndicator());
                }

                if (provider.error != null && provider.recitations.isEmpty) {
                  return ErrorRetry(
                    message: provider.error!,
                    onRetry: () => provider.fetchRecitations(
                        status: _statusFilter, refresh: true),
                  );
                }

                if (provider.recitations.isEmpty) {
                  return const EmptyState(
                    icon: Icons.menu_book_outlined,
                    message: 'لا توجد تسميعات',
                  );
                }

                return RefreshIndicator(
                  onRefresh: () => provider.fetchRecitations(
                      status: _statusFilter, refresh: true),
                  child: ListView.builder(
                    controller: _scrollController,
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.only(bottom: 88),
                    itemCount: provider.recitations.length +
                        (provider.isLoadingMore ? 1 : 0),
                    itemBuilder: (context, index) {
                      if (index >= provider.recitations.length) {
                        return const Center(
                          child: Padding(
                            padding: EdgeInsets.all(16),
                            child: CircularProgressIndicator(),
                          ),
                        );
                      }
                      return _RecitationCard(
                        recitation: provider.recitations[index],
                        canHide: canHide,
                        onHide: () => _hide(provider.recitations[index]),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
      floatingActionButton: canBook
          ? FloatingActionButton.extended(
              onPressed: () => context.push('/recitations/book'),
              icon: const Icon(Icons.add),
              label: const Text('حجز تسميع'),
            )
          : null,
    );
  }
}

class _RecitationCard extends StatelessWidget {
  final Recitation recitation;
  final bool canHide;
  final VoidCallback onHide;

  const _RecitationCard({
    required this.recitation,
    this.canHide = false,
    required this.onHide,
  });

  Color get _statusColor {
    switch (recitation.status) {
      case 'completed':
        return Colors.green;
      case 'failed':
        return Colors.red;
      case 'cancelled':
        return Colors.grey;
      case 'rescheduled':
        return Colors.orange;
      default:
        return AppTheme.accentColor;
    }
  }

  @override
  Widget build(BuildContext context) {
    final dateStr =
        intl.DateFormat('yyyy/MM/dd').format(recitation.scheduledDate);

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: ListTile(
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        leading: CircleAvatar(
          backgroundColor: _statusColor.withOpacity(0.12),
          child: Icon(
            recitation.isReview ? Icons.route_outlined : Icons.menu_book,
            color: _statusColor,
          ),
        ),
        title: Text(
          recitation.studentName,
          style: const TextStyle(fontWeight: FontWeight.bold),
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(recitation.contentLabel),
            Text(
                '$dateStr • ${formatTime12(recitation.scheduledTime)}'
                ' • الشيخ ${recitation.teacherName}'),
          ],
        ),
        onLongPress: canHide ? onHide : null,
        trailing: Chip(
          label: Text(
            AppConstants.recitationStatusName(recitation.status),
            style: TextStyle(fontSize: 12, color: _statusColor),
          ),
          backgroundColor: _statusColor.withOpacity(0.1),
          side: BorderSide.none,
        ),
        onTap: () => context.push('/recitations/${recitation.id}'),
      ),
    );
  }
}
