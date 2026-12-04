# CLI Quick Start

Berkelium is a Rust command-line tool for managing Google's LiteRT-LM engine and serving local models. Install it with Cargo or `cargo-binstall` using the [installation guide](/download).

## Prepare LiteRT-LM

The model and serving commands need `litert-lm` and its Python 3.11+ runtime. With `uv` installed, set up the runtime with:

```sh
uv python install 3.11
uv tool install --python 3.11 litert-lm
```

Or run `berkelium` to open the local web control plane and use its setup flow.

## Run a command

```sh
# Open the local web control plane
berkelium

# Start the engine and local API proxy without opening the web interface
berkelium serve

# List installed models
berkelium list
```

`berkelium serve` runs until you stop it with Ctrl+C. Its proxy listens on `127.0.0.1:9379` by default.

## Manage models

Pull a model from Hugging Face, optionally selecting a file and assigning a local alias:

```sh
berkelium pull litert-community/gemma-4-E2B-it-litert-lm --file gemma-4-E2B-it.litertlm --alias gemma
```

Remove a model by its installed model ID:

```sh
berkelium rm gemma
```

Run `berkelium --help` or `berkelium <command> --help` to see the available options. For API request examples, see the [OpenAI-compatible proxy guide](/api/openai-proxy).
