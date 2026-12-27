// Browser preferences never travel in a story save. Runtime pressure belongs
// to a particular WebGL renderer, not to this profile.
import {iphone} from "./touch-pad.js";
import {modelKey,roleNames,replacement} from "./resource-profile.js";

export const smallDevice=iphone || matchMedia("(pointer:coarse)").matches || navigator.deviceMemory<=4;
const key="pal3.graphics.v1";
const presets={
  original:{models:"original",water:"original",lights:"off",environment:"original",spells:"original",plants:"original",woods:"original",birds:"off",butterflies:"off",fish:"off",surface:"off",relief:"off",depth:"off"},
  light:{models:"original",water:"light",lights:"light",environment:"original",spells:"original",plants:"original",woods:"original",birds:"off",butterflies:"off",fish:"off",surface:"off",relief:"off",depth:"off"},
  enhanced:{models:"original",water:"auto",lights:"full",environment:"enhanced",spells:"enhanced",plants:"full",woods:"enhanced",birds:"on",butterflies:"on",fish:"on",surface:"light",relief:"off",depth:"off"},
  ultra:{models:"hd",water:"advanced",lights:"full",environment:"enhanced",spells:"enhanced",plants:"full",woods:"enhanced",birds:"on",butterflies:"on",fish:"on",surface:"enhanced",relief:"enhanced",depth:"off"}
};
const toggle={off:"关闭",on:"开启"};
const quality={off:"关闭",light:"轻量",enhanced:"增强"};
const options={
  surface:quality,relief:quality,depth:quality,
  birds:toggle,butterflies:toggle,fish:toggle,
  models:{original:"原版模型",hd:"高精度模型"},
  water:{auto:"水面 · 自动",original:"原版水面",light:"轻量波纹",mirror:"实时倒影",advanced:"高级水面"},
  lights:{off:"关闭",light:"轻量",full:"完整"},
  spells:{original:"原版",enhanced:"增强"},
  woods:{original:"原版",trees:"仅树木与竹林",ground:"仅落叶与碎石",enhanced:"全部增强"},
  plants:{original:"原版",motion:"仅原有花草风动",wild:"仅新增植被",full:"风动与新增植被"},
  environment:{original:"原版",enhanced:"增强"}
};
const choices=Object.keys(options);
const valid=(name,value)=>typeof value==="string" && Object.hasOwn(options[name],value);
const selected=smallDevice?"light":"enhanced";
const state={enabled:true,...presets[selected]};
export const hasModels=()=>Object.keys(roleNames).some(role=>replacement("character/"+role));
export let saved=true;
try {
  let data;
  try {data=JSON.parse(localStorage.getItem(key));} catch {}
  if(data?.version===1) {
    state.enabled=data.enabled!==false;
    // Existing profiles keep the original rendering until explicitly opted in.
    if(data.surface===undefined) state.surface="off";
    // Upgrade P1 profiles without changing their other controls.
    if(data.spells===undefined) state.spells=data.environment==="enhanced"?"enhanced":"original";
    for(const id of ["birds","butterflies","fish"]) if(data[id]===undefined)
      state[id]=data.environment==="enhanced"?"on":"off";
    if(data.woods===undefined) state.woods=data.environment==="enhanced"?"enhanced":"original";
    if(data.plants===undefined) state.plants=data.environment==="enhanced"?"full":"original";
    for(const name of choices) if(valid(name,data[name])) state[name]=data[name];
  }
  // The model pack manager may have committed a new choice before reload.
  for(const [name,legacy] of [["models",modelKey],["water","pal3.water"]]) {
    const value=localStorage.getItem(legacy);
    if(valid(name,value)) state[name]=value;
  }
} catch {saved=false;}

export function graphicsProfile() {
  const preset=Object.keys(presets).find(p=>choices.every(k=>state[k]===presets[p][k]))??"custom";
  return {...state,preset};
}
export function graphics(name) {
  const value=(state.enabled?state:presets.original)[name];
  return name==="models" && value==="hd" && !hasModels()?"original":value;
}
export function setGraphics(name,value) {
  if(name==="enabled") state.enabled=!!value;
  else if(name==="preset" && Object.hasOwn(presets,value)) Object.assign(state,presets[value],{enabled:true});
  else if(choices.includes(name) && valid(name,value)) {
    state[name]=value;
    state.enabled=true;
  } else return;
  try {
    localStorage.setItem(key,JSON.stringify({version:1,...state}));
    localStorage.setItem(modelKey,state.models);
    localStorage.setItem("pal3.water",state.water);
    saved=true;
  } catch {saved=false;}
  document.querySelectorAll("select[data-graphics]").forEach(el=>el.value=graphics(el.dataset.graphics));
  window.dispatchEvent(new Event("pal3-graphics"));
}
export function graphicsSelector(select,name) {
  select.dataset.graphics=name;
  select.replaceChildren(...Object.entries(options[name]).map(([id,title])=>new Option(title,id)));
  select.value=graphics(name);
  if(name==="models" && !hasModels()) {
    select.disabled=true;
    select.title="请先在设置的高清资源包中启用角色包";
  }
  select.onchange=()=>setGraphics(name,select.value);
}
