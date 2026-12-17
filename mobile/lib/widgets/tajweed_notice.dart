import 'package:flutter/material.dart';

import '../services/secure_storage_service.dart';

/// تنبيهُ «معلّم القرآن» — **شرطٌ في رخصته لا خيارٌ لنا.**
///
/// رخصةُ النموذج (QML 1.0 §2.1) تُلزم بإظهار هذا التنبيه **قبل أوّل
/// استعمال**، و**في كلّ وقتٍ بعده** من القائمة الرئيسة أو شاشةِ «عن
/// التطبيق» أو المساعدة. ونصُّه مُلزَمٌ بأربعة معانٍ لا تسقط: أنه نموذجُ
/// ذكاءٍ اصطناعيٍّ قد يخطئ، وأنه للإعانة لا يُعتمَد عليه، وأنه ليس
/// بديلاً عن معلّمٍ متقنٍ مجاز، وأنّ القرآن لا يُؤخَذ إلا بالمشافهة.
///
/// **ويُنقَل النصُّ كما نشره صاحبُ النموذج** لا بصياغةٍ من عندنا:
/// الرخصةُ تقول إنّ نقلَ ترجماته حرفاً بحرفٍ يُجزئ، وإنّ العربيَّ هو
/// الحاكمُ عند الاختلاف. والتطبيقُ يُعلن العربيةَ والإنجليزية، فيُعرَضان.
///
/// **وإخفاؤه أو تصغيرُه خرقٌ للرخصة** نصّاً — فلا يُجعَل سطراً رمادياً
/// في ذيل شاشة.
class TajweedNotice {
  /// النصُّ العربيُّ كما نشره صاحبُ النموذج — وهو الحاكم
  static const String ar =
      'هذا المعلّم القرآني نموذج ذكاء اصطناعي قد يخطئ؛ فهو للإعانة فقط '
      'ولا يُعتمد عليه، وليس بديلاً عن معلّمٍ مُتقِنٍ مُجاز؛ لأنّ القرآن '
      'لا يُؤخذ إلا بالمشافهة.';

  /// والإنجليزيّ لأنّ التطبيق يُعلن الإنجليزيةَ لغةً مدعومة
  static const String en =
      'This Quranic Teacher is an artificial-intelligence model that may '
      'make mistakes. It is intended for assistance only and must not be '
      'relied upon. It is not a replacement for a proficient, authorized '
      'teacher, because the Quran is only received through oral '
      'transmission (mushafahah).';

  static const String _ackKey = 'tajweed_notice_ack_v1';

  static final SecureStorageService _storage = SecureStorageService();

  /// أأقرَّ به من قبل؟ وما لم يُقرأ المخزنُ عُدَّ أنه لم يُقَرّ: إظهارُه
  /// مرّتين لا يضرّ، وتركُه خرقٌ للرخصة
  static Future<bool> acknowledged() async {
    try {
      return await _storage.readValue(_ackKey) == '1';
    } catch (_) {
      return false;
    }
  }

  static Future<void> acknowledge() async {
    try {
      await _storage.writeValue(_ackKey, '1');
    } catch (_) {
      // ولا يُمنَع من الاستعمال لأنّ المخزنَ لم يُكتَب: التنبيهُ عُرض
      // وقُرئ، وغايةُ الأمر أن يُعرَض مرّةً أخرى
    }
  }
}

/// نصُّ التنبيه معروضاً — بحجم النصّ العاديّ لا أصغرَ منه، كما تشترط
/// الرخصة.
class TajweedNoticeBody extends StatelessWidget {
  const TajweedNoticeBody({super.key});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text(
          TajweedNotice.ar,
          textDirection: TextDirection.rtl,
          style: TextStyle(fontSize: 14, height: 1.9),
        ),
        const SizedBox(height: 14),
        Text(
          TajweedNotice.en,
          textDirection: TextDirection.ltr,
          textAlign: TextAlign.left,
          style: TextStyle(
            fontSize: 13,
            height: 1.6,
            color: Colors.grey[700],
          ),
        ),
      ],
    );
  }
}

/// يُعرَض التنبيهُ ويُنتظَر إقرارُه. يرجع `true` إن أقرّ.
///
/// **ولا زرَّ «لاحقاً»**: الرخصةُ تقول «قبل أوّل استعمال»، فإمّا أن
/// يُقرأ ويُقَرّ وإمّا ألّا يُستعمَل. والإغلاقُ بالرجوع يُعَدّ رفضاً.
Future<bool> showTajweedNotice(
  BuildContext context, {
  bool mustAcknowledge = true,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    barrierDismissible: !mustAcknowledge,
    builder: (ctx) => AlertDialog(
      title: const Text('قبل أن تبدأ'),
      content: const SingleChildScrollView(child: TajweedNoticeBody()),
      actions: [
        if (!mustAcknowledge)
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('أغلِقْ'),
          ),
        if (mustAcknowledge) ...[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('ليس الآن'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('قرأتُ وأوافق'),
          ),
        ],
      ],
    ),
  );

  if (ok == true) await TajweedNotice.acknowledge();
  return ok == true;
}
