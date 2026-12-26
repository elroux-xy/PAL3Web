import {node,button} from "./native-ui.js";
import {menuScrollFeedback} from "./menu-scroll.js";
import {pawnPanel} from "./pawn-panel.js";
import {flyGame} from "./fly-game.js";
import {grade,previewDividend} from "./pawnshop.js";
import {assetURL} from "./resources.js";
import {lesson,donate,wish} from "./crafting.js";
import {craftPanel} from "./craft-view.js";
import {routes,trialState,playStep} from "./small-events.js";
import {favorSound} from "./favor.js";

export function eventPanel(host,game,play,field=null) {
  const dialog=node(host,"dialog","favorPanel eventPanel");
  menuScrollFeedback(dialog,play);
  const header=node(dialog,"div","favorHeader");
  node(header,"h2","",field?"本场事件 · "+field.scene.toUpperCase():"小事件 · 连续试演");
  button(header,"关闭",()=>dialog.close());
  const body=node(dialog,"div","favorBody");
  const stop=new AbortController();
  let data,route,state,steps,index,pending,changed=false;
  const value=()=>state.globals.get(route.flag)??0;
  const note=text=>node(body,"p","favorNote",text);
  const summary=text=>node(body,"p","favorResult",text).setAttribute("role","status");
  function clear() {
    body.replaceChildren();
    dialog.scrollTop=0;
  }
  function transcript(lines) {
    if (!lines.length) return;
    const box=node(body,"div","eventLines",lines.join("\n\n"));
    box.scrollTop=box.scrollHeight;
  }
  function ask(op,args,lines) {
    clear();
    transcript(lines);
    const [x,roles]=args;
    if (op===111) note("选择学习"+game.items[x].name+"的队员");
    const choices=op===76?[x,"保持沉默"]:op===111?roles.map(id=>lesson(id,x)):args;
    const row=node(body,"div","favorChoices");
    return new Promise((resolve,reject)=>{
      pending=reject;
      choices.forEach((label,i)=>button(row,label,()=>{
        pending=null;
        clear();
        resolve(op===76?1-i:op===111?roles[i]:i);
      }));
      row.firstChild.focus({preventScroll:true});
    });
  }
  function pool() {
    if (route.flag!==32777 || !value()) return;
    note("许愿池 · 已投入 "+(state.wishMoney??0)+" 文");
    if (state.wishReward) return note("水灵兽已赐福 · 景天"+(state.wishReward===5?"速":"运")+" +2");
    const row=node(body,"div","favorActions");
    if (state.wishMoney>=5000) {
      for (const stat of [5,6]) button(row,stat===5?"速 +2":"运 +2",()=>{
        if (wish(state,stat)) {changed=true;draw();}
      });
    } else for (const n of [1,10,100]) button(row,"投入 "+n+" 文",()=>{
      const item=donate(state,n);
      if (item===null) return draw("钱不足或奖品已满，未扣钱");
      changed=true;
      play("wb021");
      draw(item?"获得"+game.items[item].name:"投入 "+n+" 文");
    });
  }
  function entries(step) {
    return (data.entries[field.scene]??[]).filter(([key])=>key===step.id && field.scene.startsWith(step.city+"_"));
  }
  function choose() {
    clear();
    const choices=routes.filter(r=>!field || r.path.some(step=>entries(step).length));
    note(field?"手动执行当前场景关联的脚本。使用漫游队伍与事件进度，跳过走位和地图切换。":
      "按原版对白和选择连续推进，跳过动作与过门。每条路线独立准备队伍、金钱和材料，不写入存档。");
    if (!choices.length) return note("此处没有收录的小事件入口。");
    const select=node(body,"select");
    select.setAttribute("aria-label","小事件");
    for (const r of choices) select.add(new Option(r.name,routes.indexOf(r)));
    const options=node(body,"div");
    const actions=node(body,"div","favorActions");
    function reset() {
      route=routes[+select.value];
      steps=route.path;
      index=0;
      options.replaceChildren();
      if (field) {
        steps=steps.filter((s,i)=>entries(s).length && !steps.slice(0,i).some(o=>o.city===s.city && o.id===s.id));
        if (field.stage!=null) steps=steps.map(s=>({...s,stage:field.stage}));
      } else {
        const moneyLabel=node(options,"label","favorNote","起始金钱 ");
        const money=node(moneyLabel,"input");
        money.type="number";money.min=0;money.max=99999999;money.required=true;
        money.value=trialState(route,game,false).money;
        const party=node(options,"select");
        party.setAttribute("aria-label","试演队伍");
        for (const roles of ["0123","0134","0124","0234","0"])
          party.add(new Option([...roles].map(id=>game.heroes[id].name).join("、"),roles));
        const label=node(options,"label","favorNote");
        const check=node(label,"input");
        check.type="checkbox";check.checked=true;
        label.append(" 准备试演材料"+(route.item?"及"+game.items[route.item].name:""));
      }
    }
    select.onchange=reset;
    reset();
    button(actions,field?"查看入口":"开始试演",()=>{
      if (field) state=field.party;
      else {
        const money=options.querySelector("[type=number]");
        if (!money.reportValidity()) return;
        state=trialState(route,game,options.querySelector("[type=checkbox]").checked);
        state.money=Number(money.value);
        const party=options.querySelector("select").value;
        for (let i=1;i<=4;i++) state.membership(i,party.includes(String(i)));
      }
      draw();
    });
  }
  async function run(step) {
    clear();
    const before=step.stage??0,old=route.flag===32768?before:value();
    const count=state.favorLog?.length??0;
    try {
      if (!field && step.id===1326) previewDividend(state,step.stage);
      const service=async(op,party,chat)=>{
        dialog.classList.add("behindService");
        try {
          if (op===146) return await craftPanel(host,party,game,true,chat,play);
          return op===103?await pawnPanel(host,party,game,play,chat):await flyGame(host,game,party,play);
        } finally {dialog.classList.remove("behindService");}
      };
      const {state:next,notes,lines}=await playStep(data,game,state,step,ask,service);
      if (!dialog.open) return;
      const current=next.globals.get(route.flag)??0;
      if (old!==current) notes.unshift("进度 "+old+" → "+current);
      if (field && route.flag!==32768) {
        if (state.globals.has(32768)) next.globals.set(32768,state.globals.get(32768));
        else next.globals.delete(32768);
      }
      Object.assign(state,next);
      changed=true;
      if (field?.direct) {
        if (lines.length) {
          transcript(lines);
          button(body,"继续",()=>dialog.close()).focus();
        } else dialog.close();
        return;
      }
      if ((state.favorLog?.length??0)>count) play(favorSound(state.favorLog.at(-1).delta));
      if (index+1<steps.length && old!==current &&
          !(route.flag===32780 && current===5)) index++;
      draw(notes.join(" · ") || (lines.length?"本段没有数值变化":"未触发，请检查进度、队员和道具"),lines);
    } catch (e) {
      if (dialog.open) draw(e.message);
    }
  }
  function draw(result="",lines=[]) {
    clear();
    node(body,"h3","",route.name);
    const flag=data.flags[route.flag];
    note((flag?flag+" = "+value()+" · ":"")+state.money+" 文 · "+
      (field?"漫游队伍":"试演队伍")+" · "+state.party.map(id=>game.heroes[id].name).join("、"));
    if (route.path[0].id===1326) {
      note("新安当 "+"EDCBA"[grade(state)]+" 级 · 累计投资 "+(state.pawnInvestment??0)+" 文");
      if (!field) note("试演可将阶段推进到 130200、140200 或 150100，再进店领取该段分红。回退不重复发放。");
    }
    if (route.path[0].id===681) note("景天 · 精 "+state.vitals(game,0)[0]);
    if (result) summary(result);
    transcript(lines);
    const select=node(body,"select");
    select.setAttribute("aria-label","事件步骤");
    steps.forEach(({city,id},i)=>{
      const title=data.regions[city][id].title;
      select.add(new Option((i+1)+" · "+city.toUpperCase()+"/"+id+" · "+title,i));
    });
    select.selectedIndex=index;
    const details=node(body,"p","favorNote");
    const stageLabel=node(body,"label","favorNote","脚本剧情阶段 ");
    const stage=node(stageLabel,"input");
    stage.required=true;stage.type="number";stage.min="0";stage.max="999999";
    select.onchange=()=>{
      index=select.selectedIndex;
      const step=steps[index];
      stage.value=route.flag===32768 || step.id===1326?state.globals.get(32768)??step.stage:step.stage;
      details.textContent=field?entries(step).map(e=>e[1]).join("、"):"";
      details.hidden=!field;
    };
    select.onchange();
    const actions=node(body,"div","favorActions");
    button(actions,"执行本段",()=>{
      if (stage.reportValidity()) run({...steps[index],stage:Number(stage.value)});
    });
    if (state.recipes.size) button(actions,"炼制",()=>craftPanel(host,state,game,false,null,play));
    button(actions,"返回列表",choose);
    pool();
  }
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.showModal();
  note("读取本机原版事件脚本…");
  fetch(assetURL("campaign/events"),{signal:stop.signal}).then(response=>{
    if (!response.ok) throw Error("事件读取失败");
    return response.json();
  }).then(result=>{
    data=result;
    if (!field?.direct) return choose();
    state=field.party;
    route=routes.find(r=>r.path[0].id===field.direct);
    steps=route.path;index=0;
    return run({...steps[0],stage:field.stage??steps[0].stage});
  }).catch(e=>{if (dialog.open) summary(e.message);});
  return new Promise(resolve=>{
    dialog.onclose=()=>{
      stop.abort();
      pending?.(new Error("已退出"));
      dialog.remove();
      resolve(changed);
    };
  });
}
