import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/notification_model.dart';
import '../../providers/notification_provider.dart';
import '../../services/push_notification_service.dart';
import '../../utils/notification_link.dart';
import '../../utils/time_format.dart';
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
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final provider = context.read<NotificationProvider>();
      await provider.fetchNotifications(refresh: true);
      // رآها المستخدم فعلاً: نُنهي حالة «غير مقروء» ونمسح إشعارات الدرج
      // المعلّقة — كانت تبقى فيظنّها إشعاراً جديداً كلّما نظر إلى هاتفه
      if (provider.unreadCount > 0) await provider.markAllAsRead();
      await PushNotificationService().clearTray();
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

    final to = notificationDestination(notification.data);
    if (to != null) {
      context.push(to);
      return;
    }
    // إشعار بلا وجهة (تعميم إداري مثلاً) — نقول ذلك بدل ضغطة لا تفعل شيئاً
    showAppSnackBar(context, 'هذا الإشعار للعلم فقط — لا صفحة تُفتح له');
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
                        // بقيت بنظام 24 ساعة سهواً بعد تعميم نظام 12
                        '${intl.DateFormat('yyyy/MM/dd').format(notification.createdAt.toLocal())}'
                        ' — ${formatDateTime12(notification.createdAt.toLocal())}',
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
