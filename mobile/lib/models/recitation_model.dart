class Recitation {
  final String id;
  final String studentId;
  final String studentName;
  final String teacherId;
  final String teacherName;
  final List<Part> parts;
  final List<Passage> passages;
  final DateTime scheduledDate;
  final String scheduledTime;
  final String status;
  final Result? result;
  final String? certificateStatus;
  final String? notes;

  Recitation({
    required this.id,
    required this.studentId,
    required this.studentName,
    required this.teacherId,
    required this.teacherName,
    required this.parts,
    this.passages = const [],
    required this.scheduledDate,
    required this.scheduledTime,
    required this.status,
    this.result,
    this.certificateStatus,
    this.notes,
  });

  factory Recitation.fromJson(Map<String, dynamic> json) {
    return Recitation(
      id: json['_id'] ?? '',
      studentId: json['student']?['_id'] ?? json['student'] ?? '',
      studentName: json['student']?['name'] ?? 'طالب',
      teacherId: json['teacher']?['_id'] ?? json['teacher'] ?? '',
      teacherName: json['teacher']?['name'] ?? 'شيخ',
      parts: (json['parts'] as List?)
              ?.map((p) => Part.fromJson(p))
              .toList() ??
          [],
      passages: (json['passages'] as List?)
              ?.map((p) => Passage.fromJson(p))
              .toList() ??
          [],
      scheduledDate: DateTime.parse(json['scheduledDate']),
      scheduledTime: json['scheduledTime'] ?? '',
      status: json['status'] ?? 'scheduled',
      result: json['result'] != null ? Result.fromJson(json['result']) : null,
      certificateStatus: json['certificateStatus'],
      notes: json['notes'],
    );
  }

  String get statusArabic {
    switch (status) {
      case 'scheduled':
        return 'محجوز';
      case 'completed':
        return 'مكتمل';
      case 'failed':
        return 'راسب';
      case 'cancelled':
        return 'ملغي';
      case 'rescheduled':
        return 'معاد جدولته';
      default:
        return status;
    }
  }

  /// وصف محتوى التسميع (أجزاء أو مقاطع سورة/آيات)
  String get contentLabel {
    if (passages.isNotEmpty) {
      return passages.map((p) => p.label).join('، ');
    }
    if (parts.isNotEmpty) {
      return 'الأجزاء: ${parts.map((p) => p.partNumber).join('، ')}';
    }
    return '';
  }
}

class Passage {
  final String surah;
  final int? fromAyah;
  final int? toAyah;

  Passage({required this.surah, this.fromAyah, this.toAyah});

  factory Passage.fromJson(Map<String, dynamic> json) => Passage(
        surah: json['surah'] ?? '',
        fromAyah: json['fromAyah'],
        toAyah: json['toAyah'],
      );

  String get label {
    if (fromAyah == null) return surah;
    final to = toAyah != null ? '-$toAyah' : '';
    return '$surah ($fromAyah$to)';
  }
}

class Part {
  final int partNumber;
  final String partName;

  Part({
    required this.partNumber,
    required this.partName,
  });

  factory Part.fromJson(Map<String, dynamic> json) {
    return Part(
      partNumber: json['partNumber'] ?? 0,
      partName: json['partName'] ?? '',
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'partNumber': partNumber,
      'partName': partName,
    };
  }
}

class Result {
  final bool passed;
  final String grade;
  final double? score;
  final String? notes;
  final DateTime? completedAt;

  Result({
    required this.passed,
    required this.grade,
    this.score,
    this.notes,
    this.completedAt,
  });

  factory Result.fromJson(Map<String, dynamic> json) {
    return Result(
      passed: json['passed'] ?? false,
      grade: json['grade'] ?? '',
      score: json['score']?.toDouble(),
      notes: json['notes'],
      completedAt: json['completedAt'] != null
          ? DateTime.parse(json['completedAt'])
          : null,
    );
  }

  String get gradeArabic {
    switch (grade) {
      case 'excellent':
        return 'ممتاز';
      case 'very_good':
        return 'جيد جداً';
      case 'good':
        return 'جيد';
      case 'acceptable':
        return 'مقبول';
      case 'fail':
        return 'راسب';
      default:
        return grade;
    }
  }
}
