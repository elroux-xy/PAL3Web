import {suspended,gameTime} from "./activity.js";
import {node} from "./native-ui.js";
import {grantItem} from "./field-rewards.js";
import {common,normal,rect} from "./field-panel.js";

const base="subgame/appraise/",study=base+"exhibit/",test=base+"do/";
const cells=[[179,170,184,169],[438,170,184,169],[116,391,162,163],[320,391,162,163],[524,391,162,163]];

export function appraise(panel,game,entries,state,music,replay=false) {
  return panel.open(({root,clear,finish,picture,label,control,model,prompt,note,play})=>{
    const won=new Set(),used=new Set();
    let current=0,side,selected=-1,lens=-1,seconds=60,running=false,last=gameTime(),end=false;
    let fill,digits;
    const name=i=>game.items[entries[i].original].name;
    const description=i=>name(i)+"\n"+game.items[entries[i].original].description;
    const button=(title,action,x,y,w,h)=>{
      const el=rect(node(root,"button"),x,y,w,h);
      el.setAttribute("aria-label",title);
      el.onclick=()=>{play("wa001");action();};
      return el;
    };
    function time() {
      const n=Math.ceil(seconds);
      if (digits.dataset.value===String(n)) return;
      digits.dataset.value=n;
      digits.replaceChildren();
      [...String(n).padStart(2,"0")].forEach((d,i)=>picture(base+"number/"+d,0,i*24,32,25,digits));
      fill.style.clipPath="inset(0 "+(60-n)+"% 0 0)";
    }
    const clock=setInterval(()=>{
      const now=gameTime(),dt=(now-last)/1000;
      last=now;
      if (!running || suspended || root.closest("[hidden],[inert]") || (!replay && document.querySelector("dialog[open]"))) return;
      seconds=Math.max(0,seconds-dt);time();
      if (!seconds) result("时间到");
    },50);
    function background(frame,remark,back,enter) {
      clear(back,enter);
      for (const x of [0,784]) picture(common+"smt_line",x,0);
      picture(frame,86,138,628,466);
      picture(study+"exhibitremark",165,33);
      if (frame.startsWith(study)) picture(study+"word_type",32,10);
      else {
        picture(test+"timebarbk",16,0);
        fill=picture(test+"timebarfo",16,0);
        digits=label("",64,18,32,49);time();
      }
      return label(remark,184,47,427,74,"fieldRemark");
    }
    function instructions() {
      music("NONE");
      overview();
      for (const el of root.children) el.inert=true;
      note("点击真品查看细节，拖动旋转，滚轮缩放。开始鉴定后可用放大镜观察，选出真品再按确定。",overview,305,126);
    }
    function overview() {
      const info=background(study+"exhibitbk","",()=>exit(overview));
      entries.forEach(({models},i)=>{
        const [x,y,w,h]=cells[i];
        model(models[0],x+28,y+23,w-56,h-46);
        const select=button(name(i),()=>{current=i;zoom();},x,y,w,h);
        select.onpointerenter=select.onfocus=()=>info.textContent=description(i);
        select.onpointerleave=()=>info.textContent="";
      });
    }
    function zoom(which) {
      running=false;
      const observe=which==null;
      const back=observe?overview:compare;
      const begin=()=>{
        if (!replay) {state.globals.set(0xfffc,1);music("PI23");}
        next(current);
      };
      background((observe?study:test)+"exhibitzoom",observe?description(current):"",back,observe?begin:back);
      label(name(current),324,168,156,25,"fieldName");
      const view={pitch:.18,yaw:0,zoom:.95,start:0,speed:0,order:observe?"YXZ":"XYZ"};
      const mesh=entries[current].models[observe || which===side?0:1];
      const canvas=model(mesh,117,196,563,344,view);
      canvas.title="拖动旋转，滚轮缩放，右键返回";
      canvas.onpointerdown=e=>{if (e.button===0) canvas.setPointerCapture(e.pointerId);};
      canvas.onpointermove=e=>{
        if (canvas.hasPointerCapture(e.pointerId)) {
          view.yaw+=e.movementX*.02;
          // The magnifier tilts around screen X even after rotating to the back.
          view.pitch+=(observe?-1:1)*e.movementY*.02;
        }
      };
      canvas.onwheel=e=>{e.preventDefault();view.zoom=Math.max(.45,Math.min(4,view.zoom*Math.exp(-e.deltaY*.002)));};
      if (observe) control("开始鉴定",begin,study+"do",342,567);
      else control("返回对比",back,normal+"yes",356,565);
      button("返回",back,96,558,110,32).textContent="返回";
    }
    function next(i) {
      current=i;side=Math.floor(Math.random()*2);
      lens=selected=-1;
      compare();
    }
    function compare() {
      running=true;last=gameTime();
      background(test+"doingbk","",()=>{
        if (lens>=0 || selected>=0) {lens=selected=-1;compare();}
        else exit(compare);
      },()=>{if (selected>=0) confirm();});
      label(name(current),324,170,156,27,"fieldName");
      entries.forEach((entry,i)=>{
        const image=won.has(i)?"unqueue":i===current?"queue1":"queue0";
        const el=control("鉴定"+name(i),()=>next(i),null,120+40*i,162,test+image);
        el.disabled=won.has(i) || selected>=0 || lens>=0 || i===current;
      });
      for (let i=0;i<3;i++) {
        const el=control("放大镜"+(i+1),()=>{lens=lens===i?-1:i;compare();},test+"magnifier",
          552+i*47,146,used.has(i)?test+"unmagnifier":lens===i?test+"magnifier1":null);
        el.disabled=used.has(i) || selected>=0;
      }
      const view={pitch:.08,yaw:0,zoom:.86,start:performance.now(),speed:.00084};
      for (const i of [0,1]) {
        const x=116+i*294,title=i?"右边":"左边";
        model(entries[current].models[i===side?0:1],x,222,273,310,view);
        if (lens>=0) button("放大"+title,()=>{used.add(lens);lens=-1;zoom(i);},x,214,273,325).className="lens";
        const answer=control(title+"是真品",()=>{selected=selected===i?-1:i;compare();},null,
          210+i*294,548,test+"result"+Number(selected===i));
        answer.disabled=lens>=0;
        answer.setAttribute("aria-pressed",selected===i);
      }
      if (selected>=0) control("确认鉴定",confirm,normal+"yes",356,574);
    }
    function confirm() {
      running=false;
      const correct=selected===side;
      if (correct) won.add(current);
      else play("wa034");
      for (const el of root.children) el.inert=true;
      root.querySelector(".fieldRemark").textContent=entries[current].hint;
      note(correct?"鉴定正确":"鉴定失败",()=>{
        if (!correct || won.size===entries.length) return result(correct?"鉴定成功":"鉴定失败");
        do {current=(current+1)%entries.length;} while (won.has(current));
        next(current);
      },190,90);
    }
    function result(title) {
      running=false;
      const success=won.size===entries.length;
      if (success) play("wa036");
      background(test+"doingbk",entries[current].hint);
      const prizes=entries.filter((_,i)=>won.has(i)).map(v=>v.reward);
      let score=80;
      entries.forEach((_,i)=>{if (won.has(i)) score=score*2+i*20;});
      score+=(3-used.size)*40;
      const summary=[title,"剩余时间　"+Math.ceil(seconds),"剩余放大镜　"+(3-used.size),
        "鉴定成功　"+won.size,"总分数　"+score,"","获得物品",...prizes.map(id=>game.items[id].name)];
      if (!prizes.length) summary.push("无");
      note(summary.join("\n"),()=>{
        if (end) return;
        end=true;
        if (!replay) for (const id of prizes) grantItem(state.inventory,id,game.items[id]);
        if (prizes.length) play("wa006");
        finish(success?1:-1);
      },258,205+prizes.length*22).classList.add("appraisalResult");
    }
    function exit(back) {
      running=false;
      prompt("确定要退出鉴定吗？",()=>result("鉴定结束"),back);
    }
    if (replay) {music("PI23");overview();}
    else prompt("要玩鉴定游戏吗？",instructions,()=>finish(-1));
    return ()=>clearInterval(clock);
  });
}
