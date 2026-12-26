// Layered, seeded ink landscape. Draw once at print resolution.
(() => {
  const ctx = document.getElementById("art").getContext("2d");
  const W = 1200, H = 680;
  let seed = 87;
  function rand() {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  }
  function wash(y, bottom, ...colors) {
    const g = ctx.createLinearGradient(0,y,0,bottom);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function shape(color, points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    ctx.fill();
  }
  function pine(x,y,h,color) {
    ctx.fillStyle=color;
    ctx.fillRect(x,y-h,h*.024,h);
    for (let i=0;i<13;i++) {
      const dx = (i%2?1:-1)*h*(.04+i*.014)*(.5+rand());
      const v=y-h+i*h*.056;
      shape(color,[[x,v],[x+dx,v+h*.16],[x+dx*.5,v+h*.13],[x,v+h*.21]]);
    }
  }
  function temple(x,y) {
    const dark="#264d49";
    for(let i=0;i<4;i++) {
      const w=49-i*7, v=y-i*29;
      ctx.fillStyle=dark;
      ctx.fillRect(x-w*.53,v-24,w*1.06,27);
      ctx.fillStyle="#e1b885";
      for(let j=-2;j<=2;j++) ctx.fillRect(x+j*w*.18-1,v-14,3,10);
      shape(dark,[[x-w,v-27],[x-w*.65,v-24],[x-w*.3,v-30],
        [x,v-43],[x+w*.3,v-30],[x+w*.65,v-24],[x+w,v-27],[x+w*.78,v-18],[x-w*.78,v-18]]);
      ctx.fillStyle=dark;
      ctx.fillRect(x-w*.65,v-3,w*1.3,4);
    }
    ctx.fillRect(x-2,y-151,4,28);
  }
  function ridge(points, color, fade, rough, forest=false) {
    const edge = [];
    function segment(x,y,u,v,r) {
      if (u-x<2) { edge.push([x,y]); return; }
      const mid=(x+u)/2, alt=(y+v)/2+(rand()-.5)*r;
      segment(x,y,mid,alt,r*.62);
      segment(mid,alt,u,v,r*.62);
    }
    for(let i=1;i<points.length;i++) segment(...points[i-1],...points[i],rough);
    const top=Math.min(...edge.map(p=>p[1]));
    shape(wash(top,fade,color,color+"b0","#fffdf700"), [...edge,[W,H],[0,H]]);
    for(const [x,y] of edge) {
      if(forest && rand()<.4) pine(x,y+5,6+rand()**3*45,color);
      const d=rand()**2*148;
      shape(color+"19",[[x,y],[x+rand()*9,y+12],[x+Math.sin(x/64)*d*.35,y+d]]);
    }
  }
  ctx.fillStyle=wash(0,H,"#cbdcd4","#fff5de","#f9f6e6","#fffdf7");
  ctx.fillRect(0,0,W,H);
  ctx.fillStyle=wash(104,255,"#df7f57","#edaa75");
  ctx.beginPath();ctx.arc(514,198,68,0,Math.PI*2);ctx.fill();
  ridge([[0,210],[220,115],[398,250],[530,276],[698,200],[794,225],[1020,64],[1200,150]],"#8daea3",430,84);
  ridge([[0,210],[235,268],[361,168],[528,372],[640,303],[720,365],[941,186],[1070,230],[1200,124]],"#65908b",510,83);
  ridge([[0,158],[84,193],[130,305],[185,278],[277,398],[324,350],[458,455],[883,520],[1200,390]],"#3f7673",550,65,true);
  temple(788,342);
  ridge([[0,450],[500,560],[670,445],[741,343],[818,343],[868,396],[930,329],[1020,386],[1200,265]],"#2e625e",590,43,true);
  ridge([[0,338],[130,453],[268,481],[410,569],[740,604],[988,474],[1064,355],[1140,369],[1200,300]],"#163f40",650,56,true);
  for(let i=0;i<7;i++) {
    const x=332+i*51, y=255+Math.sin(i*.86)*29+rand()*27, w=7+rand()*15;
    shape("#254842",[[x-w,y-w*.4],[x-w*.4,y-w*.34],[x,y],[x+w*.5,y-w*.42],[x+w,y-w*.45],[x,y+5]]);
  }
  const pixels=ctx.getImageData(0,0,W,H);
  for(let i=0;i<pixels.data.length;i+=4) {
    const value=(rand()-.5)*17;
    for(let j=0;j<3;j++) pixels.data[i+j]+=value;
  }
  ctx.putImageData(pixels,0,0);
  ctx.fillStyle=wash(498,H,"#fffdf700","#fffdf7");
  ctx.fillRect(0,498,W,H-498);
})();
