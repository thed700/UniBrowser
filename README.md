# UniBrowser

A privacy-minded browser with a built-in **media sniffer** and **download manager** for **Android, Windows and Linux**.
Open source, GPL-3.0-or-later.

## Features
- **Browser shell** — GeckoView on Android, Chromium (Electron) on desktop, with ad & tracker blocking
- **Media sniffer** — detects video, audio, HLS and DASH streams on any page; one tap to download
- **yt-dlp + ffmpeg** — YouTube, TikTok, X, Instagram and 1000+ other sites; MP4 or MP3
- **Multi-connection HTTP downloads** with pause / resume / retry
- **Torrents and magnet links**
- Heavy engines load lazily, so plain browsing stays light

> **Status: early scaffold (v1.5).** The desktop app is runnable end to end (sniff → download). The Android app is a first
> pass that has not yet been compiled on a device. See [docs/architecture.md](docs/architecture.md) and the roadmap there.

## Install
Download the build for your system from [Releases](../../releases), and check it against `SHA256SUMS.txt`.

**Android** (7.0+) — `UniBrowser-<tag>-android-arm64-v8a.apk` for most phones; `armeabi-v7a` for old 32-bit devices;
`universal` if unsure. Allow installing from your browser or file manager when prompted.

**Windows** — run `UniBrowser-<version>-windows-setup-x64.exe`, or use the `portable` build.
The installers are not code-signed yet, so SmartScreen may warn ("More info → Run anyway").

**Linux** (x86_64)
```bash
chmod +x UniBrowser-*.AppImage && ./UniBrowser-*.AppImage
# or
sudo apt install ./UniBrowser-*.deb
```
On Ubuntu 24.04+ the AppImage may need `--no-sandbox` (AppArmor restricts the Chromium sandbox for AppImages);
the `.deb` does not have this problem.

## Build from source
```bash
# Desktop (Node 22)
cd desktop
npm ci
npm run fetch-binaries -- linux      # or: win   (yt-dlp, deno, ffmpeg, aria2c)
npm test
npm start

# Android (JDK 17+, Android SDK)
cd android
./gradlew test :app:assembleDebug
```

## Repository layout
| Path | What |
|---|---|
| `android/` | Kotlin + Jetpack Compose + GeckoView, modular Gradle project |
| `desktop/` | Electron app (aria2c, yt-dlp and ffmpeg run as sidecar processes) |
| `shared/` | JSON schemas + fixtures: the contract between both apps |
| `docs/` | Architecture and release notes |

## Legal
UniBrowser is a general-purpose tool. You are responsible for complying with copyright law and the terms of
service of the sites you use. Download only content you own or have permission to save. The authors accept no
liability for misuse. UniBrowser is not affiliated with Mozilla, Google, or the yt-dlp, FFmpeg or aria2 projects,
which are bundled under their own licenses.

## License
GPL-3.0-or-later. See [LICENSE](LICENSE).
