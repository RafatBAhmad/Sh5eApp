class User {
  final String id;
  final String name;
  final String phoneNumber;
  final String role;
  final String? institute;
  final String? group;
  final String? avatar;
  final bool isActive;

  User({
    required this.id,
    required this.name,
    required this.phoneNumber,
    required this.role,
    this.institute,
    this.group,
    this.avatar,
    this.isActive = true,
  });

  factory User.fromJson(Map<String, dynamic> json) {
    return User(
      id: json['id'] ?? json['_id'] ?? '',
      name: json['name'] ?? '',
      phoneNumber: json['phoneNumber'] ?? '',
      role: json['role'] ?? 'student',
      institute: json['institute']?.toString(),
      group: json['group']?.toString(),
      avatar: json['avatar'],
      isActive: json['isActive'] ?? true,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'phoneNumber': phoneNumber,
      'role': role,
      'institute': institute,
      'group': group,
      'avatar': avatar,
      'isActive': isActive,
    };
  }

  String get roleArabic {
    switch (role) {
      case 'super_admin':
        return 'مدير الدار';
      case 'admin':
        return 'مشرف';
      case 'teacher':
        return 'شيخ';
      case 'student':
        return 'طالب';
      case 'parent':
        return 'ولي أمر';
      default:
        return role;
    }
  }
}
