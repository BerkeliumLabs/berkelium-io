# CLI Capabilities

Berkelium keeps LiteRT-LM process management and the local API proxy in a Rust executable. Use the `berkelium` command directly, or open the optional browser-based control plane for interactive setup and management.

## Terminal commands

- `berkelium` starts the control plane and opens it in your browser.
- `berkelium serve` starts LiteRT-LM with its local proxy without opening the control plane.
- `berkelium list` prints installed models.
- `berkelium pull <repo_id>` downloads a model from Hugging Face.
- `berkelium rm <model_id>` removes an installed model.

Use `berkelium --help` for global options and `berkelium <command> --help` for command-specific arguments.

## Local API

When Berkelium is serving, clients can use the OpenAI-compatible endpoints for model listing, chat completions, and embeddings. The proxy also records request usage for local analytics. See the [proxy reference](/api/openai-proxy) for request examples.

## Browser control plane

The default command launches a local web interface for first-run setup and interactive management of models, serving, and settings. The command-line interface remains available when the browser interface is not needed.
