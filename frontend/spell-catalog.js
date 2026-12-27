// PAL3 only. Require both IDs and the linker anchor, since the same effect
// can also be an encounter, a sword art, or a direct script invocation.
const links=new Map();
function register(motif,rows) {
  for(const [group,origin,...ids] of rows) for(const id of ids)
    links.set(id,{motif,group,origin});
}
const unit="target",area="targetCenter",world="world";
register("wind",[[336,unit,301,201],[337,area,304,203],[365,world,305],[414,world,204]]);
register("thunder",[[368,unit,311,216],[369,area,312,217],[372,unit,314,219],[370,area,315,220],
  [371,area,331,245]]);
register("water",[[374,unit,319,227]]);
register("ice",[[373,unit,316,225],[375,area,231]]);
register("blizzard",[[366,world,329],[413,world,243]]);
register("fire",[[367,unit,306,208],[476,area,308,210],[473,area,310,212],[475,area,332,246]]);
register("meteor",[[472,unit,309,211],[480,area,333,247]]);
register("earth",[[376,area,321,233],[478,area,322],[479,area,234],[377,area,325,237]]);
register("heal",[[280,unit,302,6201],[281,unit,202,6202],[282,unit,6203],[283,unit,6204],
  [284,unit,6205],[285,unit,6206],[286,unit,6207],[287,unit,6208],[288,area,320,228],
  [289,unit,230],[290,unit,326,241],[349,area,324,236,6209],[350,area,6210]]);
register("revive",[[291,unit,328],[292,unit,318,6211],[293,unit,6212],[294,unit,6213]]);
register("cleanse",[[352,unit,307,209,6223],[353,unit,317,226,6224],[295,unit,327,242],
  [296,unit,6214],[297,unit,6215,6218],[298,unit,6216],[299,unit,6217],[300,unit,6219],
  [301,unit,6225],[302,unit,6226],[303,unit,6227],[304,unit,6228],[305,unit,6229],[306,unit,6230]]);
register("boost",[[316,unit,303],[317,unit,206,6231],[318,unit,313,218],[320,unit,239,6232],
  [321,unit,6233],[322,unit,6234],[357,unit,330,244]]);
register("shield",[[319,unit,323,235],[323,unit,229,6220],[358,unit,221,6222],[359,unit,223,6221]]);
register("weaken",[[361,unit,214,6115],[362,unit,222,6117],[363,unit,205,6118],[364,unit,238,6116],
  [308,unit,250],[312,unit,255],[311,area,256],[313,area,257],[314,area,260],[348,unit,259]]);
register("poison",[[338,unit,207],[378,unit,224],[380,unit,232],[379,unit,215],[339,unit,240],[398,area,6105]]);

export function battleLink(ability,group){
  const link=links.get(ability);
  if(link && link.group===group.id && link.origin===group.origin) return link;
}
