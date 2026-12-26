<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src-tauri/icons/source/openidea-wordmark-mcpp-dark.svg">
    <img src="src-tauri/icons/source/openidea-wordmark-mcpp.svg" alt="OpenIDEA MCPP Edition" height="88">
  </picture>
</h1>

English · <a href="README.zh-CN.md">简体中文</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.ru.md">Русский</a> · <a href="README.ja.md">日本語</a> · <a href="README.ar.md">العربية</a>

**OpenIDEA MCPP Edition** is an open-source native desktop C++ IDE forked from [OpenIDEA](https://github.com/l0ng-ai/openidea) and built specifically for [MCPP](https://github.com/mcpp-community/mcpp) projects. Its goal is to replace **CLion** for everyday modern C++ development while keeping JetBrains keymaps, tool windows and workflows on a lightweight Rust + Tauri core.

Open a folder containing `mcpp.toml` to navigate C++ modules, inspect dependency graphs, manage packages, build multi-target projects, run single tests and debug locally with LLDB. Existing CMake, Makefile and Xcode projects continue to work alongside MCPP.

[Download Latest Release](https://github.com/simewei/openidea-mcpp/releases/latest) · [Quickstart](docs/en/guide/quickstart.mdx) · [C & C++ Guide](docs/en/languages/cpp.mdx) · [Development Guide (Chinese)](MCPP.md) · [Change Log (Chinese)](MCPP_CHANGELOG.md) · [CI](https://github.com/simewei/openidea-mcpp/actions/workflows/mcpp.yml)

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/mcpp-workbench-dark.webp">
    <img src="docs/images/mcpp-workbench-light.webp" alt="OpenIDEA MCPP Edition workbench editing a modular C++23 project with semantic highlighting, inlay hints and the MCPP tool window">
  </picture>
</p>

---

## Key Features

### First-Class Modern C++ Modules
- **Module-aware editing**: Syntax and semantic highlighting, inlay parameter hints and `Find Usages` CodeLens for `.cpp`, `.cppm`, `.ixx`, `.mpp` and headers, distinguishing module names, namespaces, types, template parameters, macros and static members across built-in and imported `.icls` / IntelliJ themes.
- **Module navigation & refactoring**: Browse module interfaces, implementations and import lines in the right **C++ Modules** tool window (with **Follow active editor** and a one-click **Module dependency graph** button). Press `Alt+Enter` (`⌥↵` on macOS) on an undeclared symbol to insert the missing `import`, or `Shift+F6` to preview and rename a module across files.
- **Zero-friction startup**: Loads compile settings offline when you first open a trusted MCPP project, prompts for one-click on-demand toolchain or package downloads when something is missing, and refreshes module diagnostics automatically after builds.
- **C++ code generation**: Generate constructors, getters/setters, `operator==`, `operator<<` (`⌘N` / `Alt+Insert`) and doc comments (`/**`), automatically reusing `import std;` or inserting required headers into the global module fragment.

![Interactive C++23 module dependency graph and C++ Modules tool window](docs/images/mcpp-module-graph.webp)

### Dedicated MCPP Tool Windows & Environment Controls
- **Four focused tool windows**:
  - **MCPP** (right): Member overview, last build status, **Build profile** (`Project default` / `dev` / `release`), toolchain, **Lifecycle** actions (`build`, `test`, `clean`, `fetch`), **Build targets** and **Test programs**.
  - **C++ Modules** (right): Filterable list of named modules with interfaces, implementations and import sites, plus direct access to the **Module dependency graph**.
  - **MCPP Packages** (bottom): Split view listing project dependencies and the searchable library index on the left, package metadata, version switching, lockfile updates and removal on the right, plus header actions to open the **Package dependency graph** and `mcpp.toml`.
  - **MCPP Cache** (bottom): Global build cache size breakdown by kind, largest entries, **Fetch missing dependencies** and **Import offline dependencies…** (`mcpp fetch --from`).
- **Build profile & environment status**: Switch build profiles (`Project default` / `dev` / `release`) directly from the top toolbar or the **MCPP** tool window, and click the bottom-right **`MCPP · <profile>`** status bar indicator to inspect the active host, toolchains and tool status (`mcpp`, `mcpp-ide`, `mcppls`, `lldb-dap`, `clang++`, `g++`).
- **Manifest & build script intelligence**: Live completion, hover documentation, C++ type checks and MCPP rule diagnostics while editing unsaved `mcpp.toml` and `build.mcpp` files.

![MCPP Packages tool window and mcpp.toml manifest editing](docs/images/mcpp-packages.webp)

### Build, Compile Times, Testing & LLDB Debugging
- **Multi-target builds & compile times**: Detects `[targets.*]` binaries and `build.mcpp`-generated executables alongside `MCPP · build`, `MCPP · run`, `MCPP · test` and `MCPP · clean`. After a build, switch to the **Compile times** tab in the **Build** tool window to inspect per-file durations sorted from slowest to fastest and jump straight to source.
- **Single-case testing**: Run or debug individual `UTest` cases directly from editor gutter icons (via `mtest` protocol), inspect timings and expected-vs-actual output in the **Run** test tree, and rerun only failed tests.
- **Native LLDB debugging**: Set breakpoints, inspect call stacks, local variables, watches and inline values through `lldb-dap`, with clickable source jumps and hints in the **Build** tool window.

![Single UTest gutter icons and MCPP test result tree](docs/images/mcpp-testing.webp)

### CMake, Xcode, Go & Quiet Workbench Experience
- **Multi-build coexistence**: Full support for **CMake** (including CMake Presets), **Makefile** and **Xcode** (`buildServer.json` + SourceKit). When both `mcpp.toml` and `CMakeLists.txt` exist in the same folder, choose the build system explicitly and switch anytime via **Choose Build System…**.
- **Optional Go support**: Recognizes `go.mod` and `go.work` projects for `go run`, `go test` and debugging; `gopls` stays disabled by default and can be toggled globally or per project.
- **Focused desktop IDE**: Retains OpenIDEA's Islands Light/Dark UI, JetBrains shortcuts (`Shift+Shift`, `⌘O` / `Ctrl+N`, `⇧⌘F` / `Ctrl+Shift+F`), Git/VCS, integrated terminal, SSH/remote development, project trust protection and WebAssembly plugin support.

---

## Moving from CLion

| Everyday Task | In OpenIDEA MCPP Edition |
| --- | --- |
| Create an application or module library | Choose **MCPP** in **New Project**. The wizard checks `mcpp`, bundled services and C++ compilers, and provides copyable install commands when missing. |
| Find modules, imports & module graph | Open the right **C++ Modules** tool window to jump to interfaces, implementations and imports, or click its graph icon to open the **Module dependency graph**. |
| Fix missing imports & rename modules | Press `Alt+Enter` (`⌥↵` on macOS) to add a missing module `import`, or `Shift+F6` to preview a cross-file module rename. |
| Manage packages, cache & compile times | Search, add or switch package versions and open the **Package dependency graph** in the bottom **MCPP Packages** panel; inspect shared cache in **MCPP Cache**; view per-file durations in **Build › Compile times**. |
| Edit `mcpp.toml` and `build.mcpp` | Get live completion, hover docs, C++ type checks and MCPP rule diagnostics on unsaved edits. |
| Switch profiles, build, test & debug | Switch `Project default` / `dev` / `release` in the top toolbar or right **MCPP** panel, run lifecycle actions (`build`, `test`, `clean`, `fetch`), run/debug single `UTest` cases from the gutter, and debug locally with LLDB. |
| Work with CMake in the same repo | Keep CMake projects on CMake, or switch mixed directories anytime with **Choose Build System…**. |

---

## Installation & Prerequisites

### Prebuilt Installers

Download installers from the [Releases page](https://github.com/simewei/openidea-mcpp/releases/latest). Both bundles include the **`mcpp-ide`** project service and **`mcppls`** language server out of the box.

| Platform | Package | Notes |
| --- | --- | --- |
| **macOS (Apple silicon)** | `OpenIDEA-MCPP-<version>-macos-aarch64.dmg` | Drag to **Applications**. Locally signed, not Apple-notarized. |
| **Windows x64** | `OpenIDEA-MCPP-<version>-windows-x64-setup.exe` | NSIS installer. No Authenticode signature (Windows SmartScreen may prompt). |

### Local Tool Requirements

| Tool | Requirement | Setup |
| --- | --- | --- |
| **MCPP CLI** | **`2026.12.20.2` or later** | Verify with `mcpp --version`, or follow the [MCPP install guide](https://github.com/mcpp-community/mcpp#install) / in-app New Project wizard. |
| **C++ Compiler** | LLVM or GCC toolchain | Check via `mcpp toolchain list`. Install with `mcpp toolchain install llvm 22` (macOS) or `mcpp toolchain install gcc 16` (Windows / Linux), or let the first build fetch it. |
| **LLDB (`lldb-dap`)** | Needed for local debugging | Ships with LLVM. Required when setting breakpoints and stepping through native binaries. |

> Existing projects can configure a custom `mcpp` executable, inspect installed toolchains and verify companion services in **Settings › Build, Execution, Deployment › MCPP** (or via the bottom-right **`MCPP · <profile>`** status bar popup). Plain file editing and CMake projects work independently without MCPP.

---

## Quick Start

1. **Create or open a project**: Choose **New Project › MCPP** (Application or Module Library), or open any folder containing `mcpp.toml`.
2. **Trust & verify environment**: Confirm **Trust Project** when opening trusted repositories, then click the bottom-right **`MCPP · <profile>`** status bar indicator (or open **Settings › Build, Execution, Deployment › MCPP**) to verify `mcpp`, toolchains and companion services.
3. **Navigate modules & manage packages**: Use the right **C++ Modules** panel to inspect modules and open the **Module dependency graph**, and the bottom **MCPP Packages** panel to search, add or update dependencies.
4. **Build, test & debug**: Switch build profiles or run targets from the top toolbar or right **MCPP** panel, click gutter icons next to `main` or any `UTest` to run or debug with LLDB, and review per-file build durations in **Build › Compile times**.

---

## Building from Source

Follow the repository toolchain in `mise.toml` and the [contributor setup guide](docs/en/contribute/setup.mdx):

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

You can verify the local MCPP tool stack from the same shell:

```sh
mcpp --version
mcpp toolchain list
mcpp-ide self-check --json
mcppls --version
```

For local macOS bundle packaging and targeted Cargo / frontend test commands, see [MCPP.md](MCPP.md).

---

## Documentation

| Document | Contents |
| --- | --- |
| [docs/en/guide/install.mdx](docs/en/guide/install.mdx) | Installation details and update notes |
| [docs/en/guide/quickstart.mdx](docs/en/guide/quickstart.mdx) | First project, trust model, shortcuts, running and debugging |
| [docs/en/languages/cpp.mdx](docs/en/languages/cpp.mdx) | MCPP modules, clangd, CMake, Xcode, code generation and live templates |
| [MCPP.md](MCPP.md) | Complete MCPP workflow guide and local development / packaging commands (Chinese) |
| [MCPP_CHANGELOG.md](MCPP_CHANGELOG.md) | Detailed engineering log of all MCPP Edition adaptations (Chinese) |
| [DESIGN.md](DESIGN.md) | OpenIDEA Islands UI design system and tokens |

---

## Upstream & License

Thanks to the [OpenIDEA](https://github.com/l0ng-ai/openidea) community for the editor, tool windows, Git, terminal and remote development foundation, and to [MCPP](https://github.com/mcpp-community/mcpp), [mcpp-ide](https://github.com/mcpp-community/mcpp-ide) and [mcppls](https://github.com/Sunrisepeak/mcpp-language-server) for the modern C++ toolchain and services. This fork independently maintains the MCPP integration and publishes its own installers. See the [upstream project](https://github.com/l0ng-ai/openidea#readme) for the general-purpose edition.

Licensed under [Apache 2.0](LICENSE). Bundled third-party assets are listed in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).

<sub>Not affiliated with JetBrains. IntelliJ IDEA and CLion are trademarks of JetBrains s.r.o.</sub>
