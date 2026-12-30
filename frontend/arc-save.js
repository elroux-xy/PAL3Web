// PAL3 retail v1, little endian. PAL3A shares the magic, but not the section layout.
// See Pal3.Unity OriginalSaveImporter (274c6ad6), PAL3 branch only.
import {GameState,positions,slots} from "./game-state.js";
import {flightAt} from "./flight-progress.js";
import {SaveError} from "./saves.js";
import {carriedCorpses} from "./justice-book.js";

const header=0xdc,localeSize=0x1d0,actorSize=0x580,poseSize=28,objectSize=0x290;
const recipes=[6202,6204,6210,6206,6223,6230,6224,6208];
const radians=Math.PI/180;
function require(ok,message="ARC 记录损坏或不完整") {
  if (!ok) throw new SaveError(message);
}
class Block extends DataView {
  part(p,length=this.byteLength-p) {
    require(p>=0 && length>=0 && p+length<=this.byteLength);
    return new Block(this.buffer,this.byteOffset+p,length);
  }
  byte(p) {return this.getUint8(p);}
  int(p) {return this.getInt32(p,true);}
  float(p) {
    const n=this.getFloat32(p,true);
    require(Number.isFinite(n));
    return n;
  }
  point(p) {
    const v=[this.float(p),this.float(p+4),this.float(p+8)];
    require(v.every(n=>Math.abs(n)<1e7),"存档中的位置异常");
    return v;
  }
  name(p,size=32) {
    let s="";
    for (let i=0;i<size && this.byte(p+i);i++) s+=String.fromCharCode(this.byte(p+i));
    require(/^[a-zA-Z0-9_-]+$/.test(s),"存档资源名称异常");
    return s.toLowerCase();
  }
  count(p,unit) {
    const n=this.int(p);
    require(n>=0 && n*unit<=this.byteLength-p-4);
    return n;
  }
}

function readMember(block,role,game,state) {
  const member=state.members[role],level=block.int(0x278);
  require(level>=1 && level<=100,"角色等级异常");
  member.levels=level-game.heroes[role].level;
  member.progress=Math.max(0,block.int(0x2e4)-game.experience[level]);
  member.equipment=slots.map((slot,i)=>{
    const offset=0x354+(i+5)%6*12,id=block.int(offset);
    if ([0,-1,65535].includes(id) || (role && i===0 && id===6603)) return null;
    const item=game.items[id];
    require(item?.kind===slot[0],"ARC 装备栏类型不符 "+id);
    if (!item.roles.includes(role)) {
      // Some retail editors leave a zero-count reference on the wrong
      // actor. The inventory already owns this copy. Never add another.
      require(block.int(offset+4)===0 && state.inventory.has(id),"ARC 角色无法装备 "+id);
      return null;
    }
    return id;
  });
  // Track permanent adjustments separately from gear, so changing gear still works.
  const base=state.baseAttributes(game,role);
  member.boost=base.map((value,i)=>block.int(0x27c+i*4)-value);
  member.current=[0,1,2].map(i=>block.int(0x3cc+4*i));
  require(member.current.every(n=>n>=0) && member.boost.every(n=>Math.abs(n)<1e7),"角色属性异常");
  member.ai=0;
  for (let i=0;i<6;i++) if (block.byte(actorSize-8+i)) member.ai|=[32,1,2,4,8,16][i];
  for (let i=0;i<5;i++) if (block.byte(0x2ac+i)) {member.conditions.add(i);break;}
  member.learned.clear();
  for (let i=0;i<6;i++) if (block.byte(0x420+i)) state.learn(game,role,block.int(0x408+i*4));
  for (let i=0;i<48;i++) {
    const id=block.int(0x428+i*4);
    if (!block.byte(0x4e8+i) || member.learned.has(id)) continue;
    if (!state.learn(game,role,id,block.byte(0x518+i))) continue;
    const rank=block.byte(0x548+i)+1;
    require(rank<=4,"仙术等级异常");
    member.ranks?.set(id,rank);
  }
  return positions[block.byte(actorSize-2)-1];
}

function readParty(players,locale,game,state) {
  const leader=locale.byte(0x12c);
  require(leader<5,"无法识别当前操控角色");
  state.party=[];
  state.formation.clear();
  const count=players.count(0x1ba5,12);
  let p=0x1ba9;
  for (let i=0;i<count;i++,p+=12) {
    const id=players.int(p),quantity=players.int(p+4);
    require(game.items[id] && quantity>0 && !state.inventory.has(id),"物品记录无效 "+id);
    state.inventory.set(id,quantity);
  }
  for (let i=0;i<6;i++) state.favor[i]=players.int(8+i*4)-20;
  for (let role=0;role<5;role++) {
    const record=players.part(0x20+role*actorSize,actorSize);
    const slot=readMember(record,role,game,state);
    if (!players.byte(0x1ba0+role)) {
      if (slot) state.members[role].lastPosition=slot;
      continue;
    }
    state.party.push(role);
    if (slot && ![...state.formation.values()].includes(slot)) state.formation.set(role,slot);
  }
  require(state.party.length,"存档没有出战角色");
  const first=state.party.indexOf(leader);
  if (first>0) [state.party[0],state.party[first]]=[leader,state.party[0]];
  for (const id of state.party) if (!state.formation.has(id))
    state.formation.set(id,positions.find(s=>![...state.formation.values()].includes(s)));
  const actor=state.members[leader],poison=locale.int(0x164);
  if (poison===31 || (poison>=0 && poison<=4)) {
    actor.conditions.clear();
    if (poison!==31) {
      actor.conditions.add(poison);
      actor.poison={id:poison,time:Math.max(0,locale.float(0x16c)),distance:Math.max(0,locale.float(0x154)),
        hurt:poison===4?Math.max(0,locale.float(0x168)):0};
    }
  }
  const remaining=60-locale.float(0x174);
  if (remaining>0 && remaining<=60) {
    [6402,6404,6403,6406].forEach((id,i)=>{
      if (players.byte(0x20+0x2ac+27+i)) state.effects.set(id,remaining*1000);
    });
    if (locale.byte(0x170)) state.effects.set(6405,remaining*1000);
  }
  state.collectedCorpses=carriedCorpses(state.inventory);
  require(p+8<=players.byteLength);
  state.money=players.int(p);
  require(state.money>=0,"金钱数值异常");
  const monsters=players.count(p+4,4);
  p+=8;
  require(p+monsters*4+poseSize+20<=players.byteLength);
  const ids=new Set(game.monsters.map(m=>m.id));
  for (let i=0;i<monsters;i++,p+=4) {
    const id=players.int(p);
    require(ids.has(id),"ARC 降妖谱怪物编号无效 "+id);
    state.defeatedMonsters.add(id);
  }
  const pet=players.part(p,poseSize);
  p+=poseSize;
  const forest=offset=>Array.from({length:10},(_,i)=>players.byte(p+offset+i));
  state.starForest={active:forest(0),captures:forest(10)};
  require(state.starForest.active.every(v=>v<=1) &&
    state.starForest.captures.every((v,i)=>v<=(i<2?30:i<4?20:10)),"ARC 星森记录无效");
  p+=20;
  // Some earlier writers reserved 20 zero DWORDs. Retail marks even an exhausted set.
  const blank=players.byteLength-p===80 && !new Uint8Array(players.buffer,players.byteOffset+p,80).some(Boolean);
  if (!blank && p<players.byteLength) {
    const tail=players.part(p,8);
    [3,4,1,2,5,7,6].forEach((offset,i)=>state.treasureUses.set(6119+i,tail.byte(offset)));
  }
  state.longkuiMode=locale.int(0x12d)===0x363031?1:0;
  state.swordEnergy=Math.min(200,Math.max(0,players.float(0x20+0x404)));
  return {leader,pet,petMode:players.int(0)};
}

function readMisc(misc,players,game,state) {
  state.caveWins=misc.getUint32(0x80,true);
  state.wishMoney=Math.min(5099,Math.max(0,misc.int(4)));
  state.wishReward=state.wishMoney>=5000;
  state.swordPurifying=!!misc.int(0x4c);
  state.justiceBook=!!misc.int(0x50);
  const selected=misc.int(0x124);
  require(selected>=0 && selected<=5,"魔剑属性异常");
  for (const i of [0,1,2,3,4].sort((a,b)=>Number(a===selected)-Number(b===selected))) {
    for (let side=0;side<2;side++)
      if (misc.byte(0xc+5*side+i)) state.purified.add(positions[i]+"阴阳"[side]);
  }
  state.sword={attack:misc.int(0x54)||35,sync:players.getUint32(0x420,true)||10};
  state.swordFlight=flightAt(game.flight.events,state.globals.get(32768)).swordFlight;
  for (let i=0;i<38;i++) {
    const status=misc.byte(0x58+i);
    if (status) state.worldRegions[i]=status;
  }
  for (let role=0;role<5;role++) for (const [i,id] of recipes.entries()) {
    if (!misc.byte(0x21+role*8+i)) continue;
    const rate=misc.float(0x84+(i*5+role)*4);
    require(rate>=0 && rate<=1,"合成成功率异常");
    (state.members[role].medicine??=new Map()).set(id,rate);
    state.recipes.add(id);
  }
  if (misc.byteLength<0x134) return;
  const store=misc.part(0x128),tail=0xe8+200*0x328;
  state.pawnInvestment=Math.max(0,store.int(0));
  if (store.byteLength<tail+32) return;
  const shop=state.pawn={stock:{},lastDividend:store.int(4)};
  ["period","accrual","unhock","manage"].forEach((field,i)=>{
    const value=store.int(tail+16+i*4);
    require(value>=0 && value<=(i===3?3:2),"新安当经营记录异常");
    shop[field]=value;
  });
  for (let mode=0;mode<4;mode++) {
    const count=store.int(tail+mode*4);
    require(count>=0 && count<=50);
    if (!count) continue;
    const stock=shop.stock[mode]={items:[],sold:new Set()};
    for (let i=0;i<count;i++) {
      const p=0xe8+(50*mode+i)*0x328,id=store.int(p);
      if (!game.items[id]) continue;
      stock.items.push(id);
      if (store.byte(p+0x320)) stock.sold.add(id);
    }
  }
}

function readHistory(data,state,scene,maps) {
  const rooms=data.count(0,0x84+8),current=scene.city+"_"+scene.code;
  let p=4;
  state.mechanisms=new Map();
  state.pickupFlags=new Map();
  state.chestFailures=new Map();
  state.ambientFlags=new Map();
  for (let r=0;r<rooms;r++) {
    const key=data.name(p)+"_"+data.name(p+32),area=Object.hasOwn(maps,key)?maps[key]:null;
    p+=0x84;
    const objects=data.count(p,objectSize);
    p+=4;
    for (let j=0;j<objects;j++,p+=objectSize) {
      if (!area) continue;
      const o=data.part(p,objectSize),id=o.byte(0),kind=o.byte(72),active=!!o.byte(1);
      const name=key+":"+id,t=area.objects.find(t=>t.id===id && t.kind===kind);
      const sub=o.byte(objectSize-8);
      let times=o.byte(2),switched=!!o.byte(3);
      if (kind===23 && t?.params[2]===2) continue;
      if (kind===22 && sub===2) switched=true;
      if (switched) state.switches.add(name);
      else state.switches.delete(name);
      if (kind===43) state.ambientFlags.set(name,active);
      if (kind===24) {
        state.pickupFlags.set(name,active);
        if (!active && sub===1) state.cleared.add(name);
      }
      if (kind===26) {
        const failures=o.byte(objectSize-7);
        require(failures<=3,"宝箱开启次数异常");
        if (failures) state.chestFailures.set(name,failures);
        if (sub===1) state.cleared.add(name);
      }
      if (kind===41 && sub===2) state.cleared.add(name);
      if (key===current && (t || [17,25,43].includes(kind))) scene.toggles.set(id,active);
      if (!t || t.times==null || kind===26 || kind===41) continue;
      if (kind===19 && sub===1 || kind===36 && sub===2 || kind===29 && sub===3) times=0;
      const level=o.byte(74)===255?t.level:o.byte(74);
      let pos=o.point(40);
      if (kind===5 && t.params[0]!==1 && sub===3 && !o.int(0x198) && t.path.length) pos=t.path.at(-1);
      if (kind===29 && sub===3) pos[1]=t.pos[1];
      if (active!==t.active || switched!==t.switched || times!==t.times || level!==t.level ||
          pos.some((v,i)=>v!==t.pos[i]) || o.int(0x198))
        state.mechanisms.set(name,{active,switched,times,level,pos,yaw:o.float(52)*radians});
    }
    const monsters=data.count(p,2);
    p+=4;
    for (let j=0;j<monsters;j++,p+=2) {
      if (!area || data.byte(p+1)) continue;
      const id=data.byte(p);
      if (area.monsters[id] && !area.monsters[id].respawn) state.cleared.add(key+":n"+id);
    }
  }
  require(p===data.byteLength,"场景历史长度不匹配");
}

function readScene(file,locale,layout,npcStart,info,party) {
  const {leader,pet,petMode}=party,{layers,npcs}=layout;
  function pose(block,id) {
    return {id,visible:!!block.byte(0),position:block.point(4),level:block.byte(16),
      yaw:block.float(20)*radians,action:"c01",auto:true,talk:{script:block.int(24),name:""}};
  }
  const cast=Array.from({length:5},(_,i)=>pose(locale.part(0xa0+i*poseSize,poseSize),i||-1));
  const player=cast[leader],level=player.level;
  require(layers[level],"角色所在导航层不存在");
  const [x,z,w,h]=layers[level],[px,,pz]=player.position;
  require(px>=x && px<x+12*w && pz>=z && pz<z+12*h,"角色位置超出本机地图");
  player.visible=true;
  cast.push({...pose(pet,5),visible:!!petMode,talk:{script:0,name:"花楹"}});
  const saved=[],held=[];
  if (npcStart) {
    const table=file.part(npcStart),count=table.count(0,poseSize);
    require(count===npcs.length && 4+count*poseSize===table.byteLength,"NPC 数量与本机场景不匹配");
    npcs.forEach(([id,stationary],i)=>{
      const block=table.part(4+i*poseSize,poseSize);
      if (id<=5) return;
      if (stationary) {held.push([id,!!block.byte(0)]);return;}
      const a=pose(block,id);
      saved.push([id,a.visible,a.yaw,a.position,a.talk.script,layers[a.level]?a.level:undefined]);
    });
  }
  const fov=locale.float(0x84),length=locale.float(0x90);
  require(fov>0 && fov<180 && length>0 && length<1e6,"镜头数据异常");
  const shot={yaw:locale.float(0x88)/radians,pitch:locale.float(0x8c)/radians,length};
  const song=locale.byte(0x178)?(locale.byte(0x17a)?locale.name(0x17a,16).toUpperCase():"NONE"):info.song;
  return {city:info.city.toLowerCase(),code:info.code.toLowerCase(),level,controlledRole:leader,petMode,cast,
    npcs:saved,arcHeld:held,snow:!!locale.byte(0x18d),shot,center:locale.point(0x94),follow:true,elapsed:0,song,locals:new Map(),
    toggles:new Map(),triggers:{},stage:info.title+" · "+info.label};
}

export async function convertArc(buffer,{game,catalog,resources,layout}) {
  const file=new Block(buffer);
  require(file.byteLength>=header && file.int(0)===0x4c4150 && file.byte(4)===1,"不是支持的仙剑三 ARC 存档");
  const [start,players,globals,history,sound,misc,a,b,past,npcs]=Array.from({length:10},(_,i)=>file.int(0x98+4*i));
  require(start===header && players===header+localeSize,"仅支持仙剑三本传，不支持问情篇或其他版本");
  const end=npcs||file.byteLength;
  require(players+0x1ba9<=globals && globals+4+53*24===history && history<sound && sound<past &&
    past<misc && misc+0x128<=end && (!npcs || npcs<=file.byteLength-4),"ARC 分区偏移异常");
  const locale=file.part(start,localeSize),key=locale.name(0)+"_"+locale.name(32);
  const info=catalog.find(r=>(r.city+"_"+r.code).toLowerCase()===key);
  require(info && resources.maps[key],"本机缺少或暂不支持场景 "+key);
  const state=new GameState();
  state.journey=state.rosterReady=true;
  require(file.int(globals)===53);
  for (let i=0;i<53;i++) {
    const p=globals+4+24*i;
    require(file.byte(p)===1 && file.getUint16(p+2,true)===4,"剧情变量格式异常");
    state.globals.set(32768+i,file.int(p+4));
  }
  const roles=file.part(players,globals-players);
  const party=readParty(roles,locale,game,state);
  const meta=await layout(key);
  file.part(past,misc-past).count(0,64);
  let fixedEnd=end,expected=misc+0x27cb4;
  for (const [i,offset] of [a,b].entries()) {
    if (!offset || !meta.layers[i]) continue;
    require(offset>=misc+0x128 && offset<=end-8);
    const w=file.int(offset),h=file.int(offset+4);
    require(w===meta.layers[i][2] && h===meta.layers[i][3] && offset+8+w*h<=end,"小地图尺寸与场景不符");
    if (!npcs) require(offset===expected);
    expected+=8+w*h;
    fixedEnd=Math.min(fixedEnd,offset);
  }
  if (!npcs) require(expected===end);
  readMisc(file.part(misc,fixedEnd-misc),roles,game,state);
  state.waterMagic=!!locale.byte(0x18e);
  const scene=readScene(file,locale,meta,npcs,info,party);
  readHistory(file.part(history,sound-history),state,scene,resources.maps);
  const seconds=file.getFloat32(0x48,true);
  return {state,scene,ms:seconds>0 && seconds<1e10?Math.round(seconds*1000):0};
}
