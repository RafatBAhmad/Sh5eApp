import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

/// حفظُ تلاوةِ الطالب في ملفٍّ ليسمعها بعدُ.
///
/// **ولا يُفتَح للميكروفون مجرىً ثانٍ.** المسجّلُ واحدٌ في الجهاز، ومن
/// طلبه مرّتين في آنٍ أخذه مرّةً وخسره مرّة. فالعيّناتُ التي تُرسَل إلى
/// الجسر أصلاً هي نفسُها التي تُكتَب هنا — تُنسَخ في طريقها لا تُلتقَط
/// من جديد.
///
/// والصوتُ يصل PCM خاماً بلا ترويسةٍ ولا حاوية، و`audioplayers` لا
/// تُشغّل خاماً. وترويسةُ WAV تحمل طولَ الصوت، وطولُه لا يُعرَف إلا
/// بعد انتهاء التلاوة. **ولا سبيلَ إلى كتابتها في أوّل ملفٍّ قد
/// كُتب**: `dart:io` تفتح للإضافة بـ`O_APPEND`، وهذا يردّ كلَّ كتابةٍ
/// إلى الذيل مهما نُقل المؤشّر. فيُكتَب الخامُ في ملفٍّ، فإذا انتهت
/// التلاوةُ كُتب ملفُّ WAV: ترويسةٌ ثم نسخُ الخامِ إليها نسخاً متدفّقاً
/// ثم مَحوُه. ولو جُمع في الذاكرةِ لَحملنا دقائقَ التلاوةِ كلَّها في
/// ذاكرةِ هاتف.
class RecitationRecording {
  RecitationRecording._(this._raw, this._sink, this._wavPath, this.sampleRate);

  /// قدرُ ترويسةِ WAV.
  static const int headerBytes = 44;

  /// سقفُ ما يُكتَب: عشرُ دقائقَ من PCM أحاديٍّ بستّ عشرةَ بتّة.
  ///
  /// وليس هذا شحّاً بالقرص: الجلسةُ نفسُها محدودةٌ برصيد، ولكنّ مجرىً
  /// لم يُغلَق لعطبٍ ما يملأ القرصَ في صمت. فإذا بُلغ السقفُ توقّف
  /// الكتبُ وبقي ما كُتب صالحاً للسماع.
  static const int maxBytes = 16000 * 2 * 60 * 10;

  final File _raw;
  final IOSink _sink;
  final String _wavPath;
  final int sampleRate;

  int _written = 0;
  bool _closed = false;
  bool _broken = false;

  /// كم بايتاً من الصوت كُتبت (بلا الترويسة).
  int get bytesWritten => _written;

  /// طولُ ما سُجّل — يُحسَب من عدد البايتات لا من الساعة: ما لم يصل
  /// من الميكروفون لا يُسمَع، فلا يُحسَب.
  Duration get duration =>
      Duration(milliseconds: (_written / 2 / sampleRate * 1000).round());

  /// يُفتَح ملفُّ التلاوة، ويُمحى ما قبله.
  ///
  /// والاسمُ ثابتٌ عمداً: تلاوةٌ واحدةٌ تُحفَظ، والتاليةُ تمحو
  /// السابقة. فلا يتجمّع في هاتف الطالب صوتُه من حيث لا يدري.
  static Future<RecitationRecording?> open({required int sampleRate}) async {
    try {
      final dir = await getTemporaryDirectory();
      final raw = File('${dir.path}/recitation.pcm');
      final wav = File('${dir.path}/recitation.wav');
      if (await wav.exists()) await wav.delete();
      return RecitationRecording._(
        raw,
        raw.openWrite(),
        wav.path,
        sampleRate,
      );
    } catch (_) {
      // بلا حفظٍ تبقى التلاوةُ تُقابَل وتُصحَّح — وهو الأصل. فلا تُقطَع
      // الجلسةُ لأجل ميزةِ سماعٍ بعدَها
      return null;
    }
  }

  void add(Uint8List chunk) {
    if (_closed || _broken) return;
    if (_written >= maxBytes) return;
    try {
      _sink.add(chunk);
      _written += chunk.lengthInBytes;
    } catch (_) {
      _broken = true;
    }
  }

  /// يُغلَق المجرى وتُكتَب الترويسة. ويعود مسارُ ملفٍّ يُشغَّل، أو
  /// `null` إن لم يُسجَّل شيءٌ يُسمَع.
  Future<String?> close() async {
    if (_closed) return _written > 0 ? _wavPath : null;
    _closed = true;
    try {
      await _sink.flush();
      await _sink.close();
      if (_written == 0) {
        await _discardRaw();
        return null;
      }
      final out = File(_wavPath).openWrite();
      try {
        out.add(wavHeader(_written, sampleRate: sampleRate));
        await out.addStream(_raw.openRead());
        await out.flush();
      } finally {
        await out.close();
      }
      await _discardRaw();
      return _wavPath;
    } catch (_) {
      return null;
    }
  }

  Future<void> _discardRaw() async {
    try {
      if (await _raw.exists()) await _raw.delete();
    } catch (_) {
      // ملفٌّ مؤقّتٌ لم يُمحَ: النظامُ يمحو هذا الدليلَ من تلقائه
    }
  }

  /// ترويسةُ WAV لصوتٍ أحاديٍّ بستّ عشرةَ بتّة.
  ///
  /// حسابٌ خالصٌ أُفرد ليُختبَر: بايتٌ واحدٌ في غير موضعه يُخرج ملفّاً
  /// لا يفتحه مشغّل، ولا شيءَ في الشاشة يقول أين الخلل.
  @visibleForTesting
  static Uint8List wavHeader(
    int dataBytes, {
    required int sampleRate,
    int channels = 1,
    int bitsPerSample = 16,
  }) {
    final bytes = Uint8List(headerBytes);
    final view = ByteData.sublistView(bytes);
    void ascii(int at, String tag) {
      for (var i = 0; i < tag.length; i++) {
        bytes[at + i] = tag.codeUnitAt(i);
      }
    }

    final blockAlign = channels * bitsPerSample ~/ 8;
    ascii(0, 'RIFF');
    // حجمُ ما بعد هذا الحقل: أربعةٌ وثلاثون للترويسة الباقية ثم الصوت
    view.setUint32(4, 36 + dataBytes, Endian.little);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, Endian.little); // طولُ كتلة fmt
    view.setUint16(20, 1, Endian.little); // PCM بلا ضغط
    view.setUint16(22, channels, Endian.little);
    view.setUint32(24, sampleRate, Endian.little);
    view.setUint32(28, sampleRate * blockAlign, Endian.little); // بايت/ثانية
    view.setUint16(32, blockAlign, Endian.little);
    view.setUint16(34, bitsPerSample, Endian.little);
    ascii(36, 'data');
    view.setUint32(40, dataBytes, Endian.little);
    return bytes;
  }
}
