import 'package:flutter/material.dart';

import '../models/plan_schedule.dart';
import '../models/term_plan.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// إدارة الخطط الدراسية: العامة للدار والفردية لكل طالب.
class StudyPlanProvider with ChangeNotifier {
  final ApiService _api = ApiService();

  List<Map<String, dynamic>> _plans = [];
  bool _isLoading = false;
  String? _error;

  List<Map<String, dynamic>> get plans => _plans;
  bool get isLoading => _isLoading;
  String? get error => _error;

  static const periodNames = {
    'weekly': 'أسبوعية',
    'monthly': 'شهرية',
    'term': 'فصلية',
  };

  static const semesterKindNames = {
    'below': 'أقل من حدّ الأجزاء',
    'atOrAbove': 'الحدّ فأكثر',
    'any': 'كل الطلاب',
  };

  /// الخطط العامة للدار
  /// الحلقة التي نعرض خططها (null = خطط الدار العامة)
  String? _groupId;
  String? get groupId => _groupId;
  void setGroup(String? id) => _groupId = id;

  Future<void> fetchPlans() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _api.get(
        '/study-plans',
        requiresAuth: true,
        queryParams: _groupId == null
            ? null
            : {'scope': 'group', 'group': _groupId!},
      );
      if (res['success'] == true) {
        _plans = (res['data'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'حدث خطأ في جلب الخطط';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// الخطط الفصلية العامة للدار — تُشتقّ منها خططُ الحلقات.
  ///
  /// طلبٌ مستقلٌّ لا يمسّ `plans`: شاشةُ خطة الحلقة تعرض خططَ حلقتها
  /// وتحتاج في الوقت نفسه أن تُري الشيخ خططَ الدار ليختار منها أمّاً،
  /// فلو كتبت هذه فوق تلك لاختفت قائمتُه تحت يده.
  /// **جدولُ السور** — رقمُها واسمُها، يُطلَب من الخادم لا يُكتَب هنا.
  ///
  /// فجدولٌ من مئةٍ وأربع عشرة يُكتب مرّتين يفترقان يوماً، ولا يُدرى
  /// أيُّهما الصواب — والخادمُ يُسمّي والتطبيقُ يعرض.
  ///
  /// **ويُحفَظ في الذاكرة بعد أوّل طلب**: ثابتٌ لا يتبدّل، فلا يُسأل
  /// عنه كلّما فُتحت استمارة.
  List<Map<String, dynamic>>? _surahs;

  /// **والطلبُ الواحدُ يكفي المحرّرَين.** فمحرّرا الحفظ والمراجعة
  /// يُحمَّلان في الإطار نفسِه، فيسبق كلاهما حفظَ الآخر ويسأل الشبكةَ
  /// مرّتين. فيُحفَظ الطلبُ نفسُه لا نتيجتُه وحدَها.
  Future<List<Map<String, dynamic>>>? _surahsInFlight;

  Future<List<Map<String, dynamic>>> fetchSurahs() {
    if (_surahs != null) return Future.value(_surahs!);
    return _surahsInFlight ??= _fetchSurahs()
      ..whenComplete(() => _surahsInFlight = null);
  }

  Future<List<Map<String, dynamic>>> _fetchSurahs() async {
    try {
      final res = await _api.get('/study-plans/surahs', requiresAuth: true);
      if (res['success'] == true) {
        final list = (res['data']?['surahs'] as List? ?? const [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        // ولا يُحفَظ ردٌّ فارغ: لو حُفظ لَبقي الباب معطّلاً إلى أن
        // يُغلَق التطبيق، ولو كان تعذّرَ الشبكةِ لحظةً
        if (list.isNotEmpty) _surahs = list;
        return list;
      }
    } catch (_) {
      // قائمةُ اختيارٍ لا أكثر: تعذّرُها يُبقي الإدخالَ بالرقم
    }
    return const [];
  }

  Future<List<Map<String, dynamic>>> fetchTermPlans() async {
    try {
      final res = await _api.get(
        '/study-plans',
        requiresAuth: true,
        queryParams: const {'period': 'term', 'active': 'true'},
      );
      if (res['success'] == true) {
        return (res['data'] as List? ?? const [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {
      // قائمةُ اختيارٍ لا أكثر: تعذّرُها لا يمنع إنشاء خطةٍ بلا أمّ
    }
    return const [];
  }

  /// نصيبُ الأسبوع الذي تقتضيه خطةُ حلقةٍ بعينها.
  ///
  /// قراءةٌ مجرّدة لا تمسّ `plans` ولا `_groupId`: شاشةُ الحلقة تحتاج
  /// الرقمَ لتعرضه عند اختيار الأيام، فلو استعملت `fetchPlans` لبدّلت
  /// نطاقَ المزوّد المشترك — فتجد شاشةُ خطط الدار خططَ حلقةٍ مكانها.
  Future<int?> groupMeetingsPerWeek(String groupId) async {
    try {
      final res = await _api.get(
        '/study-plans',
        requiresAuth: true,
        queryParams: {'scope': 'group', 'group': groupId, 'active': 'true'},
      );
      if (res['success'] != true) return null;
      for (final raw in res['data'] as List? ?? const []) {
        final plan = Map<String, dynamic>.from(raw as Map);
        final term = plan['term'];
        if (term is Map && term['meetingsPerWeek'] != null) {
          return int.tryParse('${term['meetingsPerWeek']}');
        }
      }
    } catch (_) {
      // إرشادٌ لا أكثر: تعذّرُه لا يمنع اختيار المواعيد
    }
    return null;
  }

  /// خطة طالب الفعّالة (فردية إن وُجدت، وإلا العامة حسب نوع فصله)
  Future<Map<String, dynamic>?> fetchStudentPlan(String studentId) async {
    try {
      final res =
          await _api.get('/study-plans/student/$studentId', requiresAuth: true);
      if (res['success'] == true) {
        return Map<String, dynamic>.from(res['data'] as Map);
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'حدث خطأ في جلب خطة الطالب';
    }
    return null;
  }

  /// إنشاء خطة. [studentId] يُمرَّر للخطة الفردية فقط.
  Future<bool> createPlan({
    required String title,
    required String period,
    String scope = 'institute',
    String semesterKind = 'any',
    String? studentId,
    /// حلقةُ الخطة الفردية — تُخصِّصها بحلقةٍ من حلقات الطالب
    String? studentGroupId,
    /// «بها يُقاس ترتيبُه الشهريّ» — للمدير والمشرف، وللشهرية وحدها
    bool? isPrimary,
    int? pages,
    int? parts,
    int? sessions,
    List<String> surahs = const [],
    String notes = '',
    DateTime? startDate,
    DateTime? endDate,
    PlanTrack? memorize,
    PlanTrack? review,
    TermInfo? term,
    String? parentId,
  }) async {
    _error = null;
    try {
      final res = await _api.post('/study-plans', {
        'title': title,
        'period': period,
        'scope': scope,
        if (scope == 'group' && _groupId != null) 'group': _groupId,
        'semesterKind': semesterKind,
        if (studentId != null) 'student': studentId,
        // وحلقةُ الفردية: بها تُطبَّق في حلقةٍ دون أخرى
        if (scope == 'student' && studentGroupId != null)
          'group': studentGroupId,
        if (isPrimary != null) 'isPrimary': isPrimary,
        // النسب إلى الخطة الأمّ: به تُستورَد حدودُ الفصل مرةً واحدة
        if (parentId != null) 'parent': parentId,
        if (term != null) 'term': term.toJson(),
        'targets': {
          'pages': pages,
          'parts': parts,
          'sessions': sessions,
          'surahs': surahs,
        },
        // مسارا الجدول — يُرسلان معاً أو لا يُرسلان: الخادم يستبدل
        // `tracks` كاملاً، فإرسال أحدهما وحده يمحو الآخر
        if (memorize != null || review != null)
          'tracks': {
            'memorize': (memorize ?? const PlanTrack()).toJson(),
            'review': (review ?? const PlanTrack()).toJson(),
          },
        'notes': notes,
        'startDate': startDate?.toIso8601String(),
        'endDate': endDate?.toIso8601String(),
      }, requiresAuth: true);
      if (res['success'] == true) {
        // والفرديّةُ يُولَّد جدولُها في الخادم ساعةَ تُحفَظ، فيُقرأ ما وقع
        lastAssignNotices = _collapseNotices(res['notices'] as List?);
        lastScheduled = (res['scheduled'] as num?)?.toInt() ?? 0;
        if (scope == 'institute' || scope == 'group') await fetchPlans();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إنشاء الخطة';
      return false;
    }
  }

  /// تعديل خطةٍ قائمة.
  ///
  /// لا يُرسَل إلا ما تغيّر: الخادم يستبدل `tracks` و`term` كاملَين، فمن
  /// أرسل أحدَهما وهو لا يقصده محا ما فيه.
  Future<bool> updatePlan(
    String id, {
    String? title,
    String? notes,
    bool? isActive,
    DateTime? startDate,
    DateTime? endDate,
    TermInfo? term,
    PlanTrack? memorize,
    PlanTrack? review,
    /// حلقةُ الخطة الفردية — تُبدَّل بعد إنشائها كذلك
    String? studentGroupId,
    /// «بها يُقاس ترتيبُه الشهريّ» — تُوضَع وتُرفَع بعد الإنشاء
    bool? isPrimary,
  }) async {
    _error = null;
    try {
      final res = await _api.put('/study-plans/$id', {
        if (title != null) 'title': title,
        if (studentGroupId != null) 'group': studentGroupId,
        if (isPrimary != null) 'isPrimary': isPrimary,
        if (notes != null) 'notes': notes,
        if (isActive != null) 'isActive': isActive,
        if (startDate != null) 'startDate': startDate.toIso8601String(),
        if (endDate != null) 'endDate': endDate.toIso8601String(),
        if (term != null) 'term': term.toJson(),
        if (memorize != null || review != null)
          'tracks': {
            'memorize': (memorize ?? const PlanTrack()).toJson(),
            'review': (review ?? const PlanTrack()).toJson(),
          },
      }, requiresAuth: true);
      if (res['success'] == true) {
        // وبه تُستدرَك فرديّةٌ كُتبت قبل أن يُولَّد جدولُها: الحفظُ
        // يُنشئه، ولا يمسّ جدولاً جارياً
        lastAssignNotices = _collapseNotices(res['notices'] as List?);
        lastScheduled = (res['scheduled'] as num?)?.toInt() ?? 0;
        await fetchPlans();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في تحديث الخطة';
      return false;
    }
  }

  /// مؤشرات أداء خطة — ما أُنجز من أهدافها وأين موضعُها من الزمن
  Future<PlanKpis?> fetchKpis(String planId) async {
    _error = null;
    try {
      final res =
          await _api.get('/study-plans/$planId/kpis', requiresAuth: true);
      if (res['success'] == true) {
        return PlanKpis.fromJson(Map<String, dynamic>.from(res['data'] as Map));
      }
      _error = res['message']?.toString();
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر حساب المؤشرات';
    }
    return null;
  }

  /// لقاءات الطالب بطاقاتٍ — الحفظ والمراجعة مجموعان في كل لقاء
  Future<MeetingsReport?> fetchMeetings(String studentId) async {
    _error = null;
    try {
      final res = await _api.get('/plan-progress/meetings/$studentId',
          requiresAuth: true);
      if (res['success'] == true) {
        return MeetingsReport.fromJson(
            Map<String, dynamic>.from(res['data'] as Map));
      }
      _error = res['message']?.toString();
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب اللقاءات';
    }
    return null;
  }

  Future<bool> deletePlan(String id) async {
    _error = null;
    try {
      final res = await _api.delete('/study-plans/$id', requiresAuth: true);
      if (res['success'] == true) {
        _plans.removeWhere((p) => '${p['_id']}' == id);
        notifyListeners();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في حذف الخطة';
      return false;
    }
  }

  /// تعيين فصل الطالب (تجاوز عدد الأشهر/اللقاءات لهذا الطالب)
  Future<bool> assignSemester(String studentId,
      {int? months, int? sessions}) async {
    _error = null;
    try {
      final res = await _api.put('/users/$studentId/semester', {
        'months': months,
        'sessions': sessions,
      }, requiresAuth: true);
      return res['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في تعيين الفصل';
      return false;
    }
  }

  // ===== جدول الخطة =====

  /// معاينة جدولٍ قبل إسناده — لا تكتب شيئاً في القاعدة، فيجرّب بها
  /// الشيخ الكميات (صفحة أو صفحتان أو ثلاث) قبل أن يُلزم بها طلابه
  ///
  /// و[meetings] يُمرَّر في النمط الكمّي: عددُ لقاءات الفصل يأتي من خطة
  /// الحلقة لا من المسار، فيُعطى صراحةً حتى تُري المعاينةُ ما سيقع فعلاً.
  /// **كم صفحةً في اللقاء ليبلغ الطالبُ آخرَ المدى مع آخرِ لقاء؟**
  ///
  /// ويُحسَب في الخادم لا هنا: كتلُ الاختبارات تتبع حدودَ الأجزاء،
  /// والأجزاءُ متفاوتة — وجدولُها لا يُكرَّر في التطبيق.
  ///
  /// و`fits` تقول أيسعُ الفصلُ ذلك بأوسع مكيال، فإن لم يسعه عُرض
  /// للشيخ كم لقاءً يلزمه.
  Future<({double pace, int meetingsNeeded, bool fits})?> suggestPace({
    required String unit,
    required int from,
    required int to,
    required int testsPerPart,
    required int meetings,
    required List<double> allowed,
  }) async {
    try {
      final res = await _api.post('/plan-progress/pace', {
        'unit': unit,
        'from': from,
        'to': to,
        'testsPerPart': testsPerPart,
        'meetings': meetings,
        // **سلَّمُ الشاشة نفسُه** — فلا يُقترَح ما لا يُعرَض له خيار.
        // وكان يُرسَل سقفُه وحدَه، والسلَّمُ متفاوتُ الدرجات فوق
        // الخمسة، فكان يُردّ ما بين درجتين فلا يُوافقه خيارٌ معروض
        'allowed': allowed,
      }, requiresAuth: true);
      if (res['success'] != true) return null;
      final d = res['data'];
      final pace = (d?['pagesPerMeeting'] as num?)?.toDouble();
      final need = (d?['meetingsNeeded'] as num?)?.toInt();
      if (pace == null || need == null) return null;
      return (pace: pace, meetingsNeeded: need, fits: d['fits'] == true);
    } catch (_) {
      // اقتراحٌ لا إلزام: تعذّرُه يُبقي ما اختاره الشيخُ بيده
      return null;
    }
  }

  Future<List<PlanItem>?> previewSchedule(PlanTrack track,
      {int? meetings}) async {
    _error = null;
    try {
      final body = track.isQuantity
          ? {
              'mode': 'quantity',
              // الوحدة تُرسَل: «يبدأ بالجزء ٢» غير «يبدأ بالصفحة ٢»،
              // والخادم يحوّلها كما يحوّلها عند الإسناد
              'unit': track.unit,
              'firstPage': track.from,
              'amount': track.amount,
              'amountUnit': track.amountUnit,
              'meetings': meetings ?? track.meetings,
              // بهما تعرف المعاينةُ أنّ لا نقطةَ بدايةٍ واحدة، وأنّ
              // الترتيبَ قد يكون نازلاً — وكانت تجهلهما فتُري جدولاً
              // غيرَ الذي يُسنَد
              'startFrom': track.startFrom,
              'direction': track.direction,
              // ومكيالُ القسمة: بدونه تُري المعاينةُ لقاءاتٍ فارغة
              // والجدولُ المُسنَد يقسمها آيات
              'splitBy': track.splitBy,
            }
          : {
              'unit': track.unit,
              'from': track.from,
              'to': track.to,
              'pagesPerMeeting': track.pagesPerMeeting,
              'testsPerPart': track.testsPerPart,
              if (track.meetings != null) 'meetings': track.meetings,
              // **والاتجاهُ يُرسَل في النمطين لا في الكمّيّ وحدَه.**
              //
              // فالمعاينةُ تُري ما يقع، والجدولُ النازلُ يبدأ من أعلى
              // الأجزاء. وخطّةٌ قديمةٌ كُتب فيها الاتجاهُ صريحاً كان
              // يُسنَد نازلاً وتُعرَض معاينتُه صاعدة — **فيرى الشيخُ
              // غيرَ ما يقع**
              'direction': track.direction,
            };
      final res =
          await _api.post('/plan-progress/preview', body, requiresAuth: true);
      if (res['success'] != true) {
        _error = res['message']?.toString();
        return null;
      }
      final items = res['data']?['items'] as List? ?? const [];
      return items
          .map((e) => PlanItem.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
    } on AppException catch (e) {
      _error = e.message;
      return null;
    } catch (_) {
      _error = 'تعذّر توليد الجدول';
      return null;
    }
  }

  /// **ما وقع في آخر إسنادٍ ويُخبَر به** — لا ما امتنع.
  ///
  /// فبين النجاح والامتناع منزلةٌ ثالثة: أُسند الجدولُ وتمّ، وفيه شيءٌ
  /// لا يعلمه إلّا صاحبُ الخطة — كأن يُطلَب البدءُ «من موضع الطالب» فلا
  /// يُعرَف له موضعٌ فيبدأ من أوّل المصحف. ولو سُكت عنه لَظنّ الشيخُ
  /// جدولاً على قدر طالبه وهو من أوّله.
  List<String> lastAssignNotices = const [];

  /// **كم جدولاً وُلِّد في آخر حفظٍ لخطّةٍ فردية.**
  ///
  /// صفرٌ لا يعني عطباً: للطالب جدولُه أصلاً فلم يُدهَس، أو لا مسارَ
  /// مُفعَّلاً في الخطة. وإنّما يُقرأ ليُقال لصاحبها ما وقع.
  int lastScheduled = 0;

  /// وتُجمَع الأسبابُ بلا تكرار: عشرون طالباً بعلّةٍ واحدة سطرٌ واحدٌ
  /// ومعه عددُهم، لا عشرون سطراً متطابقاً.
  List<String> _collapseNotices(List? raw) {
    final counts = <String, int>{};
    for (final n in raw ?? const []) {
      final reason = '${(n as Map?)?['reason'] ?? ''}'.trim();
      if (reason.isEmpty) continue;
      counts[reason] = (counts[reason] ?? 0) + 1;
    }
    return counts.entries
        .map((e) => e.value > 1 ? '${e.key} (${e.value})' : e.key)
        .toList();
  }

  /// إسناد جدول الخطة إلى طلابٍ بأعيانهم أو إلى حلقة كاملة
  Future<bool> assignPlan(String planId,
      {List<String>? studentIds, String? groupId}) async {
    _error = null;
    lastAssignNotices = const [];
    try {
      final res = await _api.post('/plan-progress/assign', {
        'planId': planId,
        if (studentIds != null) 'studentIds': studentIds,
        if (groupId != null) 'groupId': groupId,
      }, requiresAuth: true);
      if (res['success'] == true) {
        lastAssignNotices = _collapseNotices(res['data']?['notices'] as List?);
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر إسناد الخطة';
      return false;
    }
  }

  /// جداول طالب (يراها هو وشيخه وإدارة داره)
  Future<List<PlanProgress>> studentSchedules(String studentId) async {
    _error = null;
    try {
      final res =
          await _api.get('/plan-progress/student/$studentId', requiresAuth: true);
      if (res['success'] != true) return const [];
      return (res['data'] as List? ?? const [])
          .map((e) => PlanProgress.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
    } catch (_) {
      return const [];
    }
  }

  /// لقاء اليوم — تقرؤه شاشة التسميع فتملأ المادّة ويضع الشيخ العلامة
  Future<List<PlanProgress>> nextItems(String studentId) async {
    _error = null;
    try {
      final res =
          await _api.get('/plan-progress/next/$studentId', requiresAuth: true);
      if (res['success'] != true) return const [];
      return (res['data'] as List? ?? const []).map((e) {
        final m = Map<String, dynamic>.from(e as Map);
        // الخادم يردّ اللقاء وحده هنا لا الجدول كلّه
        return PlanProgress.fromJson({
          '_id': m['progressId'],
          'track': m['track'],
          'planTitle': m['planTitle'],
          'items': [m['item']],
          'pace': m['pace'],
        });
      }).toList();
    } catch (_) {
      return const [];
    }
  }

  /// تعديل لقاء: مداه أو حاله أو علامته — بابُ التعديل الذي يملكه الشيخ
  Future<bool> updateItem(
    String progressId,
    int index, {
    int? fromPage,
    int? toPage,
    /// موضعُ النصف في طرفَي المدى — ٠ أعلى الصفحة و١ أسفلها
    int? fromHalf,
    int? toHalf,
    /// يُرجِع المقرَّرَ صفحاتٍ كاملةً — ويُرسَل صريحاً لا بالإسقاط
    bool clearHalves = false,
    /// **ما حفظه الطالبُ فعلاً** — صفحاتٍ أو أنصافاً (٠٫٥).
    ///
    /// وهو غيرُ المدى: المدى ما قُرِّر، وهذا ما نُفِّذ منه. فمن قُرِّرت
    /// له صفحةٌ فحفظ نصفَها يُكتَب ٠٫٥، ويُرحَّل النصفُ الباقي إلى
    /// اللقاء الذي يليه — فيبدأ من أسفل الصفحة لا من أعلاها.
    num? donePages,

    /// **ما حفظه الطالبُ فعلاً — بالآية.**
    ///
    /// وهو أخو `donePages` بمكيالٍ آخر: الصفحةُ فيها عشرُ آياتٍ وقد حفظ
    /// ثمانياً، والنقصُ آيتان — قد تكونان سطراً وقد تكونان نصفَ صفحةٍ
    /// أو أكثر، فلا يَصدُق فيهما مكيالُ النصف.
    ///
    /// والعددُ من **بداية مقرَّره** لا من أوّل الصفحة، ويُرحَّل الباقي
    /// إلى اللقاء الذي يليه. وصفرٌ مقبول: حضر ولم يُسمِّع.
    int? doneAyahs,
    String? status,
    num? score,
    bool clearScore = false,
    String? note,
  }) async {
    _error = null;
    try {
      final res = await _api.patch(
          '/plan-progress/$progressId/items/$index',
          {
            if (fromPage != null) 'fromPage': fromPage,
            if (toPage != null) 'toPage': toPage,
            // والمحوُ يُرسل صريحاً كما تُرسل العلامة: حذفُ المفتاح يعني
            // «لا تمسّها»، فلو أُسقِط لَبقي المقرَّرُ نصفاً لا يُمحى
            if (clearHalves) ...{'fromHalf': null, 'toHalf': null}
            else ...{
              if (fromHalf != null) 'fromHalf': fromHalf,
              if (toHalf != null) 'toHalf': toHalf,
            },
            // وصفرٌ قيمةٌ لا فراغ: حضر ولم يُسمِّع شيئاً
            if (donePages != null) 'donePages': donePages,
            if (doneAyahs != null) 'doneAyahs': doneAyahs,
            if (status != null) 'status': status,
            // المحو يُرسل صراحةً: حذفُ المفتاح يعني «لا تمسّها»
            if (clearScore) 'score': null else if (score != null) 'score': score,
            if (note != null) 'note': note,
          },
          requiresAuth: true);
      if (res['success'] == true) return true;
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّر حفظ اللقاء';
      return false;
    }
  }

  /// إعادة توليد ما لم يُنفَّذ بسرعةٍ جديدة — ما جرى يبقى كما جرى.
  ///
  /// وفي الجدول الكمّي تُعدَّل حدودُه بدل سرعته: [amount] كميةُ الفصل،
  /// و[meetings] عددُ لقاءاته، ثم تُقسَم البقيّةُ على البقيّة.
  Future<bool> regenerate(String progressId,
      {double? pagesPerMeeting,
      int? testsPerPart,
      int? to,
      int? amount,
      String? amountUnit,
      int? meetings}) async {
    _error = null;
    try {
      final res = await _api.post('/plan-progress/$progressId/regenerate', {
        if (pagesPerMeeting != null) 'pagesPerMeeting': pagesPerMeeting,
        if (testsPerPart != null) 'testsPerPart': testsPerPart,
        if (to != null) 'to': to,
        if (amount != null) 'amount': amount,
        if (amountUnit != null) 'amountUnit': amountUnit,
        if (meetings != null) 'meetings': meetings,
      }, requiresAuth: true);
      if (res['success'] == true) return true;
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'تعذّرت إعادة التوليد';
      return false;
    }
  }
}
