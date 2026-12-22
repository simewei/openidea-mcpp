//! MCPP's four-part release numbers and the CLI used by project tools.
use crate::cli_process::{CliTool, Decoding};
use crate::{CancellationToken, IdeError, IdeResult};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

pub const MIN_VERSION: &str = "2026.12.20.2";

fn parse_version(output: &str) -> Option<&str> {
    output.lines().find_map(|line| {
        let mut words = line.split_whitespace();
        let first = words.next()?;
        let version = if first.eq_ignore_ascii_case("mcpp") { words.next()? } else { first };
        let version = version.strip_prefix('v').unwrap_or(version);
        let mut parts = version.split('.');
        (parts.clone().count() == 4 && parts.all(|p| p.parse::<u32>().is_ok())).then_some(version)
    })
}

/// Run in the caller's directory and environment so version managers select the same CLI.
pub fn version(mut command: Command, cancel: Option<&CancellationToken>) -> IdeResult<String> {
    command.arg("--version");
    let result = CliTool::new("mcpp", Decoding::Utf8Lossy).run(command, Duration::from_secs(5), cancel);
    if cancel.is_some_and(CancellationToken::is_cancelled) {
        return Err(IdeError::cancelled());
    }
    result
        .ok()
        .filter(|out| out.success)
        .and_then(|out| parse_version(&out.stdout).or_else(|| parse_version(&out.stderr)).map(str::to_owned))
        .ok_or_else(|| {
            IdeError::unavailable(format!(
                "Could not read the MCPP version. Check the mcpp path and install MCPP {MIN_VERSION} or later."
            ))
        })
}

pub fn require(command: Command, cancel: Option<&CancellationToken>) -> IdeResult<()> {
    let found = version(command, cancel)?;
    check_version(&found)
}

pub fn check_version(found: &str) -> IdeResult<()> {
    if crate::updates::is_newer(MIN_VERSION, found) {
        return Err(IdeError::unavailable(format!(
            "Found MCPP {found}. OpenIDEA requires MCPP {MIN_VERSION} or later. Upgrade MCPP or change its path in Settings."
        )));
    }
    Ok(())
}

pub fn checked_path(root: &Path, configured: Option<&Path>, cancel: Option<&CancellationToken>) -> IdeResult<PathBuf> {
    let path = crate::tool_path::search_path_in(root);
    let program = configured
        .map(Path::to_owned)
        .or_else(|| crate::tool_path::find_command("mcpp", &path, root))
        .ok_or_else(|| IdeError::unavailable(format!("Install MCPP {MIN_VERSION} or later and add mcpp to PATH.")))?;
    let mut cmd = Command::new(&program);
    cmd.current_dir(root).env("PATH", path);
    require(cmd, cancel)?;
    Ok(program)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcpp_release_numbers() {
        for (output, supported) in [
            ("mcpp 2026.12.13.2", false),
            ("mcpp 2026.12.20.1", false),
            ("mcpp 2026.12.20.2\n", true),
            ("mcpp 2026.12.20.10", true),
            ("mcpp v2027.1.1.1", true),
        ] {
            let version = parse_version(output).unwrap();
            assert_eq!(check_version(version).is_ok(), supported);
        }
        for output in ["", "mcpp unknown", "mcpp 2026.12.20", "xlings 2026.12.21.1", "mcpp 2026.12.20.2-rc"] {
            assert_eq!(parse_version(output), None);
        }
    }
}
