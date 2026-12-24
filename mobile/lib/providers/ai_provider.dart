import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/material.dart';

import '../models/ai_access.dart';
import '../models/recitation_check.dart';
import '../models/recite_days.dart';
import '../models/tajweed.dart';
import '../models/wake_call.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// اشتراكُ «شيخي AI» ورصيدُه.
class AiProvider with ChangeNotifier {
  final ApiService _api = ApiService();

  AiAccess _access = const AiAccess();
  bool _loading = false;
  String? _error;

  AiAccess get access => _access;
  bool get isLoading => _loading;
  String? get error => _error;
  bool get allowed => _access.allowed;

  Future<void> fetchStatus() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final region = _region;
      final res = await _api.get(
        '/ai/status',
        requiresAuth: true,
        queryParams: region == null ? null : {'regionCode': region},
      );
      if (res['success'] == true) {
        _access = AiAccess.fromJson(Map<String, dynamic>.from(res['data'] as Map));
      } else {
        _error = res['message']?.toString();
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب حالة الاشتراك';
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  // ===== الهدف اليومي وأيام المواظبة =====

  ReciteSummary _recite = const ReciteSummary();
  bool _reciteLoaded = false;

  ReciteSummary get recite => _recite;

  /// هل وصلت المواظبةُ مرّةً؟ — تُفرَّق بها الشاشةُ بين «لا شيءَ بعد»
  /// و«لم يصل بعد»، فلا يُعرَض صفرٌ على من انقطع اتصالُه
  bool get reciteLoaded => _reciteLoaded;

  /// فارقُ توقيت الجهاز بالدقائق — به يقسم الخادمُ الأيام.
  ///
  /// ويُرسَل في كل نداء لا يُحفَظ: من سافر تغيّر يومُه، ومن حُفظ فارقُه
  /// عند التسجيل انقطعت سلسلتُه في أوّل سفرة.
  int get _offset => DateTime.now().timeZoneOffset.inMinutes;

  /// رمزُ بلد الجهاز — **به يُعرَف مستحقُّ المجّان بحكم رخصة النموذج.**
  ///
  /// والرخصةُ تُجيز «الطرقَ المعقولةَ تجارياً» ومنها لغةُ الجهاز، وهي
  /// أقلُّها تطفّلاً: لا موقعَ ولا إذنَ يُطلَب من المستخدم. ومن لم يكن
  /// في لغته بلدٌ أُرسل فراغاً، والخادمُ يُعطي المجّان عند الجهل.
  String? get _region {
    final code = PlatformDispatcher.instance.locale.countryCode;
    if (code == null || code.trim().length != 2) return null;
    return code.trim().toUpperCase();
  }

  Future<void> fetchRecite() async {
    try {
      final res = await _api.get(
        '/ai/recite-days',
        requiresAuth: true,
        queryParams: {'utcOffsetMinutes': '$_offset'},
      );
      if (res['success'] == true) {
        _recite = ReciteSummary.fromJson(
          Map<String, dynamic>.from(res['data'] as Map),
        );
        _reciteLoaded = true;
        notifyListeners();
      }
    } catch (_) {
      // المواظبةُ زينةُ الشاشة لا عمادُها: من تعذّرت عليه لا تُعرَض له
      // رسالةُ خطأٍ تحجب ما جاء يفعله
    }
  }

  /// تسجيلُ مدى آياتٍ تُلي — من تسميعٍ مصحَّح (`check`) أو قراءةٍ مع
  /// القارئ (`read`). ويعود عددُ ما أُضيف جديداً، و`null` إن تعذّر.
  /// تحليلُ مدود تلاوةٍ مُسجَّلة — **وهو مدفوع.**
  ///
  /// التسجيلُ يُرفَع بترميز base64 ويُفرَّغ في نموذجٍ يُحاسِب على ثوانيه،
  /// فالخادمُ يحرسه بحارس الاشتراك. و`402` ترجع كما هي ليُعرَض بابُ
  /// الاشتراك لا رسالةُ عطل.
  ///
  /// والمهلةُ دقيقتان ولا يُعاد الطلب: من أعاده أنفق ثمنَ تحليلين.
  Future<TajweedReport?> analyzeTajweed({
    required int surah,
    required int from,
    required int to,
    required String audioBase64,
    String mimeType = 'audio/wav',
  }) async {
    _error = null;
    try {
      final res = await _api.post(
        '/ai/tajweed',
        {
          'surah': surah,
          'from': from,
          'to': to,
          'audio': audioBase64,
          'mimeType': mimeType,
          if (_region != null) 'regionCode': _region,
        },
        requiresAuth: true,
        timeout: const Duration(minutes: 2),
      );
      if (res['success'] != true) {
        _error = res['message']?.toString();
        notifyListeners();
        return null;
      }
      return TajweedReport.fromJson(
        Map<String, dynamic>.from(res['data'] as Map),
      );
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return null;
    } catch (_) {
      _error = 'تعذّر تحليلُ التجويد';
      notifyListeners();
      return null;
    }
  }

  /// إقرارُ العضو أنه لا يستطيع الدفع — سبيلُ الرخصة المجّاني.
  ///
  /// **ولا يُسأل عن سببٍ ولا يُراجَع**: الرخصةُ تشترط سبيلاً بسيطاً بلا
  /// تحقّقٍ ولا مراجعةِ دعم. ويُعاد جلبُ الحال بعده ليُرى أنّ البابَ
  /// فُتح.
  Future<String?> declareCannotAfford(bool cannotAfford) async {
    try {
      final res = await _api.patch(
        '/ai/free-access',
        {'cannotAfford': cannotAfford},
        requiresAuth: true,
      );
      if (res['success'] != true) {
        return res['message']?.toString() ?? 'حدث خطأ';
      }
      await fetchStatus();
      return null;
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر حفظُ الإقرار';
    }
  }

  Future<int?> markRecited({
    required int surah,
    required int from,
    required int to,
    required String source,
  }) async {
    try {
      final res = await _api.post(
        '/ai/recite-days',
        {
          'surah': surah,
          'from': from,
          'to': to,
          'source': source,
          'utcOffsetMinutes': _offset,
        },
        requiresAuth: true,
      );
      if (res['success'] != true) return null;
      final data = Map<String, dynamic>.from(res['data'] as Map);
      _recite = ReciteSummary.fromJson(data);
      _reciteLoaded = true;
      notifyListeners();
      return (data['added'] as num?)?.toInt() ?? 0;
    } on AppException catch (e) {
      _error = e.message;
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<bool> setDailyGoal(int goal) async {
    try {
      final res = await _api.patch(
        '/ai/recite-days/goal',
        {'goal': goal, 'utcOffsetMinutes': _offset},
        requiresAuth: true,
      );
      if (res['success'] != true) return false;
      _recite = ReciteSummary.fromJson(
        Map<String, dynamic>.from(res['data'] as Map),
      );
      _reciteLoaded = true;
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  // ===== منبّه الصلاة بالاتصال =====

  List<WakeCall> _alarms = const [];

  /// هل تهيّأ الاتصال الصوتي في الخادم؟ — تُعطَّل الميزةُ إن لم يتهيّأ،
  /// فلا يجدول أحدٌ منبّهاً لا يرنّ
  bool _voiceReady = false;

  List<WakeCall> get alarms => _alarms;
  bool get voiceReady => _voiceReady;

  /// هل تعذّر جلبُ المنبّهات؟ — تُفرَّق بها الشاشةُ بين «لا منبّهات» و«لم
  /// تصل». وبدونها يرى من انقطع اتصالُه شاشةً تقول «لا منبّهات بعد»
  /// فيظنّ أنها ضاعت.
  bool _alarmsFailed = false;
  bool get alarmsFailed => _alarmsFailed;

  Future<void> fetchAlarms() async {
    try {
      final res = await _api.get('/ai/wake-calls', requiresAuth: true);
      if (res['success'] == true) {
        final data = Map<String, dynamic>.from(res['data'] as Map);
        _alarms = (data['alarms'] as List? ?? const [])
            .map((e) => WakeCall.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList();
        _voiceReady = data['voiceReady'] == true;
        _alarmsFailed = false;
        _error = null;
        _syncOffsets();
      } else {
        _alarmsFailed = true;
        _error = res['message']?.toString() ?? 'تعذّر جلب المنبّهات';
      }
    } on AppException catch (e) {
      _alarmsFailed = true;
      _error = e.message;
    } catch (_) {
      _alarmsFailed = true;
      _error = 'تعذّر جلب المنبّهات';
    } finally {
      // في كل الأحوال: النجاحُ والفشلُ كلاهما يُغيّر ما تعرضه الشاشة
      notifyListeners();
    }
  }

  /// مواءمةُ فارق التوقيت مع ساعة الجهاز.
  ///
  /// الفارق يُلتقَط يوم الجدولة، ثم يأتي التوقيت الصيفي فيتغيّر — فيرنّ
  /// منبّهُ الفجر قبل وقته بساعةٍ أو بعده، ولا يدري صاحبُه لماذا. فيُقاس
  /// عند كل قراءةٍ ويُصحَّح ما اختلف، بلا سؤالٍ ولا إزعاج.
  ///
  /// ومن سافر يجد منبّهه على توقيت بلده الجديد — وذاك المقصود: الساعة
  /// التي اختارها ساعةُ حائطٍ لا لحظةٌ في الزمن.
  void _syncOffsets() {
    final device = DateTime.now().timeZoneOffset.inMinutes;
    final drifted =
        _alarms.where((a) => a.utcOffsetMinutes != device).toList();
    if (drifted.isEmpty) return;
    for (final alarm in drifted) {
      _api.patch('/ai/wake-calls/${alarm.id}',
          {'utcOffsetMinutes': device}, requiresAuth: true).catchError(
        // مواءمةٌ صامتة: تعذّرُها لا يُعرَض، وتُعاد في القراءة التالية
        (_) => <String, dynamic>{},
      );
    }
  }

  /// مُدُنُ الحساب وطرائقُه — تُجلَب مرّةً وتُحفَظ في الذاكرة.
  ///
  /// **ومن الخادم لا من التطبيق**، كجدول القرّاء: مدينةٌ تُزاد وإحداثيٌّ
  /// يُصحَّح — ولا يُنتظَر لذلك إصدارٌ في المتجر.
  List<PrayerLocation> _locations = const [];
  List<NamedOption> _methods = const [];
  List<NamedOption> _madhabs = const [];

  List<PrayerLocation> get prayerLocations => _locations;
  List<NamedOption> get calcMethods => _methods;
  List<NamedOption> get madhabs => _madhabs;

  Future<void> fetchAlarmOptions() async {
    if (_locations.isNotEmpty) return;
    try {
      final res = await _api.get('/ai/wake-calls/options', requiresAuth: true);
      if (res['success'] != true) return;
      final data = Map<String, dynamic>.from(res['data'] as Map);
      _locations = (data['locations'] as List? ?? const [])
          .map((e) => PrayerLocation.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      _methods = (data['methods'] as List? ?? const [])
          .map((e) => NamedOption.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      _madhabs = (data['madhabs'] as List? ?? const [])
          .map((e) => NamedOption.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      notifyListeners();
    } catch (_) {
      // تعذّرُ الجلب لا يُعرَض: الشاشةُ تعرض «ساعةً محدّدة» وحدها حينئذٍ
    }
  }

  /// جدولةُ منبّه. وفارقُ التوقيت يُؤخذ من ساعة الجهاز نفسها: الخادم
  /// قد يكون في قارّةٍ أخرى، فلو قيس عليه لرنّ هاتفُ الفجر ظهراً.
  ///
  /// و`mode` وجهُه: `prayer` يحسب الخادمُ وقتَه كلَّ يومٍ من الموقع،
  /// و`fixed` ساعةٌ كتبها بيده لغرضٍ آخر.
  Future<bool> addAlarm({
    required String phoneNumber,
    required String time,
    String prayer = 'fajr',
    String mode = 'fixed',
    String label = '',
    double? latitude,
    double? longitude,
    String cityLabel = '',
    String method = 'jordan',
    String madhab = 'shafi',
    int offsetMinutes = 0,
    List<String> days = const [],
    int retryMinutes = 10,
    int retryEveryMinutes = 2,
  }) async {
    _error = null;
    try {
      final res = await _api.post('/ai/wake-calls', {
        'phoneNumber': phoneNumber,
        'time': time,
        'prayer': prayer,
        'mode': mode,
        'label': label,
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
        'cityLabel': cityLabel,
        'method': method,
        'madhab': madhab,
        'offsetMinutes': offsetMinutes,
        'days': days,
        'retryMinutes': retryMinutes,
        'retryEveryMinutes': retryEveryMinutes,
        'utcOffsetMinutes': DateTime.now().timeZoneOffset.inMinutes,
      }, requiresAuth: true);
      if (res['success'] == true) {
        await fetchAlarms();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّرت الجدولة';
      return false;
    }
  }

  Future<bool> setAlarmActive(String id, bool active) async {
    try {
      final res = await _api.patch(
          '/ai/wake-calls/$id', {'isActive': active}, requiresAuth: true);
      if (res['success'] == true) {
        await fetchAlarms();
        return true;
      }
      _error = res['message']?.toString() ?? 'تعذّر الحفظ';
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر الحفظ';
    }
    // المفتاحُ يعود إلى ما كان: بلا هذا يبقى معروضاً على حالٍ لم تُحفظ
    notifyListeners();
    return false;
  }

  Future<bool> deleteAlarm(String id) async {
    try {
      final res =
          await _api.delete('/ai/wake-calls/$id', requiresAuth: true);
      if (res['success'] == true) {
        _alarms = _alarms.where((a) => a.id != id).toList();
        notifyListeners();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } catch (_) {
      _error = 'تعذّر الحذف';
      return false;
    }
  }

  /// «استيقظت» — يُسكت الإلحاح من التطبيق.
  ///
  /// ومن استيقظ بالهاتف في يده لا يُعقَل أن يُنتظَر منه أن يردّ على
  /// مكالمةٍ ليسكت الرنين.
  Future<bool> markAwake(String id) async {
    try {
      final res = await _api.post(
          '/ai/wake-calls/$id/awake', const {}, requiresAuth: true);
      if (res['success'] == true) {
        await fetchAlarms();
        return true;
      }
      return false;
    } catch (_) {
      _error = 'تعذّر إيقاف الاتصال';
      return false;
    }
  }

  /// مقابلةُ ما تلاه الطالب بما كان مطلوباً منه.
  ///
  /// **والحسابُ في الخادم لا في النموذج**: النموذجُ يُهلوس فيُصحّح آيةً
  /// بما ليس منها، ويختلف جوابُه في المرّتين على التلاوة الواحدة. وهذه
  /// مسافةُ تحريرٍ على مستوى الكلمات: جوابُها واحدٌ لا يتغيّر.
  Future<RecitationCheck?> checkRecitation({
    required String expected,
    required String actual,
  }) async {
    _error = null;
    try {
      final res = await _api.post(
        '/ai/check-recitation',
        {'expected': expected, 'actual': actual},
        requiresAuth: true,
      );
      if (res['success'] == true) {
        return RecitationCheck.fromJson(
            Map<String, dynamic>.from(res['data'] as Map));
      }
      _error = res['message']?.toString() ?? 'تعذّرت المقابلة';
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّرت مقابلة التلاوة';
    }
    notifyListeners();
    return null;
  }

}
