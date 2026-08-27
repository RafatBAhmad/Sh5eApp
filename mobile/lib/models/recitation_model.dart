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

  /// نوع الجلسة: memorization (حفظ) أو block_review أو cumulative_review (سرد)
  final String kind;

  /// نطاق السرد بالأجزاء (لجلسات السرد فقط)
  final int? reviewFrom;
  final int? reviewTo;

  /// شيخٌ بديل اختياري — يُشعَر بالموعد كالأصيل
  final String? substituteId;
  final String? substituteName;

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
    this.kind = 'memorization',
    this.reviewFrom,
    this.reviewTo,
    this.substituteId,
    this.substituteName,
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
      kind: json['kind'] ?? 'memorization',
      substituteId: json['substitute']?['_id'] ?? json['substitute'],
      substituteName: json['substitute']?['name'],
      reviewFrom: json['reviewRange']?['from'],
      reviewTo: json['reviewRange']?['to'],
    );
  }

  bool get isReview =>
      kind == 'block_review' || kind == 'cumulative_review';

  /// اسم نوع الجلسة كما يظهر للمستخدم
  String get kindLabel {
    switch (kind) {
      case 'block_review':
        return 'سرد كتلة';
      case 'cumulative_review':
        return 'سرد تراكمي';
      default:
        return 'تسميع حفظ';
    }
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
    if (isReview && reviewFrom != null && reviewTo != null) {
      if (reviewFrom == reviewTo) return '$kindLabel: الجزء $reviewFrom';
      return '$kindLabel: الأجزاء $reviewFrom–$reviewTo';
    }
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

  /// ما عدّه المستمع في الجلسة: فتحٌ وتعتّةٌ وتنبيه — منه حُسبت الدرجة
  final Map<String, dynamic>? errors;

  Result({
    required this.passed,
    required this.grade,
    this.score,
    this.notes,
    this.completedAt,
    this.errors,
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
      errors: (json['errors'] as Map?)?.cast<String, dynamic>(),
    );
  }

  /// «فتحان وتعتّة» — أو null إن لم يُعدّ شيء
  String? get errorsSummary {
    final e = errors;
    if (e == null) return null;
    int n(String k) {
      final v = e[k];
      return v is num ? v.toInt() : (int.tryParse('${v ?? 0}') ?? 0);
    }

    final parts = <String>[
      if (n('open') > 0) 'فتح ${n('open')}',
      if (n('hesitation') > 0) 'تعتّة ${n('hesitation')}',
      if (n('prompt') > 0) 'تنبيه ${n('prompt')}',
    ];
    if (parts.isEmpty) {
      return n('open') + n('hesitation') + n('prompt') == 0 &&
              e.values.any((v) => v != null)
          ? 'بلا أخطاء'
          : null;
    }
    return parts.join(' • ');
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
