// Starting snapshots for #story only. The real game uses SCN entries and its
// own inventory, party, globals and SCE locals. No answers or rewards are seeded.
export const rehearsals=[
  {name:"玉蝉出牙环",city:"q05",code:"q05",id:1301,stage:30100,item:6303,flag:32785},
  {name:"玉蝉出牙环 · 无赝品",city:"q05",code:"q05",id:1301,stage:30100,flag:32785},
  {name:"毒龙胆",city:"q05",code:"q05",id:1302,stage:121200,partner:1,flag:32784},
  {name:"唐家堡餐厅 · 丁叔",city:"q05",code:"q05",id:515,stage:60300,partner:2,flag:32783},
  {name:"泪眼问花",city:"q01",code:"d",id:1803,stage:121200,flag:32776},
  {name:"摘星手套",city:"q01",code:"xn01",id:1802,stage:121200,item:8130,flag:32773},
  {name:"绣口锦心咒 · 起因",city:"q01",code:"b",id:1804,stage:30500,flag:32774},
  {name:"绣口锦心咒 · 追查",city:"q01",code:"b",id:1805,stage:30500,flag:32774,step:1},
  {name:"绣口锦心咒 · 传授",city:"q01",code:"b",id:1806,stage:30500,flag:32774,step:2},
  {name:"紫菁玉蓉膏 · 木剑",city:"q01",code:"x",id:1807,stage:121200,item:6322,flag:32775},
  {name:"紫菁玉蓉膏 · 龙葵",city:"q01",code:"b",id:1808,stage:121200,partner:2,flag:32775,step:1},
  {name:"紫菁玉蓉膏 · 民居",city:"q01",code:"d",id:237,stage:121200,flag:32775,step:2},
  {name:"紫菁玉蓉膏 · 璧山",city:"m01",code:"1",id:1001,stage:121200,flag:32775,step:3},
  {name:"紫菁玉蓉膏 · 合成",city:"q01",code:"b",id:1808,stage:121200,flag:32775,step:4},
  {name:"夜间潜行 · 永安当",city:"q01",code:"ba",id:1013,stage:30900,stealth:true},
  {name:"夜间潜行 · 雷州刺史府",city:"q09",code:"ca",id:131,stage:71000,stealth:true},
  {name:"行船 · 长江至镇江",city:"q17",code:"q17",id:1004,stage:20701,voyage:true},
  {name:"行船 · 镇江至蓬莱",city:"q17",code:"q17",id:1006,stage:21000,voyage:true}
];

export function prepareRehearsal(state,entry,game) {
  state.beginJourney(game);
  state.globals.set(32768,entry.stage);
  if (entry.step) state.globals.set(entry.flag,entry.step);
  if (entry.item) state.inventory.set(entry.item,1);
  if (entry.partner) state.membership(entry.partner,true);
  if (entry.voyage) {
    // Isolated practice party before Q17/1006 removes Changqing.
    for (const id of [1,4,3]) state.membership(id,true);
    for (const id of state.party) {
      const member=state.members[id];
      member.levels=Math.max(member.levels,13-game.heroes[id].level);
      member.current=null;
      state.learnByLevel(game,id);
    }
  }
}

export function outcome(state,entry,game,responses) {
  const changes=responses.map((v,i)=>(responses.length>1?"第"+(i+1)+"次":"")+(v?"已回应":"未回应"));
  const step=state.globals.get(entry.flag)??0;
  const names=["景天","雪见","龙葵","紫萱","长卿","花楹"];
  for (const [id,value] of Object.entries(state.favor))
    if (value) changes.push(names[id]+"好感"+(value>0?"+":"")+value);
  if (entry.item && !state.inventory.has(entry.item)) changes.push("交出"+game.items[entry.item].name);
  for (const [id,count] of state.inventory)
    if (id!==entry.item && count>0) changes.push("得到"+game.items[id].name);
  for (const id of state.recipes) changes.push("学会合成"+game.items[id].name);
  for (const id of state.members[0].learned)
    if (id===4103) changes.push("学会绣口锦心咒");
  if (step===(entry.step??0)) changes.push("支线未推进");
  else if (entry.flag===32774 && step<3 || entry.flag===32775 && step<5) changes.unshift("支线已推进");
  else changes.unshift("支线已结算");
  return changes.join(" · ");
}
