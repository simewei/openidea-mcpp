import { registerActions } from "@/platform/actions";
import { getContext, setContext } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { useMcppMembers } from "@/platform/mcppWorkspace";
import { notifications } from "@/workbench/contributions";
import { ask } from "@/workbench/messages";
import { loadConfigs, selectedConfig, useRun } from "./store";

export function registerBuildSystemChooser(): () => void {
  const offered = new Set<string>();
  const choices = new Map<string, string>();
  let dialog: AbortController | undefined;

  async function choose(root: string) {
    if (dialog) return;
    const current = choices.get(root);
    if (!current) return;
    const request = new AbortController();
    dialog = request;
    try {
      const { button } = await ask({
        title: tx("Choose Build System…"),
        body: tx`This folder contains both mcpp.toml and CMakeLists.txt. Which build system should OpenIDEA use for ${root}?`,
        buttons: [
          { id: "mcpp", label: tx("Use MCPP"), primary: current !== "cmake" },
          { id: "cmake", label: tx("Use CMake"), primary: current === "cmake" },
        ],
        signal: request.signal,
      });
      if (request.signal.aborted || (button !== "mcpp" && button !== "cmake") || button === current) return;
      await call(commands.mcppSelectBuildSystem(root, button));
      if (request.signal.aborted) return;
      useMcppMembers.setState(({ members }) => ({
        members: members.map((m) =>
          m.root === root && ["ready", "choose", "cmake"].includes(m.state)
            ? { ...m, state: button === "mcpp" ? "ready" : "cmake" }
            : m,
        ),
      }));
      await loadConfigs();
    } catch (error) {
      notifications().notify({ level: "error", title: tx("Cannot select the build system"), body: String(error) });
    } finally {
      if (dialog === request) {
        dialog = undefined;
        offerNext();
      }
    }
  }

  function offerNext() {
    if (dialog) return;
    for (const [root, choice] of choices) {
      if (choice !== "ask" || offered.has(root)) continue;
      offered.add(root);
      void choose(root);
      break;
    }
  }

  function refresh() {
    choices.clear();
    for (const { params } of useRun.getState().configs) {
      if (params?.buildSystemRoot && params.buildSystemChoice)
        choices.set(params.buildSystemRoot, params.buildSystemChoice);
    }
    setContext("run.canChooseBuildSystem", !!choices.size);
    offerNext();
  }

  const action = registerActions([
    {
      id: "run.chooseBuildSystem",
      title: "Choose Build System…",
      category: "Build",
      keywords: ["MCPP", "CMake"],
      when: "projectOpen && run.canChooseBuildSystem && !build.running",
      run: () => {
        const editor = getContext().editorPath;
        const roots = [...choices.keys()];
        const owner =
          typeof editor === "string" &&
          roots.filter((r) => isSameOrInside(editor, r)).sort((a, b) => b.length - a.length)[0];
        const root = owner || selectedConfig()?.params?.buildSystemRoot || roots[0];
        if (root) return choose(root);
      },
    },
  ]);
  const reset = () => {
    offered.clear();
    choices.clear();
    dialog?.abort();
    dialog = undefined;
    setContext("run.canChooseBuildSystem", false);
  };
  const project = useProject.subscribe((s, prev) => {
    if (s.project?.root !== prev.project?.root || s.project?.trusted !== prev.project?.trusted) reset();
  });
  const configs = useRun.subscribe((s, prev) => {
    if (s.configs !== prev.configs) refresh();
  });
  refresh();
  return () => {
    action();
    project();
    configs();
    reset();
  };
}
