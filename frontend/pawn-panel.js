import {button,node} from "./native-ui.js";
import {fieldPanel,rect} from "./field-panel.js";
import {shop} from "./shop.js";
import {grade,pawn,modes,collect,configure,invest,pawnTrade,dividend} from "./pawnshop.js";

const letters="EDCBA",levels=["高","中","低"];
const policies=[
  ["period","当期",["长","中","短"]],["accrual","利率",levels],["unhock","拆当率",levels],
  ["manage","经营重点",modes,[1,2,3,0]]
];
const features={Sale:"典当",Buy:"收购",DealIn:"经营",Rest:"休息",Exhibit:"古董陈列"};
const cash=n=>n.toLocaleString("zh-CN")+" 文";
const flag="ui/assistant/deal/",art="subgame/hockshop/control/";

export async function pawnPanel(host,state,game,play,talk) {
  const dialog=node(host,"dialog","craftDialog pawnPanel");
  dialog.setAttribute("aria-label","新安当");
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.oncancel=e=>e.preventDefault();
  const panel=fieldPanel(game,{play},node(dialog,"div"));
  const account=pawn(state),level=()=>game.pawnLevels[grade(state)];
  function menu({root,clear,control,picture,label,model,finish}) {
    function option(name,x,y,action,enabled=true,selected=false) {
      const el=control(name,action,art+"rawbtn",x,y,!enabled || selected?art+"unrawbtn":null);
      el.disabled=!enabled;
      el.classList.add("pawnOption");
      node(el,"span",name.length===2?"pawnLabel short":"pawnLabel",name);
      return el;
    }
    function home(message="",branch=-2) {
      // -2 main flag, -1 policy list, 0..3 policy values.
      const managing=branch>=-1;
      const back=()=>branch>=0?home("",-1):managing?home():finish();
      clear(back);
      const x=355,y=210;
      picture(flag+"flagt",x+10,y-31);
      picture(flag+"flagb",x+10,y+156);
      option("典当",x,y,()=>finish("sale"),level().Sale);
      option("收购",x,y+26,()=>finish("buy"),level().Buy);
      option("经营",x,y+52,()=>home("",managing?-2:-1),level().DealIn,managing);
      option("增资",x,y+78,investment,level().Invest && state.money>0 && grade(state)<4);
      option("聊天",x,y+104,()=>finish("talk"),!!talk);
      option("退出",x,y+130,()=>finish());
      const ledger=rect(button(root,letters[grade(state)]+" 级 · 账簿",()=>accounts()),670,546,112,36);
      ledger.className="pawnAccounts";
      if (message) label(message,100,475,600,40,"pawnStatus").setAttribute("role","status");
      if (!managing) return;
      policies.forEach(([key,title,values,order],i)=>{
        const top=y+52+28*i;
        option(title,x+93,top,()=>home("",branch===i?-1:i),true,branch===i);
        if (branch!==i) return;
        (order??[0,1,2]).forEach((value,j)=>{
          const selected=account[key]===value;
          const el=option(values[value],x+186,top+j*28,()=>{
            configure(game,state,key,value);
            home("",-1);
          },true,selected);
          el.setAttribute("aria-pressed",selected);
        });
      });
    }
    function book(title,back) {
      clear(back);
      const body=rect(node(root,"div","favorPanel pawnBook"),115,90,570,420);
      node(body,"h2","",title+" · "+letters[grade(state)]+" 级");
      const ledger=node(body,"div","pawnLedger");
      for (const [name,amount] of [["持有",state.money],["总投资",state.pawnInvestment??0],["上次分红",account.lastDividend]]) {
        node(node(ledger,"span","",name),"strong","",cash(amount));
      }
      return body;
    }
    function accounts(message="") {
      const body=book("新安当账簿",()=>home());
      node(body,"p","",policies.map(([k,title,values])=>title+" "+values[account[k]]).join("　"));
      node(body,"p","","预计分红 "+cash(dividend(game,state)));
      const row=node(body,"div","favorActions");
      button(row,"休息",()=>{
        state.partyCommand(game,153,[]);
        accounts("队伍精、气、神已恢复");
      }).disabled=!level().Rest;
      button(row,"古董陈列",gallery).disabled=!level().Exhibit;
      button(row,"返回",()=>home());
      node(body,"p","",message);
    }
    function gallery() {
      const ids=[...state.inventory.keys()].filter(id=>game.items[id]?.kind===4 && state.inventory.get(id)>0);
      const back=()=>accounts();
      clear(back);
      const body=rect(node(root,"div","favorPanel pawnBook"),115,90,570,420);
      const top=node(body,"div","favorHeader");
      node(top,"h2","","古董陈列 · "+ids.length+" / 30 件");
      button(top,"返回",back);
      const layout=node(body,"div","pawnBrowser"),items=node(layout,"div","pawnItems"),detail=node(layout,"div");
      function select(id) {
        for (const entry of items.children) entry.classList.toggle("on",+entry.dataset.id===id);
        const item=game.items[id];
        const canvas=model(item.mesh,0,0,210,148,null,item.texture);
        canvas.style.position="static";
        detail.replaceChildren(canvas);
        node(detail,"strong","",item.name+" × "+state.inventory.get(id));
        node(detail,"div","favorNote",item.description);
      }
      for (const id of ids) button(items,game.items[id].name,()=>select(id)).dataset.id=id;
      if (ids.length) select(ids[0]);
    }
    function investment() {
      const body=book("增资",()=>home());
      const status=node(body,"div");
      const current=state.pawnInvestment??0,max=Math.min(state.money,500000-current);
      const scale=node(body,"div","pawnScale");
      const amount=node(body,"input");
      amount.type="number";amount.min=1;amount.max=max;amount.value=1;
      amount.setAttribute("aria-label","投资金额");
      const slider=node(body,"input");
      slider.type="range";slider.min=1;slider.max=Math.max(1,max);slider.value=1;
      slider.setAttribute("aria-label","调整投资");
      const preview=node(body,"p");
      const row=node(body,"div","favorActions");
      button(row,"全部可投",()=>set(max));
      button(row,"返回",()=>home());
      const confirm=button(row,"确认投资",()=>{
        const before=grade(state),n=amount.valueAsNumber;
        if (!invest(game,state,n)) {status.textContent="请核对投资金额";return;}
        play("wa001");
        const added=Object.keys(features).filter(k=>level()[k] && !game.pawnLevels[before][k]);
        home("已投入 "+cash(n)+(added.length?"，新开放"+added.map(k=>features[k]).join("、"):""));
      });
      for (let i=1;i<=4;i++) {
        const n=i*125000-current;
        button(scale,letters[i]+" 级 · "+(i*12.5)+" 万",()=>set(n)).disabled=n<=0 || n>max;
      }
      function set(n) {
        amount.value=n;
        update();
      }
      function update() {
        const n=amount.valueAsNumber;
        const valid=Number.isInteger(n) && n>0 && n<=max;
        if (valid) slider.value=n;
        confirm.disabled=!valid;
        preview.textContent=valid?"投资后 "+letters[Math.floor((current+n)/125000)]+" 级 · 余钱 "+cash(state.money-n):
          "可投上限 "+cash(max);
      }
      amount.oninput=update;slider.oninput=()=>set(slider.value);
      update();
    }
    home();
  }
  dialog.showModal();
  try {
    const paid=collect(game,state);
    if (paid!==0) {
      const text=paid===null?"金钱已满，保留分红至下次进店":"您已得到当铺的分红："+paid;
      await panel.open(({prompt,finish})=>prompt(text,()=>finish()));
    }
    while (true) {
      const choice=await panel.open(menu);
      if (choice!=="sale" && choice!=="buy") return choice==="talk"?talk:null;
      await shop(panel,game,pawnTrade(game,state,choice==="sale"),state);
    }
  } finally {
    dialog.close();
    dialog.remove();
  }
}
