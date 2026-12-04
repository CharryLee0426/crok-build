package dev.chenli.crok.mobile.ui.common

import androidx.test.core.app.ApplicationProvider
import dev.chenli.crok.mobile.R
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What a failure message says after its colon: the error's own words, or the app's "unknown error", in its language. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ErrorWordsTest {
    private val resources get() = ApplicationProvider.getApplicationContext<android.content.Context>().resources

    @Test
    fun theErrorsOwnWordsPassThrough() {
        assertEquals("update crok there", resources.errorWords("update crok there"))
    }

    @Test
    fun anErrorWithoutWordsIsAnUnknownError() {
        assertEquals("unknown error", resources.errorWords(null))
        assertEquals("unknown error", resources.errorWords(""))
        assertEquals("unknown error", resources.errorWords("  "))
        assertEquals("Couldn’t update the session: unknown error", resources.getString(R.string.sessions_action_failed, resources.errorWords("")))
    }

    @Test
    @Config(qualifiers = "zh-rCN")
    fun inChinese() {
        assertEquals("未知错误", resources.errorWords(null))
        assertEquals("MacBook Pro 未及时响应。", resources.getString(R.string.info_refresh_timed_out, "MacBook Pro"))
    }

    @Test
    @Config(qualifiers = "ja")
    fun inJapanese() = assertEquals("不明なエラー", resources.errorWords(null))

    @Test
    @Config(qualifiers = "es")
    fun inSpanish() = assertEquals("error desconocido", resources.errorWords(null))

    @Test
    @Config(qualifiers = "fr")
    fun inFrench() = assertEquals("erreur inconnue", resources.errorWords(null))

    @Test
    @Config(qualifiers = "de")
    fun inGerman() = assertEquals("unbekannter Fehler", resources.errorWords(null))
}
