# Capacitor & Android Release R8 / ProGuard Keep Rules (SEC-08)
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*

# Keep Capacitor core & plugins invoked via reflection / WebView JS bridge
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.hidin.scripture.MainActivity { *; }
