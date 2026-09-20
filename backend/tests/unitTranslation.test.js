const fs = require('fs');
const path = require('path');
const { toPageRange } = require('../src/utils/planSchedule');

/**
 * **الوحدةُ تُترجَم في موضعٍ واحد.**
 *
 * كانت خمسةُ مواضعَ في `planProgressController` تفحص `unit === 'part'`
 * كلٌّ على حدة وتُترجم بنفسها. فلمّا زيدت السورةُ وحدةً ثالثةً لم
 * تبلغها واحدةٌ منها، فصار رقمُ السورة يُقرأ صفحةً: «٦٧» تُقرأ الصفحةَ
 * السابعةَ والستّين، وهي للملك الصفحةُ ٥٦٢.
 *
 * **ولا يُخطئ ذلك خطأً يُرى**: جدولٌ يُبنى على موضعٍ غير موضعه، أو مدىً
 * ينعكس فيُردّ فارغاً بلا بيان. فلا يكشفه إلّا من قابل جدولاً بمصحف.
 *
 * فالحارسُ ههنا على البنية لا على الحساب: من زاد وحدةً رابعةً وترك
 * موضعاً يفحص الوحدةَ بيده سقط هنا، لا بعد شهرٍ في جدول طالب.
 */
describe('ترجمةُ وحدة المدى', () => {
  const read = (rel) =>
    fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');

  /**
   * فحصُ الوحدة بيدٍ خارج `toPageRange` — و`amountUnit` ليست منها:
   * تلك مكيالُ الكمية («كذا جزءاً في الفصل») لا وحدةُ المدى، ولا
   * تُترجَم إلى صفحات.
   */
  const handRolled = (src) => {
    const lines = src.split('\n');
    const out = [];
    lines.forEach((line, i) => {
      // التعليقاتُ تذكرها للشرح، فلا تُحسَب
      const code = line.trim();
      if (code.startsWith('*') || code.startsWith('//')) return;
      // والاقتباسان سواء: `'part'` و`"part"`. ولولا ذلك لَمرّ من
      // كتبها بالمزدوجة صامتاً — وهذا الحارسُ إنّما وُضع لئلّا يمرّ
      if (/(?<!amount)[Uu]nit\s*===?\s*['"]part['"]/.test(line)) {
        out.push(`${i + 1}: ${code}`);
      }
    });
    return out;
  };

  test('لا يُفحَص `unit` بيدٍ في متحكّم الجداول', () => {
    expect(handRolled(read('controllers/planProgressController.js')))
      .toEqual([]);
  });

  test('ولا في متحكّم الخطط', () => {
    expect(handRolled(read('controllers/studyPlanController.js')))
      .toEqual([]);
  });

  /**
   * وأمّا `planSchedule` فهي موضعُ الترجمة نفسُه — يُفحَص فيها بيدٍ
   * ولا بدّ. والحارسُ أن تبقى **واحدةً**: موضعُ الفحص فيها هو
   * `toPageRange` لا غير.
   */
  test('وفي موضع الترجمة نفسِه لا يُفحَص إلّا مرّةً', () => {
    expect(handRolled(read('utils/planSchedule.js'))).toHaveLength(1);
  });

  /**
   * وما يقع لو أُغفل موضع: هذه هي الأرقامُ بعينها التي كانت تُقرأ
   * خطأً — تُثبَّت ليُعرَف الصوابُ منها.
   */
  test('ورقمُ السورة ليس رقمَ صفحة', () => {
    expect(toPageRange({ unit: 'surah', from: 67, to: 67 }).firstPage)
      .toBe(562);
    expect(toPageRange({ unit: 'page', from: 67, to: 67 }).firstPage)
      .toBe(67);
    // «إلى الناس» آخرُ المصحف لا الصفحةُ ١١٤
    expect(toPageRange({ unit: 'surah', from: 1, to: 114 }).lastPage)
      .toBe(604);
  });
});

/**
 * **والرقمُ الخارجُ عن وحدته يُقيَّد فيها ولا يُقرأ صفحة.**
 *
 * فالنموذج يشترط `min: 1` بلا سقف، فيدخل «الجزء ٤٥» و«السورة ٢٠٠».
 * وكان من يقرؤهما بعد ذلك يردُّ فارغاً، فيحتاط الذي ناداه بأن يقرأ
 * الرقمَ صفحةً — وهو العطبُ نفسُه من بابِ الاحتياط.
 */
describe('تقييدُ الرقم في وحدته', () => {
  const { __spanOf: spanOf } =
    require('../src/controllers/planProgressController');

  test('الجزءُ ٤٥ آخرُ جزءٍ لا الصفحةُ ٤٥', () => {
    expect(spanOf('part', 45).firstPage).toBe(582);
    expect(spanOf('part', 45).firstPage).not.toBe(45);
  });

  test('والسورةُ ٢٠٠ آخرُ سورةٍ لا الصفحةُ ٢٠٠', () => {
    expect(spanOf('surah', 200).firstPage).toBe(604);
    expect(spanOf('surah', 200).firstPage).not.toBe(200);
  });

  test('والصفرُ والسالبُ يعودان إلى الأوّل', () => {
    expect(spanOf('part', 0).firstPage).toBe(1);
    expect(spanOf('surah', -7).firstPage).toBe(1);
    expect(spanOf('page', 0).firstPage).toBe(1);
  });

  test('**ولا يُردّ فارغاً أبداً** — فلا يحتاج نادٍ إلى احتياط', () => {
    for (const unit of ['page', 'part', 'surah', 'قمر', undefined]) {
      for (const v of [null, undefined, NaN, 'س', 0, -1, 1e9]) {
        expect(spanOf(unit, v)).not.toBeNull();
      }
    }
  });

  test('والنهايةُ لا تسبق البداية', () => {
    const s = spanOf('surah', 100, 5);
    expect(s.lastPage).toBeGreaterThanOrEqual(s.firstPage);
  });

  test('ووحدةٌ لا تُعرَف تُقرأ صفحاتٍ لا تُسقِط', () => {
    expect(spanOf('قمر', 300).firstPage).toBe(300);
    expect(spanOf(undefined, 700).firstPage).toBe(604);
  });
});
