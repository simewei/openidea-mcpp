# OpenIDEA MCPP Edition 本地开发

[项目介绍](README.zh-CN.md) · [下载 MCPP 版](https://github.com/simewei/openidea-mcpp/releases/latest) · [改造记录](MCPP_CHANGELOG.md)

桌面版默认使用 MCPP，保留 CMake、Make、外部命令和已有运行配置。新建窗口提供 MCPP、CMake 和空目录。MCPP 的“应用”和“模块库”都由官方 `mcpp new` 生成。

使用 MCPP 功能需要 **MCPP 2026.12.20.2 或更高版本**。在工程所在主机执行 `mcpp --version` 查看版本。新建项目使用 PATH 中的命令。已有工程可到“设置 → 语言和框架 → 语言服务器 → MCPP”指定 `mcpp` 的路径。旧版或无法读取版本时，先升级或更正路径，再重新检查。CMake 工程和普通文件编辑可独立使用。

## 第一次创建项目

在“新建项目”中选择 MCPP，查看“MCPP 环境”。缺少命令行工具或本机工具链时，窗口会展开“安装 MCPP 和编译器”。每条命令都可以单独复制，确认内容后在终端运行。远程工程请在远程主机操作。

1. 缺少 `mcpp` 时，macOS 和 Linux 使用官方安装脚本。Windows 在 PowerShell 中先安装 xlings，再运行 `xlings install mcpp -y`。已有 xlings 时可直接安装 MCPP。打开新终端执行 `mcpp --version`。
2. 用 `mcpp toolchain list` 查看本机编译器。可以让首次构建自动下载，或按引导提前安装。macOS 用 `mcpp toolchain install llvm 22`，Windows 和 Linux 用 `mcpp toolchain install gcc 16`。已有可用工具链时跳过这一步。
3. 点击“重新检查”。如果终端能运行 `mcpp`，但 IDE 依旧找不到它，请完全退出并重新打开 IDE。工具链列表读取失败时，可在终端手动检查。新建窗口会显示当前版本，检测到符合要求的 `mcpp` 后才允许创建。

正式安装包提供 `mcpp-ide` 和 `mcppls`，这两个服务分别负责工程工具和 C++ 代码补全。安装说明见 [MCPP 官方指南](https://github.com/mcpp-community/mcpp#install)。

创建应用后，选择 `MCPP · run`，点击运行。创建模块库后，选择 `MCPP · build` 进行构建。

## 打开 Go 工程

打开含有 `go.mod` 或 `go.work` 的目录。IDE 会识别模块和主程序，并提供 `go run` 和 `go test` 运行配置。默认使用 PATH 中的 Go，也可以在“设置 → 语言和框架 → Go”选择 SDK 和设置 GOPATH。

Go 语言服务器默认关闭。需要代码补全、跳转和诊断时，在“设置 → 语言和框架 → 语言服务器 → Go”中勾选“使用 gopls”，然后点击“应用”。可以全局开启，也可以只为当前项目开启。缺少 `gopls` 时，可以在同一页安装或指定可执行文件路径。

## 从源码启动 IDE

沿用仓库的 `mise.toml` 和 [开发环境说明](docs/zh/contribute/setup.mdx)。在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

在“设置”中搜索“语言服务器”，先检查 MCPP、mcpp-ide 和 mcppls。也可以在启动 IDE 的终端检查工具。

```sh
mcpp --version
mcpp toolchain list
mcpp-ide self-check --json
mcppls --version
```

| 工具                                                                               | 用途与版本                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MCPP                                                                               | 最低版本 2026.12.20.2。创建、构建、运行项目和执行用例，使用项目指定的工具链                                                                            |
| [mcpp-ide](https://github.com/mcpp-community/mcpp-ide/releases/tag/v1.6.0)         | 建议使用 1.6.0。工程后端使用协议 2，提供作业事件、查库、添加依赖和调试启动信息。本机验证过的 0.2.0 走兼容路径，运行程序直接调用 MCPP                   |
| [mcppls](https://github.com/Sunrisepeak/mcpp-language-server/releases/tag/v0.25.0) | 用 0.25.0 完整服务包提供 C++ 补全、跳转和模块关系。确保 `mcppls serve` 能找到同一包内的运行器、语义资源和 clangd。缺失时沿用 clangd，模块关系需 mcppls |
| LLVM                                                                               | 本机调试使用 `lldb-dap`，推荐带调试信息的工程默认配置                                                                                                  |

## 使用

1. 打开包含 `mcpp.toml` 的目录。外部项目先检查 `build.mcpp` 等构建脚本，再决定是否信任。未信任项目禁止构建和添加依赖。
2. 同一目录有 `CMakeLists.txt` 时先选择构建系统。可通过“选择构建系统…”更改。决定保存在该目录的 `.openidea/build-system.local`。未选择时不会自动配置同目录的 CMake。
3. 在运行选择器中选择程序、`MCPP · build`、`MCPP · test` 或 `MCPP · clean`。构建按钮构建所选成员。选择“当前文件”后，工具栏、行旁和右键都按最近成员的入口文件选择程序。模块库文件没有独立的运行入口。
4. 点击左侧的 MCPP 图标，进入“库”，输入库名，选择版本并添加到项目。确认窗口会显示目标清单的完整路径。
5. 在“模块”页展开模块名，点击接口、实现或引用位置进入源码。打开 C++ 文件后也可用命令搜索“C++ 模块关系”。
6. 编辑 `mcpp.toml` 时，`mcpp-ide` 会根据未保存的内容提供补全、悬停说明和规则诊断。保存后，IDE 刷新运行目标。编辑其他 TOML 文件不启动 MCPP 清单服务。
7. 在“设置 → 编辑器 → 配色方案 → C/C++”中调整类型、模板参数、宏名、函数和成员的颜色。跨文件宏和条件编译的识别依赖语言服务。

## 首次打开工程时识别模块

在已信任的 MCPP 工程中打开 C++ 文件，`mcppls` 会先离线读取编译配置。工具链和依赖齐全时，可以直接使用模块补全和跳转。读取配置期间，编辑器会等 MCPP 核对暂时找不到的模块，其他语法错误照常显示。

如果工程指定了本机缺少的工具链或依赖，通知会说明缺少的内容。点击“下载并继续”，允许 MCPP 这一次联网获取所需文件。下载后，`mcppls` 会自动刷新当前成员的模块。关闭通知可以继续编辑，之后也能在通知列表里找到它。读取配置可能执行工程的 `build.mcpp`，请先确认来源可信。

## 补上缺少的模块导入

例如，`src/score.cppm` 声明了 `export module score;`，并导出函数 `export int bonus(int n);`。在 `main.cpp` 写下 `bonus(21)` 后，如果编辑器提示 `bonus` 未声明，把光标放到函数名上，按 `Alt+Enter`（macOS 为 `⌥↵`），选择从 `score` 导入 `bonus`。编辑器会在现有导入之后插入 `import score;`。多个模块导出同名符号时，按模块名选择。

这个操作适用于已信任的 MCPP 成员中的 C++ 源文件和模块文件。IDE 根据当前成员的符号索引和模块图查找主接口，再核对源码中的导出声明。索引尚未收录的符号、仅在分区中导出的符号和外部包暂不提供建议。

## 重命名模块

把光标放在 `export module score;` 或 `import score;` 的模块名上，按 `Shift+F6`，输入 `game.score`。预览会列出当前成员中的接口、实现和导入。核对文件后点击“执行重构”。模块分区和跨成员引用不支持这项操作。

## 清理构建产物

在“构建”菜单点击“清理 MCPP 构建产物”，清理工具栏所选配置对应的成员。选择“当前文件”时，清理该文件所属的成员。也可以在运行选择器中选中对应成员的 `MCPP · clean`，点击运行。

IDE 在该成员目录执行 `mcpp clean`，删除整个 `target/`，保留全局缓存。结果显示在“运行”窗口。清理成功后，IDE 会刷新运行目标和该成员的 MCPP 面板。

## 查看编译耗时

打开“MCPP 工程 → 项目 → 编译耗时”，点击模块名或源文件即可打开源码。每行显示这个文件最近一次实际编译的时间，按耗时从长到短排列。增量构建会沿用未重编文件的历史记录，多项编译可能同时进行。

构建成功后，IDE 会刷新当前成员的面板。如果当前 C++ 文件仍报 `module_not_found`，IDE 会重启该成员的 `mcppls`，让它重新读取编译数据库。

## 查看编译错误

在“构建”窗口选中错误，点击“跳转到源代码”旁的文件和行号即可打开报错位置。详情会保留编译器原文。遇到缺少分号、名称未声明、找不到模块或头文件时，还可以查看对应的修改建议。

## 编辑 build.mcpp

文件名为 `build.mcpp` 时，编辑器沿用当前主题的 C++ 语法颜色。信任工程并选择 MCPP 后，与 `mcpp.toml` 同目录的构建脚本还会收到两类提示。

- `mcppls` 按构建程序的编译配置检查 C++ 语法和类型，识别模块、命名空间和函数。例如 `int value = ;` 会在分号处提示缺少表达式。
- `mcpp-ide` 复用该成员的清单服务，检查 MCPP 专用规则。例如 `mcpp::cxxflag("-Iinclude")` 会提示使用 `mcpp::include_dir`。

编辑中的内容无需先保存。构建脚本的应用策略保持 `manual`，编辑时的诊断和实际应用构建脚本是两个操作。首次获取构建数据库可能编译并执行磁盘上的脚本，请只信任来源可靠的工程。

## 多程序与用例

例如，给已有工程的两个入口分别取名。目标名可以和文件名不同。

```toml
[targets.gateway]
kind = "bin"
main = "src/bin/server.cpp"

[targets.player]
kind = "bin"
main = "src/bin/client.cpp"
```

从 `server.cpp` 运行会选中 `gateway`，从 `client.cpp` 运行会选中 `player`。多个目标共用入口时，可从候选列表中选择。运行和调试共用目标名。在配置中写 `run gateway -- --port 8080` 可以把参数传给服务端。

没有显式目标的普通应用沿用 `src/main.cpp`。对于 `build.mcpp` 动态产生的程序，先构建，再从工具栏选择最近一次本机开发构建记录中的程序。没有入口文件信息时，IDE 不会根据文件名猜测。

“MCPP · test”运行整个成员。工程服务列出用例程序后，可以从对应源文件运行该程序。比如下面两条用例写在同一个 `tests/network.cpp` 里。

```cpp
import mcpplibs.mtest;
using namespace mcpplibs::mtest;

UTest connect{"network connect", [] { expect(eq(1 + 1, 2)); }};
UTest slow{"network connect slow", [] { expect(eq(1 + 1, 3)); }};
```

点击第 4 行旁的运行图标，选择运行或调试，只会执行 `network connect`。运行整个程序后，打开结果树的“显示已通过”，可以看到两条用例和各自的耗时。双击失败项可跳到第 5 行，查看预期值 3 和实际值 2。改完后，点击“重新运行失败的测试”即可单独重跑第二条。

行旁入口识别声明行上直接写出名称的 `UTest`。本机程序需支持 mtest 协议 1。动态生成的用例可以先运行程序，再从结果树选择。普通程序按退出码显示结果。

## 调试本机程序

选择带调试信息的开发配置，在赋值语句的下一行点击行号，再点工具栏的“调试”。程序暂停后，在调用栈中选择当前源文件，在局部变量和监视窗口查看该行执行前的值。单步执行后可以核对下一行的值。控制台可能在值前附带类型与表达式编号。

## MCPP 工具窗口

信任工程并选择 MCPP 后，左侧工具栏显示 MCPP。多成员工程可在顶部切换成员。右键成员目录或 `mcpp.toml`，选择“管理 MCPP 依赖…”会直接打开该成员的“项目”页。

| 页面 | 可以做什么                                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 项目 | 查看构建目标、工具链、上次构建结果和直接依赖。展开普通依赖，选择新版本并点击“更换版本”。同一行还可更新锁文件或移除依赖。                                       |
| 库   | 按索引、库名或关键字搜索。选中一个库可查看用途、许可证、仓库和可选版本。每次最多列出 100 项，可继续输入缩小范围。                                              |
| 模块 | 查看 C++ 模块和包关系。选中 C++ 文件时优先使用 `mcppls` 的接口、实现和导入位置。没有实时数据时使用 `mcpp-ide` 的构建结果。首次使用若为空，请先构建，再点刷新。 |
| 缓存 | 查看共享缓存占用、分类和大项。缺包时点击“获取缺失的依赖”，或选“导入离线依赖…”，指定 `mcpp fetch --to` 导出的完整目录。                                         |

### 模块依赖图

点击“MCPP 工程 → 项目 → 模块依赖图”。图里每个节点代表一个命名模块。若 `sime.infra.observability` 的接口导入了 `sime.infra.base`，箭头便从前者指向后者。默认只看工程内的模块，勾选“包含外部模块”可一并查看构建记录中的标准库和第三方命名模块。点击模块可打开源码。查找具体文件的引用位置，请用左侧“模块”列表。

### 包依赖图

点击“MCPP 工程 → 项目 → 包依赖图”。包名下方显示版本，箭头从声明依赖的包指向它请求的包。图和左侧“软件包”列表使用同一份数据。若工程已有 `target/.build-mcpp/graph.json`，窗口会标明“上次包解析结果”。没有该记录时只画 `mcpp.toml` 中的直接依赖，底部标明数据范围。

两张图都可搜索名称，匹配项旁边显示直接依赖和直接使用它的节点。按回车聚焦首个匹配项。每个成员各有两个独立标签。改动后重新构建，再点刷新。视图最多绘制 300 个节点，超出范围时先按依赖成对选择，搜索在截取前执行。

### 依赖版本

清单数字是项目声明的版本或约束。`mcpp.lock` 旁的数字是上次解析记录，不能据此判断本机缓存是否完整。开发依赖不显示锁文件版本。带特性、路径、Git、工作区继承、开发和构建依赖都可以点击后打开清单手动修改。

先保存 `mcpp.toml` 和 `mcpp.lock`。更换版本会改写清单，更新锁文件会在现有约束内重新解析，可能需要联网。移除前请核对成员、包名和版本。换版或移除后重新构建，核对解析结果。

## 维护

默认桌面编译只引入 C++ 所需的语法包和共享工具。`full` 用于构建上游的完整后端接口，供 `pnpm gen:bindings` 更新共享绑定。默认桌面版不注册数据库、Notebook 和移动预览命令。修改接口后用生成脚本刷新声明。

```sh
cargo check -p openidea
pnpm build
cargo test -p ide-host --test mcpp
cargo test -p ide-run --lib mcpp
cargo test -p ide-lsp --test integration -- mcpp c_family_files_use_sourcekit
```

下面的命令需要 MCPP 工具链和 PATH 中的 `mcpp-ide 1.6.x`。第二条还需要 `mcppls 0.25.0`，用于检查清单和构建脚本编辑。最后一条需要可用的 mcpplibs 索引和子进程调试权限。

```sh
cargo test -p ide-host --test mcpp -- --ignored mcpp_named_programs
cargo test -p ide-lsp --test integration -- --ignored mcpp_
cargo test -p ide-host --test mcpp -- --include-ignored --nocapture
```

## 在 Apple Silicon 上打包本地预览版

从上面两个服务的发布页取得 `mcpp-ide-1.6.0-openkal-bundle-all.tar.gz` 和 `mcppls-payload-0.25.0.tar.gz`，分别解包。第一个目录应包含 `bin/mcpp-ide`，第二个应包含 `payload.json`。在仓库根目录执行以下命令，两个路径换成各自的解包目录。

```sh
node scripts/mcpp-macos.ts /path/to/mcpp-ide-1.6.0-openkal-bundle-all /path/to/payload
```

生成的 `target/debug/bundle/macos/OpenIDEA MCPP Edition.app` 自带这两个服务，使用独立的开发版身份，关闭上游自动更新。该包供本机验证，未做发布签名或公证。MCPP、LLVM 和项目依赖仍从本机环境获取。

当前支持工程构建、清理、整组用例和单个用例程序。单独启动用例程序后，可在结果窗口查看该程序的输出和状态。打包及发布模式的单独用例执行仍通过终端处理。模块关系页需要支持 S3 的语言服务。开发版如遇 macOS 的调试授权提示，请在系统窗口中决定是否允许调试自己的程序。
