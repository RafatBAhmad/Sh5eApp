import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:path_provider/path_provider.dart';
import 'package:timezone/data/latest_all.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import 'push_notification_service.dart';

/// موعدُ بابٍ من أبواب الأذكار: ساعةٌ ودقيقةٌ وهل هو قائم.
@immutable
class DhikrReminder {
  final int hour;
  final int minute;
  final bool enabled;

  const DhikrReminder({
    required this.hour,
    required this.minute,
    this.enabled = true,
  });

  DhikrReminder copyWith({int? hour, int? minute, bool? enabled}) =>
      DhikrReminder(
        hour: hour ?? this.hour,
        minute: minute ?? this.minute,
        enabled: enabled ?? this.enabled,
      );

  /// «٥:٠٠ ص» — بالساعة الاثنتَي عشرة كما تُقرأ عندنا
  String get label {
    final isAm = hour < 12;
    final h = hour % 12 == 0 ? 12 : hour % 12;
    final m = minute.toString().padLeft(2, '0');
    return '$h:$m ${isAm ? 'ص' : 'م'}';
  }

  Map<String, dynamic> toJson() =>
      {'hour': hour, 'minute': minute, 'enabled': enabled};

  static DhikrReminder? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final h = raw['hour'];
    final m = raw['minute'];
    if (h is! num || m is! num) return null;
    // ساعةٌ خارج اليوم تُطرح ولا تُقوَّم: ملفٌّ تالفٌ لا يُبنى عليه موعد
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return DhikrReminder(
      hour: h.toInt(),
      minute: m.toInt(),
      enabled: raw['enabled'] != false,
    );
  }
}

/// **مواقيتُ الأذكار: تذكيرٌ يقوم على الجهاز وحده.**
///
/// ولا يُرسَل من الخادم كسائر الإشعارات، وذلك مقصود: بابُ الأذكار مفتوحٌ
/// لمن لا حسابَ له ولا دار (انظر `DhikrService`)، فلو عُلِّق تذكيرُه
/// بالخادم لَحُرمه من فتح التطبيق ليقرأ وحده. والتذكيرُ لا يحتاج شبكةً
/// أصلاً: موعدٌ وعنوان.
///
/// **والمواعيدُ تُعاد جدولتُها في كلّ إقلاع.** فالنظامُ يمحو ما جُدول
/// عند التحديث أو إفراغ البيانات، ولأنّ الجدولة تقع بتوقيت غرينتش
/// (انظر `_next`) فإنّ إعادتها تُصلح ما يُحدثه تبديلُ التوقيت الصيفي من
/// انحرافِ ساعة.
class DhikrReminders {
  DhikrReminders._();
  static final DhikrReminders instance = DhikrReminders._();

  final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();

  static const _file = 'dhikr_reminders.json';

  /// قناةٌ مفصولةٌ عن تنبيهات الدار ورسائل المحادثات: من أراد تذكير
  /// الأذكار بلا رسائل — أو العكس — كتم ما شاء من إعدادات النظام
  static const channelId = 'sh5e_dhikr_v1';
  static const channelName = 'مواقيت الأذكار';

  /// المواقيتُ التي يبدأ بها الباب قبل أن يختار صاحبُه.
  ///
  /// **وهي قائمةٌ من أوّل مرّة**، لا تنتظر إشعالاً: هذه أوقاتُها
  /// المعروفة، ومن أرادها في غيرها بدّلها، ومن لم يُردها أطفأها بمفتاح.
  /// والإطفاءُ يُحفَظ فيعلو الافتراضيَّ أبداً (انظر `load`).
  static const defaults = <String, DhikrReminder>{
    'morning': DhikrReminder(hour: 5, minute: 0),
    'evening': DhikrReminder(hour: 18, minute: 0),
    'sleep': DhikrReminder(hour: 22, minute: 0),
  };

  Map<String, DhikrReminder>? _memory;

  /// المواقيتُ المحفوظة، وتحتها الافتراضيّةُ لمن لم يُذكَر.
  ///
  /// والمحفوظُ يعلو دائماً — وبه يبقى الإطفاءُ مُطفأً: من أطفأ أذكارَ
  /// النوم كُتب له `enabled: false`، فلا يُعيده الافتراضيُّ في كلّ إقلاع.
  Future<Map<String, DhikrReminder>> load() async {
    if (_memory != null) return _memory!;
    final saved = await _read();
    _memory = {...defaults, ...saved};
    return _memory!;
  }

  /// حفظُ موقيتٍ وإعادةُ جدولته — والعنوانُ يلزم ليُكتب في الإشعار
  Future<void> save(
    String categoryKey,
    DhikrReminder reminder, {
    required String title,
  }) async {
    final all = await load();
    all[categoryKey] = reminder;
    await _write(all);
    if (reminder.enabled) await _askPermission();
    await _schedule(categoryKey, reminder, title);
  }

  /// **الإذنُ يُطلَب حين يُشعِل تذكيراً بيده.**
  ///
  /// وأمّا المواقيتُ المعتادة فتقوم من أوّل مرّة، وإذنُها يأتي من استئذان
  /// التطبيق عند الإقلاع (`PushNotificationService.init`). وهذا لمن أشعل
  /// باباً غيرَها: من يُسأل وهو يضبط ساعةَ ذكرٍ يفهم لِمَ يُسأل فيأذن.
  ///
  /// ومن رفض لا يُلَحّ عليه — النظامُ لا يعيد السؤال بعد الرفض أصلاً،
  /// والموعدُ يبقى مكتوباً فإن أَذِن يوماً وجده قائماً.
  ///
  /// **ويُسأل مرّةً في العمر** لا مع كلّ موقيت: «أعِد المواقيت المعتادة»
  /// كبسةٌ واحدةٌ تُشعل ثلاثةَ أبواب، فكانت ثلاثةَ استئذاناتٍ متتابعة
  /// لأمرٍ واحد. والنظامُ لا يُري نافذتَه إلّا أوّلَ مرّة، لكنّ الرحلةَ
  /// إليه تقع في كلّ نداء.
  Future<void>? _permissionFuture;

  Future<void> _askPermission() => _permissionFuture ??= _doAskPermission();

  Future<void> _doAskPermission() async {
    try {
      await _prepare();
      if (Platform.isAndroid) {
        await _plugin
            .resolvePlatformSpecificImplementation<
                AndroidFlutterLocalNotificationsPlugin>()
            ?.requestNotificationsPermission();
      } else if (Platform.isIOS) {
        await _plugin
            .resolvePlatformSpecificImplementation<
                IOSFlutterLocalNotificationsPlugin>()
            ?.requestPermissions(alert: true, badge: false, sound: true);
      }
    } catch (e) {
      if (kDebugMode) debugPrint('⚠️ تعذّر طلب إذن الإشعارات: $e');
    }
  }

  /// **إعادةُ جدولة كلِّ ما هو قائم** — تُنادى عند الإقلاع.
  ///
  /// و`titles` عنوانُ كلِّ باب بمفتاحه: الأبوابُ تأتي من الخادم فقد
  /// يتبدّل عنوانُها، ولا يُكتب في الإشعار عنوانٌ قديم.
  Future<void> rescheduleAll(Map<String, String> titles) async {
    // عناوينُ فارغة تعني أنّ الأصلَ لم يُقرأ (قرصٌ متعثّر)، لا أنّ
    // الأبوابَ حُذفت — فلا تُلغى مواعيدُ صاحبها من أجل ذلك
    if (titles.isEmpty) return;
    try {
      final all = await load();
      await _prepare();
      for (final entry in all.entries) {
        final title = titles[entry.key];
        // بابٌ لم يعد موجوداً: يُلغى موعدُه ولا يبقى معلّقاً في النظام
        if (title == null) {
          await _plugin.cancel(_idOf(entry.key));
          continue;
        }
        await _schedule(entry.key, entry.value, title);
      }
    } catch (e) {
      if (kDebugMode) debugPrint('⚠️ تعذّرت جدولة مواقيت الأذكار: $e');
    }
  }

  // ===== الجدولة =====

  Future<void> _schedule(
    String categoryKey,
    DhikrReminder reminder,
    String title,
  ) async {
    try {
      await _prepare();
      final id = _idOf(categoryKey);
      // ويُلغى القديمُ أوّلاً دائماً: `zonedSchedule` يستبدل ما حمل
      // المعرّفَ نفسه، لكن الإلغاءَ يجعل التعطيلَ والتحويلَ سواءً
      await _plugin.cancel(id);
      if (!reminder.enabled) return;

      await _plugin.zonedSchedule(
        id,
        title,
        'حانَ وقتُ $title',
        _next(reminder.hour, reminder.minute),
        const NotificationDetails(
          android: AndroidNotificationDetails(
            channelId,
            channelName,
            channelDescription: 'تذكيرٌ بأذكار الصباح والمساء والنوم',
            importance: Importance.defaultImportance,
            priority: Priority.defaultPriority,
            icon: '@mipmap/ic_launcher',
          ),
          iOS: DarwinNotificationDetails(
            presentAlert: true,
            presentBadge: false,
            presentSound: true,
          ),
        ),
        // اللحظةُ مطلقةٌ لا ساعةُ جدار: نُرسل لحظةً بتوقيت غرينتش
        // فتُفهَم لحظةً، ولو فُهمت ساعةَ جدارٍ لَوقعت بفارق إزاحة البلد
        uiLocalNotificationDateInterpretation:
            UILocalNotificationDateInterpretation.absoluteTime,
        // **غيرُ مضبوطٍ عمداً**: المنبّهُ المضبوط يحتاج إذن
        // `SCHEDULE_EXACT_ALARM` ولا يُمنَح إلّا لتطبيقات المنبّه، ودقيقةٌ
        // أو دقيقتان في تذكير ذكرٍ لا تُغيّر شيئاً
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        // يتكرّر كلَّ يومٍ في الساعة نفسها
        matchDateTimeComponents: DateTimeComponents.time,
        payload: jsonEncode({
          'deepLink': '/dhikr/$categoryKey'
              '?name=${Uri.encodeComponent(title)}'
        }),
      );
    } catch (e) {
      if (kDebugMode) debugPrint('⚠️ تعذّرت جدولة «$title»: $e');
    }
  }

  /// أوّلُ وقوعٍ للساعة المطلوبة بعد الآن.
  ///
  /// **وبتوقيت غرينتش لا بتوقيت الجهاز**، لأنّ معرفة اسم منطقة الجهاز
  /// («Asia/Amman») تحتاج حزمةً أصيلةً أخرى. و`DateTime` المحليّ يعرف
  /// إزاحتَه فيُحسَب منه اللحظةُ الصحيحة، فيقع التذكيرُ في موعده تماماً.
  ///
  /// ويبقى أثرٌ واحد: من بدّل بلدُه التوقيتَ الصيفيَّ انحرف تذكيرُه
  /// ساعةً حتى يفتح التطبيق، فتُعاد الجدولةُ على الإزاحة الجديدة.
  static tz.TZDateTime _next(int hour, int minute) =>
      tz.TZDateTime.from(nextLocal(hour, minute), tz.UTC);

  /// أوّلُ وقوعٍ للساعة المطلوبة بتوقيت الجهاز — اليومَ إن لم يمضِ،
  /// وغداً إن مضى. ولا يُساوى «الآن» بالمستقبل: موعدٌ في هذه الدقيقة
  /// عينِها يُردّ عليه بالخطأ (`validateDateIsInTheFuture`).
  @visibleForTesting
  static DateTime nextLocal(int hour, int minute, {DateTime? now}) {
    final at = now ?? DateTime.now();
    var when = DateTime(at.year, at.month, at.day, hour, minute);
    if (!when.isAfter(at)) when = when.add(const Duration(days: 1));
    return when;
  }

  /// معرّفٌ ثابتٌ لكلِّ باب — لا `hashCode`: يتبدّل بين تشغيلات Dart في
  /// بعض النسخ، فيبقى الموعدُ القديمُ معلّقاً ولا يُلغى أبداً
  @visibleForTesting
  static int notificationId(String categoryKey) => _idOf(categoryKey);

  static int _idOf(String categoryKey) {
    var h = 0;
    for (final unit in categoryKey.codeUnits) {
      h = (h * 31 + unit) & 0x3FFFFF;
    }
    // مدىً خاصّ لا تزاحمه إشعاراتُ المحادثات ولا الدار
    return 900000 + h % 90000;
  }

  Future<void>? _prepareFuture;

  /// تُنتظَر مرّةً واحدة ولو نُوديت من مواضعَ متزامنة
  Future<void> _prepare() => _prepareFuture ??= _doPrepare();

  Future<void> _doPrepare() async {
    tzdata.initializeTimeZones();
    // ولا تُهيَّأ الحزمةُ هنا: كائنُها واحدٌ في التطبيق، ولو نُوديت
    // `initialize` ثانيةً بمعالِجاتٍ فارغةٍ لَمحت معالِجات الإشعارات
    await PushNotificationService().initLocalOnly();
    final android = _plugin.resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(
      const AndroidNotificationChannel(
        channelId,
        channelName,
        description: 'تذكيرٌ بأذكار الصباح والمساء والنوم',
        importance: Importance.defaultImportance,
      ),
    );
  }

  // ===== القرص =====

  Future<File> _path() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/$_file');
  }

  Future<Map<String, DhikrReminder>> _read() async {
    try {
      final file = await _path();
      if (!await file.exists()) return {};
      final raw = jsonDecode(await file.readAsString());
      if (raw is! Map) return {};
      final out = <String, DhikrReminder>{};
      raw.forEach((k, v) {
        final r = DhikrReminder.fromJson(v);
        if (r != null) out['$k'] = r;
      });
      return out;
    } catch (_) {
      return {};
    }
  }

  Future<void> _write(Map<String, DhikrReminder> all) async {
    try {
      final file = await _path();
      await file.writeAsString(
          jsonEncode(all.map((k, v) => MapEntry(k, v.toJson()))));
    } catch (_) {
      // تعذّر الحفظ: الموعدُ مجدولٌ في النظام لهذه المرّة، ويُقرأ
      // الافتراضيُّ في المرّة القادمة
    }
  }
}
