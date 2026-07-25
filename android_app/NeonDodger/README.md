# Neon Dodger — Android Project

A WebView-hosted HTML5 Canvas arcade game, packaged as a native Android app.
The game logic lives in `app/src/main/assets/www/` (byte-identical to the
standalone `webgame/` bundle at the repo root); the only native code is a
single Kotlin `Activity` that hosts it full-screen.

## 0. Prerequisites

- **Android Studio** (Iguana/2023.2 or newer) — this bundles the correct JDK
  17 and lets you install Android SDK Platform 34 through its SDK Manager if
  you don't already have it.
- No emulator is required if you have a physical Android 7.0+ device with
  USB debugging enabled; the emulator works too.

## 1. Open the project

1. Launch Android Studio → **File → Open** → select the
   `android_app/NeonDodger/` folder from this delivery.
2. Let Gradle sync. **On first sync, Android Studio auto-generates
   `gradle/wrapper/gradle-wrapper.jar`** (the compiled wrapper binary is
   deliberately not shipped in this text-based delivery — see the note in
   `gradlew`). If you'd rather do this from a terminal first, run once with a
   system-installed Gradle:
   ```
   gradle wrapper --gradle-version 8.7
   ```

## 2. Run it (debug build)

- Press **Run ▶** in Android Studio with a device/emulator selected, **or**
  from a terminal after the wrapper jar exists:
  ```
  ./gradlew installDebug
  ```
- The app launches straight into the game — no login, no splash network
  call, nothing to configure.

## 3. Build an APK from the command line

```
./gradlew assembleDebug
```
Output: `app/build/outputs/apk/debug/app-debug.apk`

## 4. Install on a physical device manually

```
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
or copy the APK to the phone and open it directly (enable **Install unknown
apps** for the source app first, e.g. Files or Chrome).

## 5. Sign and publish to the Google Play Store

1. Generate a release keystore (one-time; keep it and its password safe —
   losing it means you can never update the app again under the same
   listing):
   ```
   keytool -genkeypair -v -keystore neondodger.keystore -alias neondodger \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Add a `signingConfigs` block to `app/build.gradle.kts` referencing that
   keystore, and point the `release` build type at it, e.g.:
   ```kotlin
   android {
       signingConfigs {
           create("release") {
               storeFile = file("/path/to/neondodger.keystore")
               storePassword = System.getenv("NEONDODGER_STORE_PW")
               keyAlias = "neondodger"
               keyPassword = System.getenv("NEONDODGER_KEY_PW")
           }
       }
       buildTypes {
           release {
               signingConfig = signingConfigs.getByName("release")
               // ...existing isMinifyEnabled / proguardFiles lines
           }
       }
   }
   ```
   (Environment variables keep the passwords out of the committed file.)
3. Build the release bundle:
   ```
   ./gradlew bundleRelease
   ```
   Output: `app/build/outputs/bundle/release/app-release.aab` — this `.aab`
   is what the Play Console expects (not a raw `.apk`).
4. Create a **Google Play Console** account (one-time developer
   registration, Google charges a one-time fee).
5. **Create app** → fill in the store listing: title ("Neon Dodger"),
   short/full description, the 512×512 icon at
   `evidence/play_store_icon_512.png`, and phone screenshots (the same
   screenshots this report's Testing Evidence section uses, captured at a
   412×869 viewport, are suitable as-is).
6. Complete the **Content rating**, **Data safety**, and **Target audience**
   questionnaires. These are short here because the app requests zero
   Android permissions and collects/transmits zero user data (the only
   persisted value is a best-score integer in on-device `localStorage`,
   which never leaves the device).
7. Upload the signed `.aab` under **Internal testing** first to validate the
   listing end-to-end (install link, icon, screenshots all render correctly)
   before promoting to **Production**.
8. **Submit for review.** Google typically reviews within hours to a few
   days; once approved the app is live and downloadable from the Play
   Store at its `com.claude.neondodger` package listing.

## Project layout

```
NeonDodger/
├── app/
│   ├── build.gradle.kts
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml          (zero permissions requested)
│       ├── java/com/claude/neondodger/
│       │   └── MainActivity.kt          (WebView host — the only native code)
│       ├── res/
│       │   ├── mipmap-*/ic_launcher*.png
│       │   └── values/{strings,colors,styles}.xml
│       └── assets/www/                  (game bundle — see webgame/ at repo root)
│           ├── index.html
│           ├── style.css
│           └── game.js
├── build.gradle.kts
├── settings.gradle.kts
├── gradle.properties
├── gradlew / gradlew.bat
└── gradle/wrapper/gradle-wrapper.properties
```

## Why no `INTERNET` permission?

The game is entirely self-contained inside the APK/AAB — no ads, no
analytics, no remote config, no leaderboard server. `AndroidManifest.xml`
requests nothing, which both shrinks the attack surface and shortens the
Play Console Data Safety questionnaire to a few "No" answers.
