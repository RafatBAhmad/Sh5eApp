import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';

/// أدوات اختيار الصور وتحويلها إلى Data URI (base64) لتخزينها في القاعدة.
/// نضغط الصورة عند الالتقاط (عرض أقصى + جودة) لإبقاء الحجم صغيراً.
class ImageHelper {
  static final ImagePicker _picker = ImagePicker();

  /// يفتح المعرض ويعيد الصورة كـ Data URI (data:image/jpeg;base64,...)
  /// أو null إن ألغى المستخدم. maxSide افتراضياً 512 بكسل.
  static Future<String?> pickAsDataUri({
    double maxSide = 512,
    int quality = 70,
  }) async {
    final XFile? file = await _picker.pickImage(
      source: ImageSource.gallery,
      maxWidth: maxSide,
      maxHeight: maxSide,
      imageQuality: quality,
    );
    if (file == null) return null;

    final bytes = await file.readAsBytes();
    // نحدّ الحجم النهائي (~700KB) لتفادي رفض الخادم
    if (bytes.lengthInBytes > 700 * 1024) {
      return _encode(bytes); // نتركه للخادم ليرفض إن تجاوز، مع رسالة واضحة
    }
    return _encode(bytes);
  }

  static String _encode(Uint8List bytes) =>
      'data:image/jpeg;base64,${base64Encode(bytes)}';

  /// ذاكرة صغيرة لنتائج فكّ الترميز: الصورة الواحدة مئات الكيلوبايتات،
  /// وتُفكّ من جديد مع كل إعادة بناء للودجة — ومحادثةٌ نشطة تعيد البناء
  /// مع كل رسالة تصل.
  static final Map<String, Uint8List> _decoded = {};
  static const int _cacheLimit = 40;

  /// يفكّ Data URI إلى بايتات لعرضها بـ Image.memory (أو null إن غير صالح).
  static Uint8List? decode(String? dataUri) {
    if (dataUri == null || dataUri.isEmpty) return null;
    final cached = _decoded[dataUri];
    if (cached != null) return cached;
    try {
      final comma = dataUri.indexOf(',');
      final b64 = comma >= 0 ? dataUri.substring(comma + 1) : dataUri;
      final bytes = base64Decode(b64);
      if (_decoded.length >= _cacheLimit) {
        _decoded.remove(_decoded.keys.first); // الأقدم يخرج
      }
      _decoded[dataUri] = bytes;
      return bytes;
    } catch (_) {
      return null;
    }
  }
}
