import { comparisonLines } from "./comparison";
import type { TestEvent, TestOutputParser } from "./types";

interface CaseResult {
  id: string;
  status: string;
  duration_ms?: number;
  failures?: { file?: string; line?: number; message?: string; expected?: string; actual?: string }[];
  output?: string;
  reason?: string;
}

// MCPP --message-format json reports the final list even when it streams case events.
export function mcppParser(program?: string, selected?: string): TestOutputParser & { display: string } {
  const fallback = selected ? [program!, selected] : program ? [program] : [];
  return {
    display: "",
    feed(line) {
      this.display = line + "\n";
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        return fallback.length ? [{ type: "output", path: fallback, line }] : [];
      }
      const events: TestEvent[] = [];
      if (record?.case?.event && typeof record.case.id === "string" && typeof record.case.test === "string") {
        this.display = "";
        if (record.case.event === "begin") events.push({ type: "start", path: [record.case.test, record.case.id] });
        return events;
      }
      if (record?.summary && typeof record.summary.passed === "number") {
        this.display = "";
        return [{ type: "summary", durationMs: record.summary.elapsed_ms }];
      }
      if (typeof record?.test !== "string" || typeof record.status !== "string" || (program && record.test !== program))
        return fallback.length ? [{ type: "output", path: fallback, line }] : [];
      const name = record.test;
      const lines: string[] = [];
      const emit = (path: string[], text: unknown, failure = false) => {
        if (typeof text !== "string" || !text) return;
        for (const line of text.trimEnd().split("\n")) {
          lines.push(line);
          events.push({ type: "output", path, line, failure });
        }
      };
      for (const text of [record.compile_output, record.run_output, record.reason]) emit([name], text);
      const cases: CaseResult[] = Array.isArray(record.cases) ? record.cases : [];
      for (const item of cases) {
        if (typeof item?.id !== "string" || (selected && item.id !== selected)) continue;
        const path = [name, item.id];
        const status =
          item.status === "pass" ? "passed" : item.status === "skip" || item.status === "xfail" ? "skipped" : "failed";
        lines.push(`${item.status}  ${name} · ${item.id}`);
        emit(path, item.output);
        emit(path, item.reason);
        let comparison;
        for (const failure of Array.isArray(item.failures) ? item.failures : []) {
          if (!failure) continue;
          if (typeof failure.file === "string" && Number.isInteger(failure.line)) {
            events.push({
              type: "location",
              path,
              location: { resolve: "path", path: failure.file, line: failure.line },
            });
          }
          emit(path, failure.message, true);
          if (typeof failure.expected === "string" && typeof failure.actual === "string") {
            comparison ??= { expected: failure.expected, actual: failure.actual };
            for (const text of comparisonLines(failure.expected, failure.actual)) emit(path, text, true);
          }
        }
        events.push({ type: "result", path, status, durationMs: item.duration_ms, comparison });
      }
      if (!cases.length) {
        lines.push(`${record.status}  ${name}`);
        events.push({
          type: "result",
          path: [name],
          status: record.status === "pass" ? "passed" : record.status === "not_run" ? "skipped" : "failed",
          durationMs: record.duration_ms,
        });
      }
      this.display = lines.join("\n") + "\n";
      return events;
    },
  };
}
