//! MCPP command routing through the real desktop host.
mod common;

use ide_build::compile::{BuildKind, BuildSystem};
use ide_core::RequestId;
use ide_host::{
    Host,
    ops::{self, mcpp, run},
};
use std::fs;
use std::path::Path;
use std::sync::Arc;

fn open(base: &Path, root: &Path) -> Arc<Host> {
    let host = Arc::new(Host::new(common::host_config(base)));
    host.trust.decide(root, true, false).unwrap();
    host.open_project("main", root).unwrap();
    host
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mcpp_config_list_does_not_start_member_tools() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("workspace");
    fs::create_dir_all(root.join(".openidea")).unwrap();
    fs::write(root.join("mcpp.toml"), "[workspace]\nmembers = ['apps/a', 'apps/b']\n").unwrap();
    for name in ["a", "b"] {
        let dir = root.join("apps").join(name);
        fs::create_dir_all(dir.join("tests")).unwrap();
        fs::write(dir.join("mcpp.toml"), format!("[package]\nname='{name}'\nversion='0.1.0'\n")).unwrap();
    }
    let cli = root.join("probe");
    fs::write(&cli, "#!/bin/sh\ntouch \"$(dirname \"$0\")/called\"\nexit 1\n").unwrap();
    fs::set_permissions(&cli, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(root.join(".openidea/settings.toml"), "[tools.mcpp]\npath = 'probe'\n").unwrap();
    let host = open(temp.path(), &root);
    let configs = run::run_configs(&host, "main").await.unwrap();
    let members = mcpp::mcpp_members(&host, "main").await.unwrap();
    assert_eq!(members.iter().filter(|m| m.state == ide_run::mcpp::McppMemberState::Ready).count(), 2);
    let build = ops::build::build_run(
        &host,
        "main",
        BuildKind::Build,
        None,
        None,
        RequestId::next(),
        vec![],
        ops::Channel::new(|_| {}),
    )
    .await;
    assert!(build.unwrap_err().message.contains("member"));
    assert!(!root.join("called").exists(), "opening the list ran the MCPP tool");
    assert_eq!(configs.iter().filter(|c| c.kind == "mcpp" && c.args == ["test"]).count(), 2);
    let b = configs.into_iter().find(|c| c.args == ["test"] && c.cwd.as_deref() == Some(&root.join("apps/b"))).unwrap();
    assert!(mcpp::mcpp_test_programs(&host, "main", b, RequestId::next()).await.is_err());
    assert!(root.join("called").exists());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mixed_build_choice_is_local_to_the_member_and_keeps_user_runs() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("C++ project");
    fs::create_dir_all(root.join(".openidea")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname = 'demo'\nversion = '0.1.0'\n").unwrap();
    fs::write(root.join("CMakeLists.txt"), "project(demo)").unwrap();
    fs::write(
        root.join(".openidea/run.toml"),
        "[[configurations]]\nid='user:old'\nkind='shell'\ncommand='echo'\nname='old'\n",
    )
    .unwrap();
    let host = open(temp.path(), &root);
    let configs = || run::configs(&host, "main").unwrap();
    let items = configs();
    assert!(items.iter().any(|c| c.extras.params.get("buildSystemChoice").is_some_and(|v| v == "ask")));
    assert!(!items.iter().any(|c| c.kind == "cmake"));
    let build = ops::build::build_run(
        &host,
        "main",
        BuildKind::Build,
        None,
        None,
        RequestId::next(),
        vec![],
        ops::Channel::new(|_| {}),
    )
    .await;
    assert!(build.unwrap_err().message.contains("Choose"));
    for selected in ["cmake", "mcpp"] {
        mcpp::mcpp_select_build_system(&host, "main", root.clone(), selected.to_owned()).await.unwrap();
        let items = configs();
        assert!(items.iter().any(|c| c.id == "user:old"));
        assert!(items.iter().any(|c| c.kind == selected), "{items:?}");
        assert!(!items.iter().any(|c| c.detected && matches!(c.kind.as_str(), "mcpp" | "cmake") && c.kind != selected));
    }
    host.set_project_trust(&root, false, false).await.unwrap();
    assert!(mcpp::mcpp_select_build_system(&host, "main", root.clone(), "cmake".into()).await.is_err());
    assert!(ide_core::project_roots::uses_mcpp(&root));
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires mcpp, mcpp-ide, a native toolchain and the mcpplibs catalogue"]
async fn local_mcpp_tools_build_run_and_add_a_library() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("模块 demo");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname = 'score_app'\nversion = '0.1.0'\n").unwrap();
    fs::write(root.join("src/score.cppm"), "export module score;\nexport int bonus(int n) { return n * 2; }\n")
        .unwrap();
    fs::write(root.join("src/main.cpp"), "import score;\n#include <cstdio>\nint main(int argc, char** argv) { if (argc == 2) std::printf(\"%s=%d\\n\",argv[1],bonus(21)); }\n").unwrap();
    let host = open(temp.path(), &root);
    let result = ops::build::build_run(
        &host,
        "main",
        BuildKind::Build,
        Some(root.clone()),
        None,
        RequestId::next(),
        vec![],
        ops::Channel::new(|_| {}),
    )
    .await
    .unwrap();
    assert_eq!(result.system, BuildSystem::Mcpp);
    assert!(result.success, "{result:?}");
    let mut cfg =
        run::configs(&host, "main").unwrap().into_iter().find(|c| c.kind == "mcpp" && c.args == ["run"]).unwrap();
    cfg.args.extend(["--".to_owned(), "bonus points".to_owned()]);
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let channel = ops::Channel::new(move |chunk| {
        let _ = tx.send(chunk);
    });
    run::run_start(&host, "main", cfg, channel, Some(RequestId::next())).await.unwrap();
    let mut stdout = String::new();
    tokio::time::timeout(std::time::Duration::from_secs(40), async {
        while let Some(chunk) = rx.recv().await {
            if let ide_run::OutputChunk::Stdout { text } = chunk {
                stdout.push_str(&text);
            }
            if stdout.contains("bonus points=42") {
                break;
            }
        }
    })
    .await
    .unwrap();
    assert!(stdout.contains("bonus points=42"), "{stdout}");
    for (view, field) in [
        (mcpp::McppView::Modules, "nodes"),
        (mcpp::McppView::Packages, "nodes"),
        (mcpp::McppView::Cache, "byKind"),
        (mcpp::McppView::Summary, "targets"),
    ] {
        let json = mcpp::mcpp_view(&host, "main", root.clone(), view, RequestId::next()).await.unwrap();
        assert!(serde_json::from_str::<serde_json::Value>(&json).unwrap()[field].is_array());
    }
    let libraries = mcpp::mcpp_library_search(
        &host,
        "main",
        root.clone(),
        "cmdline".into(),
        Some("mcpplibs".into()),
        RequestId::next(),
    )
    .await
    .unwrap();
    let catalog = serde_json::to_value(libraries.packages).unwrap();
    let library = catalog.as_array().unwrap().iter().find(|lib| lib["identity"] == "mcpplibs.cmdline").unwrap();
    let version = library["versions"][0].as_str().unwrap();
    mcpp::mcpp_library_add(
        &host,
        "main",
        root.clone(),
        "mcpplibs.cmdline".into(),
        version.to_owned(),
        RequestId::next(),
    )
    .await
    .unwrap();
    let manifest: toml::Table = toml::from_str(&fs::read_to_string(root.join("mcpp.toml")).unwrap()).unwrap();
    assert_eq!(manifest["dependencies"]["mcpplibs"]["cmdline"].as_str(), Some(version));
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires MCPP, a native LLVM toolchain and permission to debug a child process"]
async fn mcpp_debug_stops_after_assignment_in_the_built_program() {
    use ide_core::{IdeEvent, event::DebugEvent};
    use ide_dap::{Breakpoint, LaunchConfig, StepKind};
    use ops::debug;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("模块 debug");
    let source = root.join("src/main.cpp");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname = 'score_app'\nversion = '0.1.0'\n").unwrap();
    fs::write(
        &source,
        "import score;\n\nint main() {\n    int points = bonus(21);\n    points += 1;\n    return points == 43 ? 0 : 1;\n}\n",
    )
    .unwrap();
    let (tx, mut events) = tokio::sync::mpsc::unbounded_channel();
    let mut config = common::host_config(temp.path());
    config.sink_for = Box::new(move |_| {
        let tx = tx.clone();
        Arc::new(move |e| {
            if let IdeEvent::Debug { session, event } = e {
                let _ = tx.send((session, event));
            }
        })
    });
    let host = Arc::new(Host::new(config));
    host.trust.decide(&root, true, false).unwrap();
    host.open_project("main", &root).unwrap();
    let breakpoint = Breakpoint { line: 4, condition: None, hit_condition: None, log_message: None, enabled: true };
    debug::debug_set_breakpoints(&host, "main", source.clone(), vec![breakpoint]).await.unwrap();
    let launch = LaunchConfig {
        name: "score_app".into(),
        adapter: "lldb-dap".into(),
        request: "launch".into(),
        program: None,
        args: vec![],
        cwd: Some(root.clone().into()),
        env: Default::default(),
        extra_json: Some(serde_json::json!({"mcpp":{"args":["run"]},"env":[]}).to_string()),
    };
    for factor in [2, 3] {
        if factor == 3 {
            fs::write(
                root.join("mcpp.toml"),
                "[package]\nname='score_app'\nversion='0.1.0'\n[build]\ndefault-profile='release'",
            )
            .unwrap();
            mcpp::mcpp_select_profile(&host, "main", root.clone(), mcpp::McppProfile::Dev).await.unwrap();
        }
        fs::write(
            root.join("src/score.cppm"),
            format!("export module score;\nexport int bonus(int n) {{ return n * {factor}; }}\n"),
        )
        .unwrap();
        let session = debug::debug_start(&host, "main", launch.clone()).await.unwrap();
        for line in [4, 5] {
            let thread = tokio::time::timeout(std::time::Duration::from_secs(20), async {
                while let Some((id, event)) = events.recv().await {
                    if id != session {
                        continue;
                    }
                    match event {
                        DebugEvent::Stopped { thread_id, .. } => return thread_id,
                        DebugEvent::Exited { code, .. } => {
                            panic!("program exited with {code} before line {}", line + 1)
                        }
                        DebugEvent::Terminated => panic!("session ended before line {}", line + 1),
                        _ => {}
                    }
                }
                panic!("debug event stream closed")
            })
            .await
            .expect("no stop event");
            assert_eq!(debug::debug_stopped_thread(&host, session), Some(thread));
            let frame = debug::debug_stack_trace(&host, session, thread).await.unwrap().remove(0);
            assert_eq!(frame.path.as_deref(), Some(source.as_path()));
            assert_eq!(frame.line, line);
            let expected = (factor * 21 + line - 4).to_string();
            let scopes = debug::debug_scopes(&host, session, frame.id).await.unwrap();
            let locals = scopes.iter().find(|s| s.name == "Locals").unwrap();
            let variables = debug::debug_variables(&host, session, locals.variables_reference).await.unwrap();
            let points = variables.iter().find(|v| v.name == "points").unwrap();
            assert_eq!(points.value, expected);
            let watch = debug::debug_evaluate_in(&host, session, Some(frame.id), "points".into(), Some("watch".into()))
                .await
                .unwrap();
            assert_eq!(watch.value, expected);
            if line == 4 {
                debug::debug_step(&host, session, thread, StepKind::Over).await.unwrap();
            } else if factor == 2 {
                debug::debug_resume(&host, session, thread).await.unwrap();
                let exit = tokio::time::timeout(std::time::Duration::from_secs(10), async {
                    while let Some((id, event)) = events.recv().await {
                        if id == session
                            && let DebugEvent::Exited { code, .. } = event
                        {
                            return code;
                        }
                    }
                    panic!("debug event stream closed")
                })
                .await
                .expect("program did not exit");
                assert_eq!(exit, 0);
            } else {
                debug::debug_stop(&host, session).await.unwrap();
            }
        }
    }
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires MCPP and mcpp-ide 1.6 with a native toolchain"]
async fn mcpp_named_programs_and_exact_test_launch() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("游戏 demo");
    fs::create_dir_all(root.join("src/bin")).unwrap();
    fs::create_dir_all(root.join("tests")).unwrap();
    fs::write(
        root.join("mcpp.toml"),
        r#"[package]
name = "game"
version = "0.1.0"
[build]
sources = ["src/*.cppm"]
[targets.gateway]
kind = "bin"
main = "src/bin/server.cpp"
[targets.player]
kind = "bin"
main = "src/bin/client.cpp"
"#,
    )
    .unwrap();
    fs::write(root.join("src/network.cppm"), "export module network;\nexport int score() { return 42; }\n").unwrap();
    for (path, name) in [
        ("src/bin/server.cpp", "gateway"),
        ("src/bin/client.cpp", "player"),
        ("tests/network.cpp", "network"),
        ("tests/network_extra.cpp", "network_extra"),
    ] {
        fs::write(root.join(path), format!("#include <cstdio>\nint main() {{ std::puts(\"{name}\"); }}\n")).unwrap();
    }
    let host = open(temp.path(), &root);
    let mut items = run::run_configs(&host, "main").await.unwrap();
    let base = items.iter().find(|c| c.args == ["test"]).unwrap().clone();
    items.extend(mcpp::mcpp_test_programs(&host, "main", base, RequestId::next()).await.unwrap());
    assert_eq!(items.iter().filter(|c| c.kind == "mcpp" && c.debug_adapter.is_some()).count(), 2);
    assert_eq!(items.iter().filter(|c| c.kind == "mcpp" && c.is_test).count(), 3, "{items:?}");
    for (action, name) in [("run", "player"), ("run", "gateway"), ("test", "network")] {
        let cfg = items.iter().find(|c| c.args == [action, name]).unwrap().clone();
        if action == "test" {
            let files = serde_json::from_str::<Vec<String>>(&cfg.extras.params["mcppFiles"]).unwrap();
            assert_eq!(files, [ide_core::ipc_path::to_ipc(&root.join("tests/network.cpp"))]);
        }
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let channel = ops::Channel::new(move |chunk| {
            let _ = tx.send(chunk);
        });
        run::run_start(&host, "main", cfg, channel, Some(RequestId::next())).await.unwrap();
        let text = tokio::time::timeout(std::time::Duration::from_secs(15), async {
            while let Some(chunk) = rx.recv().await {
                if let ide_run::OutputChunk::Stdout { text } = chunk {
                    return text;
                }
            }
            panic!("program produced no output");
        })
        .await
        .unwrap();
        assert_eq!(text.trim(), name);
    }
    fs::write(root.join("src/bin/server.cpp"), "invalid c++").unwrap();
    let broken = items.iter().find(|c| c.args == ["run", "gateway"]).unwrap().clone();
    let started = run::run_start(&host, "main", broken, ops::Channel::new(|_| {}), Some(RequestId::next())).await;
    assert!(started.is_err(), "failed build ran a stale binary");
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn dependency_list_distinguishes_versions_sources_and_trust() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("demo");
    fs::create_dir_all(&root).unwrap();
    fs::write(
        root.join("mcpp.toml"),
        r#"[package]
name = "demo"
version = "0.1.0"
[dependencies]
mcpplibs.cmdline = "0.6.0"
helper = { path = "../helper" }
optional = { version = "1", features = ["net"] }
util = { workspace = true }
external = { registry = "local" }
[dev-dependencies]
mcpplibs.mtest = "0.11.3"
mcpplibs.cmdline = "0.4.0"
[build-dependencies]
mcpp.plugins = "0.27.0"
"#,
    )
    .unwrap();
    fs::write(
        root.join("mcpp.lock"),
        r#"[package."mcpplibs.cmdline"]
version = "0.5.0"
"#,
    )
    .unwrap();
    let host = open(temp.path(), &root);
    let rows = mcpp::mcpp_dependencies(&host, "main", root.clone()).await.unwrap();
    assert_eq!(rows.len(), 8);
    assert!(rows.iter().any(|row| row.identity == "external" && !row.editable));
    assert!(rows.iter().filter(|row| row.section == "dev-dependencies").all(|row| row.resolved.is_none()));
    let simple = rows.iter().filter(|row| row.editable).collect::<Vec<_>>();
    assert_eq!(simple.len(), 1);
    assert_eq!(simple[0].identity, "mcpplibs.cmdline");
    assert_eq!(simple[0].version.as_deref(), Some("0.6.0"));
    assert_eq!(simple[0].resolved.as_deref(), Some("0.5.0"));
    host.set_project_trust(&root, false, false).await.unwrap();
    assert!(mcpp::mcpp_dependencies(&host, "main", root.clone()).await.is_err());
    assert!(
        mcpp::mcpp_manage_dependency(
            &host,
            "main",
            root.clone(),
            mcpp::McppDependencyAction::Fetch { from: None },
            RequestId::next()
        )
        .await
        .is_err()
    );
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires mcpp-ide 1.6 and MCPP on PATH"]
async fn dependency_edits_use_mcpp_and_recheck_the_selected_version() {
    use mcpp::McppDependencyAction::*;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("依赖 demo");
    fs::create_dir_all(root.join("src")).unwrap();
    let manifest = root.join("mcpp.toml");
    fs::write(&manifest, "[package]\nname = 'demo'\nversion = '0.1.0'\n[dependencies]\nmcpplibs.cmdline = \"0.5.0\"\n")
        .unwrap();
    fs::write(root.join("src/main.cpp"), "int main() {}").unwrap();
    let host = open(temp.path(), &root);
    let name = "mcpplibs.cmdline";
    let mutate = |action| mcpp::mcpp_manage_dependency(&host, "main", root.clone(), action, RequestId::next());
    assert!(
        mcpp::mcpp_library_add(&host, "main", root.clone(), name.into(), "0.6.0".into(), RequestId::next())
            .await
            .is_err()
    );
    mutate(Change { dependency: name.into(), previous: "0.5.0".into(), version: "0.6.0".into() }).await.unwrap();
    assert!(mutate(Remove { dependency: name.into(), previous: "0.5.0".into() }).await.is_err());
    let entries = mcpp::mcpp_dependencies(&host, "main", root.clone()).await.unwrap();
    assert_eq!(entries[0].version.as_deref(), Some("0.6.0"));
    mutate(Remove { dependency: name.into(), previous: "0.6.0".into() }).await.unwrap();
    assert!(mcpp::mcpp_dependencies(&host, "main", root.clone()).await.unwrap().is_empty());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn package_graph_follows_declared_requests_and_preserves_distinct_versions() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("app");
    let dir = root.join("target/.build-mcpp");
    fs::create_dir_all(&dir).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname='demo'\nversion='1.0.0'\n[dependencies]\nlibs.codec='1'\n")
        .unwrap();
    let host = open(temp.path(), &root);
    let query = || mcpp::mcpp_view(&host, "main", root.clone(), mcpp::McppView::Packages, RequestId::next());
    let direct: serde_json::Value = serde_json::from_str(&query().await.unwrap()).unwrap();
    assert_eq!(direct["manifestOnly"], true);
    assert_eq!(direct["edges"], serde_json::json!([{"from":"demo","to":"libs.codec"}]));
    fs::write(
        dir.join("graph.json"),
        r#"{"kind":"mcpp.graph","version":1,"packages":[
        {"package":{"canonical":"demo@1"},"root":true,"requested_by":[]},
        {"package":{"canonical":"libs.codec@1"},"requested_by":[{"requester":"demo@1"},{"requester":"demo@1"}]},
        {"package":{"canonical":"libs.base@1"},"requested_by":[{"requester":"libs.codec@1"}]},
        {"package":{"canonical":"libs.base@2"},"requested_by":[{"requester":"demo@1","table":"[build-dependencies]"}]}
    ]}"#,
    )
    .unwrap();
    let graph: serde_json::Value = serde_json::from_str(&query().await.unwrap()).unwrap();
    assert_eq!(graph["manifestOnly"], false);
    assert_eq!(graph["nodes"].as_array().unwrap().len(), 4);
    assert_eq!(
        graph["edges"],
        serde_json::json!([
            {"from":"demo@1","to":"libs.base@2"},{"from":"demo@1","to":"libs.codec@1"},{"from":"libs.codec@1","to":"libs.base@1"}
        ])
    );
    host.set_project_trust(&root, false, false).await.unwrap();
    assert!(query().await.is_err());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires MCPP, mcpplibs.mtest 0.11.3 and permission to debug a child process"]
async fn mcpp_case_run_and_debug_select_the_same_id() {
    use ide_core::{IdeEvent, event::DebugEvent};
    use std::time::Duration;
    use tokio::time::timeout;

    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("mtest demo");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("tests")).unwrap();
    fs::write(
        root.join("mcpp.toml"),
        "[package]\nname='demo'\nversion='0.1.0'\n[dev-dependencies]\nmcpplibs.mtest='0.11.3'\n",
    )
    .unwrap();
    fs::write(root.join("src/main.cpp"), "int main() {}").unwrap();
    let source = r#"import mcpplibs.mtest;
using namespace mcpplibs::mtest;
UTest first{"connect", [] { expect(eq(1 + 1, 2)); }};
UTest second{"connect slow", [] { expect(eq(1 + 1, 3)); }};
"#;
    fs::write(root.join("tests/network.cpp"), source).unwrap();
    fs::write(root.join("tests/network_extra.cpp"), source.replace("eq(1 + 1, 2)", "eq(1 + 1, 3)")).unwrap();
    let (tx, mut events) = tokio::sync::mpsc::unbounded_channel();
    let mut config = common::host_config(temp.path());
    config.sink_for = Box::new(move |_| {
        let tx = tx.clone();
        Arc::new(move |e| {
            if let IdeEvent::Debug { session, event: DebugEvent::Exited { code, .. } } = e {
                let _ = tx.send((session, code));
            }
        })
    });
    let host = Arc::new(Host::new(config));
    host.trust.decide(&root, true, false).unwrap();
    host.open_project("main", &root).unwrap();
    mcpp::mcpp_select_profile(&host, "main", root.clone(), mcpp::McppProfile::Dev).await.unwrap();
    let mut items = run::run_configs(&host, "main").await.unwrap();
    let base = items.iter().find(|c| c.args == ["test"]).unwrap().clone();
    items.extend(mcpp::mcpp_test_programs(&host, "main", base, RequestId::next()).await.unwrap());
    let program = items.iter().find(|c| c.args == ["test", "network"]).unwrap();
    let all = items.iter().find(|c| c.args == ["test"]).unwrap();
    for (base, id, count) in
        [(program, Some("connect"), 1), (program, Some("connect slow"), 1), (program, None, 2), (all, None, 2)]
    {
        let mut cfg = base.clone();
        if let Some(id) = id {
            cfg.extras.params.insert("mcppCase".into(), id.into());
        }
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let output = ops::Channel::new(move |chunk| {
            if let ide_run::OutputChunk::Stdout { text } = chunk {
                let _ = tx.send(text);
            }
        });
        run::run_start(&host, "main", cfg, output, Some(RequestId::next())).await.unwrap();
        let result = timeout(Duration::from_secs(20), async {
            let mut stdout = String::new();
            while let Some(chunk) = rx.recv().await {
                stdout.push_str(&chunk);
                for line in stdout.lines() {
                    if let Ok(record) = serde_json::from_str::<serde_json::Value>(line)
                        && record["test"] == "network"
                    {
                        return record;
                    }
                }
            }
            panic!("missing mtest report: {stdout}");
        })
        .await
        .unwrap();
        let cases = result["cases"].as_array().unwrap();
        assert_eq!(cases.len(), count, "{result}");
        if let Some(id) = id {
            assert_eq!(cases[0]["id"], id);
            if id == "connect" {
                assert_eq!(result["exit_code"], 0);
            } else {
                assert_eq!(cases[0]["failures"][0]["line"], 4);
                assert_eq!(cases[0]["failures"][0]["actual"], "2");
            }
        }
    }
    let launch = ide_dap::LaunchConfig {
        name: "connect".into(),
        adapter: "lldb-dap".into(),
        request: "launch".into(),
        program: None,
        args: vec![],
        cwd: Some(root.clone().into()),
        env: Default::default(),
        extra_json: Some(serde_json::json!({"mcpp":{"args":["test","network"],"case":"connect"}}).to_string()),
    };
    let session = ops::debug::debug_start(&host, "main", launch).await.unwrap();
    let (id, code) = timeout(Duration::from_secs(20), events.recv()).await.unwrap().unwrap();
    assert_eq!(id, session);
    assert_eq!(code, 0);
    host.shutdown().await;
}

#[tokio::test]
async fn invalid_mtest_selections_never_fall_back_to_a_broader_run() {
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("demo");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname='demo'\nversion='0.1.0'\n").unwrap();
    let host = open(temp.path(), &root);
    let mut config = run::configs(&host, "main").unwrap().into_iter().find(|c| c.args == ["test"]).unwrap();
    config.extras.params.insert("mcppTest".into(), "network".into());
    for id in ["connect", "", "a\nb", "!other", "?optional"] {
        config.extras.params.insert("mcppCase".into(), id.into());
        let err = run::run_start(&host, "main", config.clone(), ops::Channel::new(|_| {}), None).await.unwrap_err();
        if id == "connect" {
            assert!(err.message.contains("selected MCPP test program"));
            config.args.push("network".into());
        } else {
            assert!(err.message.contains("single mtest case"));
        }
    }
    host.shutdown().await;
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_old_configured_mcpp_stops_before_index_build_and_direct_cli_commands() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("MCPP project");
    fs::create_dir_all(root.join(".openidea")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname='demo'\nversion='0.1.0'\n").unwrap();
    fs::create_dir(root.join("src")).unwrap();
    fs::write(root.join("src/main.cpp"), "int main() {}").unwrap();
    let cli = root.join("selected mcpp");
    fs::write(
        &cli,
        r#"#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "mcpp 2026.12.13.2"
else
  touch unexpected-command
fi
"#,
    )
    .unwrap();
    fs::set_permissions(&cli, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(
        root.join(".openidea/settings.toml"),
        "[tools.mcpp]\npath = 'selected mcpp'\n[tools.mcpp-ide]\npath = 'missing-backend'\n",
    )
    .unwrap();
    let host = open(temp.path(), &root);
    let check = |error: ide_core::IdeError| {
        assert_eq!(error.kind, ide_core::error::ErrorKind::Unavailable, "{error}");
        assert!(
            error.message.contains("2026.12.13.2") && error.message.contains(ide_core::mcpp::MIN_VERSION),
            "{error}"
        );
    };
    check(
        mcpp::mcpp_library_search(&host, "main", root.clone(), "asio".into(), None, RequestId::next())
            .await
            .err()
            .unwrap(),
    );
    check(
        mcpp::mcpp_manage_dependency(
            &host,
            "main",
            root.clone(),
            mcpp::McppDependencyAction::Fetch { from: None },
            RequestId::next(),
        )
        .await
        .unwrap_err(),
    );
    check(
        ops::build::build_run(
            &host,
            "main",
            BuildKind::Build,
            None,
            None,
            RequestId::next(),
            vec![],
            ops::Channel::new(|_| {}),
        )
        .await
        .unwrap_err(),
    );
    let items = run::configs(&host, "main").unwrap();
    for action in ["clean", "test", "run"] {
        let config = items.iter().find(|c| c.args == [action]).unwrap().clone();
        check(run::run_start(&host, "main", config, ops::Channel::new(|_| {}), None).await.unwrap_err());
    }
    let info = ops::tools::tools_info(&host, "main", "mcpp".into()).await.unwrap();
    assert_eq!(info.version.as_deref(), Some("2026.12.13.2"));
    assert!(info.unavailable_reason.unwrap().contains(ide_core::mcpp::MIN_VERSION));
    fs::write(&cli, "#!/bin/sh\necho 'mcpp 2026.12.20.2'\n").unwrap();
    let info = ops::tools::tools_info(&host, "main", "mcpp".into()).await.unwrap();
    assert_eq!(info.version.as_deref(), Some(ide_core::mcpp::MIN_VERSION));
    assert!(info.unavailable_reason.is_none());
    assert!(!root.join("unexpected-command").exists());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shared_mcpp_results_match_declared_package_outputs_even_with_a_common_cwd() {
    use serde_json::json;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("workspace");
    let output = root.join("target/native");
    let plan = output.join("plans/current");
    fs::create_dir_all(&plan).unwrap();
    fs::write(root.join("mcpp.toml"), "[workspace]\nmembers=['apps/a','apps/b']").unwrap();
    fs::write(root.join("mcpp.lock"), "[package.util]\nversion='2.1.0'").unwrap();
    let mut artifacts = vec![];
    for name in ["a", "b", "extra"] {
        let member = root.join("apps").join(name);
        fs::create_dir_all(&member).unwrap();
        fs::write(
            member.join("mcpp.toml"),
            format!("[package]\nname='{name}'\nnamespace='example'\n[dependencies]\nutil='2'"),
        )
        .unwrap();
        fs::write(member.join("build.mcpp"), "").unwrap();
        let dir = output.join("bin").join(name);
        fs::create_dir_all(&dir).unwrap();
        for bin in ["app", name] {
            let path = dir.join(bin);
            fs::write(&path, "").unwrap();
            artifacts.push(json!({"kind":"bin","name":bin,"path":path,"launch":{"cwd":root}}));
        }
    }
    let steps = "# mcpp steps v2\t6\tdev\nP\texample.a\t1\t0\t2\ta\tv1 (apps/a)\tproject\nP\textra\t1\t0\t2\textra\tv1 (apps/extra)\tproject\nP\tb\t1\t0\t2\tb\tv1 (apps/b)\tproject\nO\t0\t1\tbin/a/app\nO\t0\t2\tbin/a/a\nO\t1\t3\tbin/extra/app\nO\t1\t4\tbin/extra/extra\nO\t2\t5\tbin/b/app\nO\t2\t6\tbin/b/b";
    fs::write(plan.join("steps.tsv"), steps).unwrap();
    let pointer = root.join("target/.last-result.json");
    let file = plan.join("result.json");
    let last = json!({"kind":"mcpp.last-result","schemaVersion":1,"kindVersion":1,"data":{"status":"ok","finishedAt":42,"result":file}});
    let result = json!({"kind":"mcpp.result","schemaVersion":1,"kindVersion":1,"data":{"status":"ok","finishedAt":42,
        "configuration":{"outputDir":output,"profile":"dev"},"artifacts":artifacts}});
    fs::write(&pointer, last.to_string()).unwrap();
    fs::write(&file, result.to_string()).unwrap();
    let host = open(temp.path(), &root);
    let read = |previous| mcpp::mcpp_build_result(&host, "main", root.clone(), previous);
    let record = read(None).await.unwrap().unwrap();
    assert_eq!(record.packages, vec![Some(root.join("apps/a").into()), None, Some(root.join("apps/b").into())]);
    assert_eq!(record.output.unwrap(), output);
    assert_eq!(record.directory.unwrap(), plan);
    assert!(read(Some(record.revision.clone())).await.unwrap().is_none());
    for (name, expected) in [("a", Some("2.1.0")), ("extra", None)] {
        let rows = mcpp::mcpp_dependencies(&host, "main", root.join("apps").join(name)).await.unwrap();
        assert_eq!(rows[0].resolved.as_deref(), expected);
    }
    let configs = run::run_configs(&host, "main").await.unwrap();
    for name in ["a", "b"] {
        let member = root.join("apps").join(name);
        let mut bins = configs
            .iter()
            .filter(|c| c.cwd.as_deref() == Some(&member))
            .filter_map(|c| c.extras.params.get("mcppBin").map(String::as_str))
            .collect::<Vec<_>>();
        bins.sort();
        let mut expected = ["app", name];
        expected.sort();
        assert_eq!(bins, expected);
    }
    fs::write(plan.join("steps.tsv"), format!("{steps}\nO\t2\t1\tbin/a/app")).unwrap();
    let configs = run::run_configs(&host, "main").await.unwrap();
    assert!(!configs.iter().any(|c| c.cwd.as_deref() == Some(&root.join("apps/a")) && c.args == ["run", "app"]));
    for (key, invalid) in
        [("/kindVersion", json!(2)), ("/data/finishedAt", json!(43)), ("/data/result", json!(root.join("result.json")))]
    {
        let mut bad = last.clone();
        *bad.pointer_mut(key).unwrap() = invalid;
        fs::write(&pointer, bad.to_string()).unwrap();
        assert!(read(None).await.unwrap().unwrap().status.is_empty());
    }
    fs::remove_file(pointer).unwrap();
    assert!(read(Some(record.revision)).await.unwrap().unwrap().status.is_empty());
    host.set_project_trust(&root, false, false).await.unwrap();
    assert!(read(None).await.is_err());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn member_profiles_persist_outside_the_project_and_dependencies_show_their_source() {
    use mcpp::McppProfile::*;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("workspace");
    let first = root.join("first");
    let second = root.join("second");
    for dir in [&first, &second] {
        fs::create_dir_all(dir).unwrap();
        fs::write(
            dir.join("mcpp.toml"),
            format!(
                "[package]\nname='{}'\n[dependencies]\nlib.net.workspace=true\nlib.math='3'",
                dir.file_name().unwrap().to_string_lossy()
            ),
        )
        .unwrap();
    }
    fs::write(
        root.join("mcpp.toml"),
        "[workspace]\nmembers=['first','second']\n[workspace.dependencies]\nlib.net='1'\nlib.math='2'",
    )
    .unwrap();
    fs::write(root.join("mcpp.lock"), "[package.'lib.net']\nversion='1.2.3'\nsource='index+lib@1.2.3'").unwrap();
    let host = open(temp.path(), &root);
    let rows = mcpp::mcpp_dependencies(&host, "main", first.clone()).await.unwrap();
    assert_eq!(rows[0].inherited, Some(false));
    assert_eq!(rows[0].workspace_version.as_deref(), Some("2"));
    assert_eq!(rows[0].version.as_deref(), Some("3"));
    assert_eq!(rows[1].inherited, Some(true));
    assert_eq!(rows[1].workspace_version.as_deref(), Some("1"));
    assert_eq!(rows[1].resolved.as_deref(), Some("1.2.3"));
    assert_eq!(rows[1].source.as_deref(), Some("index+lib@1.2.3"));
    assert!(!rows[1].editable);
    assert!(mcpp::mcpp_select_profile(&host, "main", root.clone(), Dev).await.is_err());
    mcpp::mcpp_select_profile(&host, "main", first.clone(), Dev).await.unwrap();
    mcpp::mcpp_select_profile(&host, "main", second.clone(), Release).await.unwrap();
    host.shutdown().await;
    drop(host);
    let host = open(temp.path(), &root);
    let profiles = mcpp::mcpp_profiles(&host, "main").await.unwrap();
    let values = serde_json::to_value(profiles).unwrap();
    assert_eq!(values[ide_core::ipc_path::to_ipc(&first)], "dev");
    assert_eq!(values[ide_core::ipc_path::to_ipc(&second)], "release");
    mcpp::mcpp_select_profile(&host, "main", first.clone(), Project).await.unwrap();
    assert_eq!(mcpp::mcpp_profiles(&host, "main").await.unwrap().len(), 1);
    assert_eq!(fs::read_dir(&first).unwrap().count(), 1);
    host.set_project_trust(&root, false, false).await.unwrap();
    assert!(mcpp::mcpp_select_profile(&host, "main", first, Release).await.is_err());
    assert!(mcpp::mcpp_profiles(&host, "main").await.is_err());
    host.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires MCPP and the native toolchain"]
async fn mcpp_profile_overrides_release_and_preserves_program_arguments() {
    use mcpp::McppProfile::*;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("profile demo");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname='example'\nversion='0.1.0'\n[build]\ndefault-profile='release'")
        .unwrap();
    fs::write(root.join("src/main.cpp"),"#include <cstdio>\nint main(int argc, char** argv) { if (argc==3) std::printf(\"%s|%s\\n\",argv[1],argv[2]); }").unwrap();
    let host = open(temp.path(), &root);
    let environment = mcpp::mcpp_environment(&host, "main", root.clone()).await.unwrap();
    assert_eq!(environment.default_profile.as_deref(), Some("release"));
    for (profile, expected) in [(Project, "release"), (Release, "release"), (Dev, "dev")] {
        mcpp::mcpp_select_profile(&host, "main", root.clone(), profile).await.unwrap();
        let built = ops::build::build_run(
            &host,
            "main",
            BuildKind::Build,
            Some(root.clone()),
            None,
            RequestId::next(),
            vec![],
            ops::Channel::new(|_| {}),
        )
        .await
        .unwrap();
        assert!(built.success, "{built:?}");
        let record = mcpp::mcpp_build_result(&host, "main", root.clone(), None).await.unwrap().unwrap();
        assert_eq!(record.profile.as_deref(), Some(expected));
    }
    let mut config =
        run::configs(&host, "main").unwrap().into_iter().find(|c| c.kind == "mcpp" && c.args == ["run"]).unwrap();
    config.args.extend(["--".into(), "中文 参数".into(), "--release".into()]);
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    run::run_start(
        &host,
        "main",
        config,
        ops::Channel::new(move |chunk| {
            let _ = tx.send(chunk);
        }),
        Some(RequestId::next()),
    )
    .await
    .unwrap();
    let mut stdout = String::new();
    tokio::time::timeout(std::time::Duration::from_secs(45), async {
        while let Some(chunk) = rx.recv().await {
            if let ide_run::OutputChunk::Stdout { text } = chunk {
                stdout.push_str(&text);
            }
            if stdout.contains("中文 参数|--release") {
                break;
            }
        }
    })
    .await
    .unwrap();
    assert!(stdout.contains("中文 参数|--release"), "{stdout}");
    assert_eq!(
        mcpp::mcpp_build_result(&host, "main", root.clone(), None).await.unwrap().unwrap().profile.as_deref(),
        Some("dev")
    );
    host.shutdown().await;
}
