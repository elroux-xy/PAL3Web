// SCE 101/120–123 use the same policy as the shop. Older saves only have
// pawnInvestment. Stock and purchases belong to a grade and a policy.
export const modes=["来者不拒","灵丹妙药","南北杂货","奇珍异宝"];
const sections=["ANY","CATHOLICON","CHANDLERY","JEWELLERY"];
export const limit=2147483647;
export const grade=state=>Math.min(4,Math.floor((state.pawnInvestment??0)/125000));
export const pawn=state=>state.pawn??={manage:0,period:1,accrual:1,unhock:1,stock:{},lastDividend:0};
const rules=(game,state)=>game.pawnLevels[grade(state)];
export function pawnValue(state,op) {
  if (op===101) return grade(state);
  return pawn(state)[["manage","period","accrual","unhock"][op-120]];
}

export function previewDividend(state,stage) {
  // Only the isolated world preview advances without the actual story VM.
  // Rewinding the preview must not pay for a milestone twice.
  const previous=state.pawnPreview??0;
  if ([111000,130200,140200,150100].some(n=>previous<n && n<=stage)) state.globals.set(32817,1);
  state.pawnPreview=Math.max(previous,stage);
}

export function dividend(game,state) {
  const shop=pawn(state),level=rules(game,state);
  const weights=level["DIVIDEND_"+sections[shop.manage]];
  // HSL coefficients are single precision. Round the coefficient before
  // multiplying, so e.g. 125000 × (1 - 0.2f) truncates to 99999.
  const adjustment=(index,key)=>Math.fround(weights[["hi","mi","lo"][index]+"_"+key+"Plus"]);
  const extra=adjustment(shop.period,"Period")+adjustment(shop.accrual,"Accrual")+adjustment(shop.unhock,"UnHock");
  // Native rounding is nearest even, followed by truncation of the weighted amount.
  const raw=Math.fround((state.pawnInvestment??0)*Math.fround(level.BaseDividend));
  const basis=raw%1===.5?2*Math.round((raw-1)/2):Math.round(raw);
  return Math.trunc(basis*(1+extra));
}

export function collect(game,state) {
  if (!(state.globals.get(32817)>0)) return 0;
  const amount=dividend(game,state);
  if (state.money+amount>limit) return null;
  state.money+=amount;
  pawn(state).lastDividend=amount;
  state.globals.set(32817,0);
  return amount;
}

const protectedItem=id=>id===6427 || id>=6119 && id<=6125 || id>=6408 && id<=6413;
const questAntiques=new Set([6001,6010,6021,6023,6025,6026]);
export const sellable=item=>item?.price>0 && ![0,6].includes(item.kind) && item.id!==6603 && !protectedItem(item.id);
const price=(game,state,item)=>Math.trunc(item.price*Math.fround(rules(game,state).BuyDiscount));
function sample(pool,count,random) {
  const result=[];
  while (pool.length && result.length<count) result.push(pool.splice(Math.floor(random()*pool.length),1)[0]);
  return result;
}

function stockFor(game,state,mode,random) {
  const stock=pawn(state).stock;
  if (stock[mode]) return stock[mode];
  const level=rules(game,state),pools=[[],[],[]];
  for (const {kind,id,price} of Object.values(game.items)) {
    if (protectedItem(id) || price<=0) continue;
    if (kind===1) pools[0].push(id);
    if (kind===2 || kind===3) pools[1].push(id);
    if (kind===4 && !questAntiques.has(id) && !state.inventory.get(id)) pools[2].push(id);
  }
  // HockShop/Data/source.txt checks these categories in order.
  const {RESUME,ATTACK,ANCIENT}=level[sections[mode]];
  const attack=(1-RESUME)*ATTACK,total=RESUME+attack+(1-RESUME)*(1-ATTACK)*ANCIENT;
  const quota=[0,0,0];
  if (total>0) for (let i=0;i<Math.min(50,level.PropNum);i++) {
    const p=random()*total;
    quota[p<RESUME?0:p<RESUME+attack?1:2]++;
  }
  return stock[mode]={items:pools.flatMap((pool,i)=>sample(pool,quota[i],random)),sold:new Set()};
}

export function invest(game,state,amount,random=Math.random) {
  const old=grade(state),next=(state.pawnInvestment??0)+amount;
  if (!rules(game,state).Invest || !Number.isSafeInteger(amount) || amount<1 ||
      amount>state.money || next>500000) return false;
  state.money-=amount;
  state.pawnInvestment=next;
  if (old!==grade(state)) {
    pawn(state).stock={};
    modes.forEach((_,mode)=>stockFor(game,state,mode,random));
  }
  return true;
}

export function configure(game,state,key,value) {
  if (!rules(game,state).DealIn || !["manage","period","accrual","unhock"].includes(key) ||
      !Number.isInteger(value) || value<0 || value>(key==="manage"?3:2)) return false;
  pawn(state)[key]=value;
  return true;
}

// A visit keeps the same offers after buying. Reopening only resamples unsold stock.
export function offers(game,state,random=Math.random) {
  const level=rules(game,state);
  if (!level.Buy) return [];
  const {items,sold}=stockFor(game,state,pawn(state).manage,random);
  const count=level.DisMinNum+Math.floor(random()*(level.DisMaxNum-level.DisMinNum));
  return sample(items.filter(id=>!sold.has(id)),count,random).map(id=>({id,price:price(game,state,game.items[id])}));
}

export function purchase(game,state,id) {
  const stock=pawn(state).stock[pawn(state).manage];
  if (!rules(game,state).Buy || !stock?.items.includes(id) || stock.sold.has(id)) return false;
  const cost=price(game,state,game.items[id]),n=state.inventory.get(id)??0;
  if (cost<=0 || n>=99 || cost>state.money) return false;
  state.money-=cost;
  stock.sold.add(id);
  state.inventory.set(id,n+1);
  return true;
}

export function sell(game,state,id,count) {
  const item=game.items[id],owned=state.inventory.get(id)??0;
  if (!rules(game,state).Sale || !sellable(item) || !Number.isInteger(count) || count<1 || count>owned) return false;
  const value=Math.floor(item.price/2)*count;
  if (state.money+value>limit) return false;
  state.money+=value;
  if (owned===count) state.inventory.delete(id);
  else state.inventory.set(id,owned-count);
  return true;
}

// The trade screen can settle several rows at once. Stage both the bag
// and the current stock so an invalid last row cannot charge earlier ones.
export function pawnTrade(game,state,selling) {
  const prices=new Map(selling?[]:offers(game,state).map(({id,price})=>[id,price]));
  function commit(basket) {
    const shop=pawn(state),batch=shop.stock[shop.manage];
    const draft={...state,inventory:new Map(state.inventory)};
    if (!selling) {
      const copy={...batch,sold:new Set(batch.sold)};
      draft.pawn={...shop,stock:{...shop.stock,[shop.manage]:copy}};
    }
    for (const [id,n] of basket) {
      if (selling?!sell(game,draft,id,n):n!==1 || !prices.has(id) || !purchase(game,draft,id)) return false;
    }
    state.money=draft.money;
    for (const id of basket.keys()) {
      if (draft.inventory.has(id)) state.inventory.set(id,draft.inventory.get(id));
      else state.inventory.delete(id);
      if (!selling) {batch.sold.add(id);prices.delete(id);}
    }
    return true;
  }
  return {fields:{},pawn:{selling,prices,sellable,commit}};
}

export function exhibit(world,game,state) {
  if (world.info.city!=="Q01" || world.info.code!=="1N07A") return;
  const models=new Set([...state.inventory.keys()].map(id=>game.items[id]?.model.toLowerCase()));
  let count=0,bonus;
  for (const obj of world.scene.children) {
    const {objectId,key}=obj.userData;
    if (objectId===32) bonus=obj;
    else if (objectId && key?.startsWith("item/")) {
      obj.visible=models.has(key.split("/")[1]);
      if (obj.visible) count++;
    }
  }
  if (bonus) bonus.visible=count===30;
}
