const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'غير مصرح لك بالوصول إلى هذا المسار'
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = await User.findById(decoded.id).select('-password');

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'المستخدم غير موجود'
      });
    }

    if (!req.user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'هذا الحساب غير نشط'
      });
    }

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'رمز التوثيق غير صالح'
    });
  }
};

// Authorize specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `المستخدم بصلاحية ${req.user.role} غير مصرح له بالوصول إلى هذا المسار`
      });
    }
    next();
  };
};

// Check if user belongs to the same institute
exports.checkInstitute = async (req, res, next) => {
  try {
    if (req.user.role === 'super_admin') {
      return next();
    }

    const instituteId = req.params.instituteId || req.body.institute;

    if (!instituteId) {
      return res.status(400).json({
        success: false,
        message: 'معرف الدار مطلوب'
      });
    }

    if (!req.user.institute || req.user.institute.toString() !== instituteId.toString()) {
      return res.status(403).json({
        success: false,
        message: 'غير مصرح لك بالوصول إلى بيانات هذه الدار'
      });
    }

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'حدث خطأ في التحقق من الصلاحيات'
    });
  }
};
