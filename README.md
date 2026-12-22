<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src-tauri/icons/source/openidea-wordmark-mcpp-dark.svg">
    <img src="src-tauri/icons/source/openidea-wordmark-mcpp.svg" alt="OpenIDEA MCPP Edition" height="88">
  </picture>
</h1>

English · <a href="README.zh-CN.md">简体中文</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.ru.md">Русский</a> · <a href="README.ja.md">日本語</a> · <a href="README.ar.md">العربية</a>

**OpenIDEA MCPP Edition** is a fork of [OpenIDEA](https://github.com/l0ng-ai/openidea) tailored to [MCPP](https://github.com/mcpp-community/mcpp) projects. Its goal is to replace **CLion** for everyday C++ development with MCPP.

Open a folder containing `mcpp.toml` to navigate modules, manage dependencies, build programs and debug them in the IDE. Existing CMake projects can keep using CMake. If both manifests are present, choose the build system on the first build.

[Download MCPP Edition](https://github.com/simewei/openidea-mcpp/releases/latest) · [User guide](docs/en/guide/quickstart.mdx) · [Change log (Chinese)](MCPP_CHANGELOG.md) · [CI](https://github.com/simewei/openidea-mcpp/actions/workflows/mcpp.yml)

## Moving from CLion

| Task                                    | In MCPP Edition                                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Create an application or module library | Choose MCPP in New Project. The wizard checks for MCPP and a C++ compiler.                                           |
| Find modules and references             | Open Modules in the MCPP tool window to jump to interfaces, implementations and references.                          |
| Add imports and rename modules          | Press `Alt+Enter` (`⌥↵` on macOS) to add a missing import. Use `Shift+F6` to preview a module rename.                |
| Manage dependencies                     | Add packages from Libraries. Open the project view to inspect package and module graphs and compilation times.       |
| Run and debug                           | Select a program in the toolbar and debug it locally with LLDB. Run individual `UTest` cases from the editor gutter. |

## Installation

The [releases page](https://github.com/simewei/openidea-mcpp/releases) lists installers for **macOS on Apple silicon** and **Windows x64**. Both include the `mcpp-ide` project service and the `mcppls` language server. MCPP projects require **MCPP 2026.12.20.2 or later**. The New Project wizard helps you install MCPP and a compiler. Local debugging requires `lldb-dap`.

## Upstream and license

Thanks to the [OpenIDEA](https://github.com/l0ng-ai/openidea) community for the editor, tool windows, Git, terminal and remote development support. This fork maintains the MCPP integration and publishes its own installers. See the [upstream project](https://github.com/l0ng-ai/openidea#readme) for the general-purpose edition.

[Apache 2.0](LICENSE). Bundled third-party assets are listed in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).

<sub>Not affiliated with JetBrains. IntelliJ IDEA is a trademark of JetBrains s.r.o.</sub>
