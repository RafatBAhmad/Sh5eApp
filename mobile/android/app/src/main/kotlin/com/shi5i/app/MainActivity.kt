package com.shi5i.app

import io.flutter.embedding.android.FlutterFragmentActivity

/**
 * **`FlutterFragmentActivity` لا `FlutterActivity`.**
 *
 * فبصمةُ أندرويد تُعرَض بـ`BiometricPrompt`، وهو `DialogFragment` يشترط
 * `FragmentActivity` يُعلَّق عليه. ومع `FlutterActivity` لا يُرمى خطأٌ
 * مفهوم، وإنّما تفشل البصمةُ في الجهاز وحده ولا أثرَ لذلك في البناء —
 * فيُظنّ العطبُ في الجهاز أو في الحزمة.
 */
class MainActivity : FlutterFragmentActivity()
