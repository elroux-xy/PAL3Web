// One message follows the active bar, including the modal title screen.
// Observe transitions only while there is a message, never the canvas or HUD.
const dialog=document.getElementById("gameDialog");
const home=document.getElementById("status");
const slot=document.createElement("span");
slot.className="appNotice";
slot.setAttribute("role","status");
function place() {
  const active=document.querySelector("main > .expanded");
  let host=home.parentElement;
  if (document.querySelector(".launching #gameLaunch") && notices.get("network")?.secondary)
    host=document.getElementById("gameLaunch");
  else if (dialog.open && document.documentElement.classList.contains("waitingResource") && notices.has("network")) host=dialog;
  else if (dialog.matches(".gTitle[open]")) host=dialog.querySelector(".gTip")??(active?dialog:host);
  else if (active && dialog.matches(".gMenu[open]:not(:modal)")) host=dialog;
  else if (dialog.open && notices.has("graphics")) host=dialog;
  else if (active) {
    host=active.querySelector("#simPlay:not([hidden]) .simToolbar,#simForm:not([hidden]) .simHeading")
      ??active.querySelector(".storyBar,.worldBar,.tools");
  }
  // A simulator can be created lazily, then swap between setup and combat.
  for (const child of document.querySelectorAll("#simPlay,#simForm")) {
    changes.observe(child,{attributes:true,attributeFilter:["hidden"],childList:true});
  }
  if (!host) host=home.parentElement;
  if (slot.parentElement!==host) host.append(slot);
}
const changes=new MutationObserver(place);
const notices=new Map();
export function showNotice(id,text,action,secondary) {
  if (!text && !notices.has(id)) return;
  if (!text) notices.delete(id);
  else notices.set(id,{text,action,secondary});
  const key=["graphics","network","media","save"].find(k=>notices.has(k))??notices.keys().next().value;
  changes.disconnect();
  if (!key) {
    slot.remove();
    document.documentElement.classList.remove("hasNotice");
    return;
  }
  const message=notices.get(key);
  slot.replaceChildren();
  function add(label,click) {
    const el=document.createElement(click?"button":"span");
    el.textContent=label;
    if (click) {el.type="button";el.onclick=click;}
    slot.append(el);
    return el;
  }
  add(message.text,message.action).id=key;
  if (message.secondary) add(...message.secondary);
  document.documentElement.classList.add("hasNotice");
  for (const el of [document.documentElement,dialog,...document.querySelectorAll("main > section")]) {
    changes.observe(el,{attributes:true,attributeFilter:["class","open","hidden"],childList:true});
  }
  place();
}
