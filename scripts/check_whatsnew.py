#!/usr/bin/env python3
"""فحصُ طول نصّ «ما الجديد» — خمسمئةُ محرفٍ لكلّ لغة يرفض Google Play ما زاد.

    python3 scripts/check_whatsnew.py

**ولِمَ في ملفٍّ لا في سير العمل؟** لأنّه يُنادى من موضعين: من فحص
المستودع عند كلّ طلب، ومن خطّ الإصدار قبل بناء الـ AAB. ولو كُتب
فيهما لَافترقا عند أوّل تعديلٍ ولا يُدرى أيُّهما الحَكَم.

**واسمُه بشَرطةٍ سفليّة لا وُسطى** — على خلاف جيرانه في `scripts/` —
لأنّه يُستورَد في اختباره، والشرطةُ الوسطى تمنع الاستيراد المعتاد.

**ومواضعُه من جذر المستودع لا من موضع النداء**: يُشتقُّ الجذرُ من
`__file__`، فيعمل من أيّ مجلَّدٍ نُودي فيه ولا يتعلّق بـ
`working-directory` في سير العمل.

**وأندرويدُ وحدَه**: «ما الجديد» في آبل يُكتب في App Store Connect
باليد، و`release-ios.yml` يرفع الحزمةَ إلى TestFlight ولا يمسّ هذا
النصّ. فليس ثَمّ ما يُحرَس.

ثلاثةُ أمورٍ في العدّ يسهل أن تُصحَّح إلى خطأ:

1. **يُعَدّ بالمحارف لا بالبايتات.** العربيةُ محرفان في UTF-8، فـ
   `wc -c` يُنذر بالخطأ عند نصف الحدّ. و`wc -m` يصدق إن كانت لغةُ
   المُشغِّل UTF-8 ويعود إلى البايتات إن لم تكن — وقد وقع هذا في بيئةِ
   من كتب هذا الملفّ، فقرأ ٨٩٥ مكان ٤٩٥.

2. **ويُعَدّ بوحدات UTF-16 لا بنقاط الترميز.** جافا تعدّ بها، ومتاجرُ
   جوجل جافا — فالوجهُ الباسم (خارج المستوى الأساسيّ) نقطةٌ واحدةٌ عند
   `len` ووحدتان عندهم. ونصُّنا عربيٌّ كلُّه فيستوي العدّان اليوم،
   ولكنّ الحارسَ يعدّ كما يَعدّ المتجرُ لا كما يُتوقَّع منه.

3. **والسطرُ الأخيرُ معدود.** لم يُطرَح عمداً: الزيادةُ في جانب
   الاحتياط، والمتجرُ أَولى أن يجد النصَّ أقصرَ ممّا قدَّرنا لا أطول.
   فلا يُحذَف طلباً لمحرفٍ واحد.

**و`newline=''` لئلّا تُطوى `CRLF`**: قراءةُ بايثون العاديّة تُبدِّل
`\\r\\n` بـ`\\n`، فيُعَدّ ملفٌّ مكتوبٌ على ويندوز أقصرَ ممّا يراه
المتجرُ بعدد أسطره.
"""

import glob
import os
import sys

LIMIT = 500
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATTERN = os.path.join(ROOT, 'distribution', 'whatsnew', 'whatsnew-*')


def store_length(text: str) -> int:
    """طولُ النصّ بوحدات UTF-16 — وهو ما يَعدّه المتجر."""
    return len(text.encode('utf-16-le')) // 2


def read_text(path: str) -> str:
    with open(path, encoding='utf-8', newline='') as f:
        return f.read()


class NotUtf8(Exception):
    """نصٌّ ليس بـUTF-8 — يُقال ولا يُلقى أثرُ بايثون في السجلّ."""


def shown(path: str) -> str:
    """المسارُ من جذر المستودع — به يُعلِّق GitHub على الملفّ نفسِه."""
    if path.startswith(ROOT + os.sep):
        return os.path.relpath(path, ROOT).replace(os.sep, '/')
    return path


def main(pattern: str = PATTERN, limit: int = LIMIT) -> int:
    paths = sorted(glob.glob(pattern))
    if not paths:
        print(f'::error::لا نصَّ متجرٍ في {shown(pattern)}')
        return 1

    bad = 0
    for path in paths:
        # **وترميزٌ فاسدٌ يُقال ولا يُلقي أثرَ بايثون في السجلّ**: هذا
        # حارسٌ وُضع ليُبيّن، فلا يليق به أن يسقط بما لا يُقرأ
        try:
            n = store_length(read_text(path))
        except (UnicodeDecodeError, NotUtf8) as e:
            print(f'::error file={shown(path)}::نصُّ المتجر ليس بـUTF-8 — {e}')
            bad = 1
            continue
        print(f'{shown(path)}: {n} محرفاً من {limit}')
        if n > limit:
            print(f'::error file={shown(path)}::«ما الجديد» {n} محرفاً، '
                  f'وحدُّ Google Play {limit}')
            bad = 1
    return bad


if __name__ == '__main__':
    sys.exit(main())
