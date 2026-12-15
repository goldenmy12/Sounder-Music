# ProGuard / R8 rules for Sounder Music (Capacitor + SounderNativePlugin)

# Preserve Capacitor bridge & plugin reflection annotations/methods
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}

# Preserve Sounder Music native plugin, widget provider, and main activity
-keep class com.sounder.music.MainActivity { *; }
-keep class com.sounder.music.SounderNativePlugin { *; }
-keepclassmembers class com.sounder.music.SounderNativePlugin {
    public *;
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.sounder.music.SounderWidgetProvider { *; }
-keep class com.sounder.music.SounderPlaybackService { *; }

# Preserve Cordova legacy shims used by Capacitor WebView
-keep class org.apache.cordova.** { *; }

# Keep WebView JS interfaces intact
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
