import { lazyPage } from "./lazyPage";
import type { PageSpec } from "./spec";

const GoPage = lazyPage("languages.go", () => import("../languages/LanguagePages").then((m) => m.GoPage));
const XcodePage = lazyPage("languages.swift", () => import("../languages/XcodePage").then((m) => m.XcodePage));
const MarkdownPage = lazyPage("languages.markdown", () =>
  import("../languages/MarkdownPage").then((m) => m.MarkdownPage),
);
const PrettierPage = lazyPage("languages.prettier", () =>
  import("../languages/FormatterPage").then((m) => m.PrettierPage),
);
const OxfmtPage = lazyPage("languages.oxfmt", () => import("../languages/FormatterPage").then((m) => m.OxfmtPage));
const BiomePage = lazyPage("languages.biome", () => import("../languages/FormatterPage").then((m) => m.BiomePage));
const DprintPage = lazyPage("languages.dprint", () => import("../languages/FormatterPage").then((m) => m.DprintPage));
const RuffPage = lazyPage("python.ruff", () => import("../languages/FormatterPage").then((m) => m.RuffPage));
const BlackPage = lazyPage("python.black", () => import("../languages/FormatterPage").then((m) => m.BlackPage));
const JsonSchemasEditor = lazyPage("languages.jsonSchemas", () =>
  import("./JsonSchemasBody").then((m) => m.JsonSchemasEditor),
);
export const LANGUAGES_GROUP = "Languages & Frameworks";

export const LANGUAGE_PAGES: PageSpec[] = [
  {
    id: "languages.swift",
    title: "Xcode",
    projectScope: true,
    defaultScope: "project",
    group: LANGUAGES_GROUP,
    order: 399,
    keywords: ["xcode", "xcode-select", "xcrun", "developer_dir", "sourcekit-lsp", "xcodebuild", "lldb-dap", "C++"],
    component: XcodePage,
  },
  {
    id: "languages.go",
    title: "Go",
    group: LANGUAGES_GROUP,
    projectScope: true,
    defaultScope: "project",
    order: 401,
    keywords: ["Go SDK", "GOROOT", "GOPATH", "gofumpt"],
    component: GoPage,
  },
  {
    id: "python",
    title: "Python",
    group: LANGUAGES_GROUP,
    order: 403,
    keywords: ["python", "ruff", "black"],
  },
  {
    // Global only, like IDEA's application-level Markdown settings.
    id: "languages.markdown",
    title: "Markdown",
    group: LANGUAGES_GROUP,
    order: 400,
    keywords: [
      "markdown",
      "default view mode",
      "live preview",
      "preview only",
      "preview layout",
      "stacked",
      "soft line breaks",
      "line breaks",
      "newline",
      "font size",
      "run commands",
      "code block",
    ],
    component: MarkdownPage,
  },
  {
    // IDEA's Schemas and DTDs › JSON Schema Mappings; project settings, so they can be shared.
    id: "languages.jsonSchemas",
    projectScope: true,
    defaultScope: "project",
    title: "JSON Schema Mappings",
    group: LANGUAGES_GROUP,
    order: 400.5,
    keywords: ["json", "yaml", "schema", "schemastore", "validation", "completion", "file match", "dtd"],
    sections: [
      {
        options: [
          {
            kind: "custom",
            label: "JSON Schema Mappings",
            keywords: ["Name", "Schema file or URL", "Files"],
            component: JsonSchemasEditor,
          },
        ],
      },
    ],
  },
  {
    id: "languages.prettier",
    projectScope: true,
    defaultScope: "project",
    title: "Prettier",
    group: LANGUAGES_GROUP,
    order: 403.5,
    keywords: ["formatter", "prettier", "markdown", "yaml", "css", "format on save", "node_modules"],
    component: PrettierPage,
  },
  {
    id: "languages.oxfmt",
    projectScope: true,
    defaultScope: "project",
    title: "oxfmt",
    group: LANGUAGES_GROUP,
    order: 403.6,
    keywords: ["formatter", "oxfmt", "oxc", ".oxfmtrc.json", "format on save", "node_modules"],
    component: OxfmtPage,
  },
  {
    id: "languages.biome",
    projectScope: true,
    defaultScope: "project",
    title: "Biome",
    group: LANGUAGES_GROUP,
    order: 403.7,
    keywords: ["formatter", "linter", "biome", "biome.json", "format on save", "node_modules"],
    component: BiomePage,
  },
  {
    id: "languages.dprint",
    projectScope: true,
    defaultScope: "project",
    title: "dprint",
    group: LANGUAGES_GROUP,
    order: 403.8,
    keywords: ["formatter", "dprint", "dprint.json", "format on save", "node_modules"],
    component: DprintPage,
  },
  {
    id: "python.ruff",
    projectScope: true,
    defaultScope: "project",
    title: "Ruff",
    group: LANGUAGES_GROUP,
    order: 403.3,
    keywords: [
      "formatter",
      "ruff",
      "python",
      "configuration directory",
      "pyproject.toml",
      "ruff.toml",
      "format on save",
      "fix on save",
      "safe lint fixes",
    ],
    component: RuffPage,
  },
  {
    id: "python.black",
    projectScope: true,
    defaultScope: "project",
    title: "Black formatter",
    group: LANGUAGES_GROUP,
    order: 403.4,
    keywords: ["formatter", "black", "python", "pyproject.toml", "tool.black", "format on save"],
    component: BlackPage,
  },
];
