import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/user_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة حجز موعد تسميع
class BookRecitationScreen extends StatefulWidget {
  const BookRecitationScreen({super.key});

  @override
  State<BookRecitationScreen> createState() => _BookRecitationScreenState();
}

class _BookRecitationScreenState extends State<BookRecitationScreen> {
  final _notesController = TextEditingController();

  User? _selectedStudent;
  User? _selectedTeacher;
  DateTime _selectedDate = DateTime.now().add(const Duration(days: 1));
  TimeOfDay _selectedTime = const TimeOfDay(hour: 10, minute: 0);
  final Set<int> _selectedParts = {};
  bool _submitting = false;

  List<User> _students = [];
  List<User> _teachers = [];
  bool _loadingMembers = true;

  @override
  void initState() {
    super.initState();
    _loadMembers();
  }

  @override
  void dispose() {
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _loadMembers() async {
    final memberProvider = context.read<MemberProvider>();
    final auth = context.read<AuthProvider>();

    await memberProvider.fetchMembers();
    if (!mounted) return;

    setState(() {
      _students = memberProvider.students;
      _teachers = memberProvider.teachers;
      // الشيخ يحجز لنفسه فقط
      if (auth.user?.isTeacher == true) {
        _selectedTeacher = User(
          id: auth.user!.id,
          name: auth.user!.name,
          phoneNumber: auth.user!.phoneNumber,
          role: 'teacher',
        );
        _teachers = [_selectedTeacher!];
      }
      _loadingMembers = false;
    });
  }

  String get _timeString {
    final h = _selectedTime.hour.toString().padLeft(2, '0');
    final m = _selectedTime.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  Future<void> _submit() async {
    if (_selectedStudent == null) {
      showAppSnackBar(context, 'اختر الطالب', isError: true);
      return;
    }
    if (_selectedTeacher == null) {
      showAppSnackBar(context, 'اختر الشيخ', isError: true);
      return;
    }
    if (_selectedParts.isEmpty) {
      showAppSnackBar(context, 'اختر جزءاً واحداً على الأقل', isError: true);
      return;
    }

    setState(() => _submitting = true);

    final provider = context.read<RecitationProvider>();
    final success = await provider.createRecitation(
      studentId: _selectedStudent!.id,
      teacherId: _selectedTeacher!.id,
      partNumbers: _selectedParts.toList()..sort(),
      scheduledDate: _selectedDate,
      scheduledTime: _timeString,
      notes: _notesController.text.trim(),
    );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (success) {
      showAppSnackBar(context, 'تم حجز موعد التسميع بنجاح');
      context.pop();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('حجز موعد تسميع')),
      body: _loadingMembers
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // اختيار الطالب
                  DropdownButtonFormField<User>(
                    value: _selectedStudent,
                    decoration: const InputDecoration(
                      labelText: 'الطالب',
                      prefixIcon: Icon(Icons.school_outlined),
                    ),
                    items: _students
                        .map((s) => DropdownMenuItem(
                              value: s,
                              child: Text(s.name),
                            ))
                        .toList(),
                    onChanged: (value) =>
                        setState(() => _selectedStudent = value),
                  ),
                  const SizedBox(height: 16),

                  // اختيار الشيخ
                  DropdownButtonFormField<User>(
                    value: _selectedTeacher,
                    decoration: const InputDecoration(
                      labelText: 'الشيخ',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                    items: _teachers
                        .map((t) => DropdownMenuItem(
                              value: t,
                              child: Text(t.name),
                            ))
                        .toList(),
                    onChanged: _teachers.length == 1
                        ? null
                        : (value) => setState(() => _selectedTeacher = value),
                  ),
                  const SizedBox(height: 16),

                  // التاريخ والوقت
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          icon: const Icon(Icons.calendar_today, size: 18),
                          label: Text(intl.DateFormat('yyyy/MM/dd')
                              .format(_selectedDate)),
                          onPressed: () async {
                            final picked = await showDatePicker(
                              context: context,
                              initialDate: _selectedDate,
                              firstDate: DateTime.now(),
                              lastDate: DateTime.now()
                                  .add(const Duration(days: 365)),
                            );
                            if (picked != null) {
                              setState(() => _selectedDate = picked);
                            }
                          },
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: OutlinedButton.icon(
                          icon: const Icon(Icons.access_time, size: 18),
                          label: Text(_timeString),
                          onPressed: () async {
                            final picked = await showTimePicker(
                              context: context,
                              initialTime: _selectedTime,
                            );
                            if (picked != null) {
                              setState(() => _selectedTime = picked);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // اختيار الأجزاء
                  Text(
                    'الأجزاء المراد تسميعها (${_selectedParts.length})',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: List.generate(30, (i) {
                      final partNumber = i + 1;
                      final selected = _selectedParts.contains(partNumber);
                      return FilterChip(
                        label: Text('$partNumber'),
                        tooltip: AppConstants.juzNames[partNumber],
                        selected: selected,
                        onSelected: (value) {
                          setState(() {
                            if (value) {
                              _selectedParts.add(partNumber);
                            } else {
                              _selectedParts.remove(partNumber);
                            }
                          });
                        },
                        selectedColor:
                            AppTheme.primaryColor.withOpacity(0.2),
                        checkmarkColor: AppTheme.primaryColor,
                      );
                    }),
                  ),
                  const SizedBox(height: 20),

                  // ملاحظات
                  TextFormField(
                    controller: _notesController,
                    decoration: const InputDecoration(
                      labelText: 'ملاحظات (اختياري)',
                      prefixIcon: Icon(Icons.notes_outlined),
                    ),
                    maxLines: 2,
                    maxLength: 500,
                  ),
                  const SizedBox(height: 16),

                  ElevatedButton(
                    onPressed: _submitting ? null : _submit,
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: _submitting
                          ? const SizedBox(
                              height: 24,
                              width: 24,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.5,
                                valueColor: AlwaysStoppedAnimation<Color>(
                                    Colors.white),
                              ),
                            )
                          : const Text('تأكيد الحجز',
                              style: TextStyle(fontSize: 16)),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
