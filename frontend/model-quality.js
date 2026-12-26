// This build uses the installed game's models even with a previous HD preference.
export const hdModels = false;
export function modelSelector(select) {
  select.replaceChildren(new Option("原版模型", "original"));
  select.disabled = true;
  select.title = "当前版本使用本机游戏模型";
}
