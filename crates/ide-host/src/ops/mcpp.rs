//! MCPP project operations. The editor owns trust and process lifetime; mcpp-ide
//! owns the catalogue and writes manifests (mcpp-community/mcpp-ide, protocol 2).
mod mtest;
mod profile;
pub use profile::McppProfile;

use crate::{Host, Project};
use ide_build::compile::{BuildEvent, BuildKind, BuildMessage, BuildResult, BuildSystem};
use ide_command::command;
use ide_core::{CancellationToken, IdeError, IdeResult, Pos, Range, RequestId, Severity, project_dir, project_roots};
use ide_jsonrpc::Peer;
use ide_run::RunConfig;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use std::time::Duration;
use tokio::sync::broadcast;

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct McppLibrary {
    identity: String,
    description: String,
    versions: Vec<String>,
    index: String,
    licenses: Vec<String>,
    repo: Option<String>,
    latest: Option<String>,
}

#[derive(Serialize, specta::Type)]
pub struct McppCatalog {
    pub packages: Vec<McppLibrary>,
    pub indexes: Vec<String>,
    pub total: u64,
}

#[derive(serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum McppView {
    Modules,
    Packages,
    Cache,
    Summary,
}

#[command(trust = trusted)]
pub async fn mcpp_view(
    host: &Host,
    window: &str,
    root: PathBuf,
    view: McppView,
    request: RequestId,
) -> IdeResult<String> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    let method = match view {
        McppView::Modules => "mcpp-ide/graph/modules",
        McppView::Packages => {
            if !project_roots::uses_mcpp(&root) {
                return Err(IdeError::invalid("Select MCPP for this project first"));
            }
            return super::blocking(move || package_graph(&root).map(|graph| graph.to_string())).await;
        }
        McppView::Cache => "mcpp-ide/cache/inventory",
        McppView::Summary => "mcpp-ide/project/summary",
    };
    let token = host.begin_project_request(window, request);
    let result = async {
        let session = project.mcpp.get(&project, &root, &token).await?;
        let response = session.request(method, json!({"root":root}), &token).await?;
        Ok(response.to_string())
    }
    .await;
    host.end_request(request);
    result
}

async fn checked_root(host: &Host, window: &str, root: PathBuf) -> IdeResult<PathBuf> {
    host.require_trust(window)?;
    let path = super::fs::fs_canonicalize(host, window, root).await?.to_path_buf();
    if !path.join("mcpp.toml").is_file() {
        return Err(IdeError::invalid("Missing mcpp.toml"));
    }
    Ok(path)
}

#[command(trust = trusted)]
pub async fn mcpp_select_build_system(host: &Host, window: &str, root: PathBuf, system: String) -> IdeResult<()> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    if !matches!(system.as_str(), "mcpp" | "cmake") || !root.join("CMakeLists.txt").is_file() {
        return Err(IdeError::invalid("Select MCPP or CMake in a mixed project"));
    }
    let current = project.clone();
    host.blocking(move || {
        project.require_trust()?;
        let folder = root.join(project_dir::DIR);
        std::fs::create_dir_all(&folder)?;
        if !dunce::canonicalize(&folder)?.starts_with(&root) {
            return Err(IdeError::invalid("Project settings folder is outside the project"));
        }
        ide_vfs::write_atomic(&project_dir::path(&root, "build-system.local"), system.as_bytes())?;
        project.run_configs_flight.invalidate();
        if let Some(session) = project.mcpp.sessions.lock().remove(&root) {
            session.peer.kill();
        }
        Ok(())
    })
    .await?;
    current.documents.redetect_languages();
    current.lsp.reconfigure().await;
    Ok(())
}

pub(crate) struct Backend {
    sessions: Arc<parking_lot::Mutex<HashMap<PathBuf, Arc<Session>>>>,
    starting: parking_lot::Mutex<HashMap<PathBuf, Weak<tokio::sync::Mutex<()>>>>,
    listings: tokio::sync::Semaphore,
    profiles: profile::ProfileStore,
    edits: parking_lot::Mutex<HashMap<PathBuf, Weak<tokio::sync::Mutex<()>>>>,
}

impl Backend {
    pub(crate) fn new(data: &Path, project_key: &str) -> Self {
        Self {
            profiles: profile::ProfileStore::new(data, project_key),
            edits: Default::default(),
            sessions: Default::default(),
            starting: Default::default(),
            listings: tokio::sync::Semaphore::new(2),
        }
    }
}

struct Session {
    last_use: parking_lot::Mutex<tokio::time::Instant>,
    peer: Peer,
    streaming_launch: bool,
    tools: [Option<PathBuf>; 2],
    events: broadcast::Sender<Value>,
}

struct Notifications(broadcast::Sender<Value>, ide_core::SharedSink);

impl ide_jsonrpc::Handler for Notifications {
    fn on_notification(&self, method: &str, mut params: Value) {
        if matches!(method, "mcpp-ide/result/changed" | "mcpp-ide/manifest/changed")
            && let Some(root) = params["root"].as_str()
        {
            self.1.emit(ide_core::IdeEvent::McppChanged {
                root: root.into(),
                kind: if method == "mcpp-ide/manifest/changed" { "manifest" } else { "result" }.into(),
            });
        } else if let Some(event) = method.strip_prefix("mcpp-ide/job/")
            && params.is_object()
        {
            params["event"] = json!(event);
            let _ = self.0.send(params);
        }
    }

    fn on_request(&self, method: &str, _: Value) -> Result<Value, (i64, String)> {
        Err((ide_jsonrpc::codes::METHOD_NOT_FOUND, method.to_string()))
    }
}

async fn checked_cli(root: &Path, configured: Option<PathBuf>, token: &CancellationToken) -> IdeResult<PathBuf> {
    let (dir, cancel) = (root.to_owned(), token.clone());
    super::blocking(move || ide_core::mcpp::checked_path(&dir, configured.as_deref(), Some(&cancel))).await
}

fn operation_lock(
    locks: &parking_lot::Mutex<HashMap<PathBuf, Weak<tokio::sync::Mutex<()>>>>,
    dir: &Path,
) -> Arc<tokio::sync::Mutex<()>> {
    let mut entries = locks.lock();
    entries.retain(|_, lock| lock.strong_count() > 0);
    let slot = entries.entry(dir.to_owned()).or_default();
    slot.upgrade().unwrap_or_else(|| {
        let lock = Arc::new(tokio::sync::Mutex::new(()));
        *slot = Arc::downgrade(&lock);
        lock
    })
}

impl Backend {
    pub(super) fn profile(&self, root: &Path) -> McppProfile {
        self.profiles.get(root)
    }

    pub(crate) fn stop(&self) {
        for (_, session) in self.sessions.lock().drain() {
            session.peer.kill();
        }
    }

    async fn get(&self, project: &Project, root: &Path, token: &CancellationToken) -> IdeResult<Arc<Session>> {
        // A slow handshake must not block a different member.
        let lock = operation_lock(&self.starting, root);
        let _starting = tokio::select! {
            _ = token.cancelled() => return Err(IdeError::cancelled()),
            guard = lock.lock() => guard,
        };
        project.require_trust()?;
        if !project_roots::uses_mcpp(root) {
            return Err(IdeError::invalid("This project does not use MCPP"));
        }
        let settings = project.settings.effective();
        let configured = ide_sdk::apply::tool_command(&project.root, &settings, "mcpp");
        let cli = checked_cli(root, configured, token).await?;
        project.require_trust()?;
        let tools = [ide_sdk::apply::tool_command(&project.root, &settings, "mcpp-ide"), Some(cli)];
        if let Some(session) = self.sessions.lock().get(root)
            && session.tools == tools
            && !session.peer.is_closed()
        {
            *session.last_use.lock() = tokio::time::Instant::now();
            return Ok(session.clone());
        }
        let (events, _) = broadcast::channel(1024);
        let program = tools[0].as_deref().unwrap_or_else(|| Path::new("mcpp-ide"));
        let peer = Peer::spawn(
            &program.to_string_lossy(),
            &["serve".into()],
            root,
            &[],
            Arc::new(Notifications(events.clone(), project.sink.clone())),
            Box::new(|line| tracing::debug!("mcpp-ide: {line}")),
        )
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                IdeError::missing_tool("mcpp-ide")
            } else {
                IdeError::unavailable(format!("Cannot start mcpp-ide: {e}"))
            }
        })?;

        let uri = url::Url::from_directory_path(root).map_err(|_| IdeError::invalid("Invalid MCPP directory"))?;
        let mut options = json!({"editor":"cli","trusted":true,"mcpplsServes":false});
        if let Some(path) = &tools[1] {
            options["settings"] = json!({"mcpp.path":path});
        }
        let init = json!({
            "processId": std::process::id(), "clientInfo":{"name":"OpenIDEA MCPP Edition"},
            "capabilities":{}, "rootUri":uri.as_str(),
            "workspaceFolders":[{"name":root.file_name().unwrap_or_default().to_string_lossy(), "uri":uri.as_str()}],
            "initializationOptions":options
        });
        let result: Value =
            tokio::time::timeout(Duration::from_secs(20), peer.request("initialize", init, Some(token.clone())))
                .await
                .map_err(|_| IdeError::unavailable("mcpp-ide initialization timed out"))??;
        let streaming_launch = result["series"] == "1.6";
        if result["protocol"] != 2 || (!streaming_launch && result["serverInfo"]["version"] != "0.2.0") {
            return Err(IdeError::unavailable("Install mcpp-ide 1.6.x (protocol 2)"));
        }
        let session = Arc::new(Session {
            last_use: parking_lot::Mutex::new(tokio::time::Instant::now()),
            peer,
            events,
            streaming_launch,
            tools,
        });
        session.peer.notify("initialized", json!({}))?;
        let mut sessions = self.sessions.lock();
        project.require_trust()?;
        if token.is_cancelled() || project.closed.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        sessions.insert(root.to_owned(), session.clone());
        let (pool, owner, dir) = (Arc::downgrade(&self.sessions), Arc::downgrade(&session), root.to_owned());
        tokio::spawn(async move {
            const IDLE: Duration = Duration::from_secs(60);
            let mut wait = IDLE;
            loop {
                tokio::time::sleep(wait).await;
                let Some(pool) = pool.upgrade() else { return };
                let mut sessions = pool.lock();
                let Some(current) = sessions.get(&dir) else { return };
                if !Weak::ptr_eq(&owner, &Arc::downgrade(current)) {
                    return;
                }
                // Every in-flight request and job holds its own reference.
                if Arc::strong_count(current) > 1 {
                    wait = IDLE;
                    continue;
                }
                wait = IDLE.saturating_sub(current.last_use.lock().elapsed());
                if wait.is_zero() {
                    current.peer.kill();
                    sessions.remove(&dir);
                    return;
                }
            }
        });
        Ok(session)
    }
}

impl Session {
    async fn request(&self, method: &str, params: Value, token: &CancellationToken) -> IdeResult<Value> {
        Ok(self.peer.request(method, params, Some(token.clone())).await?)
    }

    async fn job(
        &self,
        method: &str,
        params: Value,
        token: &CancellationToken,
        mut update: impl FnMut(&Value),
    ) -> IdeResult<Value> {
        // A fast job may finish before the reply carrying its jobId arrives.
        let mut events = self.events.subscribe();
        let started = self.request(method, params, token).await?;
        let id = started["jobId"].as_str().ok_or_else(|| IdeError::invalid("Missing MCPP job ID"))?;
        loop {
            tokio::select! {
                biased;
                _ = token.cancelled() => {
                    let _ = tokio::time::timeout(Duration::from_secs(2), self.peer.request::<_, Value>(
                        "mcpp-ide/job/cancel", json!({"jobId":id}), None)).await;
                    return Err(IdeError::cancelled());
                }
                _ = self.peer.closed() => return Err(IdeError::unavailable("mcpp-ide exited")),
                message = events.recv() => {
                    let Ok(event) = message else {
                        let _ = tokio::time::timeout(Duration::from_secs(2), self.peer.request::<_, Value>(
                            "mcpp-ide/job/cancel", json!({"jobId":id}), None)).await;
                        return Err(IdeError::unavailable("Lost MCPP job events. Check the project before retrying."));
                    };
                    if event["jobId"] != id { continue; }
                    if event["event"] == "finished" {
                        if matches!(event["status"].as_str(), Some("cancelled" | "superseded")) {
                            return Err(IdeError::cancelled());
                        }
                        return Ok(event);
                    }
                    update(&event);
                }
            }
        }
    }
}

#[command(trust = trusted)]
pub async fn mcpp_build_result(
    host: &Host,
    window: &str,
    root: PathBuf,
    previous: Option<String>,
) -> IdeResult<Option<ide_run::mcpp::McppBuildRecord>> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    if !root.starts_with(project.root_of(&root)) {
        return Err(IdeError::invalid("MCPP root outside project"));
    }
    super::blocking(move || {
        project.require_trust()?;
        let record = ide_run::mcpp::McppBuildRecord::read(&root, previous.as_deref());
        // Protocol 2 caches the database per session. A shared result invalidates
        // only its participating sessions. Running jobs retain their own Arc.
        if let Some(result) = &record
            && result.status == "ok"
        {
            let mut sessions = project.mcpp.sessions.lock();
            for member in result.packages.iter().flatten() {
                if member.as_ref() != root {
                    sessions.remove(member.as_ref());
                }
            }
        }
        Ok(record)
    })
    .await
}

#[command(trust = trusted)]
pub async fn mcpp_profiles(host: &Host, window: &str) -> IdeResult<BTreeMap<String, McppProfile>> {
    let project = host.project(window)?;
    project.require_trust()?;
    let values = project.mcpp.profiles.values.lock().clone();
    Ok(values)
}

#[command(trust = trusted)]
pub async fn mcpp_select_profile(host: &Host, window: &str, root: PathBuf, profile: McppProfile) -> IdeResult<()> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    super::blocking(move || {
        project.require_trust()?;
        if !root.starts_with(project.root_of(&root))
            || !project_roots::uses_mcpp(&root)
            || ide_run::mcpp::virtual_workspace(&root)
        {
            return Err(IdeError::invalid("Select an MCPP workspace member before building"));
        }
        project.mcpp.profiles.select(&root, profile)?;
        project.sink.emit(ide_core::IdeEvent::McppChanged { root: root.into(), kind: "profile".into() });
        Ok(())
    })
    .await
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct McppEnvironment {
    pub default_profile: Option<String>,
    pub toolchain: Option<String>,
    pub inherited: bool,
    pub installed: Option<Vec<String>>,
    pub host: String,
    pub compiler: Option<String>,
    pub platform: Option<String>,
}

fn manifest_table(root: &Path) -> Option<toml::Table> {
    std::fs::read_to_string(root.join("mcpp.toml")).ok()?.parse().ok()
}

#[command(trust = trusted)]
pub async fn mcpp_environment(host: &Host, window: &str, root: PathBuf) -> IdeResult<McppEnvironment> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    super::blocking(move || {
        project.require_trust()?;
        let boundary = project.root_of(&root);
        if !root.starts_with(&boundary) || !project_roots::uses_mcpp(&root) {
            return Err(IdeError::invalid("Select MCPP for this project first"));
        }
        let ws = ide_run::mcpp::workspace_for(&root, &boundary);
        let manifest = manifest_table(&root).unwrap_or_default();
        let build = manifest.get("build");
        let default_profile = build
            .and_then(|b| b.get("default-profile").or_else(|| b.get("profile")))
            .and_then(toml::Value::as_str)
            .map(str::to_owned);
        let local = manifest.get("toolchain").and_then(|t| t.get("default")).and_then(toml::Value::as_str);
        let workspace = ws.and_then(manifest_table);
        let shared = workspace.as_ref().and_then(|t| t.get("workspace")?.get("toolchain")?.get("default")?.as_str());
        let search = ide_core::tool_path::search_path_in(&root);
        let program = ide_sdk::apply::tool_command(&project.root, &project.settings.effective(), "mcpp")
            .or_else(|| ide_core::tool_path::find_command("mcpp", &search, &root));
        let installed = program.and_then(|p| super::scaffold::installed_toolchains(&p, &search));
        let record = ide_run::mcpp::McppBuildRecord::read(ws.unwrap_or(&root), None);
        let output = record
            .as_ref()
            .filter(|r| r.packages.iter().flatten().any(|dir| dir.as_ref() == root))
            .and_then(|r| r.output.as_deref());
        let compiler = output.and_then(|dir| {
            let path = dir.join("toolchain");
            if path.is_symlink() {
                return None;
            }
            std::fs::read_to_string(path)
                .ok()?
                .lines()
                .find_map(|line| line.strip_prefix("compiler ").map(str::to_owned))
        });
        let platform = output.and_then(|dir| dir.parent()?.file_name()?.to_str()).map(str::to_owned);
        Ok(McppEnvironment {
            default_profile,
            toolchain: local.or(shared).map(str::to_owned),
            inherited: local.is_none() && shared.is_some(),
            installed,
            host: format!("{}-{}", std::env::consts::ARCH, std::env::consts::OS),
            compiler,
            platform,
        })
    })
    .await
}

/// Static membership is independent of hidden run configurations. Only inspect the window's own roots.
#[command(trust = always)]
pub async fn mcpp_members(host: &Host, window: &str) -> IdeResult<Vec<ide_run::mcpp::McppMember>> {
    let project = host.project(window)?;
    super::blocking(move || {
        let mut all = Vec::new();
        for root in std::iter::once(project.root.clone()).chain(project.attached_roots()) {
            let settings = if root == project.root {
                project.settings.effective()
            } else {
                project.settings.for_project(&root).effective()
            };
            let excluded = crate::project::excluded_dir_matcher(&root, &settings);
            all.extend(ide_run::mcpp::members(&root, &|dir| {
                dir.strip_prefix(&root).is_ok_and(|rel| !rel.as_os_str().is_empty() && excluded.is_match(rel))
            }));
        }
        Ok(all)
    })
    .await
}

/// Protocol 2 test/list returns a program and all its source files, including
/// multi-file tests. Keep the member's aggregate test command if listing fails.
/// Expand one detected test action, keeping its owner, workspace prefix and configuration ID.
#[command(trust = trusted)]
pub async fn mcpp_test_programs(
    host: &Host,
    window: &str,
    base: RunConfig,
    request: RequestId,
) -> IdeResult<Vec<RunConfig>> {
    let project = host.project(window)?;
    let cwd = base.cwd.as_deref().ok_or_else(|| IdeError::invalid("Missing MCPP member"))?;
    if !base.detected
        || base.kind != "mcpp"
        || base.args != ["test"]
        || base.command != "mcpp"
        || base.extras.params.get("mcppRoot") != Some(&ide_core::ipc_path::to_ipc(cwd))
    {
        return Err(IdeError::invalid("Expected an MCPP member test configuration"));
    }
    let dir = checked_root(host, window, cwd.to_owned()).await?;
    let root = project.root.clone();
    let member = dir.clone();
    let Some(suppressed) = super::blocking(move || {
        if !member.join("tests").is_dir() && !member.join("test").is_dir() {
            return Ok(None);
        }
        if ide_run::mcpp::virtual_workspace(&member) {
            return Err(IdeError::invalid("Select an MCPP workspace member first"));
        }
        ide_run::load_suppressed_config_ids(&root).map(Some)
    })
    .await?
    else {
        return Ok(Vec::new());
    };
    let token = host.begin_project_request(window, request);
    let list = async {
        let _slot = tokio::select! {
            _ = token.cancelled() => return Err(IdeError::cancelled()),
            slot = project.mcpp.listings.acquire() => slot.map_err(|_| IdeError::cancelled())?,
        };
        let session = project.mcpp.get(&project, &dir, &token).await?;
        session.request("mcpp-ide/test/list", json!({"root":dir}), &token).await
    };
    let result = tokio::time::timeout(Duration::from_secs(20), list).await;
    host.end_request(request);
    let data = result.map_err(|_| {
        token.cancel();
        IdeError::unavailable("MCPP test discovery timed out")
    })??;
    project.require_trust()?;
    if token.is_cancelled() || project.closed.is_cancelled() || !Arc::ptr_eq(&project, &host.project(window)?) {
        return Err(IdeError::cancelled());
    }
    let tests = data["tests"].as_array().ok_or_else(|| IdeError::invalid("Invalid MCPP test list"))?;
    let mut configs = Vec::new();
    let dir = dir.as_path();
    for item in tests {
        let Some(name) = item["test"].as_str().filter(|s| !s.is_empty() && !s.starts_with('-')) else { continue };
        let files: std::collections::BTreeSet<_> = item["files"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .chain(item["main"].as_str())
            .filter(|p| !p.is_empty())
            .map(|p| project_roots::resolve(dir, Path::new(p)))
            .filter(|p| p.starts_with(dir))
            .map(|p| ide_core::ipc_path::to_ipc(&p))
            .collect();
        if files.is_empty() {
            continue;
        }
        let id = format!("{}:program:{name}", base.id);
        if suppressed.contains(&id) {
            continue;
        }
        let encoded = json!(files).to_string();
        let mut config = base.clone();
        config.id = id;
        config.name = format!("{} · {name}", base.name);
        config.args.push(name.to_owned());
        config.extras.params.insert("mcppTest".into(), name.to_owned());
        config.extras.params.insert("mcppFiles".into(), encoded);
        configs.push(config);
    }
    Ok(configs)
}

#[command(trust = trusted)]
pub async fn mcpp_library_search(
    host: &Host,
    window: &str,
    root: PathBuf,
    keyword: String,
    index: Option<String>,
    request: RequestId,
) -> IdeResult<McppCatalog> {
    let project = host.project(window)?;
    let root = checked_root(host, window, root).await?;
    let token = host.begin_project_request(window, request);
    let result = async {
        let session = project.mcpp.get(&project, &root, &token).await?;
        let mut params = json!({"root":root,"keyword":keyword,"limit":100});
        if let Some(index) = index {
            params["index"] = json!(index);
        }
        let response = session.request("mcpp-ide/library/search", params, &token).await?;
        let packages = response["packages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|item| {
                if item["kind"] != "package" {
                    return None;
                }
                Some(McppLibrary {
                    identity: item["identity"].as_str()?.to_owned(),
                    description: item["description"].as_str().unwrap_or_default().to_owned(),
                    versions: serde_json::from_value(item["versions"].clone()).ok()?,
                    index: item["index"].as_str().unwrap_or_default().to_owned(),
                    licenses: serde_json::from_value(item["licenses"].clone()).unwrap_or_default(),
                    latest: item["latest"].as_str().map(str::to_owned),
                    repo: item["repo"].as_str().map(str::to_owned),
                })
            })
            .collect::<Vec<_>>();
        Ok(McppCatalog {
            total: response["total"].as_u64().unwrap_or(packages.len() as u64),
            indexes: serde_json::from_value(response["indexes"].clone()).unwrap_or_default(),
            packages,
        })
    }
    .await;
    host.end_request(request);
    result
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct McppDependency {
    pub section: String,
    pub identity: String,
    pub version: Option<String>,
    pub resolved: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub workspace_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub inherited: Option<bool>,
    pub editable: bool,
}

#[derive(serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum McppDependencyAction {
    Change { dependency: String, previous: String, version: String },
    Remove { dependency: String, previous: String },
    Update { dependency: String, previous: String },
    Fetch { from: Option<PathBuf> },
}

fn package_arg(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && value.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b))
}

fn read_dependencies(root: &Path) -> IdeResult<Vec<McppDependency>> {
    dependencies(root, root)
}

fn dependencies(root: &Path, lock_root: &Path) -> IdeResult<Vec<McppDependency>> {
    let manifest = std::fs::read_to_string(root.join("mcpp.toml"))?;
    let manifest = toml_edit::Document::parse(manifest).map_err(|e| IdeError::invalid(e.to_string()))?;
    let lock = std::fs::read_to_string(lock_root.join("mcpp.lock")).ok().and_then(|s| s.parse::<toml::Table>().ok());
    let workspace = manifest_table(lock_root);
    let shared = workspace.as_ref().and_then(|t| t.get("workspace")?.get("dependencies"));
    let packages = lock.as_ref().and_then(|t| t.get("package")).and_then(toml::Value::as_table);
    let mut rows = Vec::new();
    for section in ["dependencies", "dev-dependencies", "build-dependencies"] {
        let Some(table) = manifest.as_table().get(section).and_then(toml_edit::Item::as_table_like) else { continue };
        // MCPP excludes development dependencies from mcpp.lock, even on a name match.
        let locked = packages.filter(|_| section != "dev-dependencies");
        let mut pending: Vec<_> = table.iter().map(|(k, v)| (k.to_owned(), v)).collect();
        while let Some((identity, value)) = pending.pop() {
            // Only expand namespace tables. An inline declaration is one dependency.
            if let Some(children) = value.as_table()
                && children.get("workspace").and_then(toml_edit::Item::as_bool).is_none()
                && (children.is_dotted()
                    || !["version", "path", "git", "workspace", "features", "url", "branch", "tag", "rev"]
                        .iter()
                        .any(|key| children.contains_key(key)))
            {
                pending.extend(children.iter().map(|(k, v)| (format!("{identity}.{k}"), v)));
                continue;
            }
            let version = value.as_str().or_else(|| value.get("version").and_then(toml_edit::Item::as_str));
            let editable = section == "dependencies" && value.is_str() && package_arg(&identity);
            let record = locked.and_then(|map| map.get(&identity));
            let resolved = record.and_then(|p| p.get("version")?.as_str()).map(str::to_owned);
            let source = record.and_then(|p| p.get("source")?.as_str()).map(|s| {
                // A Git URL can carry user information. Expose the source kind only.
                if s.starts_with("git+") { "git".to_owned() } else { s.to_owned() }
            });
            let inherited = value.get("workspace").and_then(toml_edit::Item::as_bool) == Some(true);
            let declaration = shared.and_then(|map| {
                map.get(&identity).or_else(|| identity.split('.').try_fold(map, |node, key| node.get(key)))
            });
            let workspace_version =
                declaration.and_then(|v| v.as_str().or_else(|| v.get("version")?.as_str())).map(str::to_owned);
            rows.push(McppDependency {
                section: section.into(),
                identity,
                version: version.map(str::to_owned),
                resolved,
                source,
                workspace_version,
                inherited: (inherited || declaration.is_some()).then_some(inherited),
                editable,
            });
        }
    }
    rows.sort_by(|a, b| a.identity.cmp(&b.identity));
    Ok(rows)
}

// MCPP's mcpp.graph v1 records each direct request, including feature and build dependencies.
fn package_graph(root: &Path) -> IdeResult<Value> {
    use std::collections::BTreeSet;
    let mut nodes = Vec::new();
    let mut edges = BTreeSet::new();
    let graph_path = root.join("target/.build-mcpp/graph.json");
    let resolved = graph_path.is_file();
    if resolved {
        let bytes = std::fs::read(graph_path)?;
        let graph: Value = serde_json::from_slice(&bytes).map_err(|e| IdeError::invalid(e.to_string()))?;
        let packages = graph["packages"]
            .as_array()
            .filter(|_| graph["kind"] == "mcpp.graph" && graph["version"] == 1)
            .ok_or_else(|| IdeError::invalid("Unsupported mcpp.graph record"))?;
        let mut known = BTreeSet::new();
        for entry in packages {
            let Some(id) = entry["package"]["canonical"].as_str() else { continue };
            if known.insert(id) {
                nodes.push(json!({"id":id,"kind":if entry["root"]==true {"root"}else{"package"}}));
            }
            for request in entry["requested_by"].as_array().into_iter().flatten() {
                if let Some(from) = request["requester"].as_str()
                    && from != id
                {
                    edges.insert((from.to_owned(), id.to_owned()));
                }
            }
        }
        edges.retain(|(from, _)| known.contains(from.as_str()));
    } else {
        let text = std::fs::read_to_string(root.join("mcpp.toml"))?;
        let doc = toml_edit::Document::parse(text).map_err(|e| IdeError::invalid(e.to_string()))?;
        let name = doc
            .as_table()
            .get("package")
            .and_then(|p| p.get("name"))
            .and_then(toml_edit::Item::as_str)
            .unwrap_or_else(|| root.file_name().and_then(|n| n.to_str()).unwrap_or("mcpp.toml"));
        nodes.push(json!({"id":name,"kind":"root"}));
        for row in read_dependencies(root)? {
            if row.identity != name && edges.insert((name.to_owned(), row.identity.clone())) {
                nodes.push(json!({"id":row.identity,"kind":"package"}));
            }
        }
    }
    let links = edges.into_iter().map(|(from, to)| json!({"from":from,"to":to})).collect::<Vec<_>>();
    Ok(json!({"nodes":nodes,"edges":links,"manifestOnly":!resolved}))
}

#[command(trust = trusted)]
pub async fn mcpp_dependencies(host: &Host, window: &str, root: PathBuf) -> IdeResult<Vec<McppDependency>> {
    let root = checked_root(host, window, root).await?;
    if !project_roots::uses_mcpp(&root) {
        return Err(IdeError::invalid("Select MCPP for this project first"));
    }
    let boundary = host.project(window)?.root_of(&root);
    super::blocking(move || {
        let lock_root = ide_run::mcpp::workspace_for(&root, &boundary).unwrap_or(&root);
        dependencies(&root, lock_root)
    })
    .await
}

#[command(trust = trusted)]
pub async fn mcpp_manage_dependency(
    host: &Host,
    window: &str,
    root: PathBuf,
    action: McppDependencyAction,
    request: RequestId,
) -> IdeResult<()> {
    let root = checked_root(host, window, root).await?;
    use McppDependencyAction::*;
    let remove = matches!(action, Remove { .. });
    let (method, params, expected) = match action {
        Change { dependency, previous, version } => {
            if !package_arg(&version) {
                return Err(IdeError::invalid("Invalid MCPP version"));
            }
            (
                "mcpp-ide/library/add",
                json!({"root":root,"dependency":dependency,"version":version}),
                Some((dependency, Some(previous))),
            )
        }
        Remove { dependency, previous } | Update { dependency, previous } => {
            let cmd = if remove { "remove" } else { "update" };
            (
                "mcpp-ide/job/start",
                json!({"kind":"command","root":root,"args":[cmd,dependency],"color":false}),
                Some((dependency, Some(previous))),
            )
        }
        Fetch { from } => {
            let mut args = vec!["fetch".to_owned()];
            if let Some(folder) = from {
                if !folder.is_absolute() {
                    return Err(IdeError::invalid("Select an absolute MCPP archive directory"));
                }
                args.extend(["--from".into(), ide_core::ipc_path::to_ipc(&folder), "--offline".into()]);
            }
            ("mcpp-ide/job/start", json!({"kind":"command","root":root,"args":args,"color":false}), None)
        }
    };
    dependency_job(host, window, root, request, method, params, expected).await
}

#[command(trust = trusted)]
pub async fn mcpp_library_add(
    host: &Host,
    window: &str,
    root: PathBuf,
    dependency: String,
    version: String,
    request: RequestId,
) -> IdeResult<()> {
    let root = checked_root(host, window, root).await?;
    if !package_arg(&version) {
        return Err(IdeError::invalid("Invalid MCPP version"));
    }
    let params = json!({"root":root,"dependency":dependency,"version":version});
    dependency_job(host, window, root, request, "mcpp-ide/library/add", params, Some((dependency, None))).await
}

async fn dependency_job(
    host: &Host,
    window: &str,
    root: PathBuf,
    request: RequestId,
    method: &str,
    params: Value,
    expected: Option<(String, Option<String>)>,
) -> IdeResult<()> {
    let project = host.project(window)?;
    let token = host.begin_project_request(window, request);
    let result = async {
        let member = root.clone();
        let boundary = project.root_of(&root);
        let shared =
            super::blocking(move || Ok(ide_run::mcpp::workspace_for(&member, &boundary).unwrap_or(&member).to_owned()))
                .await?;
        let edit = operation_lock(&project.mcpp.edits, &shared);
        let _edit = tokio::select! {
            _ = token.cancelled() => return Err(IdeError::cancelled()),
            guard = edit.lock() => guard,
        };
        if let Some((dependency, previous)) = expected {
            if !package_arg(&dependency) {
                return Err(IdeError::invalid("Invalid MCPP dependency"));
            }
            let dir = root.clone();
            let rows = super::blocking(move || read_dependencies(&dir)).await?;
            let existing = rows.iter().find(|row| row.section == "dependencies" && row.identity == dependency);
            match (existing, previous) {
                (None, None) => {}
                (Some(row), Some(version)) if row.editable && row.version.as_ref() == Some(&version) => {}
                _ => {
                    return Err(IdeError::invalid(
                        "Dependency already exists or changed. Reopen Manage MCPP Dependencies.",
                    ));
                }
            }
        }
        project.require_trust()?;
        if !project_roots::uses_mcpp(&root) || token.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let session = project.mcpp.get(&project, &root, &token).await?;
        for file in [root.join("mcpp.toml"), root.join("mcpp.lock"), shared.join("mcpp.toml"), shared.join("mcpp.lock")]
        {
            if let Some(id) = project.documents.by_path(&file)
                && project.documents.is_dirty(id)?
            {
                return Err(IdeError::invalid(format!("Save {} before changing dependencies", file.display())));
            }
        }
        let mut output = String::new();
        let result = session
            .job(method, params, &token, |event| {
                if let Some(text) = event["text"].as_str() {
                    output.push_str(text);
                }
            })
            .await?;
        project.run_configs_flight.invalidate();
        if result["status"] != "ok" {
            return Err(IdeError::invalid(if output.trim().is_empty() {
                result["diagnostics"][0]["message"].as_str().unwrap_or("MCPP dependency operation failed").to_owned()
            } else {
                output
            }));
        }
        Ok(())
    }
    .await;
    host.end_request(request);
    result
}

#[command(trust = trusted)]
pub async fn mcpp_describe_online(
    host: &Host,
    window: &str,
    server: ide_core::ServerId,
    offer: String,
) -> IdeResult<()> {
    let project = host.project(window)?;
    project.require_trust()?;
    project.lsp.mcpp_describe_online(server, &offer).await
}

#[command(trust = trusted)]
pub async fn mcpp_module_graph(
    host: &Host,
    window: &str,
    request: RequestId,
    doc: ide_core::DocId,
) -> IdeResult<String> {
    let project = host.project(window)?;
    project.require_trust()?;
    let token = host.begin_project_request(window, request);
    let result = project.lsp.mcpp_module_graph(doc, &token).await;
    host.end_request(request);
    result
}

ide_command::domain!(
    mcpp:
    mcpp_members,
    mcpp_profiles,
    mcpp_select_profile,
    mcpp_environment,
    mcpp_build_result,
    mcpp_test_programs,
    mcpp_describe_online,
    mcpp_module_graph,
    mcpp_view,
    mcpp_select_build_system,
    mcpp_library_search,
    mcpp_library_add,
    mcpp_dependencies,
    mcpp_manage_dependency,
);

/// MCPP diagnostic positions are one-based UTF-8 byte offsets (MCPP machine output §2).
fn position(raw: &Value, text: &str) -> Option<Pos> {
    let line = u32::try_from(raw["line"].as_u64()?.checked_sub(1)?).ok()?;
    let bytes = usize::try_from(raw["column"].as_u64()?.checked_sub(1)?).ok()?;
    let col = text.lines().nth(line as usize)?.get(..bytes)?.encode_utf16().count();
    Some(Pos::new(line, col as u32))
}

fn diagnostic(root: &Path, raw: &Value) -> Option<BuildMessage> {
    let path = raw["path"].as_str().filter(|s| !s.is_empty()).map(|s| root.join(s));
    let range = path.as_deref().and_then(|p| {
        let r = raw.get("range")?;
        let text = std::fs::read_to_string(p).ok()?;
        let start = position(&r["start"], &text)?;
        Some(Range::new(start, position(&r["end"], &text).unwrap_or(start)))
    });
    Some(BuildMessage {
        text: raw["message"].as_str()?.to_owned(),
        severity: match raw["severity"].as_str() {
            Some("warning") => Severity::Warning,
            Some("note" | "info") => Severity::Info,
            _ => Severity::Error,
        },
        code: raw["code"].as_str().map(str::to_owned),
        path: path.map(Into::into),
        range,
    })
}

pub(super) async fn build(
    project: &Project,
    root: &Path,
    kind: BuildKind,
    profile: McppProfile,
    token: &CancellationToken,
    send: impl Fn(BuildEvent),
) -> IdeResult<Option<BuildResult>> {
    if kind != BuildKind::Build {
        return Ok(None);
    }
    let session = match project.mcpp.get(project, root, token).await {
        Ok(s) => s,
        Err(e) if e.kind == ide_core::error::ErrorKind::NotFound => {
            send(BuildEvent::Output { text: format!("{} · mcpp build\n", e.message), stderr: true });
            return Ok(None);
        }
        Err(e) => return Err(e),
    };
    if !session.streaming_launch && profile.name().is_some() {
        return Ok(None);
    }
    let mut params = json!({"kind":"build","root":root,"color":false});
    // mcpp-ide 1.6 omits the switch for profile=dev. job/start appends args verbatim.
    if let Some(name) = profile.name() {
        params["args"] = json!(["--profile", name]);
    }
    let system = BuildSystem::Mcpp;
    let command = profile.name().map_or_else(|| "mcpp build".to_owned(), |name| format!("mcpp build --profile {name}"));
    let title = format!("MCPP · {}", root.display());
    let start = std::time::Instant::now();
    send(BuildEvent::Started { system, title: title.clone() });
    let mut messages = Vec::new();
    let mut report = |raw: &Value| {
        if let Some(message) = diagnostic(root, raw)
            && !messages.contains(&message)
        {
            send(BuildEvent::Message { message: message.clone() });
            messages.push(message);
        }
    };
    let result = session
        .job("mcpp-ide/job/start", params, token, |event| match event["event"].as_str() {
            Some("output") => {
                if let Some(s) = event["text"].as_str() {
                    send(BuildEvent::Output { text: s.to_owned(), stderr: false });
                }
            }
            Some("started") => send(BuildEvent::Step { command: command.clone(), cwd: root.to_path_buf().into() }),
            Some("progress") => {
                let finished = event["finished"].as_f64().unwrap_or_default();
                let fraction = event["total"].as_f64().filter(|v| *v > 0.0).map(|total| (finished / total) as f32);
                send(BuildEvent::Progress { message: "MCPP".into(), fraction });
            }
            Some("diagnostic") => report(event),
            _ => {}
        })
        .await?;
    for d in result["diagnostics"].as_array().into_iter().flatten() {
        report(d);
    }
    Ok(Some(BuildResult {
        system,
        title,
        success: result["status"] == "ok",
        errors: messages.iter().filter(|m| m.severity == Severity::Error).count() as u32,
        warnings: messages.iter().filter(|m| m.severity == Severity::Warning).count() as u32,
        messages,
        duration_ms: start.elapsed().as_secs_f64() * 1000.0,
    }))
}

#[derive(serde::Deserialize)]
struct Launch {
    argv: Vec<String>,
    cwd: PathBuf,
    env: std::collections::BTreeMap<String, String>,
    via: Option<String>,
    protocol: Option<u32>,
}

/// Resolve through the CLI when the editor backend is missing or a launch has custom CLI options.
async fn cli_launch(
    project: &Project,
    root: &Path,
    args: &[String],
    program_args: &[String],
    token: &CancellationToken,
) -> IdeResult<Launch> {
    use ide_core::cli_process::{CliTool, Decoding};
    let configured = ide_sdk::apply::tool_command(&project.root, &project.settings.effective(), "mcpp");
    let mcpp = checked_cli(root, configured, token).await?;
    project.require_trust()?;
    let mut cmd = std::process::Command::new(mcpp);
    cmd.current_dir(root).arg(&args[0]).arg("--print-launch").args(&args[1..]);
    if !program_args.is_empty() {
        cmd.arg("--").args(program_args);
    }
    let cancel = token.clone();
    let out = super::blocking(move || {
        CliTool::new("mcpp", Decoding::Utf8Lossy).run(cmd, Duration::from_secs(600), Some(&cancel))
    })
    .await?;
    if !out.success {
        return Err(IdeError::invalid(out.stderr));
    }
    let mut envelope: Value = serde_json::from_str(&out.stdout).map_err(|e| IdeError::invalid(e.to_string()))?;
    if envelope["kind"] != "mcpp.launch" || envelope["kindVersion"] != 1 {
        return Err(IdeError::invalid("Unsupported mcpp.launch response"));
    }
    if args[0] == "test" && envelope["data"]["test"] != args[1] {
        return Err(IdeError::invalid("MCPP did not resolve the selected test program"));
    }
    parse_launch(envelope["data"].take())
}

fn parse_launch(data: Value) -> IdeResult<Launch> {
    let launch: Launch =
        serde_json::from_value(data).map_err(|e| IdeError::invalid(format!("Invalid MCPP launch: {e}")))?;
    if launch.argv.first().is_none_or(String::is_empty) || !launch.cwd.is_absolute() {
        return Err(IdeError::invalid("Incomplete MCPP launch"));
    }
    Ok(launch)
}

pub(super) async fn prepare_debug(
    host: &Host,
    window: &str,
    config: &mut ide_dap::LaunchConfig,
    token: &CancellationToken,
) -> IdeResult<Option<tempfile::TempDir>> {
    if config.request != "launch" || config.adapter != "lldb-dap" {
        return Ok(None);
    }
    let Some(mut extra) = config.extra_json.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok()) else {
        return Ok(None);
    };
    let Some(mcpp) = extra.as_object_mut().and_then(|o| o.remove("mcpp")) else { return Ok(None) };
    let mut args: Vec<String> =
        serde_json::from_value(mcpp["args"].clone()).map_err(|e| IdeError::invalid(e.to_string()))?;
    let case = if let Some(value) = mcpp.get("case") {
        let id = value.as_str().ok_or_else(|| IdeError::invalid("Invalid mtest case"))?;
        mtest::check_case(id)?;
        if args.len() != 2
            || args[0] != "test"
            || args[1].is_empty()
            || args[1].starts_with('-')
            || !config.args.is_empty()
        {
            return Err(IdeError::invalid("Expected one MCPP test program"));
        }
        Some(id)
    } else {
        if args.first().map(String::as_str) != Some("run") || args.iter().any(|a| a == "--") {
            return Err(IdeError::invalid("Expected mcpp run"));
        }
        None
    };
    let cwd = config.cwd.as_ref().ok_or_else(|| IdeError::invalid("MCPP requires a project folder"))?;
    let root = checked_root(host, window, cwd.to_path_buf()).await?;
    if !project_roots::uses_mcpp(&root) {
        return Err(IdeError::invalid("Select MCPP for this project first"));
    }
    let project = host.project(window)?;
    let explicit = project.mcpp.profile(&root).apply(&mut args);
    let simple = !explicit && (args.len() == 1 || (args.len() == 2 && !args[1].starts_with('-')));
    let session = if simple {
        match project.mcpp.get(&project, &root, token).await {
            Ok(s) if case.is_none() || s.streaming_launch => Some(s),
            Ok(_) => None,
            Err(e) if e.kind == ide_core::error::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        }
    } else {
        None
    };
    let mut launch = if let Some(session) = session {
        let mut params = json!({"root":root,"engine":"lldb-dap","args":config.args,"runner":""});
        if let Some(bin) = args.get(1) {
            params[if case.is_some() { "test" } else { "bin" }] = json!(bin);
        }
        let mut result = session.request("mcpp-ide/debug/configuration", params, token).await?;
        if case.is_some() && result["launch"]["test"] != args[1] {
            return Err(IdeError::invalid("MCPP did not resolve the selected test program"));
        }
        parse_launch(result["launch"].take())?
    } else {
        cli_launch(&project, &root, &args, &config.args, token).await?
    };
    if launch.via.is_some() || !Path::new(&launch.argv[0]).is_absolute() {
        return Err(IdeError::invalid("MCPP debugging requires a native executable"));
    }
    project.require_trust()?;
    config.program = Some(launch.argv.remove(0));
    config.args = launch.argv;
    config.cwd = Some(launch.cwd.into());
    launch.env.extend(std::mem::take(&mut config.env));
    let dir = mtest::prepare(&mut launch.env, launch.protocol, case)?;
    config.env = launch.env;
    extra["env"] = json!(config.env.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>());
    config.extra_json = Some(extra.to_string());
    Ok(dir)
}

/// Keep interactive stdin and process termination in the host. Protocol 2 predates
/// the streaming launch job, so only a backend with that job resolves the program.
pub(super) async fn prepare_run(
    project: &Project,
    config: &mut ide_run::RunConfig,
    token: &CancellationToken,
    output: &super::Emit<ide_run::OutputChunk>,
    sink: &mut ide_core::event::SharedSink,
) -> IdeResult<()> {
    let root = project.root.join(config.cwd.as_deref().unwrap_or(Path::new("")));
    if config.kind == "cmake"
        && matches!(project_roots::mcpp_choice(&ide_run::scope::owner(&project.root, config)), Some("mcpp" | "ask"))
    {
        return Err(IdeError::invalid("Select CMake for this project first"));
    }
    if config.kind != "mcpp" {
        return Ok(());
    }
    if !project_roots::uses_mcpp(&root) {
        return Err(IdeError::invalid("Select MCPP for this project first"));
    }
    // A plain `mcpp test name` is a substring filter. Resolve an exact launch
    // so selecting "network" cannot also run "network_extra".
    let test = config
        .extras
        .params
        .get("mcppTest")
        .filter(|name| !name.is_empty() && !name.starts_with('-') && config.args == ["test", name.as_str()]);
    if let Some(id) = config.extras.params.get("mcppCase") {
        mtest::check_case(id)?;
        if test.is_none()
            || config.command != "mcpp"
            || config.extras.params.get("mcppRoot") != Some(&ide_core::ipc_path::to_ipc(&root))
        {
            return Err(IdeError::invalid("Expected the selected MCPP test program"));
        }
    }
    let aggregate = config.args == ["test"] && !config.extras.params.contains_key("mcppTest");
    if config.command == "mcpp" {
        project.mcpp.profile(&root).apply(&mut config.args);
    }
    let end = config.args.iter().position(|s| s == "--").unwrap_or(config.args.len());
    let simple = config.command == "mcpp"
        && (test.is_some() || config.args.first().is_some_and(|arg| arg == "run"))
        && (end == 1 || (end == 2 && !config.args[1].starts_with('-')));
    let session = if simple {
        match project.mcpp.get(project, &root, token).await {
            Ok(s) if s.streaming_launch => Some(s),
            Ok(_) => None,
            Err(e) if e.kind == ide_core::error::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        }
    } else {
        None
    };
    let Some(session) = session else {
        if test.is_none() {
            let configured = if config.command == "mcpp" {
                if aggregate {
                    config.args.extend(["--message-format".into(), "json".into()]);
                }
                ide_sdk::apply::tool_command(&project.root, &project.settings.effective(), "mcpp")
            } else {
                Some(config.command.clone().into())
            };
            config.command = checked_cli(&root, configured, token).await?.to_string_lossy().into_owned();
            return project.require_trust();
        }
        let launch = cli_launch(project, &root, &config.args, &[], token).await?;
        return apply_launch(project, config, launch, token, output, sink);
    };
    let mut params =
        json!({"kind":"launch","root":root,"args":config.args.get(end+1..).unwrap_or_default(),"color":false});
    if let Some(name) = test {
        params["test"] = json!(name);
    } else if end == 2 {
        params["bin"] = json!(config.args[1]);
    }
    let mut result = session
        .job("mcpp-ide/job/start", params, token, |e| {
            if let Some(text) = e["text"].as_str() {
                output(ide_run::OutputChunk::System { text: text.to_owned() });
            }
        })
        .await?;
    if result["status"] != "ok" {
        return Err(IdeError::invalid(result["diagnostics"][0]["message"].as_str().unwrap_or("MCPP build failed")));
    }
    if test.is_some_and(|name| result["launch"]["test"].as_str() != Some(name.as_str())) {
        return Err(IdeError::invalid("MCPP did not resolve the selected test program"));
    }
    apply_launch(project, config, parse_launch(result["launch"].take())?, token, output, sink)
}

fn apply_launch(
    project: &Project,
    config: &mut RunConfig,
    mut launch: Launch,
    token: &CancellationToken,
    output: &super::Emit<ide_run::OutputChunk>,
    sink: &mut ide_core::event::SharedSink,
) -> IdeResult<()> {
    project.require_trust()?;
    if token.is_cancelled() || project.closed.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    config.command = launch.argv.remove(0);
    config.args = launch.argv;
    config.cwd = Some(launch.cwd.into());
    launch.env.extend(std::mem::take(&mut config.env));
    if let Some(test) = config.extras.params.get("mcppTest")
        && let Some(dir) =
            mtest::prepare(&mut launch.env, launch.protocol, config.extras.params.get("mcppCase").map(String::as_str))?
    {
        *sink = mtest::on_exit(dir, test.clone(), output.clone(), sink.clone());
    }
    config.env = launch.env;
    Ok(())
}
