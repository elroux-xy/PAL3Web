import * as T from "three";

// Small two-sided folded leaves. Channel four masks soft petal colour,
// separate from the stem, so neighbouring flower patches can vary.
export function plantGeometry(kind) {
  const xyz=[],pigment=[],indices=[];
  const add=([x,y,z],color,petal=0)=>{
    xyz.push(x,y,z);
    pigment.push(color>>16,(color>>8)&255,color&255,petal);
    return xyz.length/3-1;
  };
  const offset=([x,y,z],a,r,h)=>[x+r*Math.sin(a),y+h,z+r*Math.cos(a)];
  const base=[0,0,0],turn=Math.PI*2;
  function blade(root,a,r,h,w,color,tip,petal=0) {
    const mid=offset(root,a,r*.36,h*.64);
    const i=add(root,color,petal);
    add(offset(mid,a-1.57,w,0),tip,petal);
    add(offset(mid,a+1.57,w,0),tip,petal);
    add(offset(root,a,r,h),tip,petal);
    indices.push(i,i+1,i+2,i+2,i+1,i+3);
  }
  function stalk(root,top,a,w,color) {
    const i=add(offset(root,a,-w,0),color);
    add(offset(root,a,w,0),color);add(offset(top,a,w*.67,0),color);add(offset(top,a,-w*.67,0),color);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function tuft(n,h) {
    for(let i=0;i<n;i++) {
      const a=2.4*i;
      blade(offset(base,a,i%4*.73,0),a,1.3+i%3*1.4,h*(.6+.12*(i*3%5)),.65+i%3*.13,
        0x334727,[0x91a645,0x7b9847,0xa0b457,0x76a153][i%4]);
    }
  }
  if(kind==="grass" || kind==="edge") tuft(kind==="edge"?9:5,kind==="edge"?14:9);
  if(kind==="bloom") {
    tuft(4,7);
    for(let j=0;j<2;j++) {
      const head=offset(base,3*j,2+j,13-j*4);
      stalk(base,head,1+j,.34,0x698932);
      const center=add(head,0xffba32);
      for(let i=0;i<5;i++) {
        const a=i*turn/5;
        blade(head,a,2.1,.76,.86,0xffc34e,0xfff6eb,255);
        const k=add(offset(head,a,.81,.49),0xffd444);
        add(offset(head,a+turn/5,.81,.49),0xffdc50);
        indices.push(center,k,k+1);
      }
    }
  }
  if(kind==="shrub") {
    for(let i=0;i<10;i++) {
      const a=2.4*i;
      blade(offset(base,a,1,0),a,4+(i%5)*1.6,19-(i%5)*2.6,2.7,0x183918,i%2?0x739442:0x539447);
    }
  }
  if(kind==="fern") {
    for(let j=0;j<4;j++) {
      const a=turn*j/4,side=a+1.57,h=9+j%3*1.6;
      stalk(base,offset(base,a,11,h),side,.35,0x698c39);
      for(let i=1;i<=3;i++) {
        const p=offset(base,a,i*2.75,h*i*2.75/11);
        for(const s of [-1,1]) {
          const k=add(p,0x325e2a);
          add(offset(p,a,2,1.7),0x579734);add(offset(p,a+s*.96,5-i*.6,1.4),0x92b849);
          indices.push(k,k+1,k+2);
        }
      }
    }
  }
  if(kind==="mushroom") {
    for(let j=0;j<2;j++) {
      const root=offset(base,3*j,2.4,0),cap=offset(root,0,0,5-j*2);
      for(const a of [0,1.57]) stalk(root,cap,a,.9,0xe0c196);
      const k=add(offset(cap,0,0,2),0xd78844);
      for(let i=0;i<7;i++) {
        const a=turn*i/7,n=k+1+i*2,m=k+1+(i+1)%7*2;
        add(offset(cap,a,2-j*.5,1.5),0xc66a39);
        add(offset(cap,a,3-j*.6,-.6),0x883321);
        indices.push(k,n,m,n,m,n+1,m,m+1,n+1);
      }
    }
  }
  if(kind==="ivy") {
    let prev=base;
    for(let i=1;i<=7;i++) {
      const p=[Math.sin(i*1.24)*1.5,i*3.35,0];
      stalk(prev,p,1.57,.25,0x455829);
      const side=i%2?1:-1,length=1.23-i*.066;
      // A light central ridge and two unequal lobes. The stem stays
      // attached to the rock even when a player brushes past.
      const leaf=(x,y,z,c)=>add([p[0]+side*x*length,p[1]+y*length,z],c);
      const ridge=leaf(2.2,-1.4,1.6,0x99b652);
      leaf(0,0,.1,0x335025);
      leaf(1.2,.98,.46,0x587b30);
      leaf(3.35,.63,.77,0x7f9d3e);
      leaf(4.24,-1.6,1,0x698a37);
      leaf(5.1,-4.6,1.2,0x9ab747);
      leaf(1.55,-3.8,.67,0x55792a);
      leaf(-.66,-2,.32,0x365b20);
      leaf(-1,-.63,.4,0x486f24);
      for(let k=1;k<=8;k++) indices.push(ridge,ridge+k,ridge+(k%8)+1);
      prev=p;
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
  g.setAttribute("pigment",new T.Uint8BufferAttribute(pigment,4,true));
  const flex=new Uint8Array(xyz.length/3);
  for(let i=0;i<flex.length;i++) {
    const height=Math.max(0,xyz[3*i+1]);
    const bend=kind==="ivy"?xyz[3*i+2]*.12:kind==="mushroom"?height*.032:Math.min(1,height*.092)**2;
    flex[i]=Math.round(255*bend);
  }
  g.setAttribute("flex",new T.BufferAttribute(flex,1,true));
  g.setIndex(indices);
  return g;
}
