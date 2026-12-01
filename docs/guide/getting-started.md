# Quick Start

Berkelium IO wraps Google AI Edge's `litert-lm` CLI in a lightweight Tauri v2 desktop control plane so you can install the engine, manage `.litertlm` models, and run a local OpenAI-compatible server without juggling terminal windows.

## Prerequisites

- **Operating System**: Windows 10/11 (x64), macOS (Apple Silicon or Intel), or Linux (x64).
- **Python Environment**: Python `>= 3.10` or `uv` (Berkelium IO detects your environment and can install `litert-lm` on demand).

## 1. Install and Launch

Install Berkelium IO using the instructions on the [Download](/download) page and launch the desktop app.

On first launch, the **Environment Bootstrapper** checks whether `litert-lm` and `uv` / Python `>= 3.10` are available on your system. If `litert-lm` is missing, you can install it directly from the bootstrapper or from **Settings**.

## 2. Pull or Import a Model

1. Open **Models** (`/models`) from the sidebar.
2. Pull a model from Hugging Face (configure a Hugging Face token in **Settings** if pulling gated repositories) or import an existing local `.litertlm` file.
3. Choose the default hardware backend (`cpu`, `gpu`, or `npu`) in **Settings** or per model configuration.

## 3. Start the Local Server & Chat

1. Start `litert-lm serve` from the **Dashboard** (`/`) or top-level server controls.
2. Open **Chat** (`/chat`) to run streaming conversations against the active model, or connect any OpenAI-compatible client to `http://127.0.0.1:9379/v1`.

See [OpenAI-Compatible Proxy](/api/openai-proxy) for endpoint details.
