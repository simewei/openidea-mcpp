//! Creates real projects with each generator and builds them, with the toolchains
//! installed on this machine (`--ignored`; most generators need the network).
//! `cargo test -p ide-scaffold --test scaffold_smoke -- --ignored --exact <generator>`
//! runs one; an upstream CLI changing its options shows up here first.

use ide_core::CancellationToken;
use ide_scaffold::{CreateRequest, ScaffoldEvent, create};
use std::path::Path;
use std::process::Command;

fn smoke(generator: &str, values: &[(&str, &str)], build: &[&str]) {
    let tmp = tempfile::tempdir().unwrap();
    let req = CreateRequest {
        generator: generator.into(),
        location: tmp.path().to_path_buf().into(),
        name: "smoke-app".into(),
        git: true,
        values: values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
    };
    let dir = create(&req, None, &CancellationToken::new(), &|e| match e {
        ScaffoldEvent::Step { text } => eprintln!("== {text}"),
        ScaffoldEvent::Line { text } => eprintln!("   {text}"),
    })
    .unwrap_or_else(|e| panic!("{generator}: {}", e.message));
    assert!(dir.join(".git").is_dir(), "{generator}: no repository");
    if build.is_empty() {
        return;
    }
    run(&dir, build);
}

fn run(dir: &Path, argv: &[&str]) {
    let program = ide_core::process::find_executable(argv[0], &std::env::var_os("PATH").unwrap_or_default())
        .unwrap_or_else(|| dir.join(argv[0]));
    let status = Command::new(program).args(&argv[1..]).current_dir(dir).status().unwrap();
    assert!(status.success(), "`{}` failed in {}", argv.join(" "), dir.display());
}

macro_rules! smoke {
    ($($name:ident: $generator:literal, [$(($k:literal, $v:literal)),* $(,)?], [$($arg:literal),* $(,)?];)*) => {
        $(
            #[test]
            #[ignore]
            fn $name() {
                smoke($generator, &[$(($k, $v)),*], &[$($arg),*]);
            }
        )*
    };
}

smoke! {
    empty: "empty", [], [];
    mcpp: "mcpp", [], ["mcpp", "build"];
    mcpp_lib: "mcpp", [("kind", "lib")], ["mcpp", "build"];
    cpp: "cpp", [], ["cmake", "-S", ".", "-B", "build"];
    cpp_c: "cpp", [("lang", "c")], ["cmake", "-S", ".", "-B", "build"];
    cpp_static_library: "cpp", [("kind", "library")], ["cmake", "-S", ".", "-B", "build"];
    cpp_c_shared_library: "cpp", [("lang", "c"), ("kind", "library"), ("libtype", "shared")], ["cmake", "-S", ".", "-B", "build"];
}

/// Every generator has a smoke test.
#[test]
fn every_generator_has_a_smoke_test() {
    let source = include_str!("scaffold_smoke.rs");
    for g in ide_scaffold::catalog() {
        assert!(source.contains(&format!(": \"{}\", [", g.id)), "no smoke test for `{}`", g.id);
    }
}
