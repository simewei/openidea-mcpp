面向 C++ 和 MCPP 工程的桌面版，支持多程序运行、LLDB 调试、模块与命名空间高亮、清单编辑、库管理、模块依赖图和包依赖图。

- **Windows x64** 下载 `windows-x64-setup.exe` 安装程序。此版本未做 Authenticode 签名。
- **macOS Apple Silicon** 下载 `macos-aarch64.dmg`，打开后将应用拖入“应用程序”。此版本采用本地签名，未经 Apple 公证。

两个安装包均内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`。请另行安装 MCPP 和工程所需的 C++ 工具链。调试需要 `lldb-dap`。启动后可在设置中搜索“语言服务器”检查工具路径。

本版独立保存配置，不接收上游 OpenIDEA 的自动更新。
