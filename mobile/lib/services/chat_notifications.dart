import 'dart:convert';
import 'dart:io';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:path_provider/path_provider.dart';

/// إشعارُ المحادثة كما تبنيه تطبيقاتُ المحادثة — لا سطراً مسطَّحاً.
///
/// وكان إشعارُ الرسالة سطراً واحداً برقمٍ عشوائي، فتتراكم الرسائلُ
/// العشرُ عشرةَ إشعاراتٍ منفصلة، لا يُعرف أيُّها من أيّ محادثة، ولا
/// يُقرأ منها إلا آخرُها. وهذا بناءٌ آخر:
///
///   **إشعارٌ لكل محادثة** لا لكل رسالة — رقمُه مشتقٌّ من معرّفها، فرسالةُ
///   الغد تُحدّثه ولا تُضيف إليه إشعاراً.
///
///   **`MessagingStyle`** — كلُّ رسالةٍ بصاحبها وساعتها، تتراكم في
///   الإشعار الواحد. وهو النمطُ الذي وضعه أندرويد للمحادثات: منه يعرف
///   النظامُ أنّها محادثة فيرفعها في الدرج ويُعطيها الفقاعة.
///
///   **ولا صورةَ للمرسِل**: صورُ هذا التطبيق Data URI تبلغ ثمانمئة
///   كيلوبايت وحمولةُ FCM أربعة، فنقلُها يُسقط الإشعارَ كلَّه صامتاً.
///   والاسمُ هو المقصود.
///
///   **تجميعٌ بملخّص** — المحادثاتُ كلُّها تحت رأسٍ واحد: «٥ رسائل من ٤
///   دردشات». وبلا الملخّص يُفرّقها أندرويد في الدرج كأنها تطبيقاتٌ شتّى.
///
///   **أزرار**: «تمييز كمقروءة» و«كتم» — يُصرَف بهما الإشعارُ من الدرج
///   بلا فتح التطبيق، وهو أكثرُ ما يُفعَل بإشعار المحادثة.
///
/// **والتاريخُ يُحفَظ في ملفّ** لا في الذاكرة: رسالةُ الخلفية تصل إلى
/// عزلةٍ (isolate) أخرى لا تُشارك التطبيقَ ذاكرتَه، فلو كان في الذاكرة
/// لبدأت كلُّ رسالةٍ في الخلفية من الصفر ولضاع ما قبلها.
class ChatNotifications {
  ChatNotifications._();

  /// قناةُ المحادثات مفصولةٌ عن قناة التنبيهات: صاحبُها يكتم رسائلَه
  /// ويُبقي تذكيرَ حلقته، أو العكس — والقناةُ الواحدة تُلزمه بهما معاً
  static const channelId = 'sh5e_chats_v1';
  static const channelName = 'رسائل المحادثات';

  /// رأسُ المجموعة الذي تُجمَع تحته المحادثاتُ كلُّها
  static const groupKey = 'sh5e_chat_messages';

  /// رقمُ إشعار الملخّص — ثابتٌ لا يتصادم مع أرقام المحادثات (وهي موجبة)
  static const summaryId = 1;

  /// كم رسالةً تُحفَظ لكل محادثة — أندرويد لا يعرض أكثر من نحوِ سبعٍ،
  /// وحفظُ المئة يُثقل الملفّ بلا فائدة
  static const _maxPerChat = 8;

  /// رقمُ إشعارٍ ثابتٌ لمحادثةٍ بعينها.
  ///
  /// ولا يُستعمل `hashCode`: يتبدّل بين تشغيلات Dart في بعض النسخ، فقد
  /// يعود للمحادثة نفسِها برقمٍ آخر فتتكرّر إشعاراتُها. وهذه قسمةٌ
  /// مكتوبةٌ ثابتة.
  static int idFor(String chatId) {
    var h = 0;
    for (final c in chatId.codeUnits) {
      h = (h * 31 + c) & 0x3FFFFFFF;
    }
    // ٢ فما فوق: ١ للملخّص و٠ محجوزٌ عرفاً
    return h < 2 ? h + 2 : h;
  }

  static Future<Directory> _dir() async {
    final base = await getApplicationDocumentsDirectory();
    final d = Directory('${base.path}/chat_notifications');
    if (!await d.exists()) await d.create(recursive: true);
    return d;
  }

  /// ملفُّ تاريخ محادثةٍ — **باسمها لا برقم إشعارها**.
  ///
  /// فرقمُ الإشعار مختصَرٌ في ثلاثين بتّاً، ومختصَران قد يلتقيان: فلو
  /// سُمّي به الملفُّ لَاختلط تاريخُ محادثتين في واحد، ولَمحا مسحُ
  /// إحداهما تاريخَ الأخرى. والاسمُ يُنقّى ممّا لا يصلح في المسارات
  /// ويُذيَّل بالمختصَر كي لا يلتقي منقّىً بمنقّى.
  ///
  /// وتُسبَق بسِمةٍ (`c_`) تُعرَف بها من ملفّات الحال في المجلَّد نفسِه.
  static const String _chatFilePrefix = 'c_';

  static File _fileFor(Directory d, String chatId) {
    final safe = chatId.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
    final clipped = safe.length > 60 ? safe.substring(0, 60) : safe;
    return File('${d.path}/$_chatFilePrefix${clipped}_${idFor(chatId)}.json');
  }

  /// المحادثاتُ المكتومة — يُكتب فيها معرّفُها فلا يُعرض لها إشعار
  static File _mutedFile(Directory d) => File('${d.path}/muted.json');

  /// **قراءاتٌ مُعلَّقة: ما وُسم مقروءاً من الدرج ولم يبلغ الخادمَ بعد.**
  ///
  /// فزرُّ «تمييز كمقروءة» يُضغَط والتطبيقُ مغلق، وضغطتُه تصل إلى عزلةٍ
  /// أخرى: لا Firebase فيها ولا جلسة. وكان الزرُّ يصرف الإشعارَ من الدرج
  /// ويمحو تاريخَه ولا يمسّ حالَ القراءة عند الخادم — فيفتح صاحبُه
  /// التطبيقَ فيجد المحادثةَ غيرَ مقروءةٍ كما تركها، وقد قال له الزرُّ
  /// غيرَ ذلك.
  ///
  /// فتُكتب النيّةُ على القرص هنا، وتُنفَّذ حين تقوم جلسةُ المحادثات:
  /// وعدٌ يُوفى متأخّراً خيرٌ من وعدٍ لا يُوفى.
  static File _pendingReadFile(Directory d) =>
      File('${d.path}/pending_read.json');

  /// تُقيَّد نيّةُ القراءة لتُنفَّذ عند أوّل جلسةٍ للمحادثات
  static Future<void> markReadLater(String chatId) async {
    try {
      final d = await _dir();
      final ids = await _pendingReads(d);
      if (ids.add(chatId)) {
        // وحدٌّ لها كي لا تنمو بلا نهاية إن تعذّر بلوغُ الخادم مراراً:
        // الأقدمُ يسقط، وهو أولى بالسقوط
        while (ids.length > _maxPendingReads) {
          ids.remove(ids.first);
        }
        await _pendingReadFile(d).writeAsString(jsonEncode(ids.toList()));
      }
    } catch (_) {}
  }

  static const int _maxPendingReads = 200;

  static Future<Set<String>> _pendingReads(Directory d) async {
    try {
      final f = _pendingReadFile(d);
      if (!await f.exists()) return {};
      final list = jsonDecode(await f.readAsString()) as List;
      return list.map((e) => '$e').toSet();
    } catch (_) {
      return {};
    }
  }

  /// القراءاتُ المعلَّقة — **تُقرأ ولا تُمحى**.
  ///
  /// وكانت تُمحى بالقراءة، والكتابةُ إلى الخادم تقع بعدها وقد تفشل
  /// (بلا شبكةٍ أو بعطبٍ عارض) وخطؤها مبتلَع — فتضيع النيّةُ ولا تُعاد
  /// المحاولةُ أبداً، فتعود المحادثةُ غيرَ مقروءةٍ بلا خبر. فمحوُ
  /// الواحدة يقع بعد أن تصل (`readDone`)، لا قبلها.
  static Future<List<String>> pendingReads() async {
    try {
      return (await _pendingReads(await _dir())).toList();
    } catch (_) {
      return const [];
    }
  }

  /// بلغت الخادمَ فتُمحى وحدها — وما لم يبلغ يبقى للمحاولة القادمة
  static Future<void> readDone(String chatId) async {
    try {
      final d = await _dir();
      final ids = await _pendingReads(d);
      if (!ids.remove(chatId)) return;
      final f = _pendingReadFile(d);
      if (ids.isEmpty) {
        if (await f.exists()) await f.delete();
      } else {
        await f.writeAsString(jsonEncode(ids.toList()));
      }
    } catch (_) {}
  }

  static Future<Set<String>> _muted(Directory d) async {
    try {
      final f = _mutedFile(d);
      if (!await f.exists()) return {};
      final list = jsonDecode(await f.readAsString()) as List;
      return list.map((e) => '$e').toSet();
    } catch (_) {
      return {};
    }
  }

  /// كتمُ محادثة أو رفعُ كتمها — يخصّ هذا الجهاز وحده
  static Future<void> setMuted(String chatId, bool muted) async {
    try {
      final d = await _dir();
      final set = await _muted(d);
      if (muted) {
        set.add(chatId);
      } else {
        set.remove(chatId);
      }
      await _mutedFile(d).writeAsString(jsonEncode(set.toList()));
    } catch (_) {}
  }

  static Future<bool> isMuted(String chatId) async {
    try {
      return (await _muted(await _dir())).contains(chatId);
    } catch (_) {
      return false;
    }
  }

  /// نسيانُ محادثةٍ: يُمحى تاريخُها ويُصرَف إشعارُها من الدرج.
  ///
  /// تُستدعى عند فتحها وعند «تمييز كمقروءة» — فلو بقي التاريخُ لعادت
  /// الرسائلُ القديمة تظهر مع أوّل رسالةٍ جديدة.
  static Future<void> clear(
      FlutterLocalNotificationsPlugin plugin, String chatId) async {
    try {
      final f = _fileFor(await _dir(), chatId);
      if (await f.exists()) await f.delete();
    } catch (_) {}
    try {
      await plugin.cancel(idFor(chatId));
      await _refreshSummary(plugin);
    } catch (_) {}
  }

  /// نسيانُ الكلّ — عند الخروج وتبديل الملفّ
  static Future<void> clearAll(FlutterLocalNotificationsPlugin plugin) async {
    try {
      final d = await _dir();
      await for (final e in d.list()) {
        // تواريخُ المحادثات وحدَها — لا ملفّاتُ الحال. والكتمُ يخصّ
        // الجهاز فيبقى، **والقراءاتُ المعلَّقةُ لم تبلغ الخادمَ بعد**:
        // وهذه تُصرَف من شاشة الإشعارات والمستخدمُ داخل، فلو مُحيت
        // معها لَضاع ما وسمه مقروءاً قبل أن يصل
        if (e is File &&
            e.uri.pathSegments.last.startsWith(_chatFilePrefix)) {
          await e.delete();
        }
      }
    } catch (_) {}
    try {
      await plugin.cancelAll();
    } catch (_) {}
  }

  /// نسيانُ القراءات المعلَّقة — عند الخروج وتبديل الملفّ وحدَهما.
  ///
  /// فهي نيّةُ صاحبِ الجلسة الذاهبة، ولو بقيت لَنُفِّذت باسم الداخل
  /// بعده: تُوسَم محادثاتٌ مقروءةً لمن لم يقرأها.
  static Future<void> forgetPendingReads() async {
    try {
      final f = _pendingReadFile(await _dir());
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }

  /// أهي رسالةُ محادثة؟ — الخادم يُعلّمها، والقديمُ يُستدَلّ عليه بالوجهة
  static bool isChatPush(Map<String, dynamic> data) =>
      data['kind'] == 'chat' ||
      '${data['deepLink'] ?? ''}'.startsWith('/chat/');

  /// عرضُ رسالةٍ جديدة في إشعار محادثتها — أو إنشاؤه إن لم يكن.
  static Future<void> show(
    FlutterLocalNotificationsPlugin plugin,
    Map<String, dynamic> data,
  ) async {
    final chatId = '${data['chatId'] ?? ''}'.isNotEmpty
        ? '${data['chatId']}'
        : '${data['deepLink'] ?? ''}'.replaceFirst('/chat/', '');
    if (chatId.isEmpty) return;

    final d = await _dir();
    if ((await _muted(d)).contains(chatId)) return;

    final sender = '${data['senderName'] ?? ''}'.trim();
    final text = '${data['text'] ?? data['body'] ?? ''}'.trim();
    if (text.isEmpty) return;
    final isGroup = '${data['isGroup'] ?? ''}' == '1' ||
        data['isGroup'] == true;
    final chatTitle = '${data['chatTitle'] ?? data['title'] ?? ''}'.trim();
    final at = int.tryParse('${data['sentAt'] ?? ''}') ??
        DateTime.now().millisecondsSinceEpoch;

    // التاريخُ من الملفّ ثم تُضاف إليه هذه
    final file = _fileFor(d, chatId);
    final history = <Map<String, dynamic>>[];
    try {
      if (await file.exists()) {
        final saved = jsonDecode(await file.readAsString());
        if (saved is List) {
          for (final e in saved) {
            if (e is Map) history.add(Map<String, dynamic>.from(e));
          }
        }
      }
    } catch (_) {}
    history.add({'who': sender, 'text': text, 'at': at});
    if (history.length > _maxPerChat) {
      history.removeRange(0, history.length - _maxPerChat);
    }
    try {
      await file.writeAsString(jsonEncode(history));
    } catch (_) {}

    final me = const Person(name: 'أنا', key: 'me');
    final messages = history
        .map((m) => Message(
              '${m['text']}',
              DateTime.fromMillisecondsSinceEpoch(
                  int.tryParse('${m['at']}') ?? at),
              Person(
                name: '${m['who']}'.isEmpty ? 'رسالة' : '${m['who']}',
                key: '${m['who']}',
              ),
            ))
        .toList();

    final style = MessagingStyleInformation(
      me,
      // واسمُ المحادثة يُعرَض في الجماعية وحدها: في الثنائية اسمُ
      // المرسِل هو العنوان أصلاً، فتكرارُه سطرٌ ضائع
      conversationTitle: isGroup ? chatTitle : null,
      groupConversation: isGroup,
      messages: messages,
    );

    final payload = jsonEncode({
      ...data,
      'chatId': chatId,
      'deepLink': '/chat/$chatId',
    });

    await plugin.show(
      idFor(chatId),
      chatTitle.isEmpty ? (sender.isEmpty ? 'رسالة' : sender) : chatTitle,
      text,
      NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          channelName,
          channelDescription: 'رسائل المحادثات — لكل محادثةٍ إشعارُها',
          importance: Importance.max,
          priority: Priority.high,
          category: AndroidNotificationCategory.message,
          styleInformation: style,
          groupKey: groupKey,
          icon: '@mipmap/ic_launcher',
          setAsGroupSummary: false,
          // الصوتُ من المحادثة نفسِها لا من الملخّص، وإلّا رنّ الجهازُ
          // مرّتين لرسالةٍ واحدة: مرّةً لها ومرّةً لتحديث الملخّص
          groupAlertBehavior: GroupAlertBehavior.children,
          actions: <AndroidNotificationAction>[
            const AndroidNotificationAction(
              'chat_read',
              'تمييز كمقروءة',
              showsUserInterface: false,
              cancelNotification: true,
            ),
            const AndroidNotificationAction(
              'chat_mute',
              'كتم',
              showsUserInterface: false,
              cancelNotification: true,
            ),
          ],
        ),
        iOS: const DarwinNotificationDetails(
          presentAlert: true,
          presentBadge: true,
          presentSound: true,
          threadIdentifier: 'chat',
        ),
      ),
      payload: payload,
    );

    await _refreshSummary(plugin);
  }

  /// ملخّصُ المجموعة: «٥ رسائل من ٣ دردشات».
  ///
  /// وهو شرطُ التجميع في أندرويد لا زينة: بلا إشعارٍ موسومٍ
  /// `setAsGroupSummary` تبقى المحادثاتُ متفرّقةً في الدرج ولا تُطوى
  /// تحت رأسٍ واحد.
  static Future<void> _refreshSummary(
      FlutterLocalNotificationsPlugin plugin) async {
    try {
      final d = await _dir();
      var chats = 0;
      var messages = 0;
      final lines = <String>[];
      await for (final e in d.list()) {
        // **يُعَدُّ ما هو محادثةٌ لا ما ليس مستثنىً.** فالمجلَّدُ يضمّ
        // معها ملفّاتِ حالٍ (`muted.json`، `pending_read.json`) وقد
        // يُزاد عليها، والاستثناءُ بالاسم يُنسى مع الزيادة: عُدَّ
        // `pending_read.json` محادثةً — وهو قائمةُ معرّفاتٍ لا رسائل —
        // فزاد في العدّ محادثةً ورسائلَ وهميّة، ورفع الملخّصَ على
        // محادثةٍ واحدة. فالعدّ الآن على السِّمة التي يضعها `_fileFor`.
        if (e is! File) continue;
        if (!e.uri.pathSegments.last.startsWith(_chatFilePrefix)) continue;
        try {
          final saved = jsonDecode(await e.readAsString());
          if (saved is! List || saved.isEmpty) continue;
          chats += 1;
          messages += saved.length;
          final last = saved.last as Map;
          lines.add('${last['who']}: ${last['text']}');
        } catch (_) {}
      }
      if (chats == 0) {
        await plugin.cancel(summaryId);
        return;
      }
      // ولا ملخّصَ لمحادثةٍ واحدة: أندرويد يعرضها وحدها أوضحَ من رأسٍ
      // فوقها لا شيءَ تحته غيرُها
      if (chats == 1) {
        await plugin.cancel(summaryId);
        return;
      }

      final m = messages == 1 ? 'رسالة' : (messages == 2 ? 'رسالتان' : '$messages رسائل');
      final c = chats == 2 ? 'محادثتين' : '$chats محادثات';
      await plugin.show(
        summaryId,
        'شيخي',
        '$m من $c',
        NotificationDetails(
          android: AndroidNotificationDetails(
            channelId,
            channelName,
            channelDescription: 'رسائل المحادثات — لكل محادثةٍ إشعارُها',
            importance: Importance.max,
            priority: Priority.high,
            groupKey: groupKey,
            setAsGroupSummary: true,
            groupAlertBehavior: GroupAlertBehavior.children,
            icon: '@mipmap/ic_launcher',
            styleInformation: InboxStyleInformation(
              lines.take(6).toList(),
              contentTitle: '$m من $c',
              summaryText: 'شيخي',
            ),
          ),
        ),
        payload: jsonEncode({'deepLink': '/chats'}),
      );
    } catch (_) {}
  }
}
