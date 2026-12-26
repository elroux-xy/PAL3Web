// A local, data-only PAL3Pack v1 profile. Only registered render operations
// are accepted. No archive paths become URLs, scripts, HTML or filesystem paths.
const storageKey="pal3.scenePacks.v1";
const water="scene:/current/water",details="scene:/current/details";
const idPattern=/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;
const list=(a,n)=>Array.isArray(a) && a.length>0 && a.length<=n;
const code=s=>typeof s==="string" && /^[a-zA-Z0-9_-]{1,32}$/.test(s);
const validId=s=>typeof s==="string" && s.length<=80 && idPattern.test(s) && s!=="profile.json";
function requireThat(ok,message="场景插件内容无效") {
  if(!ok) throw Error(message);
}
function fields(obj,keys) {
  requireThat(obj && typeof obj==="object" && !Array.isArray(obj) &&
    Object.keys(obj).length && Object.keys(obj).every(k=>keys.includes(k)));
}
function validateScope(scope) {
  fields(scope,["include","exclude"]);
  for(const rows of Object.values(scope)) {
    requireThat(list(rows,64));
    for(const row of rows) {
      fields(row,["game","city","scene","model","sceneType"]);
      for(const [key,value] of Object.entries(row)) {
        requireThat(key==="game" ? ["PAL3","PAL3A"].includes(value) :
          key==="sceneType" ? ["indoor","outdoor","maze"].includes(value) : code(value));
      }
    }
  }
}
function validatePack(pack) {
  fields(pack,["formatVersion","games","id","title","name","description","version","requires","entries"]);
  const {games,entries,id,version,requires=[]}=pack;
  requireThat(pack.formatVersion===1 && list(games,2) && games.includes("PAL3") &&
    games.every(s=>["PAL3","PAL3A"].includes(s)) && new Set(games).size===games.length,
    "仅支持适用于仙剑三本传的 PAL3Pack v1");
  requireThat(validId(id) && typeof version==="string" && /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(version));
  requireThat(Array.isArray(requires) && requires.length<=32 && requires.every(validId) && !requires.includes(id));
  for(const name of [pack.title,pack.name,pack.description]) if(name!==undefined)
    requireThat(typeof name==="string" && name.length<=240 && !/[<>\x00-\x1f]/.test(name));
  requireThat(list(entries,128));
  for(const entry of entries) {
    fields(entry,["target","mode","scope","value"]);
    const {target,mode="replace",scope,value}=entry;
    if(scope!==undefined) validateScope(scope);
    requireThat(target===water || target===details,"此版本不支持该插件目标");
    if(mode==="disable") {requireThat(value===undefined);continue;}
    if(target===water) {
      requireThat(["replace","merge"].includes(mode));
      fields(value,["tint","speed"]);
      if(value.tint!==undefined) requireThat(typeof value.tint==="string" && /^#[0-9a-f]{6}$/i.test(value.tint));
      if(value.speed!==undefined) requireThat(Number.isFinite(value.speed) && value.speed>=.1 && value.speed<=3);
    } else {
      requireThat(["replace","add"].includes(mode));
      fields(value,["instances","lod"]);
      requireThat(list(value.instances,512) && Array.isArray(value.lod) && value.lod.length<=4);
      let distance=0,fraction=2;
      for(const band of value.lod) {
        fields(band,["end","keep"]);
        requireThat(Number.isInteger(band.end) && band.end>=4 && band.end<=256 && band.end>distance &&
          Number.isFinite(band.keep) && band.keep>=0 && band.keep<=1 && band.keep<fraction);
        distance=band.end;fraction=band.keep;
      }
      for(const item of value.instances) {
        fields(item,["objectId","pos","yaw","scale"]);
        requireThat(Number.isInteger(item.objectId) && item.objectId>=0 && item.objectId<=255 &&
          Array.isArray(item.pos) && item.pos.length===3 && item.pos.every(x=>Number.isFinite(x) && Math.abs(x)<100000) &&
          Number.isFinite(item.yaw??0) && Number.isFinite(item.scale??1) && (item.scale??1)>0 && (item.scale??1)<=4);
      }
    }
  }
}
function matches({include,exclude}={},info) {
  const context={game:"PAL3",city:info.city,scene:info.code,model:info.layout,
    sceneType:info.maze?"maze":info.indoor?"indoor":"outdoor"};
  const match=row=>Object.entries(row).every(([k,v])=>v.toUpperCase()===context[k]?.toUpperCase());
  return (!include || include.some(match)) && !exclude?.some(match);
}

let profile={enabled:true,packs:[]};
function validateProfile(next) {
  requireThat(typeof next.enabled==="boolean" && Array.isArray(next.packs) && next.packs.length<=32);
  const active=new Set(),ids=new Set();
  for(const {pack,enabled} of next.packs) {
    validatePack(pack);
    requireThat(!ids.has(pack.id) && typeof enabled==="boolean");
    ids.add(pack.id);
    if(!enabled) continue;
    for(const id of pack.requires??[]) requireThat(active.has(id),"请先启用依赖插件 "+id);
    active.add(pack.id);
  }
}
try {
  const saved=JSON.parse(localStorage.getItem(storageKey));
  if(saved) {validateProfile(saved);profile=saved;}
} catch {}
export function sceneRules(info) {
  const rules={enabled:profile.enabled,water:{},details:[]};
  if(!profile.enabled) return rules;
  for(const {enabled,pack} of profile.packs) if(enabled)
    for(const {target,scope,mode,value} of pack.entries) {
      if(!matches(scope,info)) continue;
      if(target===water) {
        rules.water=mode==="disable"?null:mode==="merge"?{...rules.water,...value}:value;
      } else {
        if(mode!=="add") rules.details=[];
        if(mode!=="disable") rules.details.push(value);
      }
    }
  return rules;
}

export function packControls(dialog) {
  const get=name=>dialog.querySelector("[data-"+name+"]");
  const status=get("notice"),input=get("file"),master=get("master"),rows=get("rows");
  function render() {
    master.checked=profile.enabled;
    rows.replaceChildren();
    for(const {pack,enabled} of profile.packs) {
      const row=document.createElement("div"),label=document.createElement("label");
      const box=document.createElement("input"),remove=document.createElement("button");
      box.type="checkbox";box.checked=enabled;
      label.append(box,(pack.title || pack.name || pack.id)+" · "+pack.version);
      remove.textContent="移除";
      box.onchange=()=>update(next=>{next.packs.find(p=>p.pack.id===pack.id).enabled=box.checked;});
      remove.onclick=()=>update(next=>{next.packs=next.packs.filter(p=>p.pack.id!==pack.id);});
      row.append(label,remove);
      rows.append(row);
    }
  }
  function update(change) {
    try {
      const next=structuredClone(profile);
      change(next);
      validateProfile(next);
      const json=JSON.stringify(next);
      requireThat(json.length<512*1024,"场景插件总量超出限制");
      localStorage.setItem(storageKey,json);
      profile=next;
      status.textContent="已保存，将在下次加载场景时生效。";
    } catch(error) {status.textContent=error.message;}
    render();
  }
  master.onchange=()=>update(next=>{next.enabled=master.checked;});
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file) return;
    input.value="";
    try {
      const {readManifest}=await import("./scene-archive.js");
      const pack=await readManifest(file);
      validatePack(pack);
      update(next=>{
        const old=next.packs.find(p=>p.pack.id===pack.id);
        if(old) old.pack=pack;
        else next.packs.push({pack,enabled:true});
      });
    } catch(error) {status.textContent=error.message;}
  };
  render();
  dialog.showModal();
}
