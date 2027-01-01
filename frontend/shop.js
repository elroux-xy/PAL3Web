import {assetURL} from "./resources.js";
import {scrollList} from "./menu-scroll.js";
import {slots} from "./game-state.js";
import {node} from "./native-ui.js";
import {menu,common,normal,rect} from "./field-panel.js";

const assist="ui/assistant/communal/",flag="ui/assistant/deal/",bar=common+"stpctl/";
const words=["","resume","attack","treasure","ancient","smelt","special","fj","tb","jb","adorn","wq"];
const categories=[
  ["全部","prop/treasure",()=>true],["恢复","prop/resume",k=>k===1],["辅助","prop/special",k=>k===3],
  ["攻击","prop/attack",k=>k===2],["装备","equip/cloth",k=>k>=7 && k<=11],
  ["其他","prop/ancient",k=>![1,2,3,7,8,9,10,11].includes(k)]
];
const weapons=[["武器","equip/weapon",k=>k===11],["暗器","prop/attack",k=>k===2]];
const protectedItem=id=>id>=6408 && id<=6413 || id===6427 || id>=6119 && id<=6125;

export function shop(panel,game,shopData,state,path) {
  const {fields:f,stock,discounts,pawn}=shopData;
  return panel.open(({root,clear,finish,picture,label,control,model,prompt,note,play})=>{
    const basket=new Map();
    const owned=id=>state.inventory.get(id)||0;
    let selling,category,offset,selected,minimum,attempts;
    const tabs=()=>selling?categories:f.ST==="1"?weapons:[];
    const price=id=>pawn?.prices.get(id)??Math.floor(game.items[id].price/(selling?2:1));
    const total=()=>[...basket].reduce((sum,[id,n])=>sum+n*price(id),0);
    const capacity=id=>selling?owned(id):pawn?Number(owned(id)<99):99-owned(id);
    const canOffer=()=>!selling && f.DK==="1" && discounts.length>0 && category===0 &&
      [...basket.keys()].every(id=>game.items[id].kind>=7);
    function home() {
      if (pawn) return finish();
      clear(()=>finish());basket.clear();
      picture(flag+"flagt",361,134);
      const options=[["买道具",()=>open(false)],["卖东西",()=>open(true)],["聊天",()=>finish(Number(f.M_ID))],["退出",()=>finish()]];
      options.forEach(([title,action],i)=>{
        picture(flag+"flagm",352,164+i*25);
        const b=rect(node(root,"button","shopOption",title),352,164+i*25,87,24);
        b.onclick=()=>{play("wa001");action();};
      });
      picture(flag+"flagb",361,263);
    }
    function open(sale) {
      if (!pawn && !sale && state.refused===path) {clear();note(f.HarshTalkbuy,home,350,150);return;}
      selling=sale;category=offset=attempts=0;minimum=5;selected=null;
      browse(sale?f.EntrySale:f.EntryBuy);
    }
    function settle(cost,reply=f.NormalAcptTalk) {
      if (cost>state.money && !selling) return browse(f.NoEnoughMoney||"文钱不足");
      for (const [id,n] of basket) if (n>capacity(id)) return browse(selling?"数量不足":"行囊已满");
      if (pawn) {
        if (!pawn.commit(basket)) return browse("交易未完成，请核对数量与余额。");
        basket.clear();
        return browse((selling?"售出":"购入")+" · "+cost+" 文");
      }
      for (const [id,n] of basket) {
        const count=owned(id)+(selling?-n:n);
        if (count) state.inventory.set(id,count);
        else state.inventory.delete(id);
      }
      state.money+=selling?cost:-cost;
      basket.clear();minimum=5;attempts=0;
      browse(reply);
    }
    function checkout() {
      if (!basket.size) return browse("请先调整交易数量。");
      const cost=total();
      if (pawn) return settle(cost);
      prompt("确定"+(selling?"卖出":"购买")+"这些物品吗？\n合计 "+cost+" 文",()=>settle(cost),()=>browse(f.NormalCnslTalk));
    }
    const equip="ui/assistant/equip/";
    function comparison(item,preview) {
      const slot=slots.findIndex(([kind])=>kind===item.kind);
      if (slot<0) return;
      for (const [i,role] of state.party.entries()) {
        if (!item.roles.includes(role)) continue;
        const worn=state.members[role].equipment;
        const index=slot===4 && worn[4] && !worn[5]?5:slot;
        const old=state.equipmentBonus(game,worn[index]);
        const bonus=state.equipmentBonus(game,item.id);
        const y=34+i*150;
        const mark=picture(equip+slots[index][2]+"_small",144,y,30,30);
        mark.classList.add("shopEligible");
        preview.push(mark);
        let changes=0;
        for (const [j,key] of ["w","f","s","y"].entries()) {
          const delta=bonus[j+3]-(old?.[j+3]??0);
          if (!delta) continue;
          const top=y+34+changes*22;
          preview.push(picture(equip+key+(delta>0?"_up":"_down"),141,top),
            label((delta>0?"+":"")+delta,164,top+4,33,19,"shopDelta"));
          changes++;
        }
        if (!changes) preview.push(label("＝",146,y+34,32,21,"shopDelta"));
      }
    }
    function bargain() {
      if (!basket.size) return browse("请先调整交易数量。");
      browse("",[
        "景天：\n老板，你别以为我不识货，你这些东西可不值这个价，便宜一点吧。",
        "商人：\n嗯～～～～～，好吧。你开个价。"
      ]);
    }
    function makeOffer(fold) {
      const rules=discounts[fold-5],full=total();
      const say=key=>rules[key+(Math.random()<.5?1:2)]?.replaceAll("\\n","\n");
      const cost=Math.floor(full*fold/10);
      if (cost>state.money) {minimum=5;return browse(f.NoEnoughMoney);}
      if (Math.random()<Number(rules.AcptQuantum)) return settle(cost,say("AcptTalk"));
      // The second roll is independent, and only happens after a failed acceptance.
      if (Math.random()>=Number(rules.RfusQuantum)) {
        state.refused=path;basket.clear();clear();
        note(say("HarshTalk")||f.HarshTalkbuy,home,340,145);
      } else if (++attempts>=Number(f.Patience)) {
        settle(full,[say("ForceAcptTalkto"),rules.ForceAcptTalkback].filter(Boolean).join("\n"));
      } else {
        minimum=fold;
        browse("",[say("RfusTalk")||"请再开个价。"]);
      }
    }
    function browse(message="",lines=null) {
      const cancel=()=>browse(f.NormalCnslTalk);
      clear(lines?cancel:home,lines?null:checkout);
      const groups=tabs(),showTabs=groups.length && !lines,limit=showTabs?12:13;
      const ids=(selling?[...state.inventory.keys()]:pawn?[...pawn.prices.keys()]:stock).filter(id=>{
        const item=game.items[id];
        return item?.price>0 && item.kind && item.kind!==6 && (!selling || (pawn?pawn.sellable(item):!protectedItem(id))) &&
          (!groups.length || groups[category][2](item.kind));
      });
      const last=Math.max(0,ids.length-limit);
      offset=Math.max(0,Math.min(last,offset));
      const rows=ids.slice(offset,offset+limit);
      if (!rows.includes(selected)) selected=rows[0];
      picture(assist+"frame",0,0);
      for (const [i,id] of state.party.entries()) picture(id===0?common+"rolehead00":assist+"rolehead"+id,59,25+i*150,83,108);
      picture(assist+(selling?"saleflag":"buyflag"),selling?261:251,18);
      picture(common+"info",217,140);
      picture(menu+"equip/listframe",454,32,334,395);
      picture("subgame/appraise/exhibit/exhibitremark",454,437,320,117);
      picture(bar+"stpbarl",202,562,180,38);
      picture(bar+"stpbarm",382,562,389,38);
      picture(bar+"stpbarr",771,562,29,38);
      control("退出商店",()=>finish(),bar+"exit",763,550);
      control("确定",checkout,normal+"yes",299,570);
      control("取消",home,normal+"no",selling || pawn?520:612,570);
      let offer;
      if (showTabs) groups.forEach(([name,key],i)=>{
        control(name,()=>{category=i;offset=0;selected=null;browse();},menu+key,470+i*53,30,
          category===i?menu+key+"1":null);
      });
      const y=showTabs?109:81;
      const table=label("",475,y-23,256,332,"shopTable"+(selling?" sale":""));
      function row(parent,values) {
        for (const val of values) node(parent,"span","",String(val));
      }
      row(node(table,"div","shopRow"),selling?["名称","价格","数量","持有"]:["名称","价格","数量"]);
      const money=label("",484,398,244,24,"shopMoney");
      const feedback=label(message,476,455,271,74,"fieldRemark");
      let preview=[];
      function update() {
        preview.forEach(el=>el.remove());preview=[];
        if (!selling && !pawn) {
          offer?.remove();
          offer=control("还价",()=>bargain(),assist+"bdicker",456,570,canOffer()?null:assist+"undicker");
          offer.disabled=!canOffer();
        }
        money.textContent="持有 "+state.money+"　　　　累计 "+total();
        if (selected==null) {feedback.textContent=message||(selling?"没有可以出售的物品。":"本批死当物已售罄。");return;}
        const item=game.items[selected];
        if (!selling) comparison(item,preview);
        const [intro,...extra]=item.description.split("\n");
        preview.push(model(item.mesh,260,188,122,122,null,item.texture),
          label(intro,239,393,190,104,"fieldRemark"),label(extra.join(" "),239,522,191,28,"fieldEffect"));
        if (words[item.kind]) preview.push(picture(common+words[item.kind]+"_word",398,159));
        for (const [i,id] of rows.entries()) {
          const line=table.children[i+1],active=id===selected;
          line.classList.toggle("active",active);
          line.children[3].textContent=basket.get(id)||0;
          if (!active || lines) continue;
          if (!selling) preview.push(label("持有 "+owned(id),563,y+i*23+3,62,22,"shopOwned"));
          for (const sign of [-1,1]) {
            // The atlas names the left arrow Add and the right arrow Sub.
            const key=sign>0?"sub":"add",count=basket.get(id)||0;
            const disabled=sign>0?count>=capacity(id):!count;
            const x=(selling?676:713)+(sign>0?10:-29);
            const change=control(sign>0?"增加数量":"减少数量",()=>{
              const n=count+sign;
              if (n>0) basket.set(id,n);else basket.delete(id);
              feedback.textContent="";update();
            },assist+key,x,y+i*23-6,disabled?assist+"un"+key:null,19,34,"wa005");
            change.disabled=disabled;preview.push(change);
          }
        }
      }
      for (const id of rows) {
        const el=node(table,"button","shopRow");
        const name=game.items[id].name;
        el.setAttribute("aria-label",name);
        picture(assist+(selling?"sale_grid":"buy_grid"),0,0,256,23,el);
        row(el,[name,price(id),0,...(selling?[owned(id)]:[])]);
        el.onclick=()=>{play("wa002");selected=id;feedback.textContent="";update();};
      }
      function scroll(n,click=false) {
        scrollList(offset,n,last,play,to=>{offset=to;browse();},click);
      }
      root.onwheel=e=>{e.preventDefault();scroll(Math.sign(e.deltaY));};
      const scrollArt=common+"scroll/scrollbar";
      label("",733,y,32,387-y,"gTrack");
      control("上滚",()=>scroll(-1,true),null,737,y+4,scrollArt+"4",23,30,null);
      control("下滚",()=>scroll(1,true),null,737,350,scrollArt+"7",23,30,null);
      picture(scrollArt+"0",735,y+34+(last?offset/last:0)*(288-y),26,26);
      const range=rect(node(root,"input","gScroll"),735,y+32,26,318-y);
      range.type="range";range.min=0;range.max=last;range.value=offset;
      range.setAttribute("aria-label","滚动货单");
      range.onchange=()=>scroll(Number(range.value)-offset);
      update();
      if (!lines) return;
      root.onwheel=null;
      table.classList.add("bidding");
      for (const el of root.querySelectorAll("input,button")) el.disabled=true;
      if (lines.length) {
        const next=rect(node(root,"button","shopReply",lines[0]),475,451,274,94);
        const arrow=node(next,"img","advance");
        arrow.src=assetURL("texture/"+game.pack+"/"+game.field["scene/page0"]);
        next.onclick=()=>{play("wa002");browse("",lines.slice(1));};
        next.focus({preventScroll:true});
        return;
      }
      const previewPrice=amount=>money.textContent="持有 "+state.money+"　　　　累计 "+amount;
      for (let fold=5;fold<=9;fold++) {
        const i=fold-5,disabled=fold<minimum;
        const el=control(fold+"折",()=>makeOffer(fold),equip+"bdk"+fold,
          489+(i%3)*84,443+Math.floor(i/3)*52,disabled?equip+"undk"+fold:null);
        el.disabled=disabled;
        if (disabled) continue;
        el.onmouseenter=el.onfocus=()=>previewPrice(Math.floor(total()*fold/10));
        el.onmouseleave=el.onblur=()=>previewPrice(total());
      }
    }
    if (pawn) open(pawn.selling);else home();
  });
}
