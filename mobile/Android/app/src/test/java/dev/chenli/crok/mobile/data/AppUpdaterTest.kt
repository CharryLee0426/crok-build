package dev.chenli.crok.mobile.data

import com.sun.net.httpserver.HttpServer
import dev.chenli.crok.mobile.BuildConfig
import dev.chenli.crok.mobile.logic.AppUpdateTest
import dev.chenli.crok.mobile.logic.AppVersion
import dev.chenli.crok.mobile.logic.SshSigVerifier
import java.io.File
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppUpdaterTest {
    @Test
    fun clientResolvesRedirectVerifiesSignedManifestAndFetchesNotes() = runTest {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val base = "http://127.0.0.1:${server.address.port}"
        try {
            server.createContext("/releases/latest") { ex ->
                ex.responseHeaders.add("Location", "$base/releases/tag/desktop-v2.2.0")
                ex.sendResponseHeaders(302, -1)
                ex.close()
            }
            server.createContext("/releases/download/desktop-v2.2.0/SHA256SUMS.txt") { ex ->
                val bytes = AppUpdateTest.REAL_2_2_0_MANIFEST.toByteArray(StandardCharsets.UTF_8)
                ex.sendResponseHeaders(200, bytes.size.toLong())
                ex.responseBody.use { it.write(bytes) }
            }
            server.createContext("/releases/download/desktop-v2.2.0/SHA256SUMS.txt.sig") { ex ->
                val bytes = AppUpdateTest.REAL_2_2_0_SIGNATURE.toByteArray(StandardCharsets.UTF_8)
                ex.sendResponseHeaders(200, bytes.size.toLong())
                ex.responseBody.use { it.write(bytes) }
            }
            server.createContext("/api/releases/tags/desktop-v2.2.0") { ex ->
                val bytes = """{"body":"## Highlights\n\n- Android updater."}""".toByteArray(StandardCharsets.UTF_8)
                ex.sendResponseHeaders(200, bytes.size.toLong())
                ex.responseBody.use { it.write(bytes) }
            }
            server.start()

            val client = GitHubReleaseClient(
                repoUrl = base,
                apiUrl = "$base/api",
                verifier = SshSigVerifier.parseTrustedKeys(BuildConfig.RELEASE_PUBLIC_KEY),
            )
            val latest = client.fetchLatest()
            assertEquals("desktop-v2.2.0", latest.tag)
            assertEquals(AppVersion(2, 2, 0), latest.version)
            assertEquals("$base/releases/tag/desktop-v2.2.0", latest.pageUrl)
            assertNotNull(latest.apk)
            val apk = latest.apk!!
            assertEquals("Crok-Android-2.2.0.apk", apk.name)
            assertEquals("$base/releases/download/desktop-v2.2.0/Crok-Android-2.2.0.apk", apk.downloadUrl)
            assertEquals("## Highlights\n\n- Android updater.", latest.notes)
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun clientDownloadsVerifiesAndReusesCachedApk() = runTest {
        val payload = ByteArray(128 * 1024) { (it % 251).toByte() }
        val sha = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it) }
        val hits = AtomicInteger(0)
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val base = "http://127.0.0.1:${server.address.port}"
        val dir = Files.createTempDirectory("crok-update-test").toFile()
        try {
            server.createContext("/redirect.apk") { ex ->
                ex.responseHeaders.add("Location", "$base/actual.apk")
                ex.sendResponseHeaders(302, -1)
                ex.close()
            }
            server.createContext("/actual.apk") { ex ->
                hits.incrementAndGet()
                ex.sendResponseHeaders(200, payload.size.toLong())
                ex.responseBody.use { it.write(payload) }
            }
            server.start()

            val client = GitHubReleaseClient(repoUrl = base, apiUrl = null)
            val asset = ReleaseApk("Crok-Android-2.3.0.apk", "$base/redirect.apk", sha)
            val progress = mutableListOf<Pair<Long, Long?>>()
            val file = client.downloadApk(asset, dir) { done, total -> progress.add(done to total) }

            assertTrue(file.isFile)
            assertEquals(payload.size.toLong(), file.length())
            assertEquals(1, hits.get())
            assertTrue(progress.first().first == 0L)
            assertEquals(payload.size.toLong(), progress.last().first)

            // Second call reuses the verified cached file without hitting the server again.
            val cached = client.downloadApk(asset, dir) { _, _ -> }
            assertEquals(file, cached)
            assertEquals(1, hits.get())

            // Wrong checksum fails and leaves no partial file behind.
            val badAsset = asset.copy(name = "Crok-Android-2.3.1.apk", sha256 = "0".repeat(64))
            try {
                client.downloadApk(badAsset, dir) { _, _ -> }
                fail("Expected VerificationFailed for wrong checksum")
            } catch (e: UpdateException) {
                assertEquals(UpdateErrorKind.VerificationFailed, e.kind)
                assertFalse(File(dir, "Crok-Android-2.3.1.apk").exists())
                assertFalse(File(dir, "Crok-Android-2.3.1.apk.part").exists())
            }
        } finally {
            server.stop(0)
            dir.deleteRecursively()
        }
    }

    @Test
    fun clientReportsNoReleaseAndTamperedSignature() = runTest {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val base = "http://127.0.0.1:${server.address.port}"
        try {
            server.createContext("/releases/latest") { ex ->
                ex.sendResponseHeaders(404, -1)
                ex.close()
            }
            server.start()

            val client = GitHubReleaseClient(repoUrl = base, apiUrl = null)
            try {
                client.fetchLatest()
                fail("Expected NoRelease")
            } catch (e: UpdateException) {
                assertEquals(UpdateErrorKind.NoRelease, e.kind)
            }
        } finally {
            server.stop(0)
        }

        val server2 = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val base2 = "http://127.0.0.1:${server2.address.port}"
        try {
            server2.createContext("/releases/latest") { ex ->
                ex.responseHeaders.add("Location", "$base2/releases/tag/desktop-v2.2.0")
                ex.sendResponseHeaders(302, -1)
                ex.close()
            }
            server2.createContext("/releases/download/desktop-v2.2.0/SHA256SUMS.txt") { ex ->
                val tampered = AppUpdateTest.REAL_2_2_0_MANIFEST.replace("113fe1c8", "00000000")
                    .toByteArray(StandardCharsets.UTF_8)
                ex.sendResponseHeaders(200, tampered.size.toLong())
                ex.responseBody.use { it.write(tampered) }
            }
            server2.createContext("/releases/download/desktop-v2.2.0/SHA256SUMS.txt.sig") { ex ->
                val bytes = AppUpdateTest.REAL_2_2_0_SIGNATURE.toByteArray(StandardCharsets.UTF_8)
                ex.sendResponseHeaders(200, bytes.size.toLong())
                ex.responseBody.use { it.write(bytes) }
            }
            server2.start()

            val client2 = GitHubReleaseClient(repoUrl = base2, apiUrl = null)
            try {
                client2.fetchLatest()
                fail("Expected VerificationFailed")
            } catch (e: UpdateException) {
                assertEquals(UpdateErrorKind.VerificationFailed, e.kind)
            }
        } finally {
            server2.stop(0)
        }
    }

    @Test
    fun controllerTransitionsThroughCheckDownloadCancelAndInstall() = runTest {
        val dir = Files.createTempDirectory("crok-controller-test").toFile()
        try {
            val release = LatestRelease(
                tag = "desktop-v2.3.0",
                version = AppVersion(2, 3, 0),
                pageUrl = "https://github.com/CharryLee0426/crok-build/releases/tag/desktop-v2.3.0",
                apk = ReleaseApk("Crok-Android-2.3.0.apk", "https://example.invalid/Crok-Android-2.3.0.apk", "a".repeat(64)),
                notes = "Notes",
            )
            var gate = CompletableDeferred<Unit>()
            val source = object : ReleaseSource {
                override suspend fun fetchLatest(): LatestRelease = release
                override suspend fun downloadApk(
                    asset: ReleaseApk,
                    destDir: File,
                    onProgress: (Long, Long?) -> Unit,
                ): File {
                    onProgress(0L, 1000L)
                    onProgress(500L, 1000L)
                    gate.await()
                    val file = File(destDir, asset.name).apply { writeBytes(byteArrayOf(1, 2, 3)) }
                    onProgress(1000L, 1000L)
                    return file
                }
            }

            val controller = AppUpdateController(source, dir, backgroundScope, currentVersionName = "2.2.0")
            assertEquals(UpdatePhase.Idle, controller.phase.value)

            controller.check()
            runCurrent()
            assertEquals(UpdatePhase.Available(release, "2.2.0"), controller.phase.value)

            // Start download, then cancel before completion.
            controller.download()
            runCurrent()
            assertTrue(controller.phase.value is UpdatePhase.Downloading)
            controller.cancelDownload()
            runCurrent()
            assertEquals(UpdatePhase.Available(release, "2.2.0"), controller.phase.value)

            // Download again and let it finish; verify installTrigger fires.
            gate = CompletableDeferred<Unit>()
            val triggered = CompletableDeferred<File>()
            val collector = launch(StandardTestDispatcher(testScheduler)) {
                triggered.complete(controller.installTrigger.first())
            }
            controller.download()
            runCurrent()
            gate.complete(Unit)
            runCurrent()

            val ready = controller.phase.value as UpdatePhase.ReadyToInstall
            assertEquals("Crok-Android-2.3.0.apk", ready.apkFile.name)
            assertEquals(ready.apkFile, triggered.await())
            collector.cancel()

            // When already on 2.3.0, check reports UpToDate.
            val currentController = AppUpdateController(source, dir, backgroundScope, currentVersionName = "2.3.0")
            currentController.check()
            runCurrent()
            assertEquals(UpdatePhase.UpToDate("2.3.0", "2.3.0"), currentController.phase.value)

            // clearOldCache removes <= current and .part files, keeping newer APKs.
            val oldApk = File(dir, "Crok-Android-2.1.0.apk").apply { writeBytes(byteArrayOf(1)) }
            val sameApk = File(dir, "Crok-Android-2.2.0.apk").apply { writeBytes(byteArrayOf(1)) }
            val part = File(dir, "Crok-Android-2.4.0.apk.part").apply { writeBytes(byteArrayOf(1)) }
            val newerApk = File(dir, "Crok-Android-2.4.0.apk").apply { writeBytes(byteArrayOf(1)) }
            controller.clearOldCache()
            assertFalse(oldApk.exists())
            assertFalse(sameApk.exists())
            assertFalse(part.exists())
            assertTrue(newerApk.exists())
        } finally {
            dir.deleteRecursively()
        }
    }
}
