// Lezer C++ represents a relative partition import with a PartitionName and no Identifier.
import { Text } from "@codemirror/state";
import type { Parser, SyntaxNode } from "@lezer/common";

export function moduleName(node: SyntaxNode, doc: Text) {
  const name = node.getChild("ModuleName");
  if (!name) return "";
  const base = name
    .getChildren("Identifier")
    .map((part) => doc.sliceString(part.from, part.to))
    .join(".");
  const partition = name.getChild("PartitionName");
  return partition ? base + ":" + doc.sliceString(partition.from, partition.to).replace(/\s/g, "") : base;
}

export function* declarations(top: SyntaxNode, doc: Text) {
  let primary = "";
  let privateFragment = false;
  for (let node = top.firstChild; node; node = node.nextSibling) {
    const exported = node.name === "ExportDeclaration";
    const item = exported ? node.lastChild! : node;
    const importing = item.name === "ImportDeclaration";
    if (!importing && item.name !== "ModuleDeclaration") continue;
    if (item.getChild("Access")) privateFragment = true;
    const span = item.getChild("ModuleName");
    if (!span) continue;
    const raw = moduleName(item, doc);
    const relative = raw.startsWith(":");
    if (!importing) primary = raw.split(":")[0]!;
    const name = relative ? primary + raw : raw;
    const part = span.getChild("PartitionName");
    const role = importing
      ? "import"
      : exported
        ? part
          ? "module-partition-interface"
          : "module-interface"
        : "module-implementation";
    const { from, to } = span;
    const plain = !!name && !name.startsWith(":") && doc.sliceString(from, to).replace(/\s/g, "") === raw;
    yield {
      name,
      role,
      from,
      to,
      plain,
      relative,
      exported: exported && !privateFragment,
      part,
      baseEnd: span.getChildren("Identifier").at(-1)?.to ?? from,
    };
  }
}

export function moduleUnit(parser: Parser, lines: string[]) {
  const doc = Text.of(lines);
  const top = parser.parse(doc.toString()).topNode;
  const items = [...declarations(top, doc)];
  return { doc, top, items, unit: items.find((i) => i.role !== "import") };
}
export type Unit = ReturnType<typeof moduleUnit>;

// Traverse only explicit re-exports inside this primary module. Never expose a private partition.
export function publicInterface(name: string, units: Map<string, Unit>): string | undefined {
  const primary = name.split(":")[0]!;
  const pending = [primary];
  const seen = new Set<string>();
  while (pending.length) {
    const next = pending.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    const unit = units.get(next);
    if (!unit?.unit?.exported || !unit.unit.plain) continue;
    if (next === name) return primary;
    for (const item of unit.items)
      if (item.role === "import" && item.exported && item.relative && item.plain) pending.push(item.name);
  }
}
