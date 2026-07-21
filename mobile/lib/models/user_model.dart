import '../utils/constants.dart';

class User {
  final String id;
  final String name;
  final String phoneNumber;
  final String role;
  final String? instituteId;
  final String? instituteName;
  final String? groupId;
  final String? groupName;
  final String? avatar;
  final bool needsOnboarding;
  final bool isPlatformAdmin;
  final bool isActive;

  User({
    required this.id,
    required this.name,
    required this.phoneNumber,
    required this.role,
    this.instituteId,
    this.instituteName,
    this.groupId,
    this.groupName,
    this.avatar,
    this.needsOnboarding = false,
    this.isPlatformAdmin = false,
    this.isActive = true,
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

    return User(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: json['name'] ?? '',
      phoneNumber: json['phoneNumber'] ?? '',
      role: json['role'] ?? 'student',
      instituteId: refId(json['institute']),
      instituteName: refName(json['institute']),
      groupId: refId(json['group']),
      groupName: refName(json['group']),
      avatar: json['avatar'],
      needsOnboarding: json['needsOnboarding'] ?? json['institute'] == null,
      isPlatformAdmin: json['isPlatformAdmin'] ?? false,
      isActive: json['isActive'] ?? true,
    );
  }

  String get roleArabic => AppConstants.roleName(role);

  bool get isAdmin => role == 'super_admin' || role == 'admin';
  bool get isTeacher => role == 'teacher';
  bool get isStudent => role == 'student';
  bool get isParent => role == 'parent';
  bool get canManage => isAdmin;
}
