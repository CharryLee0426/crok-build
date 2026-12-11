package dev.chenli.crok.mobile.data

import dev.chenli.crok.mobile.BuildConfig
import dev.chenli.crok.mobile.logic.AppVersion
import dev.chenli.crok.mobile.logic.ReleaseManifest
import dev.chenli.crok.mobile.logic.ReleaseRedirect
import dev.chenli.crok.mobile.logic.SshSigVerifier
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** An Android APK verified against the release's signed `SHA256SUMS.txt`. */
data class ReleaseApk(
    val name: String,
    val downloadUrl: String,
    val sha256: String,
)

/** The latest published GitHub release. */
data class LatestRelease(
    val tag: String,
    val version: AppVersion,
    val pageUrl: String,
    val apk: ReleaseApk?,
    val notes: String?,
)

enum class UpdateErrorKind {
    Network,
    NoRelease,
    VerificationFailed,
    DownloadFailed,
    Unknown,
}

class UpdateException(
    val kind: UpdateErrorKind,
    override val message: String,
    cause: Throwable? = null,
) : IOException(message, cause)

/** Fetches the latest release metadata and downloads its verified APK. Replaced in unit tests. */
interface ReleaseSource {
    suspend fun fetchLatest(): LatestRelease
    suspend fun downloadApk(asset: ReleaseApk, destDir: File, onProgress: (downloadedBytes: Long, totalBytes: Long?) -> Unit): File
}

/**
 * Checks GitHub Releases for `CharryLee0426/crok-build`:
 * 1. Resolves the latest release tag via `/releases/latest` redirect (avoids GitHub API rate limits).
 * 2. Downloads `SHA256SUMS.txt` and `SHA256SUMS.txt.sig` and verifies the OpenSSH Ed25519 signature against
 *    `release/crok-release.pub` before trusting any filename or checksum.
 * 3. Fetches release notes from the GitHub API on a best-effort basis (never trusted, never blocks updates).
 * 4. Downloads the Android APK into `cache/updates/` and checks its SHA-256 before handing it to Android's installer.
 */
class GitHubReleaseClient(
    repoUrl: String = BuildConfig.UPDATE_REPO_URL,
    private val apiUrl: String? = defaultApiUrl(repoUrl),
    private val verifier: SshSigVerifier = SshSigVerifier.parseTrustedKeys(BuildConfig.RELEASE_PUBLIC_KEY),
    private val userAgent: String = "Crok-Android/${BuildConfig.VERSION_NAME}",
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
) : ReleaseSource {
    private val repoUrl: String = repoUrl.trimEnd('/')

    fun latestUrl(): String = "$repoUrl/releases/latest"
    fun tagUrl(tag: String): String = "$repoUrl/releases/tag/$tag"
    fun assetUrl(tag: String, name: String): String = "$repoUrl/releases/download/$tag/$name"

    override suspend fun fetchLatest(): LatestRelease = withContext(ioDispatcher) {
        val tag = resolveLatestTag()
        val version = AppVersion.fromTag(tag)
            ?: throw UpdateException(UpdateErrorKind.Unknown, "Release tag \"$tag\" is not a valid version")

        val manifestBytes = fetchSmall(assetUrl(tag, ReleaseManifest.MANIFEST_NAME))
        val signatureBytes = fetchSmall(assetUrl(tag, ReleaseManifest.SIGNATURE_NAME))
        val manifest = try {
            ReleaseManifest.parse(manifestBytes)
        } catch (e: IllegalArgumentException) {
            throw UpdateException(UpdateErrorKind.VerificationFailed, e.message ?: "Invalid SHA256SUMS.txt", e)
        }
        try {
            verifier.verify(manifest.rawBytes, String(signatureBytes, StandardCharsets.UTF_8), ReleaseManifest.SIGNATURE_NAMESPACE)
        } catch (e: IllegalArgumentException) {
            throw UpdateException(UpdateErrorKind.VerificationFailed, e.message ?: "Release signature check failed", e)
        }

        val apkEntry = manifest.findAndroidApk(version)
        val apk = apkEntry?.let { ReleaseApk(it.name, assetUrl(tag, it.name), it.sha256) }
        val notes = fetchNotesBestEffort(tag)
        LatestRelease(tag = tag, version = version, pageUrl = tagUrl(tag), apk = apk, notes = notes)
    }

    override suspend fun downloadApk(
        asset: ReleaseApk,
        destDir: File,
        onProgress: (downloadedBytes: Long, totalBytes: Long?) -> Unit,
    ): File = withContext(ioDispatcher) {
        destDir.mkdirs()
        val target = File(destDir, asset.name)
        if (target.isFile && target.length() > 0L) {
            val existingHash = runCatching { sha256File(target) }.getOrNull()
            if (existingHash.equals(asset.sha256, ignoreCase = true)) {
                cleanOtherFiles(destDir, keepName = target.name)
                onProgress(target.length(), target.length())
                return@withContext target
            }
            target.delete()
        }
        cleanOtherFiles(destDir, keepName = null)

        val part = File(destDir, "${asset.name}.part")
        val connection = openWithRedirects(asset.downloadUrl, CONNECT_TIMEOUT_MS, DOWNLOAD_READ_TIMEOUT_MS)
        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw UpdateException(UpdateErrorKind.DownloadFailed, "Download answered HTTP $code")
            }
            val total = connection.contentLengthLong.takeIf { it > 0L }
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            onProgress(0L, total)
            connection.inputStream.use { input ->
                part.outputStream().use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (true) {
                        coroutineContext.ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        onProgress(downloaded, total)
                    }
                }
            }
            val actualHash = digest.digest().toHexString()
            if (!actualHash.equals(asset.sha256, ignoreCase = true)) {
                part.delete()
                throw UpdateException(
                    UpdateErrorKind.VerificationFailed,
                    "APK checksum mismatch (expected ${asset.sha256.take(12)}, got ${actualHash.take(12)})",
                )
            }
            if (target.exists()) target.delete()
            if (!part.renameTo(target)) {
                part.delete()
                throw UpdateException(UpdateErrorKind.DownloadFailed, "Couldn’t save the downloaded APK")
            }
            target
        } catch (e: CancellationException) {
            part.delete()
            throw e
        } catch (e: UpdateException) {
            part.delete()
            throw e
        } catch (e: IOException) {
            part.delete()
            throw UpdateException(UpdateErrorKind.DownloadFailed, e.message ?: "Download interrupted", e)
        } finally {
            connection.disconnect()
        }
    }

    private fun resolveLatestTag(): String {
        val connection = openConnection(latestUrl(), CONNECT_TIMEOUT_MS, METADATA_READ_TIMEOUT_MS, followRedirects = false)
        try {
            val code = connection.responseCode
            if (code == HttpURLConnection.HTTP_NOT_FOUND) {
                throw UpdateException(UpdateErrorKind.NoRelease, "No release has been published yet")
            }
            if (code in REDIRECT_CODES) {
                val location = connection.getHeaderField("Location")
                    ?: throw UpdateException(UpdateErrorKind.Network, "Release redirect had no Location header")
                return ReleaseRedirect.tagFromLocation(location)
                    ?: throw UpdateException(UpdateErrorKind.Network, "Unexpected release redirect: $location")
            }
            if (code in 200..299) {
                ReleaseRedirect.tagFromLocation(connection.url.toString())?.let { return it }
            }
            throw UpdateException(UpdateErrorKind.Network, "Unexpected answer HTTP $code from GitHub")
        } catch (e: UpdateException) {
            throw e
        } catch (e: IOException) {
            throw UpdateException(UpdateErrorKind.Network, e.message ?: "Can’t reach GitHub", e)
        } finally {
            connection.disconnect()
        }
    }

    private suspend fun fetchSmall(url: String): ByteArray {
        val connection = openWithRedirects(url, CONNECT_TIMEOUT_MS, METADATA_READ_TIMEOUT_MS)
        try {
            val code = connection.responseCode
            if (code == HttpURLConnection.HTTP_NOT_FOUND) {
                throw UpdateException(UpdateErrorKind.VerificationFailed, "Release is missing ${url.substringAfterLast('/')}")
            }
            if (code !in 200..299) {
                throw UpdateException(UpdateErrorKind.Network, "HTTP $code fetching ${url.substringAfterLast('/')}")
            }
            val declaredLength = connection.contentLengthLong
            if (declaredLength > MAX_MANIFEST_BYTES) {
                throw UpdateException(UpdateErrorKind.VerificationFailed, "Release manifest is too large")
            }
            val out = ByteArrayOutputStream()
            connection.inputStream.use { input ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    coroutineContext.ensureActive()
                    val read = input.read(buffer)
                    if (read < 0) break
                    if (out.size() + read > MAX_MANIFEST_BYTES) {
                        throw UpdateException(UpdateErrorKind.VerificationFailed, "Release manifest is too large")
                    }
                    out.write(buffer, 0, read)
                }
            }
            return out.toByteArray()
        } catch (e: UpdateException) {
            throw e
        } catch (e: IOException) {
            throw UpdateException(UpdateErrorKind.Network, e.message ?: "Can’t reach GitHub", e)
        } finally {
            connection.disconnect()
        }
    }

    /** Release notes are decorative: rate limits or errors simply omit them. */
    private suspend fun fetchNotesBestEffort(tag: String): String? {
        val api = apiUrl ?: return null
        return runCatching {
            val connection = openWithRedirects(
                "$api/releases/tags/$tag",
                CONNECT_TIMEOUT_MS,
                NOTES_READ_TIMEOUT_MS,
                headers = mapOf("Accept" to "application/vnd.github+json"),
            )
            try {
                if (connection.responseCode !in 200..299) return@runCatching null
                val out = ByteArrayOutputStream()
                connection.inputStream.use { input ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        coroutineContext.ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        if (out.size() + read > MAX_NOTES_BYTES) return@runCatching null
                        out.write(buffer, 0, read)
                    }
                }
                val json = Json.parseToJsonElement(String(out.toByteArray(), StandardCharsets.UTF_8)).jsonObject
                json["body"]?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
            } finally {
                connection.disconnect()
            }
        }.getOrNull()
    }

    private fun openWithRedirects(
        startUrl: String,
        connectTimeoutMs: Int,
        readTimeoutMs: Int,
        headers: Map<String, String> = emptyMap(),
    ): HttpURLConnection {
        var current = startUrl
        repeat(MAX_REDIRECTS + 1) { hop ->
            val connection = openConnection(current, connectTimeoutMs, readTimeoutMs, followRedirects = false, headers = headers)
            val code = try {
                connection.responseCode
            } catch (e: IOException) {
                connection.disconnect()
                throw e
            }
            if (code !in REDIRECT_CODES) return connection
            val location = connection.getHeaderField("Location")
            connection.disconnect()
            if (location.isNullOrBlank() || hop == MAX_REDIRECTS) {
                throw UpdateException(UpdateErrorKind.Network, "Too many redirects")
            }
            val nextUrl = URI(current).resolve(location).toString()
            if (current.startsWith("https://", ignoreCase = true) && !nextUrl.startsWith("https://", ignoreCase = true)) {
                throw UpdateException(UpdateErrorKind.Network, "Refused insecure redirect")
            }
            current = nextUrl
        }
        throw UpdateException(UpdateErrorKind.Network, "Too many redirects")
    }

    private fun openConnection(
        url: String,
        connectTimeoutMs: Int,
        readTimeoutMs: Int,
        followRedirects: Boolean,
        headers: Map<String, String> = emptyMap(),
    ): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = followRedirects
        connectTimeout = connectTimeoutMs
        readTimeout = readTimeoutMs
        setRequestProperty("User-Agent", userAgent)
        headers.forEach { (k, v) -> setRequestProperty(k, v) }
    }

    companion object {
        const val UPDATES_DIR = "updates"
        private const val MAX_MANIFEST_BYTES = 1 * 1024 * 1024
        private const val MAX_NOTES_BYTES = 512 * 1024
        private const val CONNECT_TIMEOUT_MS = 20_000
        private const val METADATA_READ_TIMEOUT_MS = 30_000
        private const val NOTES_READ_TIMEOUT_MS = 15_000
        private const val DOWNLOAD_READ_TIMEOUT_MS = 60_000
        private const val BUFFER_SIZE = 64 * 1024
        private const val MAX_REDIRECTS = 5
        private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)

        fun defaultApiUrl(repoUrl: String): String? {
            val trimmed = repoUrl.trimEnd('/')
            val prefix = "https://github.com/"
            return if (trimmed.startsWith(prefix)) "https://api.github.com/repos/${trimmed.removePrefix(prefix)}" else null
        }

        internal fun sha256File(file: File): String {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buffer = ByteArray(BUFFER_SIZE)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    digest.update(buffer, 0, read)
                }
            }
            return digest.digest().toHexString()
        }

        private fun ByteArray.toHexString(): String = joinToString("") { "%02x".format(it) }

        private fun cleanOtherFiles(dir: File, keepName: String?) {
            dir.listFiles()?.forEach { file ->
                if (file.name != keepName) file.deleteRecursively()
            }
        }
    }
}

/** Current state of the in-app update check and download. */
sealed interface UpdatePhase {
    data object Idle : UpdatePhase
    data object Checking : UpdatePhase
    data class UpToDate(val currentVersion: String, val latestVersion: String) : UpdatePhase
    data class Available(val release: LatestRelease, val currentVersion: String) : UpdatePhase
    data class Downloading(val release: LatestRelease, val downloadedBytes: Long, val totalBytes: Long?) : UpdatePhase
    data class Verifying(val release: LatestRelease) : UpdatePhase
    data class ReadyToInstall(val release: LatestRelease, val apkFile: File) : UpdatePhase
    data class Failed(val kind: UpdateErrorKind, val detail: String?, val release: LatestRelease? = null) : UpdatePhase

    val isBusy: Boolean
        get() = this is Checking || this is Downloading || this is Verifying
}

/**
 * Long-lived update coordinator owned by [dev.chenli.crok.mobile.AppGraph]: survives closing the update sheet
 * or switching tabs so an in-progress download finishes cleanly.
 */
class AppUpdateController(
    private val source: ReleaseSource,
    private val cacheDir: File,
    private val scope: CoroutineScope,
    val currentVersionName: String = BuildConfig.VERSION_NAME,
) {
    private val _phase = MutableStateFlow<UpdatePhase>(UpdatePhase.Idle)
    val phase: StateFlow<UpdatePhase> = _phase.asStateFlow()

    /** Emits once when a download finishes and passes verification, so the UI launches Android's installer immediately. */
    private val _installTrigger = MutableSharedFlow<File>(extraBufferCapacity = 1)
    val installTrigger: SharedFlow<File> = _installTrigger.asSharedFlow()

    private var activeJob: Job? = null

    /** Checks GitHub Releases for a version newer than [currentVersionName]. */
    fun check() {
        if (_phase.value.isBusy) return
        _phase.value = UpdatePhase.Checking
        activeJob = scope.launch {
            _phase.value = try {
                val latest = source.fetchLatest()
                val installed = AppVersion.parse(currentVersionName)
                val newer = if (installed != null) latest.version > installed else latest.version.toString() != currentVersionName
                if (newer) {
                    UpdatePhase.Available(latest, currentVersionName)
                } else {
                    UpdatePhase.UpToDate(currentVersionName, latest.version.toString())
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: UpdateException) {
                UpdatePhase.Failed(e.kind, e.message)
            } catch (e: Exception) {
                UpdatePhase.Failed(UpdateErrorKind.Unknown, e.message)
            }
        }
    }

    /** Downloads and verifies the APK of the discovered release, then transitions to [UpdatePhase.ReadyToInstall]. */
    fun download() {
        val release = when (val current = _phase.value) {
            is UpdatePhase.Available -> current.release
            is UpdatePhase.Failed -> current.release
            else -> null
        } ?: return
        val apk = release.apk ?: return
        if (_phase.value.isBusy) return

        _phase.value = UpdatePhase.Downloading(release, downloadedBytes = 0L, totalBytes = null)
        activeJob = scope.launch {
            try {
                var lastReported = -1L
                val file = source.downloadApk(apk, cacheDir) { done, total ->
                    if (done == 0L || done == total || done - lastReported >= PROGRESS_STEP_BYTES) {
                        lastReported = done
                        _phase.value = if (total != null && done >= total) {
                            UpdatePhase.Verifying(release)
                        } else {
                            UpdatePhase.Downloading(release, done, total)
                        }
                    }
                }
                _phase.value = UpdatePhase.ReadyToInstall(release, file)
                _installTrigger.tryEmit(file)
            } catch (e: CancellationException) {
                if (_phase.value is UpdatePhase.Downloading || _phase.value is UpdatePhase.Verifying) {
                    _phase.value = UpdatePhase.Available(release, currentVersionName)
                }
                throw e
            } catch (e: UpdateException) {
                _phase.value = UpdatePhase.Failed(e.kind, e.message, release = release)
            } catch (e: Exception) {
                _phase.value = UpdatePhase.Failed(UpdateErrorKind.DownloadFailed, e.message, release = release)
            }
        }
    }

    /** Stops an in-flight download and returns to [UpdatePhase.Available] for the release. */
    fun cancelDownload() {
        val current = _phase.value
        val release = when (current) {
            is UpdatePhase.Downloading -> current.release
            is UpdatePhase.Verifying -> current.release
            else -> return
        }
        activeJob?.cancel()
        activeJob = null
        _phase.value = UpdatePhase.Available(release, currentVersionName)
    }

    /** Removes cached update APKs left behind from earlier installs. */
    fun clearOldCache() {
        val current = AppVersion.parse(currentVersionName) ?: return
        val files = cacheDir.listFiles() ?: return
        for (file in files) {
            if (file.name.endsWith(".part")) {
                file.delete()
                continue
            }
            val match = Regex("""Crok-Android-(.+)\.apk""", RegexOption.IGNORE_CASE).matchEntire(file.name)
            val version = match?.groupValues?.getOrNull(1)?.let { AppVersion.parse(it) }
            if (version == null || version <= current) file.delete()
        }
    }

    companion object {
        private const val PROGRESS_STEP_BYTES = 128 * 1024L
    }
}
