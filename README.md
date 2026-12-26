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

---

## Key Features

### First-Class Modern C++ Modules
- **Module-aware editing**: Syntax and semantic highlighting for `.cpp`, `.cppm`, `.ixx`, `.mpp` and headers, distinguishing module names, namespaces, types, template parameters, macros and static members across built-in and imported `.icls` / IntelliJ themes.
- **Module navigation & refactoring**: Jump between module interfaces, implementations and import sites. Press `Alt+Enter` (`⌥↵` on macOS) on an undeclared symbol to insert the missing `import`, or `Shift+F6` to preview and rename a module across files.
- **Zero-friction startup**: Loads compile settings offline when you first open a trusted MCPP project, prompts for one-click on-demand toolchain or package downloads when something is missing, and refreshes module diagnostics automatically after builds.
- **C++ code generation**: Generate constructors, getters/setters, `operator==`, `operator<<` (`⌘N` / `Alt+Insert`) and doc comments (`/**`), automatically reusing `import std;` or inserting required headers into the global module fragment.

### Dedicated MCPP Tool Window & Visual Analysis
- **Four focused tabs**: Manage **Project** targets/toolchains/dependencies, search **Libraries** by index, browse **Modules**, and inspect shared **Cache** usage from one sidebar.
- **Dependency management**: Add packages, switch versions, update lockfiles, remove dependencies, fetch missing packages and import offline dependency bundles (`mcpp fetch --from`).
- **Interactive graphs & compile times**: Open the **Module Dependency Graph** (project modules, with optional external modules) and **Package Dependency Graph** right in the editor, and inspect per-file **Compile Times** sorted from slowest to fastest.
- **Manifest & build script intelligence**: Live completion, hover documentation and MCPP rule diagnostics while editing unsaved `mcpp.toml` and `build.mcpp` files.

### Build, Multi-Target Run, Testing & LLDB Debugging
- **Flexible targets**: Detects `[targets.*]` binaries and `build.mcpp`-generated executables alongside `MCPP · build`, `MCPP · run`, `MCPP · test` and `MCPP · clean`.
- **Single-case testing**: Run or debug individual `UTest` cases directly from editor gutter icons (via `mtest` protocol), inspect timings and expected-vs-actual output in the test tree, and rerun only failed tests.
- **Native LLDB debugging**: Set breakpoints, inspect call stacks, local variables, watches and inline values through `lldb-dap`, with clickable source jumps and hints in the Build tool window.

### CMake, Xcode, Go & Quiet Workbench Experience
- **Multi-build coexistence**: Full support for **CMake** (including CMake Presets), **Makefile** and **Xcode** (`buildServer.json` + SourceKit). When both `mcpp.toml` and `CMakeLists.txt` exist in the same folder, choose the build system explicitly and switch anytime via **Choose Build System…**.
- **Optional Go support**: Recognizes `go.mod` and `go.work` projects for `go run`, `go test` and debugging; `gopls` stays disabled by default and can be toggled globally or per project.
- **Focused desktop IDE**: Retains OpenIDEA's Islands Light/Dark UI, JetBrains shortcuts (`Shift+Shift`, `⌘O` / `Ctrl+N`, `⇧⌘F` / `Ctrl+Shift+F`), Git/VCS, integrated terminal, SSH/remote development, project trust protection and WebAssembly plugin support.

---

## Moving from CLion

| Everyday Task | In OpenIDEA MCPP Edition |
| --- | --- |
| Create an application or module library | Choose **MCPP** in **New Project**. The wizard checks `mcpp`, bundled services and C++ compilers, and provides copyable install commands when missing. |
| Find modules and references | Open **Modules** in the left **MCPP** tool window to jump to interfaces, implementations and imports. |
| Fix missing imports & rename modules | Press `Alt+Enter` (`⌥↵` on macOS) to add a missing module `import`, or `Shift+F6` to preview a cross-file module rename. |
| Manage packages & inspect graphs | Search and add packages in **Libraries**, manage versions in **Project**, and open **Module Graph**, **Package Graph** or **Compile Times**. |
| Edit `mcpp.toml` and `build.mcpp` | Get live completion, hover docs, C++ type checks and MCPP rule diagnostics on unsaved edits. |
| Build, clean, run & debug | Pick a target or `MCPP · clean` in the toolbar, run or debug single `UTest` cases from the gutter, and step through native code with LLDB. |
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

> Existing projects can point to a custom `mcpp` path in **Settings › Languages & Frameworks › Language Servers › MCPP**. Plain file editing and CMake projects work independently without MCPP.

---

## Quick Start

1. **Create or open a project**: Choose **New Project › MCPP** (Application or Module Library), or open any folder containing `mcpp.toml`.
2. **Trust & verify environment**: Confirm **Trust Project** when opening trusted repositories, then review `mcpp`, `mcpp-ide` and `mcppls` status under **Settings › Languages & Frameworks › Language Servers**.
3. **Navigate & edit**: Open `.cppm` / `.cpp` files for semantic highlighting and module navigation; use the left **MCPP** panel to add packages or open dependency graphs.
4. **Run, test & debug**: Select a target (or `MCPP · run` / `MCPP · build` / `MCPP · test`) in the toolbar, or click the gutter icon next to `main` or any `UTest` to run or debug with LLDB.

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
