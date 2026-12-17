import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/recitation_recording.dart';

/// ترويسةُ WAV: بايتٌ في غير موضعه يُخرج ملفّاً لا يفتحه مشغّل، ولا
/// شيءَ في الشاشة يقول أين الخلل. فتُقرأ هنا حقلاً حقلاً.
void main() {
  ByteData view(Uint8List bytes) => ByteData.sublistView(bytes);
  String tag(Uint8List bytes, int at) =>
      String.fromCharCodes(bytes.sublist(at, at + 4));

  group('ترويسة WAV', () {
    test('طولُها أربعةٌ وأربعون بايتاً — وهو ما يُحجَز للصوت', () {
      expect(RecitationRecording.headerBytes, 44);
      expect(
        RecitationRecording.wavHeader(1000, sampleRate: 16000).length,
        44,
      );
    });

    test('العلاماتُ الأربع في مواضعها', () {
      final h = RecitationRecording.wavHeader(1000, sampleRate: 16000);
      expect(tag(h, 0), 'RIFF');
      expect(tag(h, 8), 'WAVE');
      expect(tag(h, 12), 'fmt ');
      expect(tag(h, 36), 'data');
    });

    test('حجمُ RIFF هو الصوتُ وستٌّ وثلاثون', () {
      final h = RecitationRecording.wavHeader(1000, sampleRate: 16000);
      expect(view(h).getUint32(4, Endian.little), 1036);
      expect(view(h).getUint32(40, Endian.little), 1000);
    });

    test('صوتٌ خامٌ أحاديٌّ بستّ عشرةَ بتّة على معدّل الميكروفون', () {
      final h = RecitationRecording.wavHeader(0, sampleRate: 16000);
      final v = view(h);
      expect(v.getUint32(16, Endian.little), 16); // طولُ كتلة fmt
      expect(v.getUint16(20, Endian.little), 1); // PCM بلا ضغط
      expect(v.getUint16(22, Endian.little), 1); // قناةٌ واحدة
      expect(v.getUint32(24, Endian.little), 16000);
      expect(v.getUint16(34, Endian.little), 16);
    });

    test('بايتاتُ الثانية ومحاذاةُ الكتلة محسوبتان لا مكتوبتَين', () {
      final v = view(RecitationRecording.wavHeader(0, sampleRate: 16000));
      // أحاديٌّ بستّ عشرةَ بتّة: بايتان للعيّنة، واثنان وثلاثون ألفاً
      // للثانية. ولو خُلط هذا لَسُمعت التلاوةُ أسرعَ أو أبطأ
      expect(v.getUint16(32, Endian.little), 2);
      expect(v.getUint32(28, Endian.little), 32000);

      final stereo = view(
        RecitationRecording.wavHeader(0, sampleRate: 44100, channels: 2),
      );
      expect(stereo.getUint16(32, Endian.little), 4);
      expect(stereo.getUint32(28, Endian.little), 176400);
    });

    test('السقفُ عشرُ دقائقَ من تلاوةٍ على معدّل الميكروفون', () {
      // ولا يُقرأ هذا من الذاكرة: لو صار العددُ ساعةً ملأ قرصَ الهاتف
      expect(RecitationRecording.maxBytes, 16000 * 2 * 600);
    });
  });
}
