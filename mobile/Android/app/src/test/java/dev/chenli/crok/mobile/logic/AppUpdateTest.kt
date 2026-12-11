package dev.chenli.crok.mobile.logic

import dev.chenli.crok.mobile.BuildConfig
import java.nio.charset.StandardCharsets
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class AppUpdateTest {
    @Test
    fun parsesAndComparesVersions() {
        assertEquals(AppVersion(2, 2, 0), AppVersion.parse("2.2.0"))
        assertEquals(AppVersion(1, 0, 0), AppVersion.parse("1.0"))
        assertEquals(AppVersion(2, 3, 0, "rc.1"), AppVersion.parse("2.3.0-rc.1"))
        assertNull(AppVersion.parse("nightly"))

        assertEquals(AppVersion(2, 2, 0), AppVersion.fromTag("desktop-v2.2.0"))
        assertEquals(AppVersion(2, 3, 0), AppVersion.fromTag("v2.3.0"))
        assertEquals(AppVersion(2, 3, 1), AppVersion.fromTag("2.3.1"))
        assertNull(AppVersion.fromTag("nightly"))

        assertTrue(AppVersion.parse("2.2.0")!! > AppVersion.parse("1.0")!!)
        assertTrue(AppVersion.parse("2.2.0")!! > AppVersion.parse("2.1.1")!!)
        assertTrue(AppVersion.parse("2.2.0")!! > AppVersion.parse("2.2.0-rc.1")!!)
        assertTrue(AppVersion.parse("2.2.0-rc.2")!! > AppVersion.parse("2.2.0-rc.1")!!)
        assertEquals(0, AppVersion.parse("2.2.0")!!.compareTo(AppVersion.parse("2.2.0")!!))
    }

    @Test
    fun parsesManifestAndFindsAndroidApk() {
        val manifest = ReleaseManifest.parse(REAL_2_2_0_MANIFEST.toByteArray(StandardCharsets.UTF_8))
        assertEquals(6, manifest.entries.size)
        val apk = manifest.findAndroidApk(AppVersion(2, 2, 0))
        assertNotNull(apk)
        assertEquals("Crok-Android-2.2.0.apk", apk!!.name)
        assertEquals("113fe1c8def49edb6b348b8801181a7b71bbc8aef2ff49b4894a9e945db673a6", apk.sha256)
        assertNotNull(manifest.find("crok-android-2.2.0.apk"))
    }

    @Test
    fun rejectsMalformedManifestEntries() {
        val hash = "0".repeat(64)
        for (bad in listOf(
            "abc  Crok-Android-2.2.0.apk\n",
            "$hash  ../Crok-Android-2.2.0.apk\n",
            "$hash  dir/Crok-Android-2.2.0.apk\n",
            "\n# comment only\n",
        )) {
            try {
                ReleaseManifest.parse(bad.toByteArray(StandardCharsets.UTF_8))
                fail("Expected failure for manifest: $bad")
            } catch (_: IllegalArgumentException) {
                // expected
            }
        }
    }

    @Test
    fun verifiesSshKeygenTestVector() {
        val verifier = SshSigVerifier.parseTrustedKeys(TEST_PUBLIC_KEY)
        assertEquals(1, verifier.keyCount)
        verifier.verify(TEST_MESSAGE.toByteArray(StandardCharsets.UTF_8), TEST_SIGNATURE, "crok-release")
    }

    @Test
    fun verifiesRealRelease2_2_0SignatureWithBundledPublicKey() {
        val verifier = SshSigVerifier.parseTrustedKeys(BuildConfig.RELEASE_PUBLIC_KEY)
        verifier.verify(
            REAL_2_2_0_MANIFEST.toByteArray(StandardCharsets.UTF_8),
            REAL_2_2_0_SIGNATURE,
            ReleaseManifest.SIGNATURE_NAMESPACE,
        )
    }

    @Test
    fun rejectsTamperedMessageWrongNamespaceAndUntrustedKey() {
        val verifier = SshSigVerifier.parseTrustedKeys(TEST_PUBLIC_KEY)
        try {
            verifier.verify("abd  file.dmg\n".toByteArray(StandardCharsets.UTF_8), TEST_SIGNATURE, "crok-release")
            fail("Expected failure for changed message")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message.orEmpty().contains("does not match"))
        }

        try {
            verifier.verify(TEST_MESSAGE.toByteArray(StandardCharsets.UTF_8), TEST_SIGNATURE, "other")
            fail("Expected failure for wrong namespace")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message.orEmpty().contains("namespace"))
        }

        val untrusted = SshSigVerifier.parseTrustedKeys(
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n",
        )
        try {
            untrusted.verify(TEST_MESSAGE.toByteArray(StandardCharsets.UTF_8), TEST_SIGNATURE, "crok-release")
            fail("Expected failure for untrusted key")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message.orEmpty().contains("untrusted"))
        }

        val damaged = TEST_SIGNATURE.replace("QKUN", "QKUM")
        try {
            verifier.verify(TEST_MESSAGE.toByteArray(StandardCharsets.UTF_8), damaged, "crok-release")
            fail("Expected failure for damaged signature")
        } catch (_: IllegalArgumentException) {
            // expected
        }
    }

    @Test
    fun extractsReleaseNotesForLocale() {
        val body = """
            > Translations below.

            ## Highlights

            - Faster startup.

            ---

            ## Translations

            <details>
            <summary><b>简体中文</b></summary>

            ### 亮点

            - 启动更快。

            </details>

            <details>
            <summary><b>日本語</b></summary>

            ### ハイライト

            - 起動が高速化されました。

            </details>
        """.trimIndent()

        val en = ReleaseNotes.extract(body, Locale.ENGLISH)
        assertEquals("## Highlights\n\n- Faster startup.", en)

        val zh = ReleaseNotes.extract(body, Locale.SIMPLIFIED_CHINESE)
        assertEquals("### 亮点\n\n- 启动更快。", zh)

        val ja = ReleaseNotes.extract(body, Locale.JAPANESE)
        assertEquals("### ハイライト\n\n- 起動が高速化されました。", ja)

        val frFallback = ReleaseNotes.extract(body, Locale.FRENCH)
        assertEquals("## Highlights\n\n- Faster startup.", frFallback)
    }

    @Test
    fun parsesReleaseRedirectTag() {
        assertEquals(
            "desktop-v2.2.0",
            ReleaseRedirect.tagFromLocation("https://github.com/CharryLee0426/crok-build/releases/tag/desktop-v2.2.0"),
        )
        assertEquals(
            "v2.3.0+rc",
            ReleaseRedirect.tagFromLocation("/CharryLee0426/crok-build/releases/tag/v2.3.0%2Brc?foo=1"),
        )
        assertNull(ReleaseRedirect.tagFromLocation("https://github.com/CharryLee0426/crok-build/releases"))
    }

    companion object {
        // Test vector from crates/codegen/crok-upgrade/src/sshsig.rs.
        const val TEST_PUBLIC_KEY =
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHdYcXCAbHweL/4FvcVjZ7SI+3zHIKBw9MKltrZQn7Et crok release test\n"
        const val TEST_MESSAGE = "abc  file.dmg\n"
        const val TEST_SIGNATURE = """-----BEGIN SSH SIGNATURE-----
U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgd1hxcIBsfB4v/gW9xWNntIj7fM
cgoHD0wqW2tlCfsS0AAAAMY3Jvay1yZWxlYXNlAAAAAAAAAAZzaGE1MTIAAABTAAAAC3Nz
aC1lZDI1NTE5AAAAQKUN/JupMrWKcXejat8Yjsmri65W/q6I+90IAjP2v383z1bN+yuNdE
YYwiBSa9FEacYwZYexifjKy4X2Md7OywI=
-----END SSH SIGNATURE-----
"""

        // Real SHA256SUMS.txt and SHA256SUMS.txt.sig from release desktop-v2.2.0.
        const val REAL_2_2_0_MANIFEST =
            "7c62f3da72dbc41787cea5f7fd4dfa2e86e97756a42e188f1f8ef8d9bf2cf41f  Crok-Desktop-2.2.0-arm64-macOS26-SDK.dmg\n" +
                "1ddd40026e8ebe1764f7da1da0c38a1e18eb12b6e84a42e2fc847a3f01b643a6  Crok-Desktop-2.2.0-arm64-macOS15-SDK.dmg\n" +
                "26e43d3bc229c072ace5066f37737676432c7186a209a44068683a2241b51719  crok-2.2.0-aarch64-apple-darwin.tar.gz\n" +
                "b5661fa41576c64080f5e1878c729fd2b40cb0e5714ec58784c6a38eff6d1666  Crok-iOS-2.2.0-unsigned.ipa\n" +
                "f0d3abf60da9e9e69ec67bb9844d5c262a392195049fe14702f39bcdf531fbfe  Crok-iOS-2.2.0-Simulator.zip\n" +
                "113fe1c8def49edb6b348b8801181a7b71bbc8aef2ff49b4894a9e945db673a6  Crok-Android-2.2.0.apk\n"

        const val REAL_2_2_0_SIGNATURE = """-----BEGIN SSH SIGNATURE-----
U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgkTekXoNueQwhnhmg2L++Zy+rUP
uHbtWl+F5IC3H1SPEAAAAMY3Jvay1yZWxlYXNlAAAAAAAAAAZzaGE1MTIAAABTAAAAC3Nz
aC1lZDI1NTE5AAAAQNy72EpeqEP4lMuxAV6kaFCqJ05VdKGFvPGtNCcnlMKxeOtcaKbFW4
gFv1xi1dwpuV8+eed1RDgXjrKUPV3vrg4=
-----END SSH SIGNATURE-----
"""
    }
}
