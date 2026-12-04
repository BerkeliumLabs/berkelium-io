# Changelog

All notable changes to **Berkelium IO** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - Initial Release

### Added
- **CLI and Control Plane**: Standalone `berkelium` command with an embedded web control plane, built with Rust, React 19, TypeScript, Tailwind CSS v4, and `shadcn/ui`.
- **LiteRT-LM CLI Lifecycle**: Automatic detection, installation, and upgrade management for the `litert-lm` CLI (`uv` / Python 3.11+) and `~/.litert-lm/config.json` (CPU, GPU, and NPU backends, token limits, speculative decoding).
- **Model Management**: Browse, pull, import, configure, and remove `.litertlm` models (`/models`), including Hugging Face token support (`/settings`).
- **Local Serving & Analytics Proxy**: Managed `litert-lm serve` lifecycle with clean shutdown on exit and a Rust OpenAI-compatible proxy (`/v1/models`, `/v1/chat/completions`, `/v1/embeddings`) recording token usage, latency, and per-model activity (`/analytics`).
- **Interactive Workspaces**: Dashboard overview (`/`), local chat (`/chat`), embeddings inspector (`/embeddings`), and settings (`/settings`).
- **Cross-Platform Distribution**: Automated release pipeline for Windows (`winget`, NSIS, MSI), macOS (Homebrew, `.dmg` for Apple Silicon and Intel), and Linux (`.AppImage`, `.deb`, `.rpm`) with `SHA256SUMS.txt` checksums.
- **Documentation & Licensing**: Project documentation site (`docs/`), distribution guide (`DISTRIBUTION.md`), and MIT License (`LICENSE`).

[0.1.0]: https://github.com/BerkeliumLabs/berkelium-io/releases/tag/v0.1.0
