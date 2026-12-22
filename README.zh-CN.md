<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src-tauri/icons/source/openidea-wordmark-mcpp-dark.svg">
    <img src="src-tauri/icons/source/openidea-wordmark-mcpp.svg" alt="OpenIDEA MCPP Edition" height="88">
  </picture>
</h1>

<a href="README.md">English</a> · 简体中文 · <a href="README.tr.md">Türkçe</a> · <a href="README.ru.md">Русский</a> · <a href="README.ja.md">日本語</a> · <a href="README.ar.md">العربية</a>

**OpenIDEA MCPP Edition** 基于 [OpenIDEA](https://github.com/l0ng-ai/openidea) 二次开发，针对 [MCPP](https://github.com/mcpp-community/mcpp) 工程做了专门适配，目标是在日常 C++ 开发中替代 **CLion**。

打开包含 `mcpp.toml` 的目录，就能在 IDE 里查看模块、管理依赖、构建程序和调试。已有的 CMake 工程可以继续用 CMake。如果同一个目录里有两种工程文件，首次构建时可以选择用哪一种。

[下载 MCPP 版](https://github.com/simewei/openidea-mcpp/releases/latest) · [使用说明](MCPP.md) · [改造记录](MCPP_CHANGELOG.md) · [CI](https://github.com/simewei/openidea-mcpp/actions/workflows/mcpp.yml)

## 从 CLion 切换过来

| 想做的事         | 在 MCPP 版中怎么做                                                              |
| ---------------- | ------------------------------------------------------------------------------- |
| 新建应用或模块库 | 在“新建项目”中选择 MCPP。向导会检查本机的 MCPP 和 C++ 编译器。                  |
| 查找模块和引用   | 在左侧 MCPP 窗口打开“模块”，从模块名跳到接口、实现或引用位置。                  |
| 补导入、改模块名 | 用 `Alt+Enter`（macOS 为 `⌥↵`）补上缺失的导入。用 `Shift+F6` 预览并重命名模块。 |
| 管理依赖         | 在“库”中查找和添加包，在“项目”中查看包依赖图、模块依赖图和编译耗时。            |
| 运行和调试       | 在工具栏选择程序，用 LLDB 调试本机进程。也可以从代码行旁运行单条 `UTest` 用例。 |

## 安装

[发布页](https://github.com/simewei/openidea-mcpp/releases)提供 **macOS（Apple 芯片）** 和 **Windows x64** 安装包。两者都内置工程服务 `mcpp-ide` 和语言服务 `mcppls`。MCPP 工程要求 **MCPP 2026.12.20.2 或更高版本**。新建工程时，可按向导安装 MCPP 和编译器。本机调试需要 `lldb-dap`。

## 上游与许可

感谢 [OpenIDEA](https://github.com/l0ng-ai/openidea) 社区提供编辑器、工具窗口、Git、终端和远程开发等基础功能。本仓库独立维护 MCPP 适配和安装包。通用版的功能和发布说明见[上游项目](https://github.com/l0ng-ai/openidea#readme)。

[Apache 2.0](LICENSE)。随附的第三方资源列在 [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) 中。

<sub>与 JetBrains 无关联。IntelliJ IDEA 是 JetBrains s.r.o. 的商标。</sub>
