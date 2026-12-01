# Distribution & Release Guide

This document describes how **Berkelium IO** (`BerkeliumLabs/berkelium-io`) is built, packaged, and distributed across Windows (`winget`), macOS (`Homebrew`), and Linux (GitHub Releases) via GitHub Actions.

---

## 1. Release Pipeline Architecture

The workflow in [.github/workflows/release.yml](.github/workflows/release.yml) triggers **only** when a Git tag matching `v*` (e.g., `v0.1.0` or `v0.1.0-rc.1`) is pushed:

1. **`validate-version`**: Verifies the pushed tag (`vX.Y.Z`) matches the `version` field in all three manifests:
   - `package.json`
   - `src-tauri/tauri.conf.json`
   - `src-tauri/Cargo.toml`
   Tags containing `-` (such as `v0.1.0-beta.1`) are flagged as pre-releases and skip Homebrew/Winget publishing.
2. **`create-release`**: Creates a **draft** GitHub Release so all platform builds upload to the same release atomically.
3. **`build-tauri`**: Builds native bundles in parallel across 4 targets:
   - **macOS Apple Silicon** (`aarch64-apple-darwin`): `.dmg`
   - **macOS Intel** (`x86_64-apple-darwin`): `.dmg`
   - **Windows x64** (`x86_64-pc-windows-msvc`): NSIS `-setup.exe` and `.msi`
   - **Linux x64** (`x86_64-unknown-linux-gnu` on Ubuntu 22.04): `.AppImage`, `.deb`, `.rpm`
4. **`publish-release`**: Downloads all uploaded artifacts, generates `SHA256SUMS.txt`, attaches it to the release, and publishes the GitHub Release (`draft: false`).
5. **`publish-homebrew`** *(stable tags only)*: Updates `Casks/berkelium-io.rb` in `BerkeliumLabs/homebrew-tap` with the new version and DMG SHA256 hashes.
6. **`publish-winget`** *(stable tags only)*: Runs `vedantmgoyal9/winget-releaser` to open a version-bump PR against `microsoft/winget-pkgs` for `BerkeliumLabs.BerkeliumIO`.

---

## 2. One-Time Setup Checklist

Complete these steps once in GitHub before your first stable release.

### 2.1 Homebrew Tap (`BerkeliumLabs/homebrew-tap`)
1. Create a public GitHub repository named `BerkeliumLabs/homebrew-tap` (with a `Casks/` directory or empty initial commit).
2. Create a **Fine-grained Personal Access Token** (PAT) on GitHub:
   - **Repository access**: Only select repositories → `BerkeliumLabs/homebrew-tap`
   - **Permissions**: `Contents` → **Read and write**
3. In `BerkeliumLabs/berkelium-io` → **Settings → Secrets and variables → Actions**, add repository secret:
   - `HOMEBREW_TAP_TOKEN` = the PAT above.

Users can then install with:
```sh
brew install --cask berkeliumlabs/tap/berkelium-io
```

### 2.2 Windows Package Manager (`microsoft/winget-pkgs`)
`winget-releaser` updates existing packages in `microsoft/winget-pkgs`. The **very first** version must be submitted once manually:

1. Ensure a `LICENSE` file exists in `BerkeliumLabs/berkelium-io` (required by `microsoft/winget-pkgs` validation).
2. Cut and publish your first release (e.g., `v0.1.0`) so the NSIS `*-setup.exe` is live on GitHub Releases.
3. On Windows, install `wingetcreate` and submit the initial manifest:
   ```powershell
   winget install Microsoft.WingetCreate
   wingetcreate new https://github.com/BerkeliumLabs/berkelium-io/releases/download/v0.1.0/berkelium-io_0.1.0_x64-setup.exe
   ```
   Use package identifier **`BerkeliumLabs.BerkeliumIO`** when prompted.
4. Once that initial PR is merged into `microsoft/winget-pkgs`:
   - Create a **Classic PAT** with `public_repo` scope (required to fork/PR `microsoft/winget-pkgs`).
   - Add repository secret `WINGET_TOKEN` in `BerkeliumLabs/berkelium-io` → **Settings → Secrets and variables → Actions**.

All subsequent `v*` releases will automatically open a PR to `microsoft/winget-pkgs`.

> **Note:** If `HOMEBREW_TAP_TOKEN` or `WINGET_TOKEN` is not set, those jobs log a notice and skip cleanly without failing the GitHub Release.

### 2.3 Tag Protection (Recommended)
In `BerkeliumLabs/berkelium-io` → **Settings → Rules → Rulesets**, add a tag ruleset targeting `v*` restricting creation/deletion/force-pushes to repository maintainers.

---

## 3. How to Cut a Release

1. **Ensure `main` is green** locally:
   ```sh
   pnpm build
   cargo test --manifest-path src-tauri/Cargo.toml
   ```
2. **Bump the version** in all three files to the exact same `X.Y.Z` value:
   - `package.json` (`"version": "X.Y.Z"`)
   - `src-tauri/tauri.conf.json` (`"version": "X.Y.Z"`)
   - `src-tauri/Cargo.toml` (`version = "X.Y.Z"`)
3. **Commit and push** the version bump to `main`:
   ```sh
   git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml
   git commit -m "chore(release): bump version to vX.Y.Z"
   git push origin main
   ```
4. **Tag and push** to trigger the release workflow:
   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
5. **Monitor the workflow** in the GitHub Actions tab. Once `publish-release` completes, verify the GitHub Release assets, `SHA256SUMS.txt`, the commit in `BerkeliumLabs/homebrew-tap`, and the PR in `microsoft/winget-pkgs`.

### Pre-Releases
To test the build matrix or distribute a beta without updating Homebrew or Winget, use a hyphenated semver tag (matching the bumped manifests):
```sh
git tag v0.1.0-rc.1
git push origin v0.1.0-rc.1
```

---

## 4. Code Signing & Notarization (Future Upgrade)

Currently, builds are **unsigned**. The workflow already passes signing environment variables to `tauri-apps/tauri-action` when the corresponding secrets are added:

### macOS (Developer ID + Notarization)
Add these repository secrets in GitHub Actions:
- `APPLE_CERTIFICATE` — Base64-encoded `.p12` Developer ID Application certificate
- `APPLE_CERTIFICATE_PASSWORD` — Password for the `.p12` file
- `APPLE_SIGNING_IDENTITY` — e.g. `Developer ID Application: BerkeliumLabs (TEAMID)`
- `APPLE_ID` — Apple ID email used for notarization
- `APPLE_PASSWORD` — App-specific password from `appleid.apple.com`
- `APPLE_TEAM_ID` — 10-character Apple Developer Team ID

### Windows (Authenticode / Tauri Signing)
- For Tauri updater artifacts, set `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- For Windows Authenticode signing of `.exe`/`.msi` (to eliminate SmartScreen warnings), configure `bundle.windows.certificateThumbprint` / `timestampUrl` in `src-tauri/tauri.conf.json` or Azure Trusted Signing in `.github/workflows/release.yml`.

---

## 5. Troubleshooting & Rollback

- **Build fails during `build-tauri`**: The release remains a **draft** and nothing is published to GitHub Releases, Homebrew, or Winget. Fix the issue on `main`, delete the draft release in GitHub UI, delete and re-create the unpublished tag, and push again.
- **Version mismatch in `validate-version`**: Ensure `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` all match the tag (without the `v` prefix).
- **Published release has a bug**: Never overwrite or force-delete a tag once users or package managers have downloaded it. Instead, bump to the next patch version (`vX.Y.(Z+1)`) and cut a new release.
