import {gameTime} from "./activity.js";
import {ScriptMachine} from "./sce.js";
import {node} from "./native-ui.js";
import {pictures,travelScreen} from "./travel-ui.js";
import {sceneryCell} from "./navigation.js";

// Run the real landing branch (notably Q08/Q08P) without mutating the current scene.
export async function destination(region,state) {
  const target={level:0};
  const vm=new ScriptMachine({1:region.script},(op,[x,y,z])=>{
    if (op===63) {target.city=x.toUpperCase();target.code=y.toUpperCase();}
    if (op===21) target.tile=[y,z];
    if (op===23) target.heading=y*Math.PI/4-Math.PI;
    if (op===203) target.level=y;
    if (op===211) target.teamArrival=true;
    if (op===68) target.label=x;
  },Math.random,state);
  if (state.flightPreview!=null) {
    // Evaluate the matching Shu branch without changing gameplay globals.
    vm.globals=new Map(vm.globals);
    vm.globals.set(0x8000,state.flightPreview);
  }
  await vm.run(1);
  return target.city && target.tile ? target : null;
}

// Pal3.Unity WorldMapDefinition.IsMazeLanding (PAL3). A BigMap script
// alone does not authorize departure, even when it contains a valid tile.
const returnRegions=new Set([3,4,5,8,12,14,16,17,18,23,24,29,30,32,33]);
export async function mazeLanding(regions,info) {
  if (!info.maze) return null;
  const id=regions.findIndex(r=>r.city===info.city);
  if (!returnRegions.has(id)) return null;
  // All 15 scripts are unconditional. Use the same scene, NAV and tile
  // as the inbound flight without reading or writing any party state.
  const target=await destination(regions[id],{});
  return target?.city===info.city && target.code===info.code ? {...target,id} : null;
}

export function mazeFlightBlock(state,world,level,p) {
  if (!world.info.maze) return null;
  const landing=world.flightLanding;
  if (!landing) return "现在不能御剑飞行。此场景没有返程点。";
  const {id,tile:[x,z]}=landing;
  if (state.worldRegions[id]!==2) return "此地尚未开放御剑飞行。";
  const stage=state.flightPreview??state.globals.get(0x8000)??0;
  if ((id===4 || id===14) && stage<110900 || id===33 && stage<151100)
    return "当前剧情尚不能御剑离开此地。";
  const layer=world.layers[level];
  const cell=layer && sceneryCell(layer,p.x,p.z);
  if (level!==landing.level || !layer || cell<0 ||
      (cell%layer.w-x)**2+(Math.floor(cell/layer.w)-z)**2>9)
    return "现在不能御剑飞行。请回到御剑落点同层三格以内。";
  return null;
}

function prepare(img,r) {
  const tile=document.createElement("canvas");
  tile.width=r.w;tile.height=r.h;
  const ctx=tile.getContext("2d");
  ctx.drawImage(img,0,r.h-img.height);
  const pixels=ctx.getImageData(0,0,r.w,r.h);
  const mask=pixels.data;
  const frames=[img];
  for (const strength of [1,.55]) {
    const lit=ctx.getImageData(0,0,r.w,r.h);
    for (let i=0;i<mask.length;i+=4)
      for (let c=0;c<3;c++) lit.data[i+c]+=strength*r.rgb[c];
    const frame=tile.cloneNode();
    frame.getContext("2d").putImageData(lit,0,0);
    frames.push(frame);
  }
  return {...r,frames,hit:(x,y)=>x>=0 && x<r.w && y>=0 && y<r.h && mask[4*(Math.floor(y)*r.w+Math.floor(x))+3]>6};
}

const center=r=>[r.x+Math.ceil(r.w/2),r.y+Math.ceil(r.h/2)];
const clamp=(x,max)=>Math.max(0,Math.min(x,max));

export async function swordFlight(game,state,city,theme) {
  const ui=travelScreen(game,"御剑飞行",theme);
  const {hud,dialog}=ui,canvas=node(hud,"canvas"),ctx=canvas.getContext("2d");
  canvas.width=800;canvas.height=600;
  const {regions,tiles,spirit}=game.flight;
  const visible=regions.map((r,id)=>({...r,id,mode:state.worldRegions[id]})).filter(r=>r.mode);
  const origin=regions.find(r=>r.city===city)||regions[36];
  let [x,y]=center(origin),left=0,top=0;
  function pan(a,b) {left=clamp(a,736);top=clamp(b,424);}
  function follow() {pan(x-400,y-300);}
  follow();
  try {
    const images=await pictures(ui,[...tiles,...visible.map(r=>r.image),...Object.values(spirit).flat()]);
    if (!dialog.open) return ui.result;
    const locations=visible.map((r,i)=>prepare(images[24+i],r));
    const map=document.createElement("canvas");
    map.width=1536;map.height=1024;
    tiles.forEach((_,i)=>map.getContext("2d").drawImage(images[i],256*(i%6),256*Math.floor(i/6)));
    const keys=new Set();
    let pointer,press,hover,dir="lu",blinkTime=0,flight,last=gameTime();
    const locate=e=>{
      const rect=hud.getBoundingClientRect();
      return [(e.clientX-rect.left)*800/rect.width,(e.clientY-rect.top)*600/rect.height];
    };
    const hit=([a,b])=>a>=0 && a<800 && b>=0 && b<600 &&
      locations.findLast(r=>r.hit(a+Math.round(left)-r.x,b+Math.round(top)-r.y));
    dialog.onpointermove=e=>{
      pointer=locate(e);
      if (!press) return;
      const dx=pointer[0]-press.a,dy=pointer[1]-press.b;
      if (Math.hypot(dx,dy)>5) press.drag=true;
      if (press.drag) pan(press.left-dx,press.top-dy);
    };
    dialog.onpointerdown=e=>{
      if (e.button!==0 || ui.busy || ui.asking) return;
      const [a,b]=pointer=locate(e);
      press={a,b,left,top,r:hit(pointer)};
      dialog.setPointerCapture(e.pointerId);
    };
    dialog.onpointercancel=()=>{press=pointer=null;};
    dialog.onpointerleave=()=>{pointer=null;};
    dialog.onpointerup=async e=>{
      const down=press;press=null;
      if (!down || down.drag || !down.r || down.r!==hit(locate(e))) return;
      const r=down.r;
      pointer=null;keys.clear();
      const target=r.mode===2 && await destination(r,state);
      if (!target) return ui.ask("现在不能前往"+r.name+"。",()=>{});
      ui.ask("要去“"+r.name+"”吗？",()=>{
        const point=center(r);
        if (point[0]!==x) dir=(point[0]>x?"r":"l")+(point[1]>y?"d":"u");
        ui.busy=true;flight={point,target};hover=null;
      },()=>{});
    };
    dialog.addEventListener("keydown",e=>{if (!ui.asking) keys.add(e.key);});
    dialog.onkeyup=e=>keys.delete(e.key);
    dialog.onblur=()=>keys.clear();
    function release() {keys.clear();press=pointer=null;}
    document.addEventListener("pal3activity",release);
    ui.result.finally(()=>document.removeEventListener("pal3activity",release));
    function tick(now) {
      now=gameTime(now);
      if (!dialog.open) return;
      const dt=Math.min(.1,(now-last)/1000);
      last=now;
      if (flight) {
        const [tx,ty]=flight.point;
        const step=v=>Math.sign(v)*Math.min(Math.abs(v),120*dt);
        x+=step(tx-x);y+=step(ty-y);follow();
        if (tx===x && ty===y) return ui.close(flight.target);
      } else if (!ui.asking) {
        blinkTime+=dt;
        const [a,b]=pointer||[400,300];
        const dx=Number(a<20||keys.has("ArrowLeft")||keys.has("a"))-Number(a>=780||keys.has("ArrowRight")||keys.has("d"));
        const dy=Number(b<20||keys.has("ArrowUp")||keys.has("w"))-Number(b>=580||keys.has("ArrowDown")||keys.has("s"));
        if (!press) pan(left-dx*dt*240,top-dy*dt*240);
        hover=pointer && hit(pointer);
        hud.dataset.region=hover?.name||"";
      }
      const ox=Math.round(left),oy=Math.round(top);
      ctx.drawImage(map,-ox,-oy);
      for (const r of locations) {
        const step=Math.floor(blinkTime*60);
        if (step<78 && state.newRegions.includes(r.id))
          ctx.globalAlpha=clamp((step>=26 && step<52?255-(step-26)*10:step%52*10)/255,1);
        const img=r.frames[r===hover && press?.r===r?2:r===hover?1:0];
        ctx.drawImage(img,r.x-ox,r.y-oy+r.h-img.height);
        ctx.globalAlpha=1;
      }
      const frame=24+locations.length+2*Object.keys(spirit).indexOf(dir)+Math.floor(now/200)%2;
      ctx.drawImage(images[frame],Math.round(x)-ox,Math.round(y)-oy);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    ui.result.then(()=>{state.newRegions=[];});
  } catch(e) {ui.close();throw e;}
  return ui.result;
}
