// The official mcppls payload starts through okrun, with the language server image first.
use std::process::Command;

fn main() -> std::io::Result<()> {
    let exe = std::env::current_exe()?;
    let payload = exe.parent().unwrap().parent().unwrap().join("payload");
    let status = Command::new(payload.join("libexec/okrun/windows-x86_64/okrun.exe"))
        .arg(payload.join("bin/mcppls.okb"))
        .args(std::env::args_os().skip(1))
        .status()?;
    std::process::exit(status.code().unwrap_or(1));
}
