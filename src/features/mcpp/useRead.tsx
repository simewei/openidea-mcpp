import s from "./shared.module.css";
import { useEffect, useEffectEvent, useState } from "react";
import { tx, txTemplate } from "@/platform/i18n";
import { commands, isCancelled, nextRequestId, type RequestId } from "@/platform/ipc";
import { useBuilds } from "./builds";
import { useMcpp } from ".";

export function useRead<T>(
  key: string | object,
  read: (id: RequestId, signal: AbortSignal) => Promise<T>,
  delay = 0,
  scope?: [string, "modules" | "packages" | "summary" | "dependencies"],
) {
  const run = useEffectEvent(read);
  const revision = useMcpp((state) => state.revision);
  const change = useBuilds((state) => scope && state.changes.get(scope[0])?.[scope[1]]);
  const [result, set] = useState<{ key: string | object; data?: T; error?: string }>();
  useEffect(() => {
    const id = nextRequestId();
    const controller = new AbortController();
    let running = false;
    const timer = setTimeout(() => {
      running = true;
      run(id, controller.signal)
        .then(
          (data) => {
            if (running) set({ key, data });
          },
          (e) => {
            if (running)
              set({
                key,
                error: isCancelled(e) ? tx("Cancelled") : e instanceof Error ? txTemplate(e.message) : String(e),
              });
          },
        )
        .finally(() => {
          running = false;
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      if (running) {
        running = false;
        controller.abort();
        void commands.cancelRequest(id).catch(() => {});
      }
    };
  }, [key, revision, change, delay]);
  const state = result?.key === key ? result : undefined;
  return {
    previous: result?.data,
    data: state?.data,
    notice: !state ? (
      <div className={s.notice} role="status">
        {tx("Loading…")}
      </div>
    ) : state.error ? (
      <div className={s.error} role="alert">
        {state.error}
      </div>
    ) : null,
  };
}
