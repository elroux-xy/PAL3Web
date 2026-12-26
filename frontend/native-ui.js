import {assetURL} from "./resources.js";
export function node(parent,tag,cls="",text="") {
  const el=document.createElement(tag);
  el.className=cls;
  el.textContent=text;
  parent.append(el);
  return el;
}
export function button(parent,label,action,selected=false) {
  const el=node(parent,"button",selected?"on":"",label);
  el.onclick=action;
  return el;
}
export function place(el,x,y,w,h) {
  Object.assign(el.style,{left:x/8+"%",top:y/6+"%",width:w/8+"%",height:h/6+"%"});
}

// Keep one browser image per atlas. Percentages use the remaining space after sizing.
export function art(data,parent,path,cls="") {
  const [id,x,y,w,h,aw,ah,flip]=data.sprites[path];
  const el=node(parent,"span","gArt "+cls);
  el.setAttribute("aria-hidden","true");
  el.style.backgroundImage="url("+assetURL("texture/"+data.pack+"/"+id)+")";
  el.style.backgroundSize=100*aw/w+"% "+100*ah/h+"%";
  el.style.backgroundPosition=100*x/(aw-w||1)+"% "+100*y/(ah-h||1)+"%";
  if (flip) {
    el.style.backgroundPositionY=100*(ah-y-h)/(ah-h||1)+"%";
    el.style.transform="scaleY(-1)";
  }
  return el;
}

export function imageButton(data,parent,label,action,path,still=null) {
  const el=button(parent,"",action);
  el.setAttribute("aria-label",label);
  el.title=label;
  el.className="gNative";
  const frames=still ? [still] : [path+"0",path+"1",path+"2"];
  for (const key of frames) art(data,el,data.sprites[key]?key:path+"0");
  return el;
}

export function question(data,parent,message,yes,no,okLabel="确定",backLabel="取消") {
  const path="ui/gamemainui/muidialog/normal/";
  const panel=node(parent,"div","gSavePanel");
  art(data,panel,path+"dlgbackground");
  node(panel,"span","gQuestion",message);
  const ok=imageButton(data,panel,okLabel,yes,path+"yes");
  ok.style.left=no?"9%":"35.6%";
  if (no) imageButton(data,panel,backLabel,no,path+"no").style.left="63%";
  ok.focus({preventScroll:true});
  return panel;
}

export function decorateFrame(game,frame,kind) {
  frame.replaceChildren();
  for (const i of [0,7,3,4,8,6,1,5,2]) {
    const id=game.field["flex/"+kind+i];
    node(frame,"span").style.backgroundImage="url("+assetURL("texture/"+game.pack+"/"+id)+")";
  }
}
