import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    final authProvider = Provider.of<AuthProvider>(context, listen: false);
    final recitationProvider =
        Provider.of<RecitationProvider>(context, listen: false);

    if (authProvider.user?.role == 'student') {
      await recitationProvider.fetchRecitations(
        studentId: authProvider.user?.id,
      );
    } else {
      await recitationProvider.fetchRecitations();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('تطبيق شيخي'),
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications),
            onPressed: () {
              // Navigate to notifications
            },
          ),
          IconButton(
            icon: const Icon(Icons.person),
            onPressed: () {
              // Navigate to profile
              _showProfileDialog();
            },
          ),
        ],
      ),
      body: IndexedStack(
        index: _selectedIndex,
        children: [
          _buildDashboard(),
          _buildRecitationsScreen(),
          _buildScheduleScreen(),
          _buildStatsScreen(),
        ],
      ),
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _selectedIndex,
        onTap: (index) {
          setState(() {
            _selectedIndex = index;
          });
        },
        type: BottomNavigationBarType.fixed,
        items: const [
          BottomNavigationBarItem(
            icon: Icon(Icons.dashboard),
            label: 'الرئيسية',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.book),
            label: 'التسميعات',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.calendar_today),
            label: 'الجدول',
          ),
          BottomNavigationBarItem(
            icon: Icon(Icons.bar_chart),
            label: 'الإحصائيات',
          ),
        ],
      ),
    );
  }

  Widget _buildDashboard() {
    return Consumer2<AuthProvider, RecitationProvider>(
      builder: (context, auth, recitation, child) {
        final user = auth.user;

        return RefreshIndicator(
          onRefresh: _loadData,
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Welcome Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      children: [
                        CircleAvatar(
                          radius: 40,
                          backgroundColor: Theme.of(context).primaryColor,
                          child: Text(
                            user?.name.substring(0, 1) ?? 'ش',
                            style: const TextStyle(
                              fontSize: 32,
                              color: Colors.white,
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          'مرحباً، ${user?.name ?? ""}',
                          style: Theme.of(context).textTheme.headlineSmall,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          user?.roleArabic ?? '',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ],
                    ),
                  ),
                ),

                const SizedBox(height: 16),

                // Quick Stats
                Row(
                  children: [
                    Expanded(
                      child: _buildStatCard(
                        title: 'التسميعات القادمة',
                        value: recitation.recitations
                            .where((r) => r.status == 'scheduled')
                            .length
                            .toString(),
                        icon: Icons.event,
                        color: Colors.blue,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _buildStatCard(
                        title: 'التسميعات المكتملة',
                        value: recitation.recitations
                            .where((r) => r.status == 'completed')
                            .length
                            .toString(),
                        icon: Icons.check_circle,
                        color: Colors.green,
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: 16),

                // Upcoming Recitations
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'التسميعات القادمة',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 16),
                        if (recitation.isLoading)
                          const Center(child: CircularProgressIndicator())
                        else if (recitation.recitations.isEmpty)
                          const Center(child: Text('لا توجد تسميعات'))
                        else
                          ...recitation.recitations
                              .where((r) => r.status == 'scheduled')
                              .take(5)
                              .map((r) => _buildRecitationCard(r))
                              .toList(),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildStatCard({
    required String title,
    required String value,
    required IconData icon,
    required Color color,
  }) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Icon(icon, size: 32, color: color),
            const SizedBox(height: 8),
            Text(
              value,
              style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                    color: color,
                    fontWeight: FontWeight.bold,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              title,
              style: Theme.of(context).textTheme.bodySmall,
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRecitationCard(recitation) {
    return ListTile(
      leading: Icon(Icons.book, color: Theme.of(context).primaryColor),
      title: Text('${recitation.parts.length} جزء - ${recitation.teacherName}'),
      subtitle: Text(
        '${recitation.scheduledDate.toString().substring(0, 10)} - ${recitation.scheduledTime}',
      ),
      trailing: Chip(
        label: Text(recitation.statusArabic),
        backgroundColor: Theme.of(context).primaryColor.withOpacity(0.1),
      ),
    );
  }

  Widget _buildRecitationsScreen() {
    return const Center(child: Text('شاشة التسميعات - قيد التطوير'));
  }

  Widget _buildScheduleScreen() {
    return const Center(child: Text('شاشة الجدول - قيد التطوير'));
  }

  Widget _buildStatsScreen() {
    return const Center(child: Text('شاشة الإحصائيات - قيد التطوير'));
  }

  void _showProfileDialog() {
    final authProvider = Provider.of<AuthProvider>(context, listen: false);

    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('الملف الشخصي'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: const Text('الاسم'),
              subtitle: Text(authProvider.user?.name ?? ''),
            ),
            ListTile(
              title: const Text('رقم الهاتف'),
              subtitle: Text(authProvider.user?.phoneNumber ?? ''),
            ),
            ListTile(
              title: const Text('الدور'),
              subtitle: Text(authProvider.user?.roleArabic ?? ''),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.pop(context);
            },
            child: const Text('إغلاق'),
          ),
          TextButton(
            onPressed: () async {
              await authProvider.logout();
              if (context.mounted) {
                Navigator.pushReplacementNamed(context, '/login');
              }
            },
            child: const Text('تسجيل الخروج'),
          ),
        ],
      ),
    );
  }
}
