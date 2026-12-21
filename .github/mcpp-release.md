**OpenIDEA MCPP Edition** 提供 MCPP 工程管理、C++ 模块导航、构建、运行和 LLDB 调试。详见[项目介绍](https://github.com/simewei/openidea-mcpp/blob/main/README.zh-CN.md)和[使用说明](https://github.com/simewei/openidea-mcpp/blob/main/MCPP.md)。

## 内存与资源释放

- 终端刷新时复用已有的行和文字节点，减少持续输出时的内存分配。关闭终端会话后，清除待处理的输出和搜索回调。
- 编辑器最多保留 8 个隐藏视图，隐藏满 60 秒后释放。切回文件时保留未保存的内容、选区和滚动位置。
- 关闭搜索或引用查询后，清理结果和编辑器引用。关闭文件时一并清理关联的缓存。

在 macOS 上同时打开 3 个工程观察了 2 小时 50 分钟。操作后仍可能出现内存占用较高的情况，详见[实机记录](https://github.com/simewei/openidea-mcpp/blob/mcpp-v0.1.65/MCPP_CHANGELOG.md#webcontent-memory)。

## 桌面图标与文档

- 启动页、欢迎页和“关于”窗口使用新的 M++ 图标及完整产品名。“关于”窗口可直接打开本项目的 GitHub 主页。
- 更新中英文安装和使用说明，补充 MCPP 工程配置、C++ 模块导航和调试步骤。

## 安装

- **Windows x64** 下载 `OpenIDEA-MCPP-0.1.65-windows-x64-setup.exe` 安装程序。此版本未做 Authenticode 签名。
- **macOS Apple Silicon** 下载 `OpenIDEA-MCPP-0.1.65-macos-aarch64.dmg`，打开后将应用拖入“应用程序”。此版本采用本地签名，未经 Apple 公证。

两个安装包均内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`。MCPP 命令行工具和编译器可按新建项目窗口的引导安装。调试需要 `lldb-dap`。启动后可在设置中搜索“语言服务器”检查工具路径。

本版独立保存配置，不接收上游 OpenIDEA 的自动更新。
