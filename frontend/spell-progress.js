// GDB thresholds are cumulative. A saved battle rank can be higher than
// the use count suggests. Zero denotes an unlearned slot, even in trial mode.
export function trainedRank(spell,uses,rank) {
  if (!rank) return 0;
  while (rank<4 && uses>=spell.thresholds[rank]) rank++;
  return rank;
}

export function memberRank(member,spell) {
  if (!member.learned.has(spell.id)) return 0;
  return trainedRank(spell,member.spellUses?.get(spell.id)??0,member.ranks?.get(spell.id)||1);
}

export function nextSpell(game,role,spell) {
  if (spell.nextSkill) return game.skills.find(s=>s.id===spell.nextSkill && s.roles.includes(role));
}

// A resolved cast counts once, independently of how many targets it hit.
export function recordUse(actor,id) {
  const uses=actor.spellUses??=new Map();
  uses.set(id,Math.min(255,(uses.get(id)??0)+1));
}
