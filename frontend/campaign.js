import {node,decorateFrame} from "./native-ui.js";
import {fieldPanel} from "./field-panel.js";
import {appraise} from "./appraisal.js";
import {shop} from "./shop.js";
import {TILE,RADIUS,terrain,sceneryStep,stepAt,fits} from "./navigation.js";
import {walkOff} from "./maze-jump.js";
import {tilePoint} from "./exploration.js";


export const inside=([a,b,c,d],x,y)=>x>=a && x<=c && y>=b && y<=d;
export const grid=(layer,p)=>[Math.floor((p.x-layer.x)/TILE),Math.floor((p.z-layer.z)/TILE)];

export const investigationRange=80;
export function investigationDistance(t,p) {
  const [x,y,z,u,v,w]=t.bounds;
  if(!t.bounds.every(Number.isFinite) || x===u && y===v && z===w)
    return Math.hypot(p.x-t.pos[0],p.y-t.pos[1],p.z-t.pos[2]);
  const gap=(a,b,c)=>Math.max(0,a-Math.max(b,c),Math.min(b,c)-a);
  return Math.hypot(gap(p.x,x,u),gap(p.y+25,y,v),gap(p.z,z,w));
}

export function nearestInteraction(near,root) {
  const first=near[0]?.[0];
  if(first?.kind!==20) return first;
  const p=root.position,yaw=root.rotation.y;
  for(const [t,d] of near) {
    if(!t.npc || t.npc.userData.hostile || !t.script || d>=74) continue;
    const dx=t.npc.position.x-p.x,dz=t.npc.position.z-p.z;
    if(dx*Math.sin(yaw)+dz*Math.cos(yaw)>.87*Math.hypot(dx,dz)) return t;
  }
  return first;
}

export {jumpLanding} from "./maze-jump.js";

// Scripted actors may leave NAV. Free movement must always reach a valid tile.
// Connect the two lips of a gap only within authored SCN jump regions.
export function findPath(layer,p,request,people,jumps) {
  const {w,h,heights:H}=layer,step=request.step??layer.step??26;
  const limit=(u,v)=>layer.ramps && request.step==null && !request.monster ? stepAt(layer,u,v) : step;
  const [sx,sy]=grid(layer,p),start=sx+w*sy;
  const blocked=new Set();
  for (const n of people) {
    if (!n.visible || n.userData.hostile || n.userData.level!==request.level) continue;
    const [x,z]=grid(layer,n.position);
    for (let i=x-2;i<=x+2;i++) for (let j=z-2;j<=z+2;j++) {
      if (Math.hypot(layer.x+(i+.5)*12-n.position.x,layer.z+(j+.5)*12-n.position.z)<22) blocked.add(i+j*w);
    }
  }
  for (const {rect:[x,y,u,v]} of request.avoid??[]) {
    for (let i=x;i<=u;i++) for (let j=y;j<=v;j++) blocked.add(i+w*j);
  }
  const pit=(x,y)=>layer.trapAt?.(tilePoint(layer,[x,y]));
  const valid=(x,y)=>x>=0 && y>=0 && x<w && y<h && H[x+w*y]!==-99999 && !blocked.has(x+w*y)
    && !(request.monster && layer.scenery?.has(x+w*y))
    && !layer.contacts?.some(o=>o.solid && o.distance(layer.x+(x+.5)*TILE,H[x+w*y],layer.z+(y+.5)*TILE)<RADIUS);
  const corner=(a,b,u,v)=>valid(a,v) && valid(u,b) && (!request.monster ||
    [H[a+v*w],H[u+b*w]].every(h=>Math.abs(h-H[a+b*w])<=step && Math.abs(h-H[u+v*w])<=step));
  // Clicking inside a solid prop should still walk up to its edge.
  const prop=request.direct && !request.monster && !request.lineOnly && layer.contacts?.find(o=>o.solid && o.distance(...request.pos)<RADIUS);
  const accept=prop?point=>prop.distance(point.x,point.y,point.z)<=prop.reach:request.accept;
  const {rect}=request;
  const x=(request.pos?.[0]-layer.x)/TILE-.5,z=(request.pos?.[2]-layer.z)/TILE-.5;
  // Repeated mouse commands should not keep taking the first diagonal of
  // equally short BFS routes. Prefer a clear line, then route around obstacles.
  if (request.direct && !prop) {
    // A held pointer follows the camera. Re-aiming at tile centres on every
    // refresh makes an oblique walk alternate between straight and diagonal.
    const {held,pos}=request;
    const dx=held?pos[0]-p.x:Math.round(x)-sx,dz=held?pos[2]-p.z:Math.round(z)-sy;
    const n=held?Math.ceil(Math.hypot(dx,dz)/4):Math.max(Math.abs(dx),Math.abs(dz));
    let a=sx,b=sy;
    const line=[];
    for (let i=1;i<=n;i++) {
      const sample=held && p.clone().set(p.x+i*dx/n,0,p.z+i*dz/n);
      const [u,v]=held?grid(layer,sample):[sx+Math.round(i*dx/n),sy+Math.round(i*dz/n)];
      if (pit(u,v) || !sceneryStep(layer,a+b*w,u+v*w) || !valid(u,v) || Math.abs(H[u+v*w]-H[a+b*w])>limit(u,v) ||
          (a!==u && b!==v && !corner(a,b,u,v))) break;
      const point=sample || tilePoint(layer,[u,v]);
      if (held && !fits(layer,point.x,point.z,H[a+b*w],line.at(-1)??p)) break;
      point.y=terrain(layer,point.x,point.z);
      if (held && layer.contacts?.some(o=>o.solid && o.distance(point.x,point.y,point.z)<RADIUS)) break;
      line.push(point);
      a=u;b=v;
    }
    if (line.length===n) return line;
    if (request.lineOnly) return null;
  }
  const prev=new Int32Array(w*h).fill(-1),queue=[start];
  prev[start]=start;
  const leap=new Set();
  let end=-1;
  for (let q=0;q<queue.length;q++) {
    const j=queue[q],a=j%w,b=Math.floor(j/w);
    if (accept) {
      const point=tilePoint(layer,[a,b]);
      point.y=terrain(layer,point.x,point.z);
      if (accept(point)) {
        // The centre may be in reach while the live position in this cell is not.
        if (j===start) return [point];
        end=j;break;
      }
    } else if (rect?inside(rect,a,b):Math.hypot(a-x,b-z)<=request.range) {end=j;break;}
    for (let u=-1;u<=1;u++) for (let v=-1;v<=1;v++) {
      const k=j+u+v*w;
      if (prev[k]!==-1 || !sceneryStep(layer,j,k) || !valid(a+u,b+v) || Math.abs(H[k]-H[j])>limit(a+u,b+v)) continue;
      // An explicitly requested fall is a destination, never a through path.
      const trap=pit(a+u,b+v);
      if (trap && (!request.enterPit || trap.script!==request.enterPit)) continue;
      if (u && v && !corner(a,b,a+u,b+v)) {
        // At a diagonal pinch accept only a level continuation, with
        // walkable cells on both banks (the bend by Bishan cave F).
        if (!jumps.length || Math.abs(H[k]-H[j])>2 ||
            !valid(a+2*u,b+v) && !valid(a+u,b+2*v)) continue;
      }
      prev[k]=j;queue.push(k);
    }
    if (!jumps.some(r=>inside(r,a,b)) || pit(a,b)) continue;
    for (let u=-13;u<=13;u++) for (let v=-13;v<=13;v++) {
      const k=j+u+v*w,n=Math.hypot(u,v);
      if (prev[k]!==-1 || layer.scenery?.has(k) || n<2 || n*TILE>160 || !valid(a+u,b+v) || Math.abs(H[k]-H[j])>70 ||
          (!layer.takeoffOnly && !jumps.some(r=>inside(r,a+u,b+v))) || pit(a+u,b+v)) continue;
      let gap=false;
      for (let i=1;i<n;i++) {
        const dx=Math.round(i*u/n),dy=Math.round(i*v/n);
        if (H[j+dx+w*dy]===-99999 || pit(a+dx,b+dy)) {gap=true;break;}
      }
      if (!gap || !walkOff(layer,a+u,b+v,blocked)) continue;
      leap.add(k);prev[k]=j;queue.push(k);
    }
  }
  if (end<0) return null;
  const path=[];
  for (let j=end;j!==start;j=prev[j]) {
    const point=tilePoint(layer,[j%w,Math.floor(j/w)]);
    point.y=terrain(layer,point.x,point.z);
    point.jump=leap.has(j);
    path.push(point);
  }
  return path.reverse();
}

export function interactions(game,resources,sounds,music) {
  const native=fieldPanel(game,sounds);
  function choose(title,choices,description="") {
    return native.open(({root,finish,play,note})=>{
      if (description) return void note(description,()=>finish(0));
      const group=node(root,"div","sceChoice");
      group.setAttribute("aria-label",title);
      decorateFrame(game,node(group,"span","nativeFrame"),"note");
      const options=choices.map((choice,i)=>{
        const b=node(group,"button","",/^\d+[.、]/.test(choice)?choice:(i+1)+"."+choice);
        b.onclick=()=>{play("wa002");finish(i);};
        return b;
      });
      group.onkeydown=e=>{
        const index=options.indexOf(e.target);
        if (e.key==="ArrowUp" || e.key==="ArrowDown") {
          e.preventDefault();
          options[(index+(e.key==="ArrowUp"?-1:1)+options.length)%options.length].focus();
        } else if (/^[1-9]$/.test(e.key)) options[Number(e.key)-1]?.click();
      };
      options[0]?.focus({preventScroll:true});
    });
  }
  async function inn(state,path,callbacks,run,rest) {
    const f=resources.shops[path].fields,price=Number(f.M_RestPrice);
    const chat=Number(f.M_ID);
    if (chat) {
      const action=await choose(f.M_Name,["住宿","聊天","离开"]);
      if (action===1) return run(chat);
      if (action!==0) return;
    }
    const callback=(i,message)=>callbacks[i]?run(callbacks[i]):choose(f.M_Name,["继续"],message);
    if (!await native.open(({prompt,finish})=>{
      prompt("住宿需要 "+price+" 文，确定住店吗？",()=>finish(true),()=>finish(false));
    })) return;
    if (state.money<price) return callback(1,f.M_NoEnough);
    await callback(0,f.M_Enough);
    if (await rest(price)) await callback(2,f.M_RestEnd);
  }
  return {
    choose,inn,pause:native.pause,
    trade:(state,path)=>shop(native,game,resources.shops[path],state,path),
    appraise:state=>appraise(native,game,resources.appraisal,state,music),
    cancel(){native.cancel();}
  };
}
