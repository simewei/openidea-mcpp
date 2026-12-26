# OpenIDEA MCPP Edition 改造记录

从分叉起点 `0fb62e04e` 开始，按发生顺序记录本仓库对 OpenIDEA 的改造。日常操作和构建命令见[本地开发说明](MCPP.md)。

## 上游提交指针

- **上游仓库**：[l0ng-ai/openidea](https://github.com/l0ng-ai/openidea)
- **分叉起点**：`0fb62e04e`
- **最近整段合入**：`71464ce92`（上游 `0.1.62`，本仓合并提交 `c1351ab2a`）
- **最近审阅挑选**：`9560a46d9`（本仓提交 `148665876`，见 [063–076](#upstream-dec26)；下次跟进上游从 `9560a46d9` 往后比对）

| 日期       | 编号    | 改造内容                                              | 代码位置                             |
| ---------- | ------- | ----------------------------------------------------- | ------------------------------------ |
| 2026-12-20 | 001–013 | [精简桌面版，接入 MCPP 工程与 C++ 语言服务](#edition) | 本地提交 `6cf9ea3aa`                 |
| 2026-12-20 | 014–015 | [默认关闭拼写检查，补齐模块语法高亮](#modules)        | 本地提交 `12501b8c0`                 |
| 2026-12-20 | 016     | [让函数调用里的命名空间也有颜色](#qualifiers)         | 同一提交 `12501b8c0`                 |
| 2026-12-20 | 017–020 | [按主题解析颜色，统一预览、搜索和配色交换](#themes)   | 同一提交 `12501b8c0`                 |
| 2026-12-20 | 021–026 | [多程序运行、语义配色和清单编辑](#targets)            | 本地提交 `b17bd009a`                 |
| 2026-12-20 | 027–029 | [LLDB 断点与 MCPP 依赖管理](#debug-dependencies)      | 接续 `b17bd009a`，按文件历史追溯     |
| 2026-12-20 | 030–033 | [MCPP 工具窗口与模块导航](#mcpp-panel)                | 接续 027–029，按文件历史追溯         |
| 2026-12-20 | 034     | [模块依赖图与包依赖图](#mcpp-graph)                   | 接续 032，按文件历史追溯             |
| 2026-12-21 | 035–036 | [分开绘制命名模块与包的直接依赖](#direct-graphs)      | 接续 034，按文件历史追溯             |
| 2026-12-21 | 037–039 | [双平台构建和发布](#mcpp-release)                     | 接续 036，按文件历史追溯             |
| 2026-12-21 | 040–041 | [构建脚本高亮和诊断](#build-script)                   | 接续 012、019 和 025，按文件历史追溯 |
| 2026-12-21 | 042     | [MCPP 单条用例](#mcpp-cases)                          | 接续 026，按文件历史追溯             |
| 2026-12-21 | 043     | [补上缺少的 C++ 模块导入](#mcpp-imports)              | 接续 030–033，按文件历史追溯         |
| 2026-12-21 | 044     | [MCPP 编译错误定位](#mcpp-build-hints)                | 按文件历史追溯                       |
| 2026-12-21 | 045     | [重命名 C++ 模块](#mcpp-rename)                       | 接续 043，按文件历史追溯             |
| 2026-12-21 | 046     | [查看编译耗时](#mcpp-times)                           | 按文件历史追溯                       |
| 2026-12-21 | 047     | [首次使用引导](#mcpp-guide)                           | 按文件历史追溯                       |
| 2026-12-21 | 048     | [构建后刷新模块](#mcpp-refresh)                       | 接续 043、046，按文件历史追溯        |
| 2026-12-21 | 049     | [引导安装 MCPP 和编译器](#mcpp-install)               | 接续 047，按文件历史追溯             |
| 2026-12-21 | 050–052 | [终端绘制与编辑器、搜索资源释放](#webcontent-memory)  | 按文件历史追溯                       |
| 2026-12-21 | 053     | [MCPP 版桌面图标和横版标志](#mcpp-logo)               | 按文件历史追溯                       |
| 2026-12-21 | 054–055 | [MCPP 版项目介绍与桌面界面](#mcpp-identity)           | 接续 053，按文件历史追溯             |
| 2026-12-21 | 056–058 | [首次打开工程时识别 MCPP 模块](#mcpp-module-startup)  | 接续 048、049，按文件历史追溯        |
| 2026-12-22 | 059     | [清理所选 MCPP 成员的构建产物](#mcpp-clean)           | 接续 046、048，按文件历史追溯        |
| 2026-12-22 | 060     | [要求 MCPP 2026.12.20.2 或更高版本](#mcpp-version)    | 接续 049、056–059，按文件历史追溯    |
| 2026-12-22 | 061–062 | [打开 Go 工程并按需启用 gopls](#go-projects)          | 按文件历史追溯                       |
| 2026-12-26 | 063–076 | [跟进上游的编辑、调试和工程保护改动](#upstream-dec26) | 上游 `71464ce92` 至 `9560a46d9`      |
| 2026-12-26 | 077     | [减少编辑区的图形内存](#webkit-scroll-layer)          | 接续 050–052，按文件历史追溯         |
| 2026-12-26 | 078–081 | [大型工作区和按需用例](#mcpp-members)                 | 接续 021–023、042、059               |
| 2026-12-26 | 082     | [接入 GitHub 应用内检测更新与升级](#mcpp-updater)     | 接续 037–039，按文件历史追溯         |
| 2026-12-26 | 083     | [改用 YYYY.M.D-x 日期版本号](#mcpp-calver)            | 接续 082，按文件历史追溯             |
| 2026-12-26 | 084–086 | [同步终端构建与工作区共享结果](#mcpp-build-sync)      | 接续 042、046、059、078–081          |
| 2026-12-26 | 087–090 | [成员配置与共享依赖](#mcpp-member-profiles)           | 接续 059、060、084–086               |
| 2026-12-26 | 091–092 | [按职责拆分 MCPP 工作台界面](#mcpp-deep-ui)           | 接续 030–036、046、087–090           |
| 2026-12-26 | 093–097 | [跨成员引用、导入和改名](#mcpp-workspace-symbols)     | 接续 043、045、078、084–086          |
| 2026-12-26 | 098     | [修复未选成员时的 MCPP 成员选择器](#mcpp-member-pick) | 接续 091–092                         |
| 2026-12-26 | 099     | [统一顶栏 MCPP 构建配置下拉样式](#mcpp-title-profile) | 接续 087                             |

编号对应一次可以独立说明的行为变化。同一笔提交可以包含多条记录。首次整理前的改动按提交和当时的验证结果归组，未单独提交的中间版本没有独立的 Git 快照。

<a id="edition"></a>

## 2026-12-20　精简桌面版，接入 MCPP 工程与 C++ 语言服务

初版围绕一个使用场景展开。开发者新建一个 MCPP 应用，打开模块文件，添加依赖，然后从编辑器运行程序。OpenIDEA 管理窗口、文件、工程信任和进程。MCPP 工具链创建项目并编译，`mcpp-ide` 提供工程操作，`mcppls` 提供代码分析。

### 001　缩小默认工作台

通用版启动时会注册大量与 C++ 开发无关的功能。默认桌面版移出数据库、Notebook、移动预览、Python 专用工具等 21 个前端注册项，同时加入 MCPP。项目树、菜单、运行配置、文件模板和设置页同步收窄。保留 Git、终端、原生调试、插件、Agent、SSH 和远程开发。

入口见[功能注册表](src/features/index.ts)、[项目树](src/features/project-tree/projectTypes.ts)、[模板列表](src/features/templates/files/store.ts)和[设置页](src/features/settings/pages/languages.tsx)。

### 002　让默认编译范围与工作台一致

仅隐藏菜单仍会编译相关后端。将数据库、Notebook、Android、Android Preview、Flutter 及相应驱动或辅助程序移出默认桌面依赖。宿主同步调整命令注册、项目启动与关闭、插件接口和远程调用。缺少数据库能力时，插件调用会得到明确的不可用提示。

保留 Cargo 的 `full` 特性，用于生成完整共享接口。`pnpm gen:bindings` 显式启用它，日常启动精简版不会覆盖完整的 `src/bindings.ts`。入口见[宿主依赖](crates/ide-host/Cargo.toml)、[桌面命令](src-tauri/src/commands/mod.rs)、[插件接口](crates/ide-plugin/src/runtime.rs)和[生成命令](package.json)。

### 003　区分主语言与辅助文件

桌面端通过 `load_cpp` 加载 C、C++、Objective-C、Objective-C++ 和 CMake。工程里的 Python、Lua、Shell、TOML 等文件仍可编辑，内置辅助语言定义不自动附带各自的语言服务、调试器和格式化器。用户自定义语言定义仍然可以加载。Xcode 路径继续供 C 系开发工具使用。

入口见[桌面初始化](src-tauri/src/state.rs)、[语言注册表](crates/ide-language/src/registry.rs)、[语法包](crates/ide-language/Cargo.toml)和[Xcode 设置](src/features/settings/languages/XcodePage.tsx)。

### 004　使用官方模板新建工程

新建向导默认进入 MCPP，另有 CMake 和空目录。选“应用”或“模块库”后，宿主在目标目录的上一级执行 `mcpp new <名称> --template bin|lib --vcs none`。向导检查包名与模板类型，项目文件由本机 MCPP 生成。

入口见[生成器目录](crates/ide-scaffold/src/catalog.rs)、[MCPP 模板](generators/mcpp.toml)、[创建逻辑](crates/ide-scaffold/src/engine.rs)和[新建窗口](src/features/app/NewProject.tsx)。

### 005　明确混合工程由谁构建

同一目录出现两份清单时，自动探测可能启动错误的构建系统。项目树可通过 `build.mcpp` 提示工程类型，实际 MCPP 操作要求存在 `mcpp.toml`。

| 目录中的清单          | 点击构建或运行时的行为                                                 |
| --------------------- | ---------------------------------------------------------------------- |
| 只有 `mcpp.toml`      | 使用 MCPP                                                              |
| 只有 `CMakeLists.txt` | 沿用 CMake                                                             |
| 两者都有，尚未选择    | 提示选择，取消后不执行该目录的构建                                     |
| 两者都有，已选择      | 读取该目录的 `.openidea/build-system.local`，按 `mcpp` 或 `cmake` 执行 |

“选择构建系统…”可修改决定。切换后宿主清除该成员的旧会话，刷新运行配置，重新识别已打开文件并调整语言服务。其他成员的选择和用户自建配置保留。

入口见[工程归属](crates/ide-core/src/project_roots.rs)、[选择窗口](src/features/run/buildSystem.ts)和[选择写入](crates/ide-host/src/ops/mcpp.rs)。

### 006　让工具栏、行旁和右键指向正确的成员

工作区根目录和 `src/` 下可能各有一份清单。探测器为成员生成 `run`、`build`、`test` 配置。工具栏使用所选成员，行旁与右键按当前文件寻找最近的工程，遇到更近的独立 CMake 工程则交回 CMake。这样含有 `import std;` 的源文件会使用工程工具链，避免按单个 C++17 文件编译。保留 Make、Just 和外部命令的适用入口。

入口见[配置探测](crates/ide-run/src/detect.rs)、[成员匹配](src/features/run/mcpp.ts)、[行旁运行](src/features/run/producers.ts)和[配置筛选](src/features/run/store.ts)。

### 007　管理工程服务和项目权限

宿主按工程目录启动并复用 `mcpp-ide serve`。初始化检查协议和版本，工具路径变化时重新连接。宿主先订阅事件，再提交作业，按 `jobId` 区分并发输出。取消操作会通知服务，事件丢失会提示用户核对工程。撤销信任时停止工程服务，限制模式下不能构建或添加依赖。

入口见[工程会话](crates/ide-host/src/ops/mcpp.rs)、[项目生命周期](crates/ide-host/src/project.rs)和[信任变更](crates/ide-host/src/trust.rs)。

### 008　把构建结果送回 IDE

“构建项目”将 MCPP 作业的输出、进度和诊断送入现有构建窗口，合并重复诊断。找不到 `mcpp-ide` 时，普通构建可调用 `mcpp build`。清理、重新构建和打包是独立操作，当前需在终端执行。

入口见[构建计划](crates/ide-build/src/compile/mod.rs)、[宿主构建](crates/ide-host/src/ops/build.rs)和[工具栏操作](src/features/build/index.ts)。

### 009　运行程序和整组用例

对简单的 `mcpp run`，1.6 系列工程服务提供可执行文件、参数、工作目录和环境。宿主管理标准输入和停止操作。兼容的 0.2.0 服务、缺少工程服务或复杂命令参数走 CLI 路径。成员的用例入口执行整组 `mcpp test`，暂未提供逐条选择用例的界面。

入口见[启动准备](crates/ide-host/src/ops/mcpp.rs)、[运行进程](crates/ide-host/src/ops/run.rs)和[运行配置](src/features/run/configs.ts)。

### 010　接入原生调试

调试配置从 MCPP 获取启动信息，再交给 `lldb-dap`。宿主检查目标是本机可执行文件，传递程序参数、工作目录和环境，避免依赖固定产物路径。启动配置已接通，断点命中仍待验证。

入口见[调试配置](src/features/debugger/launch.ts)、[宿主调试](crates/ide-host/src/ops/debug.rs)和[断点用例](crates/ide-host/tests/mcpp.rs)。

### 011　搜索并添加 MCPP 库

通过“添加 MCPP 库…”选择工程成员、库和版本，确认目标清单。宿主发现 `mcpp.toml` 有未保存的编辑时会阻止写入。添加成功后刷新运行配置。多成员工程仅列出已选择 MCPP 的可用成员。

入口见[添加依赖界面](src/features/mcpp/index.ts)和[查库与写入](crates/ide-host/src/ops/mcpp.rs)。

### 012　按工程选择语言服务并提供模块导航

MCPP 成员优先使用 `mcppls serve`，由它管理配套 clangd，避免同一文件收到两套结果。普通 C++ 工程沿用 clangd，带 `buildServer.json` 的 Xcode 工程使用 SourceKit。MCPP 工程内的共享 `.h` 文件按 C++ 处理，保留用户指定的文件类型。未实现函数检查也识别 `mcppls`。

IDE 读取 S3 状态，显示工程来源、语言标准和目标平台。“C++ 模块关系”按列表展示接口、实现和导入位置，可搜索并跳转。此功能需要支持 S3 的服务。

入口见[C++ 定义](languages/cpp.toml)、[语言服务路由](crates/ide-lsp/src/lib.rs)、[S3 数据](crates/ide-lsp/src/mcpp.rs)、[模块导航](src/features/mcpp/moduleGraph.ts)和[函数检查](src/editor/lsp/semantic/cpp/unimplemented.ts)。

### 013　提供可运行的 macOS 预览版

工具页集中展示 C++ 编译器、语言服务、调试器和 MCPP 工具。Apple Silicon 预览包内置 `mcpp-ide 1.6.0` 和 `mcppls 0.25.0`，启动脚本解析服务文件的实际路径。本机仍需提供 MCPP、LLVM 和项目依赖。预览包使用独立应用标识，关闭上游自动更新，未做发布签名和公证。

入口见[工具发现](crates/ide-tools/src/lib.rs)、[工具设置](src/features/tools/LanguageServersPage.tsx)和[打包脚本](scripts/mcpp-macos.ts)。

### 首轮改造的实测结果

提交 `6cf9ea3aa` 涉及 169 个文件，新增 3,935 行，删除 2,476 行。精简主要体现在默认加载和编译范围，仓库仍保留可选模块源码。

| 统计对象                         | 改造前 | 首轮默认桌面版 |
| -------------------------------- | -----: | -------------: |
| 内置工程生成器                   |     50 |              3 |
| 默认加载的内置语言定义           |    109 |             29 |
| Tree-sitter 语法包               |     39 |             16 |
| 桌面功能直接注册项               |     62 |             42 |
| 桌面依赖的内部 Rust 包           |     53 |             48 |
| macOS 构建依赖，按包名与版本去重 |    873 |            815 |

- 24 个前端用例文件中，848 项通过，9 项跳过。默认桌面编译、完整接口生成、前端构建及 Safari 兼容检查通过。
- [宿主集成用例](crates/ide-host/tests/mcpp.rs)验证了双清单切换、用户配置保留、中文和空格路径、程序参数与添加 `mcpplibs.cmdline`。预览版新建并运行 `cpp_ui_demo`，输出 `Hello from cpp_ui_demo!`，退出码为 0。
- [语言服务用例](crates/ide-lsp/tests/integration/mock_server.rs)覆盖成员切换与 Xcode 选择。另用实际 `mcppls` 检查了模块定义、引用、悬停和 S3 状态。
- 宿主调试用例在 macOS 调试授权环节受阻，日志显示 `lldb-dap` 在启动期间退出。后续需在具备调试授权的机器上确认断点和局部变量。Windows、Linux 实机运行尚未验证。

<a id="modules"></a>

## 2026-12-20　默认关闭拼写检查，补齐模块语法高亮

### 014　减少拼写提示

工程名、模块名和自定义标识符容易触发大量拼写提示。将内置检查 `builtin:spelling` 默认设为关闭，编辑器、问题列表和设置页读取同一默认值。旧配置中明确保存的开关仍生效，仅改过严重级别的配置默认关闭。

可在“设置 → 编辑器 → 检查 → 校对 → 拼写错误”手动开启。实测开启后已打开的文件会重新检查，关闭后提示清除。C++ 语言诊断仍会标出 `std::printfln` 这样的错误调用。

入口见[检查定义](src/platform/inspections.ts)、[编辑器检查](src/editor/lsp/spelling.ts)和[设置页操作用例](e2e/inspectionsLayout.spec.ts)。

### 015　识别模块声明、导入和分区

旧版能识别 `export module score;` 和 `import std;` 的关键字，但主题把模块名画成正文色。第一步用语法树区分模块关键字、名称、分区和头文件，给关键字加粗，并防止服务返回的命名空间标记盖住模块名。此时函数调用中的 `std` 仍沿用普通命名空间色，见 016。

桌面端增加 `.mpp` 识别，浏览器内存后端也为 C++ 源码和模块文件加载正确模式。实机打开 `.cpp`、`.cppm`、`.ixx`、`.mpp` 均进入 C++ 模式。用例还检查了注释与字符串中的同名文本。

入口见[语法标记](src/editor/core/cm/languages.ts)、[关键字样式](src/editor/core/cm/highlight.ts)、[浏览器文件识别](src/editor/core/backend.ts)和[语法用例](src/editor/core/cm/languages.test.ts)。

<a id="qualifiers"></a>

## 2026-12-20　让函数调用里的命名空间也有颜色

### 016　统一声明和使用位置的颜色

用户反馈 `std::println` 中的 `std` 仍与正文同色。实测语法解析器和 `mcppls` 都正确识别了命名空间，问题出在 IDE 的配色。调整为模块名和命名空间共用语义类别，并补齐命名空间声明与别名的语法标记。该阶段借用了主题的常量颜色，后续由 017 的规则接管。

亮色、暗色和 Catppuccin Macchiato 下验证了 `import std;`、`std::vector`、`std::println` 和 `app::math::add`。语言服务启动前后颜色一致。该轮 236 项通过。

入口见[语法分类](src/editor/core/cm/languages.ts)、[C++ 语义标记](src/editor/lsp/semantic/cpp/index.ts)和[语言服务配色](src/editor/lsp/theme.ts)。

<a id="themes"></a>

## 2026-12-20　按主题解析颜色，统一预览、搜索和配色交换

### 017　优先使用主题声明的颜色

统一取常量色会遮住主题作者设置的命名空间色。现在先读用户的 C/C++ 覆盖和通用包引用设置。主题提供的颜色按下表选择，明确指定与正文同色也会保留。

| 顺序 | 颜色来源              | 生效条件                                                                     |
| ---: | --------------------- | ---------------------------------------------------------------------------- |
|    1 | `--syn-cpp-namespace` | 主题专门为 C++ 指定颜色                                                      |
|    2 | `--syn-namespace`     | 主题提供通用命名空间色                                                       |
|    3 | `--syn-type`          | 主题提供类型色，且与正文色不同                                               |
|    4 | 内置方案的 C++ 默认色 | 以上均未提供可用颜色，Islands 与高对比度使用内置符号色，Solarized 使用类型色 |

例如，本机 Catppuccin Macchiato 插件提供了类型色。最终 `std` 和 `app::math` 使用浅黄色 `#eed49f`，`println` 使用蓝色 `#8aadf4`，数字使用桃色 `#f5a97f`。这些值是观察结果，切换主题时重新取色。第三方主题文件和 `mcppls` 保持原样。

入口见[主题解析](src/platform/themes.ts)、[插件主题应用](src/features/plugins/themeRuntime.ts)、[配色方案](src/platform/colorScheme.ts)和[内置颜色](src/styles/tokens.css)。

### 018　让用户能直接调整命名空间颜色

设置页显示“编辑器 → 配色方案 → C/C++ → 标识符 → 命名空间和模块名”。点击预览中的 `demo` 或 `std` 会选中同一个设置项。保留原来的配置键 `cpp.packageReference`，已有自定义颜色继续生效。用户可以独立选择编辑器配色，也可以跟随界面主题。

入口见[设置预览](src/features/settings/pages/editor/ColorSchemeBody.tsx)和[交互用例](src/features/settings/__tests__/colorScheme.test.tsx)。

### 019　让搜索结果和代码预览沿用 C++ 配色

搜索和文档预览使用独立的着色路径。为 `.cppm`、`.ixx`、`.mpp` 和 `build.mcpp` 补充语言识别，将 C++ 命名空间标记为 `tok-cpp-namespace`，与正文使用相同的 C++ 颜色设置。其他语言保留原有规则。

入口见[预览着色](src/editor/lsp/markdown.ts)、[只读样式](src/styles/global.css)和[搜索结果用例](src/editor/lineTokens.test.ts)。

### 020　保留导入和导出时的语言配色

直接导入 `.icls` 时，将 CLion 的 `OC.*` 关键字、类型、函数、变量、参数、宏等常用属性映射到 C/C++ 设置，避免影响其他语言。导出时保留独立的命名空间颜色。导入 IntelliJ 主题插件时也识别 OpenIDEA 的通用和 C++ 命名空间键。主题模板和[主题开发说明](plugins/themes.md)同步列出新增的颜色键。

入口见[方案读写](src/platform/icls.ts)、[插件格式转换](src/features/plugins/intellijTheme.ts)和[导入导出用例](src/platform/icls.test.ts)。

**本轮验证**覆盖 19 个相关文件，456 项通过，9 项跳过。前端构建、Safari 兼容检查和 macOS 预览打包通过。同一份 `names.cppm` 在 Catppuccin Macchiato、Islands Light、Islands Dark、高对比度、Solarized Light 和 Solarized Dark 下分别检查。另核对了当前主题下 `mcppls` 启动前后的颜色。验证范围限于这些主题和已映射的属性。

<a id="targets"></a>

## 2026-12-20　多程序运行、语义配色和清单编辑

### 021　从成员定位到具体程序

接续 006 和 009。实测一个名为 `game` 的工程在构建数据库中只有一组可执行目标，实际产物却是 `gateway` 和 `player`。工程服务的 `source/entries` 能判断文件是否含有入口，无法直接给出两个程序名。探测器复用现有 TOML 解析器，从 `[targets.<名称>]` 的 `kind = "bin"` 和 `main` 建立对应关系。常规单程序保留 `src/main.cpp`，纯库保留构建和整组用例。双清单尚未选择时不生成可执行目标。

对由 `build.mcpp` 产生的额外程序，读取同一成员最近成功的本机开发构建记录。忽略过期的清单、失败结果、其他配置和无效产物。只提取程序名，实际运行时由 MCPP 重新构建并返回启动命令。没有入口路径时仅供工具栏选择。

入口见[目标探测](crates/ide-run/src/detect/mcpp.rs)、[成员发现](crates/ide-run/src/detect.rs)和[配置合并](crates/ide-host/src/ops/run.rs)。独立检查覆盖了显式入口、内联表、纯库、失效配置、动态产物和嵌套成员。

### 022　让运行、调试和文件选择共用目标

首次打开多程序工程时默认选择“当前文件”。工具栏、右键和行旁按入口绝对路径匹配，多个程序共用同一入口时列出候选。工具栏显式选定的配置可以继续使用。清单保存、源文件增删和构建完成后刷新，已选程序被移除时回到“当前文件”。普通模块文件不再借用其他源文件的运行入口。`.mpp` 补齐文件图标和运行识别。

入口见[文件匹配](src/features/run/mcpp.ts)、[当前文件操作](src/features/run/producers.ts)、[工具栏](src/features/run/RunWidget.tsx)、[行旁菜单](src/features/run/runGutter.ts)和[选择状态](src/features/run/store.ts)。已核对[调试参数](src/features/debugger/__tests__/launch.test.ts)，LLDB 断点命中仍需按 010 单独验证。

### 023　从源文件运行指定用例程序

接续 009。受信任成员通过 `mcpp-ide/test/list` 取得程序与文件清单。发现服务不可用时保留整组入口，单个源文件不自动改跑整组。实测 CLI 的普通筛选会让 `network` 同时匹配 `network_extra`。具名程序改用带 `test` 参数的启动作业，核对返回的程序名再运行。旧服务或工程服务缺失时，已知名称的配置可通过 CLI 的 `--print-launch` 获取启动信息。程序内部的单条 mtest 用例尚未拆分。

入口见[工程服务](crates/ide-host/src/ops/mcpp.rs)和[宿主集成用例](crates/ide-host/tests/mcpp.rs)。中文空格路径下两个程序分别输出各自的名字，选中 `network` 只启动该程序。刻意写入编译错误后，宿主拒绝启动旧产物。

### 024　区分 C++ 类型、函数、模板、宏和成员

接续 017–020。编辑器先按语法树和当前文件中的声明着色，收到服务结果后使用语义信息。模板参数按作用域识别，宏名跟随定义与取消定义，静态成员根据类作用域区分。C++ 类型、函数调用和模板参数支持专属颜色，缺失时沿用主题对应的通用颜色或内置方案。配色设置、导入导出和只读预览同步更新。

入口见[语法规则](src/editor/core/cm/languages.ts)、[语义分类](src/editor/lsp/semantic/cpp/index.ts)、[主题解析](src/platform/themes.ts)和[颜色设置](src/platform/colorScheme.ts)。已对照本机 clangd 和 mcppls 的模板样例。跨文件宏和条件编译仍需语言服务判断，搜索及文档预览只读取语法信息。

### 025　给 MCPP 清单提供编辑提示

接续 003 和 012。受信任且选择 MCPP 的成员打开 `mcpp.toml` 时，IDE 通过现有 LSP 文档同步机制向 `mcpp-ide serve` 发送未保存文本。每个成员独立处理补全、悬停和诊断。编辑进程初始化时不注册工作区目录，项目监听和作业由宿主管理。普通 TOML 不启用该服务，切换至 CMake 时解除清单关联。

入口见[TOML 配置](languages/toml.toml)、[路由与初始化](crates/ide-lsp/src/lib.rs)和[真实服务用例](crates/ide-lsp/tests/integration/real_servers.rs)。在磁盘文件为空时输入包信息，服务返回 `version` 补全、包说明及未知键诊断。另检查了受限模式、普通 TOML、双根并存和构建系统切换。

### 026　显示用例程序的运行结果

接续 023。实机运行一个只输出文本、用退出码报告结果的程序时，控制台已有输出，结果窗口却是空的。现在启动后显示程序名，标准输出和错误输出归到该程序。正常退出且退出码为 0 显示通过，非零退出码显示失败，用户中止显示跳过。整组运行仍使用原有路径。

入口见[会话结果](src/features/run/store.ts)和[结果用例](src/features/run/session.test.tsx)。三种状态均已单独检查。

**本轮验证**覆盖 22 个前端文件，711 项通过、9 项跳过。另有 3 项运行目标探测、2 项宿主集成、3 项语言服务检查通过。macOS 预览版从不同源文件分别输出 `gateway: 84` 和 `player ready`，打开模块文件后“当前文件”运行与调试按钮均禁用。清单中输入未知字段时出现警告，补全列表显示字段及类型。

<a id="debug-dependencies"></a>

## 2026-12-20　LLDB 断点与 MCPP 依赖管理

### 027　保留让所有线程暂停的触发线程

接续 010 和 022。LLDB 确认了源码第 5 行的断点，同时报告 `allThreadsStopped = true` 和 `threadId`。宿主此前只记住所有线程都已暂停，查询触发线程时一直等待。现在单独保留触发线程编号，并沿用原有暂停代次。未指定线程时不复用旧编号，迟到的继续响应也不会清除新断点。

[会话逻辑](crates/ide-dap/src/session.rs)的 21 项定向检查通过。[MCPP 调试用例](crates/ide-host/tests/mcpp.rs)在中文和空格路径下执行两次。首次命中断点时局部变量与监视表达式均为 42，单步后为 43，继续后正常退出。把模块乘数改为 3，再次启动后分别为 63、64，随后在暂停状态停止。调试控制台可能把整数显示为 `(int) $0 = 42`，数值检查采用变量窗口和监视表达式的结果。

### 028　查看成员依赖并更换版本或移除

接续 011。新增“管理 MCPP 依赖…”入口，读取所选成员的直接依赖和锁文件中的同名版本。普通字符串声明支持换版本和移除，其他声明保留清单编辑入口。查询版本时先按库名查索引，再以完整标识筛选。更换声明使用 `mcpp add`，在约束内更新锁文件使用 `mcpp update`，移除使用 `mcpp remove`。

写入操作按成员会话依次执行，检查信任、构建系统、未保存编辑和原版本。已在临时工程用 `mcpp-ide 1.6.0` 验证换版、移除、拒绝同名重复添加及拒绝旧版本请求。[宿主命令](crates/ide-host/src/ops/mcpp.rs)、[操作入口](src/features/mcpp/index.ts)及[交互用例](src/features/mcpp/index.test.ts)随改造一起维护。

### 029　提供缺包恢复入口

同一列表提供获取缺失依赖和导入离线目录两项操作。主机目录选择器支持本地和远程路径。用户确认后，工程服务运行 `mcpp fetch` 或 `mcpp fetch --from <目录> --offline`，可在任务列表取消。失败时展示工具返回的原因。

已验证本地路径依赖的获取和离线目录参数传递。本机缓存缺少 LLVM 22.1.8 安装归档，未能生成完整离线包。完整离线导入、联网更新索引以及远程主机实机操作尚未验证。

**桌面验证**。在 macOS 预览版点击第 5 行行号并启动调试，行内提示和局部变量均为 42。步过后停在第 6 行，两处同步变为 43。继续后会话正常结束。临时项目的 `mcpplibs.cmdline` 从 `0.5.0` 换到 `0.6.0` 后移除，磁盘上的 `mcpplibs.mtest` 开发依赖保持原样。

<a id="mcpp-panel"></a>

## 2026-12-20　MCPP 工具窗口与模块导航

### 030　从左侧工作台直接管理项目

接续 028。逐层选择库名、操作、版本时，很难同时看清当前项目和已有依赖。参考 [mcpp-ide 的 CLion 插件](https://github.com/mcpp-community/mcpp-ide/tree/main/mide-plugins/clion)，复用 OpenIDEA 自带的工具窗口、分段按钮、选择框和确认框。左侧入口仅在可信 MCPP 项目出现。项目页列出构建目标、工具链、上次构建结果与清单依赖。右键和命令搜索定位到同一窗口，成员可在窗口内切换。

入口见[工作台注册与写入流程](src/features/mcpp/index.ts)、[页面](src/features/mcpp/Panel.tsx)和[主题样式](src/features/mcpp/Panel.module.css)。

### 031　在库列表中选择版本并核对项目信息

接续 011 和 028。库页从工程服务读取可用索引、描述、版本、许可证和仓库地址。切换搜索词会取消上次请求。按索引过滤时，搜索由服务端执行。选择库后在同一页确认版本，已声明的库可以直接回到项目页管理。展开项目依赖可以换版、更新锁文件或移除。复用工作区的 `toml_edit` 区分命名空间与内联声明。开发依赖即便与普通库同名，也不显示普通库的锁文件记录。

### 032　把模块接口、实现和导入位置放在一起

接续 012。模块页按名称分组，可过滤模块名和文件名，点击位置跳转到源码。已有 C++ 文档时先查同一成员的 `mcppls`，没有实时结果时通过 `mcpp-ide/graph/modules` 获取构建记录。包关系使用 `mcpp-ide/graph/packages`。构建记录只提供文件时定位到文件开头。语言服务就绪后会自动补充导入行号。外部模块只显示文件名，悬停可查看完整路径。见[模块关系处理](src/features/mcpp/moduleGraph.ts)。

### 033　展示缓存占用和依赖获取操作

接续 029。缓存页通过 `mcpp-ide/cache/inventory` 读取共享缓存总量、类型和占用较大的条目。获取依赖和离线导入均作用于当前成员，执行前确认目标路径。见[宿主查询](crates/ide-host/src/ops/mcpp.rs)、[真实工程检查](crates/ide-host/tests/mcpp.rs)和[面板交互检查](src/features/mcpp/index.test.ts)。

**本轮验证**。前端 5 个文件共 171 项通过、9 项跳过。宿主 5 项工程检查及 1 项 LLDB 实机检查通过。接口生成、桌面打包和 WebKit 兼容检查通过。

在 macOS 的左侧工具窗口搜索 `cmdline`，添加 `0.7.0`，换为 `0.6.0` 再移除。每一步都核对了清单，开发依赖一直保留。模块页点击 `score` 的源码打开 `score.cppm`，语言服务就绪后自动显示 `src/main.cpp:1`，点击引用跳到 `import score;`。在 Islands Light、Islands Dark 和 Catppuccin Macchiato 下检查了项目页，宽度 240 和 333 像素时未见横向溢出。缓存页已实机查看，完整离线包、联网更新锁文件和远程主机操作仍待验证。

<a id="mcpp-graph"></a>

## 2026-12-20　模块依赖图与包依赖图

### 034　在编辑区画出模块与包的依赖方向

接续 032。源码列表能定位接口和导入语句，但跨多层查看共享依赖需要逐个展开。参考 CLion 插件的图形标签页，新增“模块依赖图”和“包依赖图”。按成员路径和图类型复用标签，入口位于项目页、模块页、右键菜单和命令搜索。图读取 `mcpp-ide` 的构建数据，箭头从导入方指向依赖。项目未构建时显示引导，查询失败时显示原因，工程失去信任时停止读取。

复用仓库已有的 ELK.js，在后台线程布局。可搜索、缩放、高亮直接关系并跳转到源码。每张图最多绘制前 300 个节点，截断时标明范围。入口见[工作台注册](src/features/mcpp/index.ts)、[模块数据](src/features/mcpp/moduleGraph.ts)、[依赖图](src/features/mcpp/Diagram.tsx)和[交互检查](src/features/mcpp/index.test.ts)。

**验证**。本机编译了一个 C++ 示例，`main.cpp` 导入 `score`，它再导入 `game.rules` 和 `game.stats`，两者都导入 `game.config`。在独立浏览器页面将工程服务实际返回的数据交给依赖图组件，得到 5 个节点和 5 条连线。核对了共享依赖的方向、深浅主题、窄窗口、缩放、搜索、点击节点传给编辑器的路径和包图的 `score_app` 节点。前端 5 个文件共 175 项通过、9 项跳过，类型检查、WebKit 兼容检查及 macOS 打包通过。此处浏览器检查使用模拟的编辑器入口，未覆盖新版桌面窗口的实际跳转。

<a id="direct-graphs"></a>

## 2026-12-21　分开绘制命名模块与包的直接依赖

### 035　模块图只保留命名模块之间的导入

接续 034。当工程服务返回的前 300 项都是普通编译单元时，按顺序截取会让图里只剩文件。现在先筛出 `kind = module` 的命名模块，箭头两端必须都是模块。默认显示工程内的模块，可按需包含外部模块。普通文件和引用位置仍可从左侧列表跳转。

[模块数据](src/features/mcpp/moduleGraph.ts)在布局前按模块名搜索，保留匹配模块及它的直接依赖和直接使用者。超过 300 个节点时，[图形视图](src/features/mcpp/Diagram.tsx)优先保留依赖两端。搜索、切换范围使用已读取的数据，布局任务随视图变化取消。

### 036　按实际包请求绘制包依赖

接续 034。构建数据库的可见集合包含许多可相互访问的目标，直接把它当成包依赖会产生多余的连线。现在从 MCPP 生成的 `target/.build-mcpp/graph.json` 读取 `requested_by`，按包的完整名称和版本去重。缺少记录时，复用清单解析只显示直接声明，并在图中标注来源。项目页分别提供“模块依赖图”和“包依赖图”按钮。

入口见[宿主读图](crates/ide-host/src/ops/mcpp.rs)、[工程面板](src/features/mcpp/Panel.tsx)、[宿主检查](crates/ide-host/tests/mcpp.rs)和[图形检查](src/features/mcpp/index.test.ts)。

**本轮验证**。前端 101 项通过、9 项跳过，宿主 6 项通过。已核对包名、版本和直接依赖。模块图在仅显示工程模块和包含外部模块两种范围下均只显示命名模块，搜索后能正确显示直接依赖。macOS 预览包生成成功。

<a id="mcpp-release"></a>

## 2026-12-21　双平台构建和发布

### 037　为改名后的 fork 增加 CI 和发布任务

仓库改名为 `simewei/openidea-mcpp`，合入远端已有的 0.1.62 更新。[MCPP 工作流](.github/workflows/mcpp.yml)在主分支推送和拉取请求时检查前端、调试协议、运行目标和工程宿主。上游完整矩阵在本仓保留手动入口。手动运行主分支可并行构建 Windows x64 和 macOS Apple Silicon，勾选发布后，两端构建和检查都成功才创建对应版本的 Release。

### 038　安装程序内置工程和语言服务

[打包脚本](.github/scripts/mcpp-release.mjs)使用独立应用标识，关闭上游更新源。发布 Windows x64 NSIS 安装程序和 macOS ARM64 DMG。两端都从官方发行包获取 `mcpp-ide 1.6.0` 与 `mcppls 0.25.0`，保留许可证并运行版本检查。Windows 通过[启动程序](.github/scripts/mcppls-windows.rs)调用随附的运行器，[工具搜索路径](crates/ide-tools/src/lib.rs)识别安装目录下的服务。编译工具链由开发机提供。签名状态和安装方式见[发布说明](.github/mcpp-release.md)。

### 039　修正 macOS 安装包的架构检查

接续 038。将 `lipo` 的输入文件放在 `-verify_arch arm64` 前面，避免将文件路径解释成架构名。已用本机临时应用副本完整执行[打包脚本](.github/scripts/mcpp-release.mjs)的版本检查、ARM64 校验、本地签名和 DMG 制作，镜像通过 `hdiutil verify`。本地副本只用于检查，发布物由 GitHub Actions 构建。

<a id="build-script"></a>

## 2026-12-21　构建脚本高亮和诊断

### 040　为构建程序接通 C++ 语义分析和 MCPP 规则

桌面端已将 `build.mcpp` 识别为 C++，但语言服务分配时排除了 `mcppls`，而 `mcpp-ide` 只服务清单。现在，已信任且使用 MCPP 的成员把与清单同目录的 `build.mcpp` 交给 `mcppls` 进行 C++ 诊断和语义着色。普通 clangd 和 SourceKit 继续跳过构建程序。清单与脚本共用同一成员的 `mcpp-ide` 规则服务。初始化时按 `mcppls` 的配置和可用性传入 `mcpplsServes`，避免重复提示。构建程序仍按 `manual` 策略应用。

入口见[语言定义](languages/cpp.toml)和[语言服务分配](crates/ide-lsp/src/lib.rs)。[路由检查](crates/ide-lsp/tests/integration/mock_server.rs)和[实际服务检查](crates/ide-lsp/tests/integration/real_servers.rs)共 6 项通过。先打开清单，再向脚本的未保存缓冲区写入错误，`mcppls 0.25.0` 报告 `expected_expression` 并标记命名空间和函数，`mcpp-ide 1.6.0` 报告 `mcpp.buildscript.rawPathFlag`，磁盘文件保持不变。

### 041　浏览器编辑器按文件名识别构建脚本

浏览器的内存后端此前只看扩展名，导致 `build.mcpp` 显示为纯文本。现在打开文件、查询语言和另存为时都按完整文件名识别，其他 `.mcpp` 文件保留原有行为。颜色由 C++ 语法规则和当前主题提供。

见[内存后端](src/editor/core/backend.ts)和[编辑器用例](src/editor/core/cm/languageDescriptionFor.test.ts)。前端 93 项通过，覆盖 `import mcpp;`、`import protogen;` 和 `protogen::generate_all()` 的语法着色。同步修正该文件中 `void` 的预期分类，沿用现有的 C++ 关键字规则。

<a id="mcpp-cases"></a>

## 2026-12-21　MCPP 单条用例

### 042　按程序和用例名运行、调试和重跑

同一个用例程序里可能有多条名称相近的用例。[行旁入口](src/features/run/producers.ts)从源码识别静态 `UTest` 名称。[运行后端](crates/ide-host/src/ops/mcpp.rs)先核对程序，再按 [mtest 协议 1](crates/ide-host/src/ops/mcpp/mtest.rs)传递单条标识。运行和 LLDB 共用选取方式。[结果树](src/features/run/testing/mcpp.ts)读取耗时、失败位置、预期值和实际值，[重跑](src/features/run/testing/rerun.ts)沿用所属成员和程序。

在 macOS 上用 MCPP 2026.12.13.2、mcpp-ide 1.6.0、mtest 0.11.3 和 LLDB 核对两个近似名程序及其中的近似名用例。单条运行、失败定位、整个程序、整组和单条调试均通过。前端 5 个文件共 239 项通过。桌面版分别点两条用例，结果各有一条。双击失败项跳到第 4 行，重跑后仍只执行失败的那条。单条执行限本机，行旁入口要求工程服务给出文件归属。协议保留的前缀 `!` 和 `?` 不能用作单条选择。

<a id="mcpp-imports"></a>

## 2026-12-21　补上缺少的 C++ 模块导入

### 043　从未声明的符号找到导出它的模块

在 `main.cpp` 调用 `bonus(21)` 时，开发者需要知道哪个模块导出了 `bonus`。[编辑器入口](src/features/mcpp/index.ts)把导入建议接到 `Alt+Enter`。[智能导入](src/features/mcpp/moduleImports.ts)按完整符号名查当前成员的索引，再用[模块图](src/features/mcpp/moduleGraph.ts)定位主接口，读取命中的文件，核对导出和命名空间。选择模块后，编辑器把导入语句放在模块声明和已有导入之后。已有导入、当前模块和已失效的诊断会跳过。同名候选需要用户选择。

[智能导入用例](src/features/mcpp/moduleImports.test.ts)和原有 MCPP 前端用例共 43 项通过。macOS 上用真实 `openidea-server`、`mcppls 0.25.0` 和 CodeMirror 验证了未声明的 `bonus`，应用建议后文件新增 `import score;`，离线运行 `mcpp run` 得到预期结果 42。建议限当前成员索引已收录的主接口直接导出，文件开头有条件编译指令时跳过。

在 macOS 桌面版临时工程中删除 `import score;`，把光标放在 `bonus` 上，按 `⌥Enter` 选择“从 'score' 导入 'bonus'”，首行恢复了导入语句。

<a id="mcpp-build-hints"></a>

## 2026-12-21　MCPP 编译错误定位

### 044　从构建详情跳到报错位置并查看修改建议

[构建窗口](src/features/build/BuildView.tsx)展示编译器原文和可点击的文件、行、列。常见英文错误会提示检查分号、名称和作用域、标准库模块、普通模块或头文件。编译器已给出具体建议时优先显示原文。

在 macOS 桌面工程的 `src/main.cpp` 中，含中文注释的 `return` 语句缺少分号。构建详情给出分号提示，定位到第 2 行第 18 列。补齐后构建成功。[前端检查](src/features/build/build.test.tsx)及语言目录检查共 108 项通过、9 项跳过。

<a id="mcpp-rename"></a>

## 2026-12-21　模块重构、构建和首次使用

### 045　重命名 C++ 模块

[模块重命名](src/features/mcpp/moduleRename.ts)接入 `Shift+F6` 和原有跨文件预览。mcppls 可能漏掉实现文件，IDE 因此会补查工程里的模块声明和导入，并按 C++ 语法核对。当前只处理可信成员中有唯一接口的普通命名模块。发现分区、跨成员引用、名称冲突或读取过程中源码变化时停止。

[28 项检查](src/features/mcpp/moduleRename.test.ts)覆盖接口、实现和导入等情况。macOS 桌面版把 `score` 改为 `game.score`，预览列出两个文件，执行后接口和引用均已更新，构建成功。

<a id="mcpp-times"></a>

### 046　从项目页查看编译耗时

[项目页](src/features/mcpp/Panel.tsx)展开后读取当前成员的[编译记录](src/features/mcpp/compileTimes.ts)，支持 `mcpp.last-result` v1、`steps.tsv` v2 和 Ninja 日志 v5–v7。每个源文件按最近实际编译耗时排序，增量构建可能显示早前记录。同一步的多个输出只计一次。缺少可读记录时显示提示。

桌面版实测 `game.score` 148 毫秒，`main.cpp` 55 毫秒，与 Ninja 日志一致。点击模块打开了 `src/score.cppm`。

<a id="mcpp-guide"></a>

### 047　新建工程时显示工具状态和操作提示

[新建窗口](src/features/app/NewProject.tsx)区分创建所需的 `mcpp` 与可选的工程和语言服务。缺失时提示安装或设置路径。检查范围是工具可发现性，编译器是否能构建工程需通过实际构建确认。

在桌面版新建窗口中，三个工具均显示已找到。选择应用时提示运行 `MCPP · run`，切到模块库时改为 `MCPP · build`。[窗口用例](src/features/app/__tests__/newProjectDialog.test.tsx)覆盖缺失工具和切换模板。

<a id="mcpp-refresh"></a>

### 048　构建成功后刷新面板并处理过期的模块报错

已打开的工程新增模块时，旧编译数据库会让编辑器在构建成功后仍提示找不到模块。[构建完成处理](src/features/mcpp/index.ts)刷新对应面板。仅当当前 C++ 文件属于刚构建的成员且仍报 `module_not_found` 时，重启该成员的 `mcppls`。

在桌面版临时工程新增 `game.level`，首次构建成功后红线自动消失。第二次正常构建时语言服务进程保持不变。前端 14 个相关文件共 487 项通过、9 项跳过，后端 3 项定向检查通过。

<a id="mcpp-install"></a>

## 2026-12-21　安装 MCPP 和工具链

### 049　新建项目时按操作系统提供安装步骤和重新检查入口

接续 047。首次使用者可以在[新建项目](src/features/app/NewProject.tsx)选择 MCPP，在[安装引导](src/features/app/McppSetup.tsx)逐条复制适合当前主机的命令，执行后点击“重新检查”。缺少编译器时仍能创建项目，可让首次构建按需下载工具链。安装包内置的两个服务会单独显示状态。

[工程后端](crates/ide-host/src/ops/scaffold.rs)使用与新建项目相同的 PATH，在独立临时目录查询 `mcpp toolchain list --format json`。只展示已安装的宿主工具链，默认项优先。命令失败或旧版远程服务不支持时提示手动检查。

[新建窗口](src/features/app/__tests__/newProjectDialog.test.tsx)、文案和 WebKit 相关检查共 110 项通过、9 项跳过。Rust 工具链解析及接口生成检查通过。macOS 桌面版新建窗口识别了 LLVM 22.1.8 和 20.1.7，展开引导后显示 LLVM 安装命令，重新检查后自动收起。Windows 和 Linux 安装流程使用模拟环境核对，未执行安装脚本。

<a id="webcontent-memory"></a>

## 2026-12-21　减少 WebContent 绘制开销，释放已关闭的页面资源

### 050　复用终端行，关闭时丢弃待绘制的内容

彩色终端持续刷新时，每一行都会创建一批临时节点并拼接整行 HTML。[行绘制](src/features/terminal/domRowCache.ts)复用 xterm 6.1 的行工厂和一行临时节点。每次对照现有节点，只写入变化的文字、样式和类名。仍由 xterm 计算选区、光标、装饰和闪烁。该优化依赖当前版本 DOM 渲染器的内部接口，升级 xterm 时要复查。

[终端会话](src/features/terminal/session.ts)在已经显示过的终端离开页面后，沿用后台刷新频率。重新显示时处理积压输出。关闭会话时，[输出缓冲](src/features/terminal/outputGate.ts)取消定时任务并丢弃剩余数据。会话还清除等待写入的内容和搜索回调。[运行控制台](src/features/terminal/embedded.ts)共用这套清理逻辑。

在同一个 macOS WebContent 中交替执行改动前后的行绘制各三轮。每轮刷新 360 次彩色列表，新建的 span 从 94776 个降到 624 个。核对了文字、样式、光标、选区、中文和行缩短后的显示。连续开关 10 次终端，每次刷新 160 次，再关闭全部终端。开发版在 5 分钟后的回调数回到 35，跟踪的 10 个会话都已释放。WebKit 自行决定何时回收，切换前后台会影响时间。

### 051　释放隐藏的编辑区和已关闭文档的缓存

文件标签切到后台时，[编辑器](src/editor/core/model/slot.ts)最多保留 8 个隐藏视图，单个视图隐藏满 60 秒后释放。切回时取消该次释放。已有大文件标记的文档隐藏时直接释放视图。保留编辑状态、未保存文本、选区和滚动位置。关闭文档时，[作者提示](src/editor/lsp/authorLens.ts)移除该路径的提交记录和文本引用。[诊断](src/editor/lsp/diagnostics.ts)在最后一个来源清空时移除该文件的版本记录。[差异视图](src/features/vcs/diffSource.ts)以弱引用登记页面元素。

macOS 桌面版连续打开并关闭 50 个 C++ 编辑区，跟踪的 50 个元素都已释放。用两段不同的文本打开和关闭差异对话框 20 次，每次都加载了编辑区。反复打开、关闭第 3 个工程 10 次，每次都从 3 个内容进程回到 2 个，10 个进程都已退出。

### 052　关闭搜索和引用查询时清理结果

[全文搜索](src/features/search/find/session.ts)按发布批次复制结果，避免每收到一个文件就复制整份列表。关闭时取消请求和待发布的更新，清空结果。[最后一个搜索标签](src/features/search/find/windowStore.ts)关闭时释放预览缓存。[行着色](src/editor/lineTokens.tsx)允许已经发出的读取为当前行提供颜色，避免把刚清掉的文件重新放入缓存。[查找引用](src/features/code-insight/usages.ts)在结果标签被替换时取消旧查询，关闭弹窗时移除结果和编辑器引用，扩大搜索范围的提示到期后释放原来的目标。

macOS 桌面版完成 30 次全文搜索和 30 次 C++ 引用查询与定义跳转。050～052 共 24 个相关用例文件、396 项通过，前端类型检查、改动文件的格式及静态检查通过。

#### 050～052 的实机观察

在 macOS 上用 0.1.64 开发版同时打开三个工程，持续观察 2 小时 50 分钟。期间切换工程、打开和关闭设置、更新索引并查询 C++ 引用。每 30 秒记录一次各 WebContent 进程的物理内存占用（phys_footprint），共 341 次。主窗口一度达到 767 MiB，两分钟后降到 542 MiB，结束时约为 700 MiB。仅凭采样无法区分仍被引用的对象和 WebKit 留作复用的内存。

<a id="mcpp-logo"></a>

## 2026-12-21　MCPP 版桌面图标和横版标志

### 053　为改造版绘制独立的 M++ 图标

同时安装上游 OpenIDEA 和 MCPP 版时，原先很难从图标分辨两个应用。新的[矢量图标](src/assets/openidea-logo.svg)保留圆角键帽轮廓，橙色和蓝色两块折面拼成 M，代表 MCPP 的模块。下方两个加号呼应 C++。启动页、欢迎页和关于窗口共用这张图。

[图标脚本](scripts/gen-icons.ts)用同一份图稿生成桌面图标、macOS 分层图标的前景、文档站图标和深浅两版横标。[中文介绍](README.zh-CN.md)和[英文介绍](README.md)在页首展示 MCPP 版横标，上游介绍保留原标志。重新生成资源可运行 `pnpm gen:icons`。

在 Chrome 中查看了浅色和深色启动页，并核对了 README 的主题切换。解码检查了 14 张 PNG、ICNS 中的 10 张图和 ICO 中的 6 张图。16 像素时两个加号接近亮点。图标相关的 5 项用例通过。Xcode 插件加载失败，未验证 [Icon Composer 图层](src-tauri/icons/icon.icon/icon.json)的编译效果。MCPP [发布脚本](.github/scripts/mcpp-release.mjs)沿用 [Tauri 配置](src-tauri/tauri.conf.json)中的 ICNS 和 ICO，本次未重新打包安装。

<a id="mcpp-identity"></a>

## 2026-12-21　MCPP 版项目介绍与桌面界面

### 054　按 MCPP 版的实际功能介绍项目

接续 053。上游通用版的介绍、下载链接和安装步骤容易让读者选错版本。各语言的 README 现在先介绍本仓库的用途，再列出下载入口和许可。[中文介绍](README.zh-CN.md)和[英文介绍](README.md)列出了常见操作在 MCPP 版中的位置。GitHub 仓库简介已同步更新。

[文档首页](docs/zh/index.mdx)、[安装](docs/zh/guide/install.mdx)、[快速上手](docs/zh/guide/quickstart.mdx)和 [C++ 指南](docs/zh/languages/cpp.mdx)按 MCPP 工程组织内容。[配置目录](docs/zh/reference/data-directories.mdx)采用[发布脚本](.github/scripts/mcpp-release.mjs)中的应用标识。核对了发布页的 macOS Apple 芯片与 Windows x64 文件名。6 份 README 可解析，18 份中英文 MDX 文档编译通过。

### 055　在桌面端显示完整版本名称

[启动页](index.html)、[欢迎页](src/features/welcome/WelcomeView.tsx)、[项目打开页](src/workbench/Workbench.tsx)、[菜单](crates/ide-host/src/menu.rs)和[关于窗口](src/features/app/AboutDialog.tsx)显示 OpenIDEA MCPP Edition。项目定位写在 README，欢迎页侧栏显示图标、名称和版本号。“关于”里的“项目主页”打开本仓库。[新功能页](src/features/whats-new/WhatsNew.tsx)使用 MCPP 版的发布标签。

在 macOS 开发版 0.1.64 中核对了欢迎页和关于窗口。在 Chrome 中查看了中英文、浅色和深色界面，窗口宽度为 1060 和 440 像素。相关前端用例 210 项通过，9 项跳过，另有 3 项浏览器用例通过。前端类型、改动文件格式和静态检查通过。本次未发布文档站或安装包。

<a id="mcpp-module-startup"></a>

## 2026-12-21　首次打开工程时识别 MCPP 模块

### 056　缺少工具链或依赖时，点一次通知就能下载

接续 048、049。工程指定的 LLVM 版本尚未安装时，`mcppls` 离线读取编译配置会失败。新版本在已信任的 MCPP 工程中显示[下载通知](src/features/mcpp/downloads.ts)。[语言服务](crates/ide-lsp/src/mcpp.rs)根据 S3 的 `producer-needs-download` 和 `askOnline` 判断是否需要询问。点击“下载并继续”后，[工程命令](crates/ide-host/src/ops/mcpp.rs)核对信任状态，向原来报告缺失的服务发送一次 `mcppls.describeOnline`。之后仍按离线模式读取配置。

服务通过 `onlineRun` 报告结果。成功后编辑器重新识别模块，失败时通知显示原因。若用户在终端补齐依赖，语言服务报告恢复后，之前的下载按钮就会失效。

### 057　等 MCPP 读完配置再提示找不到的模块

首次打开跨包导入时，`mcppls` 可能先按本地源码推测依赖。实测外部包里的 `score` 在第 3 秒报错，第 9 秒才读到完整配置。[诊断处理](crates/ide-lsp/src/server.rs)在临时配置加载期间暂存找不到模块和模块编译失败的提示，按文件保留最新结果。普通语法错误照常显示。若服务结束加载时仍报告模块错误，编辑器会显示它。

[语言服务用例](crates/ide-lsp/tests/integration/mock_server.rs)和[真实工程用例](crates/ide-lsp/tests/integration/real_servers.rs)共 8 项通过。首次打开临时工程后，`bonus(1)` 可以直接跳到路径依赖的 `score.cppm`，无需构建应用。前端 6 个文件共 159 项通过、9 项跳过。绑定生成和前端类型检查通过。

### 058　下载成功后重新加载当前成员的模块

接续 056。等缺失模块报错出现后再下载，`mcppls 0.25.0` 有时还会把空模块交给 clangd。此时 `import score;` 恢复正常，调用 `bonus(1)` 却仍提示函数未声明。[下载完成处理](src/features/mcpp/downloads.ts)在用户同意且服务报告成功后重启该成员的 `mcppls`，让它从完整配置重新分析打开的文件。

macOS 桌面版使用真实语言服务和本机工具链模拟缺失及补齐。点一次“下载并继续”后，`player` 的两条模块错误消失，`bonus` 能跳到外部包的函数定义。另外两个成员的服务进程保持不变。另一次将配置读取延迟 7 秒，期间未出现模块红线，读取结束后跳转正常。核对了浅色和深色通知。未实测下载大型编译器或 Windows 桌面端。

<a id="mcpp-clean"></a>

## 2026-12-22　清理所选 MCPP 成员的构建产物

### 059　在运行选择器和构建菜单中执行 mcpp clean

开发者之前需要打开终端清理构建产物。现在[运行配置](crates/ide-run/src/detect/mcpp.rs)为每个已选用 MCPP 的成员提供 `MCPP · clean`。[构建菜单](crates/ide-host/src/menu.rs)里的“清理 MCPP 构建产物”复用[同一配置](src/features/mcpp/index.ts)，根据工具栏选择确定成员。选择“当前文件”时按文件归属确定成员。命令在工程所在主机执行，删除该成员整个 `target/`，保留全局缓存。

[运行窗口](src/features/run/store.ts)显示命令输出。成功后，[运行目标](src/features/run/index.ts)和当前成员的 MCPP 面板会刷新。在 macOS 上用两个入口分别清理临时工程成员，根工程的产物保留。对“游戏 client”执行实际构建后，清理了 14.1 MiB，面板里的上次构建结果和 108 毫秒的编译记录随即消失。前端 171 项通过、9 项跳过，运行配置 3 项和桌面菜单 1 项通过。Windows 和远程工程未实测。

<a id="mcpp-version"></a>

## 2026-12-22　要求 MCPP 2026.12.20.2 或更高版本

### 060　在执行 MCPP 命令前检查实际版本

旧版 MCPP 从 PATH 复制新版 xlings 的启动程序后，缺少配套的 `xlings.okb`。这时查库可能返回空列表，更新索引和下载依赖会报错 `127`。OpenIDEA 现在通过 [mcpp --version](crates/ide-core/src/mcpp.rs) 检查四段版本号。版本低于 `2026.12.20.2` 或读不到版本时，会停止该次 MCPP 操作。

[新建项目](src/features/app/McppSetup.tsx)显示当前版本与最低要求，检查通过后才能创建。[项目模板](generators/mcpp.toml)使用 PATH 中的命令。[已有工程](crates/ide-host/src/ops/mcpp.rs)可在设置里指定路径，查库、依赖管理、[构建](crates/ide-host/src/ops/build.rs)、运行、清理和调试都会检查实际调用的程序。[语言服务](crates/ide-lsp/src/launch.rs)启动时也会检查版本，并把选定的路径传给 mcppls，避免它从登录终端找到其他版本。[SSH、WSL 和容器](crates/ide-remote/src/target.rs)在运行目标内检查。普通编辑和 CMake 可独立使用。

在 macOS 上用 `2026.12.13.2` 核对了库面板、浅色和深色新建窗口的升级提示与创建按钮。用 `2026.12.20.2` 和安装包自带的两个服务验证了应用与模块库创建、依赖增删、构建、运行、LLDB 调试和模块识别。相关 Rust 检查 25 项通过，前端 183 项通过、9 项跳过。运行目标命令用本机 POSIX shell 验证。Windows 和远程主机未实测。

<a id="maintenance"></a>

<a id="go-projects"></a>

## 2026-12-22　打开 Go 工程并按需启用 gopls

### 061　识别 Go 模块和工作区

为了让开发者直接打开已有 Go 工程，桌面版在[语言注册表](crates/ide-language/src/registry.rs)中加载 Go 源码、模块、工作区和模板定义，并启用 [Go 语法解析](crates/ide-language/src/syntax/grammars.rs)。[运行配置](crates/ide-run/src/detect.rs)按 `go.mod` 和 `go.work` 识别主程序和包用例。[Go 设置页](src/features/settings/pages/languages.tsx)可选择 SDK、配置 GOPATH 和 gofumpt。

### 062　按需启用 Go 语言服务器

为了让用户自行决定何时启动代码分析，[默认设置](crates/ide-core/src/settings.rs)关闭 `languageServers.gopls.enabled`。[语言服务器页](src/features/tools/LanguageServersPage.tsx)把 Go 文件共用的开关放在 Go 分组，可全局或按项目设置。[配置读写](crates/ide-workspace/src/settings.rs)保留其他服务器的自定义名称，只指定 gopls 路径时仍默认关闭。

本机通过 139 项前端用例、前端类型检查和 8 项 Rust 用例，覆盖工作区命令、语言识别、旧配置、开关和项目覆盖。在 [go-app](fixtures/go-app) 中执行 `go build ./...` 和 `go test ./...` 均通过。使用桌面版语言列表和 gopls v0.24.0 运行 [language_smoke](crates/ide-host/tests/language_smoke.rs) 的 Go 用例，1 项通过。未在桌面窗口手动操作或验证远程主机。

<a id="upstream-dec26"></a>

## 2026-12-26　跟进 OpenIDEA 的编辑、调试和工程保护改动

从上次合入的 `0.1.62` 到本轮检查的 [OpenIDEA main](https://github.com/l0ng-ai/openidea/compare/71464ce92...9560a46d9)，共有 1531 个提交。本轮选取 21 个提交，优先处理可能丢失编辑、误操作和影响 C++ 日常开发的问题。下文的提交号均指上游仓库。

### 063　保存期间按撤销，保留撤销后的内容

写完文件后，如果用户立刻撤销，编辑器可能把撤销后的内容当成已保存。[文档管理](crates/ide-workspace/src/documents.rs)现在先登记刚写入的内容，再允许下一次编辑。保存其他文件和编辑其他文件可以同时进行。来源为 `93dfc7cda`。

### 064　空闲自动保存时保留外部修改

外部程序改写或删除了正在编辑的文件时，[主编辑器](src/editor/core/controller.ts)和[独立差异窗口](src/features/vcs/DiffWindow.tsx)自动保存会跳过该文件。用户可以保留编辑器里的改动并手动保存，也可以从磁盘重新加载。来源为 `f6644221a`。

### 065　根据 C++ 字段类型生成成员函数

[生成器](src/editor/lsp/semantic/cpp/generate.ts)用移动语义传递 `std::unique_ptr`，避免给只读字段生成 Setter，按元素比较一维数组，并跳过不适用的回调运算符。运算符声明和带花括号的默认参数不再遮住后面的字段。生成参数名时会避开关键字和重名。

在 MCPP 模块里，如果已有 `import std;` 或 `import std.compat;`，生成器直接使用它。需要补头文件时，生成器会放到具名模块声明前的全局模块片段。新增头文件和生成的成员可以一次撤销。适用类型见 [C++ 说明](docs/zh/languages/cpp.mdx)。来源为 `6d03480ff`、`7c2b8c958`、`3a9b5ab4a`、`aaf620c5e`、`d1334ae5f`。

### 066　为 C 和 C++ 函数补齐文档注释

输入 `/**` 后按回车，[注释生成器](src/editor/core/cm/docComment.ts)只为有名字的参数写 `@param`。函数指针、数组引用、注释和默认值里的逗号或括号都能正确处理。返回类型只有 `unsigned`、`long` 等关键字时也会写 `@return`。来源为 `5707af1bb`、`7aa11e039`。

### 067　等待 LLDB 加载大程序

[调试会话](crates/ide-dap/src/lib.rs)等待 `lldb-dap` 和 CodeLLDB 加载模块，处理启动失败、连接关闭和用户停止。CodeLLDB 未指定源语言时，Cargo 工程按 Rust 处理，其他原生程序默认按 C++ 显示变量和求值。来源为 `2c25a40c8`。

### 068　调试时使用手改的单文件编译命令

例如把单文件命令改为 `g++ -std=c++20 main.cpp extra.cpp -o app && ./app --demo` 后，[调试入口](src/features/run/contextRun.ts)会编译这两个文件，再带上 `--demo` 启动程序。最后一步包含管道、重定向或命令中切换目录等复杂情况时，沿用自动生成的调试配置。来源为 `070795769`。

### 069　从 Go 模块调试子目录

接续 061。[Go 调试配置](src/features/debugger/launch.ts)把目录目标 `cmd/server` 传成 `./cmd/server`，让 Go 从当前模块找到程序。来源为 `e961121cd`。

### 070　识别带 UTF-8 BOM 的 CMake 预设

[预设读取](crates/ide-run/src/detect/cmake/presets.rs)在判断版本和读取内容时忽略文件开头的一个 UTF-8 字节顺序标记。项目预设、用户预设和它们引用的文件都适用。来源为 `948446fb4`。

### 071　减少终端遇到长编译输出时的卡顿

[终端重绘](src/features/terminal/linkHighlights.ts)只高亮网址。鼠标悬停时，[链接识别](src/features/terminal/links.ts)跳过没有行号的长串，仍可从编译错误跳到源码。来源为 `5b484481e`。

### 072　让受限项目的决定在子目录和工作区生效

[工程信任](crates/ide-host/src/trust.rs)按最近的目录决定是否允许执行命令。单独打开受限项目的子目录时，外层可信目录不会自动放行。工作区中有明确受限的项目时，整个窗口停用工程命令，[顶部提示](src/features/project-trust/index.tsx)指出对应项目。从可信工作区移除最后一个受限成员后，[工作区更新](crates/ide-host/src/ops/project.rs)会恢复窗口权限，移出的项目继续受限。来源为 `36d71c8a5`、`c1e8255ce`。

### 073　处理远端提示和主机失联

[远端事件](crates/ide-host/src/rpc.rs)把密码提示留在发起请求的主机。打开外部链接和显示 MCPP 下载请求都要求工程可信。远端主机失去响应时，[窗口关闭流程](src/features/app/closeGuard.ts)对状态查询和明确放弃编辑后的清理分别最多等 5 秒。用户选择保存时会等主机确认。来源为 `c1e8255ce`、`42d82945c`。

### 074　切换变更列表或工程时停止原来的 Git 操作

点击提交后，若用户在保存期间换了变更列表或关闭对话框，[提交检查](src/features/vcs/commitStore.ts)会停止这次提交。若在核对推送目标时打开其他工程，[提交后推送](src/features/vcs/commitUi.ts)会停止，避免操作新工程。来源为 `7231a7b49`、`7ebe78434`。

### 075　只在搁置列表中响应删除键

查看搁置差异或操作工具栏时，按 Delete 或 ⌘⌫ 不再删除选中的搁置内容。[搁置面板](src/features/vcs/shelf.tsx)只在列表获得焦点时接受这两个快捷键。来源为 `eff2b8ae6`。

### 076　保护依赖 Git 过滤器的文件

按行暂存、提交或直接编辑暂存区可能绕过 Git 的内容转换。对配置了 `clean` 或 `process` 过滤器的文件，[Git 写入](crates/ide-vcs/src/write.rs)和[暂存区编辑](crates/ide-vcs/src/staged_text.rs)会提示改用整文件操作，让 Git 执行配置的过滤器。来源为 `6476ec7e1`。

**063–076 的本机验证**

- macOS ARM64 上，前端 24 个文件的 1005 项用例通过，跳过 1 项 Windows 专用检查。前端类型检查通过。Rust 通过 161 项，覆盖文件保存、调试、运行配置、部分暂存、项目权限和工作区成员变更。
- 在 960 × 680 的桌面窗口里，用浅色和深色主题确认受限提示指向正确的成员。移除它后，工作区立即恢复，移出的项目仍受限。编辑器和外部程序分别改写同一个 `.cppm` 后，空闲保存保留了两份内容。手动保存才把编辑器里的内容写回磁盘。
- 在同一台机器上，终端识别 14000 个连续字符后的 `src/main.cpp:10:5`，改动前后各测 5 次，中位耗时从 298.72 毫秒降到 0.05 毫秒。每次都识别到相同的文件名和行列号。
- Clang 22.1.8 按 C++23 检查了生成器写出的 1 份普通源码和 3 份模块源码，普通源码编译运行通过。在桌面编辑器中为 `score.cppm` 的数组生成相等运算符，保存后通过 Clang 检查，按一次撤销同时移除了头文件和运算符。生成器按字段声明识别类型，用户自定义的类型别名仍需核对。
- MCPP 2026.12.22.2、mcpp-ide 1.6.0 和 LLDB 完成了[真实调试](crates/ide-host/tests/mcpp.rs)。修改模块并重新编译后，断点、单步、局部变量、监视表达式均符合预期。运行和调试选中了同一条 mtest 用例。加载 125 秒的情况用模拟调试器验证。
- 在 [Go 示例](fixtures/go-app) 中用 `go list ./cmd/server` 和带调试信息的 `go build` 验证了子目录目标。远程事件和主机失联用模拟环境验证。Windows、Linux 桌面和真实 SSH 连接未实测。

<a id="webkit-scroll-layer"></a>

## 2026-12-26　编辑器图形内存

### 077　减少 macOS 编辑和折叠时积累的图形内存

接续 050–052。在 macOS 上，编辑或折叠代码可能让同一个滚动区反复跨过 WebKit 切换分块绘制的 2048 像素边界。即使撤销后文本完全相同，WebKit 仍可能保留旧图层。

[编辑器](src/editor/core/model/slot.ts)在 macOS 的 WebKit 中加载[滚动图层处理](src/editor/core/cm/webkitScrollLayer.ts)。正文尺寸变化后，若滚动范围在分块和整块绘制之间切换，编辑器会在排版后用[临时样式](src/editor/core/cm/theme.ts)重建滚动图层，下一帧恢复。若滚动条暂时消失导致末行或最右侧的位置被挤回，编辑器会修正偏移，并保留随后发生的跳转。输入法组字期间跳过处理。

**本机验证**

同一台 Mac、同一版系统 WebKit，分别用改动前后的前端打开示例文件。编辑区宽 1473 像素，每行高 22 像素。每轮增加一行再撤销，或折叠同一段代码再展开。用 `footprint` 读取 WebContent 的图形内存，单位为 MiB。

| 操作                                            | 改动前 10 轮 | 改动后 10 轮 | 改动后 30 轮 |
| ----------------------------------------------- | -----------: | -----------: | -----------: |
| 92 行和 93 行之间切换，内容高 2032 至 2054 像素 |        246.7 |         77.8 |         77.8 |
| 折叠和展开，内容高 1570 至 2428 像素            |        213.6 |         78.4 |         78.9 |

另在 Tauri 开发版连续增加一行再撤销 50 轮，每次撤销后的文本均与原文一致。最后一轮结束时图形内存为 123 MiB，约 40 秒后为 19 MiB。检查了连续快速更新、跳到末行、横向滚动后改变内容高度及关闭标签时的清理。[图层用例](src/editor/core/cm/webkitScrollLayer.test.ts)和相关检查共 104 项通过，前端类型检查通过。输入法组字使用模拟状态，长时间多工程使用仍待观察。

<a id="mcpp-members"></a>

## 2026-12-26　大型 MCPP 工作区的成员和用例

### 078　从工作区清单读取成员

通用目录扫描遗漏了第 4 层及更深的包。[成员发现](crates/ide-run/src/mcpp.rs)现在按根清单明确列出的路径读取成员，区分根包和虚拟根。未声明的示例目录不再混入该工作区的[自动运行配置](crates/ide-run/src/detect.rs)。虚拟根不生成整组构建、运行或清理入口，从[构建按钮](crates/ide-host/src/ops/build.rs)直接构建虚拟根时会提示先选择成员。

### 079　按包名或目录查找成员

[MCPP 面板](src/features/mcpp/Panel.tsx)通过[独立成员列表](src/platform/mcppWorkspace.ts)查找工程，显示可用成员数量和异常声明的原因。成员列表不再取决于是否隐藏了某个运行配置。工作区的[运行选择器](src/features/run/ConfigChooser.tsx)优先显示当前成员、固定项、最近使用和用户保存的配置，其他成员可以搜索或展开查看。

### 080　打开用例文件时只查所属成员

过去[加载运行列表](crates/ide-host/src/ops/run.rs)按顺序查询每个成员的用例，共用 5 秒的等待时间。现在基础配置先返回。展开“用例程序”、打开用例文件或恢复已选用例程序时，[运行窗口](src/features/run/store.ts)再请求该成员的程序和源文件。同一轮加载合并相同成员的请求。查询失败可重新展开，切换工程后丢弃旧回复。

### 081　释放空闲的工程服务

[工程宿主](crates/ide-host/src/ops/mcpp.rs)按成员协调启动，每个项目同时最多处理两个用例列表查询。工程服务空闲 60 秒后检查是否仍有请求或作业占用，空闲实例退出，下次需要时重启。语言服务按文档管理。

**078–081 的验证结果**

- 清单中声明的成员全部可见，包括第 4 层和第 5 层的成员。只浏览和搜索时，未观察到工程服务启动。外部修改清单后，列表会自动更新成员和异常原因。
- 两个成员含有同名用例程序时，从面板和行旁分别启动了对应成员的程序，均正常退出。空闲的工程服务退出后，已打开文件的 C++ 语言服务继续工作。
- 前端 383 项通过、9 项跳过。Rust 成员与运行配置 7 项、宿主 9 项通过，覆盖单条用例和 LLDB 调试。接口生成、前端类型检查和相关 Rust 包的 Clippy 检查通过。
- 当前仅支持显式成员路径。桌面验证覆盖 macOS，未覆盖大型工作区的完整冷启动和全部成员构建。

<a id="mcpp-updater"></a>

## 2026-12-26　应用内更新

### 082　接入 GitHub 版本检测、签名校验与应用内升级

接续 037–039。此前 MCPP 发布脚本关闭了更新产物和更新地址，用户需要手动前往 GitHub 下载新安装包覆盖。现在将 [Tauri 配置](src-tauri/tauri.conf.json)中的更新公钥替换为 MCPP 专属公钥（密钥 ID `C7B00BE51896957F`，私钥保存在 GitHub Actions Secret `TAURI_SIGNING_PRIVATE_KEY`），更新地址指向 `simewei/openidea-mcpp` 的 `releases/latest/download/latest.json`。

[窗口更新命令](src-tauri/src/commands/window.rs)和[后台更新协调](src-tauri/src/updates.rs)改为只读取当前配置的更新地址和 `OPENIDEA_UPDATE_ENDPOINT` 覆盖值，不再回退到上游的 CNB 镜像或 Nightly 通道。[更新源解析](src/platform/updateSource.ts)固定返回 `github`，[应用内更新提示](src/features/app/updates.tsx)和[更新设置页](src/features/settings/pages/updates.ts)隐藏了未启用的通道与镜像切换项，并同步清理 5 份多语言文案目录中的过期条目。

[发布打包脚本](.github/scripts/mcpp-release.mjs)在 macOS 完成深度本地签名后，额外打包 `OpenIDEA-MCPP-<version>-macos-aarch64.app.tar.gz` 并附带 `--app-version` 签名，同时保留 `.dmg` 供首次安装；Windows x64 在签名构建时启用更新产物并产出 `-setup.exe.sig`。[清单生成脚本](.github/scripts/mcpp-updater-manifest.mjs)读取双端签名与[发布说明](.github/mcpp-release.md)生成包含 `notes`、`notes.zh-CN` 及双端条目的 `latest.json`，由 [MCPP 发布工作流](.github/workflows/mcpp.yml)随 Release 一同发布。

**082 的验证结果**

- 前端 8 个相关文件共 218 项通过、9 项跳过，覆盖应用内更新交互、设置页、更新日志、多语言目录及 `latest.json` 生成脚本。TypeScript、Oxlint、Oxfmt、生产构建与 WebKit 兼容检查通过。
- Rust `openidea` 包更新相关 21 项通过，覆盖更新地址解析、MCPP 公钥配置校验及多窗口安装协调；`cargo fmt` 与 Clippy 检查通过。
- 使用本机生成的私钥通过 `scripts/tauri.ts signer sign --app-version 0.1.67` 对模拟双端安装包签名，核对签名头版本绑定与密钥 ID 一致，并生成了完整的 `latest.json`。
- 已安装的 `0.1.66` 及更早版本关闭了更新入口，需手动安装一次启用更新的新版本后，后续版本才可应用内升级。双端实际在线升级流程待下次通过 GitHub Actions 发出新版本后实机核对。

<a id="mcpp-calver"></a>

## 2026-12-26　日期版本号

### 083　改用 `YYYY.M.D-x` 日期版本号并切换至 `2026.12.26-1`

接续 082。OpenIDEA MCPP Edition 不再沿用上游 `0.1.x` 版本序列，改为贴近 `mcpp` 风格的日期版本号 `YYYY.M.D-x`（受 Cargo、Tauri 和 `tauri-plugin-updater` 的三段 SemVer 规则约束，末段序号以 `-` 连接且各数字段不含前导零，如 `2026.12.26-1`、`2026.12.26-2`、`2027.1.5-1`）。

[版本准备脚本](scripts/release-prepare.ts)新增 `YYYY.M.D-x`（兼容可选 `mcpp-v` / `v` 前缀）与日历日期校验，并改用完整的 SemVer 2.0 比较逻辑。[清单生成脚本](.github/scripts/mcpp-updater-manifest.mjs)同步收紧版本号正则，拒绝四段点分与前导零版本；[MCPP 工作流](.github/workflows/mcpp.yml)检查任务纳入 [release-prepare.test.ts](scripts/release-prepare.test.ts)。通过 `node scripts/release-prepare.ts 2026.12.26-1` 将 [Cargo.toml](Cargo.toml)、[Cargo.lock](Cargo.lock)、[package.json](package.json) 和 [tauri.conf.json](src-tauri/tauri.conf.json) 切换至 `2026.12.26-1`，并更新[发布说明](.github/mcpp-release.md)。

**083 的验证结果**

- 前端与脚本 5 个相关文件共 102 项通过，覆盖 `YYYY.M.D-x` 解析、日历与前导零校验、SemVer 排序及 `latest.json` 生成；TypeScript、Oxlint 与 Oxfmt 检查通过。
- Rust `openidea` 工作区按 `2026.12.26-1` 完成编译，[window.rs](src-tauri/src/commands/window.rs) 12 项用例通过，验证了配置版本合法性及 `0.1.66 < 2026.12.26-1 < 2026.12.26-2 < 2026.12.26-10 < 2026.12.27-1 < 2027.1.1-1` 的升级排序。
- 使用本机私钥为模拟 `2026.12.26-1` 双端产物签名并生成 `latest.json`，核对签名头 `version:2026.12.26-1` 及下载链接匹配 `mcpp-v2026.12.26-1`。
- 后续每次发版均需保留 `-x` 后缀，避免在同日发出无后缀版本导致 SemVer 判定顺序错位。

<a id="mcpp-build-sync"></a>

## 2026-12-26　同步终端构建与工作区共享结果

### 084　按构建步骤识别产物和源码

工作区可以把不同成员的产物放在同一个输出目录，程序的启动目录也可能相同。[构建记录读取](crates/ide-run/src/mcpp/result.rs)核对结果指针、结果文件和配置目录，再按 `steps.tsv` 的包序号、清单路径与包名匹配输出。[编译耗时](src/features/mcpp/compileTimes.ts)从计划目录读取日志，按输出目录匹配目标文件，按所属成员定位源码。未能确认归属的共享记录保留在工作区层。多平台合并记录暂不支持。

### 085　在终端构建后刷新相关成员

[工程宿主](crates/ide-host/src/ops/mcpp.rs)把工程服务的结果和清单通知与作业消息分开处理。[MCPP 面板](src/features/mcpp/builds.ts)合并重复通知，切回窗口时检查共享根和当前成员，窗口可见时每 3 秒补查一次。终端作业不会结束 IDE 发起的作业。构建完成后更新相关成员的摘要、模块和依赖，成员读取声明它的工作区锁文件。只有当前 C++ 文件仍报告模块缺失时，才在成功构建后重启其语言服务。若 `mcppls` 已找到接口而 `clangd` 仍在用占位文件，[模块刷新](src/features/mcpp/index.ts)会核对当前文档、构建记录和导入位置，最多再重试一次。

### 086　更新运行目标并保留其他成员的选择

[目标发现](crates/ide-run/src/detect/mcpp.rs)只从成功的本机开发构建补充脚本生成的程序。每轮发现复用同一份共享记录。实际运行时继续向 MCPP 获取启动命令。[运行列表](src/features/run/store.ts)只替换相关成员自动发现的程序，保留用户配置、已加载的用例和正在执行的任务。已选程序消失时回到“当前文件”。

**084–086 的验证结果**

- 在 macOS 桌面版打开双成员工作区。终端整组构建后，两个成员的同名源文件按目录区分，耗时与 Ninja 日志一致。单独构建一个成员时，另一个成员的选择和视图保持不变。编译失败或清理后，旧耗时消失。
- 新增模块后，打开的依赖图自动增加节点和导入连线。先写导入再创建接口，在终端构建成功后，编辑器自动清除模块缺失提示。终端构建先结束时，IDE 的并行作业继续运行，直到收到自己的完成通知。
- 前端 247 项通过，9 项跳过。Rust 成员和运行配置 7 项、宿主 8 项通过，含同名程序、未声明包、共享锁文件和实际具名程序启动。接口生成、前端类型检查、格式检查及相关 Rust 包的 Clippy 检查通过。桌面操作覆盖浅色和深色主题，未在 Windows、Linux 或 SSH 主机上实测。

<a id="mcpp-member-profiles"></a>

## 2026-12-26　成员构建配置、工具环境和共享依赖

### 087　为每个成员选择构建配置

[工具栏和面板](src/workbench/McppProfileSelect.tsx)共用配置选择器。默认沿用项目清单，选择 `dev` 或 `release` 后，[宿主](crates/ide-host/src/ops/mcpp.rs)向构建、运行、调试和用例传入明确的配置。这样，默认启用优化的项目也能切回开发配置。运行配置中手写的参数优先，程序参数仍放在 `--` 之后。[偏好](crates/ide-host/src/ops/mcpp/profile.rs)按工程和成员保存在 IDE 数据目录，切回“项目默认”即清除该成员的选择。

### 088　展开时检查构建环境

[构建环境](src/features/mcpp/Environment.tsx)区分清单要求、已安装的原生工具链和最近构建记录。点击工具可打开对应设置。面板复用[工具查询](crates/ide-host/src/ops/tools.rs)和[新建工程的工具链清单](crates/ide-host/src/ops/scaffold.rs)，使用工程所在主机的 MCPP 查询。工具没有提供版本时显示检测状态。

### 089　区分共享依赖与成员覆盖

[依赖读取](crates/ide-host/src/ops/mcpp.rs)识别内联声明和点号写法的工作区继承，显示工作区版本、成员声明、上一次解析的版本和来源。修改前提示清单、共享锁文件和成员数量。IDE 在同一项目中按锁文件所属目录排队，执行前检查是否有未保存的相关文件。操作结束后重新读取依赖。

### 090　清理前显示目录范围

[运行入口](src/features/run/mcpp.ts)在执行工作区的自动清理配置前显示目标目录，区分成员产物和根目录的共享产物。成员目录执行普通清理时，共享结果仍可用。界面不提供批量清理。

**087–090 的验证结果**

- 在 macOS 桌面版对默认使用 `release` 的成员选择 `dev`，实际构建记录为 `dev`。重开工程后选择仍生效。再把另一个成员改成 `release`，工具栏仍保留第一个成员的选择。浅色和深色主题均能查看配置，清理提示显示所选目录。
- 宿主 13 项通过，涵盖构建、运行、LLDB 断点、具名用例、单条调试、带空格的中文参数、共享依赖与受限模式。前端 278 项通过、9 项跳过。接口生成、类型检查和宿主 Clippy 检查通过。
- 配置选择器仅提供项目默认、`dev` 和 `release`。工具链和目标平台提供信息查看，尚未验证 Windows、Linux 和 SSH 主机上的配置切换。

<a id="mcpp-deep-ui"></a>

## 2026-12-26　按职责拆分 MCPP 工作台界面

### 091　将单一 MCPP 侧页拆分为多职责工具窗、构建标签、状态栏浮窗和设置页

此前工程成员、构建目标、依赖编辑、库搜索、模块关系、编译耗时、全局缓存和环境诊断全部塞在左侧一个分段标签侧页中，内容过长且操作割裂。现在按业务职责把这些界面深度集成到工作台各处，并移除了旧版单一侧页。

- **右侧上 · MCPP 工程**（[ProjectPanel.tsx](src/features/mcpp/ProjectPanel.tsx)）：负责工作区成员选择、不可用成员提示、构建配置切换、生命周期动作（`build`、`test`、`clean`、`fetch`）、构建目标和用例程序，和左侧项目文件树并排对照。
- **右侧下 · C++ 模块**（[ModulesPanel.tsx](src/features/mcpp/ModulesPanel.tsx)）：专注命名模块的接口、实现与导入引用，区分 `mcppls` 实时数据与构建记录，支持跟随当前打开的 C++ 文件自动高亮，顶栏直达编辑区[模块依赖图](src/features/mcpp/Diagram.tsx)。
- **底部左 · MCPP 包管理**（[PackagesPanel.tsx](src/features/mcpp/PackagesPanel.tsx)）：采用左右分栏，把已声明依赖和索引库搜索合并在一处。右侧宽屏展示依赖段落、清单版本、`mcpp.lock` 锁定版本、工作区继承或成员覆盖状态、版本更换与锁文件更新，以及包依赖上下游关系，顶栏直达包依赖图。
- **底部左 · 构建窗口编译耗时**（[CompileTimesView.tsx](src/features/mcpp/CompileTimesView.tsx)）：通过[构建标签扩展点](src/workbench/contributions/runDebug.ts)接入[构建窗口](src/features/build/BuildView.tsx)顶部内容标签，构建完成后可直接切换到「编译耗时」查看相对耗时条并点击跳转源码。
- **底部右 · MCPP 缓存**（[CachePanel.tsx](src/features/mcpp/CachePanel.tsx)）：独立管理缺失依赖获取、离线目录导入、缓存按类型占用分布和最大条目排行。
- **状态栏环境浮窗与独立设置页**（[EnvironmentStatus.tsx](src/features/mcpp/EnvironmentStatus.tsx)、[McppSettingsPage.tsx](src/features/mcpp/McppSettingsPage.tsx)）：在状态栏右侧常驻显示当前成员与配置，点击弹窗按需探测主机、工具链和工具状态；在[延迟设置页注册表](src/features/deferredSettingsPages.ts)中新增「设置 → 构建、执行、部署 → MCPP」，共用 `tools.mcpp.path` 配置。
- **入口衔接与文案**（[index.ts](src/features/mcpp/index.ts)、[en.json](src/platform/locales/text/en.json)、[zh.json](src/platform/locales/text/zh.json)）：原有右键菜单与命令分别路由到对应专职工具窗，成员切换在各 MCPP 视图间保持同步，依赖图顶栏新增多成员切换选择器。

**091 的验证结果**

- 前端相关 10 个用例文件共 251 项通过、9 项跳过，覆盖工具窗注册与受限模式收起、包管理双栏操作、模块导航、缓存离线导入、构建窗口编译耗时标签切换、状态栏延迟探测、中英文文案目录和 WebKit 兼容检查。
- TypeScript 类型检查、Oxlint（改动范围零告警）、Oxfmt 格式检查、Knip（新增文件零未使用导出）和 Vite 生产构建全部通过。
- 尚未在桌面端真实启动窗口截图验证深浅色主题与多成员工作区的实际拖拽交互。

### 092　移除设置页无效缓存按钮并修复 MCPP 列表行高压缩

接续 091。独立设置窗口不挂载工作台工具窗服务，[MCPP 设置页](src/features/mcpp/McppSettingsPage.tsx)中的「缓存与下载」按钮点击无响应，已移除该按钮。

同时，[包管理面板](src/features/mcpp/PackagesPanel.tsx)及其他 MCPP 滚动列此前缺少 `flex: none`，列表项较多时被弹性列压缩变扁，导致包简介与元信息被截断。现在为各滚动列子项补充 `flex: none`，把包管理左栏列表项改为多行布局（首行包名与版本，次行展示工作区继承、段落标签、锁文件版本、简介两行折行及索引与许可证），并适当放宽左栏默认宽度。

<a id="mcpp-workspace-symbols"></a>

## 2026-12-26　跨成员引用、导入和改名

### 093　按限定包名匹配共享编译结果

MCPP 的构建步骤可能写入 `namespace.name`。[产物归属](crates/ide-run/src/mcpp/result.rs)核对清单中的命名空间和包名，同时保留目录与成员声明检查。带命名空间的三个成员均能对应到实际计划。

### 094　从导出符号查找工作区调用方

[成员发现](crates/ide-run/src/mcpp.rs)从同一轮清单读取中提取直接路径依赖、继承路径和开发依赖。[查找用法](src/features/mcpp/symbols.ts)沿依赖关系找到调用方，复用文件搜索和 C++ 语法树筛选候选，再按语言服务返回的声明位置核实。模块接口上的[用法入口](src/editor/lsp/codeLens.ts)按需查询。最多同时核对两个文件，每轮最多额外加载 6 个尚未启动语言服务的成员。无法核实全部候选时提示结果可能不完整。

### 095　补全和快速修复使用公开的模块名

[自动导入](src/features/mcpp/moduleImports.ts)按成员依赖和模块图筛选候选。[模块声明解析](src/features/mcpp/moduleSyntax.ts)沿明确的分区再导出关系追到主接口。接受带导入提示的补全时，一次编辑完成符号和导入，保留同名候选供选择。

### 096　预览跨成员和分区改名

[模块改名](src/features/mcpp/moduleRename.ts)核对接口、实现、分区和使用方。改主模块名保留分区后缀，改单个分区名保留主模块名。[导出符号改名](src/features/mcpp/symbols.ts)复用确认过的引用。遇到未核实的位置、文件被替换或清单变化时停止准备编辑。范围为当前工作区中的已声明成员，外部仓库和宏生成代码未覆盖。

### 097　缩小跳转候选范围

[目录归属查询](src/platform/mcppWorkspace.ts)按目录向上查找，清单替换时重建路径表。[语法跳转](src/editor/lsp/syntaxFallback.ts)识别 C++ 模块文件，并按成员可见性筛选。[语言服务跳转](crates/ide-lsp/src/lib.rs)遇到成员内另一份同名实现时，核对实际导入的模块声明。

**093–097 的验证结果**

- 前端相关检查 355 项通过、9 项跳过。Rust 成员和配置 8 项、宿主共享结果 1 项、真实语言服务跳转 1 项、接口生成 2 项通过。类型、格式和相关 Rust 包的 Clippy 检查通过。
- 三成员工程中，从导出函数定位到 4 个调用点，含未打开的文件。分别应用函数、分区、主模块和结构体改名，涉及 5、2、7、3 个文件，每次修改后工作区构建均成功。另一份同名函数未变。接受分区导出符号的补全后，生成主模块导入并编译成功。
- 在 500 个模拟成员上每轮查询 10000 次文件归属，三轮均匹配，逐项扫描与按目录查找的中位耗时分别为 697 和 8 毫秒。仅测量归属查询。未验证完整大型工作区的冷启动或远程主机。

<a id="mcpp-member-pick"></a>

## 2026-12-26　修复未选成员时的 MCPP 成员选择器

### 098　统一内联成员选择列表并补齐空工作区反馈

接续 091–092。此前打开虚拟根工作区且尚未选定成员时，[ProjectPanel.tsx](src/features/mcpp/ProjectPanel.tsx) 把虚拟滚动列表包在 `flex: none` 分区里导致选项区塌陷不可见；同时 [shared.tsx](src/features/mcpp/shared.tsx) 的 `MemberPicker` 在成员数不超过 1 时直接隐藏，致使「MCPP 包管理」「C++ 模块」「MCPP 缓存」「编译耗时」只显示「选择 MCPP 工程」文字而没有任何可选项。

现在在 [shared.tsx](src/features/mcpp/shared.tsx) 中提供统一的 `MemberChooser` 内联成员列表，各 MCPP 面板在尚未选定成员时直接列出可搜索、可点击的成员按钮；当工作区没有可用成员时，明确展示原因、不可用成员清单与刷新按钮。同时在 [index.ts](src/features/mcpp/index.ts) 中让刷新重新探测成员，并允许打开或切换编辑器文件时自动选中所属成员。

<a id="mcpp-title-profile"></a>

## 2026-12-26　统一顶栏 MCPP 构建配置下拉样式

### 099　顶部工具栏构建配置改用无边框工具栏下拉控件

接续 087。顶部工具栏中的 MCPP 构建配置选择器此前直接复用表单样式的带框下拉框，放在灰色窗口标题栏上与相邻的无边框运行配置、分支和新建任务下拉按钮视觉割裂。现在为 [McppProfileSelect.tsx](src/workbench/McppProfileSelect.tsx) 增加 `variant="title"` 模式，改用与 CMake 配置和运行选择器一致的 `BarButton`（`variant="title"`）与 `Menu`，并在 [BuildTitleItem.tsx](src/features/build/BuildTitleItem.tsx) 中启用；侧栏表单内继续保持带框下拉框样式。

## 后续如何记录

每次逻辑变化在本节之前追加一条，并更新顶部索引。按上一条编号顺延。同一问题的后续修正引用前一编号，说明触发场景和新行为。一次提交包含多项独立变化时分条写，相关文件和验证结果可以合并列在该批次末尾。每次从上游合入或挑选修复后，同步刷新顶部的「上游提交指针」。

```md
## YYYY-MM-DD　改造主题

### 编号　具体变化

说明用户遇到的场景、原来的行为、修改原因和现在的处理方式。
列出关键源码的仓库相对链接，以及受影响的配置、兼容性或适用范围。
写明实际验证的操作、结果和仍待确认的部分。
```

在仓库根目录执行 `git log --oneline -- MCPP_CHANGELOG.md` 可查看记录随哪些提交进入仓库。执行 `git log -S '### 017　' -- MCPP_CHANGELOG.md` 可查找指定条目首次入库的提交。001–020 是首次集中补录，首轮实现可直接查看 `git show 6cf9ea3aa`。
