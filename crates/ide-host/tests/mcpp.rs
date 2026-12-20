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
    let libraries =
        mcpp::mcpp_library_search(&host, "main", root.clone(), "cmdline".into(), RequestId::next()).await.unwrap();
    let catalog = serde_json::to_value(libraries).unwrap();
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
    use ide_dap::{Breakpoint, LaunchConfig};
    use ops::debug;
    let temp = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temp.path()).unwrap().join("debug example");
    let source = root.join("src/main.cpp");
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(root.join("mcpp.toml"), "[package]\nname = 'score_app'\nversion = '0.1.0'\n").unwrap();
    fs::write(root.join("src/score.cppm"), "export module score;\nexport int bonus(int n) { return n * 2; }\n")
        .unwrap();
    fs::write(
        &source,
        "import score;\n\nint main() {\n    int points = bonus(21);\n    return points == 42 ? 0 : 1;\n}\n",
    )
    .unwrap();
    let host = open(temp.path(), &root);
    let breakpoint = Breakpoint { line: 4, condition: None, hit_condition: None, log_message: None, enabled: true };
    debug::debug_set_breakpoints(&host, "main", source, vec![breakpoint]).await.unwrap();
    let launch = LaunchConfig {
        name: "score_app".into(),
        adapter: "lldb-dap".into(),
        request: "launch".into(),
        program: None,
        args: vec![],
        cwd: Some(root.into()),
        env: Default::default(),
        extra_json: Some(serde_json::json!({"mcpp":{"args":["run"]},"env":[]}).to_string()),
    };
    let session = debug::debug_start(&host, "main", launch).await.unwrap();
    let thread = tokio::time::timeout(std::time::Duration::from_secs(20), async {
        loop {
            if let Some(id) = debug::debug_stopped_thread(&host, session) {
                break id;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("breakpoint not reached");
    let frames = debug::debug_stack_trace(&host, session, thread).await.unwrap();
    assert_eq!(frames[0].line, 4);
    let value = debug::debug_evaluate(&host, session, Some(frames[0].id), "points".into()).await.unwrap();
    assert_eq!(value.value, "42");
    debug::debug_stop(&host, session).await.unwrap();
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
    let items = run::run_configs(&host, "main").await.unwrap();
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
