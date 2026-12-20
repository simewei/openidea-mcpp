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
4. 在命令搜索中选择“添加 MCPP 库…”。选成员、库和版本，确认清单路径。保存未提交到磁盘的清单后再添加。添加成功后构建，确认 MCPP 解析依赖。离线机器可从 `mcpp fetch --to` 导出的目录执行 `mcpp fetch --from <dir> --offline`。
5. 在受 mcppls 服务的 C++ 文件中搜索“C++ 模块关系”，选择接口、实现或引用位置。调试时选运行配置，在赋值后的下一行设断点，检查局部变量。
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
