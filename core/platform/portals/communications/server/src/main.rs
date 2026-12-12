//! The Communications portal (communications.dashapp.cloud). Its behaviour is its definition, `../portal.json`.

fn main() -> std::process::ExitCode {
    portal_engine::run(include_str!("../../portal.json"))
}
