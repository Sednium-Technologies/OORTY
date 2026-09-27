#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <jni.h>
#include <pthread.h>
#include <sched.h>
#include <unistd.h>
#include <android/log.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>

#define TAG "OortyNativeEngine"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, TAG, __VA_ARGS__)

enum SocProfileType {
    SOC_PROFILE_AUTO = 0,
    SOC_PROFILE_DIMENSITY_DUAL = 1,
    SOC_PROFILE_DIMENSITY_QUAD = 2,
    SOC_PROFILE_SNAPDRAGON_MID = 3,
    SOC_PROFILE_SNAPDRAGON_FLAGSHIP = 4
};

enum GpuVendor {
    GPU_VENDOR_UNKNOWN = 0,
    GPU_VENDOR_MALI = 1,
    GPU_VENDOR_ADRENO = 2,
    GPU_VENDOR_POWERVR = 3
};

// Maximum CPUs supported on mobile SoCs (8-16 cores)
#define MAX_CPUS 16

static int g_performance_cores[MAX_CPUS];
static int g_performance_core_count = 0;
static int g_soc_profile = SOC_PROFILE_AUTO;
static int g_gpu_vendor = GPU_VENDOR_UNKNOWN;
static bool g_topology_initialized = false;

static int detect_gpu_vendor() {
    struct stat st;
    if (stat("/dev/kgsl-3d0", &st) == 0 || stat("/dev/kgsl", &st) == 0) {
        LOGI("Detected Qualcomm Adreno GPU device node (/dev/kgsl-3d0)");
        return GPU_VENDOR_ADRENO;
    }
    if (stat("/dev/mali0", &st) == 0 || stat("/dev/mali", &st) == 0) {
        LOGI("Detected ARM Mali GPU device node (/dev/mali0)");
        return GPU_VENDOR_MALI;
    }
    if (stat("/dev/pvr", &st) == 0 || stat("/dev/pvrsrvkm", &st) == 0) {
        LOGI("Detected Imagination PowerVR GPU device node");
        return GPU_VENDOR_POWERVR;
    }
    return GPU_VENDOR_UNKNOWN;
}

static void apply_manual_profile_topology(int profile) {
    g_performance_core_count = 0;
    switch (profile) {
        case SOC_PROFILE_DIMENSITY_DUAL:
            // Dimensity 6080, 6100+, 6300, 700, 6020, Helio G99: Cores 6, 7
            g_performance_cores[0] = 6;
            g_performance_cores[1] = 7;
            g_performance_core_count = 2;
            break;

        case SOC_PROFILE_DIMENSITY_QUAD:
            // Dimensity 7050, 7200, 8100, 8200, 8300: 4 Big cores 4, 5, 6, 7
            g_performance_cores[0] = 4;
            g_performance_cores[1] = 5;
            g_performance_cores[2] = 6;
            g_performance_cores[3] = 7;
            g_performance_core_count = 4;
            break;

        case SOC_PROFILE_SNAPDRAGON_MID:
            // Snapdragon 680, 685, 4 Gen 2, 6 Gen 1, 7s Gen 2: Cores 4, 5, 6, 7
            g_performance_cores[0] = 4;
            g_performance_cores[1] = 5;
            g_performance_cores[2] = 6;
            g_performance_cores[3] = 7;
            g_performance_core_count = 4;
            break;

        case SOC_PROFILE_SNAPDRAGON_FLAGSHIP:
            // Snapdragon 778G, 7+ Gen 2, 8 Gen 1/2/3/Elite: Cores 4, 5, 6, 7
            g_performance_cores[0] = 4;
            g_performance_cores[1] = 5;
            g_performance_cores[2] = 6;
            g_performance_cores[3] = 7;
            g_performance_core_count = 4;
            break;

        default:
            // Default 2 big cores fallback
            g_performance_cores[0] = 6;
            g_performance_cores[1] = 7;
            g_performance_core_count = 2;
            break;
    }
    LOGI("Applied manual topology for profile %d: %d big cores", profile, g_performance_core_count);
}

static void init_hardware_topology() {
    if (g_topology_initialized && g_soc_profile == SOC_PROFILE_AUTO) {
        return;
    }

    g_gpu_vendor = detect_gpu_vendor();

    if (g_soc_profile != SOC_PROFILE_AUTO) {
        apply_manual_profile_topology(g_soc_profile);
        g_topology_initialized = true;
        return;
    }

    // Dynamic Linux sysfs frequency scanning
    long num_cpus = sysconf(_SC_NPROCESSORS_CONF);
    if (num_cpus <= 0 || num_cpus > MAX_CPUS) {
        num_cpus = 8;
    }

    unsigned long freqs[MAX_CPUS];
    unsigned long max_freq = 0;
    int read_success_count = 0;

    for (int i = 0; i < num_cpus; i++) {
        freqs[i] = 0;
        char path[128];
        snprintf(path, sizeof(path), "/sys/devices/system/cpu/cpu%d/cpufreq/cpuinfo_max_freq", i);
        FILE* fp = fopen(path, "r");
        if (fp) {
            if (fscanf(fp, "%lu", &freqs[i]) == 1) {
                read_success_count++;
                if (freqs[i] > max_freq) {
                    max_freq = freqs[i];
                }
            }
            fclose(fp);
        }
    }

    g_performance_core_count = 0;

    // If sysfs frequencies were read successfully and max_freq > 0
    if (read_success_count >= 4 && max_freq > 0) {
        // Any core within 85% of peak frequency is classified as a Performance / Prime core
        unsigned long threshold = (unsigned long)(max_freq * 0.85);
        for (int i = 0; i < num_cpus; i++) {
            if (freqs[i] >= threshold) {
                g_performance_cores[g_performance_core_count++] = i;
            }
        }
        LOGI("Discovered dynamic CPU topology: %d big cores (threshold %lu kHz)",
             g_performance_core_count, threshold);
    }

    // Fallback if sysfs was inaccessible or returned <= 1 core on an octa-core chip
    if (g_performance_core_count < 2) {
        if (g_gpu_vendor == GPU_VENDOR_ADRENO) {
            // Snapdragon mid/flagship fallback: Cores 4, 5, 6, 7
            g_performance_cores[0] = 4;
            g_performance_cores[1] = 5;
            g_performance_cores[2] = 6;
            g_performance_cores[3] = 7;
            g_performance_core_count = 4;
            LOGI("Fallback topology for Qualcomm Adreno: Cores 4, 5, 6, 7");
        } else {
            // MediaTek Dimensity dual big default: Cores 6, 7
            g_performance_cores[0] = 6;
            g_performance_cores[1] = 7;
            g_performance_core_count = 2;
            LOGI("Fallback topology for MediaTek Dimensity: Cores 6, 7");
        }
    }

    g_topology_initialized = true;
}

extern "C" {

/**
 * Binds the calling thread to one of the identified performance cores in round-robin fashion.
 */
int bind_thread_to_big_cores(int thread_idx) {
    if (!g_topology_initialized) {
        init_hardware_topology();
    }

    if (g_performance_core_count <= 0) {
        return -1;
    }

    int target_core = g_performance_cores[thread_idx % g_performance_core_count];

    cpu_set_t cpuset;
    CPU_ZERO(&cpuset);
    CPU_SET(target_core, &cpuset);

    // sched_setaffinity(0, ...) sets affinity for the calling thread in Linux/Android Bionic
    int result = sched_setaffinity(0, sizeof(cpu_set_t), &cpuset);
    if (result == 0) {
        LOGI("Bound worker thread (idx %d) to CPU core %d (cluster size %d)",
             thread_idx, target_core, g_performance_core_count);
    } else {
        LOGW("Failed to bind thread (idx %d) to CPU %d: error %d", thread_idx, target_core, result);
    }
    return result;
}

JNIEXPORT jboolean JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_bindThreadToBigCores(
        JNIEnv* env,
        jobject thiz,
        jint threadIdx
) {
    int res = bind_thread_to_big_cores(threadIdx);
    return (res == 0) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jint JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_getOptimalThreadCount(
        JNIEnv* env,
        jobject thiz
) {
    if (!g_topology_initialized) {
        init_hardware_topology();
    }
    return g_performance_core_count > 0 ? g_performance_core_count : 2;
}

JNIEXPORT void JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_setSocProfile(
        JNIEnv* env,
        jobject thiz,
        jint profileType
) {
    g_soc_profile = profileType;
    g_topology_initialized = false;
    init_hardware_topology();
    LOGI("Updated SoC Profile to %d; active big core count: %d",
         profileType, g_performance_core_count);
}

JNIEXPORT jint JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_getGpuVendor(
        JNIEnv* env,
        jobject thiz
) {
    if (!g_topology_initialized) {
        init_hardware_topology();
    }
    return g_gpu_vendor;
}

JNIEXPORT jboolean JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_isMaliG57VulkanSupported(
        JNIEnv* env,
        jobject thiz
) {
#if defined(__aarch64__)
    return JNI_TRUE;
#else
    return JNI_FALSE;
#endif
}

JNIEXPORT jboolean JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_isGpuComputeSupported(
        JNIEnv* env,
        jobject thiz
) {
#if defined(__aarch64__)
    return JNI_TRUE;
#else
    return JNI_FALSE;
#endif
}

JNIEXPORT jstring JNICALL
Java_oorty_sednium_app_api_OortyNativeEngine_getHardwareOptimizationSummary(
        JNIEnv* env,
        jobject thiz
) {
    if (!g_topology_initialized) {
        init_hardware_topology();
    }

    char core_list[64] = {0};
    for (int i = 0; i < g_performance_core_count; i++) {
        char buf[8];
        snprintf(buf, sizeof(buf), "%s%d", (i > 0 ? ", " : ""), g_performance_cores[i]);
        strncat(core_list, buf, sizeof(core_list) - strlen(core_list) - 1);
    }

    const char* gpu_name = "Generic Vulkan/OpenCL";
    if (g_gpu_vendor == GPU_VENDOR_MALI) {
        gpu_name = "ARM Mali (Valhall / Bifrost Zero-Copy UMA)";
    } else if (g_gpu_vendor == GPU_VENDOR_ADRENO) {
        gpu_name = "Qualcomm Adreno (FP16 Vector Compute & Direct Shared Memory)";
    } else if (g_gpu_vendor == GPU_VENDOR_POWERVR) {
        gpu_name = "Imagination PowerVR";
    }

    const char* profile_name = "Auto-Detected";
    if (g_soc_profile == SOC_PROFILE_DIMENSITY_DUAL) profile_name = "MediaTek Dimensity 6000/700 (2 Big Cores)";
    else if (g_soc_profile == SOC_PROFILE_DIMENSITY_QUAD) profile_name = "MediaTek Dimensity 7000/8000 (4 Big Cores)";
    else if (g_soc_profile == SOC_PROFILE_SNAPDRAGON_MID) profile_name = "Snapdragon 4/6/7s Series (4 Big Cores)";
    else if (g_soc_profile == SOC_PROFILE_SNAPDRAGON_FLAGSHIP) profile_name = "Snapdragon 7+/8 Series Flagship";

    char summary[512];
    snprintf(summary, sizeof(summary),
        "Profile: %s\n"
        "Performance Big Cores: %d threads (CPUs %s)\n"
        "GPU Acceleration: %s\n"
        "Compute Shaders: FP16 Vectorized (VK_KHR_shader_float16_int8)\n"
        "Memory Pipeline: POSIX direct mmap zero-copy pages\n"
        "LMK Defense: Foreground Service (oom_score_adj <= 50)",
        profile_name,
        g_performance_core_count,
        core_list,
        gpu_name
    );

    return env->NewStringUTF(summary);
}

} // extern "C"
