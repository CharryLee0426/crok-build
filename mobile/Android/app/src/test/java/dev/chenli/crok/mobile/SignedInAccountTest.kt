package dev.chenli.crok.mobile

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.test.core.app.ApplicationProvider
import dev.chenli.crok.mobile.auth.AuthState
import dev.chenli.crok.mobile.data.RelayFiles
import dev.chenli.crok.mobile.ui.CrokRoot
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Signing out ends everything of the account on the phone: its screens' view models (they live in the sign-in's own
 * store, not the activity's, which lasts until the app is closed) and its photos and files. The real [AppViewModel] and
 * [CrokRoot], signed in to the demo.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-normal-long-notround-any-420dpi-keyshidden-nonav")
class SignedInAccountTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val application = ApplicationProvider.getApplicationContext<CrokApplication>()

    /** Stands in for the activity's store, which holds the app's view model. */
    private val activityStore = ViewModelStore()
    private val app: AppViewModel by lazy { ViewModelProvider(activityStore, AppViewModel.factory(application.graph))[AppViewModel::class.java] }

    /** A screen's view model. */
    class Screen : ViewModel() {
        var cleared = false

        override fun onCleared() {
            cleared = true
        }
    }

    private fun screenOf(account: SignedInAccount): Screen =
        ViewModelProvider(account.viewModelStore, viewModelFactory { initializer { Screen() } })[Screen::class.java]

    @After
    fun tearDown() {
        activityStore.clear()
    }

    @Test
    fun aSignInsScreensEndWhenItIsSignedOut() {
        assertEquals(AuthState.SignedOut(), app.authState.value)
        assertNull(app.account.value)
        app.enterDemo()
        val first = app.account.value!!
        val screen = screenOf(first)
        assertFalse(screen.cleared)

        app.signOut()
        assertNull(app.account.value)
        assertTrue("the screen's view model ended with the sign-in", screen.cleared)

        // The next sign-in starts with a store, and a number, of its own.
        app.enterDemo()
        val second = app.account.value!!
        assertNotSame(first.viewModelStore, second.viewModelStore)
        assertEquals(first.number + 1, second.number)
        val again = screenOf(second)
        assertNotSame(screen, again)

        // Closing the app ends the sign-in's screens too.
        activityStore.clear()
        assertTrue(again.cleared)
    }

    @Test
    @Suppress("RestrictedApi") // ViewModelStore.keys(): what the stores hold
    fun theSignedInScreensKeepTheirViewModelsInTheSignInsStore() {
        app.enterDemo()
        compose.setContent { CrokRoot(app, MutableStateFlow(null)) }
        compose.waitForIdle()
        compose.onNodeWithTag("tab-sessions").assertExists()
        val first = app.account.value!!
        assertTrue("the navigation host keeps its screens' view models here", first.viewModelStore.keys().isNotEmpty())
        assertEquals("and none in the activity's store", emptyList<String>(), compose.activity.viewModelStore.keys().filter { "Nav" in it })

        compose.runOnUiThread { app.signOut() }
        compose.waitForIdle()
        assertTrue(first.viewModelStore.keys().isEmpty())
        compose.onNodeWithTag("tab-sessions").assertDoesNotExist()

        // A second sign-in in the same run of the app: new screens, in its own store.
        compose.runOnUiThread { app.enterDemo() }
        compose.waitForIdle()
        compose.onNodeWithTag("tab-sessions").assertExists()
        assertTrue(app.account.value!!.viewModelStore.keys().isNotEmpty())
        assertTrue(first.viewModelStore.keys().isEmpty())
    }

    @Test
    fun signingOutTakesTheAccountsFilesOffThePhone() {
        app.enterDemo()
        val files = listOf("relay-files/kg2abc", "outbox/4f0c/photo-1.jpg", "${RelayFiles.CAMERA_DIR}/capture-1.jpg", "${RelayFiles.SHARED_DIR}/1/report.pdf")
            .map { path -> File(application.cacheDir, path).apply { parentFile!!.mkdirs(); writeText("x") } }
        app.signOut()
        // The folders are deleted off the main thread.
        val deadline = System.currentTimeMillis() + 10_000
        while (files.any { it.exists() } && System.currentTimeMillis() < deadline) Thread.sleep(20)
        assertEquals(emptyList<File>(), files.filter { it.exists() })
    }
}
