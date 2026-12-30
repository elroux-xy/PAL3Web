import {TILE,stepAt} from "./navigation.js";

const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
const colors={exit:"#73edbe",closed:"#a1adb0",portal:"#7cceff",stairs:"#ffb575"};
const center=([x,z,u,v])=>[(x+u+1)/2,(z+v+1)/2];
const tile=(layer,p)=>[(p.x-layer.x)/TILE,(p.z-layer.z)/TILE];

// PAL3 PlayerActorId order, independent of formation, leader swaps and the
// two Longkui appearances. Hua Ying is a companion, never a separate slot.
export function nextLeader(party,current) {
  if (party.length<2 || !party.includes(current)) return;
  for (let i=1;i<5;i++) {
    const id=(current+i)%5;
    if (party.includes(id)) return id;
  }
}

// Only use real exit records, including routes filtered out at this stage.
// A scripted cutaway that visits another map is not necessarily a door.
export function mapPoints(world,catalog,level,{objects,climbs,enabled=()=>true}={}) {
  const layer=world.layers[level],points=[];
  function add(type,name,[x,y]) {
    if (!(x>=0 && x<=layer.w && y>=0 && y<=layer.h)) return;
    if (!points.some(p=>p.x===x && p.y===y && p.name===name))
      points.push({x,y,type,name});
  }
  function destination(target) {
    const scene=catalog.find(s=>s.city===target.city && s.code===target.code);
    if (!scene) return target.city+" · "+target.code;
    return scene.city===world.info.city && scene.label!=="外景" ? scene.label :
      scene.title+" · "+scene.label;
  }
  for (const e of world.allExits??world.exits) {
    if (level!==e.level) continue;
    const open=world.exits.find(a=>a.id===e.id);
    const target=open?.target??e.target;
    const pass=open && enabled(e,target);
    // Some source rectangles straddle the boundary (M19/3). Two other
    // records are wholly outside their NAV and duplicate working doors.
    const [a,b,c,d]=e.rect;
    if (a>=layer.w || b>=layer.h || c<0 || d<0) continue;
    const mark=center([Math.max(0,a),Math.max(0,b),Math.min(layer.w-1,c),Math.min(layer.h-1,d)]);
    add(pass?"exit":"closed",(e.label || destination(target))+(pass?"":" · 未开放"),mark);
  }
  const portals=l=>l?.portals??l?.mapPortals??[];
  for (const [i,rect] of portals(layer).entries()) {
    if (portals(world.layers[1-level])[i])
      add("stairs","通往第 "+(2-level)+" 层",center(rect));
  }
  const programs=world.mechanisms?.programs;
  for (const t of objects??world.mechanisms?.objects??[]) {
    if (!t.active || !t.times) continue;
    const ends=climbs?.get(t);
    if (ends) {
      for (const [i,end] of ends.entries()) if (end.level===level)
        add("stairs",i?"攀爬下行":"攀爬上行",tile(layer,end.point));
      continue;
    }
    if (t.level!==level) continue;
    const name={5:"移动浮台",6:"地洞",15:"攀爬",22:"升降台",32:"食人花",35:"滑道",
      38:"神树传送点",39:"升降通道",40:"升降踏板"}[t.kind];
    const script=programs?.[t.script];
    const to=script?.ops.find(([,op])=>op===203)?.[2][1];
    if (!name && !(t.kind===0 && to!=null)) continue;
    const rect=t.rect?.some(Boolean) && [0,6,32,35,39].includes(t.kind);
    const where=rect?center(t.rect):tile(layer,{x:t.pos[0],z:t.pos[2]});
    const target=script?.exit;
    const label=name??"传送点";
    const next=t.kind===39?t.params[0]:to;
    const detail=target?destination(target):next!=null && next!==level?"第 "+(next+1)+" 层":"";
    add([0,32,38].includes(t.kind)?"portal":"stairs",detail?label+" → "+detail:label,where);
  }
  return points;
}

// Trace runs of valid NAV cells. Adjacent walkable cells can be separated
// by a cliff. Preserve those edges even when the fill is continuous.
function trace(layer) {
  const {w,h,heights}=layer,fill=new Path2D(),edge=new Path2D();
  let left=w,right=0,top=h,bottom=0;
  const valid=i=>heights[i]!==-99999;
  for (let z=0;z<h;z++) {
    for (let x=0;x<w;) {
      if (!valid(z*w+x)) {x++;continue;}
      const start=x;
      while (x<w && valid(z*w+x)) {
        const i=z*w+x,y=heights[i],step=stepAt(layer,x,z);
        if (!z || !valid(i-w) || Math.abs(heights[i-w]-y)>step) {
          edge.moveTo(x,z);edge.lineTo(x+1,z);
        }
        if (z===h-1 || !valid(i+w)) {edge.moveTo(x,z+1);edge.lineTo(x+1,z+1);}
        if (x>start && Math.abs(heights[i-1]-y)>step) {edge.moveTo(x,z);edge.lineTo(x,z+1);}
        x++;
      }
      fill.rect(start,z,x-start,1);
      edge.moveTo(start,z);edge.lineTo(start,z+1);edge.moveTo(x,z);edge.lineTo(x,z+1);
      left=Math.min(left,start);right=Math.max(right,x);top=Math.min(top,z);bottom=Math.max(bottom,z+1);
    }
  }
  return {fill,edge,left,right,top,bottom};
}

export function fieldAtlas(view,button,leader,host) {
  const root=document.createElement("div");
  root.className="fieldAtlas";
  root.id=button.id+"Panel";
  root.hidden=true;
  root.setAttribute("role","region");
  root.setAttribute("aria-label","场景地图");
  root.innerHTML=`
    <div class="atlasHeader">
      <span class="atlasNorth">北</span><strong></strong>
      <select aria-label="查看楼层"></select>
      <button type="button" data-action="close" aria-label="关闭地图">关闭</button>
    </div>
    <div class="atlasView">
      <canvas tabindex="0" aria-label="导航地图，可拖动、滚轮或双指缩放"></canvas>
      <div class="atlasLegend"><span>领队</span><span>出入口</span><span>传送</span><span>通道</span><span>未开放</span></div>
      <output hidden></output>
    </div>
    <div class="atlasTools">
      <select aria-label="查看地图标记"></select>
      <button type="button" data-action="locate">定位</button>
      <button type="button" data-action="fit">全图</button>
      <button type="button" data-action="out" aria-label="缩小">−</button>
      <button type="button" data-action="in" aria-label="放大">＋</button>
    </div>`;
  view.append(root);
  button.setAttribute("aria-controls",root.id);
  button.setAttribute("aria-expanded","false");
  const canvas=root.querySelector("canvas"),ctx=canvas.getContext("2d");
  const [floor,list]=root.querySelectorAll("select"),title=root.querySelector("strong"),note=root.querySelector("output");
  const form=host.form;
  const onFoot=()=>!!host.world() && !host.cameraMode?.();
  const canLead=()=>onFoot() && (!host.canChange || host.canChange());
  const pointers=new Map(),blocked=[],cache=new Map();
  let map,world,points,selected,layer,width,height,scale,fit,cx,cy,last,drag,redraw;
  function project(x,y) {return [(x-cx)*scale+width/2,(y-cy)*scale+height/2];}
  function draw() {
    redraw=0;
    if (root.hidden || !width || !height) return;
    const dpr=Math.min(devicePixelRatio,2);
    if (canvas.width!==Math.round(width*dpr) || canvas.height!==Math.round(height*dpr)) {
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.save();
    ctx.translate(width/2,height/2);
    ctx.scale(scale,scale);
    ctx.translate(-cx,-cy);
    ctx.fillStyle="#326b68";ctx.fill(map.fill);
    ctx.lineWidth=1.15/scale;ctx.strokeStyle="#93ccc2";ctx.stroke(map.edge);
    ctx.restore();
    // Reserve space for markers and the facing arrow before placing names.
    // At small scales keep the symbols, and offer every name in the picker.
    const obstacles=points.map(p=>project(p.x,p.y));
    if (layer===host.level()) obstacles.push(project(...last));
    const labels=[];
    ctx.font='13px "Microsoft YaHei",sans-serif';ctx.textBaseline="middle";
    const ordered=selected?[selected,...points.filter(p=>p!==selected)]:points;
    for (const p of ordered) {
      const [x,y]=project(p.x,p.y);
      if (x<0 || x>width || y<0 || y>height) continue;
      const w=ctx.measureText(p.name).width+12;
      for (const [a,b] of [[x-w/2,y-32],[x-w/2,y+11],[x+12,y-11],[x-w-12,y-11]]) {
        if (a<4 || a+w>width-4 || b<4 || b+22>height-4 ||
            obstacles.some(([u,v])=>u>a-9 && u<a+w+9 && v>b-9 && v<b+31) ||
            labels.some(r=>a<r.x+r.w+3 && a+w+3>r.x && Math.abs(b-r.y)<24)) continue;
        labels.push({x:a,y:b,w});
        ctx.fillStyle="#09232ce8";ctx.beginPath();ctx.roundRect(a,b,w,22,5);ctx.fill();
        ctx.fillStyle=colors[p.type];ctx.fillText(p.name,a+6,b+11);
        break;
      }
    }
    for (let i=ordered.length-1;i>=0;i--) {
      const p=ordered[i];
      const [x,y]=project(p.x,p.y);
      ctx.save();ctx.translate(x,y);
      if (p===selected) {
        ctx.strokeStyle="#fff1b4";ctx.lineWidth=1.5;
        ctx.beginPath();ctx.arc(0,0,11,0,2*Math.PI);ctx.stroke();
      }
      ctx.fillStyle=colors[p.type];ctx.strokeStyle="#0c3339";ctx.lineWidth=2;
      ctx.beginPath();
      if (p.type==="stairs") {ctx.rotate(Math.PI/4);ctx.rect(-5,-5,10,10);}
      else ctx.arc(0,0,6,0,2*Math.PI);
      ctx.fill();ctx.stroke();
      if (p.type==="portal") {ctx.beginPath();ctx.arc(0,0,2,0,2*Math.PI);ctx.stroke();}
      ctx.restore();
    }
    if (layer===host.level()) {
      const [x,y,angle]=last;
      ctx.save();ctx.translate(...project(x,y));ctx.rotate(-angle);
      ctx.fillStyle="#ffdc6d";ctx.strokeStyle="#432c09";ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(0,13);ctx.lineTo(9,-10);ctx.lineTo(0,-6);ctx.lineTo(-9,-10);
      ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    }
  }
  function paint() {
    cx=clamp(cx,map.left,map.right);cy=clamp(cy,map.top,map.bottom);
    redraw||=requestAnimationFrame(draw);
  }
  function select(p) {
    selected=p;
    list.selectedIndex=p?points.indexOf(p)+1:0;
    note.hidden=!p;
    note.textContent=p?.name??"";
  }
  function reset() {
    select(null);scale=fit;cx=(map.left+map.right)/2;cy=(map.top+map.bottom)/2;
    paint();
  }
  function resize() {
    if (root.hidden) return;
    width=canvas.clientWidth;height=canvas.clientHeight;
    const ratio=scale/fit;
    fit=Math.min(Math.max(30,width-52)/Math.max(1,map.right-map.left),
      Math.max(30,height-58)/Math.max(1,map.bottom-map.top));
    scale=fit*(ratio||1);
    paint();
  }
  function showLayer(n) {
    layer=n;floor.value=String(n);
    const nav=world.layers[n];
    points=host.points(n);
    if (!cache.has(n)) cache.set(n,trace(nav));
    map=cache.get(n);
    // The free camera may stand outside the walkable area.
    const bounds=points.slice();
    if (layer===host.level()) {
      const [x,y]=tile(nav,host.actor().position);
      bounds.push({x,y});
    }
    for (const p of bounds) {
      map.left=Math.min(map.left,p.x);map.right=Math.max(map.right,p.x);
      map.top=Math.min(map.top,p.y);map.bottom=Math.max(map.bottom,p.y);
    }
    const names=new Map();
    list.replaceChildren(new Option("标记 · "+points.length,""),...points.map((p,i)=>{
      const index=(names.get(p.name)??0)+1;
      names.set(p.name,index);
      return new Option(index>1?p.name+" · "+index:p.name,i);
    }));
    list.disabled=!points.length;
    resize();reset();
  }
  function locate(p) {
    scale=Math.max(scale,fit*2);
    [cx,cy]=p?[p.x,p.y]:last;
    select(p);paint();
  }
  function zoom(factor,x=width/2,y=height/2) {
    const next=clamp(scale*factor,fit*.65,Math.max(16,fit*10));
    cx+=(x-width/2)*(1/scale-1/next);cy+=(y-height/2)*(1/scale-1/next);
    scale=next;paint();
  }
  new ResizeObserver(resize).observe(canvas);
  floor.onchange=()=>showLayer(+floor.value);
  list.onchange=()=>list.selectedIndex?locate(points[list.selectedIndex-1]):reset();
  root.onclick=e=>{
    switch(e.target.dataset.action) {
      case "close": close();break;
      case "in": zoom(1.4);break;
      case "out": zoom(1/1.4);break;
      case "fit": reset();break;
      case "locate": if (layer!==host.level()) showLayer(host.level());locate(null);break;
    }
  };
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?28:1),-300,300)*.002),e.offsetX,e.offsetY);
  },{passive:false});
  function gesture() {
    const [a,b]=pointers.values();
    return b?[(a.x+b.x)/2,(a.y+b.y)/2,Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))]:[a.x,a.y,0];
  }
  canvas.onpointerdown=e=>{
    if (e.button!==0 || pointers.size>=2) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    if (pointers.size===1) drag={x:e.offsetX,y:e.offsetY};
    else drag=null;
  };
  canvas.onpointermove=e=>{
    if (!pointers.has(e.pointerId)) return;
    if (drag && Math.hypot(e.offsetX-drag.x,e.offsetY-drag.y)<5) return;
    drag=null;
    const [x,y,d]=gesture();
    pointers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    const [u,v,r]=gesture();
    cx-=(u-x)/scale;cy-=(v-y)/scale;
    zoom(d?r/d:1,u,v);
  };
  canvas.onpointerup=e=>{
    if (!pointers.delete(e.pointerId) || !drag) return;
    drag=null;
    let nearest=null,best=e.pointerType==="touch"?24:14;
    for (const p of points) {
      const [x,y]=project(p.x,p.y),d=Math.hypot(x-e.offsetX,y-e.offsetY);
      if (d<best) {nearest=p;best=d;}
    }
    select(nearest);paint();
  };
  canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(pointers.delete(e.pointerId)) drag=null;};
  function track() {
    const {position,angle}=host.actor(),[x,y]=tile(world.layers[host.level()],position);
    if (!last || last[0]!==x || last[1]!==y || last[2]!==angle) {
      last=[x,y,angle];paint();
    }
  }
  function close(focus=true) {
    if (root.hidden) return;
    root.hidden=true;
    button.setAttribute("aria-expanded","false");
    for (const el of blocked) el.inert=false;
    blocked.length=0;pointers.clear();cache.clear();
    canvas.width=canvas.height=1;
    list.replaceChildren();
    last=world=points=map=selected=drag=null;
    if (focus) host.canvas.focus({preventScroll:true});
  }
  function toggle() {
    if (!root.hidden) return close();
    if (!host.ready()) return;
    host.cancel();
    world=host.world();
    root.querySelector(".atlasLegend span").textContent=host.cameraMode?.()?"镜头":"领队";
    const {title:city,label,code}=world.info;
    title.textContent=city+" · "+label+(/^(迷宫|室内)$/.test(label)?" "+code:"");
    floor.replaceChildren(...world.layers.map((_,i)=>new Option("第 "+(i+1)+" 层",i)));
    floor.hidden=world.layers.length===1;
    root.hidden=false;
    button.setAttribute("aria-expanded","true");
    // Keep the field clocks alive. A game dialog would pause the simulation.
    for (const el of [...view.children,...view.parentElement.querySelectorAll(".storyBar>*,.worldBar>*,#journey>*")]) {
      if (el!==root && el!==button && !el.inert && !el.matches(".fullToggle,.appNotice")) {
        el.inert=true;blocked.push(el);
      }
    }
    showLayer(host.level());track();
    canvas.focus({preventScroll:true});
  }
  function cycle() {
    if (!root.hidden || !host.ready() || !canLead()) return;
    const id=nextLeader(host.party(),host.current());
    if (id==null) return;
    // Unlike opening the atlas, cycling the leader leaves live input held.
    host.change(id);
  }
  button.onclick=toggle;leader.onclick=cycle;
  form.onclick=()=>{
    if (!root.hidden || !host.ready() || !canLead() || host.current()!==2) return;
    host.cancel();
    host.toggleForm();
    host.canvas.focus({preventScroll:true});
  };
  window.addEventListener("keydown",e=>{
    if (view.parentElement.hidden || view.closest("[inert]")) return;
    if (!root.hidden) {
      e.stopImmediatePropagation();
      if (e.target===canvas && (e.code.startsWith("Arrow") || e.code==="Space")) e.preventDefault();
      if (e.code==="KeyM" || e.code==="Escape") {
        e.preventDefault();if (!e.repeat) close();
      } else if (e.code==="Tab") {
        // Keep keyboard focus among the overlay controls without cycling the party.
        e.preventDefault();
        const controls=[...root.querySelectorAll("button,select")].filter(el=>!el.hidden && !el.disabled);
        const i=controls.indexOf(document.activeElement);
        controls[(i+(e.shiftKey?-1:1)+controls.length)%controls.length].focus({preventScroll:true});
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
        e.target.matches?.("input,select,textarea,[contenteditable]")) return;
    // Shift can be the run modifier. Keep normal Shift+Tab focus traversal at rest.
    const cycling=e.code==="Tab" && (!e.shiftKey || [...host.keys].some(k=>/^(Key[WASD]|Arrow)/.test(k)));
    if (e.code==="KeyM" || cycling && canLead()) {
      if (!host.ready() || document.querySelector("dialog[open]")) return;
      e.preventDefault();e.stopImmediatePropagation();
      if (!e.repeat) (e.code==="KeyM"?toggle:cycle)();
    }
  },true);
  function sync() {
    const ready=!!host.ready(),show=onFoot() && host.party().length>1;
    if (button.disabled===ready) button.disabled=!ready;
    if (leader.hidden===show) leader.hidden=!show;
    const locked=!ready || !root.hidden || !canLead();
    if (leader.disabled!==(locked || !show)) leader.disabled=locked || !show;
    const longkui=onFoot() && host.current()===2;
    if (form.hidden===longkui) form.hidden=!longkui;
    if (form.disabled!==locked) form.disabled=locked;
    if (longkui) {
      const label=host.isRed()?"切至蓝葵":"切至红葵";
      if (form.textContent!==label) form.textContent=label;
    }
    if (!root.hidden) {
      if (!ready || world!==host.world()) close(false);
      else track();
    }
  }
  return {sync,close,get open(){return !root.hidden;}};
}
