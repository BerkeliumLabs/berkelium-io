# Install Berkelium

Berkelium is published on [crates.io](https://crates.io/crates/berkelium) as the `berkelium` Rust CLI.

## Install with Cargo

With Rust and Cargo installed, run:

```sh
cargo install berkelium
```

Confirm that the executable is available:

```sh
berkelium --version
berkelium --help
```

## Install a prebuilt binary

If you prefer not to compile the crate locally, install a release binary with [`cargo-binstall`](https://github.com/cargo-bins/cargo-binstall):

```sh
cargo binstall berkelium
```

Prebuilt release archives are also available on [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest).

## LiteRT-LM runtime

Berkelium runs Google's `litert-lm` engine. The default `berkelium` command opens the local web control plane, which can help install the runtime. CLI commands such as `berkelium list`, `berkelium pull`, and `berkelium serve` require the LiteRT-LM prerequisites to be available.

Install `uv` and use it to provide Python 3.11 or newer and `litert-lm`, or start `berkelium` and use the setup controls in the web interface. See the [quick start](/guide/getting-started) for the first-run workflow.

## Verify release archives

GitHub release archives include a `SHA256SUMS.txt` file. After downloading an archive and the checksum file into the same directory, verify the archive with:

```sh
sha256sum -c SHA256SUMS.txt --ignore-missing
```
