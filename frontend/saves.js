import {gameTime} from "./activity.js";
import {GameState,storyModels} from "./game-state.js";
import {carriedCorpses} from "./justice-book.js";

// Numbered keys have always been zero-based. Keep the original auto key too.
export const slotCount=99;
export const manualSlots=Array.from({length:slotCount},(_,i)=>i);
export const autoSlots=["auto","auto2","auto3","auto4","auto5"];
// The temporary row is load-only. Keep it out of rotation and file transfers.
export const temporarySlot="temporary";
const temporaryKey="pal3.resume.story.v1";
export const isAuto=i=>autoSlots.includes(i);
export const isLoadOnly=i=>i===temporarySlot || isAuto(i);
export const slotName=i=>i===temporarySlot?"临时存档":isAuto(i)?"自动存档 "+(autoSlots.indexOf(i)+1):"存档 "+(i+1);
export const slotIndex=value=>isLoadOnly(value)?value:Number(value);
export const groupOf=i=>Math.floor((i+1)/10);
export const slotGroups=Array.from({length:10},(_,n)=>{
  const indexes=manualSlots.filter(i=>groupOf(i)===n);
  const number=i=>String(i+1).padStart(2,"0");
  return {indexes,label:number(indexes[0])+"–"+number(indexes.at(-1))};
});

// The transfer dialog and editor may contain a sparse subset in any order.
export function slotOptions(select,entries) {
  const groups=new Map();
  for (const [index,text] of entries) {
    const name=isAuto(index)?"自动存档":"存档 "+slotGroups[groupOf(index)].label;
    if (!groups.has(name)) {
      const group=document.createElement("optgroup");
      group.label=name;
      select.append(group);
      groups.set(name,group);
    }
    groups.get(name).append(new Option(text,index));
  }
}
const key=(demo,index)=>"pal3.save.v1."+(demo?"test.":"story.")+index;

// Save elapsed play time, never a wall-clock timestamp or the SCE fast-forward clock.
export function playTimer() {
  let total=0,start=null;
  const read=()=>total+(start==null?0:gameTime()-start);
  return {
    read,
    reset(ms=0) {total=ms;start=null;},
    run(on) {total=read();start=on?gameTime():null;}
  };
}

export function duration(ms) {
  const s=Math.floor(ms/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,"0")).join(":");
}

// The storage key is stable. Only the payload version changes.
const version=2,kind=demo=>demo?"test":"story";
const backupKey=(demo,index)=>key(demo,index).replace(".save.",".backup.");
export function slots(demo) {
  return demo?manualSlots:[...manualSlots,...autoSlots];
}
export class SaveError extends Error {}
// Only a confirmed conflict between the decoded record and the loaded game.
// Resource, network and renderer errors must remain retryable without a mark.
export class RestoreError extends SaveError {}
class VersionError extends SaveError {}
function check(ok,message="记录损坏，无法使用") {
  if (!ok) throw new SaveError(message);
}

// CRC32 detects accidental damage, including on plain HTTP LAN origins.
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
  return n;
});
function checksum(body) {
  let n=-1;
  for(const b of new TextEncoder().encode(JSON.stringify(body))) n=table[(n^b)&255]^(n>>>8);
  return ((n^-1)>>>0).toString(16).padStart(8,"0");
}
function seal(body) {return JSON.stringify({...body,checksum:checksum(body)});}
function verify(record) {
  const {checksum:expected,...body}=record;
  check(expected===checksum(body),"记录损坏，校验失败");
}
const object=v=>v!=null && Object.getPrototypeOf(v)===Object.prototype;
const integer=Number.isSafeInteger;
const vector=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
function parse(raw) {
  try {return JSON.parse(raw);}
  catch {throw new SaveError("记录损坏，无法解析 JSON");}
}
function revive(v,depth=0) {
  check(depth<64);
  if (!v || typeof v!=="object") {
    check(typeof v!=="number" || Number.isFinite(v));
    return v;
  }
  for(const k of Object.keys(v)) {
    check(!["__proto__","prototype","constructor"].includes(k));
    v[k]=revive(v[k],depth+1);
  }
  if (Object.hasOwn(v,"mapEntries")) {
    const pairs=v.mapEntries;
    check(Object.keys(v).length===1 && Array.isArray(pairs) && pairs.every(p=>Array.isArray(p) &&
      p.length===2 && (integer(p[0]) || typeof p[0]==="string")));
    const map=new Map(pairs);
    check(map.size===pairs.length);
    return map;
  }
  if (Object.hasOwn(v,"setEntries")) {
    check(Object.keys(v).length===1 && Array.isArray(v.setEntries));
    const set=new Set(v.setEntries);
    check(set.size===v.setEntries.length);
    return set;
  }
  return v;
}
function encode(demo,{state,scene,ms,shot,savedAt=Date.now()}) {
  const body=JSON.stringify({version,kind:kind(demo),savedAt,state,scene,ms,shot},(_,v)=>
    v instanceof Map?{mapEntries:[...v]}:v instanceof Set?{setEntries:[...v]}:v);
  return seal(parse(body));
}

function validateAmbient({ambientFlags}) {
  if (ambientFlags!==undefined) check(ambientFlags instanceof Map &&
    [...ambientFlags].every(([key,on])=>typeof key==="string" && typeof on==="boolean"));
}
function migrate(s,legacy) {
  const defaults=new GameState();
  check(object(s) && !Object.keys(s).some(k=>k in GameState.prototype));
  check(Array.isArray(s.party) && s.party.length && new Set(s.party).size===s.party.length &&
    s.party.every(id=>integer(id) && id>=0 && id<defaults.members.length));
  check(s.inventory instanceof Map && s.globals instanceof Map && Array.isArray(s.members) &&
    s.members.length===defaults.members.length);
  for (const [id,n] of s.inventory) check(integer(id) && integer(n) && n>=0);
  for (const [id,n] of s.globals) check(integer(id) && Number.isFinite(n));
  for (const [i,m] of s.members.entries()) {
    const base=defaults.members[i];
    check(object(m));
    for (const name of ["conditions","learned"]) if (name in m)
      check(m[name] instanceof Set && [...m[name]].every(integer));
    for (const name of ["spellUses","ranks"]) if (name in m) check(m[name] instanceof Map);
    check((m.current==null || vector(m.current)) && integer(m.levels??0));
    check(Array.isArray(m.equipment) && m.equipment.length===base.equipment.length &&
      m.equipment.every(id=>id==null || integer(id)));
    check(Array.isArray(m.boost) && m.boost.length<=base.boost.length && m.boost.every(Number.isFinite));
    s.members[i]={...base,...m,boost:[...m.boost,...base.boost.slice(m.boost.length)]};
  }
  for (const [k,v] of Object.entries(defaults)) {
    if (k in s && (v instanceof Set || v instanceof Map)) check(s[k] instanceof v.constructor);
  }
  for (const k of ["pickupFlags","mechanisms"]) if (k in s) check(s[k] instanceof Map);
  validateAmbient(s);
  // The legacy version displayed a constant zero and never wrote a money field.
  if (legacy && !("money" in s)) s.money=0;
  check(Number.isFinite(s.money));
  for (const k of ["newRegions","favorLog"]) if (k in s) check(Array.isArray(s[k]));
  for (const k of ["worldRegions","favor"]) if (k in s) check(object(s[k]));
  // Before SCE 109/110, infer only absent flags. Explicit locks take precedence.
  s.swordPurifying??=(s.globals.get(0x8000)??0)>=40100;
  s.justiceBook??=s.globals.get(0x8034)===1;
  if (!("collectedCorpses" in s)) s.collectedCorpses=carriedCorpses(s.inventory);
  for (const k of ["defeatedMonsters","collectedCorpses","stolenFrom","unreadMonsters","unreadCorpses","unreadThefts"])
    if (k in s) for (const id of s[k]) check(integer(id) && id>0);
  for (const id of s.unreadMonsters??[]) check(s.defeatedMonsters?.has(id));
  for (const id of s.unreadCorpses??[]) check(s.collectedCorpses.has(id));
  return Object.assign(defaults,s);
}

export function validateStorySave({scene:s},resources) {
  const point=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
  if (!s || typeof s.code!=="string" || typeof (s.city??"q01")!=="string" ||
      !resources.maps[(s.city??"q01")+"_"+s.code] ||
      !Number.isInteger(s.level??0) || (s.level??0)<0 || !point(s.center) ||
      !point([s.shot?.yaw,s.shot?.pitch,s.shot?.length]) || !Number.isFinite(s.elapsed) ||
      !(s.locals instanceof Map) || ![...s.locals.values()].every(m=>m instanceof Map) ||
      !(s.toggles instanceof Map) || !s.triggers || Object.getPrototypeOf(s.triggers)!==Object.prototype ||
      !Object.values(s.triggers).every(list=>Array.isArray(list) && list.every(t=>t && typeof t==="object")) ||
      s.petMode!=null && ![0,1,2].includes(s.petMode) ||
      s.followSnow!=null && typeof s.followSnow!=="boolean" ||
      s.flowerSkin!=null && (typeof s.flowerSkin!=="string" || !Object.hasOwn(resources.skins,s.flowerSkin)) ||
      s.snow!=null && typeof s.snow!=="boolean" ||
      s.arcHeld!=null && (!Array.isArray(s.arcHeld) || !s.arcHeld.every(n=>Array.isArray(n) && Number.isInteger(n[0]) && typeof n[1]==="boolean")) ||
      !Array.isArray(s.cast) ||
      s.talkPost!=null && (!point(s.talkPost.position) || !Number.isFinite(s.talkPost.yaw)) ||
      s.controlledRole!=null && (![0,1,2,3,4].includes(s.controlledRole) ||
        !s.cast.some(a=>a?.id===(s.controlledRole||-1))) ||
      !s.cast.every(a=>storyModels.has(a?.id) && point(a.position) && Number.isFinite(a.yaw)) ||
      !Array.isArray(s.npcs??[]) || !(s.npcs??[]).every(n=>Array.isArray(n) && point(n[3]) && Number.isFinite(n[2])))
    throw new SaveError("记录损坏或场景不可用");
}

function validateExplorer(r) {
  check(typeof r.city==="string" && typeof r.code==="string" && typeof r.role==="string" &&
    vector(r.position) && integer(r.level) && r.level>=0 && Number.isFinite(r.heading) &&
    r.state?.switches instanceof Set && r.state.cleared instanceof Set &&
    r.state.globals instanceof Map && r.state.locals instanceof Map);
  validateAmbient(r.state);
  for (const map of [r.stages,r.events]) check(map==null || map instanceof Map);
  check(r.monsters==null || Array.isArray(r.monsters) && r.monsters.every(m=>vector(m?.position)));
}
function decode(demo,raw,validate,temporary=false) {
  const record=parse(raw);
  check(object(record));
  if (Object.hasOwn(record,"version")) {
    if (record.version!==version) throw new VersionError("不支持此存档版本，请更新网页");
    verify(record);
    check(record.kind===kind(demo) && integer(record.savedAt));
  } else {
    check(!("checksum" in record || "kind" in record || "savedAt" in record));
  }
  const save=revive(record);
  check(Number.isFinite(save.ms) && save.ms>=0);
  if (temporary) check(!demo && save.version===version && save.state?.journey===true);
  // Earlier temporary records used the same envelope without a thumbnail.
  if (!temporary || save.shot!==null) check(typeof save.shot==="string" &&
    save.shot.length<256000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(save.shot));
  check(demo?!save.scene?.cast:typeof save.scene?.code==="string");
  check(save.scene==null || object(save.scene) && (save.scene.stage==null || typeof save.scene.stage==="string"));
  save.state=migrate(save.state,save.version===undefined);
  if (demo && save.scene?.explorer!=null) validateExplorer(save.scene.explorer);
  validate?.(save);
  return save;
}

// Local hints only. Keep the envelope, backups and exported JSON unchanged.
// Bind a failure to one copy of one revision, including legacy records.
const pendingMarks=new Map();
const markKey=(index,i)=>"pal3.restore-failed.v1.story."+index+"."+i;
const revision=raw=>raw.length+"-"+checksum(raw);
function marked(index,raw,i) {
  if (!raw) return false;
  const key=markKey(index,i);
  const value=pendingMarks.has(key)?pendingMarks.get(key):localStorage.getItem(key);
  return !!value && value===revision(raw);
}
function failures(demo,index,raw) {
  const result=raw.map((v,i)=>!demo && marked(index,v,i));
  if (raw[0]===raw[1] && result.some(Boolean)) result.fill(true);
  return result;
}
function mark(index,i,value) {
  const key=markKey(index,i);
  try {
    if (value) localStorage.setItem(key,value);
    else localStorage.removeItem(key);
    pendingMarks.delete(key);
  } catch {
    // Quota exhaustion must not turn a failed primary into the next backup.
    pendingMarks.set(key,value);
  }
}
export function recordRestore(slot,i,failed) {
  if (slot.demo || !slot.raw[i] || slot.failed[i]===failed) return;
  const current=snapshot(false,slot.index);
  if (current[i]!==slot.raw[i]) return;
  const value=failed?revision(current[i]):null;
  mark(slot.index,i,value);
  if (current[0]===current[1]) mark(slot.index,1-i,value);
}

// Keep both exact strings for a comparison after confirmation (also across tabs).
function snapshot(demo,index) {
  if (!demo && index===temporarySlot) return [localStorage.getItem(temporaryKey),null];
  check(manualSlots.includes(index) || !demo && isAuto(index),"无效的存档位置");
  return [key(demo,index),backupKey(demo,index)].map(k=>localStorage.getItem(k));
}
export function unchanged(slot) {
  const now=snapshot(slot.demo,slot.index);
  check(now.every((v,i)=>v===slot.raw[i]) &&
    failures(slot.demo,slot.index,now).every((v,i)=>v===slot.failed[i]),
    "存档已变化，请重新选择");
}
export function inspectSlot(demo,index,validate) {
  const raw=snapshot(demo,index),errors=[];
  const [primary,backup]=raw.map((v,i)=>{
    if (v===null) return null;
    try {return decode(demo,v,validate,index===temporarySlot);}
    catch (e) {errors[i]=e instanceof SaveError?e:new SaveError("记录损坏，场景无效");return null;}
  });
  const failed=failures(demo,index,raw);
  const usable=(!failed[0] && primary) || (!failed[1] && backup);
  // Show an otherwise readable copy for explicit retry even when both failed.
  const save=usable || primary || backup;
  const retry=!!save && !usable;
  const recovered=!!save && save===backup;
  // A future version may still be usable in another tab. Never rotate it out.
  const blocked=errors.find(e=>e instanceof VersionError)??(!save && (errors[0]??errors[1]));
  return {demo,index,raw,primary,backup,save,recovered,blocked,errors,failed,retry};
}
export function readSlot(demo,index,validate) {
  const slot=inspectSlot(demo,index,validate);
  if (!slot.save && slot.blocked) throw slot.blocked;
  return slot.save && {...slot.save,recovered:slot.recovered};
}

// localStorage is atomic per key only. Check all destinations before starting,
// keep the good primary until the last write and undo our own changes on failure.
export function storeSaves(changes,validate) {
  const writes=[];
  for (const {slot,save} of changes) {
    const {demo,index,raw}=slot;
    check(index!==temporarySlot,"临时存档不能手动覆盖");
    if (slot.blocked) throw slot.blocked;
    const next=encode(demo,save);
    decode(demo,next,validate);
    unchanged(slot);
    if (slot.primary && !slot.failed[0] && raw[0]!==raw[1])
      writes.push([backupKey(demo,index),raw[1],raw[0]]);
    writes.push([key(demo,index),raw[0],next]);
  }
  const done=[];
  try {
    for (const entry of writes) {
      const [k,old,next]=entry;
      check(localStorage.getItem(k)===old,"存档已变化，请重新选择");
      localStorage.setItem(k,next);
      done.push(entry);
      check(localStorage.getItem(k)===next,"写入校验失败");
    }
  } catch (e) {
    for (const [k,old,next] of done.reverse()) {
      if (localStorage.getItem(k)!==next) continue;
      if (old===null) localStorage.removeItem(k);
      else localStorage.setItem(k,old);
    }
    if (e instanceof SaveError) throw e;
    throw new SaveError("写入失败，请检查浏览器存储空间");
  }
  // Clear obsolete markers only after the entire batch is committed.
  for (const {slot} of changes) if (slot.failed.some(Boolean)) {
    const now=snapshot(false,slot.index);
    for (const i of [0,1]) if (slot.failed[i] && now[i]!==slot.raw[i] &&
        !marked(slot.index,now[i],i)) mark(slot.index,i,null);
  }
}

export function autoHistory(validate) {
  // Use the readable copy's timestamp, including recovery from a backup.
  return autoSlots.map(i=>inspectSlot(false,i,validate)).sort((a,b)=>
    Number(!!b.save && !b.retry)-Number(!!a.save && !a.retry) || (b.save?.savedAt??0)-(a.save?.savedAt??0));
}

function rotateAuto(save,validate) {
  const writable=autoHistory(validate).filter(s=>!s.blocked && !s.retry);
  check(writable.length,"没有可安全写入的自动存档位置");
  const oldest=writable.find(s=>!s.save)??writable.at(-1);
  // Multiple checkpoints may share one reduced-precision browser clock tick.
  const now=Date.now(),latest=writable[0].save?.savedAt??0;
  const savedAt=latest>=now && latest-now<1000?latest+1:now;
  // Older clients read story.auto directly. Preserve that key as the newest
  // checkpoint, moving its previous record into the empty/oldest slot.
  const head=writable.find(s=>s.index==="auto")??oldest;
  const changes=[];
  if (head!==oldest && head.save)
    changes.push({slot:oldest,save:{...head.save,savedAt:head.save.savedAt??0}});
  changes.push({slot:head,save:{...save,savedAt}});
  storeSaves(changes,validate);
}

function captureSave(state,scene,ms,background) {
  const image=document.createElement("canvas");
  image.width=144;image.height=108;
  image.getContext("2d").drawImage(background,0,0,144,108);
  return {state,scene,ms,shot:image.toDataURL("image/jpeg",.72)};
}

// Keep one atomic checkpoint across reloads and returns to the title. Never
// overwrite a different tab's progress or a newer client's save format.
export function temporaryWriter(validate) {
  let previous;
  try {
    const slot=inspectSlot(false,temporarySlot,validate);
    if (slot.blocked instanceof VersionError) return ()=>{throw slot.blocked;};
    previous=slot.raw[0];
  } catch {
    return ()=>{throw new SaveError("请检查浏览器存储权限");};
  }
  return (state,scene,ms,background)=>{
    const raw=encode(false,captureSave(state,scene,ms,background));
    decode(false,raw,validate,true);
    check(localStorage.getItem(temporaryKey)===previous,"其他窗口已更新临时存档");
    localStorage.setItem(temporaryKey,raw);
    if (raw!==previous && marked(temporarySlot,previous,0)) mark(temporarySlot,0,null);
    previous=raw;
  };
}

export function writeSlot(demo,index,state,scene,ms,background,validate,slot) {
  const save=captureSave(state,scene,ms,background);
  if (!demo && index==="auto" && !slot) return rotateAuto(save,validate);
  storeSaves([{slot:slot??inspectSlot(demo,index,validate),save}],validate);
}

// A file carries only one domain. The outer checksum also covers slot numbers.
export const fileLimit=12*1024*1024;
export function exportSaves(demo,entries) {
  check(entries.length,"没有可导出的存档");
  const saves=entries.map(({index,save})=>({index,record:parse(encode(demo,save))}));
  const file=seal({format:"PAL3.THREEJS",version:1,kind:kind(demo),saves});
  check(new Blob([file]).size<=fileLimit,"文件过大，请分栏导出");
  return file;
}
export function importSaves(demo,text,validate) {
  check(text.length<=fileLimit,"存档文件过大");
  const file=parse(text);
  check(file?.format==="PAL3.THREEJS","请选择本网页导出的 JSON 存档");
  check(file.version===1,"不支持此文件版本，请更新网页");
  check(file.kind===kind(demo),"剧情存档和测试存档不能混用");
  check(Array.isArray(file.saves) && file.saves.length && file.saves.length<=slots(demo).length);
  verify(file);
  const seen=new Set();
  return file.saves.map(entry=>{
    check(slots(demo).includes(entry?.index) && !seen.has(entry.index),"存档位置无效或重复");
    seen.add(entry.index);
    check(entry.record?.version===version,"不支持此存档版本，请更新网页");
    return {index:entry.index,save:decode(demo,JSON.stringify(entry.record),validate)};
  });
}
