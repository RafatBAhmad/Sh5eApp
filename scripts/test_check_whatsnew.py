#!/usr/bin/env python3
"""اختبارُ حارسِ «ما الجديد».

    python3 -m unittest discover -s scripts -p 'test_*.py'

والحارسُ ثلاثةُ أشياءَ يسهل أن تُصحَّح إلى خطأ — العدُّ بالبايتات،
وطيُّ `CRLF`، وعدُّ الوجه الباسم نقطةً واحدة — ولا يُسقط واحدٌ منها
شيئاً: يمرّ النصُّ ثمّ يردّه المتجرُ بعد أن يُبنى ويُرفَع.
"""

import glob
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import check_whatsnew as check  # noqa: E402


class StoreLength(unittest.TestCase):
    def test_arabic_counts_as_characters_not_bytes(self):
        """**العربيةُ محرفان في UTF-8** — ولو عُدّت بالبايتات لَأُنذر
        بالخطأ عند نصف الحدّ."""
        text = 'ألف' * 100  # ثلاثُمئة محرف، ستُّمئة بايت
        self.assertEqual(check.store_length(text), 300)
        self.assertEqual(len(text.encode('utf-8')), 600)

    def test_astral_char_counts_two(self):
        """**والوجهُ الباسم وحدتان عند المتجر** — نقطةٌ واحدةٌ عند
        `len`، وجافا تعدّ بوحدات UTF-16."""
        self.assertEqual(len('😀'), 1)
        self.assertEqual(check.store_length('😀'), 2)

    def test_crlf_is_not_folded(self):
        """**ونهاياتُ ويندوز لا تُطوى**: `\\r\\n` محرفان لا واحد."""
        self.assertEqual(check.store_length('أ\r\nب\r\n'), 6)


class Guard(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.pattern = os.path.join(self.dir, 'whatsnew-*')
        self.addCleanup(shutil.rmtree, self.dir)

    def write(self, name: str, text: str) -> None:
        path = os.path.join(self.dir, name)
        with open(path, 'w', encoding='utf-8', newline='') as f:
            f.write(text)

    def test_at_the_limit_passes(self):
        """وعلى رأس الحدّ يمرّ — والشرطُ `>` لا `>=`."""
        self.write('whatsnew-ar', 'أ' * 500)
        self.assertEqual(check.main(self.pattern), 0)

    def test_one_over_the_limit_fails(self):
        self.write('whatsnew-ar', 'أ' * 501)
        self.assertEqual(check.main(self.pattern), 1)

    def test_crlf_file_over_the_limit_fails(self):
        """**وهذه هي التي تمرّ لو طُويت `CRLF`.**

        مئتا سطرٍ بنهايات ويندوز: ستُّمئةِ محرفٍ على الحقيقة فتُرَدّ،
        وأربعُمئةٍ لو طُوي `\\r\\n` إلى `\\n` فتمرّ. فالعددُ مقصودٌ
        بين الحدَّين — ولو زِيد لَسقط الملفُّ على الحالين وشهد
        الاختبارُ لنفسه.
        """
        self.write('whatsnew-ar', 'أ\r\n' * 200)
        self.assertEqual(check.store_length('أ\r\n' * 200), 600)
        self.assertEqual(check.store_length('أ\n' * 200), 400)
        self.assertEqual(check.main(self.pattern), 1)

    def test_every_locale_is_weighed(self):
        """والحدُّ لكلِّ لغةٍ على حدة — فلا يُنجي العربيَّ قِصَرُ غيره."""
        self.write('whatsnew-ar', 'أ' * 10)
        self.write('whatsnew-en', 'a' * 501)
        self.assertEqual(check.main(self.pattern), 1)

    def test_empty_text_is_a_failure_not_a_pass(self):
        """**وخالٍ لا يمرّ**: صفرٌ دون الحدّ فيَعبُر الحارسَ، وتُرفَع
        النسخةُ بلا «ما الجديد» — وهو أوّلُ ما يقرؤه صاحبُ النسخة
        القديمة. وهو عينُ علّةِ الملفِّ الغائب في صورةٍ أخرى."""
        self.write('whatsnew-ar', '')
        self.assertEqual(check.main(self.pattern), 1)

    def test_whitespace_only_is_a_failure_too(self):
        """ولا يُنجيه بياضٌ: أسطرٌ فارغةٌ ليست خبراً."""
        self.write('whatsnew-ar', '\n \n\t\n')
        self.assertEqual(check.main(self.pattern), 1)

    def test_missing_file_is_a_failure_not_a_pass(self):
        """**وخلوُّ المجلَّد لا يُقرأ نجاحاً**: نصٌّ سقط اسمُه أو نُقل
        يمرّ صامتاً، فتُرفَع النسخةُ بلا «ما الجديد»."""
        self.assertEqual(check.main(self.pattern), 1)

    def test_astral_text_is_weighed_by_the_store_count(self):
        """والوجهُ الباسم يُحسَب وحدتين في المسار كلِّه لا في الدالّة
        وحدَها: مئتان وواحدٌ وخمسون وجهاً — خمسُمئةٍ واثنان عند
        المتجر، ومئتان وواحدٌ وخمسون عند `len`. فيُرَدّ."""
        self.write('whatsnew-ar', '😀' * 251)
        self.assertEqual(check.main(self.pattern), 1)

    def test_broken_encoding_is_told_not_thrown(self):
        """**وترميزٌ فاسدٌ يُقال ولا يُلقي أثرَ بايثون في السجلّ.**

        فهذا حارسٌ وُضع ليُبيّن، ولو سقط بأثرٍ لا يُقرأ لَبحث صاحبُه
        عن عطبٍ في الحارس وعلّتُه في الملفّ.
        """
        path = os.path.join(self.dir, 'whatsnew-ar')
        with open(path, 'wb') as f:
            # نصٌّ عربيٌّ بترميز UTF-16، وهو ما يُخرجه محرِّرٌ أُسيء ضبطُه
            f.write('ذكرٌ ملءَ الشاشة'.encode('utf-16'))
        self.assertEqual(check.main(self.pattern), 1)

    def test_a_directory_matching_the_glob_is_told_not_thrown(self):
        """**ومجلَّدٌ يوافق النمطَ يُقال ولا يُلقى.**

        `whatsnew-old/` — مجلَّدٌ يُنحّى فيه نصٌّ قديم — يوافق النمطَ،
        وقراءتُه تُلقي `IsADirectoryError`. وهي عينُ علّةِ الترميز
        الفاسد: حارسٌ يسقط بأثرٍ لا يُقرأ.
        """
        os.mkdir(os.path.join(self.dir, 'whatsnew-old'))
        self.write('whatsnew-ar', 'أ' * 10)
        self.assertEqual(check.main(self.pattern), 1)

    def test_trailing_newline_is_counted(self):
        """**والسطرُ الأخيرُ معدودٌ عمداً** — وهذه حالُ `whatsnew-ar`
        نفسِه، ينتهي بسطرٍ جديد.

        فنصٌّ من خمسمئةِ محرفٍ يليه سطرٌ جديدٌ يُرَدّ، ولو طُرح
        السطرُ لَمرّ. والزيادةُ في جانب الاحتياط: المتجرُ أَولى أن يجد
        النصَّ أقصرَ ممّا قدَّرنا لا أطول.
        """
        self.write('whatsnew-ar', 'أ' * 500 + '\n')
        self.assertEqual(check.main(self.pattern), 1)


class Rooted(unittest.TestCase):
    """**ومواضعُه من جذر المستودع لا من موضع النداء.**

    كان النمطُ نسبيّاً، فمن نادى الحارسَ من غير الجذر رآه يقول «لا نصَّ
    متجر» — وهو موجود. فيُشتقُّ الجذرُ من `__file__`.
    """

    def test_finds_the_real_text_from_another_directory(self):
        """**ويُبحَث عن وجودِه لا عن طوله.**

        ولو نُودي `main()` ههنا لَتعلّق اختبارُ الحارس بنصّ المتجر: من
        زاد في النصّ سطراً رأى **اختبارَ الحارس** ساقطاً، فظنَّ العلّةَ
        في الحارس وهي في النصّ. والنصُّ يُقاس في الخطوة التي تلي هذه من
        سير العمل، فلا يُقاس مرّتين.
        """
        # ولا يُبدَّل مجلَّدُ العمل ليُثبَت هذا: تبديلُه يعمّ العمليّةَ
        # كلَّها. والنمطُ مطلقٌ، فاستقلالُه عن الموضع هو إطلاقُه بعينه
        self.assertTrue(os.path.isabs(check.PATTERN))
        self.assertTrue(glob.glob(check.PATTERN),
                        'لم يجد نصَّ المتجر بالنمط المطلق')

    def test_error_path_is_relative_to_the_root(self):
        """ويُطبَع المسارُ من الجذر لا مطلقاً — به يُعلّق GitHub على
        الملفّ نفسِه."""
        real = os.path.join(check.ROOT, 'distribution', 'whatsnew',
                            'whatsnew-ar')
        self.assertEqual(check.shown(real),
                         'distribution/whatsnew/whatsnew-ar')
        # وما كان خارج الجذر يُطبَع كما هو
        self.assertEqual(check.shown('/tmp/whatsnew-ar'), '/tmp/whatsnew-ar')


if __name__ == '__main__':
    unittest.main()
