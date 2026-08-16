import '../utils/constants.dart';
import 'user_model.dart';

class GroupScheduleEntry {
  final String day;
  final String? startTime;
  final String? endTime;

  GroupScheduleEntry({required this.day, this.startTime, this.endTime});

  factory GroupScheduleEntry.fromJson(Map<String, dynamic> json) {
    return GroupScheduleEntry(
      day: json['day'] ?? '',
      startTime: json['startTime'],
      endTime: json['endTime'],
    );
  }

  String get dayArabic => AppConstants.dayNames[day] ?? day;
}

class Group {
  final String id;
  final String name;
  final String? description;
  final String teacherId;
  final String teacherName;
  final List<GroupScheduleEntry> schedule;
  final int maxStudents;
  final int studentsCount;
  final List<User> students;
  /// معرّف محادثة الحلقة التلقائية (circle_<groupId>) — يرسله الخادم
  final String? chatId;
  /// صورة الحلقة (data URI أو رابط)
  final String? image;
  /// بداية ونهاية فصل الحلقة (يضبطهما شيخها، وتتجاوز تواريخ الدار)
  final DateTime? termStart;
  final DateTime? termEnd;

  Group({
    required this.id,
    required this.name,
    this.description,
    required this.teacherId,
    required this.teacherName,
    this.schedule = const [],
    this.maxStudents = 30,
    this.studentsCount = 0,
    this.students = const [],
    this.chatId,
    this.image,
    this.termStart,
    this.termEnd,
  });

  factory Group.fromJson(Map<String, dynamic> json) {
    final teacher = json['teacher'];
    return Group(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: json['name'] ?? '',
      description: json['description'],
      teacherId: teacher is Map
          ? (teacher['_id'] ?? '').toString()
          : (teacher ?? '').toString(),
      teacherName: teacher is Map ? (teacher['name'] ?? 'شيخ') : 'شيخ',
      schedule: (json['schedule'] as List?)
              ?.map((s) => GroupScheduleEntry.fromJson(s))
              .toList() ??
          [],
      maxStudents: json['maxStudents'] ?? 30,
      studentsCount: json['studentsCount'] ?? 0,
      students: (json['students'] as List?)
              ?.map((s) => User.fromJson(s))
              .toList() ??
          [],
      chatId: json['chatId'],
      image: json['image'],
      termStart: DateTime.tryParse('${(json['term'] ?? const {})['startDate'] ?? ''}'),
      termEnd: DateTime.tryParse('${(json['term'] ?? const {})['endDate'] ?? ''}'),
    );
  }
}
