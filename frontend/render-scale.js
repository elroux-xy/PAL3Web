import {iphone} from "./touch-pad.js";

const budgets=new WeakMap();
export const pressure=renderer=>budgets.get(renderer)?.level??0;
let recent;
export const recentFrames=()=>recent;

// CSS bounds, projection and input stay at viewport size. Use wall time even
// when the encounter clock runs at a different rate.
export function renderScale(renderer,desktopLimit,effects=false) {
  const budget={level:0,ms:0,p95:0,slow:0,ratio:1};
  budgets.set(renderer,budget);
  const canvas=renderer.domElement;
  let width=0,height=0,limit=iphone?1.25:desktopLimit;
  let last=0,elapsed=0,fast=0,slow=0,warmup=0;
  const samples=[];
  function apply() {
    const ratio=budget.ratio=Math.min(devicePixelRatio,limit);
    if(canvas.width!==Math.floor(width*ratio) || canvas.height!==Math.floor(height*ratio)
        || renderer.getPixelRatio()!==ratio) renderer.setDrawingBufferSize(width,height,ratio);
  }
  function reset() {
    last=elapsed=fast=slow=samples.length=0;
    warmup=effects?8:0;
  }
  function resize(w,h) {
    width=w;height=h;
    reset();
    apply();
  }
  function frame(now) {
    if(!width || !height || document.hidden || !effects && !iphone) return;
    const dt=now-last;
    if(!last || dt<=0 || dt>250) {reset();last=now;return;}
    last=now;
    if(warmup>0) {warmup--;return;}
    elapsed+=dt;
    samples.push(dt);
    if(elapsed<1000) return;
    const mean=elapsed/samples.length;
    budget.ms=mean;
    budget.p95=samples.sort((a,b)=>a-b)[Math.ceil(samples.length*.95)-1];
    budget.slow=samples.filter(t=>t>33.34).length;
    recent=budget;
    elapsed=samples.length=0;
    fast=mean<19?fast+1:0;
    slow=mean>37?slow+1:0;
    // Renderers without optional passes (e.g. model previews) can scale directly.
    if(effects && mean>26 && budget.level<3) budget.level++;
    else if(mean>26 && limit>1) limit=Math.max(1,Math.min(devicePixelRatio,limit)-.25);
    else if(slow>=2 && limit>.75) limit-=.125;
    else if(fast>=5 && limit<(iphone?1.5:desktopLimit) && limit<devicePixelRatio)
      limit=Math.min(iphone?1.5:desktopLimit,limit+(limit<1?.125:.25));
    else if(fast>=5 && budget.level>0) budget.level--;
    else return;
    fast=slow=0;
    apply();
  }
  return {resize,frame,reset,budget};
}
