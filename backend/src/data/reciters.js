/**
 * القرّاء وروابطُ تلاواتهم — **في الخادم لا في التطبيق.**
 *
 * ولمَ هنا؟ لأنّ الصوت لا يُحزَم مع التطبيق بل يُبثّ من شبكةٍ عامّة
 * (islamic.network)، وتلك خارج يدنا: قارئٌ قد يُرفَع وآخرُ قد يُسحَب،
 * ومُضيفٌ قد يتبدّل. فلو كان الجدول في التطبيق لَلزم إصدارٌ جديدٌ في
 * المتجر لكلّ تبدّل، وانتظرَ الناسُ أسبوعاً ليسمعوا آية.
 *
 * **والصوتُ لا يُستضاف على خادمنا**: نطاقٌ تردديٌّ بلا حدّ لا يحتمله
 * اشتراكٌ شهري. وهو كذلك سببُ كون هذه الميزة مجّانيةً للناس كافّة: ما
 * لا يُنفَق عليه لا يُؤخَذ عليه ثمن.
 *
 * **وحقوقُ التسجيلات لأصحابها.** هذه شبكةٌ عامّة تخدم الملفّات، وليست
 * تنازلاً عن حقّ قارئٍ ولا ناشر. فإن طُلب سحبُ قارئٍ سُحب من هذا الجدول
 * وحده، ويسري على الناس كافّةً من غير إصدار.
 *
 * ومعدّلُ البتّ يختلف من قارئٍ لقارئ على الشبكة نفسها: العفاسي
 * والحصري على ١٢٨، وعبد الباسط وأيمن سويد على ٦٤ ولا شيء فوقه. فلكلّ
 * قارئٍ رابطُه كاملاً لا قالبٌ واحدٌ يُركَّب عليه اسمُه — وقد جُرّب
 * كلُّ واحدٍ منها على أربع آياتٍ من أطراف المصحف قبل أن يُكتب.
 */

/** الشبكةُ التي تُبثّ منها التلاوات — تُذكَر للمستخدم كما يُذكَر المصدر */
const AUDIO_SOURCE = {
  name: 'Islamic Network',
  url: 'https://islamic.network/quran/'
};

/**
 * `{ayah}` في الرابط رقمُ الآية في **الترقيم المتّصل** من الفاتحة
 * (١–٦٢٣٦) — وهو عينُ ترقيم أصل المصحف المرفق، فلا جدولَ تحويلٍ بينهما.
 */
const RECITERS = [
  {
    key: 'husary',
    name: 'محمود خليل الحصري',
    note: 'مرتّل — أوضحُهم للمتعلّم',
    url: 'https://cdn.islamic.network/quran/audio/128/ar.husary/{ayah}.mp3'
  },
  {
    key: 'husary-mujawwad',
    name: 'محمود خليل الحصري',
    note: 'مجوّد',
    url: 'https://cdn.islamic.network/quran/audio/128/ar.husarymujawwad/{ayah}.mp3'
  },
  {
    key: 'minshawi',
    name: 'محمد صديق المنشاوي',
    note: 'مرتّل',
    url: 'https://cdn.islamic.network/quran/audio/128/ar.minshawi/{ayah}.mp3'
  },
  {
    key: 'abdulbasit',
    name: 'عبد الباسط عبد الصمد',
    note: 'مرتّل',
    url: 'https://cdn.islamic.network/quran/audio/64/ar.abdulsamad/{ayah}.mp3'
  },
  {
    key: 'alafasy',
    name: 'مشاري العفاسي',
    note: 'مرتّل',
    url: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/{ayah}.mp3'
  },
  {
    key: 'muaiqly',
    name: 'ماهر المعيقلي',
    note: 'مرتّل',
    url: 'https://cdn.islamic.network/quran/audio/128/ar.mahermuaiqly/{ayah}.mp3'
  },
  {
    key: 'swoaid',
    name: 'أيمن سويد',
    note: 'شيخُ تجويدٍ — يُبيّن الأحكام في تلاوته',
    url: 'https://cdn.islamic.network/quran/audio/64/ar.aymanswoaid/{ayah}.mp3'
  }
];

/** القارئُ الافتراضي: الحصري — وهو المعلّم، والتطبيقُ للمتعلّم */
const DEFAULT_RECITER = 'husary';

module.exports = { RECITERS, DEFAULT_RECITER, AUDIO_SOURCE };
