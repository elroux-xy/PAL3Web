import "./resources.js";
// Keep the existing story preference. Dynamic controls are replaced with
// the battle toolbar, so look up live selects when a user changes quality.
import {modelKey as key,roleNames,replacement} from "./resource-profile.js";
const listeners=new Set();
export let hdModels=false;
try {hdModels=Object.keys(roleNames).some(role=>replacement("character/"+role)) && localStorage.getItem(key)==="hd";} catch {}

export function modelSelector(select,changed){
  select.dataset.quality="party";
  if(!Object.keys(roleNames).some(role=>replacement("character/"+role))) {
    select.disabled=true;
    select.replaceChildren(new Option("原版模型","original"));
    select.title="请先在资源浏览中启用高清角色包";
    return;
  }
  select.innerHTML='<option value="original">原版模型</option><option value="hd">高精度模型</option>';
  select.value=hdModels?"hd":"original";
  if(changed) listeners.add(changed);
  select.onchange=()=>{
    hdModels=select.value==="hd";
    try {localStorage.setItem(key,select.value);} catch {}
    for(const s of document.querySelectorAll('select[data-quality="party"]')) s.value=select.value;
    for(const update of listeners) update(hdModels);
  };
}
