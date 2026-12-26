**OpenIDEA MCPP Edition 2026.12.27-1** 补齐 Windows ARM64 与 Linux x86_64/ARM64 全平台发布及签名更新，并升级了 MCPP 多职责工作台与跨成员编辑体验。使用前请在工程所在主机运行 `mcpp --version`，确认已安装 **MCPP 2026.12.20.2 或更高版本**。

## 全平台发布与更新

- 新增 **Windows ARM64**、**Linux x86_64** 与 **Linux ARM64** 正式安装包，并与 macOS ARM64、Windows x64 一同纳入签名更新清单 `latest.json`。
- Linux 独立解压的 `.tar.gz` 目录支持在应用内自动验签并原地升级。
- 通过 `xlings` 安装的实例会自动关闭应用内自更新，由 `xlings` 统一管理版本与卸载。

## MCPP 工作台与编辑体验

- 深度集成 MCPP 多职责工作台界面与成员构建配置，统一工具窗口风格，并为 `mcpp.toml` 与 `build.mcpp` 新增专属文件图标。
- 支持 MCPP 跨成员引用、分区导入和重命名，并按工作区成员同步终端构建结果与模块、运行目标列表。
- 对齐新建项目页的 MCPP 环境检查界面，支持多工具链换行显示，并同步多语言词条。

## 安装

- **Windows x64**：下载并运行 `OpenIDEA-MCPP-2026.12.27-1-windows-x64-setup.exe`。安装程序未做 Authenticode 签名。
- **Windows ARM64**：下载并运行 `OpenIDEA-MCPP-2026.12.27-1-windows-arm64-setup.exe`。安装程序未做 Authenticode 签名。
- **macOS Apple Silicon**：下载 `OpenIDEA-MCPP-2026.12.27-1-macos-aarch64.dmg`，打开后将应用拖入“应用程序”。应用采用本地签名，未经 Apple 公证。
- **Linux x86_64 / ARM64**：下载 `OpenIDEA-MCPP-2026.12.27-1-linux-x86_64.tar.gz` 或 `OpenIDEA-MCPP-2026.12.27-1-linux-aarch64.tar.gz`，解压后运行 `openidea-mcpp/openidea`。

全部安装包均内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`。MCPP 命令行工具和 C++ 编译器需单独安装，本机调试需要 `lldb-dap`。

[安装与使用说明](https://github.com/simewei/openidea-mcpp/blob/mcpp-v2026.12.27-1/MCPP.md) · [改造记录](https://github.com/simewei/openidea-mcpp/blob/mcpp-v2026.12.27-1/MCPP_CHANGELOG.md)
