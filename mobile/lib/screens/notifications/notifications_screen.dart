import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/notification_model.dart';
import '../../providers/notification_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final _scrollController = ScrollController();

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(() {
      if (_scrollController.position.pixels >=
          _scrollController.position.maxScrollExtent - 200) {
        context.read<NotificationProvider>().loadMore();
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<NotificationProvider>().fetchNotifications(refresh: true);
    });
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  IconData _iconFor(String type) {
    switch (type) {
      case 'recitation_scheduled':
      case 'recitation_reminder':
        return Icons.event_outlined;
      case 'result_published':
        return Icons.grading_outlined;
      case 'certificate_ready':
        return Icons.workspace_premium_outlined;
      case 'attendance_alert':
        return Icons.fact_check_outlined;
      default:
        return Icons.notifications_outlined;
    }
  }

  void _onTap(AppNotification notification) {
    context.read<NotificationProvider>().markAsRead(notification.id);
    final recitationId = notification.data['recitationId'];
    if (recitationId != null) {
      context.push('/recitations/$recitationId');
      return;
    }
    // رابط داخلي مرفق بالإشعار (Deep Link) — مثل /dues أو /groups/:id
    final deepLink = notification.data['deepLink']?.toString();
    if (deepLink != null && deepLink.startsWith('/')) {
      context.push(deepLink);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('الإشعارات'),
        actions: [
          Consumer<NotificationProvider>(
            builder: (context, provider, child) {
              if (provider.unreadCount == 0) return const SizedBox.shrink();
              return TextButton(
                onPressed: provider.markAllAsRead,
                child: const Text(
                  'قراءة الكل',
                  style: TextStyle(color: Colors.white),
                ),
              );
            },
          ),
        ],
      ),
      body: Consumer<NotificationProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading && provider.notifications.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }

          if (provider.error != null && provider.notifications.isEmpty) {
            return ErrorRetry(
              message: provider.error!,
              onRetry: () => provider.fetchNotifications(refresh: true),
            );
          }

          if (provider.notifications.isEmpty) {
            return const EmptyState(
              icon: Icons.notifications_none,
              message: 'لا توجد إشعارات',
            );
          }

          return RefreshIndicator(
            onRefresh: () => provider.fetchNotifications(refresh: true),
            child: ListView.separated(
              controller: _scrollController,
              physics: const AlwaysScrollableScrollPhysics(),
              itemCount: provider.notifications.length,
              separatorBuilder: (_, __) => const Divider(height: 1),
              itemBuilder: (context, index) {
                final notification = provider.notifications[index];
                return ListTile(
                  tileColor: notification.isRead
                      ? null
                      : AppTheme.primaryColor.withOpacity(0.05),
                  leading: CircleAvatar(
                    backgroundColor: AppTheme.primaryColor.withOpacity(0.1),
                    child: Icon(
                      _iconFor(notification.type),
                      color: AppTheme.primaryColor,
                      size: 22,
                    ),
                  ),
                  title: Text(
                    notification.title,
                    style: TextStyle(
                      fontWeight: notification.isRead
                          ? FontWeight.normal
                          : FontWeight.bold,
                    ),
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(notification.message),
                      const SizedBox(height: 4),
                      Text(
                        intl.DateFormat('yyyy/MM/dd — HH:mm')
                            .format(notification.createdAt.toLocal()),
                        style:
                            TextStyle(fontSize: 11, color: Colors.grey[500]),
                      ),
                    ],
                  ),
                  isThreeLine: true,
                  onTap: () => _onTap(notification),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
