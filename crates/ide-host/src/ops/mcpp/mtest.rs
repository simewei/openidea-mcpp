//! mcpp-community/mtest protocol v1, P2, P4 and P5. An exact launch owns its
//! selection and report until the child exits, including under LLDB.
use ide_core::event::SharedSink;
use ide_core::{IdeError, IdeEvent, IdeResult};
use ide_run::OutputChunk;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader};
use std::sync::Arc;

pub(super) fn check_case(id: &str) -> IdeResult<()> {
    // P4 uses one id per line. A leading ! excludes that case, ? makes it optional.
    if id.trim().is_empty() || id.starts_with(['!', '?']) || id.contains(['\n', '\r', '\0']) {
        return Err(IdeError::invalid("Expected a single mtest case identifier"));
    }
    Ok(())
}

pub(super) fn prepare(
    env: &mut BTreeMap<String, String>,
    protocol: Option<u32>,
    case: Option<&str>,
) -> IdeResult<Option<tempfile::TempDir>> {
    if protocol != Some(1) {
        if case.is_some() {
            return Err(IdeError::invalid("The selected test program does not support mtest protocol 1"));
        }
        return Ok(None);
    }
    let dir = tempfile::tempdir()?;
    let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
    std::fs::create_dir(dir.path().join("tmp"))?;
    let selection = if let Some(id) = case {
        std::fs::write(dir.path().join("select.txt"), format!("{id}\n"))?;
        path("select.txt")
    } else {
        String::new()
    };
    env.insert("MTEST_PROTOCOL".into(), "1".into());
    env.insert("MTEST_MODE".into(), "run".into());
    env.insert("MTEST_SELECT".into(), selection);
    env.insert("MTEST_REPORT".into(), path("report.ndjson"));
    env.insert("MTEST_TMPDIR".into(), path("tmp"));
    Ok(Some(dir))
}

// Keep the same final record as `mcpp test --message-format json` for the test tree.
fn record(dir: &tempfile::TempDir, test: &str, code: Option<i32>) -> Option<Value> {
    let file = std::fs::File::open(dir.path().join("report.ndjson")).ok()?;
    let mut cases = BTreeMap::new();
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
        let Some(id) = event["id"].as_str().filter(|id| !id.is_empty()) else { continue };
        let kind = event["e"].as_str().unwrap_or("");
        if !matches!(kind, "begin" | "end" | "failure" | "output" | "missing") {
            continue;
        }
        let case =
            cases.entry(id.to_owned()).or_insert_with(|| json!({"id":id,"status":"fail","failures":[],"output":""}));
        match kind {
            "failure" => case["failures"].as_array_mut()?.push(event),
            "output" => {
                if let Value::String(text) = &mut case["output"] {
                    text.push_str(event["text"].as_str().unwrap_or(""));
                }
            }
            "end" => {
                case["status"] = event["status"].clone();
                case["duration_ms"] = event["ms"].clone();
            }
            "missing" => case["output"] = json!(format!("No such mtest case: {id}")),
            _ => {}
        }
    }
    let status = if code == Some(0) { "pass" } else { "run_fail" };
    Some(json!({"test":test, "status":status, "exit_code":code, "cases":cases.into_values().collect::<Vec<_>>()}))
}

pub(super) fn on_exit(
    dir: tempfile::TempDir,
    test: String,
    output: super::super::Emit<OutputChunk>,
    sink: SharedSink,
) -> SharedSink {
    let dir = parking_lot::Mutex::new(Some(dir));
    Arc::new(move |event| {
        if let IdeEvent::RunExited { code, .. } = &event
            && let Some(dir) = dir.lock().take()
            && let Some(result) = record(&dir, &test, *code)
        {
            output(OutputChunk::Stdout { text: format!("\n{result}\n") });
        }
        sink.emit(event);
    })
}
