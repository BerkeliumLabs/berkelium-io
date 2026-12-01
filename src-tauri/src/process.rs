use std::future::Future;
use std::pin::Pin;
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone)]
pub struct CommandOutput {
    pub status_code: Option<i32>,
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Builds a `tokio::process::Command` configured to suppress console windows on Windows
/// and use piped stdout/stderr.
pub fn hidden_tokio_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Terminates a process and its descendant process tree by PID.
pub fn kill_process_tree_by_pid(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .output();
    }
}

/// Abstraction over process execution so prerequisite detection and installation
/// can be unit-tested without hitting the network or host binaries.
pub trait CommandRunner: Send + Sync {
    fn run_capture<'a>(
        &'a self,
        program: &'a str,
        args: &'a [&'a str],
        timeout: Duration,
    ) -> BoxFuture<'a, Result<CommandOutput, String>>;

    fn run_streaming<'a>(
        &'a self,
        program: &'a str,
        args: &'a [&'a str],
        on_line: Box<dyn FnMut(String) + Send + 'a>,
    ) -> BoxFuture<'a, Result<CommandOutput, String>>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct TokioCommandRunner;

impl CommandRunner for TokioCommandRunner {
    fn run_capture<'a>(
        &'a self,
        program: &'a str,
        args: &'a [&'a str],
        timeout: Duration,
    ) -> BoxFuture<'a, Result<CommandOutput, String>> {
        Box::pin(async move {
            let mut cmd = hidden_tokio_command(program);
            cmd.args(args);
            cmd.kill_on_drop(true);

            let child = cmd
                .spawn()
                .map_err(|err| format!("failed to spawn `{program}`: {err}"))?;

            let output = tokio::time::timeout(timeout, child.wait_with_output())
                .await
                .map_err(|_| format!("command `{program}` timed out after {}s", timeout.as_secs()))?
                .map_err(|err| format!("failed waiting for `{program}`: {err}"))?;

            Ok(CommandOutput {
                status_code: output.status.code(),
                success: output.status.success(),
                stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
                stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            })
        })
    }

    fn run_streaming<'a>(
        &'a self,
        program: &'a str,
        args: &'a [&'a str],
        mut on_line: Box<dyn FnMut(String) + Send + 'a>,
    ) -> BoxFuture<'a, Result<CommandOutput, String>> {
        Box::pin(async move {
            let mut cmd = hidden_tokio_command(program);
            cmd.args(args);
            cmd.kill_on_drop(true);

            let mut child = cmd
                .spawn()
                .map_err(|err| format!("failed to spawn `{program}`: {err}"))?;

            let (tx, mut rx) = mpsc::unbounded_channel::<(bool, String)>();

            let stdout_task = child.stdout.take().map(|stdout| {
                let tx = tx.clone();
                tokio::spawn(async move {
                    let mut lines = BufReader::new(stdout).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        let _ = tx.send((false, line));
                    }
                })
            });

            let stderr_task = child.stderr.take().map(|stderr| {
                let tx = tx.clone();
                tokio::spawn(async move {
                    let mut lines = BufReader::new(stderr).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        let _ = tx.send((true, line));
                    }
                })
            });

            drop(tx);

            let mut stdout_buf = String::new();
            let mut stderr_buf = String::new();
            while let Some((is_err, line)) = rx.recv().await {
                if is_err {
                    stderr_buf.push_str(&line);
                    stderr_buf.push('\n');
                } else {
                    stdout_buf.push_str(&line);
                    stdout_buf.push('\n');
                }
                on_line(line);
            }

            if let Some(task) = stdout_task {
                let _ = task.await;
            }
            if let Some(task) = stderr_task {
                let _ = task.await;
            }

            let status = child
                .wait()
                .await
                .map_err(|err| format!("failed waiting for `{program}`: {err}"))?;

            Ok(CommandOutput {
                status_code: status.code(),
                success: status.success(),
                stdout: stdout_buf,
                stderr: stderr_buf,
            })
        })
    }
}
