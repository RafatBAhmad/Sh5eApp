/// باقةُ دقائقَ معروضة: دقائقُها وثمنُها.
class AiPack {
  final int minutes;
  final double price;
  final String currency;
  final String label;

  const AiPack({
    required this.minutes,
    required this.price,
    this.currency = 'USD',
    this.label = '',
  });

  factory AiPack.fromJson(Map<String, dynamic> j) => AiPack(
        minutes: (j['minutes'] as num?)?.toInt() ?? 0,
        price: (j['price'] as num?)?.toDouble() ?? 0,
        currency: '${j['currency'] ?? 'USD'}'.trim(),
        label: '${j['label'] ?? ''}'.trim(),
      );

  /// اسمُها إن سُمّيت، وإلّا فدقائقُها — ولا تُعرَض باقةٌ بلا عنوان
  String get title => label.isNotEmpty ? label : '$minutes دقيقة';

  /// «‏$3» و«‏$3.50» — ولا يُعرَض كسرٌ لا معنى له
  String get priceLabel {
    final whole = price == price.roundToDouble();
    final amount = whole ? price.round().toString() : price.toStringAsFixed(2);
    return currency.toUpperCase() == 'USD' ? '\$$amount' : '$amount $currency';
  }
}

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

  /// السعرُ كما يكتبه المطوّر في إعدادات المنصة.
  ///
  /// **ونصٌّ لا رقم، ويأتي من الخادم لا من التطبيق**: يتغيّر بسعر
  /// الصرف وبالسوق، ولو كُتب هنا لَلزم إصدارٌ في المتجر لكل تغيير.
  /// وفراغُه ليس عطباً: تقول البوّابةُ حينئذٍ «تواصلْ لمعرفة السعر».
  final String monthlyPrice;
  final String packPrice;
  final String priceNote;

  /// باقاتُ الدقائق — **أرقامٌ تُعرَض صفّاً، لا سطرُ نصّ.**
  ///
  /// وهي ما يُباع فعلاً: لكلٍّ دقائقُها وثمنُها. وتأتي من الخادم
  /// مُرشَّحةً من المُطفأة، فما لا يُباع لا يصل التطبيقَ أصلاً.
  final List<AiPack> packs;

  /// أمجّانيٌّ تصحيحُ التجويد لهذا العضو؟ — **شرطٌ في رخصة النموذج.**
  ///
  /// الرخصةُ تُلزم بفتحه تلقائياً لسكّان الاقتصادات منخفضة ومتوسطة
  /// الدخل الدنيا، وبإقرارٍ ذاتيٍّ لمن لا يستطيع — **وأن يُرى ذلك قبل
  /// أن يُطلَب منه مال**، فيُحسَب في الخادم ويُردّ هنا.
  final bool tajweedFree;

  /// `region` بلدُه، و`declared` إقرارُه
  final String? tajweedFreeReason;

  const AiAccess({
    this.allowed = false,
    this.reason = 'no_access',
    this.subscribed = false,
    this.creditSeconds = 0,
    this.usedSeconds = 0,
    this.expiresAt,
    this.lastUsedAt,
    this.contactWhatsapp = '',
    this.monthlyPrice = '',
    this.packPrice = '',
    this.priceNote = '',
    this.packs = const [],
    this.tajweedFree = false,
    this.tajweedFreeReason,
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
        monthlyPrice: _priceOf(j, 'monthly'),
        packPrice: _priceOf(j, 'pack'),
        priceNote: _priceOf(j, 'note'),
        packs: (j['packs'] as List? ?? const [])
            .map((e) => AiPack.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        tajweedFree: (j['tajweed'] as Map?)?['free'] == true,
        tajweedFreeReason: (j['tajweed'] as Map?)?['reason']?.toString(),
      );

  static String _priceOf(Map<String, dynamic> j, String key) {
    final pricing = j['pricing'];
    if (pricing is! Map) return '';
    return '${pricing[key] ?? ''}'.trim();
  }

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

  /// أثمّ سعرٌ يُعرَض أصلاً؟
  bool get hasPrice =>
      packs.isNotEmpty || monthlyPrice.isNotEmpty || packPrice.isNotEmpty;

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
