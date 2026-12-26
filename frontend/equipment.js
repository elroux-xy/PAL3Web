import {swordId,swordBonus} from "./magic-sword.js";

// PAL3 CalMaxRV. Weapons duplicate their element flags in the impact table.
// Armor can carry an absolute element adjustment as well as a flag.
export function equipmentBonus(item,cultivation) {
  if (!item) return;
  if (item.id===swordId) return swordBonus(cultivation??{purified:new Set()});
  return item.bonus.map((value,i)=>{
    const absolute=!item.modes[i] && (i<7 || item.kind!==11)?value:0;
    return absolute+(i>=7 && item.elements[i-7]?1:0);
  });
}

// Derived anew for each battle. Never put these effects into a save's
// permanent boosts, field conditions, or the original item records.
export function equippedEffects(game,gear) {
  const weapon=game.items[gear[0]];
  const armor=gear.slice(1).map(id=>game.items[id]).filter(Boolean);
  const sum=read=>armor.reduce((n,item)=>n+read(item),0);
  const charms=gear.slice(4,6);
  const attackElements=weapon?.elements??[];
  return {
    attackElements,
    elements:[0,1,2,3,4].map(i=>!!attackElements[i] || armor.some(item=>item.elements[i])),
    onHit:weapon?.onHit??[],
    spSaving:sum(item=>item.spSaving),
    mpSaving:sum(item=>item.mpSaving),
    criticalBonus:sum(item=>item.criticalBonus),
    techniqueBonus:sum(item=>item.techniqueBonus),
    recovery:[0,1,2].map(i=>sum(item=>item.bonus[i])),
    itemRecovery:sum(item=>[21,22].includes(item.special)?10:0),
    attackSteal:sum(item=>item.special===23?5:0),
    poisonResist:armor.some(item=>item.poisonResist),
    reflect:charms.includes(8110),
    startHidden:charms.includes(8114),
    moneyShield:gear[1]===80015 && gear[2]===84018 && gear[3]===83012 &&
      charms.includes(8153) && charms.includes(8154)
  };
}
