// One immutable selection per page: actors, menus and texture leases must
// never see a mixture of two pack revisions during play.
const key="pal3.resources.profile.v1";
export const modelKey="pal3.story.models";
export const roleNames={101:"景天",102:"徐长卿",104:"雪见",105:"蓝龙葵",106:"红龙葵",107:"紫萱"};
export const compact=matchMedia("(pointer:coarse)").matches || navigator.deviceMemory<=4;
export let packages=[];
export const outfitKeys={104:"xuejianOutfit",105:"blueOutfit",106:"redOutfit",107:"zixuanOutfit"};
export const outfitLabels={casual:"常服",swim:"泳装"};
export const outfitStyles={104:["casual"],105:["casual","swim"],106:["casual","swim"],107:["casual"]};
const outfits=new Map();
export function activeOutfit(role) {return outfits.get(role);}
export function casualEnabled(role) {return activeOutfit(role)==="casual";}
let profile={};
try {
  const saved=JSON.parse(localStorage.getItem(key));
  if(saved && typeof saved==="object" && !Array.isArray(saved)) profile=saved;
} catch {}
const chosen=new Map();

export function selection(pack,preferences=profile) {
  const saved=Object.hasOwn(preferences,pack.id) ? preferences[pack.id] : null;
  const selected={enabled:typeof saved?.enabled==="boolean"?saved.enabled:pack.builtin,
    excluded:Array.isArray(saved?.excluded)?saved.excluded.filter(r=>Object.hasOwn(roleNames,r)):[]};
  if(pack.builtin) for(const [role,key] of Object.entries(outfitKeys)) {
    const style=saved?.[key];
    if(outfitStyles[role].includes(style)) selected[key]=style;
  }
  return selected;
}
export function resolvePacks(rows,preferences=profile) {
  const active=new Map();
  for(const pack of rows) {
    if(pack.invalid) continue;
    const {enabled,excluded}=selection(pack,preferences);
    if(!enabled) continue;
    for(const [name,route] of Object.entries(pack.assets)) {
      if(name.startsWith("character/") && excluded.includes(name.slice(10))) continue;
      if(!active.has(name)) active.set(name,route);
    }
  }
  return active;
}
export function configure(rows) {
  const active=resolvePacks(rows);
  outfits.clear();
  for(const [role,key] of Object.entries(outfitKeys)) {
    const name="character/"+role,route=active.get(name);
    const pack=route && rows.find(p=>p.builtin && p.assets?.[name]===route);
    const style=pack && selection(pack)[key];
    if(style) outfits.set(role,style);
  }
  packages=rows;
  chosen.clear();
  for(const [k,v] of active) chosen.set(k,v);
}
export function replacement(name) {return chosen.get(name);}
export function saveProfile(draft,hd) {
  const previous=localStorage.getItem(key);
  localStorage.setItem(key,JSON.stringify({...profile,...draft}));
  try {localStorage.setItem(modelKey,hd?"hd":"original");}
  catch(error) {
    if(previous===null) localStorage.removeItem(key);
    else localStorage.setItem(key,previous);
    throw error;
  }
  profile={...profile,...draft};
}
