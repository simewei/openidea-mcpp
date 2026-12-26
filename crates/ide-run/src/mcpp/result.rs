//! MCPP machine output v1 and steps.tsv v2. The plan is shared, but each O row
//! names the zero-based P row that produced that output.
use super::{declarations, manifest};
use ide_core::{IpcPath, project_roots::resolve};
use serde::Serialize;
use serde_json::Value;
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Default, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct McppBuildRecord {
    pub revision: String,
    pub status: String,
    pub directory: Option<IpcPath>,
    pub output: Option<IpcPath>,
    pub packages: Vec<Option<IpcPath>>,
    pub profile: Option<String>,
    pub finished_at: Option<f64>,
    #[serde(skip)]
    programs: HashMap<PathBuf, Vec<String>>,
    #[serde(skip)]
    built: Option<SystemTime>,
}

fn local(path: &Path) -> bool {
    path.is_file() && dunce::canonicalize(path).is_ok_and(|p| p == path)
}

fn document(path: &Path, kind: &str) -> Option<Value> {
    if !local(path) {
        return None;
    }
    let mut json: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    (json["kind"] == kind && json["schemaVersion"] == 1 && json["kindVersion"] == 1).then(|| json["data"].take())
}

fn package(root: &Path, fields: &[&str], declared: &HashSet<PathBuf>) -> Option<IpcPath> {
    let ["P", name, _, _, _, _, detail, "project"] = fields else { return None };
    let (_, relative) = detail.split_once(" (")?;
    let dir = resolve(root, Path::new(relative.strip_suffix(')')?));
    if !declared.contains(&dir) || !local(&dir.join("mcpp.toml")) {
        return None;
    }
    let table = manifest(&dir)?;
    let package = table.get("package")?;
    let short = package.get("name")?.as_str()?;
    // A workspace plan can qualify the P row with the manifest namespace.
    let qualified = package
        .get("namespace")
        .and_then(toml::Value::as_str)
        .is_some_and(|ns| name.strip_prefix(ns).and_then(|tail| tail.strip_prefix('.')) == Some(short));
    (*name == short || qualified).then(|| dir.into())
}

impl McppBuildRecord {
    /// An unchanged pointer needs no manifest, plan or log reads.
    pub fn read(root: &Path, previous: Option<&str>) -> Option<Self> {
        let record = Self::load(root, previous).unwrap_or_default();
        (previous != Some(&record.revision)).then_some(record)
    }

    fn load(root: &Path, previous: Option<&str>) -> Option<Self> {
        let target = root.join("target");
        let last = document(&target.join(".last-result.json"), "mcpp.last-result")?;
        let file = Path::new(last["result"].as_str()?);
        if !file.starts_with(&target) || !file.ends_with("result.json") || !local(file) || !last["legs"].is_null() {
            return None;
        }
        let revision = format!("{}:{}:{}", last["status"], last["finishedAt"], file.display());
        if previous == Some(&revision) {
            return Some(Self { revision, ..Default::default() });
        }
        let data = document(file, "mcpp.result")?;
        let status = data["status"].as_str()?;
        if data["finishedAt"] != last["finishedAt"]
            || last["status"] != status
            || !matches!(status, "ok" | "failed" | "cancelled" | "running")
            || (status != "running" && !data["finishedAt"].is_u64())
        {
            return None;
        }
        let config = &data["configuration"];
        let output = Path::new(config["outputDir"].as_str()?);
        let dir = file.parent()?;
        if !output.starts_with(&target) || !dir.starts_with(output) || dunce::canonicalize(output).ok()? != output {
            return None;
        }
        let mut result = Self {
            revision,
            status: status.into(),
            finished_at: data["finishedAt"].as_f64(),
            profile: config["profile"].as_str().map(str::to_owned),
            directory: Some(dir.into()),
            output: Some(output.into()),
            built: Some(file.metadata().ok()?.modified().ok()?),
            ..Default::default()
        };
        let table = manifest(root)?;
        let mut declared = HashSet::new();
        if table.contains_key("package") {
            declared.insert(root.to_owned());
        }
        let shared = declarations(&table);
        if let Some(paths) = shared.and_then(toml::Value::as_array) {
            for rel in paths.iter().filter_map(toml::Value::as_str).map(Path::new).filter(|p| p.is_relative()) {
                let path = resolve(root, rel);
                if path.starts_with(root) {
                    declared.insert(path);
                }
            }
        }
        let binaries: HashSet<_> = data["artifacts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|a| a["kind"] == "bin")
            .filter_map(|a| a["path"].as_str().map(Path::new))
            .collect();
        let mut owners: HashMap<PathBuf, Option<IpcPath>> = HashMap::new();
        let steps = dir.join("steps.tsv");
        if local(&steps)
            && let Ok(text) = std::fs::read_to_string(steps)
            && text.lines().next()?.split('\t').next()? == "# mcpp steps v2"
        {
            for line in text.lines().skip(1) {
                if !line.starts_with("P\t") && !(shared.is_some() && !binaries.is_empty() && line.starts_with("O\t")) {
                    continue;
                }
                let fields: Vec<_> = line.split('\t').collect();
                match fields.as_slice() {
                    ["P", ..] => result.packages.push(package(root, &fields, &declared)),
                    ["O", id, _, path] if shared.is_some() => {
                        let path = output.join(path);
                        if !binaries.contains(path.as_path()) {
                            continue;
                        }
                        let index = id.parse::<usize>().ok();
                        let owner = index.and_then(|i| result.packages.get(i)).and_then(Option::as_ref).cloned();
                        owners
                            .entry(path)
                            .and_modify(|old| {
                                if *old != owner {
                                    *old = None;
                                }
                            })
                            .or_insert(owner);
                    }
                    _ => {}
                }
            }
        }
        if shared.is_none() && result.packages.is_empty() {
            result.packages.push(Some(root.into()));
        }
        if status == "ok" && config["profile"] == "dev" && config["target"].is_null() && config["platform"].is_null() {
            for artifact in data["artifacts"].as_array().into_iter().flatten() {
                let Some(name) = artifact["name"].as_str() else { continue };
                let Some(path) = artifact["path"].as_str().map(Path::new) else { continue };
                if artifact["kind"] != "bin"
                    || name.is_empty()
                    || name.starts_with('-')
                    || artifact["entry"]["main"] == false
                    || !artifact["launch"]["via"].is_null()
                    || !path.starts_with(output)
                    || !local(path)
                {
                    continue;
                }
                let owner = if shared.is_some() {
                    let Some(Some(owner)) = owners.get(path) else { continue };
                    owner.as_ref()
                } else {
                    if artifact["launch"]["cwd"].as_str().map(Path::new) != Some(root) {
                        continue;
                    }
                    root
                };
                result.programs.entry(owner.to_owned()).or_default().push(name.to_owned());
            }
        }
        Some(result)
    }

    pub(crate) fn covers(&self, member: &Path) -> bool {
        self.packages.iter().flatten().any(|dir| dir.as_ref() == member)
    }

    pub(crate) fn programs(&self, root: &Path, member: &Path) -> &[String] {
        let Some(names) = self.programs.get(member) else { return &[] };
        for dir in [root, member] {
            for input in ["mcpp.toml", "build.mcpp", "mcpp.lock"] {
                if dir.join(input).metadata().and_then(|m| m.modified()).is_ok_and(|changed| Some(changed) > self.built)
                {
                    return &[];
                }
            }
        }
        names
    }
}
