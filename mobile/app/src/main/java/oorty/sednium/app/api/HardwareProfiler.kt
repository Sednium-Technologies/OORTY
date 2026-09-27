package oorty.sednium.app.api

import android.os.Build
import android.util.Log
import oorty.sednium.app.model.SocProfile
import java.io.File

/**
 * Intelligent hardware detection and profiling for mobile SoCs.
 * Supports MediaTek Dimensity (Dual-Big and Quad-Big architectures)
 * and Qualcomm Snapdragon (Mid-tier Quad-Big and Flagship Adreno-accelerated architectures).
 */
object HardwareProfiler {
    private const val TAG = "HardwareProfiler"

    data class DeviceHardwareInfo(
        val socName: String,
        val detectedProfile: SocProfile,
        val gpuVendor: String,
        val optimalThreads: Int,
        val bigCoreCount: Int,
        val details: String
    )

    fun inspectDevice(): DeviceHardwareInfo {
        val socModel = getSocModelString().lowercase()
        val hardware = Build.HARDWARE.lowercase()
        val board = Build.BOARD.lowercase()
        val manufacturer = Build.MANUFACTURER.lowercase()
        val model = Build.MODEL.lowercase()

        val allProps = "$socModel $hardware $board $manufacturer $model"

        val gpuVendorCode = OortyNativeEngine.getGpuVendor()
        val gpuVendorStr = when (gpuVendorCode) {
            1 -> "ARM Mali (Valhall / Bifrost)"
            2 -> "Qualcomm Adreno"
            3 -> "Imagination PowerVR"
            else -> if (allProps.contains("qcom") || allProps.contains("qualcomm")) "Qualcomm Adreno"
                    else if (allProps.contains("mt") || allProps.contains("mediatek")) "ARM Mali"
                    else "Standard Vulkan/OpenCL"
        }

        // 1. Check for Snapdragon Flagship (SD 8-series & 7+ series)
        val isSnapdragonFlagship = allProps.contains("sm8") ||
                allProps.contains("sm7475") ||
                allProps.contains("sm7550") ||
                allProps.contains("sm7325") ||
                allProps.contains("snapdragon 8") ||
                allProps.contains("snapdragon 7+") ||
                allProps.contains("8 gen") ||
                allProps.contains("8 elite")

        // 2. Check for Snapdragon Mid / Quad-core
        val isSnapdragonMid = allProps.contains("sm6") ||
                allProps.contains("sm4") ||
                allProps.contains("sm7435") ||
                allProps.contains("snapdragon 6") ||
                allProps.contains("snapdragon 4") ||
                allProps.contains("snapdragon 7s") ||
                (gpuVendorCode == 2 && !isSnapdragonFlagship)

        // 3. Check for Dimensity Quad-Core (Dimensity 7000, 8000, 9000 series)
        val isDimensityQuad = allProps.contains("mt6895") || // Dimensity 8100/8200
                allProps.contains("mt6897") || // Dimensity 8300
                allProps.contains("mt6886") || // Dimensity 7200
                allProps.contains("mt6877") || // Dimensity 7050 / 1080 / 920
                allProps.contains("mt6983") || // Dimensity 9000
                allProps.contains("mt6985") || // Dimensity 9200
                allProps.contains("mt6989") || // Dimensity 9300
                allProps.contains("dimensity 7050") ||
                allProps.contains("dimensity 7200") ||
                allProps.contains("dimensity 8100") ||
                allProps.contains("dimensity 8200") ||
                allProps.contains("dimensity 8300") ||
                allProps.contains("dimensity 9000") ||
                allProps.contains("dimensity 9200") ||
                allProps.contains("dimensity 9300")

        // 4. Check for Dimensity Dual-Core (Dimensity 6000, 700 series, Helio G99)
        val isDimensityDual = allProps.contains("mt6833") || // Dimensity 700 / 6080 / 6020
                allProps.contains("mt6835") || // Dimensity 6100+
                allProps.contains("mt6853") || // Dimensity 720
                allProps.contains("mt6789") || // Helio G99
                allProps.contains("dimensity 6080") ||
                allProps.contains("dimensity 6100") ||
                allProps.contains("dimensity 6300") ||
                allProps.contains("dimensity 6020") ||
                allProps.contains("dimensity 700") ||
                allProps.contains("dimensity 720") ||
                allProps.contains("dimensity 810") ||
                allProps.contains("helio g99") ||
                allProps.contains("g99")

        val detectedProfile = when {
            isSnapdragonFlagship -> SocProfile.SNAPDRAGON_FLAGSHIP
            isDimensityQuad -> SocProfile.DIMENSITY_QUAD
            isSnapdragonMid -> SocProfile.SNAPDRAGON_MID
            isDimensityDual -> SocProfile.DIMENSITY_DUAL
            else -> {
                // Fallback to sysfs big core count probe
                val nativeCores = OortyNativeEngine.getOptimalThreadCount()
                if (nativeCores >= 4) {
                    if (gpuVendorCode == 2) SocProfile.SNAPDRAGON_MID else SocProfile.DIMENSITY_QUAD
                } else {
                    SocProfile.DIMENSITY_DUAL
                }
            }
        }

        val optimalThreads = when (detectedProfile) {
            SocProfile.DIMENSITY_QUAD -> 4
            SocProfile.SNAPDRAGON_MID -> 4
            SocProfile.SNAPDRAGON_FLAGSHIP -> 4
            SocProfile.DIMENSITY_DUAL -> 2
            SocProfile.AUTO_DETECT -> OortyNativeEngine.getOptimalThreadCount()
        }

        val displaySoc = if (socModel.isNotBlank()) {
            socModel.uppercase()
        } else if (Build.HARDWARE.isNotBlank()) {
            Build.HARDWARE.uppercase()
        } else {
            "ARM64 Mobile Platform"
        }

        val details = buildString {
            append("Detected Platform: $displaySoc\n")
            append("Profile Architecture: ${detectedProfile.displayName}\n")
            append("GPU Engine: $gpuVendorStr\n")
            append("Recommended Threads: $optimalThreads Big-Core Workers")
        }

        Log.i(TAG, "Hardware Inspection Complete:\n$details")

        return DeviceHardwareInfo(
            socName = displaySoc,
            detectedProfile = detectedProfile,
            gpuVendor = gpuVendorStr,
            optimalThreads = optimalThreads,
            bigCoreCount = optimalThreads,
            details = details
        )
    }

    private fun getSocModelString(): String {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Build.SOC_MODEL
            } else {
                Build.HARDWARE
            }
        } catch (t: Throwable) {
            Build.HARDWARE
        }
    }
}
