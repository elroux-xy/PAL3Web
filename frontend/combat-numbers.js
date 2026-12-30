// PAL3 clocks run from the impact, independently of the actor's next pose.
const durations={damage:2000,critical:2000,heal:2500,sp:2500,mp:2500,miss:1000,money:3000,gu:3500,status:1500};

// Two bounded sweeps per column. Never bounce between neighbours when
// the gap is smaller than the incoming line.
function placeRow(placed,x,start,w,h,top) {
  let y=start;
  const overlaps=b=>Math.abs(b.x-x)<(b.width+w)/2+3 && y<b.bottom+3 && y+h+3>b.y;
  for (let i=placed.length-1;i>=0;i--) {
    const b=placed[i];
    if (overlaps(b)) y=b.y-h-3;
  }
  if (y>=top) return y;
  y=start;
  for (const b of placed) if (overlaps(b)) y=b.bottom+3;
  return y;
}

// Resolve the whole frame together. The HUD already accounts for the
// cutout and folded bars. Keep everything in untransformed CSS pixels.
export function layoutNumbers(canvas,frame,size=1) {
  if (!frame.length) return;
  const screen=canvas.parentElement,hud=screen.querySelector("#battleHud")??screen;
  const width=screen.clientWidth,height=screen.clientHeight;
  const left=(hud===screen?0:hud.offsetLeft)+4,top=(hud===screen?0:hud.offsetTop)+4;
  const right=left+hud.clientWidth-8,bottom=top+hud.clientHeight-8;
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const placed=[];
  for (const panel of screen.querySelectorAll("#simAnnouncements>div:not([hidden])")) {
    const x=panel.parentNode.offsetLeft+panel.offsetLeft+panel.offsetWidth/2;
    const y=panel.parentNode.offsetTop+panel.offsetTop;
    placed.push({x,y,width:panel.offsetWidth,bottom:y+panel.offsetHeight});
  }
  for (const e of frame) {
    const w=e.el.offsetWidth,h=e.el.offsetHeight;
    if (w && h && right>left && bottom>top) e.pulse=Math.min(e.pulse,(right-left)/w,(bottom-top)/h);
    e.width=w*e.pulse;
    e.height=h*e.pulse;
    e.center=h/2;
  }
  for (const e of frame) {
    const anchor=e.x*width;
    const min=left+e.width/2,max=right-e.width/2;
    let x=clamp(anchor+e.scatter*size,min,max);
    const start=clamp(e.y*height-e.rise*size+e.center-e.height/2,top,bottom-e.height);
    let y=placeRow(placed,x,start,e.width,e.height,top);
    // A shallow landscape viewport can run out of rows. Try one adjacent
    // column on each side, keeping the projected anchor if all are full.
    if (y+e.height>bottom) {
      y=start;
      for (const side of [-1,1]) {
        const next=clamp(x+side*(e.width+3),min,max);
        const row=placeRow(placed,next,start,e.width,e.height,top);
        if (row+e.height<=bottom) {x=next;y=row;break;}
      }
    }
    placed.push({x,y,width:e.width,bottom:y+e.height});
    placed.sort((a,b)=>a.y-b.y);
    const style=e.el.style;
    style.left=e.x*100+"%";
    style.top=e.y*100+"%";
    style.opacity=1-e.ratio;
    const dy=y-e.y*height+e.height/2-e.center;
    style.transform=`translate(calc(-50% + ${x-anchor}px),${dy}px) scale(${e.pulse})`;
  }
}
export function battleNumbers(canvas,ally) {
  function label(primary) {
    const el=document.createElement("span");
    el.hidden=true;
    el.className=primary?"simDamage":"simFloat";
    canvas.after(el);
    return el;
  }
  const hit=label(true),live=[];
  let serial=0;
  function show(text,kind,point,start,primary=true) {
    if (primary) {
      const last=live.find(e=>e.el===hit);
      if (last) {
        const copy=hit.cloneNode(true);
        copy.className="simFloat";
        canvas.after(copy);
        last.el=copy;
      }
    }
    const el=primary?hit:label(false);
    el.textContent=text;
    el.dataset.kind=kind;
    el.dataset.side=ally?"ally":"enemy";
    const scatter=live.length?((++serial%2?1:-1)*(13+serial%3*6)):0;
    live.push({el,point:point.clone(),kind,start,scatter});
  }
  function update(now,camera,finished=false,frame) {
    if (!live.length) return;
    const labels=frame??[];
    for (let i=0;i<live.length;i++) {
      const e=live[i],elapsed=Math.max(0,now-e.start),ratio=elapsed/durations[e.kind];
      if (finished || ratio>=1) {
        if (e.el===hit) hit.hidden=true;else e.el.remove();
        live.splice(i--,1);
        continue;
      }
      const p=e.point.clone().project(camera);
      e.el.hidden=p.z>1 || p.z< -1;
      if (e.el.hidden) continue;
      const rise=e.kind==="miss"?ratio*32:elapsed*.03;
      const pulse=1+(e.kind==="critical" ? .65 : .28)*Math.max(0,1-elapsed/220);
      labels.push({el:e.el,x:(1+p.x)/2,y:(1-p.y)/2,scatter:e.scatter,rise,pulse,ratio});
    }
    if (!frame) layoutNumbers(canvas,labels);
  }
  return {hit,show,update,resume(dt){for (const e of live) e.start+=dt;},
    remove(){for (const e of live) e.el.remove();hit.remove();live.length=0;}};
}
