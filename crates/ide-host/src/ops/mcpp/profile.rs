//! Per-member preferences live with the host's local IDE data, outside the source tree.
use super::*;
use ide_core::ipc_path::to_ipc;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Default, PartialEq, Eq, serde::Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum McppProfile {
    #[default]
    Project,
    Dev,
    Release,
}

impl McppProfile {
    pub(super) fn name(self) -> Option<&'static str> {
        match self {
            Self::Project => None,
            Self::Dev => Some("dev"),
            Self::Release => Some("release"),
        }
    }

    /// Explicit CLI options in a saved configuration take precedence. Everything
    /// after the separator belongs to the program, even if it looks like a flag.
    pub(crate) fn apply(self, args: &mut Vec<String>) -> bool {
        let Some(name) = self.name() else { return false };
        let end = args.iter().position(|s| s == "--").unwrap_or(args.len());
        if !matches!(args.first().map(String::as_str), Some("build" | "run" | "test"))
            || args[..end]
                .iter()
                .any(|a| matches!(a.as_str(), "--profile" | "--release" | "--dev") || a.starts_with("--profile="))
        {
            return false;
        }
        args.splice(end..end, ["--profile".into(), name.into()]);
        true
    }
}

type Profiles = BTreeMap<String, McppProfile>;

pub(super) struct ProfileStore {
    path: PathBuf,
    pub(super) values: parking_lot::Mutex<Profiles>,
}

impl ProfileStore {
    pub(super) fn new(data: &Path, project_key: &str) -> Self {
        let path = data.join("mcpp-profiles").join(format!("{project_key}.json"));
        let values =
            std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Self { path, values: parking_lot::Mutex::new(values) }
    }

    pub(super) fn get(&self, root: &Path) -> McppProfile {
        self.values.lock().get(&to_ipc(root)).copied().unwrap_or_default()
    }

    pub(super) fn select(&self, root: &Path, profile: McppProfile) -> IdeResult<()> {
        let mut values = self.values.lock();
        let mut updated = values.clone();
        if profile == McppProfile::Project {
            updated.remove(&to_ipc(root));
        } else {
            updated.insert(to_ipc(root), profile);
        }
        std::fs::create_dir_all(self.path.parent().unwrap())?;
        ide_vfs::write_atomic(
            &self.path,
            &serde_json::to_vec(&updated).map_err(|e| IdeError::invalid(e.to_string()))?,
        )?;
        *values = updated;
        Ok(())
    }
}
