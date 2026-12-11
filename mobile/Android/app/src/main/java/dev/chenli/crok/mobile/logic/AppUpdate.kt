package dev.chenli.crok.mobile.logic

import java.io.ByteArrayOutputStream
import java.math.BigInteger
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Base64
import java.util.Locale

/**
 * Pure update logic shared by the GitHub release checker and its tests: semver comparison, release-tag parsing,
 * `SHA256SUMS.txt` manifest parsing, OpenSSH `SSHSIG` (Ed25519) verification, and localized release-notes extraction.
 */
data class AppVersion(
    val major: Int,
    val minor: Int,
    val patch: Int,
    val preRelease: String? = null,
) : Comparable<AppVersion> {
    override fun compareTo(other: AppVersion): Int {
        if (major != other.major) return major.compareTo(other.major)
        if (minor != other.minor) return minor.compareTo(other.minor)
        if (patch != other.patch) return patch.compareTo(other.patch)
        if (preRelease == other.preRelease) return 0
        if (preRelease == null) return 1
        if (other.preRelease == null) return -1
        val a = preRelease.split('.')
        val b = other.preRelease.split('.')
        val count = maxOf(a.size, b.size)
        for (i in 0 until count) {
            val left = a.getOrNull(i) ?: return -1
            val right = b.getOrNull(i) ?: return 1
            if (left == right) continue
            val leftNum = left.toLongOrNull()
            val rightNum = right.toLongOrNull()
            return when {
                leftNum != null && rightNum != null -> leftNum.compareTo(rightNum)
                leftNum != null -> -1
                rightNum != null -> 1
                else -> left.compareTo(right)
            }
        }
        return 0
    }

    override fun toString(): String = buildString {
        append(major).append('.').append(minor).append('.').append(patch)
        if (!preRelease.isNullOrEmpty()) append('-').append(preRelease)
    }

    companion object {
        private val pattern = Regex("""^(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$""")

        /** Parses `2.2.0`, `1.0` (treated as `1.0.0`), or `2.3.0-rc.1`. */
        fun parse(raw: String): AppVersion? {
            val match = pattern.matchEntire(raw.trim()) ?: return null
            val major = match.groupValues[1].toIntOrNull() ?: return null
            val minor = match.groupValues[2].toIntOrNull() ?: return null
            val patch = match.groupValues[3].takeIf { it.isNotEmpty() }?.toIntOrNull() ?: 0
            val pre = match.groupValues[4].takeIf { it.isNotEmpty() }
            return AppVersion(major, minor, patch, pre)
        }

        /** Release tags are `desktop-v2.2.0` (the fork's historical form), `v2.2.0`, or `2.2.0`. */
        fun fromTag(tag: String): AppVersion? {
            val trimmed = tag.trim()
            val bare = when {
                trimmed.startsWith("desktop-v") -> trimmed.removePrefix("desktop-v")
                trimmed.startsWith("v") -> trimmed.removePrefix("v")
                else -> trimmed
            }
            return parse(bare)
        }

        /** The Android APK name published in each release (`release/lib.sh`: `release_android_apk`). */
        fun androidApkName(version: AppVersion): String = "Crok-Android-$version.apk"
    }
}

/** One entry in `SHA256SUMS.txt`. */
data class ReleaseAssetChecksum(val name: String, val sha256: String)

/**
 * `SHA256SUMS.txt`: `<hex>  <file name>` per line, as `shasum -a 256` writes it.
 * Matches `crates/codegen/crok-upgrade/src/release.rs`.
 */
data class ReleaseManifest(
    val entries: List<ReleaseAssetChecksum>,
    val rawBytes: ByteArray,
) {
    /** Finds [wanted] ignoring ASCII case. */
    fun find(wanted: String): ReleaseAssetChecksum? =
        entries.firstOrNull { it.name.equals(wanted, ignoreCase = true) }

    /** Finds the Android APK for [version], or falls back to a unique `.apk` entry if named slightly differently. */
    fun findAndroidApk(version: AppVersion): ReleaseAssetChecksum? {
        find(AppVersion.androidApkName(version))?.let { return it }
        val apks = entries.filter { it.name.endsWith(".apk", ignoreCase = true) }
        return apks.singleOrNull()
    }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is ReleaseManifest) return false
        return entries == other.entries && rawBytes.contentEquals(other.rawBytes)
    }

    override fun hashCode(): Int = 31 * entries.hashCode() + rawBytes.contentHashCode()

    companion object {
        const val MANIFEST_NAME = "SHA256SUMS.txt"
        const val SIGNATURE_NAME = "SHA256SUMS.txt.sig"
        const val SIGNATURE_NAMESPACE = "crok-release"
        private val hex64 = Regex("^[0-9a-fA-F]{64}$")

        fun parse(rawBytes: ByteArray): ReleaseManifest {
            val text = String(rawBytes, StandardCharsets.UTF_8)
            val entries = mutableListOf<ReleaseAssetChecksum>()
            text.lines().forEachIndexed { index, raw ->
                val line = raw.trim()
                if (line.isEmpty() || line.startsWith("#")) return@forEachIndexed
                val splitAt = line.indexOfFirst { it.isWhitespace() }
                require(splitAt > 0) { "$MANIFEST_NAME:${index + 1}: not a checksum line" }
                val hash = line.substring(0, splitAt)
                val name = line.substring(splitAt).trim().removePrefix("*")
                require(hex64.matches(hash)) { "$MANIFEST_NAME:${index + 1}: not a SHA-256 hash" }
                require(name.isNotEmpty() && !name.contains('/') && !name.contains('\\') && !name.contains("..")) {
                    "$MANIFEST_NAME:${index + 1}: not a plain file name"
                }
                entries.add(ReleaseAssetChecksum(name, hash.lowercase(Locale.ROOT)))
            }
            require(entries.isNotEmpty()) { "$MANIFEST_NAME lists no files" }
            return ReleaseManifest(entries, rawBytes)
        }
    }
}

/**
 * Verifies OpenSSH `ssh-keygen -Y sign` signatures (SSHSIG v1) made with an Ed25519 key.
 * Matches `crates/codegen/crok-upgrade/src/sshsig.rs` and RFC 8032 §5.1.7, with no extra dependencies
 * and full Android API 26+ compatibility.
 */
class SshSigVerifier(private val trustedKeys: List<ByteArray>) {
    init {
        require(trustedKeys.isNotEmpty()) { "no trusted release keys" }
        require(trustedKeys.all { it.size == 32 }) { "ed25519 keys must be 32 bytes" }
    }

    val keyCount: Int get() = trustedKeys.size

    /** Throws [IllegalArgumentException] if [armoredSignature] is not a valid signature over [message] in [namespace]. */
    fun verify(message: ByteArray, armoredSignature: String, namespace: String = ReleaseManifest.SIGNATURE_NAMESPACE) {
        val blob = decodeArmor(armoredSignature)
        val reader = SshReader(blob)
        require(reader.take(MAGIC.size).contentEquals(MAGIC)) { "not an SSH signature" }
        val version = reader.u32()
        require(version == VERSION) { "unsupported SSH signature version $version" }

        val signerKey = parsePublicKeyBlob(reader.bytes())
        val signedNamespace = reader.bytes()
        require(signedNamespace.contentEquals(namespace.toByteArray(StandardCharsets.UTF_8))) {
            "signature namespace mismatch"
        }
        val reserved = reader.bytes()
        val hashAlgBytes = reader.bytes()
        val hashAlg = String(hashAlgBytes, StandardCharsets.US_ASCII)
        val digest = when (hashAlg) {
            "sha256" -> MessageDigest.getInstance("SHA-256").digest(message)
            "sha512" -> MessageDigest.getInstance("SHA-512").digest(message)
            else -> throw IllegalArgumentException("unsupported signature hash $hashAlg")
        }

        val sigBlob = reader.bytes()
        val inner = SshReader(sigBlob)
        val sigKeyType = String(inner.bytes(), StandardCharsets.US_ASCII)
        require(sigKeyType == KEY_TYPE) { "signature was not made with an $KEY_TYPE key" }
        val rawSignature = inner.bytes()
        require(rawSignature.size == 64) { "ed25519 signature must be 64 bytes" }

        require(trustedKeys.any { it.contentEquals(signerKey) }) {
            "signature was made with an untrusted key"
        }

        val signedData = ByteArrayOutputStream().apply {
            write(MAGIC)
            writeSshBytes(signedNamespace)
            writeSshBytes(reserved)
            writeSshBytes(hashAlgBytes)
            writeSshBytes(digest)
        }.toByteArray()

        require(Ed25519.verify(signerKey, signedData, rawSignature)) {
            "signature does not match the manifest"
        }
    }

    companion object {
        private val MAGIC = "SSHSIG".toByteArray(StandardCharsets.US_ASCII)
        private const val VERSION = 1L
        private const val KEY_TYPE = "ssh-ed25519"
        private const val HEADER = "-----BEGIN SSH SIGNATURE-----"
        private const val FOOTER = "-----END SSH SIGNATURE-----"

        /** Parses `ssh-ed25519 <base64> [comment]` lines (as `release/crok-release.pub`). */
        fun parseTrustedKeys(text: String): SshSigVerifier {
            val keys = mutableListOf<ByteArray>()
            text.lines().forEachIndexed { index, raw ->
                val line = raw.trim()
                if (line.isEmpty() || line.startsWith("#")) return@forEachIndexed
                val fields = line.split(Regex("\\s+"))
                require(fields.size >= 2) { "line ${index + 1}: missing key data" }
                require(fields[0] == KEY_TYPE) { "line ${index + 1}: expected $KEY_TYPE, found ${fields[0]}" }
                val blob = try {
                    Base64.getDecoder().decode(fields[1])
                } catch (e: IllegalArgumentException) {
                    throw IllegalArgumentException("line ${index + 1}: key data is not base64", e)
                }
                keys.add(parsePublicKeyBlob(blob))
            }
            require(keys.isNotEmpty()) { "no trusted release keys" }
            return SshSigVerifier(keys)
        }

        private fun parsePublicKeyBlob(blob: ByteArray): ByteArray {
            val reader = SshReader(blob)
            val keyType = String(reader.bytes(), StandardCharsets.US_ASCII)
            require(keyType == KEY_TYPE) { "expected $KEY_TYPE key, found $keyType" }
            val key = reader.bytes()
            require(key.size == 32) { "ed25519 key must be 32 bytes" }
            return key
        }

        private fun decodeArmor(text: String): ByteArray {
            val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
            require(lines.firstOrNull() == HEADER) { "missing the SSH signature header" }
            val encoded = StringBuilder()
            var closed = false
            for (i in 1 until lines.size) {
                if (lines[i] == FOOTER) {
                    closed = true
                    break
                }
                encoded.append(lines[i])
            }
            require(closed) { "missing the SSH signature footer" }
            return try {
                Base64.getDecoder().decode(encoded.toString())
            } catch (e: IllegalArgumentException) {
                throw IllegalArgumentException("the SSH signature is not base64", e)
            }
        }

        private fun ByteArrayOutputStream.writeSshBytes(value: ByteArray) {
            val len = value.size
            write((len ushr 24) and 0xFF)
            write((len ushr 16) and 0xFF)
            write((len ushr 8) and 0xFF)
            write(len and 0xFF)
            write(value)
        }
    }

    private class SshReader(private val data: ByteArray) {
        private var pos = 0

        fun take(length: Int): ByteArray {
            require(length >= 0 && pos <= data.size - length) { "truncated SSH signature" }
            val out = data.copyOfRange(pos, pos + length)
            pos += length
            return out
        }

        fun u32(): Long {
            val b = take(4)
            return ((b[0].toLong() and 0xFF) shl 24) or
                ((b[1].toLong() and 0xFF) shl 16) or
                ((b[2].toLong() and 0xFF) shl 8) or
                (b[3].toLong() and 0xFF)
        }

        fun bytes(): ByteArray {
            val len = u32()
            require(len <= data.size - pos) { "truncated SSH signature" }
            return take(len.toInt())
        }
    }
}

/**
 * Pure-Kotlin RFC 8032 §5.1.7 Ed25519 signature verification using [BigInteger] and SHA-512.
 * Works identically on Android API 26–36 and on the JVM without external crypto libraries.
 */
internal object Ed25519 {
    private val P: BigInteger = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.valueOf(19))
    private val L: BigInteger = BigInteger.ONE.shiftLeft(252)
        .add(BigInteger("27742317777372353535851937790883648493"))
    private val D: BigInteger = BigInteger.valueOf(-121665)
        .multiply(BigInteger.valueOf(121666).modInverse(P)).mod(P)
    private val TWO_D: BigInteger = D.shiftLeft(1).mod(P)
    private val P_MINUS_5_DIV_8: BigInteger = P.subtract(BigInteger.valueOf(5)).shiftRight(3)
    private val SQRT_MINUS_ONE: BigInteger = BigInteger.valueOf(2).modPow(P.subtract(BigInteger.ONE).shiftRight(2), P)

    private val BX = BigInteger("15112221349535400772501151409588531511454012693041857206046113283949847762202")
    private val BY = BigInteger.valueOf(4).multiply(BigInteger.valueOf(5).modInverse(P)).mod(P)
    private val BASE = Point(BX, BY, BigInteger.ONE, BX.multiply(BY).mod(P))
    private val IDENTITY = Point(BigInteger.ZERO, BigInteger.ONE, BigInteger.ONE, BigInteger.ZERO)

    private data class Point(val x: BigInteger, val y: BigInteger, val z: BigInteger, val t: BigInteger)

    fun verify(publicKey: ByteArray, message: ByteArray, signature: ByteArray): Boolean {
        if (publicKey.size != 32 || signature.size != 64) return false
        val a = decodePoint(publicKey) ?: return false
        val rBytes = signature.copyOfRange(0, 32)
        val sBytes = signature.copyOfRange(32, 64)
        val r = decodePoint(rBytes) ?: return false
        val s = littleEndianUnsigned(sBytes)
        if (s >= L) return false

        val digest = MessageDigest.getInstance("SHA-512").apply {
            update(rBytes)
            update(publicKey)
            update(message)
        }.digest()
        val k = littleEndianUnsigned(digest).mod(L)

        val left = scalarMul(BASE, s)
        val right = add(r, scalarMul(a, k))
        // RFC 8032 §5.1.7 cofactor-cleared verification: [8][S]B == [8](R + [k]A)
        return equalPoints(mulBy8(left), mulBy8(right))
    }

    private fun decodePoint(encoded: ByteArray): Point? {
        val copy = encoded.copyOf()
        val xSign = (copy[31].toInt() ushr 7) and 1
        copy[31] = (copy[31].toInt() and 0x7F).toByte()
        val y = littleEndianUnsigned(copy)
        if (y >= P) return null

        val y2 = y.multiply(y).mod(P)
        val u = y2.subtract(BigInteger.ONE).mod(P)
        val v = D.multiply(y2).add(BigInteger.ONE).mod(P)
        val v3 = v.multiply(v).mod(P).multiply(v).mod(P)
        val v7 = v3.multiply(v3).mod(P).multiply(v).mod(P)
        var x = u.multiply(v3).mod(P).multiply(u.multiply(v7).mod(P).modPow(P_MINUS_5_DIV_8, P)).mod(P)

        val check = v.multiply(x).mod(P).multiply(x).mod(P)
        when {
            check == u -> Unit
            check == P.subtract(u).mod(P) -> x = x.multiply(SQRT_MINUS_ONE).mod(P)
            else -> return null
        }
        if (x == BigInteger.ZERO && xSign == 1) return null
        val xBit = if (x.testBit(0)) 1 else 0
        if (xBit != xSign) x = P.subtract(x).mod(P)
        return Point(x, y, BigInteger.ONE, x.multiply(y).mod(P))
    }

    private fun add(p1: Point, p2: Point): Point {
        val a = p1.y.subtract(p1.x).multiply(p2.y.subtract(p2.x)).mod(P)
        val b = p1.y.add(p1.x).multiply(p2.y.add(p2.x)).mod(P)
        val c = p1.t.multiply(TWO_D).mod(P).multiply(p2.t).mod(P)
        val d = p1.z.shiftLeft(1).multiply(p2.z).mod(P)
        val e = b.subtract(a).mod(P)
        val f = d.subtract(c).mod(P)
        val g = d.add(c).mod(P)
        val h = b.add(a).mod(P)
        return Point(
            x = e.multiply(f).mod(P),
            y = g.multiply(h).mod(P),
            z = f.multiply(g).mod(P),
            t = e.multiply(h).mod(P),
        )
    }

    private fun scalarMul(point: Point, scalar: BigInteger): Point {
        var result = IDENTITY
        var addend = point
        var k = scalar
        while (k > BigInteger.ZERO) {
            if (k.testBit(0)) result = add(result, addend)
            addend = add(addend, addend)
            k = k.shiftRight(1)
        }
        return result
    }

    private fun mulBy8(point: Point): Point {
        val p2 = add(point, point)
        val p4 = add(p2, p2)
        return add(p4, p4)
    }

    private fun equalPoints(a: Point, b: Point): Boolean {
        val xEq = a.x.multiply(b.z).mod(P) == b.x.multiply(a.z).mod(P)
        val yEq = a.y.multiply(b.z).mod(P) == b.y.multiply(a.z).mod(P)
        return xEq && yEq
    }

    private fun littleEndianUnsigned(bytes: ByteArray): BigInteger {
        val be = ByteArray(bytes.size)
        for (i in bytes.indices) be[i] = bytes[bytes.size - 1 - i]
        return BigInteger(1, be)
    }
}

/**
 * Extracts readable release notes for [locale] from the GitHub release body produced by `release/notes/assemble.py`:
 * matching `<details><summary><b>…</b></summary>…</details>` for non-English languages, or the English section
 * before `<details>` / `## Translations` / `## Checksums`.
 */
object ReleaseNotes {
    private val languageHeadings = mapOf(
        "zh" to "简体中文",
        "ja" to "日本語",
        "es" to "Español",
        "fr" to "Français",
        "de" to "Deutsch",
    )

    fun extract(rawBody: String?, locale: Locale): String? {
        val body = rawBody?.replace("\r\n", "\n")?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val lang = locale.language.lowercase(Locale.ROOT)
        val localized = languageHeadings[lang]?.let { heading -> extractDetailsBlock(body, heading) }
        val selected = localized ?: extractEnglishSection(body)
        return cleanText(selected)
    }

    private fun extractDetailsBlock(body: String, heading: String): String? {
        val marker = "<summary><b>$heading</b></summary>"
        val start = body.indexOf(marker)
        if (start < 0) return null
        val after = start + marker.length
        val end = body.indexOf("</details>", after)
        if (end < 0) return null
        return body.substring(after, end)
    }

    private fun extractEnglishSection(body: String): String {
        val cutAt = listOf(
            body.indexOf("\n---\n\n## Translations"),
            body.indexOf("<details"),
            body.indexOf("\n---\n\n## Checksums"),
        ).filter { it >= 0 }.minOrNull()
        val section = if (cutAt != null) body.substring(0, cutAt) else body
        // Drop the leading translation-pointer blockquote (`> ...`) if present.
        val lines = section.lines().dropWhile { it.trim().isEmpty() || it.trimStart().startsWith(">") }
        return lines.joinToString("\n")
    }

    private fun cleanText(text: String): String? {
        val folded = mutableListOf<String>()
        for (raw in text.lines()) {
            val line = raw.trimEnd()
            if (line.isBlank() && (folded.isEmpty() || folded.last().isEmpty())) continue
            folded.add(if (line.isBlank()) "" else line)
        }
        return folded.joinToString("\n").trim().takeIf { it.isNotEmpty() }
    }
}

/** Extracts the tag name from a GitHub `/releases/latest` `Location` header (e.g. `.../releases/tag/desktop-v2.2.0`). */
object ReleaseRedirect {
    fun tagFromLocation(location: String): String? {
        val marker = "/releases/tag/"
        val index = location.lastIndexOf(marker)
        if (index < 0) return null
        val raw = location.substring(index + marker.length)
            .substringBefore('?')
            .substringBefore('#')
            .trimEnd('/')
        if (raw.isEmpty()) return null
        return percentDecode(raw)
    }

    fun percentDecode(value: String): String {
        val bytes = value.toByteArray(StandardCharsets.UTF_8)
        val out = ByteArrayOutputStream(bytes.size)
        var i = 0
        while (i < bytes.size) {
            if (bytes[i] == '%'.code.toByte() && i + 2 < bytes.size) {
                val hi = Character.digit(bytes[i + 1].toInt().toChar(), 16)
                val lo = Character.digit(bytes[i + 2].toInt().toChar(), 16)
                if (hi >= 0 && lo >= 0) {
                    out.write((hi shl 4) or lo)
                    i += 3
                    continue
                }
            }
            out.write(bytes[i].toInt())
            i++
        }
        return String(out.toByteArray(), StandardCharsets.UTF_8)
    }
}
