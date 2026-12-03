"use strict";

// Coordinates in metres. The surveyed long axis runs towards the ENE.
function buildingFrame(lm, bearing) {
  const a = bearing * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
  const uv = (x,z) => [x*s+z*c, -x*c+z*s];
  const u = [], v = [];
  for (let i=0; i<lm.length; i+=2) {
    const [a,b] = uv(lm[i],lm[i+1]);
    u.push(a); v.push(b);
  }
  return {uv, u0:Math.min(...u), u1:Math.max(...u), v0:Math.min(...v), v1:Math.max(...v),
          pt:(u,y,v) => [u*s-v*c, y, u*c+v*s]};
}

// Separate the sampled outlines from the light surface stipple. Triangles also
// let the renderer attenuate the points hidden behind the stonework.
function pen(frame, random) {
  const edges = [], fill = [], faces = [];
  const world = p => frame.pt(...p);
  const put = p => edges.push(world(p));
  const lerp = (a,b,t) => a.map((x,i) => x+(b[i]-x)*t);
  function L(a,b,d=2.35) {
    const n = Math.max(1, Math.ceil(d*Math.hypot(...a.map((x,i)=>x-b[i]))));
    for (let i=0;i<n;i++) put(lerp(a,b,(i+random())/n));
  }
  function tri(a,b,c,density=.15,solid=true) {
    if (solid) faces.push([world(a),world(b),world(c)]);
    const [x,y,z] = b.map((n,i)=>n-a[i]), [u,v,w] = c.map((n,i)=>n-a[i]);
    const count = Math.floor(.5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)*density+random());
    for (let j=0;j<count;j++) {
      const s = Math.sqrt(random());
      fill.push(world(lerp(a,lerp(b,c,random()),s)));
    }
  }
  function quad(a,b,c,d,rate,solid) {
    tri(a,b,c,rate,solid); tri(a,c,d,rate,solid);
  }
  function loop(points,d) {
    points.forEach((p,i)=>L(p,points[(i+1)%points.length],d));
  }
  function wall(a,b,y0,y1,rate=.15) {
    const p = [a[0],y0,a[1]], q = [b[0],y0,b[1]], r = [b[0],y1,b[1]], s = [a[0],y1,a[1]];
    L(p,q); L(p,s); L(s,r); quad(p,q,r,s,rate);
  }
  return {L,put,loop,wall,quad,tri,faces,points:()=>edges.concat(fill)};
}

// Исаакиевский собор, О. Монферран, 1818–1858. План OSM 3229838 и
// план собора на Wikimedia Commons. u — к алтарю (азимут 53.7°), v — к Неве.
// Контур OSM задаёт портики, наружные ступени доведены до 111.2 × 97.6 м.
// Высоты промежуточных карнизов и звонниц оценены по фото южного фасада.
// Скульптуры, рельефы и внутреннее убранство не воспроизводятся.
function saintIsaac(lm, random, surfaces) {
  const F = buildingFrame(lm,53.7);
  const origin = F.pt((F.u0+F.u1)/2-1,0,(F.v0+F.v1)/2-1.25);
  const local = {pt:(u,y,v) => {
    const p=F.pt(u,y,v);
    return [p[0]+origin[0],y,p[2]+origin[2]];
  }};
  const pen3 = pen(local,random);
  const {L,loop,wall,quad,tri} = pen3;
  const tau = Math.PI*2, signs = [-1,1];
  const polar = (x,z,r,y,a) => [x+r*Math.cos(a),y,z+r*Math.sin(a)];
  function circle(x,z,r,y,n=48,d=2.15) {
    loop(Array.from({length:n},(_,i)=>polar(x,z,r,y,tau*i/n)),d);
  }
  function drum(x,z,r,y0,y1,n=40,rate=.16) {
    for(let i=0;i<n;i++) {
      const a=tau*i/n, b=tau*(i+1)/n;
      const at=(angle,y)=>polar(x,z,r,y,angle);
      quad(at(a,y0),at(b,y0),at(b,y1),at(a,y1),rate);
      tri([x,y1,z],at(a,y1),at(b,y1),.08);
    }
    circle(x,z,r,y0,n); circle(x,z,r,y1,n);
  }
  function dome(x,z,r,y,h,ribs) {
    const levels = r>8 ? 16 : 7;
    const p = (i,k) => polar(x,z,r*Math.cos(Math.PI*k/(2*levels)),
      y+h*Math.sin(Math.PI*k/(2*levels)),tau*i/ribs);
    for(let i=0;i<ribs;i++) for(let k=0;k<levels;k++) {
      L(p(i,k),p(i,k+1),r>8?2.35:1.9);
      quad(p(i,k),p(i+1,k),p(i+1,k+1),p(i,k+1),.29);
    }
    circle(x,z,r,y);
  }
  function column(x,z,r,y0,y1) {
    const big = r>.6, count = big?4:3, base=y0+r, top=y1-1.45*r;
    for(let i=0;i<count;i++) {
      const a=tau*i/count+.33;
      L(polar(x,z,r,base,a),polar(x,z,r*.84,top,a),big?1.85:1.45);
      L(polar(x,z,r*.84,top,a),polar(x,z,r*1.22,y1,a),2);
      L(polar(x,z,r,base,a),polar(x,z,r*1.18,y0,a),2);
    }
    for(const [h,w] of [[y0,1.2],[base,1],[top,.9],[y1,1.3]]) circle(x,z,r*w,h,big?10:6,1.5);
  }
  function rect(x,z,w,d,y,density=2.1) {
    loop([[x-w,y,z-d],[x+w,y,z-d],[x+w,y,z+d],[x-w,y,z+d]],density);
  }
  function box(x,z,w,d,low,high) {
    const p=[[x-w,z-d],[x+w,z-d],[x+w,z+d],[x-w,z+d]];
    p.forEach((a,i)=>wall(a,p[(i+1)%4],low,high));
    quad(...p.map(([u,v])=>[u,high,v]),.24);
  }
  function arch(at,w,low,spring,mull=true) {
    for(const s of signs) L(at(s*w,low),at(s*w,spring));
    const curve = a=>at(w*Math.cos(a),spring+w*Math.sin(a));
    for(let i=0;i<12;i++) L(curve(i*Math.PI/12),curve((i+1)*Math.PI/12));
    if(mull) {
      L(at(-w,low),at(w,low)); L(at(0,low),at(0,spring+w),1.6);
      L(at(-w,spring),at(w,spring),1.7);
    }
  }
  function cross(x,z,y,h) {
    L([x,y,z],[x,y+h,z],4);
    L([x-h*.29,y+h*.68,z],[x+h*.29,y+h*.68,z],4);
  }

  // Nave, attic and four projecting corners of the central square.
  const outline = [[-39.5,-25.5],[-32,-25.5],[-32,-32.7],[-19.3,-32.7],[-19.3,-24.4],
    [19.3,-24.4],[19.3,-32.7],[32,-32.7],[32,-25.5],[39.5,-25.5],
    [39.5,25.5],[32,25.5],[32,32.7],[19.3,32.7],[19.3,24.4],
    [-19.3,24.4],[-19.3,32.7],[-32,32.7],[-32,25.5],[-39.5,25.5]];
  outline.forEach((a,i)=>{
    const b=outline[(i+1)%outline.length];
    wall(a,b,0,35.7);
    for(const y of [2.3,4,20.1,23.8,24.6,33.9,35]) L([a[0],y,a[1]],[b[0],y,b[1]],1.85);
    tri([0,37,0],[a[0],35.7,a[1]],[b[0],35.7,b[1]],.265);
  });
  for(const s of signs) for(const t of signs) {
    const at=(u,y)=>[s*35.45+u,y,t*25.65];
    arch(at,1.8,5.1,13.2);
    for(const off of [-2.5,2.5]) column(s*35.45+off,t*25.85,.29,4.9,16.5);
    for(const h of [4.8,16.7,17.3]) L(at(-3,h),at(3,h));
    for(const u of [20.1,21.2,30.1,31.1]) L([s*u,3,t*32.76],[s*u,20.3,t*32.76]);
    for(const u of [38.1,39.1]) L([s*u,3,t*25.6],[s*u,20.3,t*25.6]);
  }

  function portico(side,sign) {
    // Front row of eight. The two inner rows follow the four columns in the plan.
    const at=(u,y,v)=>side?[sign*v,y,u]:[u,y,sign*v];
    const end=side?55.6:48.8, rear=side?39.5:24.4;
    const front=side?(F.u1-F.u0)/2-1:(F.v1-F.v0)/2-.7;
    const half=side?21:19.2, step=2*(half-1.7)/7;
    for(let k=0;k<=9;k++) {
      const y=.25*k, v=end-(end-front-1.8)*k/9, w=half+3.1-.28*k;
      L(at(-w,y,v),at(w,y,v),1.75);
      for(const s of signs) L(at(s*w,y,rear),at(s*w,y,v),1.7);
    }
    quad(at(-half,2.25,rear),at(half,2.25,rear),at(half,2.25,front+1.8),at(-half,2.25,front+1.8),.17);
    for(let row=0;row<(side?1:3);row++) {
      for(const i of row?[0,2,5,7]:[0,1,2,3,4,5,6,7]) {
        const [x,,z]=at((i-3.5)*step,0,front-row*4.85);
        column(x,z,.94,2.25,19.25);
      }
    }
    const face=front+1.65;
    for(const y of [19.25,20.1,22.9,23.6,24.25]) {
      L(at(-half,y,face),at(half,y,face));
      for(const s of signs) L(at(s*half,y,face),at(s*half,y,rear));
    }
    quad(at(-half,19.25,face),at(half,19.25,face),at(half,24.25,face),at(-half,24.25,face),.18);
    tri(at(-half,24.25,face),at(half,24.25,face),at(0,31.7,face),.22);
    for(const s of signs) {
      quad(at(s*half,19.25,face),at(s*half,19.25,rear),at(s*half,24.25,rear),at(s*half,24.25,face),.15);
      for(const dy of [0,-.8,-1.45]) L(at(s*(half+dy*1.8),24.25,face),at(0,31.7+dy,face));
      quad(at(s*half,24.25,face),at(0,31.7,face),at(0,31.7,rear),at(s*half,24.25,rear),.28);
      for(let v=face-3.5;v>rear;v-=3.5) L(at(0,31.7,v),at(s*half,24.25,v),1.4);
      arch((u,y)=>at(s*11+u,y,rear+.1),3.55,3,12.7,false);
    }
    L(at(0,31.7,face),at(0,31.7,rear));
    if(side && sign===1) arch((u,y)=>at(u,y,rear+.15),3.1,4,13);
    else {
      for(const w of [3.1,3.7]) loop([at(-w,2.25,rear+.1),at(w,2.25,rear+.1),at(w,12.6,rear+.1),at(-w,12.6,rear+.1)]);
      L(at(0,2.25,rear+.1),at(0,9.05,rear+.1));
      L(at(-3.1,9.05,rear+.1),at(3.1,9.05,rear+.1));
    }
  }
  for(const s of signs) { portico(false,s); portico(true,s); }

  function belfry(x,z) {
    box(x,z,5.4,5.4,35.5,38.7);
    rect(x,z,5.8,5.8,37.8);
    for(const s of signs) for(const t of signs) {
      column(x+4.35*s,z+2.7*t,.46,38.7,47.8);
      column(x+2.7*s,z+4.35*t,.46,38.7,47.8);
    }
    box(x,z,5,5,47.8,49);
    for(const s of signs) for(const side of [true,false]) {
      const at=(u,y)=>side?[x+s*3.72,y,z+u]:[x+u,y,z+s*3.72];
      arch(at,2.2,38.7,44.1,false);
      const peak=(u,y)=>side?[x+s*5,y,z+u]:[x+u,y,z+s*5];
      loop([peak(-4.2,49),peak(4.2,49),peak(0,51.6)]);
      tri(peak(-4.2,49),peak(4.2,49),peak(0,51.6),.25);
    }
    drum(x,z,3.65,49,51.3,20);
    dome(x,z,3.6,51.3,3.1,12);
    drum(x,z,.76,54.15,55.8,8);
    dome(x,z,.89,55.8,.85,8); cross(x,z,56.65,2.1);
  }
  for(const s of signs) for(const t of signs) belfry(25.35*s,26.6*t);

  // Main drum, observation gallery, pierced attic, ribbed dome and lantern.
  drum(0,0,18.7,35.6,42.9,64);
  for(const y of [37.1,41.8,43.2]) circle(0,0,19.1,y,64);
  drum(0,0,13.1,42.9,59,48);
  for(let i=0;i<24;i++) {
    const a=i*tau/24, c=Math.cos(a), s=Math.sin(a);
    column(17.6*c,17.6*s,.72,43,57);
    if(i%2===0) arch((u,y)=>[13.2*c-u*s,y,13.2*s+u*c],1.83,44,53.2);
  }
  drum(0,0,18.9,57,60.7,64);
  for(const [r,y] of [[19.3,58],[19.8,60],[18.9,62],[14.9,67],[14.5,68.3]]) circle(0,0,r,y,64);
  drum(0,0,14.35,60.7,68.8,48);
  for(let i=0;i<24;i++) {
    const a=i*tau/24;
    L(polar(0,0,14.45,61.2,a),polar(0,0,14.45,67,a));
    L(polar(0,0,18.9,60.7,a),polar(0,0,18.9,62,a),1.7);
  }
  dome(0,0,13.7,68.8,15.1,24);
  drum(0,0,3.55,83.3,85.2,16);
  drum(0,0,2.85,85.2,91.4,8);
  for(let i=0;i<8;i++) {
    const a=i*tau/8, b=a+tau/16;
    L(polar(0,0,3.1,85,a),polar(0,0,3.1,91.6,a),2.6);
    arch((u,y)=>[2.7*Math.cos(b)-u*Math.sin(b),y,2.7*Math.sin(b)+u*Math.cos(b)],.71,85.7,89.1,false);
  }
  drum(0,0,3.3,91.4,92.6,8);
  dome(0,0,3,92.6,3.05,12);
  drum(0,0,.62,95.5,96.6,8); cross(0,0,96.6,4.9);
  surfaces.push(...pen3.faces);
  return pen3.points();
}
