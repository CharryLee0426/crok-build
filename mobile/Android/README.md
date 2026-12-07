# Crok for Android

## Build

```sh
./gradlew :app:assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:assembleRelease        # minified; signed with the debug key unless CROK_ANDROID_KEYSTORE is set
```

Versions live in `gradle/libs.versions.toml`. Newer AndroidX releases (Compose 1.12, Navigation 2.10, Core 1.19,
Lifecycle 2.11) require compileSdk 37, so they are held back on purpose.

## The relay

The relay's web app must have `CROK_WEB_URL` set so `deviceAuth:start` returns an approval link; without it the
Waiting screen tells the person to enter the code on the web app by hand.

## Sign-in

Access tokens come from `deviceAuth:refresh` over the HTTP API, never through the WebSocket client: on every
`loginFromCache` (the Convex client's reconnect) and ahead of expiry. A `REVOKED` answer anywhere signs the phone out
and returns to Welcome with a note.

## Look: Liquid Glass

The top bars, the home tab bar (a floating capsule), the composer and the floating buttons are glass over the content
that scrolls beneath them, like iOS 26. It is drawn with Kyant's [backdrop](https://github.com/Kyant0/AndroidLiquidGlass):
the lens and highlight need Android 13 (runtime shaders), the blur Android 12; on Android 11 and older the glass is a
translucent frosted surface with a drawn rim. The 2.x line of the library moved to Compose Multiplatform 1.12, which
needs compileSdk 37, so it waits like the AndroidX updates above.

## Replies in Markdown

- JLatexMath's start-up (~0.4 s: fonts, symbol tables) runs in the background the first time a reply has math, and
  formulas show their TeX source until it is done. Release builds keep JLatexMath's classes (`proguard-rules.pro`; it
  loads them by name).
- commonmark-java 0.30.0 calls `List.of` / `Set.of` / `Map.of` (API 30); D8 backports them for minSdk 26 (the dex
  holds `$$ExternalSyntheticBackport` helpers and no direct calls). Nothing else it uses is newer than API 26.

## Staying connected

A phone's socket dies while the app is suspended or the network changes, and the Convex client does not always notice
or recover. `RelayConnection` (engine) keeps the app working without being killed:

- When it replaces the Convex client, a mutation still running on the old one goes again on the new one (all of the
  app's mutations are safe to repeat), and the old client's native core is destroyed (the Convex client never frees it
  itself).
- `TokenManager` does not let a failed refresh wipe a still-valid token: the Convex client caches whatever its auth
  callback returns on a reconnect, and a null makes it reconnect without a user for good (every query then fails with
  `UNAUTHENTICATED` and nothing reconnects it).

## Telegram patterns

Structure and UX only — Telegram is GPL and no code is copied.

## Not verified here

Everything that needs a device or emulator: the Convex WebSocket client (its Rust core loads through JNA on Android
only; the transport is compile-checked and the same calls are verified over the HTTP API), the Auth Tab / Custom Tab
round trip, the Keystore, the Google code scanner, notifications of network changes, and the release build on a phone.
Staying connected is proven on the JVM with fake transports and virtual time, not yet on a phone that dozed or changed
networks; replacing a client destroys its native core, which only a device exercises. Liquid Glass is rendered by
Robolectric's native graphics in the screenshot tests (blur, lens, rim); its cost while scrolling on a real phone is
unmeasured.
