import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlatform } from "@/platform/platformInfo";
import { useRemote } from "@/platform/remote";
import type { Field, GeneratorInfo } from "@/bindings";
import { NewProjectDialog, NewProjectOverlay, showNewProject } from "../NewProject";

const mocks = vi.hoisted(() => ({
  freeName: vi.fn(),
  taken: vi.fn(),
  create: vi.fn(),
  open: vi.fn(),
  remote: vi.fn(),
  pick: vi.fn(),
  detect: vi.fn(),
  tauri: false,
  xcodeIcon: vi.fn(),
  requirements: vi.fn(),
  toolsInfo: vi.fn(),
  toolchains: vi.fn(),
  copy: vi.fn(),
  options: vi.fn(),
}));
vi.mock("@/platform/clipboard", async (original) => ({
  ...(await original<typeof import("@/platform/clipboard")>()),
  writeClipboardText: mocks.copy,
}));
const empty: GeneratorInfo = {
  id: "empty",
  name: "Empty Project",
  group: "New Project",
  icon: "folder",
  order: 0,
  description: "An empty folder to add files to.",
  platforms: [],
  section: "",
  namePattern: null,
  git: true,
  fields: [],
  directory: null,
  dynamic: false,
};
const dotnet: GeneratorInfo = {
  ...empty,
  id: "dotnet",
  name: ".NET",
  group: ".NET",
  fields: [
    {
      id: "sdk",
      label: "SDK version:",
      kind: { type: "sdk", sdk: "dotnet", version: true, min: "8.0" },
      default: "",
      visible: {},
      hint: "",
      remember: false,
    },
  ],
};
const choiceField = (id: string, label: string, values: [string, string][], def: string, extra: Partial<Field> = {}) =>
  ({
    id,
    label,
    kind: { type: "choice", options: values.map(([value, label]) => ({ value, label })), segmented: false },
    default: def,
    visible: {},
    hint: "",
    remember: false,
    ...extra,
  }) as Field;
const mcpp: GeneratorInfo = {
  ...empty,
  id: "mcpp",
  name: "MCPP",
  namePattern: String.raw`^[A-Za-z0-9_][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$`,
  fields: [
    {
      ...choiceField("kind", "Project type:", [], "bin"),
      kind: {
        type: "choice",
        segmented: true,
        options: [
          { value: "bin", label: "Application" },
          { value: "lib", label: "Module library" },
        ],
      },
    },
  ],
};
// .NET with its fixed template list, which the installed templates replace.
const dotnetNew: GeneratorInfo = {
  ...dotnet,
  id: "dotnet-new",
  name: ".NET Templates",
  dynamic: true,
  fields: [choiceField("template", "Template:", [["console", "Console App"]], "console"), ...dotnet.fields],
};
const text = (id: string, label: string, def: string, extra: Partial<Field> = {}, readonly = false): Field => ({
  id,
  label,
  kind: { type: "text", pattern: null, placeholder: "", readonly },
  default: def,
  visible: {},
  hint: "",
  remember: false,
  ...extra,
});
const appleApp: GeneratorInfo = {
  ...empty,
  id: "apple-app",
  name: "App",
  group: "Swift",
  icon: "project-apple-app",
  description: "A SwiftUI app in an Xcode project.",
  platforms: ["multiplatform", "ios", "macos"],
  section: "Application",
  namePattern: "^[\\p{L}\\p{N}_][\\p{L}\\p{N}_ -]*$",
  fields: [
    text("org", "Organization Identifier:", "com.example", { remember: true }),
    text("bundle", "Bundle Identifier:", "{{org}}.{{name|bundle}}", {}, true),
  ],
};
const appleFramework: GeneratorInfo = {
  ...appleApp,
  id: "apple-framework",
  name: "Framework",
  icon: "project-apple-framework",
  description: "A Swift framework in an Xcode project.",
  platforms: ["ios", "macos"],
  section: "Framework & Library",
};
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage = () => {};
  },
}));
vi.mock("@/platform/ipc", async (original) => {
  const actual = await original<typeof import("@/platform/ipc")>();
  return {
    ...actual,
    isTauri: () => mocks.tauri,
    commands: {
      ...actual.commands,
      scaffoldCatalog: () => Promise.resolve([mcpp, empty, dotnet, dotnetNew, appleApp, appleFramework]),
      scaffoldOptions: mocks.options,
      sdkDetect: mocks.detect,
      scaffoldRequirements: mocks.requirements,
      toolsInfo: mocks.toolsInfo,
      scaffoldMcppToolchains: mocks.toolchains,
      scaffoldFreeName: mocks.freeName,
      scaffoldTargetTaken: mocks.taken,
      scaffoldCreate: mocks.create,
      xcodeAppIcon: mocks.xcodeIcon,
    },
  };
});
vi.mock("@/workbench/projectWindow", async (original) => ({
  ...(await original<typeof import("@/workbench/projectWindow")>()),
  openRemoteProject: mocks.remote,
}));
vi.mock("@/platform/choosePath", async (original) => ({
  ...(await original<typeof import("@/platform/choosePath")>()),
  choosePath: mocks.pick,
}));
vi.mock("../windows", async (original) => ({
  ...(await original<typeof import("../windows")>()),
  openProjectWithPolicy: mocks.open,
}));

const ok = <T,>(data: T) => Promise.resolve({ status: "ok" as const, data });
beforeEach(() => {
  mocks.toolchains.mockImplementation(() => ok(["llvm 22.1.8"]));
  mocks.requirements.mockImplementation((id: string) =>
    ok(id === "mcpp" ? [{ program: "mcpp", satisfied: true }] : []),
  );
  mocks.toolsInfo.mockImplementation(() => ok({ status: "onPath" }));
});
const nameInput = () => screen.getByLabelText("Name:");
const createButton = () => screen.getByRole("button", { name: "Create" });
const checkRow = (id: string) => document.body.querySelector(`[data-mcpp-check="${id}"]`);

describe("File › New Project… name and location", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("openidea.newProject.location", "/work/projects");
    mocks.freeName.mockImplementation(() => ok("untitled2"));
    mocks.taken.mockImplementation((_dir: string, name: string) => ok(name === "existing"));
    mocks.create.mockImplementation(() => ok("/work/projects/untitled2"));
    mocks.open.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("checks MCPP tools without creating anything and distinguishes a program from a library", async () => {
    mocks.requirements.mockImplementation(() => ok([{ program: "mcpp", satisfied: true }]));
    mocks.toolsInfo.mockImplementation((name: string) => ok({ status: name === "mcppls" ? "missing" : "installed" }));
    render(<NewProjectDialog onClose={() => {}} />);
    await waitFor(() => expect(checkRow("mcpp")).toHaveTextContent(/mcpp.*Required.*Detected/));
    expect(await screen.findByText(/llvm 22.1.8/)).toBeVisible();
    const guide = screen.getByRole("button", { name: "Set up MCPP and the compiler" });
    expect(guide).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(guide);
    expect(screen.getByText("mcpp toolchain list")).toBeVisible();
    fireEvent.click(guide);
    expect(screen.queryByText("mcpp toolchain list")).toBeNull();
    expect(checkRow("mcpp-ide")).toHaveTextContent(/mcpp-ide.*Optional.*Detected/);
    expect(checkRow("mcppls")).toHaveTextContent(/mcppls.*Optional.*Missing/);
    expect(screen.getByText(/Language Servers › MCPP/)).toBeInTheDocument();
    expect(screen.getByText(/MCPP · run/)).toBeInTheDocument();
    expect(createButton()).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Module library" }));
    expect(screen.getByText(/MCPP · build/)).toBeInTheDocument();
    expect(screen.queryByText(/MCPP · run/)).toBeNull();
    expect(mocks.toolsInfo).toHaveBeenCalledTimes(2);
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: "Empty Project" }));
    expect(screen.queryByText(/MCPP · build/)).toBeNull();
  });

  it("blocks an old MCPP until the minimum release is detected", async () => {
    const cli = { program: "mcpp", min: "2026.12.20.2" };
    mocks.requirements
      .mockImplementationOnce(() => ok([{ ...cli, found: "2026.12.13.2", satisfied: false }]))
      .mockImplementation(() => ok([{ ...cli, found: cli.min, satisfied: true }]));
    render(<NewProjectDialog onClose={() => {}} />);
    await screen.findByRole("option", { name: "MCPP" });
    expect(createButton()).toBeDisabled();
    expect(await screen.findByText(/2026.12.13.2 .*Upgrade required/)).toBeVisible();
    expect(screen.getByText(/requires MCPP 2026.12.20.2/)).toBeVisible();
    expect(mocks.toolchains).not.toHaveBeenCalled();
    expect(createButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("2026.12.20.2")).toBeVisible();
    expect(screen.queryByText(/requires MCPP 2026.12.20.2/)).toBeNull();
    expect(createButton()).toBeEnabled();
  });

  it("explains how to install the required CLI and distinguishes an unavailable check", async () => {
    mocks.requirements.mockImplementation(() =>
      ok([{ program: "mcpp", satisfied: false, hint: "Install MCPP and add mcpp to PATH." }]),
    );
    mocks.toolsInfo.mockRejectedValue(new Error("unavailable"));
    render(<NewProjectDialog onClose={() => {}} />);
    expect(await screen.findByText(/Install MCPP and add mcpp to PATH/)).toBeInTheDocument();
    expect(checkRow("mcpp-ide")).toHaveTextContent(/mcpp-ide.*Unknown/);
    expect(createButton()).toBeDisabled();
  });

  it.each([
    ["windows", "xlings install mcpp -y", "gcc 16"],
    [
      "macos",
      "curl -fsSL https://github.com/mcpp-community/mcpp/releases/latest/download/install.sh | bash",
      "llvm 22",
    ],
    ["linux", "curl -fsSL https://github.com/mcpp-community/mcpp/releases/latest/download/install.sh | bash", "gcc 16"],
  ])("guides %s users through installing MCPP and rechecking the native compiler", async (os, install, compiler) => {
    const previous = usePlatform.getState().os;
    usePlatform.setState({ os });
    mocks.requirements
      .mockImplementationOnce(() => ok([{ program: "mcpp", satisfied: false }]))
      .mockImplementation(() => ok([{ program: "mcpp", satisfied: true }]));
    mocks.toolchains.mockImplementationOnce(() => ok([]));
    mocks.copy.mockResolvedValue(undefined);
    try {
      render(<NewProjectDialog onClose={() => {}} />);
      expect(await screen.findByText(install)).toBeVisible();
      expect(mocks.toolchains).not.toHaveBeenCalled();
      expect(createButton()).toBeDisabled();
      expect(screen.getByText("mcpp --version")).toBeVisible();
      if (os === "windows") expect(screen.getByText(/irm https:/)).toBeVisible();
      const retry = () => fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      retry();
      await waitFor(() => expect(checkRow("toolchains")).toHaveTextContent(/toolchains for this host.*Missing/));
      expect(screen.queryByText(install)).toBeNull();
      expect(createButton()).toBeEnabled();
      const command = "mcpp toolchain install " + compiler;
      fireEvent.click(screen.getByRole("button", { name: "Copy " + command }));
      expect(mocks.copy).toHaveBeenCalledWith(command);
      expect(await screen.findByText("Copied")).toBeVisible();
      retry();
      expect(await screen.findByText(/llvm 22.1.8/)).toBeVisible();
      expect(screen.queryByText(command)).toBeNull();
      expect(mocks.create).not.toHaveBeenCalled();
    } finally {
      usePlatform.setState({ os: previous });
    }
  });

  it("keeps local tools out of the installation guide for older remote hosts", async () => {
    const previous = useRemote.getState().session;
    useRemote.setState({
      session: {
        target: { kind: "wsl", distro: "Debian" },
        root: "/work",
        host: "Debian",
        os: "linux",
        commands: ["scaffold_requirements"],
      },
    });
    mocks.requirements.mockImplementation(() => ok([{ program: "mcpp", satisfied: true }]));
    try {
      render(<NewProjectDialog onClose={() => {}} />);
      await waitFor(() => expect(checkRow("toolchains")).toHaveTextContent(/Remote C\+\+ toolchains.*Unknown/));
      expect(screen.getByText("Run these commands on the remote host.")).toBeVisible();
      expect(screen.getByText("mcpp toolchain install gcc 16")).toBeVisible();
      expect(mocks.toolchains).not.toHaveBeenCalled();
    } finally {
      useRemote.setState({ session: previous });
    }
  });

  it("offers manual inspection when MCPP cannot report the toolchain list", async () => {
    mocks.requirements.mockImplementation(() => ok([{ program: "mcpp", satisfied: true }]));
    mocks.toolchains.mockImplementationOnce(() => ok(null));
    render(<NewProjectDialog onClose={() => {}} />);
    expect(await screen.findByText(/Could not read the toolchain list/)).toBeVisible();
    expect(screen.getByText("mcpp toolchain list")).toBeVisible();
    expect(createButton()).toBeEnabled();
  });

  it("defaults to an MCPP application and validates module library names", async () => {
    render(<NewProjectDialog onClose={() => {}} />);
    expect(await screen.findByRole("option", { name: "MCPP" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Application" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(nameInput(), { target: { value: "bad name" } });
    expect(createButton()).toBeDisabled();
    fireEvent.change(nameInput(), { target: { value: "score.123" } });
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Module library" }));
    expect(createButton()).toBeDisabled();
    fireEvent.change(nameInput(), { target: { value: "score.lib-2" } });
    fireEvent.click(createButton());
    await waitFor(() =>
      expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
        generator: "mcpp",
        name: "score.lib-2",
        values: { kind: "lib" },
      }),
    );
  });

  it("creates and opens an empty project on the connected WSL host without changing the local location", async () => {
    const target = { kind: "wsl" as const, distro: "Debian" };
    const root = "/home/test/work/current";
    const previous = useRemote.getState().session;
    useRemote.setState({ session: { target, root, os: "linux", host: "Debian", commands: ["scaffold_create"] } });
    localStorage.setItem("openidea.newProject.location", "C:/Work");
    mocks.tauri = true;
    mocks.xcodeIcon.mockResolvedValue("data:image/png;base64,AAAA");
    mocks.pick.mockResolvedValue("/tmp/work");
    mocks.create.mockImplementation(() => ok("/tmp/work/untitled2"));
    try {
      render(<NewProjectDialog onClose={() => {}} />);
      fireEvent.click(await screen.findByRole("option", { name: "Empty Project" }));
      expect(await screen.findByLabelText("Location:")).toHaveValue("/home/test/work");
      fireEvent.change(screen.getByLabelText("Location:"), { target: { value: "C:/Work" } });
      expect(createButton()).toBeDisabled();
      fireEvent.click(await screen.findByRole("button", { name: "Browse…" }));
      await waitFor(() => expect(screen.getByLabelText("Location:")).toHaveValue("/tmp/work"));
      await waitFor(() => expect(nameInput()).toHaveValue("untitled2"));
      fireEvent.click(createButton());
      await waitFor(() => expect(mocks.remote).toHaveBeenCalledWith(target, "/tmp/work/untitled2"));
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ generator: "empty", location: "/tmp/work" }),
        expect.anything(),
        expect.anything(),
      );
      expect(mocks.open).not.toHaveBeenCalled();
      expect(localStorage.getItem("openidea.newProject.location")).toBe("C:/Work");
    } finally {
      mocks.tauri = false;
      useRemote.setState({ session: previous });
    }
  });

  it("creates a module inside the current project without opening another project or initializing Git", async () => {
    mocks.create.mockImplementation(() => ok("/work/project/api"));
    const created = vi.fn(async () => {});
    render(
      <NewProjectDialog moduleRoot="/work/project" location="/work/project" onClose={() => {}} onCreated={created} />,
    );
    expect(screen.getByRole("dialog", { name: "New Module" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Create Git repository")).not.toBeInTheDocument();
    fireEvent.change(nameInput(), { target: { value: "api" } });
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(created).toHaveBeenCalledWith("/work/project/api", { kind: "bin" }));
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ location: "/work/project", name: "api", git: false }),
      expect.any(Number),
      expect.any(Object),
    );
    expect(mocks.open).not.toHaveBeenCalled();
    expect(localStorage.getItem("openidea.newProject.location")).toBe("/work/projects");
  });

  it("blocks creating a module outside the current project", async () => {
    render(<NewProjectDialog moduleRoot="/work/project" location="/work/project" onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Location:"), { target: { value: "/work/project/../other" } });
    expect(await screen.findByText("Create the module inside the opened project")).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("drops the previous generator's missing-tool warning as soon as another generator is chosen", async () => {
    let pending = false;
    mocks.requirements.mockImplementation((id: string) => {
      if (id !== "dotnet") return pending ? new Promise(() => {}) : ok([]);
      return ok([{ program: "dotnet", min: null, found: null, satisfied: false, hint: "" }]);
    });
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    fireEvent.click(await screen.findByRole("option", { name: ".NET" }));
    expect(await screen.findByText(/dotnet is not installed/)).toBeInTheDocument();
    pending = true;
    fireEvent.click(screen.getByRole("option", { name: "Empty Project" }));
    expect(screen.queryByText(/dotnet is not installed/)).toBeNull();
  });

  it("starts where the last project was created, named after the first free untitled folder", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    expect(screen.getByLabelText("Location:")).toHaveValue("/work/projects");
    await waitFor(() => expect(nameInput()).toHaveValue("untitled2"));
    expect(mocks.freeName).toHaveBeenCalledWith("/work/projects", "untitled");
  });

  it("marks a name whose folder already exists with files and disables Create", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    await waitFor(() => expect(nameInput()).toHaveValue("untitled2"));
    fireEvent.change(nameInput(), { target: { value: "existing" } });
    expect(await screen.findByText("A folder with this name already exists and is not empty")).toBeInTheDocument();
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(createButton()).toBeDisabled();

    fireEvent.change(nameInput(), { target: { value: "fresh" } });
    await waitFor(() => expect(createButton()).toBeEnabled());
    expect(screen.queryByText("A folder with this name already exists and is not empty")).toBeNull();
  });

  it("remembers the location of the project it created", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    await waitFor(() => expect(nameInput()).toHaveValue("untitled2"));
    fireEvent.change(screen.getByLabelText("Location:"), { target: { value: "/elsewhere" } });
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith("/work/projects/untitled2"));
    expect(localStorage.getItem("openidea.newProject.location")).toBe("/elsewhere");
  });

  it("in its own window, hands the created project to its project window instead of opening it", async () => {
    const created = vi.fn(() => Promise.resolve());
    render(<NewProjectDialog standalone onClose={() => {}} onCreated={created} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(nameInput()).toHaveValue("untitled2"));
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(created).toHaveBeenCalledWith("/work/projects/untitled2"));
    expect(mocks.open).not.toHaveBeenCalled();
    expect(localStorage.getItem("openidea.newProject.location")).toBe("/work/projects");
  });
});

describe("File › New Project… SDK fields", () => {
  beforeEach(() => {
    localStorage.setItem("openidea.newProject.location", "/work/projects");
    mocks.freeName.mockImplementation(() => ok("untitled"));
    mocks.taken.mockImplementation(() => ok(false));
    mocks.create.mockImplementation(() => ok("/work/projects/untitled"));
    mocks.open.mockResolvedValue(undefined);
    mocks.detect.mockImplementation(() =>
      ok([
        {
          path: "/dotnet/sdk/10.0.401",
          name: ".NET 10.0",
          version: "10.0.401",
          source: "dotnet",
          home: null,
          extra: null,
        },
        {
          path: "/dotnet/sdk/8.0.404",
          name: ".NET 8.0",
          version: "8.0.404",
          source: "dotnet",
          home: null,
          extra: null,
        },
        {
          path: "/dotnet/sdk/7.0.410",
          name: ".NET 7.0",
          version: "7.0.410",
          source: "dotnet",
          home: null,
          extra: null,
        },
      ]),
    );
  });
  afterEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("offers the installed .NET SDKs from its minimum and submits the chosen version", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    fireEvent.click(await screen.findByRole("option", { name: ".NET" }));
    await waitFor(() => expect(mocks.detect).toHaveBeenCalledWith("dotnet"));
    fireEvent.click(screen.getByRole("button", { name: "SDK version:" }));
    const sdk8 = await screen.findByRole("option", { name: /\.NET 8\.0/ });
    expect(screen.queryByRole("option", { name: /\.NET 7\.0/ })).toBeNull();
    fireEvent.click(sdk8);
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ generator: "dotnet", values: { sdk: "8.0.404" } });
  });
});

describe("File › New Project… installed .NET templates", () => {
  const checkbox = (id: string, label: string, template: string): Field => ({
    id,
    label,
    kind: { type: "checkbox" },
    default: "false",
    visible: { template: [template] },
    hint: "",
    remember: false,
  });
  beforeEach(() => {
    localStorage.setItem("openidea.newProject.location", "/work/projects");
    mocks.freeName.mockImplementation(() => ok("untitled"));
    mocks.taken.mockImplementation(() => ok(false));
    mocks.create.mockImplementation(() => ok("/work/projects/untitled"));
    mocks.open.mockResolvedValue(undefined);
    mocks.detect.mockImplementation(() => ok([]));
    mocks.options.mockImplementation(() =>
      ok([
        choiceField(
          "template",
          "Template:",
          [
            ["console", "Console App"],
            ["worker", "Worker Service"],
          ],
          "console",
        ),
        checkbox("opt:console:no-restore", "No restore", "console"),
        checkbox("opt:worker:aot", "Aot", "worker"),
      ]),
    );
  });
  afterEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("replaces the fixed template list, shows the chosen template's options and submits only those", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    fireEvent.click(await screen.findByRole("option", { name: ".NET Templates" }));
    // The fixed list stays until the installed templates arrive; Create waits for them.
    await waitFor(() =>
      expect(mocks.options).toHaveBeenCalledWith("dotnet-new", { server: "", sdk: "" }, expect.anything()),
    );
    await waitFor(() => expect(screen.getByLabelText("No restore")).toBeInTheDocument());
    expect(screen.queryByLabelText("Aot")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Template:" }));
    fireEvent.click(await screen.findByRole("option", { name: "Worker Service" }));
    expect(screen.queryByLabelText("No restore")).toBeNull();
    fireEvent.click(screen.getByLabelText("Aot"));
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0]?.[0].values).toEqual({ template: "worker", "opt:worker:aot": "true", sdk: "" });
  });

  it("keeps the fixed fields when there is nothing to add", async () => {
    mocks.options.mockImplementation(() => ok([]));
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    fireEvent.click(await screen.findByRole("option", { name: ".NET Templates" }));
    await waitFor(() => expect(mocks.options).toHaveBeenCalled());
    await waitFor(() => expect(createButton()).toBeEnabled());
    expect(screen.getByRole("button", { name: "Template:" })).toHaveTextContent("Console App");
  });
});

describe("File › New Project… Xcode Project", () => {
  beforeEach(() => {
    localStorage.setItem("openidea.newProject.location", "/work/projects");
    mocks.freeName.mockImplementation(() => ok("untitled"));
    mocks.taken.mockImplementation(() => ok(false));
    mocks.create.mockImplementation(() => ok("/work/projects/My App"));
    mocks.open.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  const openChooser = async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    fireEvent.click(await screen.findByRole("option", { name: "Xcode Project" }));
  };

  it("lists the Xcode templates as one entry that opens a chooser of platform tabs and sections", async () => {
    await openChooser();
    expect(screen.queryByRole("option", { name: "App" })).toBeInTheDocument();
    // The templates themselves are not entries of the generator list.
    expect(screen.getAllByRole("option", { name: "Xcode Project" })).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "iOS" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("listbox", { name: "Application" })).toBeInTheDocument();
    expect(screen.getByRole("listbox", { name: "Framework & Library" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Multiplatform" }));
    expect(screen.queryByRole("option", { name: "Framework" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "macOS" }));
    fireEvent.change(screen.getByLabelText("Filter templates"), { target: { value: "frame" } });
    expect(screen.queryByRole("option", { name: "App" })).toBeNull();
    expect(screen.getByRole("option", { name: "Framework" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter templates"), { target: { value: "zzz" } });
    expect(screen.getByText("No templates match the filter")).toBeInTheDocument();
  });

  it("shows the installed Xcode's icon on the entry, else the Xcode glyph", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    const entry = await screen.findByRole("option", { name: "Xcode Project" });
    // Outside the desktop app (and when Xcode is missing) the bundled glyph is drawn.
    expect(entry.querySelector("img")).toBeNull();
    expect(entry.querySelector("svg, [data-icon]")).not.toBeNull();
    expect(mocks.xcodeIcon).not.toHaveBeenCalled();
  });

  it("asks the desktop app for the installed Xcode's icon", async () => {
    mocks.tauri = true;
    mocks.xcodeIcon.mockResolvedValue("data:image/png;base64,AAAA");
    try {
      render(<NewProjectDialog onClose={() => {}} />);
      const entry = await screen.findByRole("option", { name: "Xcode Project" });
      await waitFor(() => expect(entry.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,AAAA"));
    } finally {
      mocks.tauri = false;
    }
  });

  it("finds the Xcode Project entry by platform, framework and template words", async () => {
    render(<NewProjectOverlay />);
    act(() => showNewProject());
    const search = await screen.findByLabelText("Search generators");
    for (const q of ["iOS", "macOS", "App", "SwiftUI", "Xcode", "framework"]) {
      fireEvent.change(search, { target: { value: q } });
      expect(screen.getAllByRole("option", { name: "Xcode Project" }), q).toHaveLength(1);
    }
    fireEvent.change(search, { target: { value: "django" } });
    expect(screen.queryByRole("option", { name: "Xcode Project" })).toBeNull();
  });

  it("goes on to the options, previews the bundle identifier and submits the platform", async () => {
    await openChooser();
    fireEvent.click(screen.getByRole("tab", { name: "Multiplatform" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const productName = await screen.findByLabelText("Product Name:");
    fireEvent.change(productName, { target: { value: "My App" } });
    fireEvent.change(screen.getByLabelText("Organization Identifier:"), { target: { value: "com.acme" } });
    const bundle = screen.getByLabelText("Bundle Identifier:");
    expect(bundle).toHaveValue("com.acme.My-App");
    expect(bundle).toHaveAttribute("readonly");

    fireEvent.change(productName, { target: { value: "My+App" } });
    expect(await screen.findByText(/Use letters, digits, spaces/)).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    fireEvent.change(productName, { target: { value: "My App" } });
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({
      generator: "apple-app",
      name: "My App",
      values: { platform: "multiplatform", org: "com.acme", bundle: "com.acme.My-App" },
    });
    expect(JSON.parse(localStorage.getItem("openidea.newProject.remembered") ?? "{}")).toEqual({ org: "com.acme" });
  });

  it("offers the organization identifier used last, and Back returns to the templates", async () => {
    localStorage.setItem("openidea.newProject.remembered", JSON.stringify({ org: "org.last" }));
    await openChooser();
    fireEvent.doubleClick(screen.getByRole("option", { name: "Framework" }));
    expect(await screen.findByLabelText("Organization Identifier:")).toHaveValue("org.last");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("option", { name: "Framework" })).toHaveAttribute("aria-selected", "true");
  });
});
