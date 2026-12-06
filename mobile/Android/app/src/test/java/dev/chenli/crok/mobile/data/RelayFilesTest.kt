package dev.chenli.crok.mobile.data

import android.graphics.Bitmap
import android.graphics.Color
import androidx.test.core.app.ApplicationProvider
import dev.chenli.crok.mobile.logic.FileRef
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The relay's photos and files on this phone: what signing out leaves behind, and two views asking for one file. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class RelayFilesTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()

    private fun cached(path: String, write: (File) -> Unit = { it.writeText("x") }): File =
        File(context.cacheDir, path).also { file ->
            file.parentFile!!.mkdirs()
            write(file)
        }

    @Test
    fun signingOutTakesTheAccountsPhotosAndFilesOffThePhone() {
        val picture = cached("relay-files/picture") { file ->
            val bitmap = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        val files = listOf(
            picture,
            cached("relay-files/kg2abc"),
            cached("outbox/4f0c/photo-1.jpg"),
            cached("outbox/4f0c/thumb.jpg"),
            cached("camera/capture-1.jpg"),
            cached("shared/1234/report.pdf"),
        )
        val other = cached("picks/keep.txt")
        // A picture a bubble showed stays decoded in memory.
        val ref = FileRef("https://relay.example/picture", "picture")
        assertNotNull(RelayFiles.bitmapNow(context, ref, 64))
        assertNotNull(RelayFiles.bitmapInMemory(ref, 64))

        RelayFiles.clear(context)

        assertEquals("nothing of the account stays", emptyList<File>(), files.filter { it.exists() })
        assertNull(RelayFiles.bitmapInMemory(ref, 64))
        assertTrue("only the account's folders go", other.exists())
        // The cache works again for the next sign-in.
        RelayFiles.store(context, "kg2next", other)
        assertNotNull(RelayFiles.cached(context, "kg2next"))
    }

    /** A relay that sends [body] slowly enough for two downloads to overlap, and counts the requests. */
    private class SlowRelay(private val body: ByteArray) : AutoCloseable {
        val requests = AtomicInteger()
        private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
        val url: String get() = "http://127.0.0.1:${server.localPort}/file"

        init {
            thread(isDaemon = true) {
                while (true) {
                    val socket = try {
                        server.accept()
                    } catch (e: IOException) {
                        break
                    }
                    thread(isDaemon = true) {
                        runCatching {
                            socket.use {
                                // The request ends at its first empty line.
                                it.getInputStream().bufferedReader().lineSequence().takeWhile { line -> line.isNotEmpty() }.count()
                                requests.incrementAndGet()
                                val out = it.getOutputStream()
                                out.write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
                                var sent = 0
                                while (sent < body.size) {
                                    val count = minOf(20_000, body.size - sent)
                                    out.write(body, sent, count)
                                    out.flush()
                                    sent += count
                                    Thread.sleep(30)
                                }
                            }
                        }
                    }
                }
            }
        }

        override fun close() = server.close()
    }

    @Test
    fun aFileAskedForTwiceAtOnceIsDownloadedOnceAndWhole() {
        val body = ByteArray(300_000) { (it % 251).toByte() }
        SlowRelay(body).use { relay ->
            val ref = FileRef(relay.url, "kg2slow")
            // A thumbnail in the transcript and the same picture opened: the second asks while the first still downloads.
            val results = runBlocking {
                listOf(
                    async(Dispatchers.IO) { RelayFiles.fetch(context, ref) },
                    async(Dispatchers.IO) {
                        delay(100)
                        RelayFiles.fetch(context, ref)
                    },
                ).awaitAll()
            }
            for (file in results) {
                assertNotNull("each caller gets the file", file)
                assertArrayEquals(body, file!!.readBytes())
            }
            assertEquals("one download", 1, relay.requests.get())
            assertFalse(File(RelayFiles.cacheDir(context), "kg2slow.part").exists())
        }
    }
}
