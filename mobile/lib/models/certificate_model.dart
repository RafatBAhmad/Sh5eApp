import '../utils/constants.dart';
import 'recitation_model.dart';

class Certificate {
  final String id;
  final String certificateNumber;
  final String studentId;
  final String studentName;
  final String? instituteName;
  final String? teacherName;
  final List<Part> partsCompleted;
  final DateTime issueDate;
  final String status;
  final String? grade;
  final num? score;
  final String? notes;

  Certificate({
    required this.id,
    required this.certificateNumber,
    required this.studentId,
    required this.studentName,
    this.instituteName,
    this.teacherName,
    this.partsCompleted = const [],
    required this.issueDate,
    required this.status,
    this.grade,
    this.score,
    this.notes,
  });

  factory Certificate.fromJson(Map<String, dynamic> json) {
    final student = json['student'];
    final institute = json['institute'];
    final recitation = json['recitation'];

    String? teacherName;
    String? grade;
    num? score;
    if (recitation is Map) {
      final teacher = recitation['teacher'];
      if (teacher is Map) teacherName = teacher['name'];
      final result = recitation['result'];
      if (result is Map) {
        grade = result['grade'];
        score = result['score'];
      }
    }

    return Certificate(
      id: (json['_id'] ?? '').toString(),
      certificateNumber: json['certificateNumber'] ?? '',
      studentId: student is Map
          ? (student['_id'] ?? '').toString()
          : (student ?? '').toString(),
      studentName: student is Map ? (student['name'] ?? 'طالب') : 'طالب',
      instituteName: institute is Map ? institute['name'] : null,
      teacherName: teacherName,
      partsCompleted: (json['partsCompleted'] as List?)
              ?.map((p) => Part.fromJson(p))
              .toList() ??
          [],
      issueDate: DateTime.tryParse(json['issueDate'] ?? '') ?? DateTime.now(),
      status: json['status'] ?? 'requested',
      grade: grade,
      score: score,
      notes: json['notes'],
    );
  }

  String get statusArabic => AppConstants.certificateStatusName(status);
  String get gradeArabic => AppConstants.gradeName(grade);
}
