#![forbid(unsafe_code)]
use std::process::ExitCode;

#[tokio::main]
async fn main() -> ExitCode {
    dashapp_server::app::init_tracing();
    match dashapp_server::app::run_from_env().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            tracing::error!(error = %e, "dashapp-server stopped");
            ExitCode::FAILURE
        }
    }
}
