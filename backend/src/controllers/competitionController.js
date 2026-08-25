const Competition = require('../models/Competition');
const CompetitionEntry = require('../models/CompetitionEntry');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { MATN_PRESETS, findPreset } = require('../utils/matnPresets');

const isManager = (user) => ['super_admin', 'admin'].includes(user.role);

/** من يدير المسابقة: الإدارة، ومن أنشأها من المشايخ */
const canManageCompetition = (user, competition) =>
  isManager(user) || competition.createdBy.toString() === user._id.toString();

/** معرّف الحلقة سواء أتت خاماً (ObjectId) أو مُعبّأة ({_id, name}) */
const groupIdOf = (g) => (g && g._id ? g._id : g)?.toString();

/** هل تخصّ هذه المسابقة هذا العضو؟ (بلا حلقات = الدار كلها) */
const isEligible = (user, competition) => {
  if (!competition.groups?.length) return true;
  const mine = user.groupIdsFor(user.institute);
  return competition.groups.some((g) => mine.includes(groupIdOf(g)));
};

/**
 * شرط mongoose: «منتسب لإحدى حلقات هذه المسابقة» — يقرأ group وgroups
 * معاً كبقية الاستعلامات كي لا تحتاج السجلات القديمة إلى ترحيل
 */
const audienceQuery = (competition, roles = null) => {
  const elem = { institute: competition.institute };
  if (roles) elem.role = Array.isArray(roles) ? { $in: roles } : roles;
  if (competition.groups?.length) {
    elem.$or = [
      { group: { $in: competition.groups } },
      { groups: { $in: competition.groups } }
    ];
  }
  return { memberships: { $elemMatch: elem }, isActive: true };
};

/** من يراها: الإدارة، ومن أنشأها، ومن تخصّه حلقته */
const canSee = (user, competition) =>
  isManager(user) ||
  competition.createdBy?.toString() === user._id.toString() ||
  isEligible(user, competition);

// @desc    المتون الجاهزة (لبناء شاشة الإنشاء)
// @route   GET /api/competitions/presets
exports.getPresets = async (req, res) => {
  res.status(200).json({ success: true, data: MATN_PRESETS });
};

// @desc    قائمة مسابقات الدار وأنشطتها + حالة اشتراك العضو
// @route   GET /api/competitions
// @access  Private (أعضاء الدار)
exports.getCompetitions = async (req, res) => {
  try {
    const competitions = await Competition.find({
      institute: req.user.institute,
      isActive: true
    })
      .populate('groups', 'name')
      .sort({ endDate: 1, createdAt: -1 })
      .lean();

    const visible = competitions.filter((c) => canSee(req.user, c));

    const entries = await CompetitionEntry.find({
      student: req.user._id,
      competition: { $in: visible.map((c) => c._id) }
    }).lean();
    const mine = Object.fromEntries(
      entries.map((e) => [e.competition.toString(), e])
    );

    const counts = await CompetitionEntry.aggregate([
      { $match: { competition: { $in: visible.map((c) => c._id) } } },
      { $group: { _id: '$competition', count: { $sum: 1 } } }
    ]);
    const countMap = Object.fromEntries(
      counts.map((c) => [c._id.toString(), c.count])
    );

    res.status(200).json({
      success: true,
      count: visible.length,
      data: visible.map((c) => ({
        ...c,
        participants: countMap[c._id.toString()] || 0,
        myEntry: mine[c._id.toString()]
          ? {
              progress: mine[c._id.toString()].progress,
              attending: mine[c._id.toString()].attending,
              completedAt: mine[c._id.toString()].completedAt
            }
          : null
      }))
    });
  } catch (error) {
    logger.error('Error in getCompetitions:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب المسابقات' });
  }
};

// @desc    إنشاء مسابقة أو نشاط
// @route   POST /api/competitions
// @access  Private (super_admin, admin, teacher)
exports.createCompetition = async (req, res) => {
  try {
    const {
      title, description, kind, matnKey, unit, totalUnits,
      startDate, endDate, location, groups, prizes, image
    } = req.body;

    const preset = findPreset(matnKey);
    const sessionKind = kind === 'activity' ? 'activity' : 'matn';

    // المتن الجاهز يملأ وحدته وعددها، والمخصّص يأتيان من الطلب
    const units = sessionKind === 'matn'
      ? Number(totalUnits ?? preset?.units ?? 0) || null
      : null;
    if (sessionKind === 'matn' && !units) {
      return res.status(400).json({
        success: false,
        message: 'حدد عدد وحدات المتن (عدد الأحاديث أو الأبيات)'
      });
    }

    const competition = await Competition.create({
      institute: req.user.institute,
      title: String(title).trim(),
      description: (description || '').trim(),
      image: image || null,
      kind: sessionKind,
      matnKey: matnKey || 'custom',
      unit: (unit || preset?.unit || 'وحدة').trim(),
      totalUnits: units,
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      location: (location || '').trim(),
      groups: Array.isArray(groups) ? groups : [],
      prizes: Array.isArray(prizes) ? prizes.filter(Boolean) : [],
      createdBy: req.user._id
    });

    // إشعار من تخصّهم المسابقة: المقيّدة بحلقات تُشعِر أعضاءها كلهم —
    // فقد يكون فيهم شيخ منتسب طالباً لحلقة أخرى — أما المفتوحة على الدار
    // فتُشعِر الطلاب وحدهم كي لا تغرق الإدارة بإشعارات كل مسابقة
    const audience = await User.find(
      competition.groups.length
        ? audienceQuery(competition)
        : audienceQuery(competition, 'student')
    ).select('_id');

    if (audience.length) {
      notify({
        recipient: audience.map((u) => u._id),
        sender: req.user._id,
        type: 'general',
        title: sessionKind === 'matn' ? 'مسابقة جديدة' : 'نشاط جديد',
        message: `${competition.title} — سجّل الآن من قسم المسابقات`,
        data: { competitionId: competition._id.toString() }
      }).catch(() => {});
    }

    res.status(201).json({ success: true, message: 'تم إنشاء المسابقة', data: competition });
  } catch (error) {
    logger.error('Error in createCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء المسابقة' });
  }
};

// @desc    تفاصيل مسابقة مع لوحة ترتيب مشتركيها
// @route   GET /api/competitions/:id
// @access  Private (أعضاء الدار)
exports.getCompetition = async (req, res) => {
  try {
    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute
    }).populate('groups', 'name').lean();

    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }
    // لوحة الترتيب تكشف أسماء المشتركين وعلاماتهم، فلا تُفتح لمن
    // لا تخصّه المسابقة ولو عرف معرّفها
    if (!canSee(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'هذه المسابقة مخصّصة لحلقات أخرى'
      });
    }

    const entries = await CompetitionEntry.find({ competition: competition._id })
      .populate('student', 'name avatar')
      .lean();

    // الترتيب: الأكثر إنجازاً ثم الأعلى علامة ثم الأسبق إتماماً
    const leaderboard = entries
      .map((e) => {
        const graded = (e.sessions || []).filter((s) => s.grade != null);
        const average = graded.length
          ? Number(
              (graded.reduce((sum, s) => sum + s.grade, 0) / graded.length).toFixed(1)
            )
          : null;
        return {
          student: e.student,
          progress: e.progress,
          average,
          sessions: (e.sessions || []).length,
          attending: e.attending,
          completedAt: e.completedAt
        };
      })
      .sort((a, b) =>
        b.progress - a.progress ||
        (b.average ?? -1) - (a.average ?? -1) ||
        new Date(a.completedAt || 8.64e15) - new Date(b.completedAt || 8.64e15));

    res.status(200).json({
      success: true,
      data: { ...competition, leaderboard, participants: entries.length }
    });
  } catch (error) {
    logger.error('Error in getCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب المسابقة' });
  }
};

// @desc    الاشتراك في مسابقة (العضو لنفسه، والإدارة تضمّ آخرين)
// @route   POST /api/competitions/:id/join
// @access  Private (أعضاء الدار)
exports.joinCompetition = async (req, res) => {
  try {
    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute,
      isActive: true
    });
    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }

    const { studentIds, attending } = req.body;

    // العضو يسجّل نفسه؛ وضمّ الآخرين للإدارة أو لمن أنشأ المسابقة
    let targets = [req.user._id];
    if (Array.isArray(studentIds) && studentIds.length) {
      if (!canManageCompetition(req.user, competition)) {
        return res.status(403).json({
          success: false,
          message: 'يمكنك تسجيل نفسك فقط في هذه المسابقة'
        });
      }
      // المسابقة المقيّدة بحلقات لا يُضمّ إليها من هو خارجها، وإلا ظهر
      // في لوحة ترتيب لا يستطيع هو نفسه فتحها
      const members = await User.find({
        _id: { $in: studentIds },
        ...audienceQuery(competition)
      }).select('_id');
      targets = members.map((m) => m._id);
      if (!targets.length) {
        return res.status(400).json({
          success: false,
          message: competition.groups.length
            ? 'لا أحد من هؤلاء عضو في حلقات هذه المسابقة'
            : 'لا أحد من هؤلاء عضو فعّال في الدار'
        });
      }
    } else if (!isEligible(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'هذه المسابقة مخصّصة لحلقات أخرى'
      });
    }

    await CompetitionEntry.bulkWrite(
      targets.map((id) => ({
        updateOne: {
          filter: { competition: competition._id, student: id },
          update: {
            $set: {
              institute: req.user.institute,
              attending: attending === false ? false : true
            },
            $setOnInsert: { progress: 0 }
          },
          upsert: true
        }
      }))
    );

    res.status(200).json({
      success: true,
      message: `تم تسجيل ${targets.length} مشترك`
    });
  } catch (error) {
    logger.error('Error in joinCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في التسجيل' });
  }
};

// @desc    تسجيل جلسة تسميع متن لمشترك (تقدّمه وعلامته)
// @route   POST /api/competitions/:id/progress
// @access  Private (الإدارة أو منشئ المسابقة)
exports.recordProgress = async (req, res) => {
  try {
    const { studentId, from, to, grade } = req.body;

    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }
    if (!canManageCompetition(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'يسجّل التقدّم منشئ المسابقة أو إدارة الدار'
      });
    }
    // النشاط لا وحدات له، فتسجيل تقدّم فيه يملأ سجلاً لا تعرضه أي شاشة
    if (competition.kind !== 'matn') {
      return res.status(400).json({
        success: false,
        message: 'الأنشطة لا تُسجَّل فيها وحدات — التقدّم للمتون فقط'
      });
    }

    const fromUnit = Number(from);
    const toUnit = Number(to);
    const max = competition.totalUnits || Number.MAX_SAFE_INTEGER;
    if (!Number.isInteger(fromUnit) || !Number.isInteger(toUnit) ||
        fromUnit < 1 || toUnit < fromUnit || toUnit > max) {
      return res.status(400).json({
        success: false,
        message: `النطاق غير صحيح — من 1 إلى ${competition.totalUnits}`
      });
    }

    // كتابة ذرّية: $push للجلسة و$max للتقدّم، كي لا يضيع تسجيل
    // إذا وصل طلبان متزامنان لنفس الطالب (نقرة مكرّرة أو شيخان)
    const entry = await CompetitionEntry.findOneAndUpdate(
      { competition: competition._id, student: studentId },
      {
        $push: {
          sessions: {
            from: fromUnit,
            to: toUnit,
            grade: grade === null || grade === undefined ? null : Number(grade),
            date: new Date(),
            recordedBy: req.user._id
          }
        },
        $max: { progress: toUnit }
      },
      { new: true }
    );
    if (!entry) {
      return res.status(404).json({
        success: false,
        message: 'هذا العضو غير مشترك في المسابقة'
      });
    }

    // ختم الإتمام مرة واحدة فقط — الشرط completedAt: null يجعل الفائز
    // بالسباق واحداً فلا تتكرّر التهنئة
    if (competition.totalUnits && entry.progress >= competition.totalUnits &&
        !entry.completedAt) {
      const sealed = await CompetitionEntry.findOneAndUpdate(
        { _id: entry._id, completedAt: null },
        { $set: { completedAt: new Date() } },
        { new: true }
      );
      if (sealed) {
        entry.completedAt = sealed.completedAt;
        notify({
          recipient: entry.student,
          sender: req.user._id,
          type: 'general',
          title: 'أتممت المسابقة! 🎉',
          message: `مبارك! أتممت ${competition.title} كاملاً`,
          data: { competitionId: competition._id.toString() }
        }).catch(() => {});
      }
    }

    res.status(200).json({
      success: true,
      message: 'تم تسجيل التقدّم',
      data: { progress: entry.progress, completedAt: entry.completedAt }
    });
  } catch (error) {
    logger.error('Error in recordProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تسجيل التقدّم' });
  }
};

// @desc    تعديل مسابقة/نشاط
// @route   PUT /api/competitions/:id
// @access  Private (منشئها أو إدارة الدار)
//
// النوع (متن/نشاط) لا يُعدَّل: تحويل متنٍ فيه تقدّمٌ مسجَّل إلى نشاطٍ
// بلا وحدات يُيتّم ما سُجّل، ولا معنى للعكس.
exports.updateCompetition = async (req, res) => {
  try {
    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }
    if (!canManageCompetition(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'يعدّلها منشئها أو إدارة الدار'
      });
    }

    const {
      title, description, image, unit, totalUnits,
      startDate, endDate, location, groups, prizes
    } = req.body;

    if (title !== undefined) competition.title = String(title).trim();
    if (description !== undefined) {
      competition.description = String(description).trim();
    }
    // '' تعني «احذف الصورة»، وundefined تعني «لا تمسّها»
    if (image !== undefined) competition.image = image || null;
    if (unit !== undefined) competition.unit = String(unit).trim() || 'وحدة';
    if (location !== undefined) competition.location = String(location).trim();
    if (startDate !== undefined) {
      competition.startDate = startDate ? new Date(startDate) : null;
    }
    if (endDate !== undefined) {
      competition.endDate = endDate ? new Date(endDate) : null;
    }
    if (Array.isArray(groups)) competition.groups = groups;
    if (Array.isArray(prizes)) competition.prizes = prizes.filter(Boolean);

    if (totalUnits !== undefined && competition.kind === 'matn') {
      const units = Number(totalUnits) || null;
      if (!units) {
        return res.status(400).json({
          success: false,
          message: 'حدد عدد وحدات المتن'
        });
      }
      // لا يُنقَص العدد دون ما بلغه مشترك: تقدّمه يصير فوق النهاية
      const top = await CompetitionEntry.findOne({ competition: competition._id })
        .sort({ progress: -1 }).select('progress').lean();
      if (top && top.progress > units) {
        return res.status(400).json({
          success: false,
          message: `أحد المشتركين بلغ ${top.progress}، فلا يقلّ العدد عنه`
        });
      }
      competition.totalUnits = units;
      // من صار تقدّمه مساوياً للنهاية بعد إنقاصها يُختم إتمامه الآن:
      // الختم لا يقع إلا في recordProgress، فلولا هذا بقي «غير مكتمل»
      // حتى تسجيلٍ تالٍ قد لا يأتي أبداً.
      await CompetitionEntry.updateMany(
        {
          competition: competition._id,
          progress: { $gte: units },
          completedAt: null
        },
        { $set: { completedAt: new Date() } }
      );
    }

    if (competition.startDate && competition.endDate &&
        competition.endDate < competition.startDate) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ النهاية قبل البداية'
      });
    }

    await competition.save();
    res.status(200).json({
      success: true,
      message: 'تم حفظ التعديل',
      data: competition
    });
  } catch (error) {
    logger.error('Error in updateCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في التعديل' });
  }
};

// @desc    انسحاب عضو من مسابقة (أو إخراج الإدارة لمشترك)
// @route   DELETE /api/competitions/:id/join
// @access  Private (العضو عن نفسه، والإدارة عن غيره)
//
// كان التسجيل بلا رجعة: من سجّل نفسه بالخطأ بقي في القائمة وفي لوحة
// الترتيب ولا سبيل له إلى الخروج.
exports.withdrawCompetition = async (req, res) => {
  try {
    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }

    // من الاستعلام وحده: هو ما يفحصه المُصادِق، والجسم في DELETE لا
    // تُوصله بعض الوسائط أصلاً — فمعرّفٌ معطوب منه يصير خطأ ٥٠٠ لا ٤٠٠
    const target = req.query.studentId;
    const isSelf = !target || target.toString() === req.user._id.toString();

    if (!isSelf && !canManageCompetition(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'يمكنك سحب اشتراكك أنت فقط'
      });
    }

    const studentId = isSelf ? req.user._id : target;
    const removed = await CompetitionEntry.findOneAndDelete({
      competition: competition._id,
      student: studentId
    });

    if (!removed) {
      return res.status(404).json({
        success: false,
        message: isSelf ? 'لست مشتركاً في هذه المسابقة' : 'هذا العضو غير مشترك'
      });
    }

    // ما سُجّل من جلساتٍ يذهب معه — يُقال صراحةً كي لا يُظنّ أنه محفوظ
    const had = (removed.sessions || []).length;
    res.status(200).json({
      success: true,
      message: had
        ? `تم الانسحاب، وحُذف ${had} تسجيلاً من التقدّم`
        : 'تم الانسحاب من المسابقة'
    });
  } catch (error) {
    logger.error('Error in withdrawCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الانسحاب' });
  }
};

// @desc    إنهاء مسابقة (أو حذفها نهائياً) (إخفاؤها من القائمة)
// @route   DELETE /api/competitions/:id
// @access  Private (الإدارة أو منشئ المسابقة)
exports.deleteCompetition = async (req, res) => {
  try {
    const competition = await Competition.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!competition) {
      return res.status(404).json({ success: false, message: 'المسابقة غير موجودة' });
    }
    if (!canManageCompetition(req.user, competition)) {
      return res.status(403).json({
        success: false,
        message: 'يحذفها منشئها أو إدارة الدار'
      });
    }

    // الإنهاء يُخفيها ويُبقي نتائجها، والحذف النهائي يمحوها بمشتركيها.
    // كلاهما يُطلب: مسابقةٌ انتهت تُؤرَّش، وأخرى أُنشئت خطأً تُمحى.
    const permanent = req.query.permanent === 'true';
    if (permanent) {
      await CompetitionEntry.deleteMany({ competition: competition._id });
      await competition.deleteOne();
      return res.status(200).json({
        success: true,
        message: 'حُذفت المسابقة ومشتركوها'
      });
    }

    competition.isActive = false;
    await competition.save();

    res.status(200).json({ success: true, message: 'تم إنهاء المسابقة' });
  } catch (error) {
    logger.error('Error in deleteCompetition:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنهاء المسابقة' });
  }
};
