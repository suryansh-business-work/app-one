#![forbid(unsafe_code)]
use std::process::ExitCode;

#[tokio::main]
async fn main() -> ExitCode {
    hello_world_server::app::init_tracing();
    match hello_world_server::app::run_from_env().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            tracing::error!(error = %e, "hello-world-server stopped");
            ExitCode::FAILURE
        }
    }
}
