# UniBrowser architecture

UniBrowser is a monorepo with two native apps that **share contracts, not code**.

```
UniBrowser/
├── android/   Kotlin + Compose + GeckoView
├── desktop/   Electron + aria2c / yt-dlp / ffmpeg sidecars
└── shared/    JSON schemas + fixtures (the contract)
```

## Shared contracts (`shared/`)
- `schemas/engine-id|media-candidate|download-task.schema.json` (JSON Schema 2020-12)
- `fixtures/*.valid*.json` must validate, `*.invalid*.json` must be rejected
- `fixtures/sniffer-cases.json`: classification cases both sniffers must satisfy

Desktop validates builders and fixtures with Ajv (`desktop/test/contracts.test.js`); Android decodes the same fixtures
with kotlinx.serialization in strict mode (`android/core-model/.../ContractFixturesTest.kt`).

## Android modules
```
:app               Compose UI, manual DI (AppContainer), foreground service, ABI filters + signing
:core-model        DownloadTask, MediaCandidate, EngineId (pure Kotlin, serializable)
:core-ui           Theme
:browser-engine    BrowserEngine interface, UrlInput            (pure Kotlin)
:browser-gecko     GeckoView implementation + bundled sniffer WebExtension
:download-core     DownloadEngine interface, DownloadQueue, DownloadRouter   (pure Kotlin)
:downloader-http   OkHttp multi-segment downloader with resume   (pure Kotlin)
:downloader-torrent  jlibtorrent
:downloader-ytdlp  youtubedl-android (Python + yt-dlp + ffmpeg)
```
Dependencies point inward: engines → `:download-core` → `:core-model`. `:app` is the only module that knows all of them.

**Sniffer (Android).** A built-in WebExtension (`assets/sniffer`) listens to `webRequest.onResponseStarted`, classifies each
response and sends hits to the app via native messaging; `GeckoBrowserEngine` turns them into `MediaCandidate`s.

**Laziness.** Dynamic feature modules are Play-only, so instead every engine is a `Lazy` in `AppContainer`: libtorrent and
Python/yt-dlp are initialised on the first task that needs them. Downloads run in-process under a foreground service.

**ABIs.** The release workflow builds three times with `-Pabi=...` (`ndk.abiFilters`): `arm64-v8a`, `armeabi-v7a`, and both (universal). `useLegacyPackaging = true` is required
because youtubedl-android executes binaries shipped as `.so` files.

## Desktop
```
src/main/main.js          window, IPC, session wiring
src/main/tabs.js          WebContentsView per tab
src/main/sniffer*.js      onResponseStarted → classify → MediaCandidate
src/main/adblock.js       @ghostery/adblocker-electron (uBlock-compatible lists)
src/main/downloads.js     DownloadManager (task model = shared schema)
src/main/engines/aria2.js aria2c over JSON-RPC (http + torrent + magnet)
src/main/engines/ytdlp.js yt-dlp child process (pause = kill, resume = restart)
```
`http` and `torrent` are logical engine ids that both map to aria2c on desktop. The sniffer deliberately uses
`onResponseStarted` because Electron allows only one listener for `onBeforeRequest`/`onHeadersReceived`, and the ad blocker owns those.
Binaries are fetched by `scripts/fetch-binaries.mjs` (checksums verified where upstream publishes them) and shipped via `extraResources`.

## Known gaps / roadmap
**M1 – browser + sniffer + queue (this scaffold).** Desktop works end to end. Android: compile on device, fix GeckoView/jlibtorrent API drift.
**M2 – robustness.** Persist the Android queue (Room), SAF/MediaStore destination, format picker for yt-dlp, per-tab candidate mapping on Android, move the download service to its own process.
**M3 – extensions & polish.** uBlock Origin on Android (`WebExtensionController.install`), desktop settings, update checker, yt-dlp self-update UI.
**M4 – distribution.** Code signing (Windows), F-Droid (needs a from-source GeckoView build or a custom repo), Linux arm64.

Known issues: Deno is bundled on desktop because yt-dlp needs a JavaScript runtime for YouTube (it finds `deno` via the
PATH that `engines/ytdlp.js` prepends); Android's youtubedl-android fork must provide its own, so verify YouTube there.
Extra yt-dlp flags can be passed with `UNIBROWSER_YTDLP_EXTRA_ARGS`. Bundled ffmpeg and Deno make the desktop builds large
(~300+ MB on Linux).
