const crypto = require('crypto');
const Institute = require('../models/Institute');
const User = require('../models/User');
const logger = require('../utils/logger');
const { syncGeneralRoomAsync } = require('../services/chatRooms');
const { notify } = require('../utils/notify');
const { findPlatformAdminIds } = require('../utils/platformAdmin');
const {
  joinRejection,
  JOIN_MESSAGES,
  JOIN_STATUS
} = require('../utils/instituteJoinGate');
const { isKnownZone } = require('../utils/zonedTime');

// Generate unique invite code
const generateInviteCode = () => {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
};

// صلاحية رمز الدعوة: 24 ساعة من التوليد
const INVITE_VALIDITY_HOURS = parseInt(process.env.INVITE_VALIDITY_HOURS) || 24;
const inviteExpiry = () =>
  new Date(Date.now() + INVITE_VALIDITY_HOURS * 60 * 60 * 1000);

const newUniqueInviteCode = async () => {
  let code = generateInviteCode();
  while (await Institute.findOne({ inviteCode: code })) {
    code = generateInviteCode();
  }
  return code;
};

// @desc    Create new institute (the creator becomes its super_admin)
// @route   POST /api/institutes
// @access  Private — يمكن إنشاء دار حتى لمن هو عضو في دور أخرى
exports.createInstitute = async (req, res) => {
  try {
    const { name, description, logo } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'اسم الدار مطلوب'
      });
    }

    /**
     * **الدُورُ تُملَك عدداً — والذي يُمنَع طلبٌ على طلب.**
     *
     * فللواحد أن يُنشئ أكثر من دارٍ ويديرهنّ جميعاً؛ إنّما لا يُقدّم
     * طلباً جديداً وطلبُه الأوّل لم يُبتّ فيه بعد. وعلّتُه أنّ الدار
     * المُنشأة تصير دارَه النشِطة، فلو تراكمت الطلباتُ المعلّقة تراكمت
     * شاشاتُ الانتظار عليه، وراجعت الإدارةُ دارَه الأولى فلا يرى أثر
     * موافقتها لأنّه واقفٌ على الثانية.
     *
     * وكان المنعُ على مِلكِ دارٍ أصلاً («أنت مدير دار بالفعل») — وذاك
     * منعُ ما لا وجهَ لمنعه.
     */
    const user = await User.findById(req.user._id);
    const adminOf = user.memberships.filter((m) => m.role === 'super_admin');
    const waiting = adminOf.length
      ? await Institute.findOne({
        _id: { $in: adminOf.map((m) => m.institute) },
        approvalStatus: 'pending'
      }).select('name').lean()
      : null;
    if (waiting) {
      return res.status(400).json({
        success: false,
        message: `طلبُ دار «${waiting.name}» قيد المراجعة — انتظر البتَّ فيه `
          + 'قبل طلب دارٍ أخرى'
      });
    }

    /**
     * وتُطوى عضويّةُ المردودة إن بقيت.
     *
     * والردُّ يفصل عنها أهلَها اليوم، فلا يبقى منها شيء. وإنّما هذا
     * لِما رُدَّ قبل ذلك فبقي صاحبُه ملصَقاً بها: يُنظَّف حالُه عند أوّل
     * طلبٍ جديد بدل أن يبقى مديرَ دارٍ لا تُفتح.
     */
    const rejected = adminOf.length
      ? await Institute.find({
        _id: { $in: adminOf.map((m) => m.institute) },
        approvalStatus: 'rejected'
      }).select('_id').lean()
      : [];
    if (rejected.length > 0) {
      const rejectedIds = new Set(rejected.map((i) => String(i._id)));
      user.memberships = user.memberships.filter(
        (m) => !(m.role === 'super_admin' && rejectedIds.has(String(m.institute)))
      );
    }

    /**
     * **والفحصُ أعلاه ليس ذرّياً مع الإنشاء.** طلبان متزامنان من صاحبٍ
     * واحد يجتازانه معاً قبل أن توجد الدارُ الأولى، فيصير له معلَّقان —
     * وهي الحالُ بعينها التي وُضعت القاعدةُ لمنعها. والفهرسُ الجزئيُّ
     * الفريد على `(owner, pending)` يحسمها في القاعدة، فيسقط الثاني
     * على مفتاحٍ مكرَّر — وهو ليس خطأَ خادمٍ بل الجوابُ نفسُه.
     */
    let institute;
    try {
      institute = await Institute.create({
        name: name.trim(),
        description,
        logo,
        inviteCode: await newUniqueInviteCode(),
        inviteCodeExpiresAt: inviteExpiry(),
        owner: req.user._id,
        approvalStatus: 'pending',      // بانتظار موافقة إدارة التطبيق
        requestedBy: req.user._id
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(400).json({
          success: false,
          message: 'لك طلبُ دارٍ قيد المراجعة — انتظر البتَّ فيه قبل طلب أخرى'
        });
      }
      throw error;
    }

    // إضافة عضوية المدير وتفعيلها كدار نشطة (لكنها معطّلة حتى الموافقة)
    const membership = { institute: institute._id, role: 'super_admin', group: null };
    user.memberships.push(membership);
    user.setActiveMembership(user.memberships[user.memberships.length - 1]);
    await user.save();

    // إشعار مديري المنصة بطلب إنشاء دار جديد
    try {
      const adminIds = await findPlatformAdminIds();
      if (adminIds.length > 0) {
        await notify({
          recipient: adminIds,
          sender: req.user._id,
          type: 'general',
          title: 'طلب إنشاء دار جديد',
          message: `${req.user.name} يطلب إنشاء دار «${institute.name}» — بانتظار موافقتك`,
          data: { instituteId: institute._id.toString(), kind: 'institute_request' }
        });
      }
    } catch (e) {
      logger.error('Failed to notify admins of institute request:', { error: e.message });
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب إنشاء الدار — بانتظار موافقة إدارة التطبيق',
      data: { ...institute.toObject(), pendingApproval: true }
    });
  } catch (error) {
    logger.error('Error in createInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إنشاء الدار'
    });
  }
};

// @desc    Join an institute using a (non-expired) invite code
// @route   POST /api/institutes/join
// @access  Private — يمكن الانضمام لأكثر من دار
exports.joinInstitute = async (req, res) => {
  try {
    const { inviteCode } = req.body;

    if (!inviteCode) {
      return res.status(400).json({
        success: false,
        message: 'رمز الدعوة مطلوب'
      });
    }

    const institute = await Institute.findOne({
      inviteCode: inviteCode.toUpperCase().trim(),
      isActive: true
    });

    // **والشرطُ من موضعٍ واحد** — انظر العلّة في `instituteJoinGate`:
    // كان مكتوباً ههنا وفي `resolveInviteCode`، فافترقا وسقط الإغلاق
    const rejection = joinRejection(institute);
    if (rejection) {
      return res.status(JOIN_STATUS[rejection]).json({
        success: false,
        message: JOIN_MESSAGES[rejection]
      });
    }

    const user = await User.findById(req.user._id);

    if (user.membershipFor(institute._id)) {
      // عضو بالفعل — فقط اجعلها الدار النشطة
      user.setActiveMembership(user.membershipFor(institute._id));
      await user.save();
      return res.status(200).json({
        success: true,
        message: `أنت عضو في ${institute.name} بالفعل — تم تفعيلها`,
        data: { id: institute._id, name: institute.name, logo: institute.logo }
      });
    }

    user.memberships.push({ institute: institute._id, role: 'student', group: null });
    user.setActiveMembership(user.memberships[user.memberships.length - 1]);
    await user.save();

    // المنضمّ الجديد يدخل محادثة الدار العامة تلقائياً
    syncGeneralRoomAsync(institute._id);

    res.status(200).json({
      success: true,
      message: `تم انضمامك إلى ${institute.name} بنجاح`,
      data: { id: institute._id, name: institute.name, logo: institute.logo }
    });
  } catch (error) {
    logger.error('Error in joinInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في الانضمام للدار'
    });
  }
};

// @desc    Leave the currently active institute (self-exit)
// @route   POST /api/institutes/leave
// @access  Private (institute members) — super_admin لا يغادر داره
exports.leaveInstitute = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const current = user.membershipFor(user.institute);

    if (!current) {
      return res.status(400).json({
        success: false,
        message: 'أنت لست عضواً في دار حالياً'
      });
    }

    if (current.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'مدير الدار لا يمكنه مغادرتها — تواصل مع إدارة التطبيق لنقل الإدارة'
      });
    }

    user.memberships = user.memberships.filter(
      (m) => m.institute.toString() !== user.institute.toString()
    );
    user.setActiveMembership(user.memberships[0] || null);
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تمت مغادرة الدار',
      data: { activeInstitute: user.institute }
    });
  } catch (error) {
    logger.error('Error in leaveInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في مغادرة الدار'
    });
  }
};

// @desc    Switch the active institute to another membership
// @route   POST /api/institutes/switch
// @access  Private
exports.switchInstitute = async (req, res) => {
  try {
    const { instituteId } = req.body;

    const user = await User.findById(req.user._id);
    const membership = user.membershipFor(instituteId);

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: 'أنت لست عضواً في هذه الدار'
      });
    }

    user.setActiveMembership(membership);
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم تبديل الدار النشطة',
      data: { activeInstitute: user.institute, role: user.role }
    });
  } catch (error) {
    logger.error('Error in switchInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تبديل الدار'
    });
  }
};

// @desc    Get my (active) institute
// @route   GET /api/institutes/me
// @access  Private (institute members)
exports.getMyInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute)
      .populate('owner', 'name phoneNumber');

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'الدار غير موجودة'
      });
    }

    // **ورمزُ الدعوة لمن يملك أن يدعوَ وحدَه.**
    //
    // كان `toObject()` يُفرَد كلُّه، فيصل `inviteCode` إلى كلّ عضوٍ —
    // وفيهم الطالب. والتطبيقُ يُخفيه في الشاشة (`profile_tab` يشترط
    // `manages`) **وذلك إخفاءٌ في الواجهة لا منعٌ في الخادم**: الرمزُ
    // في جسم الردّ يراه من نظر فيه، فينشره من شاء على من شاء.
    //
    // وشرطُ الرؤية هو شرطُ التوليد نفسُه (`regenerate-invite`
    // لـ`super_admin` و`admin`) — فلا يُرى ما لا يُملَك تبديلُه.
    const manages = ['super_admin', 'admin'].includes(req.user.role);
    const data = institute.toObject();
    if (manages) {
      data.inviteCodeValid = institute.isInviteCodeValid();
    } else {
      delete data.inviteCode;
      delete data.inviteCodeExpiresAt;
    }

    res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error('Error in getMyInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Get institute by invite code (pre-join preview)
// @route   GET /api/institutes/invite/:code
// @access  Public
exports.getInstituteByInviteCode = async (req, res) => {
  try {
    const institute = await Institute.findOne({
      inviteCode: req.params.code.toUpperCase().trim(),
      isActive: true
    }).select('name description logo inviteCodeExpiresAt');

    if (!institute || !institute.isInviteCodeValid()) {
      return res.status(404).json({
        success: false,
        message: 'رمز الدعوة غير صحيح أو منتهي الصلاحية'
      });
    }

    res.status(200).json({
      success: true,
      data: { name: institute.name, description: institute.description, logo: institute.logo }
    });
  } catch (error) {
    logger.error('Error in getInstituteByInviteCode:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Update my institute
// @route   PUT /api/institutes/me
// @access  Private (super_admin, admin of the institute)
exports.updateMyInstitute = async (req, res) => {
  try {
    const { name, description, logo, settings } = req.body;

    const institute = await Institute.findById(req.user.institute);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'الدار غير موجودة'
      });
    }

    if (name) institute.name = name.trim();
    if (description !== undefined) institute.description = description;
    if (logo !== undefined) institute.logo = logo;

    /**
     * **والمنطقةُ تُفحَص قبل أن تُكتَب.**
     *
     * فمنطقةٌ لا يعرفها النظام تُقرأ UTC صامتةً (انظر `formatterFor`)،
     * فتنزاح مواعيدُ الدار كلُّها — التذكيراتُ ويومُ استحقاق الرسوم
     * ويومُ تقدُّم الخطة — بمقدار فرق التوقيت. **ولا يُرى ذلك خطأً**:
     * مواعيدُ تامّةُ الصورة مُزاحة. فحرفٌ زائدٌ في `Asia/Hebrn` كان
     * يُقبَل ويُحفَظ ويُفسد الدار، فصار يُردّ في وجه من كتبه.
     *
     * وتُردّ معها الإزاحةُ الثابتة (`+03:00`) وإن قبلها `Intl`: هي
     * الداءُ نفسُه — لا تعرف التوقيتَ الصيفيَّ فتصحّ نصفَ السنة.
     */
    let patch = settings;
    if (patch && patch.timezone !== undefined) {
      const tz = String(patch.timezone || '').trim();
      if (!isKnownZone(tz)) {
        return res.status(400).json({
          success: false,
          message: 'المنطقة الزمنية غير معروفة — اكتبها بصيغة IANA مثل Asia/Hebron'
        });
      }
      patch = { ...patch, timezone: tz };
    }
    if (patch) institute.settings = { ...institute.settings.toObject(), ...patch };

    await institute.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث بيانات الدار بنجاح',
      data: institute
    });
  } catch (error) {
    logger.error('Error in updateMyInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث بيانات الدار'
    });
  }
};

// @desc    تحديث إعدادات الفصل الدراسي الافتراضية للدار
// @route   PUT /api/institutes/me/semester-rules
// @access  Private (super_admin, admin)
exports.updateSemesterRules = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    const fields = ['thresholdJuz', 'belowMonths', 'belowSessions', 'atOrAboveMonths', 'atOrAboveSessions'];
    const current = institute.semesterRules?.toObject ? institute.semesterRules.toObject() : (institute.semesterRules || {});
    const next = { ...current };
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        const v = Number(req.body[f]);
        if (!Number.isFinite(v) || v < 1) {
          return res.status(400).json({ success: false, message: 'قيمة غير صحيحة في إعدادات الفصل' });
        }
        next[f] = v;
      }
    }

    // تواريخ الفصل الدراسي (اختيارية) — تقبل قيمة أو null للمسح
    for (const df of ['termStartDate', 'termEndDate']) {
      if (req.body[df] !== undefined) {
        if (req.body[df] === null || req.body[df] === '') {
          next[df] = null;
        } else {
          const d = new Date(req.body[df]);
          if (isNaN(d.getTime())) {
            return res.status(400).json({ success: false, message: 'تاريخ غير صحيح في إعدادات الفصل' });
          }
          next[df] = d;
        }
      }
    }
    // نهاية الفصل يجب أن تكون بعد بدايته
    if (next.termStartDate && next.termEndDate &&
        new Date(next.termEndDate) <= new Date(next.termStartDate)) {
      return res.status(400).json({ success: false, message: 'تاريخ نهاية الفصل يجب أن يكون بعد بدايته' });
    }

    institute.semesterRules = next;
    await institute.save();

    res.status(200).json({ success: true, message: 'تم تحديث إعدادات الفصل', data: institute.semesterRules });
  } catch (error) {
    logger.error('Error in updateSemesterRules:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث إعدادات الفصل' });
  }
};

// @desc    تحديث قاعدة احتساب العلامة من الأخطاء
// @route   PUT /api/institutes/me/grading-rules
// @access  Private (super_admin, admin)
//
// الشيخ يعدّ الفتح والتعتّة والتنبيه، والتطبيق يحسب العلامة من مئة
// ويحكم بالنجاح. أوزان كل خطأ وعلامة النجاح تضبطها الدار من هنا.
exports.updateGradingRules = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    const current = institute.gradingRules?.toObject
      ? institute.gradingRules.toObject()
      : (institute.gradingRules || {});
    const next = { ...current };

    const numbers = [
      'passScore', 'openPenalty', 'hesitationPenalty', 'promptPenalty',
      // حدُّ تنبيه العلامة الضعيفة — صفرٌ يُطفئه
      'lowScoreAlert'
    ];
    for (const f of numbers) {
      if (req.body[f] === undefined) continue;
      const v = Number(req.body[f]);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        return res.status(400).json({
          success: false,
          message: 'قيم العلامات يجب أن تكون بين 0 و100'
        });
      }
      next[f] = v;
    }

    if (req.body.enabled !== undefined) {
      next.enabled = req.body.enabled === true || req.body.enabled === 'true';
    }

    // خصمٌ معدوم في الأخطاء الثلاثة يجعل كل تسميع مئةً — وهو ليس ضبطاً
    if (next.openPenalty === 0 && next.hesitationPenalty === 0 &&
        next.promptPenalty === 0 && next.enabled) {
      return res.status(400).json({
        success: false,
        message: 'اجعل لواحدٍ من الأخطاء وزناً على الأقل، أو أطفئ الاحتساب التلقائي'
      });
    }

    institute.gradingRules = next;
    await institute.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث قاعدة العلامات',
      data: institute.gradingRules
    });
  } catch (error) {
    logger.error('Error in updateGradingRules:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث قاعدة العلامات'
    });
  }
};

// @desc    تحديث بانر الإعلان العام (إضافة/تعديل/تفعيل/حذف)
// @route   PUT /api/institutes/me/banner
// @access  Private (super_admin, admin)
exports.updateBanner = async (req, res) => {
  try {
    const { title, body, active } = req.body;
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    institute.banner = {
      title: (title || '').trim(),
      body: (body || '').trim(),
      active: !!active,
      updatedBy: req.user._id,
      updatedAt: new Date()
    };
    // المسار القديم يكتب إعلاناً واحداً — فيُجعل هو القائمة كلَّها، وإلا
    // بقيت قائمةٌ قديمة تُعرض في النسخ الجديدة وتُخالف ما حُفظ هنا
    institute.banners = [{
      title: institute.banner.title,
      body: institute.banner.body,
      active: institute.banner.active
    }];
    await institute.save();

    res.status(200).json({ success: true, message: 'تم تحديث الإعلان', data: institute.banner });
  } catch (error) {
    logger.error('Error in updateBanner:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإعلان' });
  }
};

// @desc    حفظ إعلانات الدار (حتى خمسة)
// @route   PUT /api/institutes/me/banners
// @access  Private (super_admin, admin)
//
// و`banner` المفرد يبقى مكتوباً بأوّل مُفعَّل: النسخ المثبَّتة على أجهزة
// الأعضاء تقرؤه وحده، ولا تُحدَّث كلُّها في يوم.
exports.updateBanners = async (req, res) => {
  try {
    const list = Array.isArray(req.body.banners) ? req.body.banners : null;
    if (!list) {
      return res.status(400).json({ success: false, message: 'أرسل قائمة الإعلانات' });
    }
    if (list.length > 5) {
      return res.status(400).json({ success: false, message: 'الإعلانات خمسةٌ على الأكثر' });
    }

    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    // إعلانٌ بلا عنوانٍ ولا نصّ لا يُحفظ: بطاقةٌ فارغة تُمرَّر ولا تقول شيئاً
    const cleaned = list
      .map((b) => ({
        title: String(b?.title || '').trim().slice(0, 120),
        body: String(b?.body || '').trim().slice(0, 600),
        active: b?.active !== false
      }))
      .filter((b) => b.title || b.body);

    institute.banners = cleaned;
    const first = cleaned.find((b) => b.active);
    institute.banner = {
      title: first?.title || '',
      body: first?.body || '',
      active: !!first,
      updatedBy: req.user._id,
      updatedAt: new Date()
    };
    await institute.save();

    res.status(200).json({
      success: true,
      message: 'تم حفظ الإعلانات',
      data: { banners: institute.banners, banner: institute.banner }
    });
  } catch (error) {
    logger.error('Error in updateBanners:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حفظ الإعلانات' });
  }
};

// @desc    تحديث قوانين وقواعد الدار (استبدال القائمة كاملة، مرتبة)
// @route   PUT /api/institutes/me/rules
// @access  Private (super_admin, admin)
exports.updateRules = async (req, res) => {
  try {
    const { rules } = req.body;
    if (!Array.isArray(rules)) {
      return res.status(400).json({ success: false, message: 'قائمة القوانين غير صحيحة' });
    }
    const institute = await Institute.findById(req.user.institute);
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير موجودة' });
    }

    institute.rules = rules
      .map((r, i) => ({ text: String(r.text || '').trim(), order: Number.isFinite(r.order) ? r.order : i }))
      .filter((r) => r.text.length > 0)
      .sort((a, b) => a.order - b.order);
    await institute.save();

    res.status(200).json({ success: true, message: 'تم تحديث القوانين', data: institute.rules });
  } catch (error) {
    logger.error('Error in updateRules:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث القوانين' });
  }
};

// @desc    Regenerate the invite code (valid for 24h)
// @route   POST /api/institutes/me/regenerate-invite
// @access  Private (super_admin, admin)
exports.regenerateInviteCode = async (req, res) => {
  try {
    const institute = await Institute.findByIdAndUpdate(
      req.user.institute,
      {
        inviteCode: await newUniqueInviteCode(),
        inviteCodeExpiresAt: inviteExpiry()
      },
      { new: true }
    );

    res.status(200).json({
      success: true,
      message: `تم توليد رمز دعوة جديد — صالح لمدة ${INVITE_VALIDITY_HOURS} ساعة`,
      data: {
        inviteCode: institute.inviteCode,
        inviteCodeExpiresAt: institute.inviteCodeExpiresAt
      }
    });
  } catch (error) {
    logger.error('Error in regenerateInviteCode:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في توليد رمز الدعوة'
    });
  }
};

// @desc    Get my institute statistics
// @route   GET /api/institutes/me/stats
// @access  Private (super_admin, admin)
exports.getInstituteStats = async (req, res) => {
  try {
    const Group = require('../models/Group');
    const Recitation = require('../models/Recitation');
    const Attendance = require('../models/Attendance');
    const Certificate = require('../models/Certificate');

    const instituteId = req.user.institute;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [
      studentsCount,
      teachersCount,
      groupsCount,
      completedRecitations,
      pendingRecitations,
      pendingCertificates,
      totalAttendanceRecords,
      presentRecords
    ] = await Promise.all([
      User.countDocuments(User.memberQuery(instituteId, 'student')),
      User.countDocuments(User.memberQuery(instituteId, 'teacher')),
      Group.countDocuments({ institute: instituteId, isActive: true }),
      Recitation.countDocuments({ institute: instituteId, status: 'completed' }),
      Recitation.countDocuments({ institute: instituteId, status: { $in: ['scheduled', 'rescheduled'] } }),
      Certificate.countDocuments({ institute: instituteId, status: { $in: ['requested', 'in_printing'] } }),
      Attendance.countDocuments({ institute: instituteId, date: { $gte: thirtyDaysAgo } }),
      Attendance.countDocuments({ institute: instituteId, date: { $gte: thirtyDaysAgo }, status: 'present' })
    ]);

    const attendanceRate = totalAttendanceRecords > 0
      ? Number(((presentRecords / totalAttendanceRecords) * 100).toFixed(2))
      : null;

    res.status(200).json({
      success: true,
      data: {
        students: studentsCount,
        teachers: teachersCount,
        groups: groupsCount,
        completedRecitations,
        pendingRecitations,
        pendingCertificates,
        attendanceRate
      }
    });
  } catch (error) {
    logger.error('Error in getInstituteStats:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب إحصائيات الدار'
    });
  }
};
