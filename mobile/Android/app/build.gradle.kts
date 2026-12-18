plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.roborazzi)
}

/**
 * The relay each build signs in to; nobody types its address. Debug builds use the development
 * relay and release builds the production one, both read from relay/environments/<env>.env (its CONVEX_URL line).
 * `-PcrokRelayEnv=prod|dev` picks one environment for both build types (mobile/scripts/build-apps.sh passes it).
 */
val relayEnvironments = rootProject.layout.projectDirectory.dir("../../relay/environments")

fun environmentRelayUrl(env: String): String {
    val regular = relayEnvironments.file("$env.env")
    val file = regular.asFile
    // Read through the providers API, so the configuration cache notices when the file changes.
    val text = providers.fileContents(regular).asText.orNull
    require(text != null) { "No relay environment \"$env\": ${file.path} is missing" }
    val url = text.lines()
        .map { it.trim() }
        .firstOrNull { it.startsWith("CONVEX_URL=") }
        ?.removePrefix("CONVEX_URL=")?.trim()?.trimEnd('/')
    require(!url.isNullOrEmpty()) { "${file.path} has no CONVEX_URL line" }
    return url
}

val relayEnvOverride: String? = providers.gradleProperty("crokRelayEnv").orNull?.trim()?.takeIf { it.isNotEmpty() }
require(relayEnvOverride == null || relayEnvOverride in setOf("prod", "dev")) {
    "crokRelayEnv must be prod or dev, not \"$relayEnvOverride\""
}

/**
 * For development only: `-PcrokRelayUrl=http://10.0.2.2:3210` (the emulator's alias for the host's `npx convex dev`) or
 * another deployment. It wins over the environment for both build types.
 */
val relayUrlOverride: String? = providers.gradleProperty("crokRelayUrl").orNull?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() }

/** The relay a build type signs in to: `-PcrokRelayUrl`, else `-PcrokRelayEnv`, else the build type's environment. */
fun relayUrlFor(defaultEnv: String): String {
    val url = relayUrlOverride ?: environmentRelayUrl(relayEnvOverride ?: defaultEnv)
    require(Regex("^https?://[^\\s/]+(:\\d+)?$").matches(url)) {
        "The relay must be a deployment URL such as https://<deployment>.convex.cloud, not \"$url\""
    }
    return url
}

fun quoted(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\""

/**
 * The public keys that sign `SHA256SUMS.txt` on GitHub Releases (`release/crok-release.pub`, shared with
 * `crok upgrade` and Crok Desktop), read through the providers API for configuration-cache safety.
 */
val releasePublicKeys: String = run {
    val regular = rootProject.layout.projectDirectory.file("../../release/crok-release.pub")
    val text = providers.fileContents(regular).asText.orNull
    require(!text.isNullOrBlank()) { "Missing release signing key at ${regular.asFile.path}" }
    text.replace("\r\n", "\n").trim()
}

/**
 * The app's version: the repository's VERSION, the release number crok, Crok Desktop, the web app and the iOS app
 * carry too, so every build says which release it is, an Android Studio build included. The version code is made
 * from it (major, then minor and patch as two digits each: 2.2.2 is 20202), so a newer release installs over an
 * older one. `-PcrokVersionName` and `-PcrokVersionCode` override them (mobile/scripts/build-apps.sh passes the same
 * two, read from the same file).
 */
val repositoryVersion: String = run {
    val regular = rootProject.layout.projectDirectory.file("../../VERSION")
    val text = providers.fileContents(regular).asText.orNull?.trim()
    require(!text.isNullOrEmpty()) { "Missing the release version at ${regular.asFile.path}" }
    text
}

fun versionCodeOf(version: String): Int {
    val parts = Regex("^(\\d+)\\.(\\d{1,2})\\.(\\d{1,2})$").matchEntire(version)?.groupValues?.drop(1)?.map { it.toInt() }
    require(parts != null) { "VERSION says \"$version\"; the app needs MAJOR.MINOR.PATCH with minor and patch below 100" }
    return parts[0] * 10000 + parts[1] * 100 + parts[2]
}

val appVersionName: String = providers.gradleProperty("crokVersionName").orNull?.trim()?.takeIf { it.isNotEmpty() }
    ?: repositoryVersion
val appVersionCode: Int = providers.gradleProperty("crokVersionCode").orNull?.trim()?.takeIf { it.isNotEmpty() }?.toInt()
    ?: versionCodeOf(repositoryVersion)

/**
 * The key release APKs are signed with: the keystore `CROK_ANDROID_KEYSTORE` names (PKCS12 or JKS), its password
 * `CROK_ANDROID_KEYSTORE_PASSWORD` and the key `CROK_ANDROID_KEY_ALIAS` (`CROK_ANDROID_KEY_PASSWORD`, else the
 * keystore's password). The release workflow (.github/workflows/release.yml) always passes one, so each published APK
 * installs over the one before. Without it, release builds are signed with the debug key, so `assembleRelease` still
 * makes an installable APK.
 */
fun environment(name: String): String? = providers.environmentVariable(name).orNull?.takeIf { it.isNotEmpty() }
val releaseKeystore: String? = environment("CROK_ANDROID_KEYSTORE")

android {
    namespace = "dev.chenli.crok.mobile"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.chenli.crok.mobile"
        minSdk = 26
        targetSdk = 36
        // The repository's VERSION and a code made from it (appVersionName above).
        versionCode = appVersionCode
        versionName = appVersionName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "UPDATE_REPO_URL", quoted("https://github.com/CharryLee0426/crok-build"))
        buildConfigField("String", "RELEASE_PUBLIC_KEY", quoted(releasePublicKeys))
    }

    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                val keystorePassword = environment("CROK_ANDROID_KEYSTORE_PASSWORD")
                val alias = environment("CROK_ANDROID_KEY_ALIAS")
                require(keystorePassword != null && alias != null) {
                    "CROK_ANDROID_KEYSTORE is set, so CROK_ANDROID_KEYSTORE_PASSWORD and CROK_ANDROID_KEY_ALIAS must be too"
                }
                storeFile = file(releaseKeystore)
                storePassword = keystorePassword
                keyAlias = alias
                keyPassword = environment("CROK_ANDROID_KEY_PASSWORD") ?: keystorePassword
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "RELAY_URL", quoted(relayUrlFor("dev")))
            buildConfigField("boolean", "DEMO_ALLOWED", "true")
            // The o11y tab, the relay owner's Grafana stack on the phone (mobile/DESIGN.md "o11y"): dev builds only.
            buildConfigField("boolean", "O11Y_TAB", "true")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            buildConfigField("String", "RELAY_URL", quoted(relayUrlFor("prod")))
            buildConfigField("boolean", "DEMO_ALLOWED", "false")
            buildConfigField("boolean", "O11Y_TAB", "false")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all { test ->
                test.maxHeapSize = "2g"
                // Robolectric reaches into FileDescriptor internals, closed by default on JDK 17+.
                test.jvmArgs(
                    "--add-exports=java.base/jdk.internal.access=ALL-UNNAMED",
                    "--add-opens=java.base/java.io=ALL-UNNAMED",
                    "--add-opens=java.base/java.lang=ALL-UNNAMED",
                )
                // The relay integration test runs only when asked: CROK_RELAY_IT=1 ./gradlew :app:testDebugUnitTest
                test.environment("CROK_RELAY_IT", providers.environmentVariable("CROK_RELAY_IT").orElse("").get())
                test.environment("CROK_NPX", providers.environmentVariable("CROK_NPX").orElse("").get())
                test.systemProperty("crok.relayDir", rootProject.layout.projectDirectory.dir("../../relay").asFile.canonicalPath)
                test.systemProperty("crok.relayUrl", providers.environmentVariable("CROK_RELAY_URL").orElse("http://127.0.0.1:3210").get())
            }
        }
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/LICENSE*", "/META-INF/NOTICE*")
    }

    lint {
        abortOnError = true
        checkDependencies = false
        // Version-bump nags are not actionable in a build that pins versions in the catalog on purpose.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
        // The Convex and JNA AARs use the `@aar` notation, which a version catalog entry cannot express.
        disable += "UseTomlInstead"
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        freeCompilerArgs.addAll("-opt-in=androidx.compose.material3.ExperimentalMaterial3Api")
    }
}


dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.browser)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.extended)
    implementation(libs.gms.code.scanner)
    implementation(libs.backdrop)
    implementation(libs.kyant.shapes)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.commonmark)
    implementation(libs.commonmark.gfm.tables)
    implementation(libs.commonmark.gfm.strikethrough)
    implementation(libs.commonmark.task.list.items)
    implementation(libs.commonmark.autolink)
    implementation(libs.jlatexmath.android)

    // Convex: the AAR with its own dependencies, and the JNA build that supports 16 KB memory pages.
    implementation("dev.convex:android-convexmobile:${libs.versions.convex.get()}@aar") { isTransitive = true }
    implementation("net.java.dev.jna:jna:${libs.versions.jna.get()}@aar")

    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    testImplementation(libs.roborazzi.junit.rule)
}
