import { executeAction, registerAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, isCancelled, onIdeEvent, type IdeEvent, type ServerId } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { basename, useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { notifications } from "@/workbench/contributions";

type Download = Extract<IdeEvent, { type: "mcppDownload" }>;
const action = "mcpp.describeOnline";
const label = "Download and Continue";
const key = (server: ServerId) => `mcpp-download-${server}`;

function inProject(root: string) {
  const project = useProject.getState().project;
  return project?.trusted && (project.workspace?.projects ?? [project.root]).some((p) => isSameOrInside(root, p));
}

function reason(offer: string) {
  const toolchain = /toolchain '([^']+)'/.exec(offer)?.[1];
  if (toolchain) return tx`This project requires ${toolchain}. MCPP can download it and refresh the modules.`;
  return offer.split("\n", 1)[0]!.replace(/^the build description needs a download: /i, "");
}

export function installModuleDownloads(refresh: (root: string) => void) {
  const pending = new Map<ServerId, Download>();
  const downloading = new Set<ServerId>();
  function clear(server: ServerId) {
    const active = downloading.delete(server);
    if (pending.delete(server) || active) notifications().expire?.(key(server));
  }
  function reset() {
    for (const server of pending.keys()) clear(server);
    for (const server of downloading) clear(server);
  }
  const off = [
    registerAction({
      id: action,
      title: label,
      category: "MCPP",
      hidden: true,
      whileProjectOpens: true,
      async run({ arg }) {
        // The notification log retains old buttons after a balloon has expired.
        const event = arg as Download | undefined;
        if (!event?.offer || pending.get(event.server) !== event || !inProject(event.root)) return;
        const { server, root, offer } = event;
        pending.delete(server);
        downloading.add(server);
        const name = basename(root);
        notifications().notify({
          group: "lsp",
          key: key(server),
          level: "info",
          title: tx`MCPP is preparing modules for ${name}…`,
          system: false,
        });
        try {
          await call(commands.mcppDescribeOnline(server, offer));
        } catch (e) {
          if (!downloading.delete(server)) return;
          if (isCancelled(e)) notifications().expire?.(key(server));
          else if (inProject(root))
            notifications().notify({
              group: "lsp",
              key: key(server),
              level: "error",
              title: tx`MCPP could not start the download for ${name}.`,
              body: e instanceof Error ? e.message : String(e),
            });
        }
      },
    }),
    onIdeEvent("mcppDownload", async (event) => {
      const { server, root, offer, result } = event;
      if (!inProject(root)) return;
      if (pending.delete(server)) notifications().expire?.(key(server));
      const name = basename(root);
      if (result && downloading.delete(server)) {
        notifications().notify({
          group: "lsp",
          key: key(server),
          level: result.fetched ? "info" : "error",
          title: result.fetched
            ? tx`MCPP loaded the build settings for ${name}.`
            : tx`MCPP could not download everything needed for ${name}.`,
          body: result.fetched ? undefined : result.message,
          userInitiated: true,
        });
        if (result.fetched) {
          // mcppls 0.25 can keep empty module stand-ins from the offline scan after a download.
          try {
            await call(commands.lspRestart(server));
            if (inProject(root)) refresh(root);
          } catch (e) {
            if (!isCancelled(e) && inProject(root))
              notifications().notify({
                group: "lsp",
                key: key(server),
                level: "error",
                title: tx`Could not refresh C++ modules in ${name}.`,
                body: e instanceof Error ? e.message : String(e),
              });
          }
          return;
        }
      }
      if (!offer || downloading.has(server)) return;
      pending.set(server, event);
      notifications().notify({
        group: "lsp",
        key: key(server),
        level: "warning",
        sticky: true,
        title: tx`MCPP needs a download to resolve modules in ${name}.`,
        body: reason(offer),
        actions: [{ label: tx(label), run: () => void executeAction(action, event) }],
      });
    }),
    onIdeEvent("languageServer", ({ server, status }) => {
      if (status !== "ready" && status !== "busy") clear(server);
    }),
    onIdeEvent("languageServerRemoved", ({ server }) => clear(server)),
    useProject.subscribe((s, prev) => {
      if (s.project?.root !== prev.project?.root || !s.project?.trusted) reset();
    }),
    useRemote.subscribe((s, prev) => {
      if (s.session !== prev.session) reset();
    }),
  ];
  return () => {
    reset();
    off.forEach((dispose) => dispose());
  };
}
