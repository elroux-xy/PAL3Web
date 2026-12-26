// A trackpad can send dozens of events after reaching an end stop.
let lastWarning=-Infinity;
export function scrollWarning(play) {
  const now=performance.now();
  if (now-lastWarning<220) return;
  lastWarning=now;
  play("wa004");
}

export function scrollList(offset,delta,last,play,apply,click=false) {
  if (!delta) return;
  const next=Math.max(0,Math.min(last,offset+delta));
  if (next===offset) return scrollWarning(play);
  if (click) play("wa001");
  apply(next);
}

export function atEdge(list,delta) {
  return delta<0 ? list.scrollTop<=0 : delta>0 && list.scrollTop+list.clientHeight>=list.scrollHeight-1;
}

// Native scrolling inside a description takes priority over the list behind it.
export function menuScrollFeedback(root,play) {
  function scroller(target) {
    for (let el=target;el;el=el.parentElement) {
      if (el.classList.contains("gOfferList") ||
          el.scrollHeight>el.clientHeight && ["auto","scroll"].includes(getComputedStyle(el).overflowY))
        return el;
      if (el===root) break;
    }
  }
  root.addEventListener("wheel",e=>{
    if (!e.deltaY || e.ctrlKey || e.metaKey) return;
    const list=scroller(e.target);
    if (!list) return;
    e.stopPropagation();
    if (atEdge(list,e.deltaY)) {
      e.preventDefault();
      scrollWarning(play);
    }
  },{capture:true,passive:false});
  let start;
  root.addEventListener("touchstart",e=>{
    start=e.touches.length===1?e.touches[0].clientY:null;
  },{passive:true});
  root.addEventListener("touchmove",e=>{
    if (start==null || e.touches.length!==1) return;
    const delta=start-e.touches[0].clientY;
    if (Math.abs(delta)<12) return;
    const list=scroller(e.target);
    if (list && atEdge(list,delta)) scrollWarning(play);
    start=null;
  },{passive:true});
  root.addEventListener("keydown",e=>{
    if (!e.target.matches("input.gScroll") || e.repeat) return;
    const range=e.target;
    if (e.key==="ArrowDown" && +range.value>=+range.max ||
        e.key==="ArrowUp" && +range.value<=+range.min) scrollWarning(play);
  });
}
