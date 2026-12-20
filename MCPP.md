# OpenIDEA MCPP Edition 本地开发

查阅[改造记录](MCPP_CHANGELOG.md)，了解每次逻辑调整的原因、实现位置、验证结果和适用范围。

桌面版默认使用 MCPP，保留 CMake、Make、外部命令和已有运行配置。新建窗口提供 MCPP、CMake 和空目录。MCPP 的“应用”和“模块库”都由官方 `mcpp new` 生成。

## 启动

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
| MCPP                                                                               | 创建、构建、运行项目和执行用例。使用项目指定的工具链，建议先确认它能编译 `import std;`                                                                 |
| [mcpp-ide](https://github.com/mcpp-community/mcpp-ide/releases/tag/v1.6.0)         | 建议使用 1.6.0。工程后端使用协议 2，提供作业事件、查库、添加依赖和调试启动信息。本机验证过的 0.2.0 走兼容路径，运行程序直接调用 MCPP                   |
| [mcppls](https://github.com/Sunrisepeak/mcpp-language-server/releases/tag/v0.25.0) | 用 0.25.0 完整服务包提供 C++ 补全、跳转和模块关系。确保 `mcppls serve` 能找到同一包内的运行器、语义资源和 clangd。缺失时沿用 clangd，模块关系需 mcppls |
| LLVM                                                                               | 本机调试使用 `lldb-dap`，推荐带调试信息的工程默认配置                                                                                                  |

## 使用

1. 打开包含 `mcpp.toml` 的目录。外部项目先检查 `build.mcpp` 等构建脚本，再决定是否信任。未信任项目禁止构建和添加依赖。
2. 同一目录有 `CMakeLists.txt` 时先选择构建系统。可通过“选择构建系统…”更改。决定保存在该目录的 `.openidea/build-system.local`。未选择时不会自动配置同目录的 CMake。
3. 在运行选择器中选择程序、`MCPP · build` 或 `MCPP · test`。构建按钮构建所选成员。选择“当前文件”后，工具栏、行旁和右键都按最近成员的入口文件选择程序。模块库文件没有独立的运行入口。
4. 点击左侧的 MCPP 图标，进入“库”，输入库名，选择版本并添加到项目。确认窗口会显示目标清单的完整路径。
5. 在“模块”页展开模块名，点击接口、实现或引用位置进入源码。打开 C++ 文件后也可用命令搜索“C++ 模块关系”。
6. 编辑 `mcpp.toml` 时，`mcpp-ide` 会根据未保存的内容提供补全、悬停说明和规则诊断。保存后，IDE 刷新运行目标。编辑其他 TOML 文件不启动 MCPP 清单服务。
7. 在“设置 → 编辑器 → 配色方案 → C/C++”中调整类型、模板参数、宏名、函数和成员的颜色。跨文件宏和条件编译的识别依赖语言服务。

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

“MCPP · test”运行整个成员。若工程服务列出了用例程序，打开对应的源文件可运行该程序。服务没有给出文件归属时，请在工具栏选择整组运行。此处选择的是用例程序，一个程序内部可能包含多条用例。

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

本机有 MCPP 工具链且 `mcpp-ide 1.6.x` 在 PATH 中时，可用前两条命令检查多程序启动和清单编辑。最后一条还需要可用的 mcpplibs 索引和子进程调试权限。

```sh
cargo test -p ide-host --test mcpp -- --ignored mcpp_named_programs
cargo test -p ide-lsp --test integration -- --ignored mcpp_manifest
cargo test -p ide-host --test mcpp -- --include-ignored --nocapture
```

## 在 Apple Silicon 上打包本地预览版

从上面两个服务的发布页取得 `mcpp-ide-1.6.0-openkal-bundle-all.tar.gz` 和 `mcppls-payload-0.25.0.tar.gz`，分别解包。第一个目录应包含 `bin/mcpp-ide`，第二个应包含 `payload.json`。在仓库根目录执行以下命令，两个路径换成各自的解包目录。

```sh
node scripts/mcpp-macos.ts /path/to/mcpp-ide-1.6.0-openkal-bundle-all /path/to/payload
```

生成的 `target/debug/bundle/macos/OpenIDEA MCPP Edition.app` 自带这两个服务，使用独立的开发版身份，关闭上游自动更新。该包供本机验证，未做发布签名或公证。MCPP、LLVM 和项目依赖仍从本机环境获取。

当前支持工程构建、整组用例和单个用例程序。单独启动用例程序后，可在结果窗口查看该程序的输出和状态。清理、打包及发布模式的单独用例执行仍通过终端处理。模块关系页需要支持 S3 的语言服务。开发版如遇 macOS 的调试授权提示，请在系统窗口中决定是否允许调试自己的程序。
