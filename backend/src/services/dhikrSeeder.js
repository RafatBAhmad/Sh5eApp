const DhikrCategory = require('../models/DhikrCategory');
const DhikrItem = require('../models/DhikrItem');
const PlatformSettings = require('../models/PlatformSettings');
const { VERSION, categories, items } = require('../data/dhikrSeed');
const logger = require('../utils/logger');

/**
 * زرعُ الأذكار في القاعدة عند الإقلاع.
 *
 * ثلاثة شروطٍ حكمت شكلَه:
 *
 *   ١) **لا يُكرِّر**: المطابقة بـ`key` الثابت لا بالنصّ، فإعادةُ الإقلاع
 *      مئةَ مرّةٍ لا تزيد ذِكراً واحداً.
 *   ٢) **لا يدهس تعديل الدار**: البذرةُ تُعاد فقط حين ترتفع `VERSION`،
 *      فمن صحّح شكلَ كلمةٍ في القاعدة لا يجدها عادت في الإقلاع التالي.
 *   ٣) **لا يُفشل الإقلاع**: تعثّرُ البذرة يُسجَّل ويمضي الخادم — الأذكار
 *      بابٌ من التطبيق لا شرطٌ لعمله.
 */
async function seedDhikr() {
  try {
    const settings = await PlatformSettings.get();
    const current = Number(settings.dhikrSeedVersion) || 0;
    if (current >= VERSION) return { skipped: true, version: current };

    let categoryCount = 0;
    for (const category of categories) {
      await DhikrCategory.updateOne(
        { key: category.key },
        { $set: category },
        { upsert: true }
      );
      categoryCount += 1;
    }

    let itemCount = 0;
    for (const item of items) {
      await DhikrItem.updateOne(
        { key: item.key },
        { $set: item },
        { upsert: true }
      );
      itemCount += 1;
    }

    settings.dhikrSeedVersion = VERSION;
    await settings.save();

    logger.info(
      `Dhikr seed v${VERSION}: ${categoryCount} categories, ${itemCount} items`
    );
    return { skipped: false, version: VERSION, categoryCount, itemCount };
  } catch (error) {
    logger.error('Dhikr seed failed', { error: error.message });
    return { skipped: true, error: error.message };
  }
}

module.exports = { seedDhikr };
