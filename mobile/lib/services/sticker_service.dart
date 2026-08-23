import 'dart:io';

import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';

/// لوحة ملصقات المستخدم.
///
/// ملصقات واتساب لا تُقرأ من داخله: ملفاته في تخزينٍ خاص بتطبيقه، وأندرويد
/// وiOS يمنعان تطبيقاً من قراءة ملفات آخر. وواجهة واتساب المعلنة للملصقات
/// تعمل باتجاه واحد — إدخالها إليه لا إخراجها منه. فالطريق الممكن أن يحفظ
/// المستخدم الملصق من واتساب (مشاركة ← حفظ في الصور/الملفات) ثم يستورده
/// هنا مرّة واحدة، فيبقى في لوحته يرسله بكبسة.
///
/// اللوحة محليّة على الجهاز: الملصق ملفٌّ صغير يخصّ صاحبه، ورفع لوحة كاملة
/// لكل عضو إلى الخادم كلفةٌ بلا فائدة — وما يُرسَل في محادثة يُرفع وقتها
/// كما تُرفع الصورة.
class StickerService {
  StickerService._();
  static final StickerService instance = StickerService._();

  /// حدّ حجم الملصق — ملصقات واتساب الثابتة دون 100ك.ب والمتحركة دون 500
  static const int maxBytes = 600 * 1024;

  /// الامتدادات المقبولة: webp (صيغة ملصقات واتساب) مع png وgif
  static const List<String> allowedExtensions = ['webp', 'png', 'gif'];

  Directory? _dir;

  Future<Directory> _folder() async {
    final cached = _dir;
    if (cached != null) return cached;
    final base = await getApplicationDocumentsDirectory();
    final d = Directory('${base.path}/stickers');
    if (!await d.exists()) await d.create(recursive: true);
    _dir = d;
    return d;
  }

  /// ملصقات المستخدم، الأحدث أولاً
  Future<List<File>> list() async {
    try {
      final d = await _folder();
      final files = (await d.list().toList())
          .whereType<File>()
          .where((f) => allowedExtensions.contains(_ext(f.path)))
          .toList();
      files.sort((a, b) =>
          b.statSync().modified.compareTo(a.statSync().modified));
      return files;
    } catch (_) {
      return const [];
    }
  }

  String _ext(String path) {
    final dot = path.lastIndexOf('.');
    return dot < 0 ? '' : path.substring(dot + 1).toLowerCase();
  }

  /// امتداد الملف المختار، أو null إن كانت صيغته غير مدعومة.
  ///
  /// لا نكتفي بالمسار: المسار المؤقت لملفٍ مختارٍ عبر content:// قد يأتي
  /// بلا امتداد، فيُرفض ملصق webp سليم بحجّة الصيغة. فنجرّب الاسم المعروض
  /// ثم نوع المحتوى (mimeType) قبل الحكم.
  String? _extOf(XFile x) {
    for (final candidate in [_ext(x.name), _ext(x.path)]) {
      if (allowedExtensions.contains(candidate)) return candidate;
    }
    switch ((x.mimeType ?? '').toLowerCase()) {
      case 'image/webp':
        return 'webp';
      case 'image/png':
        return 'png';
      case 'image/gif':
        return 'gif';
    }
    return null;
  }

  /// استيراد ملصقات من معرض الصور/الملفات.
  ///
  /// يُعيد ما استُورد فعلاً وما رُفض ولماذا — فلا يبتلع الرفض بصمت.
  Future<StickerImportResult> importFromGallery() async {
    List<XFile> picked;
    try {
      // بلا imageQuality/maxWidth: أي ضغط هنا يفكّ حركة الملصق المتحرك
      // ويحوّله صورةً ساكنة
      picked = await ImagePicker().pickMultiImage();
    } catch (_) {
      return const StickerImportResult(added: 0, tooLarge: 0, wrongType: 0);
    }
    if (picked.isEmpty) {
      return const StickerImportResult(added: 0, tooLarge: 0, wrongType: 0);
    }

    final d = await _folder();
    var added = 0;
    var tooLarge = 0;
    var wrongType = 0;
    var failed = 0;

    for (final x in picked) {
      final ext = _extOf(x);
      if (ext == null) {
        wrongType++;
        continue;
      }
      final bytes = await x.length();
      if (bytes > maxBytes) {
        tooLarge++;
        continue;
      }
      final name = 'st_${DateTime.now().microsecondsSinceEpoch}_$added.$ext';
      try {
        await File(x.path).copy('${d.path}/$name');
        added++;
      } catch (_) {
        // تعذّر النسخ (تخزين ممتلئ مثلاً) ليس «صيغة غير مدعومة»: خلطهما
        // يعطي المستخدم سبباً غير سببه فيقضي وقته في تغيير الصيغة عبثاً
        failed++;
      }
    }

    return StickerImportResult(
        added: added,
        tooLarge: tooLarge,
        wrongType: wrongType,
        failed: failed);
  }

  Future<void> remove(File sticker) async {
    try {
      if (await sticker.exists()) await sticker.delete();
    } catch (_) {}
  }
}

/// حصيلة الاستيراد — لتُشرح للمستخدم بدل «تمّ» غامضة
class StickerImportResult {
  final int added;
  final int tooLarge;
  final int wrongType;

  /// تعذّر نسخه لسبب تقنيّ (تخزين ممتلئ مثلاً) لا لصيغته
  final int failed;

  const StickerImportResult({
    required this.added,
    required this.tooLarge,
    required this.wrongType,
    this.failed = 0,
  });

  bool get isEmpty =>
      added == 0 && tooLarge == 0 && wrongType == 0 && failed == 0;

  String get message {
    if (isEmpty) return 'لم تختر شيئاً';
    final parts = <String>[];
    if (added > 0) parts.add('أُضيف $added ملصقاً');
    if (tooLarge > 0) parts.add('$tooLarge أكبر من الحدّ (٦٠٠ ك.ب)');
    if (wrongType > 0) parts.add('$wrongType بصيغة غير مدعومة');
    if (failed > 0) parts.add('$failed تعذّر حفظه على الجهاز');
    return parts.join(' • ');
  }
}
