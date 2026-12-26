// Keep the renderer on the layout viewport. Only the focused editor and its
// scroll container follow the smaller visual viewport while typing.
const root=document.documentElement, view=window.visualViewport;
const editors='input:is([type=search],[type=number],[type=text],:not([type])),textarea';
let field, origin, frame, blurTimer;
function restore() {
  const typing=root.classList.contains("typing");
  root.classList.remove("typing");
  root.style.removeProperty("--visible-height");
  root.style.removeProperty("--visible-top");
  if (typing && origin) window.scrollTo(origin.x,origin.y);
  origin=null;
}
function measure() {
  if (!field?.isConnected) return restore();
  if (Math.abs(view.scale-1)>.02) return;
  // Compare current dimensions, never a cached pre-rotation screen height.
  if (root.clientHeight-view.height<80) {
    if (root.classList.contains("typing")) restore();
    return;
  }
  origin??={x:scrollX,y:scrollY};
  root.style.setProperty("--visible-height",view.height+"px");
  root.style.setProperty("--visible-top",view.offsetTop+"px");
  root.classList.add("typing");
  const box=field.getBoundingClientRect();
  const container=field.closest("dialog,.expanded");
  const bounds=container?.getBoundingClientRect();
  const sticky=field.closest("#simForm")?.querySelector(".simHeading");
  const top=Math.max(view.offsetTop,bounds?.top??0)+(sticky?.offsetHeight??0)+8;
  const end=Math.min(view.offsetTop+view.height,bounds?.bottom??Infinity)-8;
  const actions=field.closest(".pawnPanel")?.querySelector(".favorActions")?.getBoundingClientRect();
  const bottom=actions && actions.bottom-box.top<=end-top?actions.bottom:box.bottom;
  if (box.top<top || bottom>end) {
    field.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
    const adjust=field.getBoundingClientRect().top-top-(end-top-(bottom-box.top))/2;
    if (container) container.scrollTop+=adjust;
    else window.scrollBy(0,adjust);
  }
}
function schedule() {
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(measure);
}
if (view) {
  document.addEventListener("focusin",e=>{
    if (!e.target.matches(editors)) return;
    clearTimeout(blurTimer);
    field=e.target;
    origin??={x:scrollX,y:scrollY};
    schedule();
  });
  document.addEventListener("focusout",e=>{
    if (field!==e.target) return;
    field=null;
    // Do not shift a tapped submit button between pointerdown and click.
    blurTimer=setTimeout(restore,250);
  });
  document.addEventListener("pal3activity",()=>{if (field) schedule();});
  for (const event of ["resize","scroll"]) view.addEventListener(event,()=>{if (field) schedule();});
  window.addEventListener("resize",()=>{if (field) schedule();});
}
