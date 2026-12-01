package oorty.sednium.app.update

import android.content.pm.PackageInfo
import android.content.pm.Signature
import android.content.pm.SigningInfo
import android.os.Build
import androidx.test.ext.junit.runners.AndroidJUnit4
import oorty.sednium.app.brand.SedniumBrandConfig
import oorty.sednium.app.model.ReleaseChannel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.File

@RunWith(AndroidJUnit4::class)
class AndroidAppUpdaterTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private val sampleReleasesJson = """
        [
          {
            "tag_name": "v3.6.0-rc1",
            "name": "Oorty v3.6.0 RC1",
            "prerelease": true,
            "draft": false,
            "published_at": "2026-11-25T10:00:00Z",
            "assets": [
              {
                "name": "oorty-android-arm64-v8a-v3.6.0-rc1.apk",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.6.0-rc1/oorty-android-arm64-v8a-v3.6.0-rc1.apk",
                "size": 42000000
              },
              {
                "name": "oorty-android-arm64-v8a-v3.6.0-rc1.apk.sha256",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.6.0-rc1/oorty-android-arm64-v8a-v3.6.0-rc1.apk.sha256",
                "size": 128
              }
            ]
          },
          {
            "tag_name": "v3.5.5",
            "name": "Oorty v3.5.5 Draft",
            "prerelease": false,
            "draft": true,
            "published_at": "2026-11-24T10:00:00Z",
            "assets": [
              {
                "name": "oorty-android-arm64-v8a-v3.5.5.apk",
                "browser_download_url": "https://example.com/draft.apk"
              }
            ]
          },
          {
            "tag_name": "v3.5.2",
            "name": "Oorty v3.5.2 Stable",
            "prerelease": false,
            "draft": false,
            "published_at": "2026-11-20T10:00:00Z",
            "assets": [
              {
                "name": "oorty-runtime-mnn-arm64-v8a-v3.5.2.apk",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.5.2/oorty-runtime-mnn-arm64-v8a-v3.5.2.apk"
              },
              {
                "name": "oorty-runtime-mnn-arm64-v8a-v3.5.2.apk.sha256",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.5.2/oorty-runtime-mnn-arm64-v8a-v3.5.2.apk.sha256"
              },
              {
                "name": "oorty-android-arm64-v8a-v3.5.2.apk",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.5.2/oorty-android-arm64-v8a-v3.5.2.apk"
              },
              {
                "name": "oorty-android-arm64-v8a-v3.5.2.apk.sha256",
                "browser_download_url": "https://github.com/Sednium-Technologies/OORTY/releases/download/v3.5.2/oorty-android-arm64-v8a-v3.5.2.apk.sha256"
              }
            ]
          }
        ]
    """.trimIndent()

    @Test
    fun parseAndSelectStableSkipsPrereleaseAndDraft() {
        val releases = AndroidAppUpdater.parseReleasesJson(sampleReleasesJson)
        assertEquals(3, releases.size)

        val selected = AndroidAppUpdater.selectReleaseForChannel(releases, ReleaseChannel.STABLE)
        assertNotNull(selected)
        assertEquals("v3.5.2", selected!!.release.tagName)
        assertEquals("oorty-android-arm64-v8a-v3.5.2.apk", selected.apkAsset.name)
        assertEquals("oorty-android-arm64-v8a-v3.5.2.apk.sha256", selected.sha256Asset?.name)
    }

    @Test
    fun parseAndSelectPrereleasePicksNewestPrerelease() {
        val releases = AndroidAppUpdater.parseReleasesJson(sampleReleasesJson)
        val selected = AndroidAppUpdater.selectReleaseForChannel(releases, "prerelease")
        assertNotNull(selected)
        assertEquals("v3.6.0-rc1", selected!!.release.tagName)
        assertEquals("oorty-android-arm64-v8a-v3.6.0-rc1.apk", selected.apkAsset.name)
    }

    @Test
    fun selectRuntimePluginAssetMatchesPrefixAndSha256() {
        val releases = AndroidAppUpdater.parseReleasesJson(sampleReleasesJson)
        val selected = AndroidAppUpdater.selectReleaseForChannel(
            releases = releases,
            channel = "stable",
            assetPrefix = "oorty-runtime-mnn"
        )
        assertNotNull(selected)
        assertEquals("oorty-runtime-mnn-arm64-v8a-v3.5.2.apk", selected!!.apkAsset.name)
        assertEquals("oorty-runtime-mnn-arm64-v8a-v3.5.2.apk.sha256", selected.sha256Asset?.name)
    }

    @Test
    fun verifyFileSha256AcceptsCaseInsensitiveMatchAndDeletesOnMismatch() {
        val apkFile: File = tempFolder.newFile("test-update.apk")
        apkFile.writeText("oorty-signed-apk-payload-bytes")
        val actualHex = AndroidAppUpdater.computeFileSha256(apkFile)

        // Uppercase + sha256: prefix normalization should pass and retain file
        assertTrue(
            AndroidAppUpdater.verifyFileSha256(
                file = apkFile,
                expectedHex = "SHA256:${actualHex.uppercase()}",
                deleteOnMismatch = true
            )
        )
        assertTrue(apkFile.exists())

        // Mismatch must return false and delete tampered file
        val wrongHex = "0".repeat(64)
        assertFalse(
            AndroidAppUpdater.verifyFileSha256(
                file = apkFile,
                expectedHex = wrongHex,
                deleteOnMismatch = true
            )
        )
        assertFalse("Tampered APK must be deleted after SHA-256 mismatch", apkFile.exists())
    }

    @Test
    fun parseSha256TextSupportsSingleHashAndSha256SumLines() {
        val hashA = "a".repeat(64)
        val hashB = "b".repeat(64)
        assertEquals(hashA, AndroidAppUpdater.parseSha256Text("$hashA\n"))

        val sums = """
            $hashA  other-file.apk
            $hashB *oorty-android-arm64-v8a-v3.5.2.apk
        """.trimIndent()
        assertEquals(
            hashB,
            AndroidAppUpdater.parseSha256Text(sums, "oorty-android-arm64-v8a-v3.5.2.apk")
        )
        assertNull(AndroidAppUpdater.parseSha256Text(sums, "missing.apk"))
    }

    @Test
    fun resolveExpectedSignerPinsDefaultRepoAndAcceptsCustomForkPin() {
        val defaultPin = AndroidAppUpdater.resolveExpectedSignerSha256(SedniumBrandConfig.DEFAULT_GITHUB_REPO)
        assertEquals(SedniumBrandConfig.DEFAULT_RELEASE_SIGNER_SHA256, defaultPin)

        // Custom fork without pin returns null (fail-closed in download/install)
        assertNull(AndroidAppUpdater.resolveExpectedSignerSha256("custom-org/oorty-fork"))

        // Custom fork with configured colon-separated fingerprint normalizes properly
        val customRaw = "AB:CD:" + "EF:".repeat(29) + "12"
        val resolvedFork = AndroidAppUpdater.resolveExpectedSignerSha256("custom-org/oorty-fork", customRaw)
        assertEquals(64, resolvedFork?.length)
        assertTrue(resolvedFork!!.startsWith("abcdef"))
    }

    @Test
    @Config(sdk = [Build.VERSION_CODES.O])
    fun verifyPackageSignerLegacySignaturesAcceptsPinnedAndRejectsSpoofed() {
        val trustedCert = "oorty-official-der-cert".toByteArray()
        val spoofedCert = "attacker-forged-der-cert".toByteArray()
        val trustedPin = AndroidAppUpdater.computeCertificateSha256(trustedCert)

        val validPkg = PackageInfo().apply {
            @Suppress("DEPRECATION")
            signatures = arrayOf(Signature(trustedCert))
        }
        val spoofedPkg = PackageInfo().apply {
            @Suppress("DEPRECATION")
            signatures = arrayOf(Signature(spoofedCert))
        }

        assertTrue(AndroidAppUpdater.verifyPackageSignerSha256(validPkg, trustedPin))
        assertFalse(AndroidAppUpdater.verifyPackageSignerSha256(spoofedPkg, trustedPin))
    }

    @Test
    @Config(sdk = [Build.VERSION_CODES.UPSIDE_DOWN_CAKE])
    fun verifyPackageSignerApi28PlusRejectsMultiSignerSpoof() {
        val trustedCert = "oorty-official-der-cert".toByteArray()
        val spoofedCert = "attacker-forged-der-cert".toByteArray()
        val trustedPin = AndroidAppUpdater.computeCertificateSha256(trustedCert)

        val pkgInfo = PackageInfo().apply {
            @Suppress("DEPRECATION")
            signatures = arrayOf(Signature(trustedCert))
            signingInfo = SigningInfo()
        }
        // Fallback when SigningInfo shadow has empty arrays still extracts legacy signatures
        assertTrue(AndroidAppUpdater.verifyPackageSignerSha256(pkgInfo, trustedPin))
        assertFalse(
            AndroidAppUpdater.verifyPackageSignerSha256(
                pkgInfo,
                AndroidAppUpdater.computeCertificateSha256(spoofedCert)
            )
        )
    }

    @Test
    fun compareVersionsHandlesTagsAndPrereleases() {
        assertTrue(AndroidAppUpdater.compareVersions("v3.5.1", "3.5.0") > 0)
        assertTrue(AndroidAppUpdater.compareVersions("v3.5.0", "3.5.0") == 0)
        assertTrue(AndroidAppUpdater.compareVersions("v3.6.0-rc1", "3.6.0") < 0)
        assertTrue(AndroidAppUpdater.compareVersions("v3.6.0", "3.6.0-rc1") > 0)
    }
}
