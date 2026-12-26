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
      {root && <IconButton icon="file-toml" size="small" title={tx("mcpp.toml")} onClick={() => openManifest(root)} />}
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
      <div className={s.note}>
        {current ? tx`No other versions available for ${dependency}.` : tx`No versions available for ${dependency}.`}
      </div>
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
        variant="primary"
        size="small"
        disabled={busy}
        onClick={() =>
          void change(
            root,
            current ? { kind: "change", dependency, previous: current, version } : { kind: "add", dependency, version },
          )
        }
      >
        {current ? tx("Change Version") : tx("Add to project")}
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
  const { identity: dependency, version: previous } = row;
  const query = dependency.slice(dependency.lastIndexOf(".") + 1);
  const { data: lookup, notice } = useRead(
    row.editable && !catalogLib ? `lookup:${root}:${dependency}` : `skip:${dependency}`,
    (id) =>
      row.editable && !catalogLib ? call(commands.mcppLibrarySearch(root, query, null, id)) : Promise.resolve(null),
  );
  const lib = catalogLib ?? lookup?.packages.find((item) => item.identity === dependency);
  const sourceSummary = [
    row.inherited === true && tx("Inherited from workspace"),
    row.inherited === false && tx("Member override"),
    row.workspaceVersion && `${tx("Workspace")} ${row.workspaceVersion}`,
    row.source,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={s.detailScroll}>
      <div className={s.detailHead}>
        <div className={s.detailTitleGroup}>
          <div className={s.detailTitleRow}>
            <strong className={s.detailTitle}>{dependency}</strong>
            <span className={shared.chip}>{sectionName(row.section)}</span>
            {lib &&
              [lib.index, ...lib.licenses].filter(Boolean).map((tag) => (
                <span key={tag} className={shared.chip}>
                  {tag}
                </span>
              ))}
          </div>
          {lib?.description && <div className={s.description}>{lib.description}</div>}
        </div>
        {lib?.repo && /^https?:\/\//i.test(lib.repo) && (
          <button type="button" className={s.link} onClick={() => void openExternalUrl(lib.repo!)}>
            {tx("Repository")} ↗
          </button>
        )}
      </div>

      <div className={s.metaGrid}>
        <div className={s.metaCell}>
          <span className={s.metaLabel}>{tx("Section")}</span>
          <span className={s.metaValue}>{sectionName(row.section)}</span>
        </div>
        <div className={s.metaCell}>
          <span className={s.metaLabel}>{tx("Declared version")}</span>
          <span className={`${s.metaValue} ${s.mono}`}>{row.version ?? "—"}</span>
        </div>
        <div className={s.metaCell}>
          <span className={s.metaLabel}>mcpp.lock</span>
          <span className={`${s.metaValue} ${s.mono}`}>{row.resolved ? `mcpp.lock ${row.resolved}` : "—"}</span>
        </div>
        <div className={s.metaCell}>
          <span className={s.metaLabel}>{tx("Source")}</span>
          <span className={s.metaValue}>{sourceSummary || tx("Index")}</span>
        </div>
      </div>

      {row.editable && previous ? (
        <div className={s.actionCard}>
          {notice}
          {lib ? (
            <VersionAction key={dependency} root={root} lib={lib} current={previous} />
          ) : (
            lookup && <div className={s.note}>{tx`No other versions available for ${dependency}.`}</div>
          )}
          <Button
            size="small"
            disabled={busy}
            title={tx("Update within the declared version range")}
            onClick={() => void change(root, { kind: "update", dependency, previous })}
          >
            {tx("Update lock file")}
          </Button>
          <Button
            variant="ghost"
            className={s.remove}
            size="small"
            disabled={busy}
            onClick={() => void change(root, { kind: "remove", dependency, previous })}
          >
            {tx("Remove dependency")}
          </Button>
        </div>
      ) : (
        <div className={s.actionCard}>
          <span className={s.description}>{tx("Edit in mcpp.toml")}</span>
          <Button size="small" icon="edit" onClick={() => openManifest(root)}>
            {tx("Edit in mcpp.toml")}
          </Button>
        </div>
      )}

      {(dependsOn.length > 0 || requiredBy.length > 0) && (
        <div className={s.relations}>
          {dependsOn.length > 0 && (
            <div className={s.relRow}>
              <span className={s.relLabel}>{tx("Depends on")}</span>
              {dependsOn.map((name) => (
                <button type="button" key={name} className={s.relBtn} onClick={() => onPickPackage(stripVersion(name))}>
                  {name}
                </button>
              ))}
            </div>
          )}
          {requiredBy.length > 0 && (
            <div className={s.relRow}>
              <span className={s.relLabel}>{tx("Required by")}</span>
              {requiredBy.map((name) => (
                <button type="button" key={name} className={s.relBtn} onClick={() => onPickPackage(stripVersion(name))}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AvailableDetail({ root, lib, installed }: { root: string; lib: McppLibrary; installed?: McppDependency }) {
  return (
    <div className={s.detailScroll}>
      <div className={s.detailHead}>
        <div className={s.detailTitleGroup}>
          <div className={s.detailTitleRow}>
            <strong className={s.detailTitle}>{lib.identity}</strong>
            <span className={s.note}>{[lib.index, ...lib.licenses].filter(Boolean).join(" · ")}</span>
          </div>
          {lib.description && <div className={s.description}>{lib.description}</div>}
        </div>
        {lib.repo && /^https?:\/\//i.test(lib.repo) && (
          <button type="button" className={s.link} onClick={() => void openExternalUrl(lib.repo!)}>
            {tx("Repository")} ↗
          </button>
        )}
      </div>

      <div className={s.actionCard}>
        {installed ? (
          <span className={s.note}>
            {tx("In project")} · {installed.version ?? "mcpp.toml"}
          </span>
        ) : (
          <>
            <span className={`${s.note} ${s.mono}`}>{manifestOf(root)}</span>
            <VersionAction key={lib.identity} root={root} lib={lib} />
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
        <SplitPanel id="list" defaultSize="44%" minSize={260} className={s.listPane}>
          <div className={s.toolbar}>
            <MemberPicker />
            <SearchField
              ref={searchRef}
              className={s.search}
              placeholder={tx("Library name or keyword")}
              aria-label={tx("Search MCPP libraries")}
              value={text}
              onChange={setText}
            />
            <Select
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
              <span>
                {tx("Dependencies")} · {filteredDeps.length}
              </span>
            </div>
            {deps && deps.length === 0 && <div className={s.note}>{tx("No dependencies declared in mcpp.toml.")}</div>}
            {filteredDeps.map((row) => {
              const key = depKey(row);
              const active = selectedDep && depKey(selectedDep) === key;
              const catalogMeta = catalogByIdentity.get(row.identity);
              const lockAndSource = [row.resolved && `mcpp.lock ${row.resolved}`, row.source]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={key}
                  type="button"
                  className={s.row}
                  aria-pressed={!!active}
                  title={row.identity}
                  onClick={() => setSelectedKey(key)}
                >
                  <Icon name="library" size={14} className={s.rowIcon} />
                  <span className={s.rowMain}>
                    <span className={s.rowTop}>
                      <span className={s.name}>{row.identity}</span>
                      {row.version && <span className={s.version}>{row.version}</span>}
                    </span>
                    <span className={s.rowSub}>
                      {row.inherited === true && <span className={shared.chip}>{tx("Workspace")}</span>}
                      {row.inherited === false && (
                        <span className={shared.chip} data-tone="warning">
                          {tx("Member override")}
                        </span>
                      )}
                      {row.section !== "dependencies" && (
                        <span className={shared.chip}>{sectionName(row.section)}</span>
                      )}
                      {lockAndSource && <span className={s.subMeta}>{lockAndSource}</span>}
                    </span>
                    {catalogMeta?.description && <span className={s.short}>{catalogMeta.description}</span>}
                  </span>
                </button>
              );
            })}

            <div className={`${s.sectionHeader} ${s.sectionSpacer}`}>
              <span>{tx("Available libraries")}</span>
              {catalog && (
                <span>{total > count ? tx`Showing ${count} of ${total} libraries` : tx`${count} libraries`}</span>
              )}
            </div>
            {catalogNotice}
            {catalog && !availablePackages.length && (
              <div className={s.note}>{tx("Try a different name or index.")}</div>
            )}
            {availablePackages.map((item) => {
              const key = libKey(item.identity);
              const active = selectedLib?.identity === item.identity;
              const meta = [item.index, ...item.licenses].filter(Boolean).join(" · ");
              return (
                <button
                  key={key}
                  type="button"
                  className={s.row}
                  aria-pressed={active}
                  title={item.identity}
                  onClick={() => setSelectedKey(key)}
                >
                  <Icon name="library" size={14} className={s.rowIcon} />
                  <span className={s.rowMain}>
                    <span className={s.rowTop}>
                      <span className={s.name}>{item.identity}</span>
                      {item.latest && <span className={s.version}>{item.latest}</span>}
                    </span>
                    {item.description && <span className={s.short}>{item.description}</span>}
                    {meta && <span className={s.subMeta}>{meta}</span>}
                  </span>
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
