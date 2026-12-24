/**
 * مُدُنٌ تُحسب بها المواقيت — **في الخادم لا في التطبيق**، كجدول القرّاء.
 *
 * ولمَ هنا؟ لأنّ المدينةَ قد تُزاد ويُصحَّح إحداثيٌّ وتتبدّل الطريقةُ
 * المعتمدةُ في بلد، فلو كان الجدولُ في التطبيق لَلزم إصدارٌ في المتجر
 * لكلّ تصحيح.
 *
 * **والمدينةُ لا تُحفَظ باسمها في المنبّه بل بإحداثيّها**: من جدول
 * منبّهه على «رام الله» ثم حُذفت من الجدول أو تبدّل مفتاحُها بقي منبّهُه
 * يرنّ في وقته — ولا يُنتظَر منه أن يُعيد اختيارها.
 *
 * والمدنُ قريبةٌ بعضُها من بعض في فلسطين، والفرقُ بينها دقيقةٌ أو
 * دقيقتان، فليس المقصودُ دقّةَ المتر بل أن يجد صاحبُه اسمَ بلده.
 */

/**
 * كلُّ مدينة: مفتاحٌ، واسمٌ عربيّ، وبلدٌ، وإحداثيّان، وطريقةُ الحساب
 * المعتمدةُ في بلدها (مفاتيحُها في `services/prayerTimes.js`).
 */
const LOCATIONS = [
  // فلسطين
  { key: 'jerusalem', city: 'القدس', country: 'فلسطين', latitude: 31.7781, longitude: 35.2258, method: 'jordan' },
  { key: 'ramallah', city: 'رام الله', country: 'فلسطين', latitude: 31.9038, longitude: 35.2034, method: 'jordan' },
  { key: 'nablus', city: 'نابلس', country: 'فلسطين', latitude: 32.2211, longitude: 35.2544, method: 'jordan' },
  { key: 'hebron', city: 'الخليل', country: 'فلسطين', latitude: 31.5326, longitude: 35.0998, method: 'jordan' },
  { key: 'bethlehem', city: 'بيت لحم', country: 'فلسطين', latitude: 31.7054, longitude: 35.2024, method: 'jordan' },
  { key: 'jenin', city: 'جنين', country: 'فلسطين', latitude: 32.4597, longitude: 35.3000, method: 'jordan' },
  { key: 'tulkarm', city: 'طولكرم', country: 'فلسطين', latitude: 32.3104, longitude: 35.0286, method: 'jordan' },
  { key: 'qalqilya', city: 'قلقيلية', country: 'فلسطين', latitude: 32.1896, longitude: 34.9706, method: 'jordan' },
  { key: 'jericho', city: 'أريحا', country: 'فلسطين', latitude: 31.8667, longitude: 35.4500, method: 'jordan' },
  { key: 'salfit', city: 'سلفيت', country: 'فلسطين', latitude: 32.0848, longitude: 35.1800, method: 'jordan' },
  { key: 'tubas', city: 'طوباس', country: 'فلسطين', latitude: 32.3206, longitude: 35.3697, method: 'jordan' },
  { key: 'gaza', city: 'غزة', country: 'فلسطين', latitude: 31.5017, longitude: 34.4668, method: 'jordan' },
  { key: 'khanyounis', city: 'خان يونس', country: 'فلسطين', latitude: 31.3400, longitude: 34.3063, method: 'jordan' },
  { key: 'rafah', city: 'رفح', country: 'فلسطين', latitude: 31.2968, longitude: 34.2435, method: 'jordan' },
  { key: 'haifa', city: 'حيفا', country: 'فلسطين', latitude: 32.7940, longitude: 34.9896, method: 'jordan' },
  { key: 'nazareth', city: 'الناصرة', country: 'فلسطين', latitude: 32.7021, longitude: 35.2978, method: 'jordan' },
  { key: 'akka', city: 'عكّا', country: 'فلسطين', latitude: 32.9281, longitude: 35.0820, method: 'jordan' },
  { key: 'yafa', city: 'يافا', country: 'فلسطين', latitude: 32.0530, longitude: 34.7520, method: 'jordan' },
  { key: 'beersheba', city: 'بئر السبع', country: 'فلسطين', latitude: 31.2520, longitude: 34.7915, method: 'jordan' },

  // الأردن
  { key: 'amman', city: 'عمّان', country: 'الأردن', latitude: 31.9454, longitude: 35.9284, method: 'jordan' },
  { key: 'irbid', city: 'إربد', country: 'الأردن', latitude: 32.5556, longitude: 35.8500, method: 'jordan' },
  { key: 'zarqa', city: 'الزرقاء', country: 'الأردن', latitude: 32.0728, longitude: 36.0880, method: 'jordan' },
  { key: 'aqaba', city: 'العقبة', country: 'الأردن', latitude: 29.5321, longitude: 35.0063, method: 'jordan' },

  // الشام
  { key: 'damascus', city: 'دمشق', country: 'سوريا', latitude: 33.5138, longitude: 36.2765, method: 'mwl' },
  { key: 'aleppo', city: 'حلب', country: 'سوريا', latitude: 36.2021, longitude: 37.1343, method: 'mwl' },
  { key: 'homs', city: 'حمص', country: 'سوريا', latitude: 34.7324, longitude: 36.7137, method: 'mwl' },
  { key: 'beirut', city: 'بيروت', country: 'لبنان', latitude: 33.8938, longitude: 35.5018, method: 'mwl' },

  // مصر والسودان
  { key: 'cairo', city: 'القاهرة', country: 'مصر', latitude: 30.0444, longitude: 31.2357, method: 'egypt' },
  { key: 'alexandria', city: 'الإسكندرية', country: 'مصر', latitude: 31.2001, longitude: 29.9187, method: 'egypt' },
  { key: 'aswan', city: 'أسوان', country: 'مصر', latitude: 24.0889, longitude: 32.8998, method: 'egypt' },
  { key: 'khartoum', city: 'الخرطوم', country: 'السودان', latitude: 15.5007, longitude: 32.5599, method: 'egypt' },

  // الخليج والجزيرة
  { key: 'makkah', city: 'مكة المكرمة', country: 'السعودية', latitude: 21.4225, longitude: 39.8262, method: 'ummAlQura' },
  { key: 'madinah', city: 'المدينة المنورة', country: 'السعودية', latitude: 24.4686, longitude: 39.6142, method: 'ummAlQura' },
  { key: 'riyadh', city: 'الرياض', country: 'السعودية', latitude: 24.7136, longitude: 46.6753, method: 'ummAlQura' },
  { key: 'jeddah', city: 'جدّة', country: 'السعودية', latitude: 21.4858, longitude: 39.1925, method: 'ummAlQura' },
  { key: 'dammam', city: 'الدمّام', country: 'السعودية', latitude: 26.3927, longitude: 49.9777, method: 'ummAlQura' },
  { key: 'dubai', city: 'دبي', country: 'الإمارات', latitude: 25.2048, longitude: 55.2708, method: 'dubai' },
  { key: 'abudhabi', city: 'أبوظبي', country: 'الإمارات', latitude: 24.4539, longitude: 54.3773, method: 'dubai' },
  { key: 'sharjah', city: 'الشارقة', country: 'الإمارات', latitude: 25.3463, longitude: 55.4209, method: 'dubai' },
  { key: 'doha', city: 'الدوحة', country: 'قطر', latitude: 25.2854, longitude: 51.5310, method: 'qatar' },
  { key: 'kuwaitcity', city: 'الكويت', country: 'الكويت', latitude: 29.3759, longitude: 47.9774, method: 'kuwait' },
  { key: 'manama', city: 'المنامة', country: 'البحرين', latitude: 26.2285, longitude: 50.5860, method: 'kuwait' },
  { key: 'muscat', city: 'مسقط', country: 'عُمان', latitude: 23.5880, longitude: 58.3829, method: 'mwl' },
  { key: 'sanaa', city: 'صنعاء', country: 'اليمن', latitude: 15.3694, longitude: 44.1910, method: 'mwl' },
  { key: 'aden', city: 'عدن', country: 'اليمن', latitude: 12.7794, longitude: 45.0367, method: 'mwl' },

  // العراق
  { key: 'baghdad', city: 'بغداد', country: 'العراق', latitude: 33.3152, longitude: 44.3661, method: 'karachi' },
  { key: 'basra', city: 'البصرة', country: 'العراق', latitude: 30.5081, longitude: 47.7835, method: 'karachi' },
  { key: 'mosul', city: 'الموصل', country: 'العراق', latitude: 36.3350, longitude: 43.1189, method: 'karachi' },
  { key: 'erbil', city: 'أربيل', country: 'العراق', latitude: 36.1901, longitude: 44.0091, method: 'karachi' },

  // المغرب العربي
  { key: 'casablanca', city: 'الدار البيضاء', country: 'المغرب', latitude: 33.5731, longitude: -7.5898, method: 'mwl' },
  { key: 'rabat', city: 'الرباط', country: 'المغرب', latitude: 34.0209, longitude: -6.8416, method: 'mwl' },
  { key: 'algiers', city: 'الجزائر', country: 'الجزائر', latitude: 36.7538, longitude: 3.0588, method: 'mwl' },
  { key: 'tunis', city: 'تونس', country: 'تونس', latitude: 36.8065, longitude: 10.1815, method: 'mwl' },
  { key: 'tripoli', city: 'طرابلس', country: 'ليبيا', latitude: 32.8872, longitude: 13.1913, method: 'mwl' },
  { key: 'nouakchott', city: 'نواكشوط', country: 'موريتانيا', latitude: 18.0735, longitude: -15.9582, method: 'mwl' },

  // مَهاجرُ الناس
  { key: 'istanbul', city: 'إسطنبول', country: 'تركيا', latitude: 41.0082, longitude: 28.9784, method: 'turkey' },
  { key: 'ankara', city: 'أنقرة', country: 'تركيا', latitude: 39.9334, longitude: 32.8597, method: 'turkey' },
  { key: 'london', city: 'لندن', country: 'بريطانيا', latitude: 51.5074, longitude: -0.1278, method: 'moonsighting' },
  { key: 'manchester', city: 'مانشستر', country: 'بريطانيا', latitude: 53.4808, longitude: -2.2426, method: 'moonsighting' },
  { key: 'berlin', city: 'برلين', country: 'ألمانيا', latitude: 52.5200, longitude: 13.4050, method: 'moonsighting' },
  { key: 'paris', city: 'باريس', country: 'فرنسا', latitude: 48.8566, longitude: 2.3522, method: 'moonsighting' },
  { key: 'stockholm', city: 'ستوكهولم', country: 'السويد', latitude: 59.3293, longitude: 18.0686, method: 'moonsighting' },
  { key: 'newyork', city: 'نيويورك', country: 'أمريكا', latitude: 40.7128, longitude: -74.0060, method: 'northAmerica' },
  { key: 'chicago', city: 'شيكاغو', country: 'أمريكا', latitude: 41.8781, longitude: -87.6298, method: 'northAmerica' },
  { key: 'toronto', city: 'تورنتو', country: 'كندا', latitude: 43.6532, longitude: -79.3832, method: 'northAmerica' },
  { key: 'kualalumpur', city: 'كوالالمبور', country: 'ماليزيا', latitude: 3.1390, longitude: 101.6869, method: 'mwl' },
  { key: 'jakarta', city: 'جاكرتا', country: 'إندونيسيا', latitude: -6.2088, longitude: 106.8456, method: 'mwl' },
  { key: 'karachi', city: 'كراتشي', country: 'باكستان', latitude: 24.8607, longitude: 67.0011, method: 'karachi' },
  { key: 'mogadishu', city: 'مقديشو', country: 'الصومال', latitude: 2.0469, longitude: 45.3182, method: 'mwl' }
];

module.exports = { LOCATIONS };
