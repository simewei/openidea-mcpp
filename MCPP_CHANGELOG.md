# OpenIDEA MCPP Edition 改造记录

从分叉起点 `0fb62e04e` 开始，按发生顺序记录本仓库对 OpenIDEA 的改造。日常操作和构建命令见[本地开发说明](MCPP.md)。

| 日期       | 编号    | 改造内容                                              | 代码位置                         |
| ---------- | ------- | ----------------------------------------------------- | -------------------------------- |
| 2026-12-20 | 001–013 | [精简桌面版，接入 MCPP 工程与 C++ 语言服务](#edition) | 本地提交 `6cf9ea3aa`             |
| 2026-12-20 | 014–015 | [默认关闭拼写检查，补齐模块语法高亮](#modules)        | 本地提交 `12501b8c0`             |
| 2026-12-20 | 016     | [让函数调用里的命名空间也有颜色](#qualifiers)         | 同一提交 `12501b8c0`             |
| 2026-12-20 | 017–020 | [按主题解析颜色，统一预览、搜索和配色交换](#themes)   | 同一提交 `12501b8c0`             |
| 2026-12-20 | 021–026 | [多程序运行、语义配色和清单编辑](#targets)            | 接续 `12501b8c0`，按文件历史追溯 |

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

<a id="maintenance"></a>

## 后续如何记录

每次逻辑变化在本节之前追加一条，并更新顶部索引。按上一条编号顺延。同一问题的后续修正引用前一编号，说明触发场景和新行为。一次提交包含多项独立变化时分条写，相关文件和验证结果可以合并列在该批次末尾。

```md
## YYYY-MM-DD　改造主题

### 编号　具体变化

说明用户遇到的场景、原来的行为、修改原因和现在的处理方式。
列出关键源码的仓库相对链接，以及受影响的配置、兼容性或适用范围。
写明实际验证的操作、结果和仍待确认的部分。
```

在仓库根目录执行 `git log --oneline -- MCPP_CHANGELOG.md` 可查看记录随哪些提交进入仓库。执行 `git log -S '### 017　' -- MCPP_CHANGELOG.md` 可查找指定条目首次入库的提交。001–020 是首次集中补录，首轮实现可直接查看 `git show 6cf9ea3aa`。
