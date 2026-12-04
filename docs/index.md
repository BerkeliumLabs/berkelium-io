---
layout: home

hero:
  name: "Berkelium"
  text: "A Rust CLI for LiteRT-LM"
  tagline: "Install and manage local models, run LiteRT-LM, and expose an OpenAI-compatible API from the `berkelium` command."
  image:
    src: /app-icon.png
    alt: Berkelium icon
  actions:
    - theme: brand
      text: Install Berkelium
      link: /download
    - theme: alt
      text: CLI Quick Start
      link: /guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/BerkeliumLabs/berkelium-io

features:
  - title: Rust CLI
    details: Install the `berkelium` executable from crates.io or with cargo-binstall. Use the same command for the control plane and model operations.
  - title: LiteRT-LM management
    details: Check installed models, pull models from Hugging Face, and remove models from the terminal.
  - title: Headless serving
    details: Run `berkelium serve` to start LiteRT-LM and its local API proxy without opening the web control plane.
  - title: Local OpenAI-compatible API
    details: Send chat completion and embeddings requests to the local proxy while Berkelium is serving.
  - title: Optional web control plane
    details: Run `berkelium` to start the bundled browser interface for setup and interactive model management.
---

## Install

```sh
cargo install berkelium
```

For a prebuilt binary, use [cargo-binstall](https://github.com/cargo-bins/cargo-binstall):

```sh
cargo binstall berkelium
```

## Run

```sh
# Open the local web control plane
berkelium

# Start LiteRT-LM and the API proxy without opening the browser interface
berkelium serve

# Manage models from the terminal
berkelium list
berkelium pull litert-community/gemma-4-E2B-it-litert-lm --file gemma-4-E2B-it.litertlm
berkelium rm <model_id>
```

See the [installation guide](/download) and [CLI quick start](/guide/getting-started) for prerequisites and command details.
