# Architecture Overview

Berkelium is distributed as a Rust CLI named `berkelium`. The executable owns LiteRT-LM process management, local model operations, the browser control plane, and the OpenAI-compatible proxy. It can run the web interface or serve models headlessly.

## Runtime boundaries

- **CLI:** Parses the user command and dispatches GUI, serving, and model-management operations.
- **LiteRT-LM:** Runs as a child process managed by Berkelium. Runtime discovery and setup use `uv` and Python 3.11 or newer.
- **Local proxy:** Forwards supported OpenAI-compatible requests to LiteRT-LM and records local usage data.
- **Browser control plane:** The Rust server exposes the bundled web interface and APIs for interactive setup and management. It is optional when using headless serving or model commands.

The implementation lives in [`rust/`](https://github.com/BerkeliumLabs/berkelium-io/tree/main/rust), with the web client in [`src/`](https://github.com/BerkeliumLabs/berkelium-io/tree/main/src). The HTTP proxy contract is described in the [OpenAI-compatible proxy reference](/api/openai-proxy).
