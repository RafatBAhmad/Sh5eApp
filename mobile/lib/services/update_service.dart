import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api_service.dart';
import '../widgets/common.dart';

/// نافذة «يوجد تحديث» عند فتح التطبيق.
///
/// المستخدم قد يبقى شهوراً على نسخةٍ قديمة — أطفأ التحديث التلقائي في
/// متجره، أو لم ينتبه — فيشتكي من عطبٍ أُصلح، ويُسمّع على واجهةٍ تغيّرت.
/// ولا سبيل لبلوغه من داخل التطبيق إلا أن يُقال له.
///
/// و«لاحقاً» تُؤجّل إلى الفتحة القادمة لا إلى الأبد: لا نحفظ رفضه، فمن
/// خرج وعاد رآها ثانيةً حتى يُحدّث. وليس فيها إجبار: من أراد أن يعمل
/// على القديمة عمل، ولا يُحجب عنه تطبيقه.
///
/// والقرار في الخادم لا هنا: لو تُرك للتطبيق أن يقارن لما أمكن إصلاح
/// قاعدة المقارنة إلا بنسخةٍ جديدة — وهي نفسها ما نُحاول إيصاله.
class UpdateService {
  UpdateService._();
  static final UpdateService instance = UpdateService._();

  /// تُعرض مرّةً واحدة في العُمر الواحد للتطبيق: من ضغط «لاحقاً» لا
  /// تُلاحقه النافذة كلّما بدّل تبويباً
  bool _shownThisRun = false;

  /// نسخةٌ منشورة أحدث من المثبَّتة، أو null
  Future<_Release?> check() async {
    // المتجران وحدهما — لا معنى لها على الويب ولا على سطح المكتب
    if (kIsWeb) return null;
    final isAndroid = Platform.isAndroid;
    if (!isAndroid && !Platform.isIOS) return null;

    try {
      final info = await PackageInfo.fromPlatform();
      final build = int.tryParse(info.buildNumber) ?? 0;
      if (build <= 0) return null;

      final res = await ApiService().get(
        '/app/version',
        queryParams: {
          'platform': isAndroid ? 'android' : 'ios',
          'build': '$build',
        },
      );
      final data = (res['data'] as Map?)?.cast<String, dynamic>();
      if (data == null || data['updateAvailable'] != true) return null;

      final url = '${data['storeUrl'] ?? ''}';
      if (url.isEmpty) return null;
      return _Release(
        versionName: '${data['versionName'] ?? ''}',
        notes: '${data['notes'] ?? ''}',
        storeUrl: url,
      );
    } catch (_) {
      // سؤالٌ ثانويّ: لا يُزعج المستخدم بخطئه ولا يُعطّل فتح التطبيق
      return null;
    }
  }

  /// يسأل ثم يعرض النافذة إن لزم — يُستدعى عند فتح التطبيق
  Future<void> promptIfNeeded(BuildContext context) async {
    if (_shownThisRun) return;
    final release = await check();
    if (release == null || !context.mounted) return;
    _shownThisRun = true;

    await showDialog<void>(
      context: context,
      // الضغط خارجها لا يُغلقها: نافذةٌ تُغلق بلمسةٍ عابرة لا تُقرأ
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.system_update_alt, size: 32),
        title: Text(release.versionName.isEmpty
            ? 'يوجد تحديث جديد'
            : 'يوجد تحديث جديد (${release.versionName})'),
        content: Text(
          release.notes.isEmpty
              ? 'صدرت نسخة أحدث من التطبيق. حدّثها من المتجر لتعمل على '
                  'آخر ما فيه.'
              : release.notes,
          style: const TextStyle(height: 1.6),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('لاحقاً'),
          ),
          ElevatedButton.icon(
            icon: const Icon(Icons.open_in_new, size: 18),
            label: const Text('تحديث الآن'),
            onPressed: () async {
              Navigator.pop(ctx);
              await _openStore(context, release.storeUrl);
            },
          ),
        ],
      ),
    );
  }

  /// يفتح صفحة التطبيق في المتجر — خارج التطبيق لا في متصفّحٍ داخليّ،
  /// وإلا فُتحت صفحة الويب ولم يجد المستخدم زرّ التحديث
  Future<void> _openStore(BuildContext context, String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    try {
      final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!ok && context.mounted) {
        showAppSnackBar(context, 'تعذّر فتح المتجر', isError: true);
      }
    } catch (_) {
      if (context.mounted) {
        showAppSnackBar(context, 'تعذّر فتح المتجر', isError: true);
      }
    }
  }
}

class _Release {
  final String versionName;
  final String notes;
  final String storeUrl;

  const _Release({
    required this.versionName,
    required this.notes,
    required this.storeUrl,
  });
}
