# Project specific ProGuard rules for Oorty Sednium

# Preserve line numbers and source files for meaningful crash logs
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Native JNI Bindings (llama.cpp, LiteRT, ONNX Runtime, MediaPipe, NDK)
-keepclasseswithmembernames,includedescriptorclasses class * {
    native <methods>;
}

-keep class oorty.sednium.app.api.OortyNativeEngine { *; }
-keep class oorty.sednium.app.api.LlamaHelper { *; }
-keep class oorty.sednium.app.api.OnnxRuntimeHelper { *; }
-keep class oorty.sednium.app.api.LiteRtHelper { *; }
-keep class oorty.sednium.app.api.LiteRtLmHelper { *; }
-keep class oorty.sednium.app.api.MediaPipeGenAiHelper { *; }
-keep class org.tensorflow.lite.** { *; }
-keep class ai.onnxruntime.** { *; }
-keep class com.google.mediapipe.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.mediapipe.framework.image.**

# Kotlinx Serialization
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
-keepclassmembers class * {
    @kotlinx.serialization.SerialName <fields>;
}
-keep class kotlinx.serialization.** { *; }
-keep class oorty.sednium.app.sync.** { *; }
-keep class oorty.sednium.app.pocket.** { *; }
-keep class oorty.sednium.app.api.models.** { *; }
-keep class oorty.sednium.app.vault.** { *; }

# NanoHTTPD / Pocket Local Web Server
-keep class fi.iki.elonen.** { *; }
-keep class oorty.sednium.app.pocket.PocketHttpServer** { *; }

# OkHttp & Retrofit
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn retrofit2.**
-dontwarn javax.annotation.**
-keepattributes Exceptions

# AndroidX Lifecycle & ViewModel
-keepclassmembers class * extends androidx.lifecycle.ViewModel {
    <init>(...);
}

# Coroutines & Flow
-keepnames class kotlinx.coroutines.internal.MainDispatcherFactory {}
-keepnames class kotlinx.coroutines.CoroutineExceptionHandler {}
-dontwarn kotlinx.coroutines.**
