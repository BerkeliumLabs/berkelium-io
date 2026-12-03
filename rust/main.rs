use std::ffi::OsString;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use clap::{Parser, Subcommand};

use berkelium_io_lib::events::ServerEvent;
use berkelium_io_lib::state::ModelJobState;
use berkelium_io_lib::{init_app, litert, models, prereqs, server, shutdown_app};

#[derive(Debug, Parser, PartialEq, Eq)]
#[command(
    name = "cargo-berkelium",
    bin_name = "cargo berkelium",
    version,
    about = "Lightweight local AI control plane and CLI for LiteRT-LM"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,

    /// Control-plane UI port (0 = auto-pick free port)
    #[arg(long, default_value_t = 4173)]
    ui_port: u16,

    /// Do not automatically open the browser
    #[arg(long)]
    no_open: bool,
}

#[derive(Debug, Subcommand, PartialEq, Eq)]
enum Command {
    /// Start the control-plane server and open the web GUI (default)
    Gui,
    /// Run headless (start proxy + litert-lm serve without opening a browser)
    Serve,
    /// List installed LiteRT-LM models
    List,
    /// Pull a model from Hugging Face
    Pull {
        repo_id: String,
        #[arg(long)]
        file: Option<String>,
        #[arg(long)]
        alias: Option<String>,
    },
    /// Remove an installed model
    Rm { model_id: String },
}

fn normalize_cargo_subcommand_args<I, T>(args: I) -> Vec<OsString>
where
    I: IntoIterator<Item = T>,
    T: Into<OsString>,
{
    let mut raw: Vec<OsString> = args.into_iter().map(Into::into).collect();
    if raw.get(1).and_then(|s| s.to_str()) == Some("berkelium") {
        raw.remove(1);
    }
    raw
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut sigterm =
            signal(SignalKind::terminate()).expect("failed to install SIGTERM handler");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = sigterm.recv() => {}
        }
    }

    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

async fn ensure_cli_prereqs(state: &berkelium_io_lib::state::AppState) -> Result<(), String> {
    let status = prereqs::check_prerequisites(state).await?;
    if !status.all_satisfied {
        return Err(
            "LiteRT-LM prerequisites are not satisfied. Run `cargo berkelium` to bootstrap via the web UI or install `uv` + `litert-lm`.".to_string(),
        );
    }
    Ok(())
}

async fn run_gui(ui_port: u16, no_open: bool) -> Result<(), String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], ui_port));
    let std_listener = std::net::TcpListener::bind(addr).map_err(|err| {
        if err.kind() == std::io::ErrorKind::AddrInUse {
            format!(
                "Port {ui_port} is already in use. Try `--ui-port 0` to auto-select a free port or pass another `--ui-port`."
            )
        } else {
            format!("Failed to bind Control-Plane server on 127.0.0.1:{ui_port}: {err}")
        }
    })?;
    let bound_port = std_listener
        .local_addr()
        .map_err(|e| format!("Failed to read bound Control-Plane address: {e}"))?
        .port();
    std_listener
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure Control-Plane listener: {e}"))?;

    let state = init_app(true).await;
    state.ui_port.store(bound_port, Ordering::Relaxed);

    let router = server::build_control_plane_router(Arc::clone(&state), bound_port);
    let listener = tokio::net::TcpListener::from_std(std_listener)
        .map_err(|e| format!("Failed to adopt Control-Plane listener: {e}"))?;

    let url = format!("http://127.0.0.1:{bound_port}");
    eprintln!("Berkelium Control Plane running at {url}");
    if !no_open {
        if let Err(err) = open::that(&url) {
            eprintln!("Could not open browser automatically ({url}): {err}");
        }
    }

    let serve_result = axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .map_err(|e| format!("Control-Plane server error: {e}"));

    shutdown_app(&state);
    serve_result
}

async fn run_serve() -> Result<(), String> {
    let state = init_app(true).await;
    ensure_cli_prereqs(&state).await?;

    let engine_status = litert::ensure_engine_running(Arc::clone(&state)).await?;
    let proxy_status = state.proxy.status();
    eprintln!(
        "Berkelium headless mode running (proxy 127.0.0.1:{}, engine {:?} on 127.0.0.1:{})",
        proxy_status.port, engine_status.state, engine_status.port
    );

    shutdown_signal().await;
    shutdown_app(&state);
    Ok(())
}

async fn run_list() -> Result<(), String> {
    let state = init_app(false).await;
    ensure_cli_prereqs(&state).await?;
    let result = models::list_models(&state).await?;
    if result.models.is_empty() {
        println!("No LiteRT-LM models installed.");
    } else {
        for m in result.models {
            let size = m.size.as_deref().unwrap_or("-");
            println!("{}\t{}\t{:?}\t{}", m.id, m.name, m.capability, size);
        }
    }
    Ok(())
}

async fn run_pull(
    repo_id: String,
    file: Option<String>,
    alias: Option<String>,
) -> Result<(), String> {
    let state = init_app(false).await;
    ensure_cli_prereqs(&state).await?;

    let mut rx = state.events.subscribe();
    let initial = models::pull_model(Arc::clone(&state), repo_id, file, alias).await?;
    let Some(job_id) = initial.job_id else {
        return Err("Model pull did not return a job ID.".to_string());
    };

    let outcome = loop {
        tokio::select! {
            _ = shutdown_signal() => {
                let _ = models::cancel_model_job(&state).await;
                break Err("Model pull cancelled.".to_string());
            }
            msg = rx.recv() => {
                match msg {
                    Ok(ServerEvent::ModelProgress(ev)) if ev.job_id == job_id => {
                        if let Some(pct) = ev.progress_pct {
                            eprintln!("[{pct:.0}%] {}", ev.line);
                        } else {
                            eprintln!("{}", ev.line);
                        }
                    }
                    Ok(ServerEvent::ModelComplete(status)) if status.job_id.as_deref() == Some(&job_id) => {
                        match status.state {
                            ModelJobState::Succeeded => {
                                println!("Successfully pulled {}.", status.target.unwrap_or_default());
                                break Ok(());
                            }
                            ModelJobState::Cancelled => {
                                break Err("Model pull cancelled.".to_string());
                            }
                            _ => {
                                break Err(status.error.unwrap_or_else(|| "Model pull failed.".to_string()));
                            }
                        }
                    }
                    Ok(_) => {}
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                        break Err("Event bus closed unexpectedly.".to_string());
                    }
                }
            }
        }
    };

    shutdown_app(&state);
    outcome
}

async fn run_rm(model_id: String) -> Result<(), String> {
    let state = init_app(false).await;
    ensure_cli_prereqs(&state).await?;
    models::remove_model(&state, model_id.clone()).await?;
    println!("Removed model `{model_id}`.");
    Ok(())
}

#[tokio::main]
async fn main() {
    let args = normalize_cargo_subcommand_args(std::env::args_os());
    let cli = Cli::parse_from(args);

    let res = match cli.command {
        None | Some(Command::Gui) => run_gui(cli.ui_port, cli.no_open).await,
        Some(Command::Serve) => run_serve().await,
        Some(Command::List) => run_list().await,
        Some(Command::Pull {
            repo_id,
            file,
            alias,
        }) => run_pull(repo_id, file, alias).await,
        Some(Command::Rm { model_id }) => run_rm(model_id).await,
    };

    if let Err(err) = res {
        eprintln!("Error: {err}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<Cli, clap::Error> {
        let normalized = normalize_cargo_subcommand_args(args.iter().copied());
        Cli::try_parse_from(normalized)
    }

    #[test]
    fn parses_both_cargo_and_direct_gui_invocations() {
        let via_cargo = parse(&["cargo-berkelium", "berkelium"]).unwrap();
        let direct = parse(&["cargo-berkelium"]).unwrap();
        assert_eq!(via_cargo, direct);
        assert_eq!(via_cargo.command, None);
        assert_eq!(via_cargo.ui_port, 4173);
        assert!(!via_cargo.no_open);

        let custom = parse(&["cargo-berkelium", "berkelium", "--ui-port", "0", "--no-open"]).unwrap();
        assert_eq!(custom.ui_port, 0);
        assert!(custom.no_open);
    }

    #[test]
    fn parses_all_cli_subcommands_and_rejects_missing_args() {
        assert_eq!(
            parse(&["cargo-berkelium", "berkelium", "serve"]).unwrap().command,
            Some(Command::Serve)
        );
        assert_eq!(
            parse(&["cargo-berkelium", "serve"]).unwrap().command,
            Some(Command::Serve)
        );
        assert_eq!(
            parse(&["cargo-berkelium", "berkelium", "list"]).unwrap().command,
            Some(Command::List)
        );
        assert_eq!(
            parse(&[
                "cargo-berkelium",
                "berkelium",
                "pull",
                "litert-community/gemma",
                "--file",
                "model.litertlm",
                "--alias",
                "gemma",
            ])
            .unwrap()
            .command,
            Some(Command::Pull {
                repo_id: "litert-community/gemma".to_string(),
                file: Some("model.litertlm".to_string()),
                alias: Some("gemma".to_string()),
            })
        );
        assert_eq!(
            parse(&["cargo-berkelium", "berkelium", "rm", "gemma"]).unwrap().command,
            Some(Command::Rm {
                model_id: "gemma".to_string(),
            })
        );

        assert!(parse(&["cargo-berkelium", "berkelium", "pull"]).is_err());
        assert!(parse(&["cargo-berkelium", "berkelium", "unknown"]).is_err());
    }
}
