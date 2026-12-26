// PAL3 clocks run from the impact, independently of the actor's next pose.
// A separate visual sequence keeps scatter out of combat's random stream.
const durations={damage:2000,critical:2000,heal:2500,sp:2500,mp:2500,miss:1000,money:3000,gu:3500,status:1500};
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
    let lane=0;
    while (live.some(e=>e.lane===lane && start-e.start<650)) lane++;
    const scatter=lane?((++serial%2?1:-1)*(13+serial%3*6)):0;
    live.push({el,point:point.clone(),kind,start,lane,scatter});
  }
  function update(now,camera,finished=false) {
    for (let i=live.length-1;i>=0;i--) {
      const e=live[i],elapsed=Math.max(0,now-e.start),ratio=elapsed/durations[e.kind];
      if (finished || ratio>=1) {
        if (e.el===hit) hit.hidden=true;else e.el.remove();
        live.splice(i,1);
        continue;
      }
      const p=e.point.clone().project(camera);
      e.el.hidden=p.z>1 || p.z< -1;
      const rise=e.kind==="miss"?ratio*32:elapsed*.03;
      const pulse=1+(e.kind==="critical" ? .65 : .28)*Math.max(0,1-elapsed/220);
      const style=e.el.style;
      style.left=(50+p.x*50)+"%";
      style.top=(50-p.y*50)+"%";
      style.opacity=1-ratio;
      style.transform="translate(calc(-50% + "+e.scatter+"px),-"+(rise+24*e.lane)+"px) scale("+pulse+")";
    }
  }
  return {hit,show,update,resume(dt){for (const e of live) e.start+=dt;},
    remove(){for (const e of live) e.el.remove();hit.remove();live.length=0;}};
}
