const Certificate = require('../models/Certificate');
const Recitation = require('../models/Recitation');
const { backfillShields: runBackfill } = require('../services/shieldAward');
const { backfillCertificates } = require('../services/certificateBackfill');
const PrintOrder = require('../models/PrintOrder');
const { notify } = require('../utils/notify');
const logger = require('../utils/logger');

/**
 * يُلحِق بكلِّ شهادةٍ آخرَ طلبِ طباعةٍ لها — أو `null` إن لم تُرسَل قطّ.
 *
 * واستعلامٌ واحدٌ لجميع شهادات الصفحة، لا استعلامٌ لكلِّ شهادة.
 *
 * @param {Array} certificates وثائقُ `lean`
 */
const attachPrintOrders = async (certificates) => {
  if (!certificates.length) return certificates;
  const ids = certificates.map((c) => c._id);
  try {
    // الأحدثُ أوّلاً، فأوّلُ ما يقع في الخريطة هو آخرُ طلب. و`_id` فاصلٌ
    // ثانٍ: دفعةٌ تُرسَل بكبسةٍ واحدة تتساوى تواريخُها إلى المللي ثانية
    const orders = await PrintOrder.find({ certificate: { $in: ids } })
      .select('certificate status createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    const latest = new Map();
    for (const o of orders) {
      const key = String(o.certificate);
      if (!latest.has(key)) latest.set(key, o);
    }

    return certificates.map((c) => {
      const o = latest.get(String(c._id));
      return {
        ...c,
        printOrder: o ? { status: o.status, createdAt: o.createdAt } : null
      };
    });
  } catch (error) {
    /**
     * **وخبرٌ زائدٌ لا يُسقِط الكشفَ كلَّه — ولا يُكذَب عنه.**
     *
     * الشهاداتُ هي المطلوب، وخبرُ المطبعة زيادةٌ عليها. فلو تعثّر
     * استعلامُها لَرُدَّ الطلبُ كلُّه بخمسمئة، **فلا يرى الشيخُ
     * شهاداتِه أصلاً** — عقوبةٌ أشدُّ من العلّة.
     *
     * **وردُّها بـ`printOrder: null` صامتاً يُعيد العلّةَ عينَها**:
     * التطبيقُ يقرأ الخلوَّ «لم تُرسَل قطّ»، وهو المعنى الذي قام هذا
     * العملُ ليرفعه. فيُقال «لا يُعلَم» صريحاً، ويُفرَّق بين خلوٍّ
     * يَعلم وخلوٍّ لا يَعلم.
     */
    logger.error('Error in attachPrintOrders:', { error: error.message });
    return certificates.map((c) => ({
      ...c,
      printOrder: null,
      printOrderUnknown: true
    }));
  }
};

// Map certificate status to the recitation's certificateStatus enum
const RECITATION_STATUS_MAP = {
  requested: 'requested',
  in_printing: 'printing',
  printed: 'printed',
  delivered: 'delivered'
};

// @desc    List certificates (print department view / student view)
// @route   GET /api/certificates
// @access  Private
exports.getCertificates = async (req, res) => {
  try {
    const { status, studentId, page, limit } = req.query;

    const query = { institute: req.user.institute };

    // Students see their own certificates only
    if (req.user.role === 'student') {
      query.student = req.user._id;
    } else if (req.user.role === 'parent') {
      const User = require('../models/User');
      const children = await User.find({ parentId: req.user._id }).select('_id');
      query.student = { $in: children.map((c) => c._id) };
    } else if (studentId) {
      query.student = studentId;
    }

    if (status) query.status = status;

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const [total, certificates] = await Promise.all([
      Certificate.countDocuments(query),
      Certificate.find(query)
        .populate('student', 'name phoneNumber')
        .populate('printedBy', 'name')
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    /**
     * **أُرسلت هذه الشهادةُ إلى المطبعة أم لا؟ — سؤالٌ لم يكن له جواب.**
     *
     * `requested` هي حالةُ كلِّ شهادةٍ تُصدَر (`default`)، واسمُها في
     * الشاشة «بانتظار الطباعة». والإرسالُ إلى المطبعة **لا يُغيّرها**،
     * وإلغاءُ الطلب **يُعيدها إليها** (`cancelled: 'requested'`). فثلاثُ
     * حالاتٍ مختلفاتٍ تُقرأ لفظاً واحداً:
     *
     * - شهادةٌ صدرت ولم تُرسَل قطّ،
     * - وشهادةٌ أُرسلت وهي عند المطبعة تنتظر،
     * - وشهادةٌ أُرسلت فأُلغي طلبُها.
     *
     * **فشكا صاحبُ الدار أنّ المطبعة لا يصلها شيء**: عنده إحدى عشرة
     * «بانتظار الطباعة» وعند المطبعة طلبٌ واحد. ولم يضع شيءٌ — إنّما
     * عشرٌ منها لم تُرسَل، ولا في الشاشة ما يفرّق.
     *
     * فيُردّ مع كلِّ شهادةٍ **آخرُ طلبِ طباعةٍ لها** إن كان، فتُقرأ
     * حالُها على وجهها.
     */
    /**
     * **ولا يُعطاه إلّا من يُدبّره.**
     *
     * خبرُ المطبعة شأنُ إدارةِ الدار: هي التي تُرسل وتتابع. والطالبُ
     * ووليُّه يريان شهاداتِهم وحالَها، ولا حاجةَ لهما بأنّ طلبَ
     * الطباعة معلَّقٌ أو مُلغى — والشاشةُ لا تعرضه لهما أصلاً
     * (`canManage`). فلو رُدَّ إليهم لَوُسِّع ما يُعطى بلا موجِب.
     */
    const manages = ['super_admin', 'admin'].includes(req.user.role);
    const withOrders = manages
      ? await attachPrintOrders(certificates)
      : certificates;

    res.status(200).json({
      success: true,
      count: certificates.length,
      data: withOrders,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getCertificates:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الشهادات' });
  }
};

// @desc    Get single certificate (data used by the app to render/print the PDF)
// @route   GET /api/certificates/:id
// @access  Private
exports.getCertificate = async (req, res) => {
  try {
    const certificate = await Certificate.findOne({
      _id: req.params.id,
      institute: req.user.institute
    })
      .populate('student', 'name phoneNumber')
      .populate('institute', 'name logo')
      .populate({
        path: 'recitation',
        select: 'result parts scheduledDate teacher',
        populate: { path: 'teacher', select: 'name' }
      });

    if (!certificate) {
      return res.status(404).json({ success: false, message: 'الشهادة غير موجودة' });
    }

    if (req.user.role === 'student' &&
        certificate.student._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض هذه الشهادة' });
    }

    res.status(200).json({ success: true, data: certificate });
  } catch (error) {
    logger.error('Error in getCertificate:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الشهادة' });
  }
};

// @desc    Update certificate status (print department workflow)
// @route   PUT /api/certificates/:id/status
// @access  Private (super_admin, admin)
exports.updateCertificateStatus = async (req, res) => {
  try {
    const { status, notes } = req.body;

    const certificate = await Certificate.findOne({
      _id: req.params.id,
      institute: req.user.institute
    }).populate('student', 'name');

    if (!certificate) {
      return res.status(404).json({ success: false, message: 'الشهادة غير موجودة' });
    }

    certificate.status = status;
    if (notes !== undefined) certificate.notes = notes;

    if (status === 'printed') {
      certificate.printedBy = req.user._id;
      certificate.printedAt = new Date();
    }
    if (status === 'delivered') {
      certificate.deliveredAt = new Date();
    }

    await certificate.save();

    // Keep the recitation's certificateStatus in sync
    await Recitation.updateOne(
      { _id: certificate.recitation },
      { certificateStatus: RECITATION_STATUS_MAP[status] || 'requested' }
    );

    // Notify the student when the certificate is ready
    if (status === 'printed' || status === 'delivered') {
      await notify({
        recipient: certificate.student._id,
        sender: req.user._id,
        type: 'certificate_ready',
        title: status === 'printed' ? 'شهادتك جاهزة!' : 'تم تسليم شهادتك',
        message: status === 'printed'
          ? `تمت طباعة شهادتك رقم ${certificate.certificateNumber}، يمكنك استلامها من الإدارة`
          : `تم تسليم شهادتك رقم ${certificate.certificateNumber}، مبارك!`,
        data: { certificateId: certificate._id.toString() }
      });
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث حالة الشهادة بنجاح',
      data: certificate
    });
  } catch (error) {
    logger.error('Error in updateCertificateStatus:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث حالة الشهادة' });
  }
};

// @desc    حذف شهادة سُلّمت (تنظيف قائمة المطبعة — سجل التسميع يبقى)
// @route   DELETE /api/certificates/:id
// @access  Private (super_admin, admin)
exports.deleteCertificate = async (req, res) => {
  try {
    const certificate = await Certificate.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });

    if (!certificate) {
      return res.status(404).json({ success: false, message: 'الشهادة غير موجودة' });
    }

    // كانت لا تُحذف إلا بعد التسليم — والحاجة إلى حذفها قبله أشدّ:
    // درعٌ صدر بمدىً خاطئ، أو شهادةٌ لطالبٍ غير صاحبها. وتركُها حتى
    // «تُسلَّم» يعني تسليمَ ما لا يجوز أن يُسلَّم.
    //
    // وطلبُ طباعتها يُلغى معها: طلبٌ يبقى في المطبعة لشهادةٍ حُذفت
    // يُنقَش ويُسلَّم، ولا يجد من يقرؤه في الدار خبراً عنه.
    const orders = await PrintOrder.updateMany(
      { certificate: certificate._id, status: { $in: ['pending', 'printing'] } },
      { status: 'cancelled', notes: 'أُلغي: حُذفت الشهادة من الدار' }
    );

    await certificate.deleteOne();

    // سجل التسميع يبقى كما هو (الإحصائيات لا تتأثر). وحالة شهادته تتبع
    // ما جرى: المسلَّمة تُعلَّم مسلَّمة، وما حُذف قبل التسليم يعود «لم
    // تُطلب» — فيستطيع صاحبه طلبها من جديد إن أراد
    await Recitation.updateOne(
      { _id: certificate.recitation },
      {
        certificateStatus:
          certificate.status === 'delivered' ? 'delivered' : 'not_requested',
        ...(certificate.status === 'delivered'
          ? {}
          : { certificateRequested: false })
      }
    );

    logger.warn(
      `Certificate ${certificate.certificateNumber} deleted by ${req.user._id}`
    );

    res.status(200).json({
      success: true,
      message: orders.modifiedCount > 0
        ? 'حُذفت الشهادة وأُلغي طلب طباعتها'
        : 'تم حذف الشهادة من القائمة'
    });
  } catch (error) {
    logger.error('Error in deleteCertificate:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الشهادة' });
  }
};

// @desc    استدراك ما فات من دروعٍ وشهادات في الدار
// @route   POST /api/certificates/shields/backfill
// @access  Private (super_admin, admin)
//
// الجلسات التي سُجّلت نتائجها قبل إضافة الدرع لم يُصدر لها شيء، وأصحابها
// يستحقّونه. والشهادة مثلها: جلسةٌ نجحت وتعثّر إنشاء شهادتها تبقى بلا
// شيء، ولا سبيل إلى إصدارها إلا بتعديل النتيجة — أي بالعبث بالسجلّ
// لأجل ورقة.
//
// وكلاهما لا يُكرَّر ما صدر، ولا يبعث ما حُذف قصداً، فإعادة الكبس لا تضرّ.
exports.backfillShields = async (req, res) => {
  try {
    const result = await runBackfill({ instituteId: req.user.institute });
    const certs = await backfillCertificates({
      instituteId: req.user.institute
    });

    const issued = [];
    if (result.shields > 0) issued.push(`${result.shields} درعاً`);
    if (certs.certificates > 0) issued.push(`${certs.certificates} شهادة`);

    const said = [];
    if (issued.length > 0) said.push(`أُصدر ${issued.join(' و')}`);
    if (result.repaired > 0) {
      said.push(`أُكمل مدى ${result.repaired} درعاً سابقاً`);
    }

    res.status(200).json({
      success: true,
      message: said.length > 0
        ? said.join('، و')
        : 'لا شيء مستحقّ — كل من أتمّ نال درعه وشهادته',
      data: { ...result, ...certs }
    });
  } catch (error) {
    logger.error('Error in backfillShields:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الاستدراك' });
  }
};

/**
 * يُفتَح للاختبار وحدَه: إلحاقُ خبر المطبعة حسابٌ خالصٌ على قائمةٍ
 * مقروءة، وسَوقُه عبر الطلب كلِّه يقتضي قاعدةَ بيانات.
 */
exports.__attachPrintOrders = attachPrintOrders;
