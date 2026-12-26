import {assetURL,playMovie} from "./resources.js";
import {node,button} from "./native-ui.js";
import {menuScrollFeedback} from "./menu-scroll.js";
import {candidates,extremeFavor,favor,favorNames,favorSound} from "./favor.js";
import {events,snapshot,runEvent,resolveEnding,endings} from "./favor-route.js";

const signed=n=>(n>0?"+":"")+n;

export function favorPanel(host,base,game,play,practice=false) {
  // A second modal leaves both the native menu and its paused game intact.
  const dialog=node(host,"dialog","favorPanel");
  menuScrollFeedback(dialog,play);
  const header=node(dialog,"div","favorHeader");
  const title=node(header,"h2");
  button(header,"关闭",()=>dialog.close());
  const totals=node(dialog,"div","favorTotals");
  const body=node(dialog,"div","favorBody");
  const stop=new AbortController(),{signal}=stop;
  let regions,video,reply,index=0;
  const done=new Set(),working={favor:{...base.favor},globals:new Map(base.globals)};
  function clear() {
    if (video) {
      video.onended=video.onerror=null;
      video.pause();video.removeAttribute("src");video.load();video=null;
    }
    body.replaceChildren();
  }
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==="Escape"){e.preventDefault();dialog.close();}
  };
  dialog.onclose=()=>{stop.abort();reply?.(0);clear();dialog.remove();};
  function show(state,label) {
    clear();
    dialog.setAttribute("aria-label",label);
    title.textContent=label;
    totals.replaceChildren();
    for (const id of candidates) {
      const card=node(totals,"div","",favorNames[id]);
      const value=favor(state,id),delta=value-favor(base,id);
      node(card,"strong","",String(value));
      if (delta) node(card,"small","",signed(delta));
    }
  }
  function history() {
    show(base,"好感度");
    button(body,"试演好感与结局",start);
    node(body,"p","favorNote","试演从当前数值开始，含后续剧情剧透，不影响游戏和存档。");
    const list=node(body,"ol");
    for (const {source,id,delta,value} of (base.favorLog??[]).slice().reverse()) {
      const row=node(list,"li","",source);
      node(row,"b","",favorNames[id]+" "+signed(delta)+" → "+value);
    }
    if (!list.childElementCount) node(body,"p","favorNote","暂无变动记录。");
  }
  async function start() {
    show(working,"好感与结局 · 试演");
    node(body,"p","","正在读取原版剧情…");
    try {
      const response=await fetch(assetURL("campaign/favor"),{signal});
      if (!response.ok) throw Error("好感事件加载失败");
      regions=await response.json();
      if (!signal.aborted) select();
    } catch (e) {if (!signal.aborted) body.textContent=e.message;}
  }
  function select(summary="") {
    show(working,"好感与结局 · 试演");
    node(body,"p","favorNote","仅在本次试演中累计好感。每段单独准备进度、队员和道具，限时对白可选择回应或沉默。");
    const picker=node(body,"select");
    picker.setAttribute("aria-label","好感事件");
    events.forEach(([city,key,,,,label],i)=>{
      const option=new Option(city.toUpperCase()+" · "+regions[city][key].title+(label?" · "+label:""),i);
      option.disabled=done.has(i);
      picker.add(option);
    });
    picker.selectedIndex=index;
    picker.onchange=()=>{index=picker.selectedIndex;};
    const actions=node(body,"div","favorActions");
    button(actions,"试演事件",()=>run(false)).disabled=index<0;
    button(actions,"推演结局",()=>run(true));
    button(actions,"重置试演",()=>{
      done.clear();index=0;working.favor={...base.favor};select();
    });
    if (summary) node(body,"p","favorResult",summary).setAttribute("role","status");
    if (index<0) node(body,"p","","所有事件均已试演。");
    picker.focus({preventScroll:true});
  }
  function ask(op,values,line) {
    body.replaceChildren();
    if (line) node(body,"p","favorLine",line);
    const options=op===76?[values[0],"保持沉默"]:op===149?values.map(id=>game.items[id].name):values;
    const list=node(body,"div","favorChoices");
    return new Promise(resolve=>{
      reply=resolve;
      options.forEach((name,i)=>button(list,name,()=>{
        reply=null;
        body.replaceChildren();
        resolve(op===80?(i?"loss":"win"):op===76?1-i:i);
      }));
      list.firstChild.focus({preventScroll:true});
    });
  }
  const cue=(_,delta)=>play(favorSound(delta));
  async function run(final) {
    try {
      if (final) {
        show(working,"剑冢与结局 · 试演");
        const result=await resolveEnding(regions,working,ask,cue,signal);
        show(result,endings[result.ending]);
        const sword=result.globals.get(32769)===-1?"魔剑":"镇妖剑";
        const bonus=result.favorLog?.map(e=>favorNames[e.id]+" "+signed(e.delta)).join("、");
        node(body,"p","favorResult",sword+" · "+(bonus||"沿用好感")+" · 好感最高为"+favorNames[extremeFavor(result,true)]);
        const actions=node(body,"div","favorActions");
        button(actions,"播放结局",()=>{
          clear();
          button(body,"返回试演",()=>select());
          video=node(body,"video");
          video.playsInline=video.controls=true;
          const master=document.getElementById("audio");
          video.volume=master.volume;video.muted=master.muted;
          video.onended=()=>select();
          playMovie(video,result.ending,{blocked:()=>{},failed:()=>node(body,"p","","影片加载失败")});
        });
        button(actions,"返回试演",()=>select()).focus({preventScroll:true});
        return;
      }
      const entry=events[index],[city,id]=entry,block=regions[city][id];
      const state=snapshot(regions,entry,working);
      show(working,block.title);
      if (block.ops.some(row=>row[1]===49) && entry[4]!==6210) {
        state.money=await ask(49,["不足 500 文","正好 500 文"],"选择买竹哨时的盘缠")?500:499;
      }
      const local=await runEvent(regions,state,city,id,ask,cue,signal);
      if (signal.aborted) return;
      working.favor=state.favor;
      const changes=(state.favorLog??[]).map(e=>favorNames[e.id]+" "+signed(e.delta));
      if (city==="q12" && id===1003) changes.unshift(local.get(0)>=local.get(1)?"蜀山分支":"剑冢分支");
      if (city==="q01" && id===1808) changes.push("好感最高 · "+favorNames[local.get(0)]);
      done.add(index);
      while (index<events.length && done.has(index)) index++;
      if (index===events.length) index=events.findIndex((_,i)=>!done.has(i));
      select(block.title+" · "+(changes.join("，")||"好感未变"));
    } catch(e) {if (!signal.aborted) select("试演中断 · "+e.message);}
  }
  dialog.showModal();
  if (practice) start();else history();
}
