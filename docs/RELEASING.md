# Releasing

Pushing a tag `vX.Y.Z` runs `.github/workflows/release.yml`, which builds Android (signed APKs), Windows
(installer + portable) and Linux (AppImage + deb) in parallel and publishes them with `SHA256SUMS.txt` to one GitHub Release.
A tag containing `-` (e.g. `v0.2.0-rc1`) is marked as a pre-release.

```bash
git tag v1.5.0 && git push origin v1.5.0
```

## One-time setup: Android signing
```bash
keytool -genkeypair -v -keystore unibrowser-release.jks -alias unibrowser \
        -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 unibrowser-release.jks      # macOS: base64 -i unibrowser-release.jks
```
Add these **repository secrets** (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `KEYSTORE_B64` | the base64 output above |
| `KEYSTORE_PASSWORD` | keystore password |
| `KEY_ALIAS` | `unibrowser` |
| `KEY_PASSWORD` | key password |

**Back up the `.jks` somewhere safe and offline.** If you lose it, existing users can't update.
Never commit it (`*.jks` is in `.gitignore`).

## Before tagging
- Bump `geckoview` in `android/gradle/libs.versions.toml` (Firefox ships every ~4 weeks; it is a security-critical dependency).
- Check `yt-dlp` still extracts from YouTube (the desktop build fetches the latest release; Android updates it at runtime).
- Run `npm test` in `desktop/` and `./gradlew test` in `android/`.

## Windows code signing (optional, later)
Unsigned installers trigger SmartScreen. Free options for open source include the SignPath Foundation; add the
signing step to the `windows` job when ready.
