import { lazyComponent } from "@/ui";
import { registerSettingsPage } from "@/workbench/contributions";

export const MCPP_SETTINGS_PAGE_ID = "build.mcpp";

export function activateSettingsPages(): () => void {
  return registerSettingsPage({
    id: MCPP_SETTINGS_PAGE_ID,
    title: "MCPP",
    group: "Build, Execution, Deployment",
    order: 356,
    projectScope: true,
    keywords: ["mcpp", "mcpp-ide", "mcppls", "toolchain", "cache", "C++", "module"],
    component: lazyComponent(() => import("./McppSettingsPage").then((m) => m.McppSettingsPage)),
  });
}
