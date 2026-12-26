import {ScriptMachine} from "./sce.js";
import {GameState} from "./game-state.js";

// Optional rehearsal snapshots. Stage, prerequisite side-quest flags and props
// only. The local SCE controls the choices, awards, ties and actual endings.
// Q12/1003 calls M24/1007 only on the appropriate recollection branch.
export const events=[
  ["q01",1009,11100],["m03",1001,20300],["q17",1002,20700],["q17",1003,20700],
  ["q02",1101,20900],["q03",441,21000],["q03",1102,21000],["q05",1004,21600],
  ["q05",1301,30100,{},6303],["q01",309,30800],["q01",1015,31000],["q01",1012,31200],
  ["m08",1002,31400],["q06",1201,40400],["q06",1204,40400,{32780:3}],
  ["q06",1205,40400],["q06",1208,40400],["q07",1002,40700],["q07",1003,40700],
  ["q07",104,40700,{32769:1,32770:1}],["q07",1302,40700],["q08",1601,50700],
  ["q08",113,50801],["q08",1603,50900,{32789:1}],["q05",515,60300],["q05",511,60800],
  ["q09",212,70200],["q09",1301,70800,{},6302],["q09",1302,70800],
  ["m15",1001,71500],["m15",1003,71800],["q10",1301,80200],["q10",1302,80200,{32792:1}],
  ["q08",1004,80700],["m17",1002,90400],["q08",1009,100101],["q08",1010,100102],
  ["q11",1301,110100,{},null,"买竹哨"],["q11",1302,110100],
  ["q12",107,110400,{32794:1},6318],["q12",1301,110400,{},6301],["q12",1002,110400],
  ["q12",1003,110600],["q11",1301,110800,{32794:2},6210,"交玄天异果"],
  ["q13",103,120100,{32799:1}],["q13",127,120100],["q13",1301,120100],
  ["q14",1003,120600],["q14",1301,120900],["q14",1302,120900,{32796:1}],
  ["q01",1803,121200],["q01",1808,121200,{32775:4}],["q05",1302,121200],
  ["q15",109,130100,{32804:2}],["q15",1301,130100],
  ["m22",1005,130501],["m22",1006,130600],["m22",1007,130700],["m23",1001,140200],
  ["q16",105,140500,{32802:1}],["q16",124,140500,{32807:1}],["q16",1301,140500,{},6304],
  ["q16",1302,140500],["q16",1303,140500]
];

export const endings={end1:"雪见结局",end2:"龙葵结局",end3:"紫萱结局",end4:"花楹结局",end5:"完美结局"};

export function snapshot(regions,[city,id,stage,flags={},item],base) {
  const state=new GameState();
  state.favor={...base.favor};
  state.money=500;
  for (const row of regions[city][id].ops)
    if (row[1]===137) state.membership(row[2][0],true);
  state.globals.set(32768,stage);
  for (const [key,value] of Object.entries(flags)) state.globals.set(+key,value);
  if (item) state.inventory.set(item,1);
  return state;
}

// Preserve SCE 63 region switches before SCE 16 invokes another script. This
// isolated runner skips staging, not the comparisons or their byte offsets.
export async function runEvent(regions,state,city,id,ask,sound,signal) {
  let line="";
  const block=regions[city][id];
  const vm=new ScriptMachine(regions[city],(op,args)=>{
    if (op===63) {
      vm.scope=args[0].toLowerCase();
      vm.programs=regions[vm.scope]??{};
    }
    if (op===62) line=args[0].replace(/\\n/g," ").replace(/\\[ir]/g,"").trim();
    if (op===65 || op===76) return ask(op,args,line);
    // The playable encounter resolves op 80 itself. Only the rehearsal
    // supplies a result. Earlier forced encounters assume a victory.
    if (op===80) return args.includes(738)?ask(op,["决斗胜利","决斗落败"],"新仙界 · 重楼与景天决斗"):"win";
  },Math.random,state);
  vm.scope=city;
  vm.onFavor=sound;
  const cancel=()=>{vm.cancelled=true;};
  signal?.throwIfAborted();
  signal?.addEventListener("abort",cancel);
  try {
    if (block.ops.some(row=>row[1]===149)) {
      const dress=await ask(149,[6308,6309,6310],"将哪一件衣服交给龙葵？");
      if (vm.cancelled) return;
      state.inventory.set(6308+dress,1);
    }
    await vm.run(id);
    return vm.locals.get(city==="q01"?id:city+":"+id);
  } finally {
    signal?.removeEventListener("abort",cancel);
  }
}

export async function resolveEnding(regions,base,ask,sound,signal) {
  const state=snapshot(regions,["m24",1004,140900],base);
  // Respect a save that has already passed the forge. The flags were also
  // temporary dialogue variables earlier in the game.
  if (base.globals.get(32768)>=150100 && [32769,32770].some(k=>base.globals.get(k)===-1)) {
    for (const key of [32769,32770]) state.globals.set(key,base.globals.get(key)??0);
  } else {
    await runEvent(regions,state,"m24",1004,ask,sound,signal);
  }
  state.globals.set(32768,150600);
  await runEvent(regions,state,"q08",1026,ask,sound,signal);
  if (!state.ending && state.globals.get(32768)===150900) {
    state.globals.set(32768,151100);
    await runEvent(regions,state,"m25",1004,ask,sound,signal);
  }
  signal?.throwIfAborted();
  if (!state.ending) throw Error("原版脚本未进入结局");
  return state;
}
