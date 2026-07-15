import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/report_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تقرير تقدم الطالب: نسبة الحفظ، النتائج، الحضور
class StudentReportScreen extends StatefulWidget {
  final String studentId;
  final String? studentName;

  const StudentReportScreen({
    super.key,
    required this.studentId,
    this.studentName,
  });

  @override
  State<StudentReportScreen> createState() => _StudentReportScreenState();
}

class _StudentReportScreenState extends State<StudentReportScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<ReportProvider>().fetchStudentReport(widget.studentId);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('تقرير ${widget.studentName ?? 'الطالب'}'),
      ),
      body: Consumer<ReportProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading) {
            return const Center(child: CircularProgressIndicator());
          }

          final report = provider.studentReport;
          if (report == null) {
            return ErrorRetry(
              message: provider.error ?? 'تعذر تحميل التقرير',
              onRetry: () =>
                  provider.fetchStudentReport(widget.studentId),
            );
          }

          final memorization = report['memorization'] ?? {};
          final recitations = report['recitations'] ?? {};
          final attendance = report['attendance'] ?? {};
          final partsPassed =
              List<int>.from(memorization['partsPassed'] ?? []);
          final progress =
              (memorization['progressPercent'] ?? 0).toDouble();

          return SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // دائرة التقدم
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        SizedBox(
                          height: 160,
                          child: Stack(
                            alignment: Alignment.center,
                            children: [
                              PieChart(
                                PieChartData(
                                  startDegreeOffset: -90,
                                  sectionsSpace: 0,
                                  centerSpaceRadius: 55,
                                  sections: [
                                    PieChartSectionData(
                                      value: progress
                                          .clamp(0.01, 100)
                                          .toDouble(),
                                      color: AppTheme.primaryColor,
                                      radius: 20,
                                      showTitle: false,
                                    ),
                                    PieChartSectionData(
                                      value: (100 - progress)
                                          .clamp(0.01, 100)
                                          .toDouble(),
                                      color: Colors.grey[200],
                                      radius: 20,
                                      showTitle: false,
                                    ),
                                  ],
                                ),
                              ),
                              Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    '${memorization['partsPassedCount'] ?? 0}',
                                    style: const TextStyle(
                                      fontSize: 32,
                                      fontWeight: FontWeight.bold,
                                      color: AppTheme.primaryColor,
                                    ),
                                  ),
                                  const Text('من 30 جزءاً',
                                      style: TextStyle(fontSize: 12)),
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text('نسبة الحفظ: $progress%',
                            style: const TextStyle(
                                fontWeight: FontWeight.bold)),
                      ],
                    ),
                  ),
                ),

                // إحصائيات التسميع
                Row(
                  children: [
                    Expanded(
                      child: StatCard(
                        title: 'تسميعات ناجحة',
                        value: '${recitations['passed'] ?? 0}',
                        icon: Icons.check_circle_outline,
                        color: Colors.green,
                      ),
                    ),
                    Expanded(
                      child: StatCard(
                        title: 'محاولات راسبة',
                        value: '${recitations['failed'] ?? 0}',
                        icon: Icons.cancel_outlined,
                        color: Colors.red,
                      ),
                    ),
                    Expanded(
                      child: StatCard(
                        title: 'متوسط الدرجات',
                        value: recitations['averageScore'] != null
                            ? '${recitations['averageScore']}'
                            : '—',
                        icon: Icons.grade_outlined,
                        color: AppTheme.secondaryColor,
                      ),
                    ),
                  ],
                ),

                // الحضور
                if ((attendance['present'] ?? 0) +
                        (attendance['absent'] ?? 0) +
                        (attendance['late'] ?? 0) >
                    0)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('الحضور',
                              style:
                                  TextStyle(fontWeight: FontWeight.bold)),
                          const SizedBox(height: 8),
                          Row(
                            mainAxisAlignment:
                                MainAxisAlignment.spaceAround,
                            children: [
                              _AttendanceStat(
                                  label: 'حاضر',
                                  value: attendance['present'] ?? 0,
                                  color: Colors.green),
                              _AttendanceStat(
                                  label: 'غائب',
                                  value: attendance['absent'] ?? 0,
                                  color: Colors.red),
                              _AttendanceStat(
                                  label: 'متأخر',
                                  value: attendance['late'] ?? 0,
                                  color: Colors.orange),
                              _AttendanceStat(
                                  label: 'مستأذن',
                                  value: attendance['excused'] ?? 0,
                                  color: Colors.blueGrey),
                            ],
                          ),
                          if (attendance['rate'] != null) ...[
                            const SizedBox(height: 8),
                            Text('نسبة الحضور: ${attendance['rate']}%'),
                          ],
                        ],
                      ),
                    ),
                  ),

                // الأجزاء المحفوظة
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('الأجزاء المُتقنة',
                            style: TextStyle(fontWeight: FontWeight.bold)),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: List.generate(30, (i) {
                            final part = i + 1;
                            final passed = partsPassed.contains(part);
                            return Container(
                              width: 36,
                              height: 36,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: passed
                                    ? AppTheme.primaryColor
                                    : Colors.grey[200],
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                '$part',
                                style: TextStyle(
                                  color: passed
                                      ? Colors.white
                                      : Colors.grey[500],
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            );
                          }),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _AttendanceStat extends StatelessWidget {
  final String label;
  final int value;
  final Color color;

  const _AttendanceStat({
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          '$value',
          style: TextStyle(
              fontSize: 20, fontWeight: FontWeight.bold, color: color),
        ),
        Text(label, style: const TextStyle(fontSize: 12)),
      ],
    );
  }
}
