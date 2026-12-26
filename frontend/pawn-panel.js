import {button,node} from "./native-ui.js";
import {menuScrollFeedback} from "./menu-scroll.js";
import {previewModel} from "./menu-model.js";
import {grade,pawn,modes,collect,configure,invest,offers,purchase,sell,sellable,limit,dividend} from "./pawnshop.js";

const letters="EDCBA",periods=["长","普通","短"],levels=["高","中","低"];
const features={Sale:"出售物品",Buy:"收购死当物",DealIn:"经营方针",Rest:"休息",Exhibit:"古董陈列"};
const categories=[["全部"],["恢复",1],["仙宝",3],["投掷",2],["装备",7,8,9,10,11],["古董",4],["材料",5,12]];
const cash=n=>n.toLocaleString("zh-CN")+" 文";

export function pawnPanel(host,state,game,play,talk) {
  const dialog=node(host,"dialog","favorPanel pawnPanel");
  menuScrollFeedback(dialog,play);
  dialog.setAttribute("aria-label","新安当");
  const top=node(dialog,"div","favorHeader");
  const title=node(top,"h2"),back=button(top,"离开",()=>dialog.close());
  const ledger=node(dialog,"div","pawnLedger");
  const body=node(dialog,"div");
  const status=node(dialog,"div","pawnStatus");
  status.setAttribute("role","status");
  const shop=pawn(state);
  const level=()=>game.pawnLevels[grade(state)];
  function page(label,message="") {
    title.textContent="新安当 · "+letters[grade(state)]+" 级"+(label?" · "+label:"");
    back.onclick=label?()=>home():()=>dialog.close();
    back.textContent=label?"返回":"离开";
    ledger.replaceChildren();
    for (const [name,amount] of [["持有",state.money],["总投资",state.pawnInvestment??0],["上次分红",shop.lastDividend]]) {
      const row=node(ledger,"span","",name);
      node(row,"strong","",cash(amount));
    }
    body.replaceChildren();status.textContent=message;
    dialog.scrollTop=0;
  }
  function home(message="") {
    page("",message);
    const banner=node(body,"div","pawnPolicy");
    node(banner,"strong","",modes[shop.manage]);
    node(banner,"span","","当期 "+periods[shop.period]+"　利息 "+levels[shop.accrual]+"　赎当 "+levels[shop.unhock]);
    const rows=node(body,"div","pawnGrid");
    const actions={
      Invest:investment,Sale:()=>browse("sale"),Buy:()=>browse("buy",offers(game,state)),
      DealIn:settings,Rest:()=>{
        state.partyCommand(game,153,[]);
        home("队伍精、气、神已恢复");
      },Exhibit:()=>browse("exhibit")
    };
    for (const [key,open] of Object.entries(actions)) {
      const entry=button(rows,key==="Invest"?"增加投资":features[key],open);
      entry.disabled=!level()[key];
      if (entry.disabled && key!=="Invest") {
        const first=game.pawnLevels.findIndex(v=>v[key]);
        node(entry,"small","",letters[first]+" 级开放");
      }
    }
    if (talk) button(rows,"聊天",()=>dialog.close("talk"));
    const next=grade(state)+1;
    node(body,"p","favorNote",next<5?"距离 "+letters[next]+" 级还需投资 "+cash(next*125000-(state.pawnInvestment??0)):
      "已升至最高等级，景天专用仓库已开放。");
  }
  function investment() {
    page("增加投资");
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
  function settings() {
    page("经营方针");
    for (const [key,title,values] of [["manage","收当",modes],["period","当期",periods],["accrual","利息",levels],["unhock","赎当",levels]]) {
      const row=node(body,"div","favorActions");
      node(row,"strong","",title);
      values.forEach((name,i)=>{
        const option=button(row,name,()=>{configure(game,state,key,i);settings();},i===shop[key]);
        option.setAttribute("aria-pressed",i===shop[key]);
      });
    }
    node(body,"p","favorNote","本方针预计分红 "+cash(dividend(game,state))+"。剧情触发分红后，下次进店自动结算。");
  }
  function browse(mode,list=[],category=0,selected=null,message="") {
    const buying=mode==="buy",show=mode==="exhibit";
    page(buying?"收购死当物":show?"古董陈列":"出售物品",message);
    if (!buying && !show) {
      const tabs=node(body,"div","favorActions");
      categories.forEach(([name],i)=>button(tabs,name,()=>browse(mode,list,i),category===i));
    }
    const ids=buying?list.map(v=>v.id):[...state.inventory.keys()].filter(id=>{
      const item=game.items[id];
      return show?item?.kind===4:sellable(item) && (!category || categories[category].includes(item.kind));
    });
    if (show) node(body,"p","favorNote","已收集 "+ids.length+" / 30 件 · 展示随行囊更新");
    if (!ids.length) {node(body,"p","",buying?"本批死当物已售罄":"暂无物品");return;}
    const layout=node(body,"div","pawnBrowser"),items=node(layout,"div","pawnItems"),detail=node(layout,"div");
    const cost=id=>buying?list.find(v=>v.id===id).price:Math.floor(game.items[id].price/2);
    function select(id) {
      for (const entry of items.children) entry.classList.toggle("on",+entry.dataset.id===id);
      detail.replaceChildren();
      const item=game.items[id],owned=state.inventory.get(id)??0,price=cost(id);
      const canvas=node(detail,"canvas");
      canvas.width=240;canvas.height=168;
      previewModel(canvas,game.pack,"pol",item.mesh,0,0,true,item.texture);
      node(detail,"strong","",item.name+" × "+owned);
      node(detail,"div","favorNote",item.description);
      if (show) return;
      const max=buying?Number(owned<99 && price<=state.money):price?Math.min(owned,Math.floor((limit-state.money)/price)):owned;
      const amount=node(detail,"input");
      amount.type="number";amount.value=1;amount.min=1;amount.max=max;
      amount.setAttribute("aria-label","出售数量");amount.hidden=buying;
      const commit=button(detail,"",()=>{
        const qty=buying?1:amount.valueAsNumber;
        if (!(buying?purchase(game,state,id):sell(game,state,id,qty))) {status.textContent="交易未完成，请核对数量与余额。";return;}
        play("wa001");
        browse(mode,list.filter(v=>v.id!==id),category,id,(buying?"购入":"售出")+item.name+" × "+qty+" · "+cash(price*qty));
      });
      amount.oninput=()=>{
        const n=amount.valueAsNumber;
        commit.disabled=!Number.isInteger(n) || n<1 || n>max;
        commit.textContent=commit.disabled?(buying?(owned>=99?"行囊已满":"金钱不足"):"数量无效"):
          (buying?"购入 ":"出售 ")+cash(n*price);
      };
      amount.oninput();
    }
    for (const id of ids) {
      const item=button(items,game.items[id].name,()=>select(id));
      item.dataset.id=id;
      if (!show) node(item,"small","",cash(cost(id)));
    }
    select(ids.includes(selected)?selected:ids[0]);
    items.scrollTop=items.querySelector(".on").offsetTop;
  }
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if (e.key==="Escape") {e.preventDefault();back.click();}
  };
  const paid=collect(game,state);
  home(paid===null?"金钱已满，保留分红至下次进店":paid?"当铺分红 "+cash(paid):"");
  dialog.showModal();
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==="talk"?talk:null);};
  });
}
