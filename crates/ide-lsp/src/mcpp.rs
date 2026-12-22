//! mcppls S3 v1. The graph describes the default context of one server root.
use crate::{LspManager, Target, uri::uri_to_path};
use ide_core::{
    CancellationToken, DocId, IdeError, IdeEvent, IdeResult, ServerId, event::McppDownloadResult, ipc_path::to_ipc,
};
use ide_language::LanguageRegistry;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::time::Duration;

// mcppls S3 §4. An online description is allowed once, for the current issue only.
const DESCRIBE_ONLINE: &str = "mcppls.describeOnline";

#[derive(Default)]
pub(crate) struct Session {
    offer: Option<String>,
    accepted: bool,
    last_run: Option<String>,
    provisional: bool,
    deferred: HashMap<ide_core::IpcPath, Vec<ide_core::Diagnostic>>,
}

impl Session {
    pub(crate) fn update(
        &mut self,
        server: ServerId,
        root: &Path,
        params: &Value,
        loading: bool,
        events: &mut VecDeque<IdeEvent>,
    ) {
        self.provisional = loading && params["project"]["source"] == "inferred";
        if !self.provisional {
            for (path, items) in self.deferred.drain() {
                events.push_back(IdeEvent::Diagnostics { path, items, source: "mcppls".into() });
            }
        }
        if let Some(download) = self.download(server, root, params) {
            events.push_back(download);
        }
    }

    // The source scan can't see package imports while the MCPP description is pending.
    // A newer report (including an empty one) supersedes the whole file's previous report.
    pub(crate) fn diagnostics(&mut self, event: &mut IdeEvent) {
        let IdeEvent::Diagnostics { path, items, .. } = event else { return };
        if !self.provisional {
            return;
        }
        let unresolved = |d: &ide_core::Diagnostic| {
            matches!(d.code.as_deref(), Some("unresolved-module" | "module_not_found" | "module-build-failed"))
        };
        if items.iter().any(unresolved) {
            self.deferred.insert(path.clone(), items.clone());
            items.retain(|d| !unresolved(d));
        } else {
            self.deferred.remove(path);
        }
    }

    fn download(&mut self, server: ServerId, root: &Path, params: &Value) -> Option<IdeEvent> {
        let offer = params["issues"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|issue| issue["code"] == "producer-needs-download" && issue["askOnline"] == true)
            .and_then(|issue| issue["message"].as_str())
            .filter(|s| !s.is_empty());
        let run = &params["onlineRun"];
        let result = run["at"].as_str().filter(|at| Some(*at) != self.last_run.as_deref()).and_then(|at| {
            let fetched = match run["outcome"].as_str()? {
                "fetched" => true,
                "failed" => false,
                _ => return None,
            };
            let message = run["message"].as_str()?.to_owned();
            self.last_run = Some(at.to_owned());
            Some(McppDownloadResult { fetched, message })
        });
        if self.offer.as_deref() != offer {
            self.offer = offer.map(str::to_owned);
            self.accepted = false;
        } else if result.is_none() {
            return None;
        }
        Some(IdeEvent::McppDownload { server, root: root.to_owned().into(), offer: self.offer.clone(), result })
    }

    fn accept(&mut self, offer: &str) -> bool {
        if self.accepted || self.offer.as_deref() != Some(offer) {
            return false;
        }
        self.accepted = true;
        true
    }
}

/// S3 reports the adopted platform in profile.target even while a requested target is pending.
pub(crate) fn status(root: &Path, params: &Value) -> Option<(String, bool)> {
    let project = &params["project"];
    if uri_to_path(project["root"].as_str()?)? != root {
        return None;
    }
    let state = params["state"].as_str()?;
    let source = match project["source"].as_str()? {
        "mcpp" => "MCPP",
        "cmake" => "CMake",
        "compile-commands" => "compile_commands.json",
        source => source,
    };
    let mut details = vec![source.to_owned()];
    if let Some(tier) = project["tier"].as_u64() {
        details.push(format!("tier {tier}"));
    }
    for field in ["standard", "target"] {
        if let Some(value) = params["profile"][field].as_str().filter(|s| !s.is_empty()) {
            details.push(value.to_owned());
        }
    }
    if matches!(state, "degraded" | "error") {
        details.push(params["issues"][0]["message"].as_str().unwrap_or(state).to_owned());
    }
    Some((details.join(" · "), matches!(state, "starting" | "loading" | "preparing")))
}

#[derive(Deserialize)]
struct Graph {
    modules: Vec<Module>,
    imports: Vec<Import>,
}

#[derive(Deserialize)]
struct Module {
    name: String,
    units: Vec<Unit>,
}

#[derive(Deserialize)]
struct Unit {
    uri: String,
    role: String,
}

#[derive(Deserialize)]
struct Import {
    from: String,
    module: String,
    range: lsp_types::Range,
}

impl LspManager {
    /// Ask the offering server, even if the user has since selected another member's editor.
    pub async fn mcpp_describe_online(&self, id: ServerId, offer: &str) -> IdeResult<()> {
        let server = self
            .servers
            .lock()
            .iter()
            .find(|s| s.id == id && s.name == "mcppls")
            .cloned()
            .ok_or_else(IdeError::cancelled)?;
        let run = server.running().ok_or_else(IdeError::cancelled)?;
        if !run.caps.read().commands().iter().any(|name| name == DESCRIBE_ONLINE) {
            return Err(IdeError::unavailable("This version of mcppls cannot download build dependencies."));
        }
        if !self.execution_allowed.load(std::sync::atomic::Ordering::Acquire)
            || !ide_core::project_roots::uses_mcpp(&server.root)
            || server.with_live_generation(run.generation, |st| st.mcpp.as_mut().is_some_and(|s| s.accept(offer)))
                != Some(true)
        {
            return Err(IdeError::cancelled());
        }
        let target = Target::new(server, run);
        let params = json!({"command": DESCRIBE_ONLINE, "arguments": []});
        // The reply only acknowledges the start. S3 onlineRun reports the eventual result.
        let _: Value = self.call(&target, "workspace/executeCommand", params, None, Duration::from_secs(15)).await?;
        Ok(())
    }

    /// Query only the mcppls instance attached to this document. S3 does not take a root argument.
    pub async fn mcpp_module_graph(&self, doc: DocId, cancel: &CancellationToken) -> IdeResult<String> {
        let snap = self.snapshot(doc)?;
        let project = self.project_root_for(&snap.path);
        let owner = LanguageRegistry::mcpp_root(&snap.path, Some(&project))
            .ok_or_else(|| IdeError::unavailable("Open a C++ file in an MCPP project."))?;
        let target = self
            .doc_ready_now_targets(&snap, &snap.servers, |caps| {
                caps.raw.pointer("/experimental/cxxModules/version").and_then(|v| v.as_u64()) == Some(1)
            })
            .into_iter()
            .find(|t| t.server.name == "mcppls" && t.server.root == owner)
            .ok_or_else(|| IdeError::unavailable("This file needs a running mcppls server with S3 v1 support."))?;
        let graph: Graph =
            self.call(&target, "cxxModules/graph", json!({}), Some(cancel), Duration::from_secs(15)).await?;
        if !target.server.is_live(target.run.generation) || !self.document_servers(doc).contains(&target.server.id) {
            return Err(IdeError::cancelled());
        }
        let mut rows = Vec::new();
        for module in graph.modules {
            for unit in module.units {
                if let Some(path) = uri_to_path(&unit.uri) {
                    rows.push(json!({"name":module.name,"role":unit.role,"path":to_ipc(&path)}));
                }
            }
        }
        let conv = self.conv(target.enc());
        for import in graph.imports {
            if let Some(path) = uri_to_path(&import.from) {
                let pos = conv.pos(&path, import.range.start);
                rows.push(json!({"name":import.module,"role":"import","path":to_ipc(&path),"pos":pos}));
            }
        }
        Ok(serde_json::Value::Array(rows).to_string())
    }
}
