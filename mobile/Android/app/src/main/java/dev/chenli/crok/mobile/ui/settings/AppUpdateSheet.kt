package dev.chenli.crok.mobile.ui.settings

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chenli.crok.mobile.BuildConfig
import dev.chenli.crok.mobile.R
import dev.chenli.crok.mobile.data.AppUpdateController
import dev.chenli.crok.mobile.data.RelayFiles
import dev.chenli.crok.mobile.data.UpdateErrorKind
import dev.chenli.crok.mobile.data.UpdatePhase
import dev.chenli.crok.mobile.logic.ReleaseNotes
import dev.chenli.crok.mobile.ui.common.CrokIcons
import dev.chenli.crok.mobile.ui.common.IconBadge
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import java.io.File
import java.util.Locale

/** Hands a verified update APK to Android's package installer via FileProvider. */
object ApkInstaller {
    private const val APK_MIME = "application/vnd.android.package-archive"

    fun canInstall(context: Context): Boolean = context.packageManager.canRequestPackageInstalls()

    fun unknownSourcesIntent(context: Context): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.fromParts("package", context.packageName, null))

    fun installIntent(context: Context, apkFile: File): Intent {
        val uri = FileProvider.getUriForFile(context, RelayFiles.authority(context), apkFile)
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, APK_MIME)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
}

/**
 * Bottom sheet for Profile › Check for updates: checks GitHub Releases, shows release notes,
 * downloads & verifies the APK, handles Android's "Install unknown apps" permission, and opens the installer.
 */
@Composable
fun AppUpdateSheet(
    updater: AppUpdateController,
    onOpenUrl: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val phase by updater.phase.collectAsStateWithLifecycle()
    var pendingInstallFile by remember { mutableStateOf<File?>(null) }
    var needsInstallPermission by remember { mutableStateOf(false) }
    var installError by remember { mutableStateOf<String?>(null) }

    fun launchInstaller(apkFile: File) {
        installError = null
        runCatching { context.startActivity(ApkInstaller.installIntent(context, apkFile)) }
            .onFailure { installError = it.message ?: "" }
    }

    val unknownSourcesLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val file = pendingInstallFile
        if (ApkInstaller.canInstall(context)) {
            needsInstallPermission = false
            if (file != null && file.isFile) {
                pendingInstallFile = null
                launchInstaller(file)
            }
        } else {
            needsInstallPermission = true
        }
    }

    fun requestInstall(apkFile: File) {
        installError = null
        if (!ApkInstaller.canInstall(context)) {
            pendingInstallFile = apkFile
            needsInstallPermission = true
            runCatching { unknownSourcesLauncher.launch(ApkInstaller.unknownSourcesIntent(context)) }
                .onFailure { installError = it.message ?: "" }
        } else {
            needsInstallPermission = false
            launchInstaller(apkFile)
        }
    }

    // Automatically start checking when opened from a non-active, non-ready state.
    LaunchedEffect(Unit) {
        val current = updater.phase.value
        if (current is UpdatePhase.Idle || current is UpdatePhase.UpToDate || current is UpdatePhase.Failed) {
            updater.check()
        }
    }

    // Launch the installer as soon as a download finishes and passes SHA-256 verification.
    LaunchedEffect(updater) {
        updater.installTrigger.collect { file ->
            requestInstall(file)
        }
    }

    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = CrokTheme.colors.sheet,
    ) {
        AppUpdateSheetContent(
            phase = phase,
            currentVersion = updater.currentVersionName,
            needsInstallPermission = needsInstallPermission,
            installError = installError,
            onCheckAgain = {
                installError = null
                updater.check()
            },
            onDownload = {
                installError = null
                updater.download()
            },
            onCancelDownload = updater::cancelDownload,
            onInstall = { file -> requestInstall(file) },
            onOpenUrl = onOpenUrl,
            onDismiss = onDismiss,
        )
    }
}

@Composable
fun AppUpdateSheetContent(
    phase: UpdatePhase,
    currentVersion: String,
    needsInstallPermission: Boolean = false,
    installError: String? = null,
    onCheckAgain: () -> Unit = {},
    onDownload: () -> Unit = {},
    onCancelDownload: () -> Unit = {},
    onInstall: (File) -> Unit = {},
    onOpenUrl: (String) -> Unit = {},
    onDismiss: () -> Unit = {},
) {
    val colors = CrokTheme.colors
    val context = LocalContext.current
    val locale = LocalConfiguration.current.locales[0] ?: Locale.ROOT
    val latestPageUrl = "${BuildConfig.UPDATE_REPO_URL.trimEnd('/')}/releases/latest"

    Column(
        Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp)
            .padding(bottom = 24.dp)
            .testTag("update-sheet"),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            val (icon, tint) = when (phase) {
                is UpdatePhase.UpToDate -> CrokIcons.CheckCircle to colors.online
                is UpdatePhase.Failed -> CrokIcons.Warning to colors.warning
                is UpdatePhase.Available, is UpdatePhase.Downloading, is UpdatePhase.Verifying, is UpdatePhase.ReadyToInstall ->
                    CrokIcons.Download to colors.accent
                UpdatePhase.Idle, UpdatePhase.Checking -> CrokIcons.SystemUpdate to colors.accent
            }
            IconBadge(icon = icon, tint = tint, size = 40.dp)
            Column(Modifier.weight(1f)) {
                Text(
                    stringResource(R.string.update_title),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.textPrimary,
                )
                Text(
                    stringResource(R.string.update_current_version, currentVersion),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        when (phase) {
            UpdatePhase.Idle, UpdatePhase.Checking -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.padding(vertical = 8.dp),
                ) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        strokeWidth = 2.dp,
                        color = colors.accent,
                    )
                    Text(
                        stringResource(R.string.update_checking),
                        style = MaterialTheme.typography.bodyLarge,
                        color = colors.textPrimary,
                    )
                }
                Spacer(Modifier.height(16.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_done)) }
                }
            }

            is UpdatePhase.UpToDate -> {
                Text(
                    stringResource(R.string.update_up_to_date, phase.currentVersion),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(20.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.End),
                ) {
                    OutlinedButton(onClick = onCheckAgain, modifier = Modifier.testTag("update-check-again")) {
                        Text(stringResource(R.string.update_check_again))
                    }
                    Button(
                        onClick = onDismiss,
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                    ) {
                        Text(stringResource(R.string.action_done))
                    }
                }
            }

            is UpdatePhase.Available -> {
                val release = phase.release
                val versionText = release.version.toString()
                Text(
                    stringResource(R.string.update_available, versionText),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(4.dp))
                if (release.apk != null) {
                    Text(
                        stringResource(R.string.update_verify_note),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        release.apk.name,
                        style = CrokTheme.codeStyle,
                        fontSize = 12.sp,
                        color = colors.textSecondary,
                    )
                } else {
                    Text(
                        stringResource(R.string.update_no_apk),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                }

                val notes = remember(release.notes, locale) { ReleaseNotes.extract(release.notes, locale) }
                if (notes != null) {
                    Spacer(Modifier.height(12.dp))
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(max = 200.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.card)
                            .verticalScroll(rememberScrollState())
                            .padding(12.dp),
                    ) {
                        Text(
                            notes,
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textPrimary,
                        )
                    }
                }

                Spacer(Modifier.height(20.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.End),
                ) {
                    OutlinedButton(onClick = { onOpenUrl(release.pageUrl) }, modifier = Modifier.testTag("update-notes-link")) {
                        Text(stringResource(R.string.update_release_notes))
                    }
                    if (release.apk != null) {
                        Button(
                            onClick = onDownload,
                            colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                            modifier = Modifier.testTag("update-download"),
                        ) {
                            Text(stringResource(R.string.update_download_and_install))
                        }
                    } else {
                        Button(
                            onClick = { onOpenUrl(release.pageUrl) },
                            colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                        ) {
                            Text(stringResource(R.string.update_open_github))
                        }
                    }
                }
            }

            is UpdatePhase.Downloading -> {
                Text(
                    stringResource(R.string.update_downloading, phase.release.version.toString()),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(12.dp))
                val total = phase.totalBytes
                if (total != null && total > 0L) {
                    val progress = (phase.downloadedBytes.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                    LinearProgressIndicator(
                        progress = { progress },
                        modifier = Modifier.fillMaxWidth(),
                        color = colors.accent,
                        trackColor = colors.divider,
                        strokeCap = StrokeCap.Round,
                    )
                    Spacer(Modifier.height(6.dp))
                    val doneText = Formatter.formatShortFileSize(context, phase.downloadedBytes)
                    val totalText = Formatter.formatShortFileSize(context, total)
                    val pct = (progress * 100).toInt()
                    Text(
                        "$doneText / $totalText ($pct%)",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                    )
                } else {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                        color = colors.accent,
                        trackColor = colors.divider,
                        strokeCap = StrokeCap.Round,
                    )
                    if (phase.downloadedBytes > 0L) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            Formatter.formatShortFileSize(context, phase.downloadedBytes),
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                        )
                    }
                }
                Spacer(Modifier.height(16.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    OutlinedButton(onClick = onCancelDownload, modifier = Modifier.testTag("update-cancel")) {
                        Text(stringResource(R.string.action_cancel))
                    }
                }
            }

            is UpdatePhase.Verifying -> {
                Text(
                    stringResource(R.string.update_verifying),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(12.dp))
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth(),
                    color = colors.accent,
                    trackColor = colors.divider,
                    strokeCap = StrokeCap.Round,
                )
                Spacer(Modifier.height(16.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    OutlinedButton(onClick = onCancelDownload, modifier = Modifier.testTag("update-cancel")) {
                        Text(stringResource(R.string.action_cancel))
                    }
                }
            }

            is UpdatePhase.ReadyToInstall -> {
                Text(
                    stringResource(R.string.update_ready, phase.release.version.toString()),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    stringResource(
                        if (needsInstallPermission) R.string.update_permission_note else R.string.update_ready_note,
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                )
                if (installError != null) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        stringResource(R.string.update_install_failed),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.danger,
                    )
                }
                Spacer(Modifier.height(20.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.End),
                ) {
                    TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_done)) }
                    Button(
                        onClick = { onInstall(phase.apkFile) },
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                        modifier = Modifier.testTag("update-install"),
                    ) {
                        Text(
                            stringResource(
                                if (needsInstallPermission) R.string.update_allow_and_install else R.string.update_install,
                            ),
                        )
                    }
                }
            }

            is UpdatePhase.Failed -> {
                Text(
                    stringResource(R.string.update_failed_title),
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.textPrimary,
                )
                Spacer(Modifier.height(6.dp))
                val baseReason = when (phase.kind) {
                    UpdateErrorKind.Network -> stringResource(R.string.update_error_network)
                    UpdateErrorKind.NoRelease -> stringResource(R.string.update_error_no_release)
                    UpdateErrorKind.VerificationFailed -> stringResource(R.string.update_error_verification)
                    UpdateErrorKind.DownloadFailed -> stringResource(R.string.update_error_download)
                    UpdateErrorKind.Unknown -> phase.detail?.takeIf { it.isNotBlank() } ?: stringResource(R.string.error_unknown)
                }
                Text(baseReason, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
                if (phase.kind != UpdateErrorKind.Unknown && !phase.detail.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(phase.detail, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
                Spacer(Modifier.height(20.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.End),
                ) {
                    OutlinedButton(onClick = { onOpenUrl(phase.release?.pageUrl ?: latestPageUrl) }) {
                        Text(stringResource(R.string.update_open_github))
                    }
                    Button(
                        onClick = if (phase.release?.apk != null) onDownload else onCheckAgain,
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
                        modifier = Modifier.testTag("update-retry"),
                    ) {
                        Text(stringResource(R.string.action_retry))
                    }
                }
            }
        }
    }
}
