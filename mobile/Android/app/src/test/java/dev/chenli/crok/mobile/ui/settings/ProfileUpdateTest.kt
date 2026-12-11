package dev.chenli.crok.mobile.ui.settings

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.chenli.crok.mobile.data.LatestRelease
import dev.chenli.crok.mobile.data.ReleaseApk
import dev.chenli.crok.mobile.data.UpdateErrorKind
import dev.chenli.crok.mobile.data.UpdatePhase
import dev.chenli.crok.mobile.logic.AppVersion
import dev.chenli.crok.mobile.ui.AccountInfo
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ProfileUpdateTest {
    @get:Rule
    val compose = createComposeRule()

    private val sampleRelease = LatestRelease(
        tag = "desktop-v2.3.0",
        version = AppVersion(2, 3, 0),
        pageUrl = "https://github.com/CharryLee0426/crok-build/releases/tag/desktop-v2.3.0",
        apk = ReleaseApk("Crok-Android-2.3.0.apk", "https://github.com/CharryLee0426/crok-build/releases/download/desktop-v2.3.0/Crok-Android-2.3.0.apk", "a".repeat(64)),
        notes = "## Highlights\n\n- In-app Android updates.",
    )

    @Test
    fun profileBottomCheckForUpdatesButtonTriggersAction() {
        var clicked = false
        compose.setContent {
            CrokTheme(dark = false) {
                ProfileContent(
                    state = ProfileUiState(
                        account = AccountInfo("Chen Li", "chen@example.com", null),
                        version = "2.2.0 (20200)",
                        update = UpdatePhase.Available(sampleRelease, "2.2.0"),
                    ),
                    actions = ProfileActions(onCheckForUpdates = { clicked = true }),
                )
            }
        }
        compose.onNodeWithTag("profile-check-updates").performScrollTo().assertIsDisplayed().performClick()
        assertTrue(clicked)
        compose.onNodeWithText("2.3.0").assertIsDisplayed()
    }

    @Test
    fun updateSheetAvailableShowsNotesAndStartsDownload() {
        var downloaded = false
        var openedUrl: String? = null
        compose.setContent {
            CrokTheme(dark = false) {
                AppUpdateSheetContent(
                    phase = UpdatePhase.Available(sampleRelease, "2.2.0"),
                    currentVersion = "2.2.0",
                    onDownload = { downloaded = true },
                    onOpenUrl = { openedUrl = it },
                )
            }
        }
        compose.onNodeWithText("Crok 2.3.0 is available").assertIsDisplayed()
        compose.onNodeWithText("Crok-Android-2.3.0.apk").assertIsDisplayed()
        compose.onNodeWithTag("update-notes-link").performClick()
        assertEquals(sampleRelease.pageUrl, openedUrl)
        compose.onNodeWithTag("update-download").performClick()
        assertTrue(downloaded)
    }

    @Test
    fun updateSheetDownloadingAndCancel() {
        var cancelled = false
        compose.setContent {
            CrokTheme(dark = false) {
                AppUpdateSheetContent(
                    phase = UpdatePhase.Downloading(sampleRelease, downloadedBytes = 5_000_000L, totalBytes = 20_000_000L),
                    currentVersion = "2.2.0",
                    onCancelDownload = { cancelled = true },
                )
            }
        }
        compose.onNodeWithText("Downloading Crok 2.3.0…").assertIsDisplayed()
        compose.onNodeWithTag("update-cancel").performClick()
        assertTrue(cancelled)
    }

    @Test
    fun updateSheetReadyToInstallAndPermissionPrompt() {
        var installedFile: File? = null
        val apk = File("/tmp/Crok-Android-2.3.0.apk")
        compose.setContent {
            CrokTheme(dark = false) {
                AppUpdateSheetContent(
                    phase = UpdatePhase.ReadyToInstall(sampleRelease, apk),
                    currentVersion = "2.2.0",
                    needsInstallPermission = true,
                    onInstall = { installedFile = it },
                )
            }
        }
        compose.onNodeWithText("Crok 2.3.0 is ready to install").assertIsDisplayed()
        compose.onNodeWithText("Allow & install").assertIsDisplayed()
        compose.onNodeWithTag("update-install").performClick()
        assertEquals(apk, installedFile)
    }

    @Test
    fun updateSheetFailedRetries() {
        var retried = false
        compose.setContent {
            CrokTheme(dark = false) {
                AppUpdateSheetContent(
                    phase = UpdatePhase.Failed(UpdateErrorKind.Network, "timeout"),
                    currentVersion = "2.2.0",
                    onCheckAgain = { retried = true },
                )
            }
        }
        compose.onNodeWithTag("update-retry").performClick()
        assertTrue(retried)
    }
}
