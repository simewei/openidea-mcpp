//! File › New Project (`ide-scaffold`). Its commands run in Restricted Mode: New Project writes
//! only where the user chose and runs no code of an open project.
use super::{blocking, blocking_value};
use crate::Host;
use crate::ops::Channel;
use ide_command::command;

use ide_core::{IdeResult, IpcPath, RequestId};
use ide_scaffold::{CreateRequest, Field, GeneratorInfo, Requirement, ScaffoldEvent, Values};
use std::path::PathBuf;

/// The project generators File › New Project offers, in list order.
#[command(trust = always)]
pub fn scaffold_catalog() -> Vec<GeneratorInfo> {
    ide_scaffold::catalog()
}

/// The fields a generator's project service adds for `values`; cancellable with
/// `cancel_request(request)`.
#[command(trust = always)]
pub async fn scaffold_options(
    host: &Host,
    generator: String,
    values: Values,
    request: RequestId,
) -> IdeResult<Vec<Field>> {
    // Spring Initializr's Boot versions and dependencies…; empty for other generators.
    let cancel = host.begin_request(request);
    let result = blocking(move || ide_scaffold::options(&generator, &values, &cancel)).await;
    host.end_request(request);
    result
}

/// The programs a generator needs for `values`, and whether they are installed.
#[command(trust = always)]
pub async fn scaffold_requirements(host: &Host, generator: String, values: Values) -> IdeResult<Vec<Requirement>> {
    let configured = configured_goroot(host);
    blocking(move || {
        let goroot = goroot(configured, &generator, &values);
        ide_scaffold::requirements(&generator, &values, goroot.as_deref())
    })
    .await
}

/// Installed native toolchains, default first. None means that MCPP could not report its inventory.
#[command(trust = outside_restricted)]
pub async fn scaffold_mcpp_toolchains() -> IdeResult<Option<Vec<String>>> {
    blocking_value(|| {
        let search = ide_core::process::host_var_os("PATH")?;
        let program = ide_core::process::find_executable("mcpp", &search)?;
        installed_toolchains(&program, &search)
    })
    .await
}

pub(super) fn installed_toolchains(program: &std::path::Path, search: &std::ffi::OsStr) -> Option<Vec<String>> {
    // Keep the query independent of project manifests and build scripts.
    let dir = tempfile::tempdir().ok()?;
    let mut command = std::process::Command::new(program);
    command.current_dir(dir.path()).env("PATH", search);
    ide_core::mcpp::require(command, None).ok()?;
    let mut command = std::process::Command::new(program);
    command.current_dir(dir.path()).env("PATH", search).args(["toolchain", "list", "--format", "json"]);
    let (ok, output) = ide_tools::run_quiet(command, std::time::Duration::from_secs(10))?;
    ok.then(|| native_toolchains(&output)).flatten()
}

// MCPP machine output, mcpp.toolchain.list. An available cross target need not be installed.
fn native_toolchains(output: &str) -> Option<Vec<String>> {
    let report: serde_json::Value = serde_json::Deserializer::from_str(output).into_iter().next()?.ok()?;
    if report["kind"] != "mcpp.toolchain.list" {
        return None;
    }
    let data = &report["data"];
    let host = data["host"].as_str()?;
    let mut names = Vec::new();
    for row in data["targets"].as_array()? {
        if row["status"] != "installed" || (row["target"] != host && row["note"] != "host") {
            continue;
        }
        let name = row["toolchain"].as_str()?.trim().to_owned();
        if !name.is_empty() && !names.contains(&name) {
            if row["default"] == true {
                names.insert(0, name);
            } else {
                names.push(name);
            }
        }
    }
    Some(names)
}

/// The GOROOT chosen in the global settings (those of new projects).
fn configured_goroot(host: &Host) -> Option<PathBuf> {
    host.global_settings.read_effective(|s| ide_sdk::apply::absolute_setting_path(&s.languages.go.goroot))
}

/// The Go a generator that needs `go` runs: the GOROOT chosen in Settings; else `go` from `PATH`,
/// where a version manager picks it for the target folder; else, with no `go` on `PATH` (an app
/// started from the Dock or Finder), the first Go install found on this machine, as listed in
/// Settings › Languages › Go. Blocking: detection runs `go version`.
fn goroot(configured: Option<PathBuf>, generator: &str, values: &Values) -> Option<PathBuf> {
    configured.or_else(|| {
        if !ide_scaffold::needs_program(generator, values, "go") {
            return None;
        }
        let path = ide_core::process::host_var_os("PATH").unwrap_or_default();
        if ide_core::process::find_executable("go", &path).is_some() {
            return None;
        }
        ide_sdk::detect(ide_sdk::SdkKind::Go, None).into_iter().find_map(|sdk| sdk.home.map(IpcPath::into_path_buf))
    })
}

/// Whether a project named `name` cannot be created in `location`: something other than an
/// empty folder is already there.
#[command(trust = always)]
pub async fn scaffold_target_taken(location: PathBuf, name: String) -> IdeResult<bool> {
    blocking_value(move || ide_scaffold::target_taken(&location.join(name.trim()))).await
}

/// The first of `base`, `base1`, `base2`, … that names nothing in `location` yet.
#[command(trust = always)]
pub async fn scaffold_free_name(location: PathBuf, base: String) -> IdeResult<String> {
    blocking_value(move || ide_scaffold::free_name(&location, &base)).await
}

/// Creates a project, streaming progress through `on_event`, and returns its directory,
/// trusted. Cancellable with `cancel_request(request)`; a failed or cancelled run leaves nothing.
#[command(trust = always)]
pub async fn scaffold_create(
    host: &Host,
    req: CreateRequest,
    request: RequestId,
    on_event: Channel<ScaffoldEvent>,
) -> IdeResult<IpcPath> {
    // Trusted because the user just created it; a failed or cancelled run leaves no files behind.
    let cancel = host.begin_request(request);
    let configured = configured_goroot(host);
    let result = blocking(move || {
        let goroot = goroot(configured, &req.generator, &req.values);
        ide_scaffold::create(&req, goroot.as_deref(), &cancel, &|e| {
            let _ = on_event.send(e);
        })
    })
    .await;
    host.end_request(request);
    let dir = result?;
    host.set_project_trust(&dir, true, false).await?;
    Ok(dir.into())
}

ide_command::domain!(
    scaffold:
    scaffold_catalog,
    scaffold_create,
    scaffold_free_name,
    scaffold_mcpp_toolchains,
    scaffold_options,
    scaffold_requirements,
    scaffold_target_taken,
);

#[cfg(test)]
mod tests {
    use super::native_toolchains;

    #[test]
    fn mcpp_native_toolchains() {
        let report = |targets| {
            format!(r#"{{"kind":"mcpp.toolchain.list","data":{{"host":"aarch64-macos","targets":[{targets}]}}}}"#)
        };
        assert_eq!(native_toolchains(&report("")), Some(vec![]));
        assert_eq!(native_toolchains("not a report"), None);
        assert_eq!(
            native_toolchains(&report(
                r#"
            {"target":"aarch64-macos","status":"available","toolchain":"llvm 23"},
            {"target":"other","status":"installed","toolchain":"gcc 16"},
            {"target":"aarch64-macos","status":"installed","toolchain":"llvm 20"},
            {"target":"aarch64-macos","status":"installed","toolchain":"llvm 22","default":true}
        "#
            )),
            Some(vec!["llvm 22".to_owned(), "llvm 20".to_owned()])
        );
    }
}
