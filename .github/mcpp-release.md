**OpenIDEA MCPP Edition 2026.12.26-1** 起改为采用 `YYYY.M.D-x` 日期版本号，并支持应用内检测 GitHub 版本更新与签名升级。升级前，请在工程所在的主机运行 `mcpp --version` 确认已安装 **MCPP 2026.12.20.2 或更高版本**。

## 应用内版本更新

- 从 `2026.12.26-1` 开始，应用会在启动时和每 4 小时检查 `simewei/openidea-mcpp` 的最新版本，也可以在“帮助 → 检查更新…”或“设置 → 更新”手动触发。
- 下载完成后自动校验签名并原地覆盖安装，安装后可直接重启进入新版本。旧版（`0.1.66` 及之前）需手动覆盖安装一次本版本，后续即可在应用内升级。

## 大型工作区、内存与语言支持

- 按根清单显式路径识别多层嵌套的 MCPP 工作区成员，按需加载用例程序，空闲的工程服务会在 60 秒后自动释放。
- 减少 macOS 编辑和折叠代码时积累的 WebKit 图形内存，并更新了 MCPP 专属应用图标与文档字标。
- 支持打开 Go 工程并提供默认关闭的 `gopls` 开关；跟进上游的 C++ 生成与调试、文件保存和工程信任修复。

## 安装

- **Windows x64** 下载并运行 `OpenIDEA-MCPP-2026.12.26-1-windows-x64-setup.exe`。安装程序未做 Authenticode 签名。
- **macOS Apple Silicon** 下载 `OpenIDEA-MCPP-2026.12.26-1-macos-aarch64.dmg`，打开后将应用拖入“应用程序”。应用采用本地签名，未经 Apple 公证。

两个安装包均内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`。MCPP 命令行工具和 C++ 编译器需单独安装。本机调试需要 `lldb-dap`。

[安装与使用说明](https://github.com/simewei/openidea-mcpp/blob/mcpp-v2026.12.26-1/MCPP.md) · [改造记录](https://github.com/simewei/openidea-mcpp/blob/mcpp-v2026.12.26-1/MCPP_CHANGELOG.md#mcpp-calver)
