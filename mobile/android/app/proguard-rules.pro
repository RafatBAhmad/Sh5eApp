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
