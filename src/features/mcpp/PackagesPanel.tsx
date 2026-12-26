import { useEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, type McppDependency, type McppLibrary } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProject } from "@/platform/project";
import { Button, EmptyState, Icon, IconButton, SearchField, Select, SplitGroup, SplitHandle, SplitPanel } from "@/ui";
import { change, manifestOf, openManifest, refresh, useMcpp } from ".";
import { graph } from "./moduleGraph";
import { MemberChooser, MemberPicker } from "./shared";
import { useRead } from "./useRead";
import shared from "./shared.module.css";
import s from "./PackagesPanel.module.css";

function sectionName(section: string) {
  if (section === "dev-dependencies") return tx("Development");
  if (section === "build-dependencies") return tx("Build");
  return tx("Direct dependency");
}

function shortSectionTag(section: string) {
  if (section === "dev-dependencies") return "dev";
  if (section === "build-dependencies") return "build";
  return "";
}

function depKey(row: Pick<McppDependency, "section" | "identity">) {
  return `dep:${row.section}:${row.identity}`;
}

function libKey(identity: string) {
  return `lib:${identity}`;
}

function stripVersion(id: string) {
  const at = id.lastIndexOf("@");
  return at > 0 ? id.slice(0, at) : id;
}

export function PackagesHeaderActions() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) return null;
  return (
    <>
      {root && (
        <IconButton
          icon="hierarchy"
          size="small"
          title={tx("Package dependency graph")}
          onClick={() => void executeAction("mcpp.showPackageGraph", root)}
        />
      )}
      {root && (
        <IconButton icon="file-mcpp-toml" size="small" title={tx("mcpp.toml")} onClick={() => openManifest(root)} />
      )}
      <IconButton icon="refresh" size="small" title={tx("Refresh")} onClick={refresh} />
    </>
  );
}

function VersionAction({ root, lib, current }: { root: string; lib: McppLibrary; current?: string }) {
  const [choice, setChoice] = useState("");
  const busy = useMcpp((state) => state.busy);
  const versions = lib.versions.filter((v) => v !== current);
  const version = versions.includes(choice) ? choice : versions[0];
  const dependency = lib.identity;
  if (!version) {
    return (
      <span className={s.inlineNote}>
        {current ? tx`No other versions available for ${dependency}.` : tx`No versions available for ${dependency}.`}
      </span>
    );
  }
  return (
    <div className={s.controls}>
      <Select
        className={s.versionSelect}
        aria-label={tx("Version")}
        value={version}
        options={versions.map((value) => ({ value, label: value, verbatim: true }))}
        onChange={setChoice}
        disabled={busy}
      />
      <Button
        variant={current ? "secondary" : "primary"}
        size="small"
        disabled={busy}
        onClick={() =>
          void change(
            root,
            current ? { kind: "change", dependency, previous: current, version } : { kind: "add", dependency, version },
          )
        }
      >
        {current ? tx("Change Version") : tx("Add")}
      </Button>
    </div>
  );
}

function DeclaredDetail({
  root,
  row,
  catalogLib,
  dependsOn,
  requiredBy,
  onPickPackage,
}: {
  root: string;
  row: McppDependency;
  catalogLib?: McppLibrary;
  dependsOn: string[];
  requiredBy: string[];
  onPickPackage: (identity: string) => void;
}) {
  const busy = useMcpp((state) => state.busy);
  const dependency = row.identity;
  const previous = row.version;
  const { data: lookup, notice } = useRead(row.editable ? `${root}:${dependency}` : "", (id) =>
    call(commands.mcppLibrarySearch(root, dependency, null, id)),
  );
  const lib = lookup?.packages.find((item) => item.identity === dependency) ?? catalogLib;
  const sourceSummary = [
    row.inherited === true && tx("Inherited from workspace"),
    row.inherited === false && tx("Overrides workspace"),
    row.workspaceVersion && tx`Workspace ${row.workspaceVersion}`,
    row.source,
  ]
    .filter(Boolean)
    .join(" · ");

  const subtitleParts = [row.version, ...(lib?.licenses ?? []).slice(0, 2), sectionName(row.section)].filter(Boolean);

  return (
    <div className={s.detailScroll}>
      <div className={s.detailHead}>
        <div className={s.detailTitleGroup}>
          <div className={s.detailTitleRow}>
            <strong className={s.detailTitle}>{dependency}</strong>
            {subtitleParts.length > 0 && <span className={s.detailMeta}>{subtitleParts.join(" · ")}</span>}
          </div>
          {lib?.description && <div className={s.description}>{lib.description}</div>}
        </div>
        {lib?.repo && /^https?:\/\//i.test(lib.repo) && (
          <button type="button" className={s.link} onClick={() => void openExternalUrl(lib.repo!)}>
            {tx("Repository")} ↗
          </button>
        )}
      </div>

      {row.editable && previous ? (
        <div className={s.actionRow}>
          {notice}
          {lib ? (
            <VersionAction key={dependency} root={root} lib={lib} current={previous} />
          ) : (
            lookup && <span className={s.inlineNote}>{tx`No other versions available for ${dependency}.`}</span>
          )}
          <Button
            size="small"
            disabled={busy}
            title={tx("Update within the declared version range")}
            onClick={() => void change(root, { kind: "update", dependency, previous })}
          >
            {tx("Update")}
          </Button>
          <Button
            variant="ghost"
            className={s.remove}
            size="small"
            disabled={busy}
            onClick={() => void change(root, { kind: "remove", dependency, previous })}
          >
            {tx("Remove")}
          </Button>
        </div>
      ) : (
        <div className={s.actionRow}>
          <Button size="small" icon="edit" onClick={() => openManifest(root)}>
            {tx("Edit in mcpp.toml")}
          </Button>
        </div>
      )}

      <div className={s.facts}>
        <div className={s.factRow}>
          <span className={s.factLabel}>{tx("Declared version")}</span>
          <span className={`${s.factValue} ${s.mono}`}>{row.version ?? "—"}</span>
        </div>
        <div className={s.factRow}>
          <span className={s.factLabel}>{tx("Locked")}</span>
          <span className={`${s.factValue} ${s.mono}`}>{row.resolved ?? "—"}</span>
        </div>
        <div className={s.factRow}>
          <span className={s.factLabel}>{tx("Source")}</span>
          <span className={s.factValue}>{sourceSummary || lib?.index || tx("Index")}</span>
        </div>
        {dependsOn.length > 0 && (
          <div className={s.factRow}>
            <span className={s.factLabel}>{tx("Depends on")}</span>
            <span className={s.relLinks}>
              {dependsOn.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={s.relLink}
                  onClick={() => onPickPackage(stripVersion(name))}
                >
                  {name}
                </button>
              ))}
            </span>
          </div>
        )}
        {requiredBy.length > 0 && (
          <div className={s.factRow}>
            <span className={s.factLabel}>{tx("Required by")}</span>
            <span className={s.relLinks}>
              {requiredBy.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={s.relLink}
                  onClick={() => onPickPackage(stripVersion(name))}
                >
                  {name}
                </button>
              ))}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function AvailableDetail({ root, lib, installed }: { root: string; lib: McppLibrary; installed?: McppDependency }) {
  const meta = [lib.latest, lib.index, ...lib.licenses].filter(Boolean).join(" · ");
  return (
    <div className={s.detailScroll}>
      <div className={s.detailHead}>
        <div className={s.detailTitleGroup}>
          <div className={s.detailTitleRow}>
            <strong className={s.detailTitle}>{lib.identity}</strong>
            {meta && <span className={s.detailMeta}>{meta}</span>}
          </div>
          {lib.description && <div className={s.description}>{lib.description}</div>}
        </div>
        {lib.repo && /^https?:\/\//i.test(lib.repo) && (
          <button type="button" className={s.link} onClick={() => void openExternalUrl(lib.repo!)}>
            {tx("Repository")} ↗
          </button>
        )}
      </div>

      <div className={s.actionRow}>
        {installed ? (
          <span className={s.inlineNote}>
            {tx("In project")} · {installed.version ?? "mcpp.toml"}
          </span>
        ) : (
          <>
            <VersionAction key={lib.identity} root={root} lib={lib} />
            <span className={`${s.inlineNote} ${s.mono}`} title={manifestOf(root)}>
              mcpp.toml
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function PackagesContent({ root }: { root: string }) {
  const focusSeq = useMcpp((state) => state.packagesFocusSeq);
  const searchRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [index, setIndex] = useState("");
  const [selectedKey, setSelectedKey] = useState("");

  useEffect(() => {
    if (focusSeq > 0) searchRef.current?.focus();
  }, [focusSeq]);

  const query = text.trim();
  const keyword = query.toLowerCase();

  const { data: deps, notice: depsNotice } = useRead(root, () => call(commands.mcppDependencies(root)), 0, [
    root,
    "dependencies",
  ]);
  const {
    data: catalog,
    notice: catalogNotice,
    previous: prevCatalog,
  } = useRead(
    JSON.stringify([root, index, query]),
    (id) => call(commands.mcppLibrarySearch(root, query, index || null, id)),
    query ? 250 : 0,
  );
  const { data: pkgGroups } = useRead(`pkg-graph:${root}`, (id) => graph(root, "packages", id).catch(() => []), 0, [
    root,
    "packages",
  ]);

  const indexes = prevCatalog?.indexes ?? catalog?.indexes ?? [];
  const declaredDirectIds = useMemo(
    () => new Set((deps ?? []).filter((d) => d.section === "dependencies").map((d) => d.identity)),
    [deps],
  );
  const filteredDeps = useMemo(
    () => (deps ?? []).filter((d) => !keyword || d.identity.toLowerCase().includes(keyword)),
    [deps, keyword],
  );
  const catalogByIdentity = useMemo(() => new Map((catalog?.packages ?? []).map((p) => [p.identity, p])), [catalog]);
  const availablePackages = useMemo(
    () => (catalog?.packages ?? []).filter((p) => !declaredDirectIds.has(p.identity)),
    [catalog, declaredDirectIds],
  );

  const selectedDep =
    filteredDeps.find((d) => depKey(d) === selectedKey) ??
    (!selectedKey.startsWith("lib:") ? filteredDeps[0] : undefined);
  const selectedLib = !selectedDep
    ? (availablePackages.find((p) => libKey(p.identity) === selectedKey) ?? availablePackages[0])
    : undefined;

  const relations = useMemo(() => {
    if (!selectedDep || !pkgGroups?.length) return { dependsOn: [] as string[], requiredBy: [] as string[] };
    const group = pkgGroups.find(
      (g) => g.name === selectedDep.identity || stripVersion(g.name) === selectedDep.identity,
    );
    if (!group) return { dependsOn: [] as string[], requiredBy: [] as string[] };
    return {
      dependsOn: group.links.filter((l) => l.role === "dependency").map((l) => l.name),
      requiredBy: group.links.filter((l) => l.role === "dependent").map((l) => l.name),
    };
  }, [selectedDep, pkgGroups]);

  const count = catalog?.packages.length ?? 0;
  const total = catalog?.total ?? 0;

  function pickPackage(identity: string) {
    const dep = (deps ?? []).find((d) => d.identity === identity);
    if (dep) {
      setSelectedKey(depKey(dep));
      return;
    }
    setText(identity);
    setSelectedKey(libKey(identity));
  }

  return (
    <div className={s.view} data-mcpp="packages">
      <SplitGroup
        orientation="horizontal"
        className={s.split}
        id="mcpp-packages-split"
        storageKey="openidea.mcpp.packages.split"
      >
        <SplitPanel id="list" defaultSize="42%" minSize={240} className={s.listPane}>
          <div className={s.toolbar}>
            <MemberPicker />
            <SearchField
              ref={searchRef}
              className={s.search}
              placeholder={tx("Search packages")}
              aria-label={tx("Search MCPP libraries")}
              value={text}
              onChange={setText}
            />
            <Select
              variant="ghost"
              aria-label={tx("Index")}
              value={index}
              onChange={setIndex}
              options={[
                { value: "", label: tx("All indexes") },
                ...indexes.map((value) => ({ value, label: value, verbatim: true })),
              ]}
            />
          </div>
          <div className={s.listScroll}>
            {depsNotice}
            <div className={s.sectionHeader}>
              <span>{tx("Installed")}</span>
              <span className={s.sectionCount}>{filteredDeps.length}</span>
            </div>
            {deps && deps.length === 0 && <div className={s.note}>{tx("No dependencies declared in mcpp.toml.")}</div>}
            {filteredDeps.map((row) => {
              const key = depKey(row);
              const active = selectedDep && depKey(selectedDep) === key;
              const secTag = shortSectionTag(row.section);
              const tip = [row.identity, row.version, row.resolved && `locked ${row.resolved}`, row.source]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={key}
                  type="button"
                  className={s.row}
                  aria-pressed={!!active}
                  title={tip}
                  onClick={() => setSelectedKey(key)}
                >
                  <Icon name="library" size={14} className={s.rowIcon} />
                  <span className={s.name}>{row.identity}</span>
                  {secTag && <span className={shared.tag}>{secTag}</span>}
                  {row.inherited === true && <span className={shared.tag}>{tx("Workspace")}</span>}
                  {row.inherited === false && (
                    <span className={shared.tag} data-tone="warning">
                      override
                    </span>
                  )}
                  {row.version && <span className={s.version}>{row.version}</span>}
                </button>
              );
            })}

            <div className={`${s.sectionHeader} ${s.sectionSpacer}`}>
              <span>{tx("Available")}</span>
              {catalog && (
                <span className={s.sectionCount}>{total > count ? `${count} / ${total}` : String(count)}</span>
              )}
            </div>
            {catalogNotice}
            {catalog && !availablePackages.length && (
              <div className={s.note}>{tx("Try a different name or index.")}</div>
            )}
            {availablePackages.map((item) => {
              const key = libKey(item.identity);
              const active = selectedLib?.identity === item.identity;
              const tip = [item.identity, item.latest, item.description].filter(Boolean).join(" — ");
              return (
                <button
                  key={key}
                  type="button"
                  className={s.row}
                  aria-pressed={active}
                  title={tip}
                  onClick={() => setSelectedKey(key)}
                >
                  <Icon name="library" size={14} className={s.rowIcon} />
                  <span className={s.name}>{item.identity}</span>
                  {item.latest && <span className={s.versionMuted}>{item.latest}</span>}
                </button>
              );
            })}
          </div>
        </SplitPanel>
        <SplitHandle />
        <SplitPanel id="detail" minSize={240} className={s.detailPane}>
          {selectedDep ? (
            <DeclaredDetail
              key={depKey(selectedDep)}
              root={root}
              row={selectedDep}
              catalogLib={catalogByIdentity.get(selectedDep.identity)}
              dependsOn={relations.dependsOn}
              requiredBy={relations.requiredBy}
              onPickPackage={pickPackage}
            />
          ) : selectedLib ? (
            <AvailableDetail
              key={selectedLib.identity}
              root={root}
              lib={selectedLib}
              installed={deps?.find((d) => d.section === "dependencies" && d.identity === selectedLib.identity)}
            />
          ) : (
            <EmptyState title={tx("MCPP Packages")}>
              {tx("Select a declared dependency or search the library index.")}
            </EmptyState>
          )}
        </SplitPanel>
      </SplitGroup>
    </div>
  );
}

export function PackagesPanel() {
  const root = useMcpp((state) => state.root);
  const trusted = useProject((state) => state.project?.trusted);
  if (!trusted) {
    return <EmptyState title={tx("MCPP Packages")}>{tx("Trust this project to manage MCPP dependencies.")}</EmptyState>;
  }
  if (!root) {
    return (
      <div className={s.view}>
        <MemberChooser />
      </div>
    );
  }
  return <PackagesContent key={root} root={root} />;
}
