import {GameState} from "./game-state.js";
import {ScriptMachine} from "./sce.js";
import {learners,teach} from "./crafting.js";
import {favorNames} from "./favor.js";

// These are route suggestions, never prerequisites or rewards. Each row uses
// the same state all the way through. A numeric step reuses the preceding city.
export const routes=[
  [32773,"渝州 · 逍遥客栈",121200,["q01/1802",1802],8130],
  [32774,"渝州 · 绣口锦心咒",30500,["q01/1804",1805,1806]],
  [32775,"渝州 · 紫菁玉蓉膏",121200,["q01/1807",1808,237,"m01/1001","q01/1808"],6322],
  [32776,"渝州 · 泪眼问花（有缘）",121200,["q01/1803"]],
  [32777,"宾化 · 许愿池与水灵兽",20900,["q02/1101"]],
  [32778,"镇江 · 无忧仙果",21000,["q03/441"]],
  [32779,"镇江 · 盐店",21000,["q03/1102"]],
  [32780,"德阳 · 绿波红露斩",40400,["q06/1201",1202,623,1204],6213],
  [32781,"德阳 · 鬼炼狂魔",40400,["q06/1205",1206,1250,1252]],
  [32782,"德阳 · 金创药",40400,["q06/1208"]],
  [32783,"唐家堡 · 餐厅与新当铺",60300,["q05/515"]],
  [32784,"唐家堡 · 毒龙胆",121200,["q05/1302"]],
  [32785,"唐家堡 · 玉蝉出牙环",30100,["q05/1301"],6303],
  [32786,"安宁村 · 白釉烛台",50300,["q07/1301"],6305],
  [32787,"安宁村 · 罐中小妖",50300,["q07/1302"]],
  [32788,"蜀山 · 天心海棠",50700,["q08/1601",117]],
  [32789,"蜀山 · 铃中精灵",50900,["q08/1602",1603]],
  [32790,"雷州 · 玉双龙首璜",70800,["q09/1301"],6302],
  [32791,"雷州 · 饮酒疯僧",70800,["q09/1302"]],
  [32792,"雷州 → 天门 · 双头鸟（废弃片段）",70800,["q09/1303","q10/1302"],null,[70800,80200]],
  [32793,"神界天门 · 天仙玉露",80200,["q10/1301"]],
  [32794,"蛮州 → 古城镇 → 蛮州 · 玄天异果",110100,["q11/1301","q12/107","q11/1301"],6210,[110100,110400,110800]],
  [32795,"蛮州 · 乾坤一掷",110100,["q11/1302"]],
  [32796,"蛮州 → 鬼界外围 → 蛮州 · 龙女飞天",110100,["q11/1303","q14/1302","q11/1304"],null,[110100,120900,121200]],
  [32797,"古城镇 · 兽面纹爵",110400,["q12/1301"],6301],
  [32798,"古城镇 · 悯农",110400,["q12/1302",1302,1302,1302,1302,1302]],
  [32799,"酆都 · 吸精蛊",120100,["q13/111",103,103]],
  [32800,"酆都 · 算命摊",120100,["q13/1301"]],
  [32801,"酆都 · 青蚨还钱",120100,["q13/127"]],
  [32802,"鬼界外围 → 安溪 · 还神丹",120900,["q14/1301","q16/105"],null,[120900,140500]],
  [32803,"雪岭镇 · 紫萱与毒菌",130100,["q15/1301"]],
  [32804,"雪岭镇 · 雪岭夫妻",130100,["q15/113",109,109,113]],
  [32805,"安溪 · 青瓷熏炉",140500,["q16/1301"],6304],
  [32806,"安溪 · 花楹梦中",140500,["q16/1303"]],
  [32807,"安溪 · 家仆",140500,["q16/123",124,101]],
  [32808,"安溪 · 前世夫妻",140500,["q16/1302"]],
  [32809,"蓬莱 · 宿营",21200,["m06/1201"]],
  [32810,"蓬莱 · 弟子",21200,["m06/1202"]],
  [32811,"霹雳堂 · 毒蒺藜",40400,["m09/1201"]],
  [32812,"锁妖塔 · 冰晶女",90400,["m17/1201",1201],6321],
  [32768,"神界天门 · 雪见欲赔偿汉龙纹青玉佩",80100,["q10/1002"]],
  [32768,"渝州 · 紫砂壶",10201,["q01/1901"]],
  [32768,"安宁村 · 万家卧室",50100,["q07/655",655]],
  [32820,"锁妖塔 · 降妖谱",90400,["m17/1003"]],
  [null,"酆都 · 莫子牙冶炼",120100,["q13/1409"]],
  [32768,"德阳 · 画饼女孩",40100,["q06/1001",1002,1001],null,[40100,40101,40102]],
  [32768,"酆都 · 离魂汤议价",120100,["q13/1001",117],null,[120100,120300]],
  [32768,"酆都 · 赵无延补购",120101,["q13/1005",117],null,[120101,120300]],
  [null,"安宁村 · 打苍蝇",50300,["q07/681"]],
  [null,"渝州 · 新安当",111000,["q01/1326"]]
].map(([flag,name,stage,steps,item,stages])=>{
  let city;
  const path=steps.map((key,i)=>{
    if (typeof key==="string") [city,key]=key.split("/");
    return {city,id:+key,stage:stages?.[i]??stage};
  });
  return {flag,name,path,item};
});

export function trialState(route,game,supply=true) {
  const state=new GameState();
  state.money=route.path[0].city==="q13" && route.flag===32768?30000:6000;
  if (route.path[0].id===1326) state.money=600000;
  for (const role of [1,2,3]) state.membership(role,true);
  if (supply) {
    if (route.item) state.inventory.set(route.item,1);
    const recipes=route.flag?game.medicine:route.path[0].id===1409?game.smelting:{};
    for (const id of Object.values(recipes).flat()) state.inventory.set(id,10);
  }
  return state;
}

// Work on a copy so closing a question cannot commit half a trade. The field
// preview supplies its own main-story stage, independent of the campaign.
export async function playStep(data,game,base,step,ask,service) {
  const {city,id,stage}=step;
  const state=Object.assign(new GameState(),structuredClone(base));
  if (stage!=null) state.globals.set(32768,stage);
  const lines=[],notes=[];
  const vm=new ScriptMachine(data.regions[city],async(op,args)=>{
    const [x,y]=args;
    switch (op) {
      case 62:lines.push(x.replace(/\\n/g," ").replace(/\\[ir]/g,"").trim());break;
      case 68:case 157:lines.push(x);break;
      case 63:vm.scope=x.toLowerCase();vm.programs=data.regions[vm.scope]??{};break;
      case 65:case 76:{
        const answer=await ask(op,args,lines);
        lines.push("› "+(op===76?(answer?x:"保持沉默"):args[answer]));
        return answer;
      }
      case 41:case 54:state.partyCommand(game,op,args);break;
      case 51:
        if (state.learn(game,x,y)) notes.push(favorNames[x]+"习得"+game.skills.find(s=>s.id===y).name);
        break;
      case 111:{
        const roles=learners(state,x);
        if (!roles.length) {notes.push("没有可学习的队员");break;}
        const role=await ask(op,[x,roles],lines);
        if (teach(state,role,x)) notes.push(favorNames[role]+"学会炼制"+game.items[x].name);
        break;
      }
      case 103:case 105:case 146:{
        const chat=await service?.(op,state,x);
        if (chat) await vm.run(chat);
        break;
      }
    }
  },Math.random,state,game);
  vm.scope=city;
  const signed=n=>(n>0?"+":"")+n;
  vm.onFavor=(role,n)=>notes.push(favorNames[role]+"好感"+signed(n));
  await vm.run(id);
  if (state.money!==base.money) notes.push(signed(state.money-base.money)+" 文");
  for (const key of new Set([...base.inventory.keys(),...state.inventory.keys()])) {
    const diff=(state.inventory.get(key)??0)-(base.inventory.get(key)??0);
    if (diff) notes.push(game.items[key].name+" "+signed(diff));
  }
  return {state,notes,lines};
}

// For a played event, use only the branch belonging to this visit. Never
// advance the world or issue a reward while assembling the NPC's lines.
export async function refreshTalks(data,world,party,stage,overrides) {
  const hall=world.info.city==="Q01" && /^1N01[A-E]$/.test(world.info.code);
  const programs=hall?data.regions.q01:data.dialogues[world.info.city.toLowerCase()];
  if (!programs) return;
  const globals=new Map(party.globals);
  globals.set(32768,stage??party.flightPreview??globals.get(32768)??0);
  for (const [key,value] of overrides) if (typeof key==="number") globals.set(key,value);
  for (const actor of world.people.children) {
    const talk=actor.userData.talk,script=programs[talk?.script];
    if (!script) continue;
    const policy=hall && script.ops.some(([,op])=>op>=120 && op<=123);
    if (!policy && !script.ops.some(([,op,[x]])=>op>=6 && op<=11 && x>=32773 && globals.has(x))) continue;
    const lines=[];
    const vm=new ScriptMachine(programs,(op,[x])=>{
      if (op===62) lines.push(x.replace(/\\n/g,"\n").replace(/\\[ir]/g,"").trim());
    },Math.random,{globals,pawn:party.pawn,pawnInvestment:party.pawnInvestment});
    await vm.run(talk.script);
    actor.userData.talk={...talk,pages:lines.length?[lines]:[]};
  }
}
