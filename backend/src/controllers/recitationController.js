const Recitation = require('../models/Recitation');
const User = require('../models/User');
const Group = require('../models/Group');
const Notification = require('../models/Notification');
const Certificate = require('../models/Certificate');
const moment = require('moment-timezone');

// Default timezone for the application (Saudi Arabia)
const DEFAULT_TIMEZONE = process.env.TIMEZONE || 'Asia/Riyadh';

// @desc    Create recitation booking
// @route   POST /api/recitations
// @access  Private (Admin, Teacher)
exports.createRecitation = async (req, res) => {
  try {
    const { studentId, teacherId, parts, scheduledDate, scheduledTime, notes } = req.body;

    // Validate required fields
    if (!studentId || !teacherId || !parts || !scheduledDate || !scheduledTime) {
      return res.status(400).json({
        success: false,
        message: 'جميع الحقول المطلوبة يجب تعبئتها'
      });
    }

    // Validate parts array
    if (!Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'يجب تحديد جزء واحد على الأقل'
      });
    }

    // Convert scheduledDate to proper timezone
    const scheduledDateInTimezone = moment.tz(scheduledDate, DEFAULT_TIMEZONE).toDate();

    // Get student details
    const student = await User.findById(studentId);
    if (!student || student.role !== 'student') {
      return res.status(404).json({
        success: false,
        message: 'الطالب غير موجود'
      });
    }

    // Get teacher details
    const teacher = await User.findById(teacherId);
    if (!teacher || teacher.role !== 'teacher') {
      return res.status(404).json({
        success: false,
        message: 'الشيخ غير موجود'
      });
    }

    // Check for scheduling conflicts
    const conflict = await Recitation.findOne({
      $or: [
        // Check if student already has a recitation scheduled at the same date/time
        {
          student: studentId,
          status: { $in: ['scheduled', 'rescheduled'] },
          scheduledDate: scheduledDateInTimezone,
          scheduledTime: scheduledTime
        },
        // Check if teacher already has a recitation scheduled at the same date/time
        {
          teacher: teacherId,
          status: { $in: ['scheduled', 'rescheduled'] },
          scheduledDate: scheduledDateInTimezone,
          scheduledTime: scheduledTime
        }
      ]
    });

    if (conflict) {
      const conflictType = conflict.student.toString() === studentId.toString()
        ? 'للطالب'
        : 'للشيخ';
      return res.status(400).json({
        success: false,
        message: `يوجد تعارض في الموعد ${conflictType}، يرجى اختيار وقت آخر`
      });
    }

    // Create recitation
    const recitation = await Recitation.create({
      student: studentId,
      institute: req.user.institute,
      group: student.group,
      teacher: teacherId,
      supervisor: req.user._id,
      parts,
      scheduledDate: scheduledDateInTimezone,
      scheduledTime,
      notes,
      status: 'scheduled'
    });

    // Populate recitation details
    await recitation.populate([
      { path: 'student', select: 'name phoneNumber' },
      { path: 'teacher', select: 'name' },
      { path: 'supervisor', select: 'name' }
    ]);

    // Send notification to student
    await Notification.create({
      recipient: studentId,
      sender: req.user._id,
      type: 'recitation_scheduled',
      title: 'تم حجز موعد تسميع',
      message: `تم تحديد موعد تسميع لك في ${new Date(scheduledDate).toLocaleDateString('ar')} مع الشيخ ${teacher.name}`,
      data: { recitationId: recitation._id }
    });

    // Send notification to parent if exists
    if (student.parentId) {
      await Notification.create({
        recipient: student.parentId,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'موعد تسميع لابنك/ابنتك',
        message: `تم حجز موعد تسميع لـ ${student.name} في ${new Date(scheduledDate).toLocaleDateString('ar')} مع الشيخ ${teacher.name}`,
        data: { recitationId: recitation._id, studentId: student._id }
      });
    }

    res.status(201).json({
      success: true,
      message: 'تم حجز موعد التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    console.error('Error in createRecitation:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في حجز موعد التسميع'
    });
  }
};

// @desc    Get all recitations (with filters)
// @route   GET /api/recitations
// @access  Private
exports.getRecitations = async (req, res) => {
  try {
    const { status, studentId, teacherId, startDate, endDate, page, limit } = req.query;

    let query = { institute: req.user.institute };

    // Apply filters
    if (status) query.status = status;
    if (studentId) query.student = studentId;
    if (teacherId) query.teacher = teacherId;

    if (startDate || endDate) {
      query.scheduledDate = {};
      if (startDate) query.scheduledDate.$gte = new Date(startDate);
      if (endDate) query.scheduledDate.$lte = new Date(endDate);
    }

    // Pagination
    const pageNumber = parseInt(page) || 1;
    const limitNumber = parseInt(limit) || 10;
    const skip = (pageNumber - 1) * limitNumber;

    // Get total count for pagination info
    const total = await Recitation.countDocuments(query);

    const recitations = await Recitation.find(query)
      .populate('student', 'name phoneNumber')
      .populate('teacher', 'name')
      .populate('supervisor', 'name')
      .sort({ scheduledDate: -1 })
      .skip(skip)
      .limit(limitNumber)
      .lean(); // Use lean() for better performance on read-only queries

    res.status(200).json({
      success: true,
      count: recitations.length,
      data: recitations,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    console.error('Error in getRecitations:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب مواعيد التسميع'
    });
  }
};

// @desc    Get single recitation
// @route   GET /api/recitations/:id
// @access  Private
exports.getRecitation = async (req, res) => {
  try {
    const recitation = await Recitation.findById(req.params.id)
      .populate('student', 'name phoneNumber avatar')
      .populate('teacher', 'name')
      .populate('supervisor', 'name')
      .populate('group', 'name');

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    res.status(200).json({
      success: true,
      data: recitation
    });
  } catch (error) {
    console.error('Error in getRecitation:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات التسميع'
    });
  }
};

// @desc    Update recitation result
// @route   PUT /api/recitations/:id/result
// @access  Private (Admin, Teacher)
exports.updateRecitationResult = async (req, res) => {
  try {
    const { passed, grade, score, notes, mistakes } = req.body;

    const recitation = await Recitation.findById(req.params.id);

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    // Update result
    recitation.result = {
      passed,
      grade,
      score,
      notes,
      mistakes: mistakes || [],
      completedAt: new Date()
    };

    recitation.status = passed ? 'completed' : 'failed';
    await recitation.save();

    // Populate for response
    await recitation.populate([
      { path: 'student', select: 'name phoneNumber parentId' },
      { path: 'teacher', select: 'name' }
    ]);

    // Send notification to student
    await Notification.create({
      recipient: recitation.student._id,
      sender: req.user._id,
      type: 'result_published',
      title: passed ? 'نجحت في التسميع!' : 'نتيجة التسميع',
      message: passed
        ? `مبارك! لقد نجحت في تسميع ${recitation.parts.length} جزء بتقدير: ${grade}`
        : `للأسف لم تنجح في التسميع هذه المرة، يرجى المراجعة والمحاولة مرة أخرى`,
      data: { recitationId: recitation._id }
    });

    // If passed, request certificate
    if (passed) {
      recitation.certificateRequested = true;
      recitation.certificateRequestedAt = new Date();
      recitation.certificateStatus = 'requested';
      await recitation.save();

      // Create certificate record
      const certificateNumber = `CERT-${Date.now()}-${recitation.student._id.toString().slice(-6)}`;

      await Certificate.create({
        student: recitation.student._id,
        institute: recitation.institute,
        recitation: recitation._id,
        certificateNumber,
        partsCompleted: recitation.parts,
        status: 'requested'
      });

      // Notify print department (users with admin role)
      const admins = await User.find({
        institute: recitation.institute,
        role: { $in: ['admin', 'super_admin'] }
      });

      for (const admin of admins) {
        await Notification.create({
          recipient: admin._id,
          sender: req.user._id,
          type: 'certificate_ready',
          title: 'طلب طباعة شهادة جديد',
          message: `الطالب ${recitation.student.name} نجح في تسميع ${recitation.parts.length} جزء ويحتاج شهادة`,
          data: {
            recitationId: recitation._id,
            studentId: recitation.student._id,
            certificateNumber
          }
        });
      }
    }

    // Send notification to parent
    if (recitation.student.parentId) {
      await Notification.create({
        recipient: recitation.student.parentId,
        sender: req.user._id,
        type: 'result_published',
        title: 'نتيجة تسميع ابنك/ابنتك',
        message: passed
          ? `مبارك! ${recitation.student.name} نجح في التسميع بتقدير: ${grade}`
          : `${recitation.student.name} لم ينجح في التسميع هذه المرة`,
        data: { recitationId: recitation._id, studentId: recitation.student._id }
      });
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث نتيجة التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    console.error('Error in updateRecitationResult:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث نتيجة التسميع'
    });
  }
};

// @desc    Cancel or reschedule recitation
// @route   PUT /api/recitations/:id
// @access  Private (Admin, Teacher)
exports.updateRecitation = async (req, res) => {
  try {
    const { scheduledDate, scheduledTime, status, notes } = req.body;

    const recitation = await Recitation.findById(req.params.id);

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    if (scheduledDate) recitation.scheduledDate = scheduledDate;
    if (scheduledTime) recitation.scheduledTime = scheduledTime;
    if (status) recitation.status = status;
    if (notes) recitation.notes = notes;

    await recitation.save();

    // Populate for response
    await recitation.populate([
      { path: 'student', select: 'name phoneNumber' },
      { path: 'teacher', select: 'name' }
    ]);

    // Send notification
    if (status === 'rescheduled' || (scheduledDate || scheduledTime)) {
      await Notification.create({
        recipient: recitation.student._id,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'تم تعديل موعد التسميع',
        message: `تم تعديل موعد التسميع الخاص بك`,
        data: { recitationId: recitation._id }
      });
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث موعد التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    console.error('Error in updateRecitation:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث موعد التسميع'
    });
  }
};

// @desc    Delete recitation
// @route   DELETE /api/recitations/:id
// @access  Private (Admin)
exports.deleteRecitation = async (req, res) => {
  try {
    const recitation = await Recitation.findById(req.params.id);

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    await recitation.deleteOne();

    res.status(200).json({
      success: true,
      message: 'تم حذف موعد التسميع بنجاح'
    });
  } catch (error) {
    console.error('Error in deleteRecitation:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في حذف موعد التسميع'
    });
  }
};
