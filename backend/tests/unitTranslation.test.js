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
      if (/(?<!amount)[Uu]nit\s*===?\s*'part'/.test(line)) {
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
