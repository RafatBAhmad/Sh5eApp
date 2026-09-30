import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:video_player/video_player.dart';

import '../../models/chat_models.dart';
import '../../services/chat_service.dart';
import '../../providers/settings_provider.dart';
import '../../services/push_notification_service.dart';
import '../../services/quran_sticker_service.dart';
import '../../services/sticker_service.dart';
import '../../utils/image_helper.dart';
import '../../widgets/chat_background.dart';
import '../../widgets/voice_wave.dart';
import '../../utils/constants.dart';
import '../../utils/time_format.dart';
import '../../utils/link_text.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/member_picker.dart';

/// شاشة المحادثة: رسائل نصية/صور/صوت/استفتاءات + ردّ وإشارة @ + تفاعلات
/// مجمَّعة + خطّ فاصل لغير المقروء + إيصالات قراءة + إدارة الغرفة.
class ChatRoomScreen extends StatefulWidget {
  final String chatId;
  const ChatRoomScreen({super.key, required this.chatId});

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen>
    with WidgetsBindingObserver {
  final _chat = ChatService.instance;
  final _textC = TextEditingController();
  final _rec = AudioRecorder();
  final _player = AudioPlayer();

  /// الرسالة الصوتية التي تُشغَّل الآن — مشغّلٌ واحد لكل الفقاعات، فبلا
  /// هذا يبقى زرّ الفقاعة السابقة على «إيقاف» وقد توقّف صوتها فعلاً
  final ValueNotifier<String?> _playingId = ValueNotifier(null);

  /// **الملاحظةُ التي يُطلَب تشغيلُها تلقائياً بعد التي قبلها.**
  ///
  /// فمن يستمع إلى ملاحظاتٍ متتابعة لا يريد كبسةً بين كلّ اثنتين — وهي
  /// عادةُ الناس في المحادثات الصوتية.
  ///
  /// والطلبُ يُنشَر ولا يُنفَّذ من هنا: كلُّ فقاعةٍ تعرف كيف تُشغّل نفسَها
  /// (وتُسجّل عند تمامها من يتلوها)، فتلتقط الفقاعةُ المطلوبةُ اسمَها
  /// وتبدأ — فتتّصل السلسلة بلا أن يعرف أحدٌ بغير جاره.
  final ValueNotifier<String?> _autoPlayId = ValueNotifier(null);

  /// معرّفاتُ الملاحظات الصوتية بترتيب المحادثة (الأقدمُ أوّلاً)
  List<String> _voiceIds = const [];

  /// القفز إلى الرسالة المردود عليها يحتاج ثلاثة:
  ///  - متحكّم تمرير للقائمة (لم يكن لها واحد)
  ///  - مفتاحاً لكل فقاعة معروضة كي تُعرف مواضعها
  ///  - ومعرّف ما نُبرزه لحظةً بعد الوصول، وإلا وصل القارئ ولم يدرِ أين
  final _listController = ScrollController();
  final Map<String, GlobalKey> _msgKeys = {};
  String? _highlightId;
  Timer? _highlightTimer;
  List<String> _visibleIds = const [];

  bool _recording = false;
  int _recStartMs = 0;

  /// **ما يُرى ويُلتقَط أثناء التسجيل.**
  ///
  /// المدّةُ تُعرَض حيّةً — وكانت لا تُعرَض أصلاً، فيسجّل المرءُ ولا يدري
  /// أطالت ملاحظتُه أم قصرت حتى يُرسلها فيراها. و`_recTicker` يدفعها
  /// كلَّ نصف ثانية.
  ///
  /// و`_recLevels` أعمدةُ الصوت كما يُعطيها المسجِّل وهو يسجّل: تُلخَّص
  /// عند الإرسال وتُحفَظ مع الرسالة (`voice_wave.dart`).
  /// **ولا يُعاد بناءُ الشاشة لكلّ نبضة.** المدّةُ تُدفَع مرّتين في
  /// الثانية والقِيَمُ ثماني مرّات، و`setState` هنا يُعيد بناء المحادثة
  /// كلِّها — قائمةَ الرسائل وما فيها — ثماني مرّاتٍ في الثانية. فتُحمَل
  /// في مُنبِّهَين يقرؤهما شريطُ التسجيل وحدَه.
  Timer? _recTicker;
  StreamSubscription<Amplitude>? _ampSub;
  final List<double> _recLevels = [];
  final ValueNotifier<List<int>> _recWave = ValueNotifier(const []);
  final ValueNotifier<Duration> _recElapsed = ValueNotifier(Duration.zero);
  bool _searching = false;
  String _query = '';
  ChatRoom? _room;

  /// الرسالة التي نردّ عليها الآن (شريط فوق حقل الكتابة)
  ChatMessage? _replyTo;

  /// من أُشير إليهم في المسودّة الحالية: الاسم المعروض -> المعرّفات.
  /// الاسم قد يتكرّر بين عضوين (أسماء رباعية متشابهة في الحلقة الواحدة)،
  /// فنحتفظ بكل من اختير بهذا الاسم بدل أن يطمس آخرُهم سابقَه.
  final Map<String, Set<String>> _draftMentions = {};

  /// نصّ ما بعد @ الذي يكتبه المستخدم الآن (null = لا اقتراحات)
  String? _mentionQuery;

  /// لحظة آخر قراءة عند **دخول** الشاشة — بها يُرسم الخطّ الفاصل.
  /// تُقرأ مرة واحدة قبل تعليم الرسائل مقروءة، وإلا اختفى الخطّ فوراً.
  DateTime? _lastReadAt;
  bool _lastReadResolved = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // ما دامت الشاشة مفتوحة فرسائلها تُقرأ في مكانها: لا إشعار لها
    PushNotificationService().activeChatId = widget.chatId;
    // فتح المحادثة يعني أنه رآها — نُزيل **إشعارها هي** من الدرج بدل أن
    // يبقى معلّقاً فيظنّه رسالة جديدة. ولا يُمحى الدرجُ كلُّه: فيه تذكيرُ
    // حلقةٍ ونتيجةُ تسميعٍ ورسائلُ محادثاتٍ أخرى لم تُقرأ
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => PushNotificationService().clearChat(widget.chatId));
    _prepare();
    _textC.addListener(_onDraftChanged);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // غاب عن التطبيق والمحادثة مفتوحة، فعرض النظام إشعار ما وصله، ثم
    // عاد إليها: قرأ الرسائل والإشعار باقٍ في درجه. نمحوه عند العودة.
    if (state == AppLifecycleState.resumed) {
      PushNotificationService()
        ..activeChatId = widget.chatId
        ..clearChat(widget.chatId);
    }
  }

  Future<void> _prepare() async {
    // الوصول قد يكون من إشعار مباشرةً دون المرور بقائمة المحادثات، فلا
    // تكون جلسة Firebase قد بدأت بعد — عندها تفشل كل الاستعلامات هنا.
    if (!_chat.isReady) await _chat.init();
    final at = await _chat.lastReadAt(widget.chatId);
    if (!mounted) return;
    setState(() {
      _lastReadAt = at;
      _lastReadResolved = true;
    });

    // الصور تحسين تجميلي فلا تُؤخّر ظهور الرسائل: انتظارها هنا كان يحبس
    // المحادثة المفتوحة من إشعار خلف طلبَي الدليل والصور معاً.
    _chat.loadImages().then((_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    // لا نمحو إن كانت محادثةٌ أخرى فُتحت فوقنا وسجّلت نفسها: المحو
    // حينئذٍ يرفع الحجب عن المحادثة المفتوحة فعلاً
    final push = PushNotificationService();
    if (push.activeChatId == widget.chatId) push.activeChatId = null;
    _typingStop?.cancel();
    // لا نترك «يكتب» معلّقاً على من خرج من الشاشة
    if (_typingSentAt != null) _chat.setTyping(widget.chatId, false);
    _textC.removeListener(_onDraftChanged);
    _textC.dispose();
    // ومؤقّتُ التسجيل ومراقبةُ الصوت قبل التخلّص من المسجِّل: مؤقّتٌ
    // يبقى يدقّ بعد أن يُغلَق الباب يستدعي `setState` على شاشةٍ ذهبت
    _stopRecMonitors();
    _recWave.dispose();
    _recElapsed.dispose();
    _rec.dispose();
    _player.dispose();
    _playingId.dispose();
    _autoPlayId.dispose();
    _highlightTimer?.cancel();
    _listController.dispose();
    super.dispose();
  }

  bool get _canSend {
    final r = _room;
    if (r == null) return true;
    if (r.mutedMembers.contains(_chat.myUid)) return false;
    // «كتم الجميع»: لا يكتب إلا مشرفو الغرفة (منشئها)
    if (r.readOnly && !r.admins.contains(_chat.myUid)) return false;
    return true;
  }

  /// إعدادات الغرفة (وضع الإعلانات) — منشئ الغرفة أو إدارة الدار
  bool get _isRoomAdmin =>
      _chat.isManager || (_room?.admins.contains(_chat.myUid) ?? false);

  /// الكتم والطرد — المالك والمشرف في كل الغرف، والشيخ في حلقاته فقط
  /// (تفرضه قواعد Firestore أيضاً)
  bool get _canModerate => _chat.canModerate(_room);

  /// حذف رسالة غيره: مسؤول المجموعة داخل مجموعته هو وحده.
  ///
  /// لا إدارة الدار في مجموعة ليست لها، ولا طرفٌ في محادثة ثنائية يمحو
  /// كلام الطرف الآخر — وطرفا الثنائية كلاهما في admins فنستثنيها صراحةً.
  /// وقواعد Firestore تفرض الشيء نفسه، فإخفاء الزرّ وحده ليس حماية.
  bool get _canDeleteOthers {
    final r = _room;
    if (r == null || r.type == 'private') return false;
    return r.admins.contains(_chat.myUid);
  }

  // ===== الإشارة بـ@ =====

  /// نراقب المسودّة: إن كان المؤشّر داخل كلمة تبدأ بـ@ أظهرنا قائمة الأعضاء
  // ===== «يكتب الآن» =====
  //
  // إعلانٌ خفيف: نكتب مرّةً كل بضع ثوانٍ لا مع كل حرف، ونمحوه بعد صمتٍ
  // قصير أو عند الإرسال. وكتابته تُبتلع أخطاؤها في الخدمة — مؤشّرٌ
  // تجميلي لا يصحّ أن يُفشل شيئاً.
  DateTime? _typingSentAt;
  Timer? _typingStop;

  void _announceTyping() {
    if (_textC.text.trim().isEmpty) {
      _clearTyping();
      return;
    }
    final now = DateTime.now();
    final last = _typingSentAt;
    if (last == null || now.difference(last).inSeconds >= 4) {
      _typingSentAt = now;
      _chat.setTyping(widget.chatId, true);
    }
    _typingStop?.cancel();
    _typingStop = Timer(const Duration(seconds: 6), _clearTyping);
  }

  void _clearTyping() {
    _typingStop?.cancel();
    _typingStop = null;
    if (_typingSentAt == null) return;
    _typingSentAt = null;
    _chat.setTyping(widget.chatId, false);
  }

  void _onDraftChanged() {
    _announceTyping();
    final r = _room;
    if (r == null || r.type == 'private') return;
    final sel = _textC.selection.baseOffset;
    final text = _textC.text;
    String? q;
    if (sel > 0 && sel <= text.length) {
      final before = text.substring(0, sel);
      final at = before.lastIndexOf('@');
      // لا اقتراحات إن كانت @ في وسط كلمة أو بعدها مسافة
      if (at >= 0 &&
          (at == 0 || before[at - 1] == ' ' || before[at - 1] == '\n')) {
        final frag = before.substring(at + 1);
        if (!frag.contains(' ') && !frag.contains('\n')) q = frag;
      }
    }
    if (q != _mentionQuery) setState(() => _mentionQuery = q);
  }

  void _insertMention(String uid, String name) {
    final sel = _textC.selection.baseOffset;
    final text = _textC.text;
    final before = text.substring(0, sel);
    final at = before.lastIndexOf('@');
    if (at < 0) return;
    final replaced = '${text.substring(0, at)}@$name ${text.substring(sel)}';
    (_draftMentions[name] ??= <String>{}).add(uid);
    _textC.value = TextEditingValue(
      text: replaced,
      selection: TextSelection.collapsed(offset: at + name.length + 2),
    );
    setState(() => _mentionQuery = null);
  }

  /// المُشار إليهم فعلاً: من بقي اسمه في النصّ عند الإرسال
  List<String> _mentionsIn(String text) {
    final out = <String>{};
    _draftMentions.forEach((name, uids) {
      if (text.contains('@$name')) out.addAll(uids);
    });
    return out.toList();
  }

  Future<void> _sendText() async {
    final t = _textC.text.trim();
    if (t.isEmpty) return;
    final mentions = _mentionsIn(t);
    final reply = _replyTo;
    _textC.clear();
    _clearTyping();
    _draftMentions.clear();
    setState(() {
      _replyTo = null;
      _mentionQuery = null;
    });
    await _chat.sendText(widget.chatId, t,
        room: _room, replyTo: reply, mentions: mentions);
  }

  Future<void> _sendImage({ImageSource source = ImageSource.gallery}) async {
    // حدُّ الأبعاد لا الجودةُ وحدها: بلا حدٍّ يُفكّ ترميزُ الصورة بكامل
    // دقّتها في الذاكرة قبل ضغطها — وكاميرا هاتفٍ حديثة تعطي خمسين
    // ميغابكسل، أي مئتا ميغابايت في الذاكرة لصورةٍ واحدة. وبالحدّ
    // تُفكّ مصغَّرةً من أوّلها. ولا يضرّ العرضَ: ١٩٢٠ فوق دقّة أيّ شاشة
    // تُعرَض عليها الرسالة
    final picked = await ImagePicker().pickImage(
      source: source,
      imageQuality: 70,
      maxWidth: 1920,
      maxHeight: 1920,
    );
    if (picked == null) return;
    // الردّ يشمل الصورة والصوت أيضاً — كان يُهمَل فيهما فيبقى شريط الردّ
    // معلّقاً ويُرسَل المرفق بلا صلة بما رُدّ عليه
    final reply = _takeReply();
    try {
      await _chat.sendImage(widget.chatId, File(picked.path),
          room: _room, replyTo: reply);
    } catch (e) {
      // بلا هذا يسقط الرفع صامتاً: تُختار الصورة فلا تصل ولا يُقال لِمَ
      if (mounted) {
        showAppSnackBar(context, 'تعذّر إرسال الصورة — $e', isError: true);
      }
    }
  }

  /// إرسال مقطع فيديو — مصوَّراً بالكاميرا أو مختاراً من المعرض.
  ///
  /// maxDuration تعمل عند التصوير المباشر لا عند الاختيار من المعرض —
  /// فلا يُعتمد عليها وحدها، والحارس الحقيقي فحصُ الحجم في `_upload`.
  /// ولذلك يذكر نصّ الزرّ الحجم لا المدّة: وعدٌ يُوفى.
  ///
  /// وعند التصوير نقصرها على نصف دقيقة: الكاميرا تصوّر بدقّةٍ عالية،
  /// فدقيقةٌ كاملة تتجاوز حدّ التسعة ميغابايت فيضيع تعب التصوير كلّه.
  Future<void> _sendVideo({ImageSource source = ImageSource.gallery}) async {
    final picked = await ImagePicker().pickVideo(
      source: source,
      maxDuration: Duration(
          seconds: source == ImageSource.camera ? 30 : 60),
    );
    if (picked == null) return;
    final reply = _takeReply();
    if (!mounted) return;
    // الرفع يمضي وقتاً محسوساً بخلاف الصورة، فلا يُترك بلا إشارة
    showAppSnackBar(context, 'يُرفع المقطع…');
    try {
      await _chat.sendVideo(widget.chatId, File(picked.path),
          room: _room, replyTo: reply);
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر إرسال الفيديو — $e', isError: true);
      }
    }
  }

  /// محادثة خاصة مع صاحب الرسالة — بالضغط على اسمه في المجموعة
  Future<void> _openPrivateWith(String uid, String name) async {
    if (uid.isEmpty || uid == _chat.myUid) return;
    // نحن في محادثته الخاصة أصلاً — فلا نفتح فوقها نسخةً منها
    if ((_room?.type ?? '') == 'private') return;
    try {
      final id = await _chat.openPrivate(uid, name);
      if (!mounted) return;
      context.push('/chat/$id');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر فتح المحادثة: $e', isError: true);
      }
    }
  }

  /// يأخذ الرسالة المردود عليها ويُغلق شريط الردّ (استعمال واحد لكل ردّ)
  ChatMessage? _takeReply() {
    final reply = _replyTo;
    if (reply != null && mounted) setState(() => _replyTo = null);
    return reply;
  }

  /// إنشاء استفتاء: سؤال وحتى ستة خيارات
  Future<void> _sendPoll() async {
    final questionC = TextEditingController();
    final optionCs = [TextEditingController(), TextEditingController()];
    var multi = false;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('استفتاء'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: questionC,
                  autofocus: true,
                  decoration: const InputDecoration(labelText: 'السؤال'),
                ),
                const SizedBox(height: 8),
                ...List.generate(
                  optionCs.length,
                  (i) => Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: TextField(
                      controller: optionCs[i],
                      decoration:
                          InputDecoration(labelText: 'الخيار ${i + 1}'),
                    ),
                  ),
                ),
                if (optionCs.length < 6)
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: TextButton.icon(
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('خيار آخر'),
                      onPressed: () =>
                          setDialog(() => optionCs.add(TextEditingController())),
                    ),
                  ),
                // سؤالٌ قد يحتمل أكثر من جواب: «أيّ الأيام تناسبك؟»
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: const Text('اختيار متعدد',
                      style: TextStyle(fontSize: 14)),
                  subtitle: const Text('يختار العضو أكثر من خيار',
                      style: TextStyle(fontSize: 11)),
                  value: multi,
                  onChanged: (v) => setDialog(() => multi = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('إرسال')),
          ],
        ),
      ),
    );

    // الحقول تُنشأ لكل استفتاء، فنتخلّص منها في الحالين — أُرسل أم أُلغي
    try {
      if (ok != true) return;
      await _chat.sendPoll(
        widget.chatId,
        questionC.text,
        optionCs.map((c) => c.text).toList(),
        room: _room,
        replyTo: _takeReply(),
        multi: multi,
      );
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, '$e'.replaceFirst('Exception: ', ''),
            isError: true);
      }
    } finally {
      questionC.dispose();
      for (final c in optionCs) {
        c.dispose();
      }
    }
  }

  void _attachMenu() {
    showAppSheet(
      context,
      scrollable: false,
      // القائمة صارت ستّة بنودٍ بعد التصوير المباشر، والورقة المعتادة
      // تُقصَر على تسعة أسداس الشاشة فتُقتطع — فنطلقها ونجعلها تُمرَّر
      builder: (_) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // التصوير المباشر أولاً: هو المقصود أكثر في المحادثة، وكان
              // لا سبيل إليه إلا بمغادرة التطبيق إلى الكاميرا ثم العودة
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('الكاميرا'),
                subtitle: const Text('التقط صورةً الآن',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _sendImage(source: ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.videocam_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('تصوير فيديو'),
                subtitle: const Text('سجّل مقطعاً الآن (حتى ٣٠ ثانية)',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _sendVideo(source: ImageSource.camera);
                },
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.image_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('صورة'),
                subtitle: const Text('من المعرض',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _sendImage();
                },
              ),
              ListTile(
                leading: const Icon(Icons.video_library_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('فيديو'),
                subtitle: const Text('من المعرض — مقطع قصير (حتى ٩ م.ب)',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _sendVideo();
                },
              ),
              ListTile(
                leading: const Icon(Icons.emoji_emotions_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('ملصق'),
                subtitle: const Text('لوحتك — واستورد ملصقاتك من الجهاز',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _stickerSheet();
                },
              ),
              ListTile(
                leading: const Icon(Icons.poll_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('استفتاء'),
                subtitle: const Text('سؤال بخيارات يصوّت عليها الأعضاء',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _sendPoll();
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// اختيار خلفية المحادثات — تخصّ الجهاز وتسري على كل المحادثات
  Future<void> _backgroundSheet() async {
    final settings = context.read<SettingsProvider>();
    await showAppSheet(
      context,
      builder: (sheetCtx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(12),
              child: Text('خلفية المحادثات',
                  style:
                      TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            RadioListTile<String>(
              value: 'pattern',
              groupValue: settings.chatBackgroundIsImage
                  ? 'image'
                  : settings.chatBackground,
              title: const Text('نقوش إسلامية'),
              onChanged: (_) {
                Navigator.pop(sheetCtx);
                settings.setChatBackground('pattern');
              },
            ),
            RadioListTile<String>(
              value: 'plain',
              groupValue: settings.chatBackgroundIsImage
                  ? 'image'
                  : settings.chatBackground,
              title: const Text('سادة'),
              onChanged: (_) {
                Navigator.pop(sheetCtx);
                settings.setChatBackground('plain');
              },
            ),
            ListTile(
              leading: const Icon(Icons.image_outlined,
                  color: AppTheme.primaryColor),
              title: const Text('صورة من جهازي'),
              trailing: settings.chatBackgroundIsImage
                  ? const Icon(Icons.check_circle,
                      color: AppTheme.primaryColor)
                  : null,
              onTap: () async {
                Navigator.pop(sheetCtx);
                // خلفيةٌ تُرسَم خلف كل رسالة: تبقى في الذاكرة ما دامت
                // الشاشةُ مفتوحة، فحدُّها آكدُ من حدّ صورةٍ تمرّ
                final picked = await ImagePicker().pickImage(
                  source: ImageSource.gallery,
                  imageQuality: 70,
                  maxWidth: 1440,
                  maxHeight: 2560,
                );
                if (picked == null) return;
                await settings.setChatBackground(picked.path);
              },
            ),
          ],
        ),
      ),
    );
  }

  /// لوحة الملصقات: ما استورده المستخدم، وزرّ لاستيراد المزيد.
  ///
  /// ملصقات واتساب لا تُقرأ من داخله (ملفاته في تخزينه الخاص، والنظام
  /// يمنع تطبيقاً من قراءة ملفات آخر)، فالطريق أن يحفظها المستخدم من
  /// واتساب إلى صوره ثم يستوردها هنا مرّة واحدة.
  Future<void> _stickerSheet() async {
    var stickers = await StickerService.instance.list();
    // لوحةٌ فارغة تفتح على الجاهزة: من لم يستورد شيئاً لا يُستقبل بفراغ
    var presetsTab = stickers.isEmpty;
    if (!mounted) return;

    await showAppSheet(
      context,
      scrollable: false,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          Future<void> importInto(
              Future<StickerImportResult> Function() run) async {
            final res = await run();
            final list = await StickerService.instance.list();
            // قد تُغلق اللوحة أثناء الاختيار — لا نُحدّث ما زال
            if (!ctx.mounted) return;
            stickers = list;
            setSheet(() {});
            if (!res.isEmpty) {
              showAppSnackBar(ctx, res.message, isError: res.added == 0);
            }
          }

          return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text('الملصقات',
                          style: TextStyle(
                              fontSize: 16, fontWeight: FontWeight.bold)),
                    ),
                    // ملصقات واتساب ملفات لا صور معرض: المنتقي الأول
                    // يفتح على الملفات، والثاني للصور المحفوظة
                    if (!presetsTab)
                      TextButton.icon(
                        icon: const Icon(Icons.folder_open, size: 20),
                        label: const Text('من الملفات'),
                        onPressed: () => importInto(
                            () => StickerService.instance.importFromFiles()),
                      ),
                    if (!presetsTab)
                      IconButton(
                        tooltip: 'من الصور',
                        icon: const Icon(Icons.add_photo_alternate_outlined,
                            size: 20),
                        onPressed: () => importInto(
                            () => StickerService.instance.importFromGallery()),
                      ),
                  ],
                ),
                // الجاهزة أوّلاً لمن لا لوحة له، ولوحتُه لمن ملأها
                SegmentedButton<bool>(
                  showSelectedIcon: false,
                  segments: const [
                    ButtonSegment(value: true, label: Text('جاهزة')),
                    ButtonSegment(value: false, label: Text('لوحتي')),
                  ],
                  selected: {presetsTab},
                  onSelectionChanged: (s) =>
                      setSheet(() => presetsTab = s.first),
                ),
                if (presetsTab)
                  Flexible(
                    child: GridView.builder(
                      shrinkWrap: true,
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 3,
                        mainAxisSpacing: 8,
                        crossAxisSpacing: 8,
                      ),
                      itemCount: QuranStickerService.presets.length,
                      itemBuilder: (context, i) {
                        final preset = QuranStickerService.presets[i];
                        return InkWell(
                          onTap: () async {
                            Navigator.pop(sheetCtx);
                            await _sendPreset(preset);
                          },
                          child: _PresetStickerTile(sticker: preset),
                        );
                      },
                    ),
                  )
                else if (stickers.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text(
                      'لا ملصقات بعد.\n\n'
                      'ملصقات واتساب لا تُحفظ من داخله (لا زرّ حفظ لها)،\n'
                      'لكن ملفاتها على جهازك. اضغط «من الملفات» ثم:\n'
                      'Android ← media ← com.whatsapp ← WhatsApp ← Media\n'
                      '← WhatsApp Stickers (أو WhatsApp Animated Stickers)\n'
                      'واختر ما تريد — يمكنك اختيار عدة ملصقات معاً.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12.5, height: 1.7),
                    ),
                  )
                else
                  Flexible(
                    child: GridView.builder(
                      shrinkWrap: true,
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 4,
                        mainAxisSpacing: 8,
                        crossAxisSpacing: 8,
                      ),
                      itemCount: stickers.length,
                      itemBuilder: (context, i) {
                        final f = stickers[i];
                        return InkWell(
                          onTap: () {
                            Navigator.pop(sheetCtx);
                            _sendSticker(f);
                          },
                          onLongPress: () async {
                            // حذف نهائي لملفٍ استورده المستخدم بنفسه —
                            // يُستأذَن فيه ولا يمضي بضغطة عابرة
                            final ok = await showConfirmDialog(
                              ctx,
                              title: 'حذف الملصق',
                              message: 'سيُحذف من لوحتك، ويلزمك استيراده '
                                  'من جديد إن أردته.',
                              confirmText: 'حذف',
                              isDestructive: true,
                            );
                            if (!ok) return;
                            await StickerService.instance.remove(f);
                            final list = await StickerService.instance.list();
                            if (!ctx.mounted) return;
                            stickers = list;
                            setSheet(() {});
                          },
                          child: Image.file(f,
                              fit: BoxFit.contain,
                              errorBuilder: (_, __, ___) =>
                                  const Icon(Icons.broken_image)),
                        );
                      },
                    ),
                  ),
                if (!presetsTab && stickers.isNotEmpty)
                  const Padding(
                    padding: EdgeInsets.only(top: 4),
                    child: Text('اضغط مطولاً على الملصق لحذفه من لوحتك',
                        style: TextStyle(fontSize: 11, color: Colors.grey)),
                  ),
              ],
            ),
          ),
        );
        },
      ),
    );
  }

  /// ملصقٌ جاهز: يُرسم صورةً عند أول إرسال ثم يُعاد استعمال ملفه
  Future<void> _sendPreset(QuranSticker preset) async {
    try {
      final file = await QuranStickerService.instance.fileFor(preset);
      await _sendSticker(file);
    } catch (_) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر تجهيز الملصق', isError: true);
      }
    }
  }

  Future<void> _sendSticker(File file) async {
    try {
      await _chat.sendSticker(widget.chatId, file,
          room: _room, replyTo: _takeReply());
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر إرسال الملصق — $e', isError: true);
      }
    }
  }

  /// تسجيل/إيقاف ملاحظة صوتية.
  /// كل المسار محاط بمعالجة أخطاء: رفض الإذن أو تعذّر الوصول للميكروفون
  /// يجب أن يُظهر رسالة لا أن يُسقط التطبيق.
  /// إلغاء التسجيل الجاري: يُوقَف الميكروفون ويُتلف الملف ولا يُرسل شيء.
  ///
  /// كان لا سبيل إلى التراجع: من بدأ التسجيل ثم عدل عنه لزمه أن يُرسله
  /// ثم يحذفه — فيراه الآخرون قبل الحذف، وقد يكون سقط لسانه أو ضجّ
  /// حوله ضجيج.
  /// **رفعُ ما عُلّق بالتسجيل**: العدّادُ ومراقبةُ الصوت والقِيَم.
  ///
  /// ويُدعى من الإرسال ومن الإلغاء ومن التخلّص جميعاً — فمؤقّتٌ يبقى
  /// يدقّ بعد أن يُغلَق الباب يستدعي `setState` على شاشةٍ ذهبت.
  void _stopRecMonitors() {
    _recTicker?.cancel();
    _recTicker = null;
    _ampSub?.cancel();
    _ampSub = null;
  }

  Future<void> _cancelRecord() async {
    _stopRecMonitors();
    _recLevels.clear();
    try {
      final path = await _rec.stop();
      if (path != null) {
        // لا نترك الملف في مجلّد المؤقّت يشغل مساحة الجهاز
        try {
          final f = File(path);
          if (await f.exists()) await f.delete();
        } catch (_) {}
      }
    } catch (_) {
      // فشل الإيقاف لا يمنع رفع حالة التسجيل عن الواجهة
    }
    if (!mounted) return;
    setState(() => _recording = false);
    showAppSnackBar(context, 'أُلغي التسجيل');
  }

  Future<void> _toggleRecord() async {
    if (_recording) {
      // والقِيَمُ تُلخَّص قبل الإيقاف: `stop` يُنهي البثَّ فلا يصل بعده شيء
      final wave = summariseWave(List<double>.from(_recLevels));
      _stopRecMonitors();
      try {
        final path = await _rec.stop();
        if (mounted) setState(() => _recording = false);
        if (path != null) {
          final dur = DateTime.now().millisecondsSinceEpoch - _recStartMs;
          await _chat.sendVoice(widget.chatId, File(path), dur,
              room: _room, replyTo: _takeReply(), waveform: wave);
        }
      } catch (e) {
        if (mounted) {
          setState(() => _recording = false);
          // خطأ الرفع يحمل سببه وحلّه، وخطأ التسجيل نفسه لا يحملهما
          showAppSnackBar(
              context,
              e is ChatMediaException
                  ? 'تعذّر إرسال الملاحظة — $e'
                  : 'تعذّر إنهاء التسجيل',
              isError: true);
        }
      }
      return;
    }

    try {
      final granted = await _rec.hasPermission();
      if (!granted) {
        if (mounted) {
          showAppSnackBar(
            context,
            'يلزم إذن الميكروفون — فعّله من إعدادات الجهاز',
            isError: true,
          );
        }
        return;
      }

      final dir = await getTemporaryDirectory();
      final path =
          '${dir.path}/voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
      await _rec.start(const RecordConfig(), path: path);
      if (!mounted) return;
      _recLevels.clear();
      _recWave.value = const [];
      _recElapsed.value = Duration.zero;
      setState(() {
        _recording = true;
        _recStartMs = DateTime.now().millisecondsSinceEpoch;
      });

      // المدّةُ تُدفَع كلَّ نصف ثانية: الثانيةُ الكاملة تبدو متقطّعةً في
      // العين، وما دونها يُتعب الرسمَ بلا فائدة
      _recTicker = Timer.periodic(const Duration(milliseconds: 500), (_) {
        if (!mounted || !_recording) return;
        _recElapsed.value = Duration(
            milliseconds: DateTime.now().millisecondsSinceEpoch - _recStartMs);
      });

      // وأعمدةُ الصوت تُلتقَط وهو يسجّل — والمسجِّلُ يُعطيها مجّاناً،
      // واشتقاقُها من الملفّ بعدُ يقتضي فكَّ ترميزه في الهاتف
      _ampSub = _rec
          .onAmplitudeChanged(const Duration(milliseconds: 120))
          .listen((amp) {
        if (!mounted || !_recording) return;
        _recLevels.add(waveLevelOf(amp.current));
        // وما زاد على الحدّ يُطوى إلى نصفه: تسجيلٌ نُسي في جيبٍ يبلغ
        // عشراتِ الآلاف من القيم، وهذا السطرُ يمسحها كلَّها في كلّ
        // نبضة — فيثقل العملُ كلّما طال. والطيُّ يُبقي الموجةَ من أوّل
        // التسجيل إلى آخره ولا يُقَصّ منها صدرُها
        if (_recLevels.length >= kMaxWaveSamples) foldWave(_recLevels);
        _recWave.value = summariseWave(_recLevels, bars: 28);
      }, onError: (_) {
        // منصّةٌ لا تُعطي القِيَم: تُسجَّل الملاحظةُ بلا موجة، وتُرسَم
        // مستويةً — ولا يُقطَع التسجيل لأجل زينة
      });
    } catch (e) {
      if (mounted) {
        _stopRecMonitors();
        setState(() => _recording = false);
        showAppSnackBar(context, 'تعذّر بدء التسجيل الصوتي', isError: true);
      }
    }
  }

  Future<void> _react(ChatMessage m, String emoji) => _guard(
      () => _chat.toggleReaction(widget.chatId, m.id, emoji),
      'تعذّر التفاعل');

  /// بقيّة الرموز — مبوَّبةً كي يُهتدى إلى المطلوب بلا تقليبٍ طويل.
  ///
  /// شبكةٌ من نصوصٍ لا حزمةُ منتقي رموز: الرموز تُرسَم بخطّ النظام على
  /// الجهازين، فلا تُثقَّل الحزمةُ بمكتبةٍ تحمل صورها معها.
  void _emojiPicker(ChatMessage m) {
    const groups = <String, List<String>>{
      'وجوه': [
        '😀', '😁', '😂', '🤣', '😊', '😇', '🙂', '😉',
        '😍', '🥰', '😘', '😋', '🤗', '🤔', '🤭', '🤫',
        '😐', '😌', '😔', '😢', '😭', '😤', '😳', '🥺',
        '😱', '😴', '🤒', '🤕', '🤯', '😎', '🥳', '😅',
      ],
      'إيماءات': [
        '👍', '👎', '👌', '✌️', '🤝', '👏', '🙌', '🤲',
        '🙏', '💪', '☝️', '✋', '🤚', '👋', '✍️', '🫶',
      ],
      'قلوب ورموز': [
        '❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '💔',
        '💯', '✅', '❌', '❗', '❓', '🔥', '⭐', '🌟',
        '✨', '🎉', '🎊', '🏆', '🥇', '🎁', '📌', '💡',
      ],
      // بلا ما تكرّر في الأبواب أعلاه: الرمز المكرَّر يوهم أنه غيرُه
      'دينيّة': [
        '📿', '🕌', '🕋', '📖', '🌙', '☪️',
      ],
    };
    showAppSheet(
      context,
      scrollable: false,
      builder: (_) => SafeArea(
        child: SizedBox(
          // نصف الشاشة: تكفي لعرض بابٍ كاملٍ بلا أن تحجب المحادثة كلّها
          height: MediaQuery.of(context).size.height * 0.5,
          child: Column(
            children: [
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text('اختر تفاعلاً',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const Divider(height: 1),
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 16),
                  children: [
                    for (final g in groups.entries) ...[
                      Padding(
                        padding: const EdgeInsets.only(top: 8, bottom: 6),
                        child: Text(g.key,
                            style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: Colors.grey[600])),
                      ),
                      Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        children: g.value
                            .map((e) => InkWell(
                                  onTap: () {
                                    Navigator.pop(context);
                                    _react(m, e);
                                  },
                                  child: Text(e,
                                      style: const TextStyle(fontSize: 28)),
                                ))
                            .toList(),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _messageActions(ChatMessage m) {
    const emojis = ['👍', '❤️', '🤲', '🌟', '😂', '📿'];
    final mine = m.senderId == _chat.myUid;
    // نصّ الاستفتاء سؤاله وخياراته — لا نصّ الرسالة (وهو فارغ فيه)
    final copyable = m.isPoll
        ? [m.pollQuestion ?? '', ...m.pollOptions].join('\n').trim()
        : m.text.trim();
    final links = extractLinks(copyable);
    showAppSheet(
      context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // صف التفاعلات السريعة
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 14,
                children: emojis
                    .map((e) => InkWell(
                          onTap: () {
                            Navigator.pop(context);
                            _react(m, e);
                          },
                          child: Text(e, style: const TextStyle(fontSize: 30)),
                        ))
                    .toList()
                  // «+» يفتح بقيّة الرموز: ستّةٌ لا تكفي، ومن أراد 😂
                  // لم يجد إليه سبيلاً
                  ..add(InkWell(
                    onTap: () {
                      Navigator.pop(context);
                      _emojiPicker(m);
                    },
                    child: Container(
                      width: 38,
                      height: 38,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: Theme.of(context).dividerColor.withOpacity(0.4),
                      ),
                      child: const Icon(Icons.add, size: 22),
                    ),
                  )),
              ),
            ),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.reply_outlined),
              title: const Text('ردّ'),
              onTap: () {
                Navigator.pop(context);
                setState(() => _replyTo = m);
              },
            ),
            // من رآها ومن لم يرها بعد — لصاحب الرسالة في المجموعات
            if (mine && (_room?.type ?? '') != 'private')
              ListTile(
                leading: const Icon(Icons.info_outline,
                    color: AppTheme.primaryColor),
                title: const Text('معلومات'),
                subtitle: const Text('من رأى الرسالة ومن لم يرها',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _messageInfo(m);
                },
              ),
            // ملصق وصلك: تحتفظ به في لوحتك فترسله متى شئت — وكان
            // يُعرض ولا سبيل إلى إعادة استعماله
            if (m.type == 'sticker')
              ListTile(
                leading: const Icon(Icons.emoji_emotions_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('إضافة إلى ملصقاتي'),
                onTap: () {
                  Navigator.pop(context);
                  _saveSticker(m);
                },
              ),
            // نسخ النصّ: لم يكن ممكناً أصلاً، فمن أراد رابطاً أو رقماً
            // في رسالة اضطرّ إلى كتابته بيده
            if (copyable.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.copy_outlined),
                title: const Text('نسخ النصّ'),
                onTap: () {
                  Navigator.pop(context);
                  _copy(copyable, 'تم نسخ النصّ');
                },
              ),
            for (final link in links) ...[
              ListTile(
                leading: const Icon(Icons.open_in_new,
                    color: AppTheme.primaryColor),
                title: Text(link,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13)),
                subtitle: const Text('فتح الرابط',
                    style: TextStyle(fontSize: 11)),
                trailing: IconButton(
                  icon: const Icon(Icons.copy_outlined, size: 20),
                  tooltip: 'نسخ الرابط',
                  onPressed: () {
                    Navigator.pop(context);
                    _copy(link, 'تم نسخ الرابط');
                  },
                ),
                onTap: () {
                  Navigator.pop(context);
                  openLink(context, link);
                },
              ),
            ],
            if (mine && m.type == 'text')
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: const Text('تعديل'),
                onTap: () {
                  Navigator.pop(context);
                  _editMessage(m);
                },
              ),
            // الاستفتاء لا يُحوَّل: أصواته معلَّقة برسالته
            if (m.type != 'poll')
              ListTile(
                leading: const Icon(Icons.forward_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('تحويل'),
                subtitle: const Text('إلى محادثة أو مجموعة أخرى',
                    style: TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _forwardMessage(m);
                },
              ),
            if (mine || _canDeleteOthers)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title: Text(mine ? 'حذف' : 'حذف رسالة العضو',
                    style: const TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(context);
                  _deleteMessage(m, mine);
                },
              ),
            // الإبلاغ والحظر لكل عضو، لا للمشرف وحده: قد يكون المسيء
            // هو من يُفترض أن يُشكى إليه.
            if (!mine) ...[
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.flag_outlined, color: Colors.orange),
                title: const Text('إبلاغ عن الرسالة',
                    style: TextStyle(color: Colors.orange)),
                onTap: () {
                  Navigator.pop(context);
                  _reportMessage(m);
                },
              ),
              ListTile(
                leading: const Icon(Icons.block, color: Colors.red),
                title: Text('حظر ${m.senderName}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(context);
                  _blockSender(m);
                },
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// تنفيذ عملية قد ترفضها القواعد (المكتوم يتفاعل أو يصوّت مثلاً) مع
  /// إظهار السبب — كان الرفض يمرّ صامتاً فيبدو الزرّ معطوباً
  Future<void> _guard(Future<void> Function() action, String failure) async {
    try {
      await action();
    } catch (e) {
      if (!mounted) return;
      final muted = _room?.mutedMembers.contains(_chat.myUid) ?? false;
      showAppSnackBar(
          context, muted ? 'تم كتمك في هذه المحادثة' : '$failure: $e',
          isError: true);
    }
  }

  /// حفظ ملصق من محادثة إلى لوحة المستخدم
  Future<void> _saveSticker(ChatMessage m) async {
    final message =
        await StickerService.instance.saveFromUrl(m.mediaUrl ?? '');
    if (!mounted) return;
    showAppSnackBar(context, message,
        isError: !message.startsWith('أُضيف') &&
            !message.startsWith('الملصق في لوحتك'));
  }

  Future<void> _copy(String text, String done) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) showAppSnackBar(context, done);
  }

  /// القفز إلى رسالةٍ بمعرّفها وإبرازها لحظةً.
  ///
  /// الفقاعات المعروضة وحدها تملك سياقاً، وما خرج عن الشاشة لا مفتاح
  /// له يُقاس. فإن لم تكن معروضة قرّبنا القائمة إليها بنسبة موضعها ثم
  /// أعدنا المحاولة بعد إطار — عندها تكون قد بُنيت.
  Future<void> _jumpToMessage(String id) async {
    var index = _visibleIds.indexOf(id);

    // بحثٌ مفتوح يُخفي ما لا يطابقه، فقد تكون الأصلية موجودةً ومُصفّاة.
    // نرفع التصفية ونعيد الكرّة بدل أن نقول «لم تعد معروضة» وهي معروضة.
    if (index < 0 && _query.isNotEmpty) {
      // حقل البحث بلا متحكّم: إغلاقه يتلفه بنصّه
      setState(() {
        _query = '';
        _searching = false;
      });
      await Future<void>.delayed(const Duration(milliseconds: 60));
      if (!mounted) return;
      index = _visibleIds.indexOf(id);
    }

    if (index < 0) {
      // أقدم من المئتين المحمَّلة، أو حُذفت
      showAppSnackBar(context, 'الرسالة الأصلية لم تعد معروضة');
      return;
    }

    Future<bool> tryShow() async {
      final ctx = _msgKeys[id]?.currentContext;
      if (ctx == null) return false;
      await Scrollable.ensureVisible(
        ctx,
        alignment: 0.4,
        duration: const Duration(milliseconds: 350),
        curve: Curves.easeInOut,
      );
      return true;
    }

    // التقدير خطّيّ والفقاعات متفاوتة الارتفاع (نصّ وصورة وصوت)، فقد
    // تقع القفزة بعيداً. نكرّرها مقدّرين من جديد في كل مرّة: كلّما
    // اقتربنا صحّ التقدير.
    var shown = await tryShow();
    for (var attempt = 0; attempt < 4 && !shown; attempt++) {
      if (!mounted || !_listController.hasClients) return;
      // القائمة معكوسة: الفهرس صفرٌ في الأسفل، فالإزاحة تُقاس من هناك
      final max = _listController.position.maxScrollExtent;
      final ratio = _visibleIds.isEmpty ? 0.0 : index / _visibleIds.length;
      _listController.jumpTo((max * ratio).clamp(0.0, max));
      await Future<void>.delayed(const Duration(milliseconds: 80));
      if (!mounted) return;
      shown = await tryShow();
    }
    if (!mounted) return;
    if (!shown) {
      // لا نبتلع الكبسة صامتة: يُقال إن الوصول تعذّر
      showAppSnackBar(context, 'تعذّر الوصول إلى الرسالة الأصلية');
      return;
    }

    setState(() => _highlightId = id);
    _highlightTimer?.cancel();
    _highlightTimer = Timer(const Duration(milliseconds: 1600), () {
      if (mounted) setState(() => _highlightId = null);
    });
  }

  /// تحويل رسالة إلى محادثة أخرى: يختار الوجهة من محادثاته، مع بحثٍ
  /// لأن المحادثات تكثر.
  Future<void> _forwardMessage(ChatMessage m) async {
    final rooms = await _chat.myRoomsStream().first;
    if (!mounted) return;

    // لا نعرض إلا ما يستطيع الكتابة فيه: غرفةٌ للقراءة فقط أو مكتومٌ
    // فيها ترفضها قواعد Firestore، فلو عُرضت لاختارها ثم جاءه خطأ
    // صلاحيات لا يفهم منه شيئاً.
    final me = _chat.myUid ?? '';
    final targets = rooms.where((r) {
      if (r.id == widget.chatId) return false;
      if (r.mutedMembers.contains(me)) return false;
      if (r.readOnly && !_chat.canModerate(r) && !r.admins.contains(me)) {
        return false;
      }
      return true;
    }).toList();

    if (targets.isEmpty) {
      showAppSnackBar(context, 'لا توجد محادثة أخرى تستطيع التحويل إليها');
      return;
    }

    var query = '';
    final chosen = await showAppSheet<ChatRoom>(
      context,
      scrollable: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final shown = query.isEmpty
              ? targets
              : targets
                  .where((r) => r
                      .displayName(_chat.myUid ?? '')
                      .toLowerCase()
                      .contains(query.toLowerCase()))
                  .toList();
          return SafeArea(
            child: Padding(
              padding: EdgeInsets.only(
                  bottom: MediaQuery.of(ctx).viewInsets.bottom),
              child: SizedBox(
                height: MediaQuery.of(ctx).size.height * 0.7,
                child: Column(
                  children: [
                    const Padding(
                      padding: EdgeInsets.all(14),
                      child: Text('تحويل إلى',
                          style: TextStyle(
                              fontSize: 16, fontWeight: FontWeight.bold)),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: TextField(
                        autofocus: false,
                        decoration: const InputDecoration(
                          hintText: 'ابحث عن محادثة',
                          prefixIcon: Icon(Icons.search),
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                        onChanged: (v) => setSheet(() => query = v),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: shown.isEmpty
                          ? const Center(child: Text('لا نتائج'))
                          : ListView.builder(
                              itemCount: shown.length,
                              itemBuilder: (_, i) {
                                final r = shown[i];
                                return ListTile(
                                  leading: Icon(
                                    r.type == 'private'
                                        ? Icons.person_outline
                                        : Icons.groups_outlined,
                                    color: AppTheme.primaryColor,
                                  ),
                                  title: Text(r.displayName(_chat.myUid ?? ''),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis),
                                  onTap: () => Navigator.pop(ctx, r),
                                );
                              },
                            ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
    if (chosen == null || !mounted) return;

    try {
      await _chat.forwardMessage(m, chosen.id, room: chosen);
      if (mounted) {
        showAppSnackBar(
            context, 'حُوّلت إلى ${chosen.displayName(_chat.myUid ?? '')}');
      }
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر التحويل: $e', isError: true);
      }
    }
  }

  /// أسباب البلاغ كما تشترط المتاجر أن تُعرض: سببٌ مختار لا نصٌّ حرّ،
  /// كي تُفرز البلاغات وتُقاس.
  static const Map<String, String> _reportReasons = {
    'harassment': 'مضايقة أو إساءة',
    'sexual': 'محتوى جنسي',
    'violence': 'عنف أو تهديد',
    'spam': 'إزعاج أو إعلانات',
    'other': 'سبب آخر',
  };

  /// إبلاغ عن رسالة: يختار السبب ثم يُرسل إلى إدارة الدار.
  Future<void> _reportMessage(ChatMessage m) async {
    final reason = await showAppSheet<String>(
      context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('ما سبب البلاغ؟',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            for (final e in _reportReasons.entries)
              ListTile(
                title: Text(e.value),
                onTap: () => Navigator.pop(ctx, e.key),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (reason == null || !mounted) return;

    // «سبب آخر» وحده لا يقول شيئاً للمشرف — نسأل عنه
    String? note;
    if (reason == 'other') {
      final controller = TextEditingController();
      note = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('ما الذي تريد الإبلاغ عنه؟'),
          content: TextField(
            controller: controller,
            autofocus: true,
            maxLines: 3,
            maxLength: 300,
            decoration: const InputDecoration(
              hintText: 'اشرح باختصار',
              border: OutlineInputBorder(),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, controller.text.trim()),
              child: const Text('إرسال'),
            ),
          ],
        ),
      );
      if (note == null || !mounted) return; // ألغى
    }

    try {
      final message = await _chat.reportMessage(
        chatId: widget.chatId,
        message: m,
        reason: reason,
        note: note,
      );
      if (mounted) showAppSnackBar(context, message);
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر إرسال البلاغ: $e', isError: true);
      }
    }
  }

  /// حظر مُرسِل رسالة: لا تصلك رسائله ولا إشعاراته بعدها.
  Future<void> _blockSender(ChatMessage m) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'حظر ${m.senderName}',
      message: 'لن تظهر لك رسائله ولن تصلك إشعاراته. '
          'يمكنك رفع الحظر من «حسابي ← المحظورون».',
      confirmText: 'حظر',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    try {
      await _chat.blockUser(m.senderId);
      if (!mounted) return;
      setState(() {}); // تختفي رسائله من القائمة فوراً
      showAppSnackBar(context, 'حُظر ${m.senderName}');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحظر: $e', isError: true);
    }
  }

  /// حذف رسالة. حذف رسالة عضوٍ آخر يُستأذَن فيه: يمحوها عن الجميع بلا رجعة.
  Future<void> _deleteMessage(ChatMessage m, bool mine) async {
    if (!mine) {
      final confirmed = await showConfirmDialog(
        context,
        title: 'حذف رسالة عضو',
        message: 'ستُحذف رسالة ${m.senderName} من المجموعة لجميع الأعضاء '
            'ولا يمكن التراجع.',
        confirmText: 'حذف',
        isDestructive: true,
      );
      if (!confirmed) return;
    }
    try {
      await _chat.deleteMessage(widget.chatId, m.id);
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر الحذف: $e', isError: true);
      }
    }
  }

  /// من صوّت في الاستفتاء ولأيّ خيار.
  ///
  /// العدد وحده لا يكفي الشيخ: يريد أن يعرف من أجاب ومن لم يجب بعد.
  /// من رأى الرسالة ومن لم يرها بعد.
  ///
  /// «قرأها» لا «وصلت»: التطبيق يسجّل القراءة ولا يسجّل التسليم، فلا
  /// نزعم علماً ليس عندنا. ومن فتح المحادثة بعد الرسالة يُحسب قارئاً.
  void _messageInfo(ChatMessage m) {
    final room = _room;
    if (room == null) return;
    final names = room.memberNames;

    // إيصال الرسالة نفسها يحمل آخر عشرين غير مقروءة؛ ومن فتح المحادثة
    // بعدها فقد رآها ولو لم يُسجَّل اسمه فيها — فنجمع الدليلين
    final seen = <String>{...m.readBy};
    final at = m.createdAt;
    if (at != null) {
      for (final uid in room.lastReadAt.keys) {
        final t = room.lastReadAtOf(uid);
        if (t != null && !t.isBefore(at)) seen.add(uid);
      }
    }

    final others = room.members.where((u) => u != m.senderId).toList();
    final read = others.where(seen.contains).toList();
    final unread = others.where((u) => !seen.contains(u)).toList();

    Widget group(String title, IconData icon, Color color, List<String> uids) {
      if (uids.isEmpty) return const SizedBox.shrink();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            color: color.withValues(alpha: 0.10),
            child: Row(
              children: [
                Icon(icon, size: 16, color: color),
                const SizedBox(width: 6),
                Text('$title — ${uids.length}',
                    style: TextStyle(
                        fontWeight: FontWeight.bold, color: color)),
              ],
            ),
          ),
          ...uids.map((uid) => ListTile(
                dense: true,
                leading: AppAvatar(
                  name: names[uid] ?? '',
                  imageData: _chat.avatarOf(uid),
                  radius: 16,
                ),
                title: Text(names[uid] ?? 'عضو'),
              )),
        ],
      );
    }

    showAppSheet(
      context,
      scrollable: false,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.only(bottom: 12),
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('معلومات الرسالة',
                  textAlign: TextAlign.center,
                  style:
                      TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            group('قرأها', Icons.done_all, Colors.lightBlue, read),
            group('لم يقرأها بعد', Icons.done, Colors.grey, unread),
            if (others.isEmpty)
              const Padding(
                padding: EdgeInsets.all(16),
                child: Text('لا أعضاء غيرك في هذه المحادثة',
                    textAlign: TextAlign.center),
              ),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 10, 16, 0),
              child: Text(
                'التطبيق يسجّل القراءة لا التسليم — فمن لم يقرأها قد تكون '
                'وصلته ولم يفتحها.',
                style: TextStyle(fontSize: 11, color: Colors.grey),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showPollVoters(ChatMessage m) {
    final names = _room?.memberNames ?? const <String, String>{};
    final counts = m.pollCounts;

    // من لم يصوّت بعد — يظهرون في آخر القائمة
    final voted = m.pollVotes.keys.toSet();
    final pending = (_room?.members ?? const <String>[])
        .where((uid) => !voted.contains(uid))
        .toList();

    showAppSheet(
      context,
      scrollable: false,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.symmetric(vertical: 12),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Text(m.pollQuestion ?? 'الاستفتاء',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            for (var i = 0; i < m.pollOptions.length; i++) ...[
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                color: AppTheme.primaryColor.withValues(alpha: 0.08),
                child: Text('${m.pollOptions[i]} — ${counts[i]}',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
              ),
              // الصوت قائمة — والعضو قد يظهر تحت أكثر من خيار
              ...m.votersOf(i).map((uid) => ListTile(
                        dense: true,
                        leading: AppAvatar(
                          name: names[uid] ?? '',
                          imageData: _chat.avatarOf(uid),
                          radius: 16,
                        ),
                        title: Text(uid == _chat.myUid
                            ? '${names[uid] ?? 'أنت'} (أنت)'
                            : (names[uid] ?? 'عضو')),
                      )),
              if (counts[i] == 0)
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  child: Text('لا أحد', style: TextStyle(color: Colors.grey)),
                ),
            ],
            if (pending.isNotEmpty) ...[
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                color: Colors.grey.withValues(alpha: 0.12),
                child: Text('لم يصوّتوا بعد — ${pending.length}',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
              ),
              ...pending.map((uid) => ListTile(
                    dense: true,
                    leading: AppAvatar(
                      name: names[uid] ?? '',
                      imageData: _chat.avatarOf(uid),
                      radius: 16,
                    ),
                    title: Text(names[uid] ?? 'عضو'),
                  )),
            ],
          ],
        ),
      ),
    );
  }

  /// من وضع كل رمز — تُفتح بالضغط على شريط التفاعلات
  void _showReactors(ChatMessage m) {
    final groups = m.reactionGroups;
    final names = _room?.memberNames ?? const {};
    showAppSheet(
      context,
      scrollable: false,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.all(12),
              child: Text('التفاعلات',
                  textAlign: TextAlign.center,
                  style:
                      TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            ),
            for (final entry in groups.entries)
              for (final uid in entry.value)
                ListTile(
                  dense: true,
                  leading: AppAvatar(
                    name: names[uid] ?? '',
                    imageData: _chat.avatarOf(uid),
                    radius: 16,
                  ),
                  title: Text(uid == _chat.myUid
                      ? '${names[uid] ?? 'أنت'} (أنت)'
                      : (names[uid] ?? 'عضو')),
                  trailing:
                      Text(entry.key, style: const TextStyle(fontSize: 20)),
                  onTap: uid == _chat.myUid
                      ? () {
                          Navigator.pop(context);
                          // كبسة على تفاعلك تسحبه
                          _guard(
                              () => _chat.toggleReaction(
                                  widget.chatId, m.id, entry.key),
                              'تعذّر سحب التفاعل');
                        }
                      : null,
                ),
          ],
        ),
      ),
    );
  }

  Future<void> _editMessage(ChatMessage m) async {
    final c = TextEditingController(text: m.text);
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل الرسالة'),
        content: TextField(controller: c, autofocus: true, maxLines: 4),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, c.text.trim()),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (text == null || text.isEmpty) return;
    await _chat.editMessage(widget.chatId, m.id, text);
  }

  Future<void> _roomMenu() async {
    final r = _room;
    if (r == null) return;
    // الخروج متاح في المحادثات الجماعية فقط — الثنائية ليست "مجموعة" تُغادَر
    final canLeave = r.type != 'private';
    await showAppSheet(
      context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_isRoomAdmin)
              SwitchListTile(
                secondary: const Icon(Icons.campaign_outlined),
                title: const Text('كتم الجميع'),
                subtitle: const Text(
                    'كبسة واحدة تمنع كل الأعضاء من الكتابة — تقرأ المجموعة '
                    'ولا يكتب فيها إلا أنت',
                    style: TextStyle(fontSize: 12)),
                value: r.readOnly,
                onChanged: (v) {
                  Navigator.pop(context);
                  _chat.setReadOnly(widget.chatId, v);
                },
              ),
            ListTile(
              leading: const Icon(Icons.wallpaper_outlined),
              title: const Text('خلفية المحادثات'),
              subtitle: const Text('نقوش إسلامية أو صورة من جهازك',
                  style: TextStyle(fontSize: 12)),
              onTap: () {
                Navigator.pop(context);
                _backgroundSheet();
              },
            ),
            ListTile(
              leading: const Icon(Icons.group_outlined),
              title: Text(_canModerate ? 'الأعضاء والكتم' : 'الأعضاء'),
              onTap: () {
                Navigator.pop(context);
                _showMembers(r);
              },
            ),
            if (canLeave)
              ListTile(
                leading: const Icon(Icons.exit_to_app, color: Colors.red),
                title: const Text('الخروج من المحادثة',
                    style: TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(context);
                  _leaveRoom(r);
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _leaveRoom(ChatRoom r) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'الخروج من المحادثة',
      message: 'ستخرج من "${r.displayName(_chat.myUid ?? '')}" ولن تصلك '
          'رسائلها بعد الآن. يمكن للمشرف إعادتك لاحقاً.',
      confirmText: 'خروج',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await _chat.leaveRoom(widget.chatId);
      if (!mounted) return;
      Navigator.of(context).pop(); // نعود لقائمة المحادثات
      showAppSnackBar(context, 'تم الخروج من المحادثة');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر الخروج: $e', isError: true);
      }
    }
  }

  /// إخراج عضو من مجموعة مخصّصة — يجريه الخادم فيتحقق من الصلاحية
  Future<void> _removeMember(String uid, String name) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إخراج عضو',
      message: 'سيخرج $name من المجموعة ولن تصله رسائلها.',
      confirmText: 'إخراج',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await _chat.removeRoomMember(widget.chatId, uid);
      if (mounted) showAppSnackBar(context, 'تم إخراج $name');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الإخراج: $e', isError: true);
    }
  }

  /// ضمّ أعضاء — من دليل المراسلة، والخادم يرفض من هو خارج نطاقك
  Future<void> _addMembers(ChatRoom r) async {
    List<Map<String, dynamic>> dir;
    try {
      dir = (await _chat.directory())
          .where((u) => !r.members.contains('${u['_id']}'))
          .toList();
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر جلب الأعضاء: $e', isError: true);
      return;
    }
    if (!mounted) return;
    if (dir.isEmpty) {
      showAppSnackBar(context, 'لا أحد يمكن ضمّه — الجميع أعضاء بالفعل');
      return;
    }

    // منتقٍ ببحث: دليل الدار يبلغ عشرات الأسماء، والتمرير فيه عناء
    final selected = await showMembersPicker(
      context,
      title: 'ضمّ أعضاء',
      confirmText: 'ضمّ المحدَّدين',
      items: dir
          .map((u) => PickerItem(
                id: '${u['_id']}',
                name: '${u['name'] ?? ''}',
                subtitle: AppConstants.roleName('${u['role'] ?? ''}'),
                avatar: u['avatar'] is String ? u['avatar'] as String : null,
              ))
          .toList(),
    );
    if (selected == null || selected.isEmpty || !mounted) return;
    try {
      await _chat.addRoomMembers(widget.chatId, selected.toList());
      if (mounted) showAppSnackBar(context, 'تمت إضافة الأعضاء');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الضمّ: $e', isError: true);
    }
  }

  void _showMembers(ChatRoom r) {
    // منشئ المجموعة يضمّ ويُخرج بلا حاجة لصلاحية إشراف على الدار
    final canEdit = r.type == 'custom' && _isRoomAdmin;
    showAppSheet(
      context,
      scrollable: false,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
          if (canEdit)
            ListTile(
              leading: const Icon(Icons.person_add_alt,
                  color: AppTheme.primaryColor),
              title: const Text('ضمّ أعضاء'),
              onTap: () {
                Navigator.pop(context);
                _addMembers(r);
              },
            ),
          ...r.members.map((uid) {
            final muted = r.mutedMembers.contains(uid);
            return ListTile(
              leading: AppAvatar(
                name: r.memberNames[uid] ?? '',
                imageData: _chat.avatarOf(uid),
                radius: 16,
              ),
              title: Text(r.memberNames[uid] ?? uid),
              // الكتم لمالك الدار وحده — كان الزر يظهر لكل عضو
              trailing: (uid == _chat.myUid || !_canModerate)
                  ? (muted
                      ? const Icon(Icons.volume_off,
                          size: 18, color: Colors.red)
                      : null)
                  : TextButton(
                      onPressed: () {
                        Navigator.pop(context);
                        _chat.toggleMute(widget.chatId, uid, !muted);
                      },
                      child: Text(muted ? 'إلغاء الكتم' : 'كتم',
                          style: TextStyle(
                              color: muted ? Colors.green : Colors.red)),
                    ),
              onLongPress: (canEdit && uid != _chat.myUid)
                  ? () {
                      Navigator.pop(context);
                      _removeMember(uid, r.memberNames[uid] ?? uid);
                    }
                  : null,
            );
          }),
          ],
        ),
      ),
    );
  }

  /// صورة الترويسة — على أرضية الشريط الخضراء، فالبديل أبيض شفّاف لا
  /// أخضر باهت على أخضر
  Widget _headerAvatar(ChatRoom? r) {
    final bytes = ImageHelper.decode(r == null ? null : _chat.roomImage(r));
    if (bytes != null) {
      return CircleAvatar(radius: 18, backgroundImage: MemoryImage(bytes));
    }
    final name = r?.displayName(_chat.myUid ?? '') ?? '';
    final isPrivate = r?.type == 'private';
    return CircleAvatar(
      radius: 18,
      backgroundColor: Colors.white24,
      child: isPrivate && name.trim().isNotEmpty
          ? Text(name.trim().substring(0, 1),
              style: const TextStyle(
                  color: Colors.white, fontWeight: FontWeight.bold))
          : Icon(r?.icon ?? Icons.forum_outlined,
              size: 18, color: Colors.white),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      // شبكة أمانٍ للرجوع: إن لم يكن تحت المحادثة شيءٌ في المكدّس فضغطة
      // الرجوع تخرج من التطبيق كلّه — نصرفها إلى الرئيسية.
      canPop: context.canPop(),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && mounted) context.go('/');
      },
      child: _scaffold(context),
    );
  }

  Widget _scaffold(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: _searching
            ? TextField(
                autofocus: true,
                style: const TextStyle(color: Colors.white),
                decoration: const InputDecoration(
                    hintText: 'بحث في الرسائل',
                    hintStyle: TextStyle(color: Colors.white70),
                    border: InputBorder.none),
                onChanged: (v) => setState(() => _query = v.trim()),
              )
            : StreamBuilder<ChatRoom?>(
                stream: _chat.roomStream(widget.chatId),
                builder: (context, snap) {
                  _room = snap.data;
                  _refreshMentionNames();
                  final r = _room;
                  // النقر على الهيدر يفتح تفاصيل المحادثة (كالواتساب)
                  return InkWell(
                    onTap: () => context.push('/chat-info/${widget.chatId}'),
                    child: Row(
                      children: [
                        _headerAvatar(r),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                r?.displayName(_chat.myUid ?? '') ?? 'محادثة',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 16),
                              ),
                              if (r != null && r.type != 'private')
                                Text(
                                  '${r.members.length} عضواً — اضغط للتفاصيل',
                                  style: const TextStyle(
                                      fontSize: 11, color: Colors.white70),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
        actions: [
          IconButton(
            icon: Icon(_searching ? Icons.close : Icons.search),
            onPressed: () => setState(() {
              _searching = !_searching;
              _query = '';
            }),
          ),
          // القائمة متاحة للجميع (خيارات الإدارة تظهر للمشرف فقط)
          IconButton(icon: const Icon(Icons.more_vert), onPressed: _roomMenu),
        ],
      ),
      body: ChatBackground(
        mode: context.watch<SettingsProvider>().chatBackground,
        child: Column(
        children: [
          Expanded(
            // لا نبدأ الاستماع قبل جاهزية الجلسة: بثٌّ يبدأ بلا هوية يُرفض
            // مرةً واحدة ويبقى معطوباً ولو جهزت الهوية بعده بلحظة
            child: !_lastReadResolved
                ? const Center(child: CircularProgressIndicator())
                : StreamBuilder<List<ChatMessage>>(
              stream: _chat.messagesStream(widget.chatId),
              builder: (context, snap) {
                // بلا هذا الفرع كان فشل الصلاحيات يترك المؤشّر يدور للأبد
                // فتبدو المحادثة معطّلة بلا سبب ظاهر
                if (snap.hasError) {
                  return EmptyState(
                    icon: Icons.lock_outline,
                    message: 'تعذّر فتح هذه المحادثة\n'
                        'إن كنت من أعضاء الحلقة فأبلغ الشيخ لتحديثها\n'
                        '(${snap.error})',
                  );
                }
                if (!snap.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                var msgs = snap.data!;
                // إيصالات القراءة (بعد إطار البناء). لحظة آخر قراءة قُرئت
                // قبل ذلك في _prepare، وإلا محا التعليمُ الخطَّ الفاصل
                // قبل أن يُرسم.
                //
                // نمرّر القائمة كاملةً لا المُصفّاة: `msgs` تُستبدل أدناه
                // بنتائج البحث، والاستدعاء مؤجَّل — فكان البحثُ المفتوح
                // يمنع تعليم ما لا يطابقه مقروءاً، فلا يرى المُرسِل علامة
                // القراءة أصلاً.
                final all = msgs;
                WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _chat.markRead(widget.chatId, all));
                // رسائل من حظرتَهم لا تُعرض. الحظر من طرفٍ واحد: هو
                // يكتب ولا يدري، وأنت لا ترى ولا يصلك إشعار.
                if (_chat.blockedUids.isNotEmpty) {
                  msgs = msgs
                      .where((m) => !_chat.isBlocked(m.senderId))
                      .toList();
                }
                if (_query.isNotEmpty) {
                  msgs = msgs
                      .where((m) => m.text.contains(_query))
                      .toList();
                }
                if (msgs.isEmpty) {
                  return const Center(child: Text('لا رسائل'));
                }
                // القائمة معكوسة (الأحدث في الأسفل)، فأقدم رسالة غير مقروءة
                // هي آخر ما يحقّق الشرط — وفوقها يُرسم الخطّ الفاصل.
                final divider = _query.isEmpty ? _firstUnreadIndex(msgs) : -1;
                // ترتيب المعروض يُحفظ ليعرف القفزُ موضعَ الرسالة
                _visibleIds = msgs.map((m) => m.id).toList();
                // والصوتياتُ بترتيب المحادثة — والقائمةُ معكوسةٌ هنا
                // (الأحدثُ أوّلاً)، فتُقلَب ليكون «التالي» ما يليها زمناً
                _voiceIds = msgs.reversed
                    .where((m) => m.type == 'voice')
                    .map((m) => m.id)
                    .toList();
                return ListView.builder(
                  reverse: true,
                  controller: _listController,
                  padding: const EdgeInsets.all(12),
                  itemCount: msgs.length,
                  itemBuilder: (context, i) {
                    final m = msgs[i];
                    // مفتاحٌ لكل فقاعة: به يُعرف موضعها عند القفز إليها
                    final key = _msgKeys.putIfAbsent(m.id, () => GlobalKey());
                    final highlighted = _highlightId == m.id;
                    final bubble = Container(
                      key: key,
                      decoration: highlighted
                          ? BoxDecoration(
                              color: AppTheme.secondaryColor
                                  .withValues(alpha: 0.22),
                              borderRadius: BorderRadius.circular(12),
                            )
                          : null,
                      child: _bubble(m),
                    );
                    // فاصل التاريخ فوق أوّل رسالةٍ في يومها. القائمة
                    // معكوسة: ما في i+1 أقدم ويُرسم فوقها — فاختلاف
                    // يومهما يعني أن هذه فاتحة يومٍ جديد.
                    final at = m.createdAt;
                    final showDate = at != null &&
                        (i == msgs.length - 1 ||
                            !_sameDay(at, msgs[i + 1].createdAt));

                    if (!showDate && i != divider) return bubble;
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (showDate) _dateDivider(at),
                        if (i == divider) _unreadDivider(),
                        bubble,
                      ],
                    );
                  },
                );
              },
            ),
          ),
          _typingBar(),
          if (_mentionQuery != null) _mentionSuggestions(),
          if (_replyTo != null) _replyBar(),
          _inputBar(),
        ],
        ),
      ),
    );
  }

  /// أقدم رسالة لم تُقرأ عند دخول الشاشة (-1 إن لا شيء)
  int _firstUnreadIndex(List<ChatMessage> msgs) {
    final at = _lastReadAt;
    if (at == null) return -1;
    for (var i = msgs.length - 1; i >= 0; i--) {
      final m = msgs[i];
      if (m.senderId == _chat.myUid) continue;
      if (m.createdAt != null && m.createdAt!.isAfter(at)) return i;
    }
    return -1;
  }

  static const List<String> _weekdayNames = [
    'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'
  ];
  static const List<String> _monthNames = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  bool _sameDay(DateTime? a, DateTime? b) =>
      a != null && b != null &&
      a.year == b.year && a.month == b.month && a.day == b.day;

  /// اسم اليوم كما يقوله الناس: «اليوم» و«أمس»، ثم اسم اليوم في أسبوعه،
  /// ثم التاريخ كاملاً لما بَعُد.
  String _dayLabel(DateTime t) {
    final now = DateTime.now();
    final day = DateTime(t.year, t.month, t.day);
    final today = DateTime(now.year, now.month, now.day);
    final diff = today.difference(day).inDays;
    // سالبٌ يقع حين تسبق ساعةُ الجهاز ساعةَ الخادم — يُعدّ اليوم
    if (diff <= 0) return 'اليوم';
    if (diff == 1) return 'أمس';
    if (diff < 7) return _weekdayNames[t.weekday - 1];
    return '${t.day} ${_monthNames[t.month - 1]} ${t.year}';
  }

  /// فاصل التاريخ: لصيقةٌ في الوسط كما اعتاد الناس في تطبيقات المراسلة
  Widget _dateDivider(DateTime at) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
          decoration: BoxDecoration(
            color: dark
                ? Colors.white.withValues(alpha: 0.10)
                : Colors.black.withValues(alpha: 0.06),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Text(
            _dayLabel(at),
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.bold,
              color: dark ? Colors.white70 : Colors.grey[700],
            ),
          ),
        ),
      ),
    );
  }

  Widget _unreadDivider() => Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(
          children: [
            const Expanded(child: Divider(color: AppTheme.secondaryColor)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text('رسائل غير مقروءة',
                  style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: AppTheme.secondaryColor)),
            ),
            const Expanded(child: Divider(color: AppTheme.secondaryColor)),
          ],
        ),
      );

  /// اقتراحات الإشارة @ — أعضاء الغرفة المطابقون لما كُتب بعد @
  Widget _mentionSuggestions() {
    final r = _room;
    final q = _mentionQuery ?? '';
    if (r == null) return const SizedBox.shrink();
    final matches = r.members
        .where((uid) => uid != _chat.myUid)
        .where((uid) => q.isEmpty || (r.memberNames[uid] ?? '').contains(q))
        .take(6)
        .toList();
    if (matches.isEmpty) return const SizedBox.shrink();
    return Container(
      constraints: const BoxConstraints(maxHeight: 200),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        border: Border(top: BorderSide(color: Colors.grey.shade300)),
      ),
      child: ListView(
        shrinkWrap: true,
        children: matches.map((uid) {
          final name = r.memberNames[uid] ?? 'عضو';
          return ListTile(
            dense: true,
            leading: AppAvatar(
                name: name, imageData: _chat.avatarOf(uid), radius: 14),
            title: Text(name, style: const TextStyle(fontSize: 14)),
            onTap: () => _insertMention(uid, name),
          );
        }).toList(),
      ),
    );
  }

  /// شريط «ردّ على…» فوق حقل الكتابة
  Widget _replyBar() {
    final m = _replyTo!;
    return Container(
      color: Theme.of(context).cardColor,
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      child: Row(
        children: [
          Container(width: 3, height: 34, color: AppTheme.primaryColor),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('ردّ على ${m.senderName}',
                    style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor)),
                Text(_snippet(m),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 12, color: Colors.grey[700])),
              ],
            ),
          ),
          // مصغَّرُ ما يُردّ عليه: كلمة «صورة» وحدها لا تُطمئن الرادَّ
          // أنه يردّ على الصورة التي قصدها
          if (m.mediaUrl != null &&
              (m.type == 'image' || m.type == 'sticker' ||
               m.type == 'video')) ...[
            const SizedBox(width: 6),
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: SizedBox(
                width: 34,
                height: 34,
                child: m.type == 'video'
                    ? Container(
                        color: Colors.black26,
                        child: const Icon(Icons.videocam,
                            size: 18, color: Colors.white))
                    : Image.network(m.mediaUrl!, fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => Container(
                              color: Colors.black12,
                              child: const Icon(Icons.broken_image, size: 16),
                            )),
              ),
            ),
          ],
          IconButton(
            icon: const Icon(Icons.close, size: 18),
            onPressed: () => setState(() => _replyTo = null),
          ),
        ],
      ),
    );
  }

  String _snippet(ChatMessage m) {
    switch (m.type) {
      case 'image':
        return '📷 صورة';
      case 'sticker':
        return '🌟 ملصق';
      case 'voice':
        return '🎙️ ملاحظة صوتية';
      case 'poll':
        return '📊 ${m.pollQuestion ?? 'استفتاء'}';
      default:
        return m.text;
    }
  }

  Widget _bubble(ChatMessage m) {
    final mine = m.senderId == _chat.myUid;
    // الصحّان الزرقاوان لا يزرقّان إلا إذا قرأها **كل** الأعضاء؛ وقبل ذلك
    // صحّان رماديان إن قرأها بعضهم، وصحٌّ واحد إن لم يقرأها أحد بعد.
    final readers = _room?.readCount(m.createdAt, m.senderId) ?? 0;
    final expected = _room?.readersExpected(m.senderId) ?? 0;
    final readByAll = expected > 0 && readers >= expected;
    final mentionsMe = m.mentions.contains(_chat.myUid);
    final showAvatar = !mine && (_room?.type ?? '') != 'private';

    // الملصق يُعرض عارياً بلا فقاعة ولا لون خلفه — كما في واتساب
    final bare = m.type == 'sticker';

    final bubble = Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: bare
          ? const EdgeInsets.symmetric(horizontal: 2, vertical: 2)
          : const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      constraints:
          BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.72),
      decoration: BoxDecoration(
        color: bare
            ? Colors.transparent
            : (mine
                ? AppTheme.primaryColor
                : Theme.of(context).cardColor),
        borderRadius: BorderRadius.circular(16),
        border: mentionsMe
            ? Border.all(color: AppTheme.secondaryColor, width: 2)
            : ((mine || bare)
                ? null
                : Border.all(color: Colors.grey.withValues(alpha: 0.2))),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!mine && m.senderName.isNotEmpty)
            // الضغط على الاسم يفتح محادثةً خاصة معه — كما في واتساب.
            // والاسم صغير (١١ نقطة)، فنوسّع مساحة اللمس حوله ونجعلها
            // مصمتة كي لا تفلت الكبسة إلى الفقاعة تحته
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => _openPrivateWith(m.senderId, m.senderName),
              child: Padding(
                padding: const EdgeInsets.only(bottom: 4, left: 12),
                child: Text(m.senderName,
                    style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: _senderColor(m.senderId, context))),
              ),
            ),
          // «محوَّلة» في رأس الفقاعة لا في سطر الوقت: هي تنبيهٌ إلى أن
          // النصّ ليس كلام من ظهر اسمه عليها، فيلزم أن يُقرأ **قبله**
          if (m.forwarded)
            Padding(
              padding: const EdgeInsets.only(bottom: 3),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // سهمٌ منعطف — لا Icons.reply: ذاك يشير إلى الردّ،
                  // وflutter لا يعكسه بالاتجاه لأنه غير موسومٍ بذلك
                  Icon(Icons.shortcut,
                      size: 14,
                      color: mine ? Colors.white70 : Colors.grey),
                  const SizedBox(width: 4),
                  Text('رسالة محوَّلة',
                      style: TextStyle(
                          fontSize: 11,
                          fontStyle: FontStyle.italic,
                          color: mine ? Colors.white70 : Colors.grey)),
                ],
              ),
            ),
          if (m.replyToId != null) _quoted(m, mine),
          _content(m, mine),
          const SizedBox(height: 2),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                // ص/م لا ٢٤ ساعة: صيغة العرض في التطبيق كلّه واحدة
                // (time_format.dart)، وكانت المحادثة وحدها تشذّ عنها
                '${m.createdAt != null ? formatDateTime12(m.createdAt!) : ''}'
                '${m.edited ? ' • مُعدّلة' : ''}',
                style: TextStyle(
                    fontSize: 10,
                    color: (mine && !bare) ? Colors.white70 : Colors.grey),
              ),
              if (mine) ...[
                const SizedBox(width: 4),
                Icon(readers > 0 ? Icons.done_all : Icons.done,
                    size: 14,
                    color: readByAll
                        // الملصق بلا فقاعة: الأزرق الفاتح يذوب على أرضية
                        // الصفحة، فنُغمّقه له وحده
                        ? (bare ? Colors.lightBlue : Colors.lightBlueAccent)
                        : (bare ? Colors.grey : Colors.white70)),
                // في المجموعات نبيّن كم قرأها، فلا يبقى المُرسِل يخمّن
                // لماذا لم يزرقّ الصحّان
                if (expected > 1 && readers > 0 && !readByAll) ...[
                  const SizedBox(width: 2),
                  Text('$readers/$expected',
                      style: TextStyle(
                          fontSize: 9,
                          color: bare ? Colors.grey : Colors.white70)),
                ],
              ],
            ],
          ),
          if (m.reactions.isNotEmpty) _reactionChips(m, mine),
        ],
      ),
    );

    return GestureDetector(
      onLongPress: () => _messageActions(m),
      // سحب الرسالة يفتح الردّ عليها — كما في واتساب. نشترط سحبة واضحة
      // كي لا يفتح الردَّ أيُّ انحرافٍ أفقيٍّ عابر أثناء تصفّح الرسائل.
      onHorizontalDragEnd: (d) {
        if ((d.primaryVelocity ?? 0).abs() < 200) return;
        setState(() => _replyTo = m);
      },
      child: Align(
        alignment: mine ? Alignment.centerLeft : Alignment.centerRight,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            if (showAvatar) ...[
              // والضغط على صورته يفتحها مكبَّرةً
              AppAvatar(
                name: m.senderName,
                imageData: _chat.avatarOf(m.senderId),
                radius: 14,
                viewable: true,
              ),
              const SizedBox(width: 6),
            ],
            Flexible(child: bubble),
          ],
        ),
      ),
    );
  }

  /// أسماء الأعضاء مرتّبة بالأطول أولاً — تُحسب مرة لكل لقطة غرفة لا مرة
  /// لكل فقاعة، فالغرفة العامة تُعيد بناء عشرات الفقاعات مع كل رسالة.
  List<String> _mentionNames = const [];
  ChatRoom? _mentionNamesFor;

  void _refreshMentionNames() {
    if (identical(_mentionNamesFor, _room)) return;
    _mentionNamesFor = _room;
    _mentionNames = (_room?.memberNames.values ?? const <String>[])
        .where((n) => n.isNotEmpty)
        .toList()
      ..sort((a, b) => b.length.compareTo(a.length));
  }

  /// لوحة ألوان أسماء المُرسِلين في المجموعة.
  ///
  /// اختيرت متباعدةً في الصبغة وواضحةً على الأرضيتين معاً: الفقاعة
  /// الواردة فاتحةٌ نهاراً وداكنةٌ ليلاً، فلونٌ فاتحٌ جداً يختفي في
  /// الأولى وداكنٌ جداً يختفي في الثانية.
  static const List<Color> _nameColorsLight = [
    Color(0xFF1F7A4D), Color(0xFF1565C0), Color(0xFF8E24AA),
    Color(0xFFB8860B), Color(0xFFC2185B), Color(0xFF00838F),
    Color(0xFF5D4037), Color(0xFF3949AB), Color(0xFF00695C),
    Color(0xFFD84315),
  ];
  static const List<Color> _nameColorsDark = [
    Color(0xFF6FD08C), Color(0xFF64B5F6), Color(0xFFCE93D8),
    Color(0xFFE6C463), Color(0xFFF48FB1), Color(0xFF4DD0E1),
    Color(0xFFBCAAA4), Color(0xFF9FA8DA), Color(0xFF4DB6AC),
    Color(0xFFFFAB91),
  ];

  /// لونٌ ثابت لكل مُرسِل يُشتقّ من معرّفه — كما في واتساب.
  ///
  /// من المعرّف لا من ترتيب الظهور: الترتيب يختلف بين الأجهزة ومع كل
  /// تحميل، فيتبدّل لون الرجل الواحد على من يقرأ.
  Color _senderColor(String uid, BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final palette = dark ? _nameColorsDark : _nameColorsLight;
    if (uid.isEmpty) return palette.first;
    var hash = 0;
    for (final unit in uid.codeUnits) {
      hash = (hash * 31 + unit) & 0x7fffffff;
    }
    return palette[hash % palette.length];
  }

  /// مقتطف الرسالة المردود عليها داخل الفقاعة.
  ///
  /// الضغط عليه يقفز إلى الأصل — كان جامداً فلا يعرف القارئ ما رُدّ
  /// عليه إلا أن يبحث بنفسه. وللصورة والملصق والفيديو مصغَّرٌ: «صورة»
  /// وحدها لا تدلّ على أيّ صورة بين عشرٍ في الغرفة.
  Widget _quoted(ChatMessage m, bool mine) {
    final url = m.replyToMediaUrl;
    final kind = m.replyToType ?? '';
    final hasThumb =
        url != null && url.isNotEmpty &&
        (kind == 'image' || kind == 'sticker' || kind == 'video');

    return GestureDetector(
      onTap: m.replyToId == null ? null : () => _jumpToMessage(m.replyToId!),
      child: Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: mine
            ? Colors.white.withValues(alpha: 0.18)
            : Colors.grey.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(8),
      ),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            // شريط جانبي بلون مميّز — لا نستعمل حدّاً غير متجانس مع
            // borderRadius لأن Flutter يرفض الجمع بينهما
            Container(
                width: 3,
                color: mine ? Colors.white : AppTheme.primaryColor),
            const SizedBox(width: 6),
            Flexible(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(m.replyToName ?? '',
                      style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: mine ? Colors.white : AppTheme.primaryColor)),
                  Text(
                    m.replyToText ?? '',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: 12,
                        color: mine ? Colors.white70 : Colors.grey[700]),
                  ),
                ],
              ),
            ),
            if (hasThumb) ...[
              const SizedBox(width: 6),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: SizedBox(
                  width: 38,
                  height: 38,
                  child: kind == 'video'
                      // الفيديو لا مصغَّر له عندنا، فعلامةٌ تدلّ عليه
                      ? Container(
                          color: Colors.black26,
                          child: const Icon(Icons.videocam,
                              size: 20, color: Colors.white),
                        )
                      : Image.network(url, fit: BoxFit.cover,
                          errorBuilder: (_, __, ___) => Container(
                                color: Colors.black12,
                                child: const Icon(Icons.broken_image, size: 18),
                              )),
                ),
              ),
            ],
          ],
        ),
      ),
      ),
    );
  }

  /// شريط التفاعلات المجمَّعة: كل رمز مرة واحدة ومعه عدده، والضغط يُظهر
  /// من وضعوه.
  Widget _reactionChips(ChatMessage m, bool mine) {
    final groups = m.reactionGroups;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(
        spacing: 4,
        runSpacing: 4,
        children: groups.entries.map((e) {
          final isMine = e.value.contains(_chat.myUid);
          return InkWell(
            onTap: () => _showReactors(m),
            borderRadius: BorderRadius.circular(12),
            child: Container(
              padding:
                  const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: mine
                    ? Colors.white.withValues(alpha: 0.22)
                    : Colors.grey.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(12),
                border: isMine
                    ? Border.all(
                        color: mine ? Colors.white : AppTheme.primaryColor,
                        width: 1)
                    : null,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(e.key, style: const TextStyle(fontSize: 14)),
                  if (e.value.length > 1) ...[
                    const SizedBox(width: 3),
                    Text('${e.value.length}',
                        style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: mine ? Colors.white : Colors.grey[800])),
                  ],
                ],
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _content(ChatMessage m, bool mine) {
    final textColor = mine
        ? Colors.white
        : (Theme.of(context).textTheme.bodyLarge?.color ?? Colors.black87);
    switch (m.type) {
      case 'image':
        // الضغط يفتحها مكبَّرةً في الوسط كما تُفتح صورة العضو
        return GestureDetector(
          onTap: () => showAvatarViewer(context,
              name: m.senderName, imageData: m.mediaUrl),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Image.network(m.mediaUrl ?? '',
                width: 200, fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => const Icon(Icons.broken_image)),
          ),
        );
      case 'sticker':
        return Image.network(m.mediaUrl ?? '',
            width: 130,
            height: 130,
            fit: BoxFit.contain,
            errorBuilder: (_, __, ___) =>
                const Icon(Icons.broken_image, size: 40));
      case 'voice':
        return _VoicePlayer(
          messageId: m.id,
          url: m.mediaUrl ?? '',
          durationMs: m.durationMs,
          waveform: m.waveform,
          tint: textColor,
          player: _player,
          playingId: _playingId,
          autoPlayId: _autoPlayId,
          onFinished: _playNextVoice,
        );
      case 'video':
        return _VideoBubble(url: m.mediaUrl ?? '', tint: textColor);
      case 'poll':
        return _poll(m, mine);
      default:
        return _text(m, textColor, mine);
    }
  }

  /// نصّ الرسالة: الروابط تُفتح بالضغط، والإشارات @ تُبرَز
  Widget _text(ChatMessage m, Color color, bool mine) {
    return LinkedText(
      text: m.text,
      style: TextStyle(color: color, fontSize: 15, fontFamily: 'Cairo'),
      linkColor: mine ? Colors.white : AppTheme.primaryColor,
      mentionColor: mine ? Colors.amberAccent : AppTheme.primaryColor,
      mentions: _mentionNames,
    );
  }

  /// فقاعة الاستفتاء: الخيارات بنسبها، والضغط يصوّت أو يسحب الصوت
  Widget _poll(ChatMessage m, bool mine) {
    final counts = m.pollCounts;
    final total = m.pollVoterCount;
    final mineChoices = m.pollVotes[_chat.myUid] ?? const <int>[];
    // أسودُ ثابت على فقاعةٍ داكنة لا يُقرأ — نأخذ لون النصّ من السمة
    final fg = mine
        ? Colors.white
        : (Theme.of(context).textTheme.bodyLarge?.color ?? Colors.black87);
    final faded = mine
        ? Colors.white70
        : (Theme.of(context).textTheme.bodySmall?.color ?? Colors.grey);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.poll_outlined, size: 16, color: fg),
            const SizedBox(width: 6),
            Flexible(
              child: Text(m.pollQuestion ?? '',
                  style: TextStyle(
                      color: fg, fontWeight: FontWeight.bold, fontSize: 15)),
            ),
          ],
        ),
        const SizedBox(height: 6),
        ...List.generate(m.pollOptions.length, (i) {
          final ratio = total == 0 ? 0.0 : counts[i] / total;
          final chosen = mineChoices.contains(i);
          return Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: InkWell(
              onTap: () => _guard(
                  () => _chat.votePoll(widget.chatId, m.id, i),
                  'تعذّر التصويت'),
              borderRadius: BorderRadius.circular(8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      // مربّعٌ للمتعدد ودائرةٌ للمفرد — كما تُفهم العادة
                      Icon(
                          chosen
                              ? (m.pollMulti
                                  ? Icons.check_box
                                  : Icons.check_circle)
                              : (m.pollMulti
                                  ? Icons.check_box_outline_blank
                                  : Icons.radio_button_unchecked),
                          size: 16,
                          color: chosen
                              ? (mine ? Colors.white : AppTheme.primaryColor)
                              : faded),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(m.pollOptions[i],
                            style: TextStyle(color: fg, fontSize: 14)),
                      ),
                      Text('${counts[i]}',
                          style: TextStyle(
                              color: fg,
                              fontSize: 12,
                              fontWeight: FontWeight.bold)),
                    ],
                  ),
                  const SizedBox(height: 3),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: ratio,
                      minHeight: 6,
                      backgroundColor: mine
                          ? Colors.white.withValues(alpha: 0.25)
                          : AppTheme.primaryColor.withValues(alpha: 0.18),
                      valueColor: AlwaysStoppedAnimation(
                          mine ? Colors.white : AppTheme.primaryColor),
                    ),
                  ),
                ],
              ),
            ),
          );
        }),
        // الضغط يُظهر من صوّت ولمن — كما في واتساب. كان العدد وحده
        // يظهر فلا يعرف الشيخ من أجاب ومن لم يجب.
        InkWell(
          onTap: total == 0 ? null : () => _showPollVoters(m),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                  total == 0
                      ? (m.pollMulti
                          ? 'لا أصوات بعد — الاختيار متعدد'
                          : 'لا أصوات بعد')
                      : 'صوّت $total — اعرض'
                          '${m.pollMulti ? ' (اختيار متعدد)' : ''}',
                  style: TextStyle(
                      fontSize: 11,
                      decoration:
                          total == 0 ? null : TextDecoration.underline,
                      color: faded)),
            ],
          ),
        ),
      ],
    );
  }

  /// «فلان يكتب…» فوق حقل الكتابة — بصورته كما في واتساب.
  ///
  /// الحداثة تُفحص عند العرض لا عند الكتابة: من أغلق التطبيق وهو يكتب
  /// كان يبقى «يكتب» إلى الأبد لو اعتمدنا على محوه لإعلانه.
  Widget _typingBar() {
    final r = _room;
    if (r == null) return const SizedBox.shrink();
    final uids = r.typingNow(_chat.myUid);
    if (uids.isEmpty) return const SizedBox.shrink();

    final names = uids
        .map((u) => r.memberNames[u] ?? 'عضو')
        .toList();
    final label = r.type == 'private'
        ? 'يكتب…'
        : (names.length == 1
            ? '${names.first} يكتب…'
            : (names.length == 2
                ? '${names[0]} و${names[1]} يكتبان…'
                : '${names.length} أعضاء يكتبون…'));

    return Container(
      width: double.infinity,
      color: Theme.of(context).cardColor.withValues(alpha: 0.85),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: Row(
        children: [
          // صور من يكتبون — حتى ثلاثة، كما تفعل المجموعات
          ...uids.take(3).map((u) => Padding(
                padding: const EdgeInsetsDirectional.only(end: 4),
                child: AppAvatar(
                  name: r.memberNames[u] ?? '',
                  imageData: _chat.avatarOf(u),
                  radius: 10,
                ),
              )),
          const SizedBox(width: 4),
          Flexible(
            child: Text(label,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                    fontSize: 12,
                    fontStyle: FontStyle.italic,
                    color: AppTheme.primaryColor)),
          ),
        ],
      ),
    );
  }

  /// **الملاحظةُ التي تلي المنتهية — إن كانت معروضةً الآن.**
  ///
  /// ولا تُشغَّل إلا ما هو مبنيٌّ في القائمة: الفقاعاتُ خارج الشاشة
  /// تُتلَف (`ListView.builder`)، فلا تسمع الطلبَ أصلاً.
  ///
  /// **والطلبُ يُمحى بعد لحظة**: لولا ذلك لبقي معلّقاً، فإذا مرّر القارئُ
  /// الشاشةَ بعد حينٍ فبُنيت الفقاعةُ المطلوبة انطلقت من تلقائها — صوتٌ
  /// يخرج من الهاتف بلا سببٍ ظاهر.
  void _playNextVoice(String finishedId) {
    final at = _voiceIds.indexOf(finishedId);
    if (at < 0 || at + 1 >= _voiceIds.length) return;
    final next = _voiceIds[at + 1];
    _autoPlayId.value = next;
    Future.delayed(const Duration(milliseconds: 400), () {
      // و`mounted` قبل المسّ: المُنبِّه يُتلَف مع الشاشة، والكتابةُ فيه
      // بعد إتلافه تُسقط التطبيق
      if (!mounted) return;
      if (_autoPlayId.value == next) _autoPlayId.value = null;
    });
  }

  /// **شريطُ التسجيل الجاري.**
  ///
  /// وكان شريطُ الكتابة يبقى على حاله والميكروفونُ يحمرّ وحدَه، فلا
  /// يُعرَف كم مضى من التسجيل ولا يُرى أنّ الصوت يصل. فصار للتسجيل شريطُه:
  ///
  ///   سلّة تحذف • نقطةٌ حمراء تنبض • المدّة تجري • موجةٌ حيّة • سهمٌ يُرسل
  ///
  /// **والسهمُ يُرسل** — وهو موضعُ الشكوى: كان زرُّ الإرسال يُنادي
  /// `_sendText` وحقلُ الكتابة فارغٌ أثناء التسجيل، فلا يقع شيءٌ ولا
  /// يُقال لماذا. فالسهمُ في هذه الحال يُنهي التسجيل ويُرسله.
  Widget _recordingBar() {
    final dark = Theme.of(context).brightness == Brightness.dark;
    // وكبسولةُ التسجيل كبسولةُ الكتابة: الشريطُ من تحتهما شفّافٌ الآن،
    // فلولاها لَسبحت السلّةُ والموجةُ على النقش بلا أرضٍ تحملها
    return Container(
      decoration: BoxDecoration(
        color: dark ? AppTheme.darkSurfaceHigh : Colors.white,
        borderRadius: BorderRadius.circular(26),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 4),
      child: Row(
      children: [
        IconButton(
          tooltip: 'حذف التسجيل',
          icon: const Icon(Icons.delete_outline, color: Colors.red),
          onPressed: _cancelRecord,
        ),
        // نقطةٌ تنبض: تقول إنّ الميكروفون يعمل الآن، وهي أوضحُ من كلمة
        const _PulsingDot(color: Colors.red),
        const SizedBox(width: 8),
        ConstrainedBox(
          // وحدٌّ أدنى لعرض المدّة: بدونه تهتزّ الموجةُ يميناً وشمالاً
          // كلّما تبدّل عرضُ الرقم.
          //
          // **وأدنى لا ثابت**: `inMinutes` غيرُ محدودٍ بخانتين — ومن نسي
          // تسجيلَه يعمل تجاوز المئة — فالعرضُ الثابت يُضيّق على الموجة
          // ولا يزيد، والأدنى يتّسع لِما ندر ولا يهتزّ لِما شاع
          constraints: const BoxConstraints(minWidth: 46),
          child: ValueListenableBuilder<Duration>(
            valueListenable: _recElapsed,
            builder: (context, d, _) => Text(
              '${d.inMinutes.toString().padLeft(2, '0')}:'
              '${(d.inSeconds % 60).toString().padLeft(2, '0')}',
              style: const TextStyle(
                  fontSize: 13, fontWeight: FontWeight.bold),
            ),
          ),
        ),
        // والموجةُ الحيّة تُري صاحبَها أنّ صوتَه يصل: مسجّلٌ صامتٌ لا
        // يُعرَف عطبُه إلا بعد الإرسال
        Expanded(
          child: ValueListenableBuilder<List<int>>(
            valueListenable: _recWave,
            builder: (context, bars, _) => VoiceWave(
              bars: bars,
              progress: 1.0,
              color: AppTheme.primaryColor,
              height: 26,
            ),
          ),
        ),
        const SizedBox(width: 4),
        IconButton(
          tooltip: 'إرسال',
          icon: const Icon(Icons.send, color: AppTheme.primaryColor),
          onPressed: _toggleRecord,
        ),
      ],
      ),
    );
  }

  Widget _inputBar() {
    if (!_canSend) {
      // ورماديٌّ ثابتٌ (`grey[100]`) كان يصير لوحاً أبيضَ في الوضع
      // الليليّ أسفلَ شاشةٍ سوداء. فصار من السمة، وفي كبسولةٍ كأختَيها
      final dark = Theme.of(context).brightness == Brightness.dark;
      final ink = Theme.of(context).hintColor;
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: dark ? AppTheme.darkSurfaceHigh : Colors.white,
              borderRadius: BorderRadius.circular(26),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.lock_outline, size: 16, color: ink),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                      _room?.mutedMembers.contains(_chat.myUid) == true
                          ? 'تم كتمك في هذه المحادثة'
                          : 'وضع الإعلانات فقط — لا يمكنك الإرسال',
                      style: TextStyle(color: ink, fontSize: 13)),
                ),
              ],
            ),
          ),
        ),
      );
    }
    final dark = Theme.of(context).brightness == Brightness.dark;
    return SafeArea(
      // **ولا لونَ على الشريط**: كان يُطلى بـ`cardColor` فينقطع عن
      // المحادثة ويبدو لوحاً موضوعاً عليها. والخلفيةُ تجري تحته الآن كما
      // تجري تحت الفقاعات، فتتّصل الشاشةُ بعضُها ببعض
      child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
        child: _recording
            ? _recordingBar()
            : Row(
                // **والصفُّ من أسفل**: الحقلُ يعلو إلى أربعة أسطر، فلو
                // تُوسِّط لَطار الزرُّ والأيقونات معه
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(child: _inputPill(dark)),
                  const SizedBox(width: 6),
                  _micOrSend(),
                ],
              ),
      ),
    );
  }

  /// **الكبسولة: الأيقونات داخلَها لا حولَها.**
  ///
  /// كانت الأيقوناتُ الثلاثُ مصفوفةً خارج الحقل، والحقلُ مربّعٌ مؤطَّرٌ
  /// بينها — إطارٌ رماديٌّ ساكناً وأخضرُ ثخينٌ عند الكتابة (من
  /// `inputDecorationTheme` في السمة العامّة، لا من ههنا) — فبدا «مفصولاً
  /// عن محيطه».
  ///
  /// فصار الجميعُ في كبسولةٍ واحدةٍ لا إطارَ لها: الملصقُ في صدرها،
  /// والكتابةُ وسطَها، والمرفقُ في عَجُزها. ويُلغى الإطارُ في أحواله
  /// الستّة صراحةً، إذ السمةُ تُعيده حالاً بعد حال.
  Widget _inputPill(bool dark) {
    return Container(
      decoration: BoxDecoration(
        color: dark ? AppTheme.darkSurfaceHigh : Colors.white,
        borderRadius: BorderRadius.circular(26),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          // الملصق بكبسةٍ واحدة: كان في قائمة المرفقات فيلزمه ثلاث
          _pillIcon(Icons.emoji_emotions_outlined, 'ملصق', _stickerSheet),
          Expanded(
            child: TextField(
              controller: _textC,
              minLines: 1,
              maxLines: 4,
              textAlignVertical: TextAlignVertical.center,
              decoration: const InputDecoration(
                hintText: 'اكتب رسالة',
                isDense: true,
                // والكبسولةُ هي التي تُلوَّن، فلا يُطلى الحقلُ فوقها
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                disabledBorder: InputBorder.none,
                errorBorder: InputBorder.none,
                focusedErrorBorder: InputBorder.none,
                contentPadding:
                    EdgeInsets.symmetric(horizontal: 4, vertical: 12),
              ),
            ),
          ),
          _pillIcon(Icons.attach_file, 'إرفاق', _attachMenu),
        ],
      ),
    );
  }

  /// أيقونةٌ داخل الكبسولة — بلا حشوة `IconButton` الواسعة (٤٨ نقطة)
  /// التي تُطيل الكبسولةَ وتُباعد بين الأيقونة والنصّ
  Widget _pillIcon(IconData icon, String tip, VoidCallback onTap) {
    return IconButton(
      tooltip: tip,
      icon: Icon(icon, size: 22),
      color: Theme.of(context).hintColor,
      visualDensity: VisualDensity.compact,
      padding: const EdgeInsets.all(10),
      constraints: const BoxConstraints(),
      onPressed: onTap,
    );
  }

  /// **زرٌّ واحدٌ يتبدّل: ميكروفونٌ ما دام الحقلُ فارغاً، وسهمٌ متى كُتب.**
  ///
  /// وكانا زرّين: ميكروفونٌ بين الأيقونات وسهمٌ في الطرف — والسهمُ
  /// يُكبَس والحقلُ فارغٌ فلا يقع شيء.
  ///
  /// و`ValueListenableBuilder` على المُراقِب وحدَه: `_onDraftChanged` لا
  /// يُعيد البناءَ إلّا عند تبدّل ذِكرِ المخاطَبين، ولو أُعيد بناءُ الشاشة
  /// كلِّها مع كلّ حرفٍ لَثقُلت المحادثةُ الطويلة.
  Widget _micOrSend() {
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: _textC,
      builder: (context, value, _) {
        final writing = value.text.trim().isNotEmpty;
        return Material(
          color: AppTheme.primaryColor,
          shape: const CircleBorder(),
          child: _CircleTap(
            onTap: writing ? _sendText : _toggleRecord,
            tooltip: writing ? 'إرسال' : 'تسجيل صوتي',
            child: Icon(writing ? Icons.send : Icons.mic,
                color: Colors.white, size: 22),
          ),
        );
      },
    );
  }
}

/// دائرةٌ تُكبَس بحجمٍ ثابت — والأثرُ يبقى داخل الدائرة لا يخرج مربّعاً
class _CircleTap extends StatelessWidget {
  const _CircleTap(
      {required this.onTap, required this.child, required this.tooltip});
  final VoidCallback onTap;
  final Widget child;
  final String tooltip;

  @override
  Widget build(BuildContext context) => Tooltip(
        message: tooltip,
        child: InkWell(
          onTap: onTap,
          customBorder: const CircleBorder(),
          child: SizedBox(width: 46, height: 46, child: Center(child: child)),
        ),
      );
}

/// نقطةٌ حمراء تنبض — تقول إنّ الميكروفون يعمل الآن.
///
/// وهي أوضحُ من كلمة «جارٍ التسجيل»: تُقرأ بلا قراءة، ويُرى توقّفُها
/// إن تعثّر شيء.
class _PulsingDot extends StatefulWidget {
  const _PulsingDot({required this.color});
  final Color color;

  @override
  State<_PulsingDot> createState() => _PulsingDotState();
}

class _PulsingDotState extends State<_PulsingDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: Tween<double>(begin: 0.25, end: 1).animate(_c),
        child: Container(
          width: 10,
          height: 10,
          decoration:
              BoxDecoration(color: widget.color, shape: BoxShape.circle),
        ),
      );
}

/// مشغّل ملاحظة صوتية بسيط
class _VoicePlayer extends StatefulWidget {
  final String messageId;
  final String url;
  final int? durationMs;

  /// أعمدةُ الصوت كما التُقطت عند التسجيل — وفارغةً تُرسَم مستوية
  final List<int> waveform;
  final Color tint;
  final AudioPlayer player;
  final ValueNotifier<String?> playingId;

  /// اسمُ الملاحظة التي يُطلَب تشغيلُها تلقائياً — تلتقطه صاحبتُه
  final ValueNotifier<String?> autoPlayId;

  /// يُنادى عند تمام الملاحظة ليُطلَب تشغيلُ التي تليها
  final ValueChanged<String> onFinished;

  const _VoicePlayer(
      {required this.messageId,
      required this.url,
      required this.durationMs,
      required this.waveform,
      required this.tint,
      required this.player,
      required this.playingId,
      required this.autoPlayId,
      required this.onFinished});

  @override
  State<_VoicePlayer> createState() => _VoicePlayerState();
}

class _VoicePlayerState extends State<_VoicePlayer> {
  /// السرعة المختارة تبقى بين الملاحظات: من أراد السماع مسرعاً أرادَه
  /// للتالية أيضاً، فلا يُعيد الضغط عند كل ملاحظة.
  static final ValueNotifier<double> _rate = ValueNotifier<double>(1.0);
  static const List<double> _rates = [1.0, 1.5, 2.0];

  StreamSubscription<Duration>? _posSub;
  StreamSubscription<Duration>? _durSub;
  Duration _pos = Duration.zero;
  Duration? _total;
  bool _paused = false;

  /// **الأصبعُ على الموجة الآن** — فلا يُصغى إلى موضع المشغّل.
  ///
  /// وبدونه يتنازعان: الأصبعُ يجرّ المؤشّر إلى موضعٍ، وحدثٌ من المشغّل
  /// في الطريق يردّه إلى حيث كان، فيرتجف حدُّ المسموع تحت الأصبع.
  bool _dragging = false;

  /// **رقمُ آخر قفزةٍ طُلبت** — به يُعرَف صاحبُ الحقّ في خفض الحارس.
  ///
  /// فالقفزُ عملٌ غيرُ متزامن، وكبستان سريعتان تُطلقان اثنتين: تسبق
  /// الأولى إلى `finally` فتخفض الحارسَ **والثانيةُ في الطريق**، فيعود
  /// موضعُ المشغّل يكتب على ما تحت الأصبع. فلا يخفضه إلّا آخرُهنّ.
  int _seekTicket = 0;

  bool get _mine => widget.playingId.value == widget.messageId;

  @override
  void initState() {
    super.initState();
    if (widget.durationMs != null && widget.durationMs! > 0) {
      _total = Duration(milliseconds: widget.durationMs!);
    }
    // المشغّل واحدٌ لكل الفقاعات، فتصل الأحداث إلى جميعها — ولا تعني
    // إلا صاحبة الملاحظة الجارية
    _posSub = widget.player.onPositionChanged.listen((p) {
      if (!mounted || !_mine || _dragging) return;
      setState(() => _pos = p);
    });
    _durSub = widget.player.onDurationChanged.listen((d) {
      if (!mounted || !_mine || d.inMilliseconds <= 0) return;
      setState(() => _total = d);
    });
    widget.playingId.addListener(_onOwnerChanged);
    widget.autoPlayId.addListener(_onAutoPlayAsked);
  }

  /// طُلبت هذه بعينها بعد تمام ما قبلها — فتُشغّل نفسَها
  void _onAutoPlayAsked() {
    if (!mounted) return;
    if (widget.autoPlayId.value != widget.messageId) return;
    // ولا يُمحى الطلبُ من هنا: المحوُ داخل المستمع يُطلق إخطاراً
    // متداخلاً في إخطار. والشاشةُ تمحوه بعد لحظةٍ على كلّ حال، ولا يُخطَر
    // المستمعُ إلا عند التبدّل — فلا يقع الالتقاطُ مرّتين.
    _toggle();
  }

  /// إن انتقل التشغيل إلى ملاحظةٍ أخرى، تعود هذه إلى أوّلها
  void _onOwnerChanged() {
    if (!mounted || _mine) return;
    if (_pos != Duration.zero || _paused || _dragging) {
      setState(() {
        _pos = Duration.zero;
        _paused = false;
        // ومن انتقل عنه التشغيلُ لا سحبَ معلَّقٌ عليه: لو بقي لَصَمّ
        // أذنَه عن موضع المشغّل إلى الأبد
        _dragging = false;
      });
    }
  }

  @override
  void dispose() {
    _posSub?.cancel();
    _durSub?.cancel();
    widget.playingId.removeListener(_onOwnerChanged);
    widget.autoPlayId.removeListener(_onAutoPlayAsked);
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_mine && !_paused) {
      await widget.player.pause();
      setState(() => _paused = true);
      return;
    }
    if (_mine && _paused) {
      await widget.player.resume();
      setState(() => _paused = false);
      return;
    }
    // تشغيل ملاحظة أخرى يوقف السابقة — والمؤشّر المشترك يُحدّث فقاعتها
    await widget.player.stop();
    widget.playingId.value = widget.messageId;
    setState(() {
      _pos = Duration.zero;
      _paused = false;
    });
    await widget.player.play(UrlSource(widget.url));
    // بعد play لا قبله: المشغّل يُعيد السرعة إلى الطبيعية مع كل مصدرٍ جديد
    await widget.player.setPlaybackRate(_rate.value);
    widget.player.onPlayerComplete.first.then((_) {
      if (!mounted) return;
      if (widget.playingId.value != widget.messageId) return;
      widget.playingId.value = null;
      setState(() {
        _pos = Duration.zero;
        _paused = false;
      });
      // ثمّ تُطلَب التي تليها — فمن يستمع إلى متتابعاتٍ لا يريد كبسةً
      // بين كلّ اثنتين
      widget.onFinished(widget.messageId);
    });
  }

  Future<void> _cycleRate() async {
    final next = _rates[(_rates.indexOf(_rate.value) + 1) % _rates.length];
    _rate.value = next;
    if (_mine) await widget.player.setPlaybackRate(next);
  }

  String _fmt(Duration d) {
    final m = d.inMinutes;
    final s = d.inSeconds % 60;
    return '$m:${s.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final total = _total ?? Duration.zero;
    final max = total.inMilliseconds.toDouble();
    final value = _pos.inMilliseconds.clamp(0, total.inMilliseconds).toDouble();

    return SizedBox(
      width: 226,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              ValueListenableBuilder<String?>(
                valueListenable: widget.playingId,
                builder: (context, playing, _) => IconButton(
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(),
                  icon: Icon(
                      (playing == widget.messageId && !_paused)
                          ? Icons.pause_circle
                          : Icons.play_circle,
                      color: widget.tint,
                      size: 32),
                  onPressed: _toggle,
                ),
              ),
              // **الموجةُ مكانَ الشريط.**
              //
              // والخطُّ لا يقول شيئاً عن الملاحظة: يبدو الصمتُ فيه كالكلام،
              // ولا يُعرَف موضعُ الجملة إلا بالسماع. والأعمدةُ تُري صاحبَها
              // أين علا الصوتُ وأين هدأ، فيقفز إلى موضعه من نظرة.
              //
              // وبلا مدّةٍ معلومة تُرسَم ولا تُلمَس: القفزُ إلى نسبةٍ من
              // مدّةٍ مجهولةٍ قفزٌ إلى لا شيء.
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: VoiceWave(
                    bars: widget.waveform,
                    progress: max > 0 ? (value / max) : 0,
                    color: widget.tint,
                    height: 30,
                    // والسحبُ يحرّك المؤشّرَ ولا يُخاطب المشغّل: القفزُ
                    // فيه عملٌ غيرُ متزامن، وسحبةٌ واحدةٌ كانت تُطلق
                    // عشراتِ الطلبات المتداخلة فيتلعثم الصوت
                    onScrub: max > 0
                        ? (fraction) => setState(() {
                              _dragging = true;
                              _pos = Duration(
                                  milliseconds: (max * fraction).round());
                            })
                        : null,
                    onSeek: max > 0
                        ? (fraction) async {
                            final to = Duration(
                                milliseconds: (max * fraction).round());
                            final ticket = ++_seekTicket;
                            // ويتقدّم الرسمُ قبل أن يُجيب المشغّل: من
                            // قفز يريد أن يرى قفزتَه لا أن ينتظرها
                            setState(() {
                              _dragging = true;
                              _pos = to;
                            });
                            // **ويُرفَع الحارسُ ولو رمى المشغّل**: هما
                            // نداءان إلى المنصّة (`play` و`seek`) قد
                            // يعطبان — رابطٌ متعثّرٌ أو ترميزٌ لا يُقرأ.
                            // ولو بقي الحارسُ مرفوعاً لَصَمَّت الفقاعةُ
                            // أذنَها عن موضع المشغّل **إلى الأبد**:
                            // يمضي الصوتُ ولا يمضي الرسم، ولا يعود
                            // إلّا أن ينتقل التشغيلُ إلى ملاحظةٍ أخرى
                            try {
                              // تقديمٌ قبل التشغيل: نُشغّل ثم نقفز
                              if (!_mine) await _toggle();
                              await widget.player.seek(to);
                            } finally {
                              // ولا يخفضه إلّا آخرُ من رفعه: من سبقته
                              // قفزةٌ أحدثُ يمضي ولا يمسّ الحارس
                              if (mounted && ticket == _seekTicket) {
                                setState(() => _dragging = false);
                              }
                            }
                          }
                        : null,
                  ),
                ),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(right: 4, left: 4, bottom: 2),
            child: Row(
              children: [
                Text(
                  max > 0 ? '${_fmt(_pos)} / ${_fmt(total)}' : '—',
                  style: TextStyle(
                      color: widget.tint.withValues(alpha: 0.8), fontSize: 11),
                ),
                const Spacer(),
                // زرّ السرعة: ١x ثم ١٫٥x ثم ٢x
                ValueListenableBuilder<double>(
                  valueListenable: _rate,
                  builder: (context, rate, _) => InkWell(
                    onTap: _cycleRate,
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: widget.tint.withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        rate == 1.0 ? '1x' : (rate == 1.5 ? '1.5x' : '2x'),
                        style: TextStyle(
                            color: widget.tint,
                            fontSize: 11,
                            fontWeight: FontWeight.bold),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// فقاعة فيديو.
///
/// لا يُهيَّأ المشغّل إلا عند أول ضغطة: محادثةٌ فيها عشرة مقاطع تُهيّئ
/// عشرة مشغّلات وتسحب كلَّ ذاك من الشبكة قبل أن يطلب أحدٌ شيئاً.
class _VideoBubble extends StatefulWidget {
  final String url;
  final Color tint;
  const _VideoBubble({required this.url, required this.tint});

  @override
  State<_VideoBubble> createState() => _VideoBubbleState();
}

class _VideoBubbleState extends State<_VideoBubble> {
  VideoPlayerController? _controller;
  bool _loading = false;
  String? _error;
  String? _detail;

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    if (_loading || widget.url.isEmpty) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    final c = VideoPlayerController.networkUrl(Uri.parse(widget.url));
    try {
      await c.initialize();
      if (!mounted) {
        await c.dispose();
        return;
      }
      setState(() {
        _controller = c;
        _loading = false;
      });
      await c.play();
      c.addListener(_tick);
    } catch (e) {
      await c.dispose();
      if (!mounted) return;
      // سبب العطل يُحفظ: «تعذّر التشغيل» وحدها لا تدلّ على شيء، وأكثر
      // ما يقع أن يكون ترميز المقطع (HEVC مثلاً) لا يفكّه جهاز المستقبِل
      setState(() {
        _loading = false;
        _error = 'تعذّر تشغيل المقطع';
        _detail = e.toString();
      });
    }
  }

  void _tick() {
    if (mounted) setState(() {});
  }

  String _fmt(Duration d) {
    final m = d.inMinutes;
    final s = d.inSeconds % 60;
    return '$m:${s.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;

    if (c == null || !c.value.isInitialized) {
      // قبل التشغيل: مربّعٌ بزرّ، ولا شيء يُحمَّل من الشبكة
      return GestureDetector(
        onTap: _start,
        child: Container(
          width: 220,
          height: 140,
          decoration: BoxDecoration(
            color: Colors.black.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Center(
            child: _loading
                ? const SizedBox(
                    width: 26,
                    height: 26,
                    child: CircularProgressIndicator(
                        strokeWidth: 2.4, color: Colors.white),
                  )
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.play_circle_fill,
                          color: Colors.white, size: 46),
                      if (_error != null) ...[
                        const SizedBox(height: 6),
                        Text(_error!,
                            style: const TextStyle(
                                color: Colors.white70, fontSize: 11)),
                        const SizedBox(height: 4),
                        // مخرجٌ حين يعجز مشغّل التطبيق: مشغّل النظام
                        // يفكّ ترميزاتٍ لا يفكّها هو
                        Wrap(
                          alignment: WrapAlignment.center,
                          children: [
                            TextButton(
                              style: TextButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8),
                                  minimumSize: Size.zero,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap),
                              onPressed: () => openLink(context, widget.url),
                              child: const Text('فتح خارج التطبيق',
                                  style: TextStyle(
                                      color: Colors.white, fontSize: 11)),
                            ),
                            TextButton(
                              style: TextButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8),
                                  minimumSize: Size.zero,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap),
                              onPressed: () => showDialog<void>(
                                context: context,
                                builder: (ctx) => AlertDialog(
                                  title: const Text('سبب التعذّر'),
                                  content: SingleChildScrollView(
                                    child: SelectableText(
                                        _detail ?? 'بلا تفصيل',
                                        style: const TextStyle(fontSize: 12)),
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.pop(ctx),
                                      child: const Text('حسناً'),
                                    ),
                                  ],
                                ),
                              ),
                              child: const Text('التفاصيل',
                                  style: TextStyle(
                                      color: Colors.white70, fontSize: 11)),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
          ),
        ),
      );
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: SizedBox(
            width: 220,
            child: AspectRatio(
              aspectRatio:
                  c.value.aspectRatio == 0 ? 16 / 9 : c.value.aspectRatio,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  VideoPlayer(c),
                  // الضغط على الصورة نفسها يوقف ويستأنف
                  GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () =>
                        c.value.isPlaying ? c.pause() : c.play(),
                    child: c.value.isPlaying
                        ? const SizedBox.expand()
                        : Container(
                            color: Colors.black26,
                            child: const Center(
                              child: Icon(Icons.play_circle_fill,
                                  color: Colors.white, size: 46),
                            ),
                          ),
                  ),
                ],
              ),
            ),
          ),
        ),
        SizedBox(
          width: 220,
          child: VideoProgressIndicator(
            c,
            allowScrubbing: true,
            padding: const EdgeInsets.symmetric(vertical: 6),
            colors: VideoProgressColors(
              playedColor: widget.tint,
              bufferedColor: widget.tint.withValues(alpha: 0.3),
              backgroundColor: widget.tint.withValues(alpha: 0.15),
            ),
          ),
        ),
        Text(
          '${_fmt(c.value.position)} / ${_fmt(c.value.duration)}',
          style:
              TextStyle(color: widget.tint.withValues(alpha: 0.8), fontSize: 11),
        ),
      ],
    );
  }
}

/// معاينة ملصقٍ جاهز في اللوحة.
///
/// تُرسم بودجات لا بالصورة المولَّدة: توليد اثني عشر ملصقاً عند كل فتحٍ
/// للوحة عملٌ لا يُرى أثره — والصورة لا تلزم إلا عند الإرسال.
class _PresetStickerTile extends StatelessWidget {
  final QuranSticker sticker;

  const _PresetStickerTile({required this.sticker});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: sticker.background,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: sticker.foreground, width: 2),
      ),
      padding: const EdgeInsets.all(6),
      alignment: Alignment.center,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            sticker.text,
            textAlign: TextAlign.center,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: sticker.foreground,
              fontSize: sticker.text.length > 26 ? 10 : 13,
              fontWeight: FontWeight.bold,
              height: 1.4,
            ),
          ),
          if (sticker.subtitle.isNotEmpty)
            Text(
              sticker.subtitle,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: sticker.foreground.withValues(alpha: 0.75),
                fontSize: 9,
              ),
            ),
        ],
      ),
    );
  }
}
