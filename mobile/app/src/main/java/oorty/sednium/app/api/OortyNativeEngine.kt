package oorty.sednium.app.api

import android.util.Log
import oorty.sednium.app.model.SocProfile

/**
 * JNI Bridge to oorty_engine native library.
 * Implements dynamic hardware core affinity (MediaTek Dimensity 2-core / 4-core,
 * Snapdragon Mid / Flagship architectures), thread allocation constraints,
 * and ARM Mali / Qualcomm Adreno GPU compute validation.
 */
object OortyNativeEngine {
    private const val TAG = "OortyNativeEngine"
    private var nativeLibraryLoaded = false

    init {
        try {
            System.loadLibrary("oorty_engine")
            nativeLibraryLoaded = true
            Log.i(TAG, "Native oorty_engine successfully initialized for multi-core Dimensity & Snapdragon acceleration")
        } catch (e: UnsatisfiedLinkError) {
            // Expected when running JVM local unit tests on x86_64 hosts
            nativeLibraryLoaded = false
            Log.w(TAG, "Native oorty_engine library not loaded (running on host JVM or unsupported ABI): ${e.message}")
        } catch (t: Throwable) {
            nativeLibraryLoaded = false
            Log.w(TAG, "Failed initializing native oorty_engine: ${t.message}")
        }
    }

    val isNativeLoaded: Boolean get() = nativeLibraryLoaded

    /**
     * Binds current worker thread to the designated performance cores:
     * threadIdx = 0..N-1 mapped in round-robin across identified big cores.
     */
    fun bindThreadToBigCores(threadIdx: Int): Boolean {
        if (!nativeLibraryLoaded) return false
        return try {
            nativeBindThreadToBigCores(threadIdx)
        } catch (t: Throwable) {
            false
        }
    }

    /**
     * Sets active SoC Profile (Auto, Dimensity Dual, Dimensity Quad, Snapdragon Mid, Snapdragon Flagship).
     */
    fun setSocProfile(profile: SocProfile) {
        if (!nativeLibraryLoaded) return
        try {
            val ordinal = when (profile) {
                SocProfile.AUTO_DETECT -> 0
                SocProfile.DIMENSITY_DUAL -> 1
                SocProfile.DIMENSITY_QUAD -> 2
                SocProfile.SNAPDRAGON_MID -> 3
                SocProfile.SNAPDRAGON_FLAGSHIP -> 4
            }
            nativeSetSocProfile(ordinal)
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to set SoC profile: ${t.message}")
        }
    }

    /**
     * Returns optimal worker thread count based on discovered or configured big cores.
     * (2 for Dimensity 6000/700, 4 for Dimensity 7000/8000 & Snapdragon 4/6/7/8).
     */
    fun getOptimalThreadCount(): Int {
        if (!nativeLibraryLoaded) return 2
        return try {
            nativeGetOptimalThreadCount()
        } catch (t: Throwable) {
            2
        }
    }

    /**
     * Returns detected GPU vendor code:
     * 1 = Mali, 2 = Adreno, 3 = PowerVR, 0 = Unknown
     */
    fun getGpuVendor(): Int {
        if (!nativeLibraryLoaded) return 0
        return try {
            nativeGetGpuVendor()
        } catch (t: Throwable) {
            0
        }
    }

    fun isAdrenoGpu(): Boolean = getGpuVendor() == 2
    fun isMaliGpu(): Boolean = getGpuVendor() == 1

    /**
     * Checks whether Mali-G57 Vulkan compute acceleration is available.
     */
    fun isMaliG57VulkanSupported(): Boolean {
        if (!nativeLibraryLoaded) return false
        return try {
            nativeIsMaliG57VulkanSupported()
        } catch (t: Throwable) {
            false
        }
    }

    /**
     * Checks whether GPU compute (Vulkan / OpenCL) is supported on the platform.
     */
    fun isGpuComputeSupported(): Boolean {
        if (!nativeLibraryLoaded) return false
        return try {
            nativeIsGpuComputeSupported()
        } catch (t: Throwable) {
            false
        }
    }

    /**
     * Returns a summary of the active hardware profile, big core allocation, and GPU engine.
     */
    fun getHardwareOptimizationSummary(): String {
        if (!nativeLibraryLoaded) {
            return "Profile: Multi-Core Mobile Engine (Host JVM fallback mode)\n" +
                   "Performance Big Cores: 2-4 threads\n" +
                   "GPU Acceleration: ARM Mali / Qualcomm Adreno\n" +
                   "Compute Shaders: FP16 Vectorized"
        }
        return try {
            nativeGetHardwareOptimizationSummary()
        } catch (t: Throwable) {
            "SoC: Multi-Core Acceleration Engine"
        }
    }

    @JvmStatic
    private external fun nativeBindThreadToBigCores(threadIdx: Int): Boolean

    @JvmStatic
    private external fun nativeSetSocProfile(profileType: Int)

    @JvmStatic
    private external fun nativeGetOptimalThreadCount(): Int

    @JvmStatic
    private external fun nativeGetGpuVendor(): Int

    @JvmStatic
    private external fun nativeIsMaliG57VulkanSupported(): Boolean

    @JvmStatic
    private external fun nativeIsGpuComputeSupported(): Boolean

    @JvmStatic
    private external fun nativeGetHardwareOptimizationSummary(): String
}
