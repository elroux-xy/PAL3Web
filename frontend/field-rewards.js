// PAL3 applies the 99 limit to healing items on receipt. Shop purchase
// limits are separate. Never truncate an existing over-limit save.
const maxInt=2147483647;
export function itemLimit(item) {
  return item?.kind===1?99:maxInt;
}
function grantCapacity(inventory,id,item) {
  return Math.max(0,itemLimit(item)-(inventory.get(id)??0));
}

export function grantItem(inventory,id,item,count=1) {
  if (id<=0 || count>maxInt-(inventory.get(id)??0)) return 0;
  const added=Math.min(count,grantCapacity(inventory,id,item));
  if (added<=0) return 0;
  inventory.set(id,(inventory.get(id)??0)+added);
  return added;
}

export function canCollect(state,game,id,notify) {
  if (!id) return true;
  const item=game.items[id];
  if (!item) return false;
  if (grantCapacity(state.inventory,id,item)>0) return true;
  notify(item.name+"已达持有上限");
  return false;
}

// Type 24 uses slot 1 for coins or the antique flag. Type 41 only
// reads coins from slot 2. Both carry at most one item in slot 0.
export function giveSingle(state,t,game,play,notify) {
  const [id,second,third]=t.params,coins=t.kind===24 && second>1?second:third;
  const loot=[];
  if (id && canCollect(state,game,id,notify)) {
    grantItem(state.inventory,id,game.items[id]);
    loot.push(game.items[id].name);
  }
  if (coins>0) {
    const added=Math.min(coins,Math.max(0,maxInt-state.money));
    state.money+=added;
    if (added) loot.push(added+" 文");
  }
  if (loot.length) {
    play("wa006");
    notify("得到"+loot.join("、"));
  }
}
