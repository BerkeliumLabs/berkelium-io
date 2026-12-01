# Download & Installation

Pre-built installers and binaries for Windows, macOS, and Linux are published on [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest).

## Windows

Install via `winget`:

```powershell
winget install BerkeliumLabs.BerkeliumIO
```

Or download the `*-setup.exe` (NSIS) or `.msi` installer from [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest).

::: info Windows SmartScreen
Releases are currently unsigned. If Windows SmartScreen prompts on first launch, select **More info → Run anyway**.
:::

## macOS

Install via Homebrew Cask:

```sh
brew install --cask berkeliumlabs/tap/berkelium-io
```

Or download the `.dmg` for your architecture (`aarch64` for Apple Silicon, `x64` for Intel) from [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest).

::: info macOS Gatekeeper
Releases are currently unsigned. If macOS reports that the app is damaged or from an unidentified developer after dragging `berkelium-io.app` to `/Applications`, clear the quarantine attribute:

```sh
xattr -cr /Applications/berkelium-io.app
```
:::

## Linux

Download the package for your distribution from [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest):

- **AppImage** (universal):
  ```sh
  chmod +x berkelium-io_*.AppImage
  ./berkelium-io_*.AppImage
  ```
- **Debian / Ubuntu** (`.deb`):
  ```sh
  sudo dpkg -i berkelium-io_*.deb
  ```
- **Fedora / RHEL** (`.rpm`):
  ```sh
  sudo rpm -i berkelium-io_*.rpm
  ```

## Verify Checksums

Every release includes a `SHA256SUMS.txt` file. Verify your downloaded installer before running it:

```sh
sha256sum -c SHA256SUMS.txt --ignore-missing
```
