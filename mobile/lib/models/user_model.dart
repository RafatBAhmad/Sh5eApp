import '../utils/constants.dart';

/// عضوية المستخدم في دار (قد يكون عضواً في أكثر من دار)
class Membership {
  final String instituteId;
  final String instituteName;
  final String role;

  Membership({
    required this.instituteId,
    required this.instituteName,
    required this.role,
  });

  factory Membership.fromJson(Map<String, dynamic> json) {
    return Membership(
      instituteId: (json['instituteId'] ?? '').toString(),
      instituteName: json['instituteName'] ?? '',
      role: json['role'] ?? 'student',
    );
  }

  String get roleArabic => AppConstants.roleName(role);
}

class User {
  final String id;
  final String name;
  final String phoneNumber;
  final String role;
  final String? instituteId;
  final String? instituteName;
  final String? instituteLogo;
  final String? groupId;
  final String? groupName;

  /// صورة الحلقة — تظهر في بطاقة «حلقتي» بالصفحة الرئيسية
  final String? groupImage;
  /// كل حلقات العضو في هذه الدار (قد ينتسب لأكثر من حلقة)
  final List<String> groupIds;
  /// تقييم الشيخ بالنجوم: متوسط آخر خمس جلسات (null = لم يُقيَّم بعد)
  final double? rating;
  final int ratedSessions;
  /// أجزاء حفظها الطالب قبل الانضمام للتطبيق (سجّلتها الإدارة)
  final List<int>? priorParts;
  final String? priorNote;

  /// أجزاء سردها قبل الانضمام — محطاتها تُحتسب منجزةً في مسار السرد
  final List<int>? priorSardParts;
  final String? priorSardNote;
  final String? avatar;
  final String? whatsapp;
  final String? parentId;
  final String? parentName;
  final List<String> children;
  final bool needsOnboarding;
  final bool isPlatformAdmin;
  final bool ownsPress;
  final bool isSubProfile;

  /// عددُ ملفّات الحساب (المالك ومن تحته) — به يُعرَف أنّ على التطبيق
  /// أن يسأل «أيُّ ملفٍّ أنت؟» بعد الدخول بدل الوقوع على المالك صامتاً
  final int profilesCount;
  final bool institutePending;

  /// حالُ موافقة الإدارة على الدار النشطة: pending أو approved أو rejected.
  ///
  /// و`institutePending` أعلاه يجمع الحالين المانعَين في واحد، فلا يُعرف
  /// منه أهي في الطريق أم رُدَّت. وشاشةُ الانتظار تحتاج التمييز: من رُدَّت
  /// دارُه لا يُقال له «انتظر» — الانتظارُ لن يأتيه بشيء.
  final String instituteApprovalStatus;
  final String instituteRejectionReason;
  final bool hasPassword;
  final List<Membership> memberships;
  final bool isActive;
  // المستحقات المالية وحالة التجميد (للطالب)
  final double duesAmount;
  final bool accountFrozen;
  final String duesNote;

  User({
    required this.id,
    required this.name,
    required this.phoneNumber,
    required this.role,
    this.instituteId,
    this.instituteName,
    this.instituteLogo,
    this.groupId,
    this.groupName,
    this.groupImage,
    this.priorParts,
    this.priorNote,
    this.priorSardParts,
    this.priorSardNote,
    this.avatar,
    this.whatsapp,
    this.parentId,
    this.parentName,
    this.children = const [],
    this.groupIds = const [],
    this.rating,
    this.ratedSessions = 0,
    this.needsOnboarding = false,
    this.isPlatformAdmin = false,
    this.ownsPress = false,
    this.isSubProfile = false,
    this.profilesCount = 1,
    this.institutePending = false,
    this.instituteApprovalStatus = 'approved',
    this.instituteRejectionReason = '',
    this.hasPassword = true,
    this.memberships = const [],
    this.isActive = true,
    this.duesAmount = 0,
    this.accountFrozen = false,
    this.duesNote = '',
  });

  factory User.fromJson(Map<String, dynamic> json) {
    // institute/group may arrive as a plain id string or a populated object
    String? refId(dynamic value) {
      if (value == null) return null;
      if (value is Map) return (value['_id'] ?? value['id'])?.toString();
      return value.toString();
    }

    String? refName(dynamic value) {
      if (value is Map) return value['name']?.toString();
      return null;
    }

    String? refLogo(dynamic value) {
      if (value is Map) return value['logo']?.toString();
      return null;
    }

    String? refImage(dynamic value) {
      if (value is Map) return value['image']?.toString();
      return null;
    }

    return User(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: json['name'] ?? '',
      phoneNumber: json['phoneNumber'] ?? '',
      role: json['role'] ?? 'student',
      instituteId: refId(json['institute']),
      instituteName: refName(json['institute']),
      instituteLogo: refLogo(json['institute']),
      groupId: refId(json['group']),
      groupName: refName(json['group']),
      groupImage: refImage(json['group']),
      rating: (json['rating'] as num?)?.toDouble(),
      ratedSessions: (json['ratedSessions'] as num?)?.toInt() ?? 0,
      groupIds: (json['groups'] as List?)
              ?.map((g) => (g is Map ? (g['_id'] ?? g['id']) : g).toString())
              .where((g) => g.isNotEmpty)
              .toList() ??
          (refId(json['group']) != null ? [refId(json['group'])!] : const []),
      priorParts: (json['priorParts'] as List?)
          ?.map((e) => int.tryParse('$e') ?? 0)
          .where((e) => e > 0)
          .toList(),
      priorNote: json['priorNote'],
      priorSardParts: (json['priorSardParts'] as List?)
          ?.map((e) => int.tryParse('$e') ?? 0)
          .where((e) => e > 0)
          .toList(),
      priorSardNote: json['priorSardNote'],
      avatar: json['avatar'],
      whatsapp: json['whatsapp'],
      parentId: refId(json['parentId']),
      parentName: json['parentName'],
      children: (json['children'] as List?)?.map((e) => e.toString()).toList() ??
          const [],
      needsOnboarding: json['needsOnboarding'] ?? json['institute'] == null,
      isPlatformAdmin: json['isPlatformAdmin'] ?? false,
      ownsPress: json['ownsPress'] ?? false,
      isSubProfile: json['isSubProfile'] ?? false,
      profilesCount: (json['profilesCount'] as num?)?.toInt() ?? 1,
      institutePending: json['institutePending'] ?? false,
      // ردُّ الدخول لا يحمل هذين — يحملهما `/auth/me` وحده، ويُجلَب
      // إثر الدخول مباشرةً. والافتراضُ «مقبولة» كي لا تُحبَس الدور
      // القديمةُ التي لا قيمةَ لها في شاشة انتظار.
      instituteApprovalStatus:
          json['instituteApprovalStatus']?.toString() ?? 'approved',
      instituteRejectionReason:
          json['instituteRejectionReason']?.toString() ?? '',
      hasPassword: json['hasPassword'] ?? true,
      memberships: (json['memberships'] as List?)
              ?.map((m) => Membership.fromJson(m))
              .toList() ??
          [],
      isActive: json['isActive'] ?? true,
      duesAmount: (json['dues']?['amount'] as num?)?.toDouble() ?? 0,
      accountFrozen: json['dues']?['frozen'] ?? false,
      duesNote: json['dues']?['note']?.toString() ?? '',
    );
  }

  String get roleArabic => AppConstants.roleName(role);

  bool get isAdmin => role == 'super_admin' || role == 'admin';
  bool get isTeacher => role == 'teacher';
  bool get isStudent => role == 'student';
  bool get isParent => role == 'parent';
  /// ولي أمر فعلياً: بدوره أو بارتباط أبناء به مهما كان دوره
  bool get hasChildren => children.isNotEmpty;
  bool get canManage => isAdmin;
}
