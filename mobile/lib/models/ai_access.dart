/// حالُ المستخدم من «شيخي AI»: أمشتركٌ هو أم صاحبُ رصيد أم لا هذا ولا ذاك.
class AiAccess {
  final bool allowed;

  /// 'ok' | 'no_access' | 'expired' | 'insufficient'
  ///
  /// ويُفرَّق بين «لم يشترك قطّ» و«انقضى اشتراكه»: لكلٍّ كلامُه.
  final String reason;
  final bool subscribed;
  final int creditSeconds;
  final int usedSeconds;
  final DateTime? expiresAt;
  final DateTime? lastUsedAt;

  /// رقمُ التواصل للدفع — هو نفسه الذي تُشترى به باقاتُ الدار
  final String contactWhatsapp;

  const AiAccess({
    this.allowed = false,
    this.reason = 'no_access',
    this.subscribed = false,
    this.creditSeconds = 0,
    this.usedSeconds = 0,
    this.expiresAt,
    this.lastUsedAt,
    this.contactWhatsapp = '',
  });

  static int _int(dynamic v) {
    if (v is num) return v.toInt();
    return int.tryParse('$v') ?? 0;
  }

  static DateTime? _date(dynamic v) =>
      v == null ? null : DateTime.tryParse('$v');

  factory AiAccess.fromJson(Map<String, dynamic> j) => AiAccess(
        allowed: j['allowed'] == true,
        reason: '${j['reason'] ?? 'no_access'}',
        subscribed: j['subscribed'] == true,
        creditSeconds: _int(j['creditSeconds']),
        usedSeconds: _int(j['usedSeconds']),
        expiresAt: _date(j['expiresAt']),
        lastUsedAt: _date(j['lastUsedAt']),
        contactWhatsapp: '${j['contactWhatsapp'] ?? ''}',
      );

  int get creditMinutes => creditSeconds ~/ 60;

  /// «١٢ دقيقة» أو «٤٥ ثانية» — لا يُقال «صفر دقيقة» لمن بقيت له ثوانٍ
  String get creditLabel {
    if (creditSeconds <= 0) return 'لا رصيد';
    if (creditSeconds < 60) return '$creditSeconds ثانية';
    final m = creditMinutes;
    if (m == 1) return 'دقيقة واحدة';
    if (m == 2) return 'دقيقتان';
    return m <= 10 ? '$m دقائق' : '$m دقيقة';
  }

  /// كم بقي من مدّة الاشتراك — null إن لم يكن مشتركاً أو بلا نهاية
  int? get daysLeft {
    if (!subscribed || expiresAt == null) return null;
    final diff = expiresAt!.difference(DateTime.now()).inDays;
    return diff < 0 ? 0 : diff;
  }

  /// عنوانُ الحال كما يُقرأ في شاشة الاشتراك
  String get title {
    if (subscribed) return 'اشتراكك فعّال';
    if (allowed) return 'رصيدك: $creditLabel';
    if (reason == 'expired') return 'انتهت مدّة اشتراكك';
    return 'شيخي AI — ميزةٌ مدفوعة';
  }

  String get subtitle {
    if (subscribed) {
      final days = daysLeft;
      return days == null
          ? 'استعمِلْه كما تشاء'
          : 'يبقى $days يوماً — استعمِلْه كما تشاء';
    }
    if (allowed) return 'يُخصَم من رصيدك بقدر ما تتكلّم';
    if (reason == 'expired') {
      return 'جدّد اشتراكك أو اشحن رصيدك لتُكمل';
    }
    return 'تسميعٌ وتصحيحٌ فوريّ، ومحادثةٌ صوتية، ومنبّهُ صلاة';
  }
}
