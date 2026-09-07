# Flutter
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }
-dontwarn io.flutter.embedding.**

# Firebase Messaging
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# flutter_local_notifications (يحتاج GSON generic types)
-keep class com.dexterous.** { *; }
-keepattributes Signature
-keepattributes *Annotation*

# Google Play Services (أساس Firebase — يمنع حذف أصناف يحتاجها R8)
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.android.gms.**

# gRPC/Protobuf — يستخدمهما Cloud Firestore في المحادثات
-keep class io.grpc.** { *; }
-dontwarn io.grpc.**
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.protobuf.**

# تسجيل الملاحظات الصوتية (record) وتشغيلها (audioplayers)
-keep class com.llfbandit.record.** { *; }
-dontwarn com.llfbandit.record.**
-keep class xyz.luan.audioplayers.** { *; }

# سمّاعةُ «شيخي AI» (flutter_pcm_sound) — تدفع عيّنات PCM إلى AudioTrack.
#
# وأخواتُها أعلاه محفوظةٌ وهي متروكة، والعطبُ الذي يُخشى منها **لا يظهر
# إلا في نسخة الإصدار**: R8 لا يعمل في نسخة التطوير، فيُجرَّب الصوتُ
# فيعمل، ثم يُرفَع إلى المتجر فيصمت. فتُحفَظ معها.
-keep class com.lib.flutter_pcm_sound.** { *; }
-dontwarn com.lib.flutter_pcm_sound.**

# يحتاجها Firestore/GSON لاستنتاج الأنواع وقت التشغيل
-keepattributes InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @com.google.firebase.firestore.PropertyName <fields>;
}
