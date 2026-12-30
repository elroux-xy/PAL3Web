// PAL3 retail. 703 and the last ten entries have no encounter. The first
// form of 738 is replaced in its slot by 739 before the result is settled.
const listed=id=>id!==703 && id!==738 && id<7415;
export const races=[4,3,5,2,1,6];

export function carriedCorpses(inventory) {
  const ids=new Set();
  for (const [id,n] of inventory) if (n>0 && id>=6501 && id<=6527) ids.add(id);
  return ids;
}

function stolenItems(monsters,sources) {
  return new Set(monsters.filter(m=>sources.has(m.id) && m.steal.count>0 && m.steal.item)
    .map(m=>m.steal.item));
}

export function recordBattle(game,state,outcome,bag,foes=[],report) {
  // Items are committed even on scripted defeat. Remember the actual thief's
  // target even if its slot was reused or the item was spent before settlement.
  if (bag.stolenFrom?.size) {
    const known=stolenItems(game.monsters,state.stolenFrom);
    for (const id of bag.stolenFrom) state.stolenFrom.add(id);
    for (const id of stolenItems(game.monsters,bag.stolenFrom))
      if (!known.has(id)) state.unreadThefts.add(id);
  }
  if (outcome==="loss") return;
  for (const m of foes) {
    if (m.hp!==0 || m.escaped || !listed(m.id) || state.defeatedMonsters.has(m.id)) continue;
    state.defeatedMonsters.add(m.id);
    state.unreadMonsters.add(m.id);
  }
  if (outcome==="win") for (const {corpse,item} of report.drops) {
    if (!corpse || state.collectedCorpses.has(item.id)) continue;
    state.collectedCorpses.add(item.id);
    state.unreadCorpses.add(item.id);
  }
}

export function catalogue(game,state,preview) {
  const monsters=game.monsters.filter(m=>preview || listed(m.id));
  const groups=races.map(race=>monsters.filter(m=>m.race===race).sort((a,b)=>a.experience-b.experience));
  const stolen=stolenItems(monsters,state.stolenFrom);
  function items(source,history) {
    const byId=new Map();
    for (const m of monsters) {
      const id=source(m);
      if (!id) continue;
      if (!byId.has(id)) byId.set(id,{id,sources:[],known:preview || history.has(id)});
      byId.get(id).sources.push(m);
    }
    return [...byId.values()].sort((a,b)=>a.id-b.id);
  }
  const corpses=items(m=>m.corpse?.item,state.collectedCorpses);
  const thefts=items(m=>m.steal.count>0 && m.steal.item,stolen);
  const pages=groups.map(group=>group.filter(m=>preview || state.defeatedMonsters.has(m.id)));
  const total=pages.flat().length;
  pages.push(corpses,thefts);
  return {groups,pages,progress:[[total,monsters.length],
    ...[corpses,thefts].map(list=>[list.filter(item=>item.known).length,list.length])]};
}
