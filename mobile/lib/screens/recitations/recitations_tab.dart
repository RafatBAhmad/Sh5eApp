import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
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

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canBook = auth.user?.canManage == true || auth.user?.isTeacher == true;

    return Scaffold(
      body: Column(
        children: [
          // شريط الفلاتر
          SizedBox(
            height: 56,
            child: ListView(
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
                          recitation: provider.recitations[index]);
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

  const _RecitationCard({required this.recitation});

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
                '$dateStr • ${recitation.scheduledTime} • الشيخ ${recitation.teacherName}'),
          ],
        ),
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
