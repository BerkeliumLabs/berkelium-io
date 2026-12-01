---
layout: home

hero:
  name: "Berkelium IO"
  text: "Local AI Control Plane for LiteRT-LM"
  tagline: "Run, manage, and serve on-device AI models on your PC with Google AI Edge LiteRT-LM — from a lightweight Tauri v2 desktop app."
  image:
    src: /app-icon.png
    alt: Berkelium IO application icon
  actions:
    - theme: brand
      text: Download
      link: /download
    - theme: alt
      text: Read the Guide
      link: /guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/BerkeliumLabs/berkelium-io

features:
  - title: Automated LiteRT-LM Lifecycle
    details: Detects uv, Python 3.10+, and the litert-lm CLI on your machine, installs or upgrades on demand, and manages ~/.litert-lm/config.json.
  - title: Model Registry & Backends
    details: Pull models from Hugging Face, import local .litertlm files, remove unused artifacts, and configure CPU, GPU, or NPU execution backends.
  - title: OpenAI-Compatible Local Proxy
    details: Exposes /v1/models, /v1/chat/completions, and /v1/embeddings on 127.0.0.1:9379 with built-in Rust proxy telemetry.
  - title: Chat, Embeddings & Analytics
    details: Test streaming chat, inspect pairwise cosine similarity in the embeddings playground, and track token usage and latency per model.
  - title: Live Logs & Native Footprint
    details: Built with Tauri v2 and Rust for low memory overhead, clean child-process supervision, and live-tailed litert-lm serve logs.
  - title: Cross-Platform Desktop Installers
    details: Native packages for Windows (winget, NSIS, MSI), macOS (Homebrew Cask, Apple Silicon & Intel DMG), and Linux (AppImage, deb, rpm).
---

## Quick Install

Install Berkelium IO directly from your package manager or grab an installer from the [Download](/download) page.

::: code-group

```powershell [Windows (winget)]
winget install BerkeliumLabs.BerkeliumIO
```

```sh [macOS (Homebrew)]
brew install --cask berkeliumlabs/tap/berkelium-io
```

```sh [Linux (AppImage)]
chmod +x berkelium-io_*.AppImage
./berkelium-io_*.AppImage
```

:::
