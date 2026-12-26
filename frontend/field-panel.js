import {node,art,imageButton,question,decorateFrame} from "./native-ui.js";
import {previewModel} from "./menu-model.js";
import {menuScrollFeedback} from "./menu-scroll.js";

export const menu="ui/gamemainui/",common=menu+"communal/",normal=menu+"muidialog/normal/";
export function rect(el,x,y,w,h) {
  Object.assign(el.style,{position:"absolute",left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
  return el;
}

// The archive and the original UI both use an 800 by 600 design surface.
export function fieldPanel(game,sounds,host=document.getElementById("fieldPanel")) {
  let cancel,paused=false;
  function open(draw) {
    return new Promise((resolve,reject)=>{
      host.className="nativePanel";host.hidden=false;
      const root=node(host,"div","fieldBook");
      const observer=new ResizeObserver(()=>{
        const {clientWidth:w,clientHeight:h}=host,scale=Math.min(w/800,h/600);
        if (!scale) return;
        root.style.transform="scale("+scale+")";
        // The timer follows the safe HUD edges, not the full-bleed canvas.
        if (root.classList.contains("replayHUD")) {
          root.style.setProperty("--extra-x",(w/scale-800)/2+"px");
          root.style.setProperty("--extra-y",(h/scale-600)/2+"px");
        }
      });
      observer.observe(host);
      let disposed=false,cleanup,escape,confirm;
      function finish(value) {
        if (disposed) return;
        disposed=true;observer.disconnect();cleanup?.();
        document.removeEventListener("keydown",key,true);
        host.replaceChildren();host.className="";host.hidden=true;
        cancel=null;resolve(value);
      }
      function key(e) {
        if (paused || host.closest("[hidden]") || (document.querySelector("dialog[open]") && !host.closest("dialog[open]"))) return;
        if (e.key==="Escape" || e.key==="Enter" && confirm && !e.target.closest("button")) {
          e.stopPropagation();e.preventDefault();
          if (!e.repeat) (e.key==="Escape"?escape:confirm)?.();
        }
      }
      cancel=()=>finish(null);
      document.addEventListener("keydown",key,true);
      const play=name=>sounds.play(name);
      menuScrollFeedback(root,play);
      function clear(back,enter) {
        root.replaceChildren();escape=back;confirm=enter;
        root.onwheel=null;
        root.oncontextmenu=e=>{e.preventDefault();escape?.();};
      }
      function picture(path,x,y,w,h,parent=root) {
        const dims=game.sprites[path];
        return rect(art(game,parent,path),x,y,w??dims[3],h??dims[4]);
      }
      function label(text,x,y,w,h,cls="") {
        return rect(node(root,"div",cls,text),x,y,w,h);
      }
      function control(title,action,path,x,y,still=null,w,h,sound="wa001") {
        const dims=game.sprites[still??path+"0"];
        const el=imageButton(game,root,title,()=>{if (sound) play(sound);action();},path,still);
        return rect(el,x,y,w??dims[3],h??dims[4]);
      }
      function model(id,x,y,w,h,view,texture=null) {
        const canvas=rect(node(root,"canvas"),x,y,w,h);
        canvas.width=w*1.5;canvas.height=h*1.5;
        previewModel(canvas,game.pack,"pol",id,0,0,true,texture,null,view);
        return canvas;
      }
      function prompt(message,yes,no) {
        escape=no;confirm=yes;root.onwheel=null;
        root.oncontextmenu=e=>{e.preventDefault();no?.();};
        if (root.childElementCount) {
          for (const el of root.children) {
            el.inert=true;
            el.setAttribute("aria-hidden","true");
          }
          label("",0,0,800,600,"fieldShade");
        }
        play("wa003");
        const answer=fn=>()=>{play("wa001");fn();};
        const panel=question(game,root,message,answer(yes),no && answer(no));
        rect(panel,245,200,309,108);
        panel.setAttribute("role","alertdialog");
        panel.setAttribute("aria-label",message);
      }
      function note(message,action,w=258,h=114) {
        const el=rect(node(root,"button","fieldNote"),400-w/2,155,w,h);
        decorateFrame(game,node(el,"span","nativeFrame"),"note");
        node(el,"span","noteText",message);
        el.onclick=action;
        el.focus({preventScroll:true});
        confirm=escape=action;
        return el;
      }
      try {
        cleanup=draw({root,clear,finish,picture,label,control,model,prompt,note,play});
      } catch (e) {reject(e);finish(null);}
    });
  }
  return {open,cancel:()=>cancel?.(),pause(off){paused=host.inert=off;}};
}
