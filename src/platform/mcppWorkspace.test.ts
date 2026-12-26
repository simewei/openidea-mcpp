import { afterEach, expect, it } from "vitest";
import { mcppConsumers, mcppMemberFor, mcppScope, useMcppMembers } from "./mcppWorkspace";
import type { McppMember } from "./ipc";

const ws = "/ws";
const row = (name: string, deps: string[] = []): McppMember => ({
  root: ws + "/" + name,
  name,
  workspaceRoot: ws,
  state: "ready",
  dependencies: deps,
});
afterEach(() => useMcppMembers.setState(useMcppMembers.getInitialState()));
it("resolves the deepest member of a large catalog and replaces removed owners immediately", () => {
  const members = Array.from({ length: 500 }, (_, i) => row("libs/group/sub/m" + i));
  const deep = row("libs/group/sub/m49/embedded");
  useMcppMembers.setState({ project: ws, members: [...members, deep, { ...deep, state: "duplicate" }] });
  for (const member of members) expect(mcppMemberFor(member.root + "/src/main.cpp", ws)).toBe(member);
  expect(mcppMemberFor(deep.root + "/a.cpp", ws)).toBe(deep);
  expect(mcppMemberFor(deep.root, "/other")).toBeUndefined();
  useMcppMembers.setState({ members });
  expect(mcppMemberFor(deep.root + "/a.cpp", ws)).toBe(members[49]);
  expect(mcppMemberFor("/ws/libs/group/sub/m4999/a.cpp", ws)).toBeUndefined();
});
it("distinguishes direct dependencies, test paths, consumers and unrelated siblings", () => {
  const core = row("core"),
    mid = row("mid", [core.root]),
    app = row("app", [mid.root]),
    test = row("check");
  useMcppMembers.setState({
    project: ws,
    members: [core, mid, { ...app, devDependencies: [test.root] }, test, row("unrelated")],
  });
  expect([...mcppScope(app.root, app.root + "/src/main.cpp").visible]).toEqual([app.root, mid.root]);
  expect(mcppScope(app.root, app.root + "/tests/test.cpp").visible.has(test.root)).toBe(true);
  expect([...mcppConsumers(core.root).roots]).toEqual([core.root, mid.root, app.root]);
});
