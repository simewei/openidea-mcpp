//! mcppls S3 v1. The graph describes the default context of one server root.
use crate::{LspManager, uri::uri_to_path};
use ide_core::{CancellationToken, DocId, IdeError, IdeResult, ipc_path::to_ipc};
use ide_language::LanguageRegistry;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;
use std::time::Duration;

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
