//! Static MCPP project discovery. Reading the workspace table must not run build.mcpp.
mod result;
pub use result::McppBuildRecord;

use ide_core::IpcPath;
use ide_core::project_roots::{self, mcpp_choice};
use serde::Serialize;
use specta::Type;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum McppMemberState {
    Ready,
    Choose,
    Cmake,
    VirtualRoot,
    Missing,
    Invalid,
    Outside,
    Duplicate,
    Excluded,
}

#[derive(Clone, Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct McppMember {
    pub root: IpcPath,
    pub workspace_root: Option<IpcPath>,
    pub name: String,
    pub state: McppMemberState,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub dependencies: Option<Vec<IpcPath>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub dev_dependencies: Option<Vec<IpcPath>>,
}

fn manifest(dir: &Path) -> Option<toml::Table> {
    std::fs::read_to_string(dir.join("mcpp.toml")).ok()?.parse().ok()
}

fn declarations(table: &toml::Table) -> Option<&toml::Value> {
    table.get("workspace")?.get("members")
}

/// Only an explicit declaration within the open project can supply a shared lock.
pub fn workspace_for<'a>(member: &'a Path, boundary: &Path) -> Option<&'a Path> {
    member.ancestors().take_while(|dir| dir.starts_with(boundary)).find(|dir| {
        let Some(table) = manifest(dir) else { return false };
        declarations(&table).and_then(toml::Value::as_array).is_some_and(|members| {
            *dir == member
                || members
                    .iter()
                    .filter_map(toml::Value::as_str)
                    .map(Path::new)
                    .any(|p| p.is_relative() && project_roots::resolve(dir, p) == member)
        })
    })
}

pub fn virtual_workspace(dir: &Path) -> bool {
    manifest(dir).is_some_and(|table| declarations(&table).is_some() && !table.contains_key("package"))
}

fn member(
    dir: PathBuf,
    workspace: Option<&Path>,
    table: Option<&toml::Table>,
    issue: Option<McppMemberState>,
) -> McppMember {
    let name = table
        .and_then(|t| t.get("package")?.get("name")?.as_str())
        .map(str::to_owned)
        .unwrap_or_else(|| dir.file_name().unwrap_or_default().to_string_lossy().into_owned());
    let state = issue.unwrap_or_else(|| match mcpp_choice(&dir) {
        Some("cmake") => McppMemberState::Cmake,
        Some("ask") => McppMemberState::Choose,
        Some(_) => McppMemberState::Ready,
        None => McppMemberState::Missing,
    });
    McppMember {
        root: dir.into(),
        workspace_root: workspace.map(Into::into),
        name,
        state,
        dependencies: None,
        dev_dependencies: None,
    }
}

// MCPP workspace §3: inherited paths are relative to the declaring root.
// Keep paths only for ready members. A matching package name alone is not a dependency.
fn link_dependencies(member: &mut McppMember, table: &toml::Table, workspace: &Path, shared: &toml::Table) {
    if member.state != McppMemberState::Ready {
        return;
    }
    let defaults = shared.get("workspace").and_then(|w| w.get("dependencies"));
    for (section, slot) in
        [("dependencies", &mut member.dependencies), ("dev-dependencies", &mut member.dev_dependencies)]
    {
        let Some(entries) = table.get(section).and_then(toml::Value::as_table) else { continue };
        let mut pending: Vec<_> = entries.iter().map(|(k, v)| (k.to_owned(), v)).collect();
        while let Some((name, entry)) = pending.pop() {
            let Some(declaration) = entry.as_table() else { continue };
            let inherited = declaration.get("workspace").and_then(toml::Value::as_bool) == Some(true);
            let (base, source) = if inherited {
                let Some(dep) =
                    defaults.and_then(|d| d.get(&name).or_else(|| name.split('.').try_fold(d, |v, k| v.get(k))))
                else {
                    continue;
                };
                (workspace, dep)
            } else {
                (member.root.as_ref(), entry)
            };
            if let Some(path) = source.get("path").and_then(toml::Value::as_str) {
                let dir = project_roots::resolve(base, Path::new(path));
                if dir.starts_with(workspace) && dir != member.root.0 {
                    slot.get_or_insert_with(Vec::new).push(dir.into());
                }
            } else if !inherited {
                pending
                    .extend(declaration.iter().filter(|(_, v)| v.is_table()).map(|(k, v)| (format!("{name}.{k}"), v)));
            }
        }
    }
}

/// MCPP 2026.12: explicit paths are relative to the declaring manifest, not to the IDE window.
fn workspace_members(
    dir: &Path,
    table: &toml::Table,
    value: &toml::Value,
    skip: &dyn Fn(&Path) -> bool,
    out: &mut Vec<McppMember>,
) {
    use McppMemberState::*;
    let Some(paths) = value.as_array() else {
        out.push(member(dir.to_owned(), Some(dir), Some(table), Some(Invalid)));
        return;
    };
    let root_state = (!table.contains_key("package")).then_some(VirtualRoot);
    let start = out.len();
    let mut root = member(dir.to_owned(), Some(dir), Some(table), root_state);
    link_dependencies(&mut root, table, dir, table);
    out.push(root);
    let mut seen = HashSet::from([dir.to_owned()]);
    for item in paths {
        let Some(raw) = item.as_str().filter(|s| !s.trim().is_empty()) else {
            out.push(member(dir.to_owned(), Some(dir), None, Some(Invalid)));
            continue;
        };
        let path = project_roots::resolve(dir, Path::new(raw));
        let mut data = None;
        let issue = if !path.starts_with(dir) || Path::new(raw).is_absolute() {
            Some(Outside)
        } else if raw.contains(['*', '?']) {
            Some(Invalid)
        } else if path.ancestors().take_while(|p| *p != dir).any(skip) {
            Some(Excluded)
        } else if !seen.insert(path.clone()) {
            Some(Duplicate)
        } else if path.ancestors().take_while(|p| *p != dir).any(Path::is_symlink)
            || path.join("mcpp.toml").is_symlink()
        {
            Some(Outside)
        } else if !path.join("mcpp.toml").is_file() {
            Some(Missing)
        } else {
            data = manifest(&path);
            (!data.as_ref().is_some_and(|t| t.get("package").is_some_and(toml::Value::is_table))).then_some(Invalid)
        };
        let mut row = member(path, Some(dir), data.as_ref(), issue);
        if let Some(package) = &data {
            link_dependencies(&mut row, package, dir, table);
        }
        out.push(row);
    }
    let rows = &mut out[start..];
    let ready: HashSet<_> = rows.iter().filter(|m| m.state == Ready).map(|m| m.root.clone()).collect();
    for row in rows {
        for paths in [&mut row.dependencies, &mut row.dev_dependencies].into_iter().flatten() {
            paths.retain(|path| ready.contains(path));
            paths.sort();
            paths.dedup();
        }
    }
}

pub fn members(root: &Path, skip_dir: &dyn Fn(&Path) -> bool) -> Vec<McppMember> {
    let mut out = Vec::new();
    let root_table = manifest(root);
    if let Some((table, paths)) = root_table.as_ref().and_then(|t| declarations(t).map(|v| (t, v))) {
        workspace_members(root, table, paths, skip_dir, &mut out);
        return out;
    }
    use ide_core::project_roots::{SEARCH_DEPTH, discover_matching_skipping};
    let mut packages =
        discover_matching_skipping(root, SEARCH_DEPTH, false, &ide_core::CancellationToken::new(), skip_dir, |dir| {
            dir.join("mcpp.toml").is_file()
        });
    // Workspaces can group members under src/, which general project discovery skips.
    let src = root.join("src");
    if root.join("mcpp.toml").is_file() && src.is_dir() && !src.is_symlink() && !skip_dir(&src) {
        packages.extend(ide_core::project_roots::discover_skipping(&src, &["mcpp.toml"], skip_dir));
        packages.sort();
        packages.dedup();
    }
    let mut workspaces = Vec::new();
    for dir in packages {
        if workspaces.iter().any(|ws: &PathBuf| dir.starts_with(ws)) {
            continue;
        }
        let table = if dir == root { root_table.clone() } else { manifest(&dir) };
        if let Some((table, paths)) = table.as_ref().and_then(|t| declarations(t).map(|v| (t, v))) {
            workspace_members(&dir, table, paths, skip_dir, &mut out);
            workspaces.push(dir);
        } else {
            out.push(member(dir, None, table.as_ref(), None));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use McppMemberState::*;
    use std::fs;

    fn package(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("mcpp.toml"), "[package]\nname='same'\nversion='0.1.0'\n").unwrap();
    }

    #[test]
    fn mcpp_explicit_members_use_the_manifest_even_beyond_the_scan_depth() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let declared = ["packages/tools/image/resize", "src/sub/group/demo/tool"];
        for path in declared {
            package(&root.join(path));
        }
        package(&root.join("samples/orphan"));
        fs::write(root.join("mcpp.toml"), format!("[workspace]\nmembers = {declared:?}\n")).unwrap();
        let rows = members(root, &|_| false);
        assert_eq!(rows.iter().map(|r| r.state).collect::<Vec<_>>(), [VirtualRoot, Ready, Ready]);
        assert!(rows[1..].iter().all(|r| r.name == "same" && r.workspace_root.as_deref() == Some(root)));
        let configs = crate::detect_cpp(root, &Default::default(), &[], &|_| false);
        assert_eq!(configs.iter().filter(|c| c.kind == "mcpp").count(), 6);
        for path in declared {
            let test = configs.iter().find(|c| c.id == format!("mcpp:test:{path}")).unwrap();
            assert_eq!(test.cwd.as_deref(), Some(root.join(path).as_path()));
            assert_eq!(test.extras.params["mcppWorkspace"], ide_core::ipc_path::to_ipc(root));
        }
    }

    #[test]
    fn mcpp_paths_resolve_in_the_declaring_manifest_and_stay_inside_ready_members() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        for dir in ["app", "shared", "local", "tests", "unlisted"] {
            package(&root.join(dir));
        }
        fs::write(
            root.join("mcpp.toml"),
            "[workspace]\nmembers=['app','shared','local','tests']\n[workspace.dependencies]\nlib.core={path='shared'}",
        )
        .unwrap();
        fs::write(root.join("app/mcpp.toml"),"[package]\nname='app'\n[dependencies]\nlib.core.workspace=true\nlib.tools={path='../local'}\nother={path='../unlisted'}\n[dev-dependencies]\nlib.check={path='../tests'}").unwrap();
        let rows = members(root, &|_| false);
        assert_eq!(rows[1].dependencies, Some(vec![root.join("local").into(), root.join("shared").into()]));
        assert_eq!(rows[1].dev_dependencies, Some(vec![root.join("tests").into()]));
    }

    #[test]
    fn mcpp_root_package_keeps_distinct_members_and_marks_unavailable_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ws");
        for dir in ["valid", "excluded", "mixed", "bad"] {
            package(&root.join(dir));
        }
        package(&tmp.path().join("outside"));
        fs::write(root.join("mcpp.toml"), "[package]\nname='host'\n[workspace]\nmembers=['valid','./valid','missing','excluded','mixed','../outside','bad','apps/*']").unwrap();
        fs::write(root.join("bad/mcpp.toml"), "[").unwrap();
        fs::write(root.join("mixed/CMakeLists.txt"), "project(test)").unwrap();
        let skip = |p: &Path| p.ends_with("excluded");
        let states = || members(&root, &skip).into_iter().map(|m| m.state).collect::<Vec<_>>();
        assert_eq!(states(), [Ready, Ready, Duplicate, Missing, Excluded, Choose, Outside, Invalid, Invalid]);
        fs::create_dir_all(root.join("mixed/.openidea")).unwrap();
        fs::write(root.join("mixed/.openidea/build-system.local"), "cmake").unwrap();
        assert_eq!(states()[5], Cmake);
        assert!(!virtual_workspace(&root));
        let configs = crate::detect_cpp(&root, &Default::default(), &[], &skip);
        assert_eq!(configs.iter().filter(|c| c.kind == "mcpp" && c.is_test).count(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn mcpp_member_link_cannot_escape_the_workspace() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        package(&tmp.path().join("outside/lib"));
        std::os::unix::fs::symlink(tmp.path().join("outside"), root.join("links")).unwrap();
        fs::write(root.join("mcpp.toml"), "[workspace]\nmembers=['links/lib']").unwrap();
        assert_eq!(members(&root, &|_| false)[1].state, Outside);
    }
}
