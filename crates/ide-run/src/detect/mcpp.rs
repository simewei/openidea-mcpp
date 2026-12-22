//! Read declared bin names without running build scripts. MCPP's build database groups
//! several programs into one set, so the set name is not a valid substitute for a bin.
use super::{ConfigExt, Scope, config, read_json, read_toml};
use crate::RunConfig;
use ide_core::{ipc_path::to_ipc, project_roots::resolve};
use std::path::Path;

// MCPP result.json: a build program can declare bins outside [targets].
// Use only the names from a matching native build. The launcher always asks
// MCPP for a fresh command and never executes a path from an old record.
fn built_programs(dir: &Path) -> Option<Vec<String>> {
    let target = dir.join("target");
    let last = read_json(&target.join(".last-result.json"))?;
    if last["kind"] != "mcpp.last-result" || last["data"]["status"] != "ok" {
        return None;
    }
    let record = dunce::canonicalize(last["data"]["result"].as_str()?).ok()?;
    if !record.starts_with(&target) || !record.ends_with("result.json") {
        return None;
    }
    let built = record.metadata().ok()?.modified().ok()?;
    for input in ["mcpp.toml", "build.mcpp", "mcpp.lock"] {
        if dir.join(input).metadata().and_then(|m| m.modified()).is_ok_and(|changed| changed > built) {
            return None;
        }
    }
    let result = read_json(&record)?;
    let data = &result["data"];
    let variant = &data["configuration"];
    if result["kind"] != "mcpp.result"
        || data["status"] != "ok"
        || data["finishedAt"] != last["data"]["finishedAt"]
        || variant["profile"] != "dev"
        || !variant["target"].is_null()
        || !variant["platform"].is_null()
    {
        return None;
    }
    let output = Path::new(variant["outputDir"].as_str()?);
    if !record.starts_with(output) || !output.starts_with(&target) {
        return None;
    }
    Some(
        data["artifacts"]
            .as_array()?
            .iter()
            .filter_map(|a| {
                let name = a["name"].as_str()?;
                let path = Path::new(a["path"].as_str()?);
                (a["kind"] == "bin"
                    && !name.is_empty()
                    && !name.starts_with('-')
                    && a["entry"]["main"] != false
                    && a["launch"]["via"].is_null()
                    && Path::new(a["launch"]["cwd"].as_str()?) == dir
                    && path.starts_with(output)
                    && path.is_file())
                .then(|| name.to_owned())
            })
            .collect(),
    )
}

pub(super) fn detect(root: &Path, dir: &Path, choice: &str, out: &mut Vec<RunConfig>) {
    let scope = Scope::new(root, dir);
    let path = to_ipc(dir);
    let mixed = dir.join("CMakeLists.txt").is_file();
    let make = |action: &str, bin: Option<&str>| {
        let id = bin.map(|name| format!("mcpp:bin:{name}")).unwrap_or_else(|| format!("mcpp:{action}"));
        let label = bin.map(|name| format!("run · {name}")).unwrap_or_else(|| action.to_owned());
        let mut item = config(scope.id(&id), scope.name(&format!("MCPP · {label}")), "mcpp", "mcpp", &[action])
            .in_dir(Some(dir.to_owned()));
        item.is_test = action == "test";
        if action == "run" {
            item.debug_adapter = Some("lldb-dap".into());
        }
        let params = &mut item.extras.params;
        params.insert("mcppRoot".into(), path.clone());
        params.insert("mcppAction".into(), action.into());
        if let Some(name) = bin {
            item.args.push(name.to_owned());
            params.insert("mcppBin".into(), name.to_owned());
        }
        if mixed {
            params.insert("buildSystemRoot".into(), path.clone());
            params.insert("buildSystemChoice".into(), choice.into());
        }
        item
    };
    if choice == "mcpp"
        && let Some(manifest) = read_toml(&dir.join("mcpp.toml"))
    {
        let start = out.len();
        let targets = manifest.get("targets").and_then(toml::Value::as_table);
        if let Some(targets) = targets {
            for (name, target) in targets {
                if target.get("kind").and_then(toml::Value::as_str) != Some("bin")
                    || target.get("main").and_then(toml::Value::as_bool) == Some(false)
                    || name.is_empty()
                    || name.starts_with('-')
                {
                    continue;
                }
                let mut item = make("run", Some(name));
                if let Some(main) = target.get("main").and_then(toml::Value::as_str) {
                    let file = resolve(dir, Path::new(main));
                    if file.starts_with(dir) && file.is_file() {
                        item.extras.params.insert("mcppMain".into(), to_ipc(&file));
                    }
                }
                out.push(item);
            }
        }
        if dir.join("build.mcpp").is_file() {
            for bin in built_programs(dir).unwrap_or_default() {
                if !out[start..].iter().any(|c| c.extras.params.get("mcppBin") == Some(&bin)) {
                    out.push(make("run", Some(&bin)));
                }
            }
        }
        if out.len() == start
            && targets.is_none()
            && manifest.contains_key("package")
            && dir.join("src/main.cpp").is_file()
        {
            let mut item = make("run", None);
            item.extras.params.insert("mcppMain".into(), to_ipc(&dir.join("src/main.cpp")));
            out.push(item);
        }
    }
    out.push(make("build", None));
    out.push(make("test", None));
    if choice == "mcpp" {
        let mut clean = make("clean", None);
        // Clean the member on its project host, even with a default SSH run target.
        clean.extras.target = Some(String::new());
        out.push(clean);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn mcpp_script_bins_require_a_successful_local_build() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let output = root.join("target/native");
        fs::create_dir_all(&output).unwrap();
        let record = output.join("result.json");
        let bin = output.join("service");
        fs::write(root.join("mcpp.toml"), "[package]\nname='game'").unwrap();
        fs::write(root.join("build.mcpp"), "").unwrap();
        fs::write(&bin, "").unwrap();
        let last =
            serde_json::json!({"kind":"mcpp.last-result","data":{"result":record,"status":"ok","finishedAt":21}});
        fs::write(root.join("target/.last-result.json"), last.to_string()).unwrap();
        let mut data = serde_json::json!({"kind":"mcpp.result","data":{"status":"ok","finishedAt":21,
            "configuration":{"outputDir":output,"profile":"dev","platform":null},
            "artifacts":[{"name":"service","path":bin,"kind":"bin","launch":{"cwd":root}}]}});
        fs::write(&record, data.to_string()).unwrap();
        let mut items = Vec::new();
        detect(&root, &root, "mcpp", &mut items);
        assert_eq!(items[0].args, ["run", "service"]);
        assert!(!items[0].extras.params.contains_key("mcppMain"));
        for (field, wrong) in [
            ("/data/status", "failed"),
            ("/data/configuration/profile", "release"),
            ("/data/configuration/platform", "other"),
        ] {
            let mut variant = data.clone();
            *variant.pointer_mut(field).unwrap() = wrong.into();
            fs::write(&record, variant.to_string()).unwrap();
            assert!(built_programs(&root).is_none());
        }
        data["data"]["artifacts"][0]["kind"] = "static".into();
        fs::write(&record, data.to_string()).unwrap();
        assert!(built_programs(&root).unwrap().is_empty());
    }

    #[test]
    fn mcpp_targets_follow_the_manifest_and_member_boundaries() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("游戏 server");
        fs::create_dir_all(dir.join("src")).unwrap();
        for name in ["main.cpp", "client.cpp", "lib.cppm"] {
            fs::write(dir.join("src").join(name), "").unwrap();
        }
        let manifest = dir.join("mcpp.toml");
        let runs = |choice: &str| {
            let mut all = Vec::new();
            detect(temp.path(), &dir, choice, &mut all);
            all.into_iter().filter(|c| c.debug_adapter.is_some()).collect::<Vec<_>>()
        };
        fs::write(&manifest, "[package]\nname='game'").unwrap();
        assert_eq!(runs("mcpp")[0].args, ["run"]);
        assert!(runs("ask").is_empty());
        fs::write(
            &manifest,
            r#"
[targets]
player = { kind = "bin", main = "./src/client.cpp" }
network = { kind = "lib" }
[targets.gateway]
kind = "bin"
main = "src/main.cpp"
"#,
        )
        .unwrap();
        let items = runs("mcpp");
        assert_eq!(items.len(), 2);
        for (bin, main) in [("player", "client.cpp"), ("gateway", "main.cpp")] {
            let item = items.iter().find(|c| c.args == ["run", bin]).unwrap();
            assert_eq!(item.extras.params["mcppMain"], to_ipc(&dir.join("src").join(main)));
            assert_eq!(item.extras.params["mcppBin"], bin);
        }
        fs::write(&manifest, "[targets.network]\nkind='lib'").unwrap();
        assert!(runs("mcpp").is_empty());
        fs::remove_file(dir.join("src/main.cpp")).unwrap();
        fs::write(&manifest, "[package]\nname='network'").unwrap();
        assert!(runs("mcpp").is_empty());
        fs::write(&manifest, "[targets.broken").unwrap();
        assert!(runs("mcpp").is_empty());
    }
}
