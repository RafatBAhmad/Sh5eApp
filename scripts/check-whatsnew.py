#!/usr/bin/env python3
"""فحصُ طول نصّ «ما الجديد» — خمسمئةُ محرفٍ لكلّ لغة يرفض Google Play ما زاد.

    python3 scripts/check-whatsnew.py

**ولِمَ في ملفٍّ لا في سير العمل؟** لأنّه يُنادى من موضعين: من فحص
المستودع عند كلّ طلبٍ يمسّ النصّ، ومن خطّ الإصدار قبل بناء الـ AAB.
ولو كُتب فيهما لَافترقا عند أوّل تعديلٍ ولا يُدرى أيُّهما الحَكَم.

**ويُعَدُّ بالمحارف لا بالبايتات.** العربيةُ محرفان في UTF-8، فـ`wc -c`
يُنذر بالخطأ عند نصف الحدّ. و`wc -m` يصدق إن كانت لغةُ المُشغِّل UTF-8
ويعود إلى البايتات إن لم تكن — وقد وقع هذا في بيئةِ من كتب هذا الملفّ،
فقرأ ٨٩٥ مكان ٤٩٥. فيُعَدّ ههنا ولا يُترَك للبيئة.

**و`newline=''` لئلّا تُطوى `CRLF`**: قراءةُ بايثون العاديّة تُبدِّل
`\\r\\n` بـ`\\n`، فيُعَدّ الملفُّ المكتوب على ويندوز أقصرَ ممّا يراه
المتجرُ بعدد أسطره.
"""

import glob
import sys

LIMIT = 500
PATTERN = 'distribution/whatsnew/whatsnew-*'


def main() -> int:
    paths = sorted(glob.glob(PATTERN))
    if not paths:
        print(f'::error::لا نصَّ متجرٍ في {PATTERN}')
        return 1

    bad = 0
    for path in paths:
        with open(path, encoding='utf-8', newline='') as f:
            n = len(f.read())
        print(f'{path}: {n} محرفاً من {LIMIT}')
        if n > LIMIT:
            print(f'::error file={path}::«ما الجديد» {n} محرفاً، '
                  f'وحدُّ Google Play {LIMIT}')
            bad = 1
    return bad


if __name__ == '__main__':
    sys.exit(main())
