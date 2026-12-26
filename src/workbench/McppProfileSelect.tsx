import { useRef, useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import type { McppProfile } from "@/platform/ipc";
import { useMcppProfiles } from "@/platform/mcppWorkspace";
import { BarButton, Icon, Menu, Select, type MenuItem } from "@/ui";
import s from "./McppProfileSelect.module.css";

export function McppProfileSelect({
  root,
  className,
  variant = "ghost",
}: {
  root: string;
  className?: string;
  variant?: "ghost" | "framed" | "title";
}) {
  const tx = useTx();
  const selected = useMcppProfiles((state) => state.values[root] ?? "project");
  const pending = useMcppProfiles((state) => state.pending);
  const running = useContextKeys((c) => !!c["build.running"]);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const disabled = running || pending;

  if (variant === "title") {
    const label = selected === "project" ? tx("Project default") : selected;
    const items: MenuItem[] = [
      { kind: "header", label: tx("MCPP build profile") },
      {
        id: "profile:project",
        label: tx("Project default"),
        checked: selected === "project",
        run: () => void executeAction("mcpp.selectProfile", { root, profile: "project" }),
      },
      ...(["dev", "release"] as const).map((profile): MenuItem => ({
        id: `profile:${profile}`,
        label: profile,
        verbatim: true,
        checked: selected === profile,
        run: () => void executeAction("mcpp.selectProfile", { root, profile }),
      })),
    ];
    return (
      <>
        <BarButton
          ref={anchor}
          variant="title"
          className={clsx(s.titleButton, className)}
          tooltip={tx`Build profile for ${root}`}
          aria-label={tx("MCPP build profile")}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
        >
          <span className={s.label} data-toolbar-label="">
            {label}
          </span>
          <Icon name="chevron-down" size={16} className={s.chevron} />
        </BarButton>
        <Menu
          open={open}
          anchor={anchor}
          items={items}
          placement="bottom-end"
          aria-label={tx("MCPP build profile")}
          onClose={() => setOpen(false)}
        />
      </>
    );
  }

  return (
    <Select<McppProfile>
      variant={variant}
      className={className}
      aria-label={tx("MCPP build profile")}
      title={tx`Build profile for ${root}`}
      value={selected}
      options={[
        { value: "project", label: tx("Project default") },
        ...(["dev", "release"] as const).map((value) => ({ value, label: value, verbatim: true })),
      ]}
      disabled={disabled}
      onChange={(profile) => void executeAction("mcpp.selectProfile", { root, profile })}
    />
  );
}
