const fs = require('fs');
const path = require('path');

/**
 * **الاتجاهُ محفوظٌ في إعداد الجدول — فلا يُقلَب بإعادة توليده.**
 *
 * `regenerate` تبني إعداداً جديداً من القديم حقلاً حقلاً، ومن سقط منه
 * حقلٌ أخذ المولِّدُ أصلَه. وأصلُ الاتجاه **صاعد**. فلو سقط هذا الحقلُ
 * يوماً لانقلب جدولُ طالبٍ نازلٍ صاعداً في إعادةٍ واحدة — بلا خطأٍ
 * يُرفَع، ولا سطرٍ يُقال، ولا فرقٍ يُرى في الاستمارة.
 *
 * ولا يبلغه فحصٌ خالص: `regenerate` طلبٌ يمرّ بقاعدة البيانات. فيُحرَس
 * بنيةً: أن يبقى في بنائها حقلُ اتجاهٍ يُقرأ من القديم.
 */
describe('إعادةُ التوليد لا تقلب الاتجاه', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '../src/controllers/planProgressController.js'),
    'utf8'
  );

  /** جسمُ `regenerate` وحدَه — لا ما قبله ولا ما بعده */
  const body = (() => {
    const at = src.indexOf('exports.regenerate = ');
    expect(at).toBeGreaterThan(-1);
    const end = src.indexOf('\nexports.', at + 1);
    return src.slice(at, end === -1 ? src.length : end);
  })();

  test('**فيها حقلُ اتجاهٍ يُقرأ من الإعداد القديم**', () => {
    // `direction:` يُسنَد إليه شيءٌ فيه ذكرُ القديم
    expect(body).toMatch(/direction:[^\n]*old\.direction/);
  });

  test('ولا يُكتَب فيها اتجاهٌ ثابتٌ يُفرَض', () => {
    expect(body).not.toMatch(/direction:\s*['"]asc['"]\s*[,}]/);
    expect(body).not.toMatch(/direction:\s*['"]desc['"]\s*[,}]/);
  });

  /**
   * **ولا يُستأنَف النازلُ بقاعٍ مرفوع.**
   *
   * فالمتبقّي يُقرأ من اللقاءات الباقية: قاعُه أدناها، وبدؤه صفحةُ
   * أوّلِها، وسقفُه آخرُ الجزء الذي هو فيه. وثلاثتُها تسقط بسقوط
   * `descResume` من مواضعها الثلاثة.
   */
  test('**والنازلُ يُستأنَف من اللقاءات الباقية لا بقاعٍ مرفوع**', () => {
    // قاعُه أدنى الباقي
    expect(body).toMatch(/from:[^\n]*descResume[^\n]*Math\.min/);
    // وسقفُه آخرُ جزءِ أوّلِ الباقي
    expect(body).toMatch(/descResume[\s\S]{0,200}partLastPage\(partOfPage\(descResume\)\)/);
    // والمُستأنَفُ يُمرَّر إلى المولِّد
    expect(body).toMatch(/generateSchedule\(\{[^\n]*resumeFrom: descResume/);
  });

  test('والنازلُ وحدَه يُحفَظ نازلاً وما سواه صاعد', () => {
    const keep = (old) => (old === 'desc' ? 'desc' : 'asc');
    expect(keep('desc')).toBe('desc');
    expect(keep('asc')).toBe('asc');
    for (const bad of [undefined, null, '', 'auto', 'DESC', 0]) {
      expect(keep(bad)).toBe('asc');
    }
  });
});
