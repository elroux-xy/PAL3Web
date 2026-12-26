import {node} from "./native-ui.js";
import {fieldPanel} from "./field-panel.js";
import {grantItem} from "./field-rewards.js";

// M18's scripts supply the cutscenes, but not the four successive prizes.
// SceneChallengeManager.UpdateWolf advances the counter even if a grant fails.
const cavePrizes=[80015,83012,8153,8154];

export function settleRound(owner,op,data,result) {
  if (owner.cancelled || !result || !result.won) return true;
  const {state,game,inventory}=owner;
  if (op===112) {
    const id=cavePrizes[state.caveWins++];
    if (id && game.items[id] && grantItem(inventory,id,game.items[id])) owner.onObtain?.(id,1);
    return true;
  }
  // Commit the complete ski haul or none of it. Never grant a model ID or
  // an item outside the local skee_sav.sv list.
  const pending=new Map(inventory),items=new Set(result.items);
  for (const id of items) {
    if (!data.prizes.includes(id) || !game.items[id]) throw Error("滑雪物品无效 "+id);
    if (!grantItem(pending,id,game.items[id])) return false;
  }
  for (const id of items) inventory.set(id,pending.get(id));
  for (const id of items) owner.onObtain?.(id,1);
  return true;
}

// One disposable screen per script owner. Reuse the title rounds but keep
// party, callback selection and field audio under story control.
export function storyMiniGames(box,api,game,sounds,music,paused) {
  let active;
  function cancel() {
    if (!active) return;
    active.abort.abort();
    active.panel.cancel();
    active.dialog.remove();
    active=null;
  }
  function pause(off) {
    if (!active) return;
    active.dialog.inert=off;
    active.panel.pause(off);
  }
  async function play(owner,op,callback) {
    if (active) throw Error("剧情小游戏仍在运行");
    const cave=op===112;
    const dialog=node(box,"div","storyRound gReplay");
    dialog.tabIndex=-1;
    dialog.setAttribute("role","dialog");
    dialog.setAttribute("aria-label",cave?"山洞初体验":"滑雪");
    const panel=fieldPanel(game,sounds,node(dialog,"div","nativePanel"));
    const status=node(dialog,"div","replayLoading","正在载入…");
    const abort=new AbortController(),signal=abort.signal;
    active={abort,dialog,panel};
    const current=()=>!signal.aborted && !owner.cancelled;
    pause(paused());
    try {
      const [{playRound},data,menu]=await Promise.all([
        import("./replay-round.js"),api(cave?"title/cave":"title/ski"),cave?null:api("title/menu")
      ]);
      if (!current()) return;
      // Do not start a reward-bearing round before the owning chapter has
      // installed its continuation scripts.
      for (const id of cave?Object.values(data.storyCallbacks):[callback]) {
        if (id>0 && !owner.programs[id]) throw Error("缺少小游戏回调 "+owner.scope+"/"+id);
      }
      const result=await playRound({api,panel,game,music,signal,status,dialog,story:true,paused,data},
        cave?0:2,menu?.hints[2]);
      if (!current() || !result) return;
      while (!settleRound(owner,op,data,result)) {
        const discard=await panel.open(({prompt,finish})=>{
          prompt("背包已满，是否放弃本次滑雪所得物品？",()=>finish(true),()=>finish(false));
        });
        if (!current()) return;
        if (discard) break;
      }
      return cave?data.storyCallbacks[result.won?"win":"lose"]:callback;
    } catch (error) {
      if (current()) throw error;
    } finally {
      if (active?.abort===abort) cancel();
    }
  }
  return {play,pause,cancel,get active(){return !!active;}};
}
