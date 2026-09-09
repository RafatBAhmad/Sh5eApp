const crypto = require('crypto');
const Press = require('../models/Press');
const Institute = require('../models/Institute');
const Certificate = require('../models/Certificate');
const Recitation = require('../models/Recitation');
const PrintOrder = require('../models/PrintOrder');
const { notify } = require('../utils/notify');
const logger = require('../utils/logger');

// ---------- أدوات مساعدة ----------
const LINK_VALIDITY_HOURS = parseInt(process.env.INVITE_VALIDITY_HOURS) || 24;
const linkExpiry = () => new Date(Date.now() + LINK_VALIDITY_HOURS * 60 * 60 * 1000);

const generateLinkCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();

const newUniqueLinkCode = async () => {
  let code = generateLinkCode();
  while (await Press.findOne({ linkCode: code })) {
    code = generateLinkCode();
  }
  return code;
};

const pressPayload = (press) => ({
  id: press._id,
  name: press.name,
  description: press.description,
  logo: press.logo,
  linkCode: press.linkCode,
  linkCodeExpiresAt: press.linkCodeExpiresAt,
  linkCodeValid: press.isLinkCodeValid(),
  isActive: press.isActive
});

// ====================================================================
//  جانب المطبعة (مالك المطبعة / press_admin)
// ====================================================================

// @desc    إنشاء مطبعة (المنشئ يصبح مالكها) — مطبعة واحدة لكل حساب
// @route   POST /api/press
// @access  Private
exports.createPress = async (req, res) => {
  try {
    const { name, description, logo } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم المطبعة مطلوب' });
    }

    const existing = await Press.findOne({ owner: req.user._id });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'أنت تملك مطبعة بالفعل — لا يمكن إنشاء أكثر من مطبعة بنفس الحساب'
      });
    }

    const press = await Press.create({
      name: name.trim(),
      description,
      logo,
      owner: req.user._id,
      linkCode: await newUniqueLinkCode(),
      linkCodeExpiresAt: linkExpiry()
    });

    res.status(201).json({
      success: true,
      message: 'تم إنشاء المطبعة بنجاح',
      data: pressPayload(press)
    });
  } catch (error) {
    logger.error('Error in createPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء المطبعة' });
  }
};

// جلب مطبعة المستخدم الحالي (أو null)
const findMyPress = (userId) => Press.findOne({ owner: userId });

// @desc    مطبعتي (مع إحصاءات) — أو ownsPress=false
// @route   GET /api/press/me
// @access  Private
exports.getMyPress = async (req, res) => {
  try {
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(200).json({ success: true, data: null });
    }

    const [darsCount, pendingOrders] = await Promise.all([
      Institute.countDocuments({ press: press._id }),
      PrintOrder.countDocuments({ press: press._id, status: 'pending' })
    ]);

    res.status(200).json({
      success: true,
      data: { ...pressPayload(press), darsCount, pendingOrders }
    });
  } catch (error) {
    logger.error('Error in getMyPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب المطبعة' });
  }
};

// @desc    توليد رمز ربط جديد (24 ساعة) — يبطل القديم
// @route   POST /api/press/me/regenerate-link
// @access  Private (owner)
exports.regeneratePressLink = async (req, res) => {
  try {
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(404).json({ success: false, message: 'لا تملك مطبعة' });
    }
    press.linkCode = await newUniqueLinkCode();
    press.linkCodeExpiresAt = linkExpiry();
    await press.save();
    res.status(200).json({
      success: true,
      message: 'تم توليد رمز ربط جديد',
      data: { linkCode: press.linkCode, linkCodeExpiresAt: press.linkCodeExpiresAt }
    });
  } catch (error) {
    logger.error('Error in regeneratePressLink:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في توليد الرمز' });
  }
};

// @desc    الدور المرتبطة بمطبعتي
// @route   GET /api/press/me/dars
// @access  Private (owner)
exports.getLinkedDars = async (req, res) => {
  try {
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(404).json({ success: false, message: 'لا تملك مطبعة' });
    }
    const dars = await Institute.find({ press: press._id })
      .select('name logo pressLinkedAt')
      .sort({ pressLinkedAt: -1 });

    // عدد الطلبات المعلّقة لكل دار
    const counts = await PrintOrder.aggregate([
      { $match: { press: press._id, status: 'pending' } },
      { $group: { _id: '$institute', count: { $sum: 1 } } }
    ]);
    const countMap = Object.fromEntries(counts.map((c) => [c._id.toString(), c.count]));

    res.status(200).json({
      success: true,
      data: dars.map((d) => ({
        id: d._id,
        name: d.name,
        logo: d.logo,
        linkedAt: d.pressLinkedAt,
        pendingOrders: countMap[d._id.toString()] || 0
      }))
    });
  } catch (error) {
    logger.error('Error in getLinkedDars:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الدور' });
  }
};

// @desc    فك ارتباط دار من المطبعة (من جانب المطبعة)
// @route   DELETE /api/press/me/dars/:instituteId
// @access  Private (owner)
exports.unlinkDarFromPress = async (req, res) => {
  try {
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(404).json({ success: false, message: 'لا تملك مطبعة' });
    }
    const institute = await Institute.findOne({
      _id: req.params.instituteId,
      press: press._id
    });
    if (!institute) {
      return res.status(404).json({ success: false, message: 'الدار غير مرتبطة بمطبعتك' });
    }
    institute.press = null;
    institute.pressLinkedAt = null;
    await institute.save();

    // إشعار مدير الدار
    notify({
      recipient: institute.owner,
      sender: req.user._id,
      type: 'general',
      title: 'إنهاء الارتباط بالمطبعة',
      message: `أنهت مطبعة «${press.name}» ارتباطها بدارك`,
      data: { pressId: press._id.toString() }
    }).catch(() => {});

    res.status(200).json({ success: true, message: 'تم فك الارتباط' });
  } catch (error) {
    logger.error('Error in unlinkDarFromPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في فك الارتباط' });
  }
};

// @desc    طلبات الطباعة الواردة لمطبعتي (فلترة بالحالة)
// @route   GET /api/press/me/orders
// @access  Private (owner)
/**
 * وصف الطلب كما تقرؤه المطبعة: اسم صاحبه وما يُنقش له.
 *
 * **والمكتوبُ يُقدَّم على المستنبَط.** نصُّ الطلب هو ما كتبه مديرُ الدار
 * حين أرسله — «بخطّ الثلث على ورقٍ مقوّى» — وكان يُبنى الوصفُ من الشهادة
 * دائماً فيُطمَس ما كُتب: بطاقةُ الطلب في شاشة المطبعة لا تعرض غيرَ هذا
 * السطر، فما كتبه الدارُ لا يبلغ المطبعةَ أبداً وإن حُفظ في قاعدة
 * البيانات. وهو نفسُه الذي يُسمّى به الطلبُ في إشعار تحديث الحالة، فلا
 * يستقيم أن يكون للطلب اسمان: اسمٌ في الكشف واسمٌ في الإشعار.
 *
 * ومن لم يكتب شيئاً فنصُّه المحفوظُ هو الوصفُ المستنبَط نفسُه (يُكتب عند
 * الإرسال)، والشهادةُ تبقى مرجعاً لطلبٍ قديمٍ حُفظ بلا نصّ.
 */
const orderLabel = (order) => {
  const written = String(order.notes || '').trim();
  if (written) return written;
  const cert = order.certificate;
  if (cert) {
    const parts = [cert.student?.name, cert.title].filter(Boolean);
    if (parts.length > 0) return parts.join(' — ');
  }
  return 'طلب طباعة';
};

exports.getPressOrders = async (req, res) => {
  try {
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(404).json({ success: false, message: 'لا تملك مطبعة' });
    }
    const { status } = req.query;
    const query = { press: press._id };
    if (status) query.status = status;

    /**
     * **وتُصفَّح ولا تُقَصّ.**
     *
     * كان يُؤخَذ أحدثُ مئتَي طلبٍ ويُسكَت عمّا وراءها: لا عددَ يُقال ولا
     * صفحةَ تُطلَب. فمطبعةٌ خدمت دوراً عدّةً حولاً كاملاً تُجاوز
     * المئتين، فتغيب عنها أقدمُ طلباتها **بلا خبر** — لا رسالةَ ولا
     * زرَّ «المزيد»، إنّما تنقص الشهاداتُ من الكشف وكأنّها لم تُرسَل.
     * وهي شكوى المطبعة بعينها: «لا تظهر لنا كلُّ الشهادات».
     *
     * فصار يُصفَّح، ويُردّ معه `total` — فالتطبيق يعرف أبقي شيءٌ أم لا،
     * ولا يظنّ الكشفَ تامّاً وهو ناقص.
     *
     * **والترتيبُ يُحسَم بفاصلٍ ثانٍ**: `createdAt` وحده لا يفصل بين
     * طلباتٍ أُرسلت في اللحظة نفسِها — والدارُ تُرسل دفعةً من الشهادات
     * بكبسةٍ واحدة فتتساوى تواريخُها إلى المللي ثانية. وما لا يفصله
     * الترتيبُ يُرتّبه المحرّكُ كيف شاء في كلّ استعلام، فيظهر الطلبُ
     * الواحد في الصفحتين ويغيب غيرُه عنهما جميعاً — فتشكو المطبعةُ
     * النقصَ ثانيةً وقد صُفِّح الكشف. و`_id` مُصاعِدٌ في الزمن لا يتكرّر،
     * فهو الفاصلُ الذي يستقرّ عليه الترتيب بين الصفحات.
     */
    const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
    const limit = Math.min(200, Math.max(1,
      Math.trunc(Number(req.query.limit) || 100)));

    const [total, orders] = await Promise.all([
      PrintOrder.countDocuments(query),
      PrintOrder.find(query)
        .populate('institute', 'name logo')
        .populate({
          path: 'certificate',
          // kind وawardParts وawardRange وpartsCompleted يبني منها الوصف
          select: 'certificateNumber kind awardParts awardRange partsCompleted student',
          populate: { path: 'student', select: 'name' }
        })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
    ]);

    res.status(200).json({
      success: true,
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      hasMore: page * limit < total,
      data: orders.map((o) => ({
        id: o._id,
        status: o.status,
        notes: o.notes,
        createdAt: o.createdAt,
        institute: o.institute
          ? { id: o.institute._id, name: o.institute.name, logo: o.institute.logo }
          : null,
        certificate: o.certificate
          ? {
              id: o.certificate._id,
              certificateNumber: o.certificate.certificateNumber,
              title: o.certificate.title,
              studentName: o.certificate.student?.name || ''
            }
          : null,
        // الوصف يحسمه الخادم: من الشهادة إن بقيت، وإلا فمن نصّ الطلب
        // المحفوظ. والتطبيق يعرض ما يصله ولا يخمّن
        label: orderLabel(o),
        // شهادةٌ حُذفت من الدار بعد إرسال طلبها — تُعرَّف لا تُخفى
        certificateMissing: !o.certificate
      }))
    });
  } catch (error) {
    logger.error('Error in getPressOrders:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الطلبات' });
  }
};

// @desc    تحديث حالة طلب طباعة
// @route   PATCH /api/press/me/orders/:orderId
// @access  Private (owner)
exports.updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['printing', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة غير صحيحة' });
    }
    const press = await findMyPress(req.user._id);
    if (!press) {
      return res.status(404).json({ success: false, message: 'لا تملك مطبعة' });
    }
    const order = await PrintOrder.findOne({ _id: req.params.orderId, press: press._id });
    if (!order) {
      return res.status(404).json({ success: false, message: 'الطلب غير موجود' });
    }
    order.status = status;
    await order.save();

    // حالة الشهادة تتبع حالة طلبها — وإلا افترق الدفتران:
    // المطبعة تكتب «اكتمل» والدار تقرأ «بانتظار الطباعة» أبداً، فيصل
    // مديرَها إشعارُ الاكتمال ثم لا يجد في «مطبوعة» شيئاً.
    //
    // والإلغاء يُعيدها «بانتظار الطباعة» لا يُسقطها: المطبعة اعتذرت عن
    // الطلب، والشهادة ما زالت مستحقّةً تُرسَل من جديد.
    const CERT_STATUS = {
      printing: 'in_printing',
      completed: 'printed',
      cancelled: 'requested'
    };
    const certStatus = CERT_STATUS[status];
    const certificate = await Certificate.findById(order.certificate);
    // شهادةٌ حُذفت من الدار بعد إرسال طلبها — الطلب يُحدَّث وحده
    if (certificate) {
      certificate.status = certStatus;
      if (status === 'completed') {
        certificate.printedBy = req.user._id;
        certificate.printedAt = new Date();
      }
      await certificate.save();

      // وسجلّ الجلسة يتبعها كما يتبعها حين تُحدَّث من الدار
      await Recitation.updateOne(
        { _id: certificate.recitation },
        {
          certificateStatus:
            { in_printing: 'printing', printed: 'printed' }[certStatus]
            || 'requested'
        }
      );
    }

    const statusText = { printing: 'قيد الطباعة', completed: 'مكتمل', cancelled: 'ملغى' }[status];
    // يُسمّى المطلوب في الإشعار: الدار تُرسل عشرات الطلبات، و«طلب طباعة
    // الشهادة أصبح مكتملاً» لا يقول أيَّ شهادة
    const named = String(order.notes || '').trim();
    notify({
      recipient: order.requestedBy,
      sender: req.user._id,
      type: 'general',
      title: 'تحديث طلب الطباعة',
      message: named
        ? `${named} — ${statusText}`
        : `طلب طباعة الشهادة أصبح: ${statusText}`,
      // يستلمه صاحب الدار لا المطبعة، فوجهته شاشة مطبعة داره
      data: { orderId: order._id.toString(), status, deepLink: '/dar-press' }
    }).catch(() => {});

    // وصاحبها يُبشَّر بها — كما يُبشَّر حين تُعلَّم مطبوعةً من الدار.
    // كان الخبر يقف عند مدير الدار، والشهادة شهادةُ الطالب
    if (status === 'completed' && certificate) {
      notify({
        recipient: certificate.student,
        sender: req.user._id,
        type: 'certificate_ready',
        title: 'شهادتك جاهزة!',
        message: `تمت طباعة ${named || 'شهادتك'} — يمكنك استلامها من الإدارة`,
        data: { certificateId: certificate._id.toString() }
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'تم تحديث الحالة', data: { status } });
  } catch (error) {
    logger.error('Error in updateOrderStatus:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الحالة' });
  }
};

// ====================================================================
//  جانب الدار (مدير/مشرف الدار)
// ====================================================================

// @desc    المطبعة المرتبطة بداري (أو null)
// @route   GET /api/press/my-dar
// @access  Private (super_admin, admin)
exports.getDarPress = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute)
      .populate('press', 'name logo description');
    if (!institute || !institute.press) {
      return res.status(200).json({ success: true, data: null });
    }
    res.status(200).json({
      success: true,
      data: {
        id: institute.press._id,
        name: institute.press.name,
        logo: institute.press.logo,
        description: institute.press.description,
        linkedAt: institute.pressLinkedAt
      }
    });
  } catch (error) {
    logger.error('Error in getDarPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب المطبعة' });
  }
};

// @desc    ربط الدار بمطبعة عبر رمز الربط
// @route   POST /api/press/link
// @access  Private (super_admin, admin)
exports.linkDarToPress = async (req, res) => {
  try {
    const { linkCode } = req.body;
    if (!linkCode || !linkCode.trim()) {
      return res.status(400).json({ success: false, message: 'رمز الربط مطلوب' });
    }
    const press = await Press.findOne({ linkCode: linkCode.trim().toUpperCase() });
    if (!press || !press.isActive) {
      return res.status(404).json({ success: false, message: 'رمز الربط غير صحيح' });
    }
    if (!press.isLinkCodeValid()) {
      return res.status(400).json({ success: false, message: 'انتهت صلاحية رمز الربط — اطلب رمزاً جديداً' });
    }

    const institute = await Institute.findById(req.user.institute);
    if (institute.press && institute.press.toString() === press._id.toString()) {
      return res.status(400).json({ success: false, message: 'دارك مرتبطة بهذه المطبعة بالفعل' });
    }
    institute.press = press._id;
    institute.pressLinkedAt = new Date();
    await institute.save();

    notify({
      recipient: press.owner,
      sender: req.user._id,
      type: 'general',
      title: 'ارتباط دار جديدة',
      message: `ارتبطت دار «${institute.name}» بمطبعتك`,
      data: { instituteId: institute._id.toString() }
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'تم الارتباط بالمطبعة بنجاح',
      data: { id: press._id, name: press.name, logo: press.logo }
    });
  } catch (error) {
    logger.error('Error in linkDarToPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الارتباط بالمطبعة' });
  }
};

// @desc    فك ارتباط الدار عن مطبعتها (من جانب الدار)
// @route   DELETE /api/press/link
// @access  Private (super_admin, admin)
exports.unlinkDar = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute);
    if (!institute || !institute.press) {
      return res.status(400).json({ success: false, message: 'دارك غير مرتبطة بأي مطبعة' });
    }
    const pressId = institute.press;
    institute.press = null;
    institute.pressLinkedAt = null;
    await institute.save();

    const press = await Press.findById(pressId).select('owner name');
    if (press) {
      notify({
        recipient: press.owner,
        sender: req.user._id,
        type: 'general',
        title: 'إنهاء ارتباط دار',
        message: `أنهت دار «${institute.name}» ارتباطها بمطبعتك`,
        data: { instituteId: institute._id.toString() }
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'تم فك الارتباط بالمطبعة' });
  } catch (error) {
    logger.error('Error in unlinkDar:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في فك الارتباط' });
  }
};

// @desc    إرسال شهادة إلى مطبعة الدار للطباعة
// @route   POST /api/press/orders
// @access  Private (super_admin, admin)
exports.sendCertificateToPress = async (req, res) => {
  try {
    const { certificateId, notes } = req.body;
    const institute = await Institute.findById(req.user.institute);
    if (!institute || !institute.press) {
      return res.status(400).json({ success: false, message: 'اربط دارك بمطبعة أولاً' });
    }

    const certificate = await Certificate.findOne({
      _id: certificateId,
      institute: institute._id
    }).populate('student', 'name');
    if (!certificate) {
      return res.status(404).json({ success: false, message: 'الشهادة غير موجودة' });
    }

    // منع تكرار طلب لنفس الشهادة إن كان قائماً
    const existing = await PrintOrder.findOne({
      certificate: certificate._id,
      press: institute.press,
      status: { $in: ['pending', 'printing'] }
    });
    if (existing) {
      return res.status(400).json({ success: false, message: 'يوجد طلب طباعة قائم لهذه الشهادة' });
    }

    // وصفُ المطلوب يُكتب في الطلب نفسه لا يُترك للربط وحده — كما تفعل
    // الدروع. فالمطبعة كانت تستقبل الشهادات بلا اسمٍ ولا رقم: بطاقةٌ
    // فيها «— شهادة» لا غير، لأن الوصف كان يُقرأ من الشهادة المرتبطة،
    // فإن حُذفت من الدار لم يبقَ في الطلب ما يدلّ عليه.
    const described = String(notes || '').trim() ||
      [certificate.student?.name, certificate.title]
        .filter(Boolean)
        .join(' — ');

    const order = await PrintOrder.create({
      press: institute.press,
      institute: institute._id,
      certificate: certificate._id,
      requestedBy: req.user._id,
      notes: described
    });

    const press = await Press.findById(institute.press).select('owner name');
    if (press) {
      notify({
        recipient: press.owner,
        sender: req.user._id,
        type: 'general',
        title: 'طلب طباعة جديد',
        message: `طلب طباعة شهادة من دار «${institute.name}»`,
        // يستلمه مالك المطبعة — وجهته شاشة المطبعة
        data: { orderId: order._id.toString(), deepLink: '/press' }
      }).catch(() => {});
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال الشهادة للمطبعة',
      data: { id: order._id, status: order.status }
    });
  } catch (error) {
    logger.error('Error in sendCertificateToPress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال الشهادة' });
  }
};
