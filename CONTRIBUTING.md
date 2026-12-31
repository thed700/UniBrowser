# Contributing to UniBrowser

Thanks for helping! Issues and pull requests are welcome.

## Ground rules
- **Contracts first.** `DownloadTask`, `MediaCandidate` and `EngineId` live in `shared/schemas/`. Changing one means
  updating the schema, the fixtures in `shared/fixtures/`, the Kotlin models (`android/core-model`) and the desktop
  builders (`desktop/src/main/contracts.js`) in the same PR. CI fails if they drift.
- **Keep the sniffer rules in sync.** `desktop/src/main/sniffer-core.js` and
  `android/browser-gecko/src/main/assets/sniffer/classify.js` must give identical answers on
  `shared/fixtures/sniffer-cases.json`.
- **Engines don't depend on the browser, and the browser doesn't depend on engines.** They meet at `MediaCandidate` → download request.
- Heavy engines (yt-dlp/Python, libtorrent) must stay lazy.

## Dev setup
```bash
cd desktop && npm ci && npm run fetch-binaries -- linux && npm test      # desktop
cd android && ./gradlew test                                              # android JVM tests
```
Desktop end-to-end smoke test (needs a display, e.g. `xvfb-run`):
```bash
UNIBROWSER_SMOKE=1 UNIBROWSER_NO_ADBLOCK=1 xvfb-run -a npx electron . --no-sandbox
```

## Pull requests
Small, focused PRs; describe what you tested and on which OS/device. By contributing you agree your work is licensed
GPL-3.0-or-later.

## Security
Please report vulnerabilities privately via GitHub Security Advisories rather than public issues.
