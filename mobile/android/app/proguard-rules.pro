# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

# ─── React Native WebRTC ───
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
-keep class com.oney.WebRTCModule.** { *; }
-dontwarn com.oney.WebRTCModule.**

# Keep all native methods for WebRTC JNI bindings
-keepclasseswithmembernames class * {
    native <methods>;
}

# ─── Camera Kit ───
-keep class com.rncamerakit.** { *; }
-dontwarn com.rncamerakit.**

# ─── Socket.io & Engine.io ───
-keep class io.socket.** { *; }
-dontwarn io.socket.**
-keep class engine.io.** { *; }
-dontwarn engine.io.**
-keep class org.json.** { *; }
