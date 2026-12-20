import { activeEditor, onEditorEvent } from "@/editor/api";
import { registerAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, isCancelled, nextRequestId, type Pos } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { relativePath } from "@/platform/project";
import { editorService, notifications, registerMenuGroup, registerMenuSlotItem } from "@/workbench/contributions";
import { pickItems } from "@/workbench/inputDialogs";

type ModuleLocation = { name: string; role: string; path: string; pos?: Pos };
const id = "mcpp.moduleGraph";
const title = "C++ Module Graph";

function unitRole(role: string) {
  if (role === "import") return tx("Imported by");
  if (role.endsWith("-interface")) return tx("Module interface");
  if (role.endsWith("-implementation")) return tx("Module implementation");
  return role;
}

export function registerModuleGraph(roots: () => readonly string[]) {
  let active: AbortController | undefined;
  const owner = (path: string) =>
    roots()
      .filter((r) => isSameOrInside(path, r))
      .sort((a, b) => b.length - a.length)[0];
  const action = registerAction({
    id,
    title,
    category: "MCPP",
    keywords: ["mcppls", "import", "cppm"],
    when: "projectOpen && editorLangId == 'cpp'",
    enabled: () => !!owner(activeEditor()?.ctx.path ?? ""),
    async run() {
      const ctx = activeEditor()?.ctx;
      const root = ctx && owner(ctx.path);
      if (!ctx || !root || active) return;
      const request = nextRequestId();
      const cancel = () => void commands.cancelRequest(request).catch(() => {});
      active = new AbortController();
      const signal = active.signal;
      const off = onEditorEvent((event) => {
        if (
          (event.type === "docClosed" && event.doc === ctx.doc) ||
          (event.type === "activeEditorChanged" && event.doc !== ctx.doc)
        )
          active?.abort();
      });
      signal.addEventListener("abort", cancel);
      try {
        const result = await call(commands.mcppModuleGraph(request, ctx.doc));
        signal.removeEventListener("abort", cancel);
        if (signal.aborted || owner(ctx.path) !== root) return;
        const rows: ModuleLocation[] = JSON.parse(result);
        if (!rows.length) {
          notifications().notify({ level: "info", title: tx("No C++ modules found") });
          return;
        }
        rows.sort((a, b) => a.name.localeCompare(b.name));
        const picked = await pickItems({
          title: tx(title),
          items: rows.map(({ name, path, role, pos }, i) => ({
            key: String(i),
            label: `${name} · ${unitRole(role)}`,
            description: relativePath(root, path) + (pos ? `:${pos.line + 1}` : ""),
          })),
          filter: true,
          multiple: false,
          verbatim: true,
          signal,
        });
        const row = rows[Number(picked?.[0])];
        if (row && !signal.aborted && owner(ctx.path) === root)
          await editorService().openFile(row.path, { selection: row.pos ?? { line: 0, col: 0 }, focus: true });
      } catch (e) {
        if (!signal.aborted && !isCancelled(e))
          notifications().notify({
            level: "error",
            title: tx("Cannot load the C++ module graph"),
            body: e instanceof Error ? e.message : String(e),
          });
      } finally {
        off();
        active = undefined;
      }
    },
  });
  const menu = registerMenuSlotItem("pluginTools", { action: id, label: title });
  const context = registerMenuGroup({
    id,
    menus: ["editor"],
    items: (_, ctx) => {
      const path = ctx.paths[0];
      return path && activeEditor()?.ctx.language === "cpp" && owner(path)
        ? [{ kind: "action", action: id, label: title }]
        : [];
    },
  });
  return () => {
    active?.abort();
    context();
    menu();
    action();
  };
}
