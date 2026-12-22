**OpenIDEA MCPP Edition 0.1.66** 要求 **MCPP 2026.12.20.2 或更高版本**。升级前，请在工程所在的主机运行 `mcpp --version` 查看版本。

## MCPP 版本检查

- 新建项目时，向导会显示当前版本和最低要求。请将 PATH 中的 `mcpp` 升级后点击“重新检查”。
- 已有工程可以在“设置 → 语言和框架 → 语言服务器 → MCPP”指定可执行文件。查库、更新依赖、构建和运行前，OpenIDEA 会先检查版本，避免旧版因 xlings 启动失败而返回空列表或报错 `127`。
- C++ 语言服务使用检查过的 MCPP 路径。普通文件编辑和 CMake 工程可独立使用。

## 首次打开工程与清理

- 首次打开 C++ 文件时，编辑器会先离线读取编译配置。需要下载工具链或依赖时，点击“下载并继续”即可授权本次下载。完成后，编辑器会重新识别当前成员的模块。
- 在“构建”菜单中选择“清理 MCPP 构建产物”，或运行 `MCPP · clean`，可删除所选成员的整个 `target/` 目录。其他成员和全局缓存会保留。

## 安装

- **Windows x64** 下载并运行 `OpenIDEA-MCPP-0.1.66-windows-x64-setup.exe`。安装程序未做 Authenticode 签名。
- **macOS Apple Silicon** 下载 `OpenIDEA-MCPP-0.1.66-macos-aarch64.dmg`，打开后将应用拖入“应用程序”。应用采用本地签名，未经 Apple 公证。

两个安装包均内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`。MCPP 命令行工具和 C++ 编译器需单独安装。本机调试需要 `lldb-dap`。

[安装与使用说明](https://github.com/simewei/openidea-mcpp/blob/mcpp-v0.1.66/MCPP.md) · [改造记录](https://github.com/simewei/openidea-mcpp/blob/mcpp-v0.1.66/MCPP_CHANGELOG.md#mcpp-version)
