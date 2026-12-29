// One set of links for both layouts. Page switches still belong to app.js.
export function siteMenu($) {
  const nav=$("siteNav"),shade=$("navShade"),open=$("navOpen"),main=document.querySelector("main");
  const compact=matchMedia("(max-width: 1040px)");
  const groups=[...nav.querySelectorAll("[aria-controls]")];
  let expanded=null,start=null;
  function group(button) {
    expanded=button;
    for(const item of groups) {
      item.setAttribute("aria-expanded",item===button);
      $(item.getAttribute("aria-controls")).hidden=item!==button;
    }
    if(button && compact.matches) button.parentElement.scrollIntoView({block:"nearest"});
  }
  function drawer(show) {
    group(null);
    shade.hidden=!show;
    open.setAttribute("aria-expanded",show);
    document.body.classList.toggle("navVisible",show);
    main.inert=show;
    if(show) {
      nav.scrollTop=0;
      $("navClose").focus({preventScroll:true});
    } else if(compact.matches) open.focus({preventScroll:true});
  }
  open.onclick=()=>drawer(true);
  shade.onclick=()=>drawer(false);
  nav.addEventListener("click",event=>{
    const item=event.target.closest("button");
    if(!item) return;
    if(groups.includes(item)) group(expanded===item?null:item);
    else if(!shade.hidden) drawer(false);
    else {
      expanded?.focus({preventScroll:true});
      group(null);
    }
  },true);
  function outside(event) {
    if(expanded && !nav.contains(event.target) && shade.hidden) group(null);
  }
  document.addEventListener("pointerdown",outside);
  document.addEventListener("focusin",outside);
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape" && (!shade.hidden || expanded)) {
      event.preventDefault();
      event.stopPropagation();
      if(!shade.hidden) drawer(false);
      else {expanded.focus();group(null);}
    }
  },true);
  compact.addEventListener("change",()=>drawer(false));
  // The inline menu pages keep navigation. Modal dialogs and fullscreen own gestures.
  document.addEventListener("touchstart",e=>{
    start=null;
    if(!compact.matches || e.touches.length!==1 || document.querySelector("dialog:modal,.expanded")) return;
    const t=e.touches[0];
    if(!shade.hidden || (t.clientX<=24 && !e.target.closest("canvas,input,select"))) start=t;
  },{passive:true});
  document.addEventListener("touchend",e=>{
    const from=start,to=e.changedTouches[0];
    start=null;
    if(!from || !to || from.identifier!==to.identifier) return;
    const dx=to.clientX-from.clientX;
    if(Math.abs(dx)>Math.max(55,Math.abs(to.clientY-from.clientY)*1.6) && (dx>0)===shade.hidden)
      drawer(dx>0);
  },{passive:true});
  nav.inert=false;
  open.disabled=false;
}
