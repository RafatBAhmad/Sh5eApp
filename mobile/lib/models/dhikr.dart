/// الأذكار: بابٌ وذِكرٌ ومسبحةٌ تعدّ.

int _int(dynamic v, [int fallback = 0]) {
  if (v is num) return v.toInt();
  return int.tryParse('$v') ?? fallback;
}

/// بابٌ من أبواب الأذكار
class DhikrCategory {
  final String key;
  final String title;
  final String subtitle;

  /// اسم أيقونةٍ يُترجمه التطبيق — ولا يُثق بما جاء من الخادم عمياءً
  final String icon;

  /// شكلُ القراءة: `list` قائمةً تُمرَّر (الأصل)، أو `page` صفحةً لكلِّ
  /// نصّ يُنتقَل بينها — وهذا للحفظ: المتنُ يُحفَظ بيتاً بيتاً.
  final String layout;

  /// أنثرٌ نصُّه أم نظم؟ — والنظمُ يُوسَّط ولا تُسوَّى أطرافُه: التسويةُ
  /// تمطّ الشطرَ القصير حتى يبلغ الطويلَ فينكسر الميزانُ في العين.
  final String kind;
  final int order;
  final bool isActive;

  const DhikrCategory({
    required this.key,
    required this.title,
    this.subtitle = '',
    this.icon = 'auto_awesome',
    this.layout = 'list',
    this.kind = 'prose',
    this.order = 100,
    this.isActive = true,
  });

  /// أيُقرأ صفحةً صفحة؟ — ولا يُوثَق بما جاء من الخادم إلا بعد تحقّق
  bool get isPaged => layout == 'page';

  /// أنظمٌ هو؟ — الجزريّةُ وأخواتُها
  bool get isVerse => kind == 'verse';

  factory DhikrCategory.fromJson(Map<String, dynamic> j) => DhikrCategory(
        key: '${j['key'] ?? ''}',
        title: '${j['title'] ?? ''}',
        subtitle: '${j['subtitle'] ?? ''}',
        icon: '${j['icon'] ?? 'auto_awesome'}',
        layout: j['layout'] == 'page' ? 'page' : 'list',
        kind: j['kind'] == 'verse' ? 'verse' : 'prose',
        order: _int(j['order'], 100),
        isActive: j['isActive'] != false,
      );

  Map<String, dynamic> toJson() => {
        'key': key,
        'title': title,
        'subtitle': subtitle,
        'icon': icon,
        'layout': layout,
        'kind': kind,
        'order': order,
        'isActive': isActive,
      };
}

/// ذكرٌ واحد
class Dhikr {
  final String key;
  final String category;
  final String title;
  final String text;

  /// كم مرّةً يُقال — عليه تدور المسبحة
  final int repeat;

  /// مرجعُه: «رواه البخاري» — يُعرَض ليُتحقَّق منه
  final String source;
  final String virtue;
  final String audioUrl;
  final int order;
  final bool isActive;

  const Dhikr({
    required this.key,
    required this.category,
    required this.text,
    this.title = '',
    this.repeat = 1,
    this.source = '',
    this.virtue = '',
    this.audioUrl = '',
    this.order = 100,
    this.isActive = true,
  });

  factory Dhikr.fromJson(Map<String, dynamic> j) => Dhikr(
        key: '${j['key'] ?? ''}',
        category: '${j['category'] ?? ''}',
        title: '${j['title'] ?? ''}',
        text: '${j['text'] ?? ''}',
        // الصفر والسالب يُردّان إلى واحد: مسبحةٌ حدُّها صفرٌ لا تُكبَس
        repeat: _int(j['repeat'], 1) < 1 ? 1 : _int(j['repeat'], 1),
        source: '${j['source'] ?? ''}',
        virtue: '${j['virtue'] ?? ''}',
        audioUrl: '${j['audioUrl'] ?? ''}',
        order: _int(j['order'], 100),
        isActive: j['isActive'] != false,
      );

  Map<String, dynamic> toJson() => {
        'key': key,
        'category': category,
        'title': title,
        'text': text,
        'repeat': repeat,
        'source': source,
        'virtue': virtue,
        'audioUrl': audioUrl,
        'order': order,
        'isActive': isActive,
      };

  /// أله صوتٌ يُشغَّل؟
  ///
  /// **ولا يُقبَل إلّا `https` بمضيف.** وشرطان اجتمعا على هذا:
  ///
  /// - ما يُسلَّم إلى مشغّل المنصّة يُفتَح به ما يدلّ عليه، فلو جاء
  ///   `file://` دلَّ على قرص الجهاز. والحقلُ اليوم من لوحة المطوّر —
  ///   حدُّ الثقة نفسُه الذي يأتي منه النصّ — لكنّ الحدودَ تتبدّل.
  /// - و`http` المكشوف **تمنعه iOS من نفسها** (App Transport Security)
  ///   ولا استثناءَ له في `Info.plist`. فلو قُبل ههنا لَظهر الزرُّ على
  ///   الآيفون ثمّ سقط التشغيلُ في يد المستخدم بلا سببٍ يفهمه — وذاك
  ///   أسوأُ من زرٍّ لا يُعرَض. ولا يُفتَح بابُ ATS لأجل ملفِّ صوت:
  ///   ثمنُه إضعافُ حراسةِ الطلبات كلِّها.
  ///
  /// والزرُّ معلَّقٌ على هذه، فما لم يُقبَل لم يُعرَض له زرٌّ يُكبَس فلا يعمل.
  bool get hasAudio {
    final uri = Uri.tryParse(audioUrl.trim());
    return uri != null && uri.scheme == 'https' && uri.host.isNotEmpty;
  }

  /// «٣ مرّات» أو «١٠٠ مرّة» — والواحدة لا تُكتب
  String get repeatLabel {
    if (repeat <= 1) return '';
    if (repeat == 2) return 'مرّتان';
    return repeat <= 10 ? '$repeat مرّات' : '$repeat مرّة';
  }
}

/// حصيلةُ الأذكار كما تُقرأ من أصلٍ مرفق أو من الخادم
class DhikrBundle {
  final int version;
  final List<DhikrCategory> categories;
  final List<Dhikr> items;

  /// آخر مزامنةٍ مع الخادم — يُسأل بها عمّا تغيّر بعدها
  final String? syncedAt;

  const DhikrBundle({
    this.version = 0,
    this.categories = const [],
    this.items = const [],
    this.syncedAt,
  });

  factory DhikrBundle.fromJson(Map<String, dynamic> j) => DhikrBundle(
        version: _int(j['version']),
        categories: (j['categories'] as List? ?? const [])
            .map((e) => DhikrCategory.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        items: (j['items'] as List? ?? const [])
            .map((e) => Dhikr.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        syncedAt: j['syncedAt'] == null ? null : '${j['syncedAt']}',
      );

  Map<String, dynamic> toJson() => {
        'version': version,
        'categories': categories.map((c) => c.toJson()).toList(),
        'items': items.map((i) => i.toJson()).toList(),
        'syncedAt': syncedAt,
      };

  bool get isEmpty => items.isEmpty;

  /// الأبواب المفعَّلة بترتيبها، ولا يُعرَض بابٌ لا ذِكرَ فيه
  List<DhikrCategory> get visibleCategories {
    final counts = <String, int>{};
    for (final item in items) {
      if (item.isActive) {
        counts[item.category] = (counts[item.category] ?? 0) + 1;
      }
    }
    final out = categories
        .where((c) => c.isActive && (counts[c.key] ?? 0) > 0)
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));
    return out;
  }

  List<Dhikr> itemsOf(String categoryKey) {
    final out = items
        .where((i) => i.isActive && i.category == categoryKey)
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));
    return out;
  }

  /// البابُ بمفتاحه — و`null` إن لم يُعرَف (بذرةٌ لم تصل بعدُ مثلاً)
  DhikrCategory? categoryOf(String categoryKey) {
    for (final c in categories) {
      if (c.key == categoryKey) return c;
    }
    return null;
  }

  int countOf(String categoryKey) =>
      items.where((i) => i.isActive && i.category == categoryKey).length;

  /// دمجُ ما جاء من الخادم على ما عندنا.
  ///
  /// المزامنةُ ناقصة — الخادم يردّ ما تغيّر بعد آخر مرّة — فيُستبدَل
  /// المُطابق بمفتاحه ويُضاف الجديد، ويبقى ما لم يُذكَر كما هو. ولو
  /// استُبدلت المجموعةُ كلُّها بما جاء لَمَحا ردٌّ فارغٌ كلَّ الأذكار.
  DhikrBundle mergedWith({
    List<DhikrCategory> categories = const [],
    List<Dhikr> items = const [],
    String? syncedAt,
  }) {
    final byCategory = {for (final c in this.categories) c.key: c};
    for (final c in categories) {
      byCategory[c.key] = c;
    }
    final byItem = {for (final i in this.items) i.key: i};
    for (final i in items) {
      byItem[i.key] = i;
    }
    return DhikrBundle(
      version: version,
      categories: byCategory.values.toList(),
      items: byItem.values.toList(),
      syncedAt: syncedAt ?? this.syncedAt,
    );
  }
}
