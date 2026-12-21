# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

OpenIDEA MCPP Edition is a Tauri desktop application with a React interface. The MCPP release workflow packages it for macOS on Apple silicon and Windows x64.

## Users

- C++ developers working on MCPP applications, libraries and multi-member workspaces.
- Developers moving between MCPP and CMake projects who want familiar IDE keymaps and tools.

## Product Purpose

Open a folder containing `mcpp.toml`, navigate C++ modules, manage package dependencies and run or debug a program in the same window. The default workbench combines OpenIDEA’s editor, Git, terminal and remote tools with MCPP project support.

## Positioning

The [project overview](README.md) describes this edition and its relationship to upstream OpenIDEA. The [MCPP guide](MCPP.md) covers build system selection, toolchain setup, project commands and LLDB debugging.

## Operating Context

- Long sessions in one desktop window: the editor in the middle, tool windows docked around it, and keyboard-first navigation (Search Everywhere, Find Action, Go to Class/File/Symbol).
- Local projects, and remote development over SSH or in dev containers through the `openidea-server` backend.
- Agent tasks running alongside the developer's own work, with diff review and permission prompts.
- Built-in themes: Islands Light (the default), Islands Dark, High Contrast, Solarized Light and Solarized Dark, with an option to follow the OS's light or dark mode. Users can import IntelliJ themes and `.icls` colour schemes, and plugins add more themes.

## Capabilities and Constraints

Hard constraints future work must preserve:

1. The default keymap and interaction habits stay the same as IDEA's.
2. All user-visible text is written in English and must also have a Chinese translation, through the text catalog (`T`, translated `aria-label`).
3. WebKit floor is Safari 15.4 (macOS 12). No regex lookbehind or `v` flag, no import attributes, and no newer runtime APIs in startup code. `scripts/check-webkit.ts` enforces this.
4. Design tokens in `src/styles/tokens.css` are the public theme API for plugins. Components use tokens only and never colour literals. A new token needs a value for every theme variant, and the docs must be regenerated with `pnpm gen:theme-docs`.
5. Every user operation is an action with a stable id, reachable from the keyboard and Find Action, not only by mouse.
6. No emoji as icons or decoration, in the UI or in user-visible text. Icons come from the `src/ui/icons.tsx` registry.
7. Performance (startup, memory, idle CPU) is the core selling point. UI work must not slow it down.

Other facts:

- Plugins are sandboxed WebAssembly components that add actions, completion, quick fixes, tool windows, custom editors, themes, file icons and languages. The plugin API is still a preview.
- UI is built from the primitives in `src/ui/` (Button, Dialog, Popup, Menu, List, Tree, Tabs and others). Workbench pieces come from contributions, not custom layout.

## Brand Commitments

- OpenIDEA MCPP Edition uses `src/assets/openidea-logo.svg`. Run `pnpm gen:icons` to rebuild desktop icons and documentation assets. The edition wordmarks in `src-tauri/icons/source/` are `openidea-wordmark-mcpp.svg` and `openidea-wordmark-mcpp-dark.svg`. The [upstream project](https://github.com/l0ng-ai/openidea) maintains its own branding and releases.
- Not affiliated with JetBrains. IntelliJ IDEA is a trademark of JetBrains s.r.o.
- Voice is plain, short and factual. It states measurements with their conditions rather than superlatives.

## Evidence on Hand

- [MCPP change log](MCPP_CHANGELOG.md) records the scope and results of project and desktop checks.
- [Release workflow](.github/workflows/mcpp.yml) defines the supported installer targets.

## Product Principles

1. **Familiar first.** Existing IDEA habits must keep working. New behaviour must not break that muscle memory.
2. **Speed is a feature.** Every surface is judged by how much it costs in startup time, memory and responsiveness.
3. **Keyboard reachable.** If something can be done, it is an action that can be found and bound.
4. **Agents work inside the IDE.** Agent work is reviewed and controlled with the IDE's own tools: diffs, worktrees and permissions.
5. **Themeable by contract.** Visual decisions go through tokens that themes and plugins can rely on.

## Accessibility & Inclusion

- Use real `<button>` and `<input>` elements or the primitives that render them. Every icon-only button has a translated `aria-label`.
- Keep focus visible and predictable. Dialogs and popups return focus to where it came from.
- A dark high-contrast theme (`dark-hc`) ships and must be kept working.
