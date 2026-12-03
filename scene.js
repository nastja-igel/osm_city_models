"use strict";

(async function () {
  const canvas = document.querySelector("canvas");
  const ctx = canvas.getContext("2d",{alpha:false});
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const response = await fetch("data/spb.json");
  if (!response.ok) throw Error("OSM data: HTTP "+response.status);
  const map = await response.json();
  let seed = 1818;
  function random() {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const clamp = n=>Math.min(1,Math.max(0,n));
  const smooth = n=>clamp(n)**2*(3-2*clamp(n));
  const dist = p=>Math.hypot(p[0],p[1]);
  const unpack = (a,start=0)=>{
    const p=[];
    for(let i=start;i<a.length;i+=2) p.push([a[i],a[i+1]]);
    return p;
  };
  const surfaces = [], points = saintIsaac(map.lm,random,surfaces);
  const min = [Infinity,Infinity,Infinity], max = min.map(()=>-Infinity);
  for (const p of points) for(let k=0;k<3;k++) {
    min[k]=Math.min(min[k],p[k]); max[k]=Math.max(max[k],p[k]);
  }
  const target = min.map((x,i)=>x+(max[i]-x)*(i===1?.38:.5));
  const size = Math.max(max[0]-min[0],1.25*(max[1]-min[1]),max[2]-min[2],30);
  const step = Math.max(1.2,size/40), D=Math.max(400,size*6);
  function gridOf(p) {
    const q = p.map((v,i)=>{const s=i===1?step*.8:step; return Math.round(v/s)*s;});
    const k = Math.floor(random()*3);
    q[k] = p[k];
    return q;
  }
  const grid = points.map(gridOf);
  const count=points.length, px=new Float32Array(count), py=new Float32Array(count);
  const delay=points.map(()=>1300+random()*700), sample=points.map(()=>random());
  const parks=map.g.map(p=>unpack(p)), water=map.wp.map(p=>unpack(p)), rivers=map.wl.map(p=>unpack(p));
  const roads=map.r.map(a=>{
    const line=unpack(a,1), lengths=[0];
    for(let i=1;i<line.length;i++) lengths.push(lengths[i-1]+Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]));
    return {rank:a[0],line,lengths,begin:150+dist(line[0])*.9};
  });
  const houses=map.b.map(a=>{
    const p=unpack(a,1), n=p.length;
    const x=p.reduce((s,q)=>s+q[0],0)/n, z=p.reduce((s,q)=>s+q[1],0)/n;
    const radius=Math.max(...p.map(q=>Math.hypot(q[0]-x,q[1]-z)));
    const area=p.reduce((s,[u,v],i)=>s+u*p[(i+1)%n][1]-v*p[(i+1)%n][0],0);
    if(area<0) p.reverse();
    const sides=p.map(([u,v],i)=>{
      const [j,k]=p[(i+1)%n], l=Math.hypot(j-u,k-v)||1;
      const nx=(k-v)/l,nz=(u-j)/l, g=Math.round(16+16*(.5+.5*(nx*.55+nz*.83)));
      return {nx,nz,shade:'rgb('+g+','+(g+2)+','+(g+5)+')'};
    });
    return {p,x,z,radius,sides,h:a[0],begin:450+Math.hypot(x,z)*1.15};
  });
  const landmark={x:target[0],z:target[2]};
  houses.push(landmark);
  const [x0,x1,z0,z1]=map.ext;
  let W,H,F,dpr,cv,sv,cp,sp,vignette,thin;
  let tick=0,previous=0,raf=0,mix=0,hover=false,tapped=false,hinted=false;
  let mx=-1e5,my=-1e5;
  function project(x,y,z) {
    const dx=x-target[0],dy=y-target[1],dz=z-target[2];
    const xr=dx*cv-dz*sv, zr=dx*sv+dz*cv, depth=zr*cp-dy*sp, f=F/(D+depth);
    return [W*.5+xr*f,H*.5-(dy*cp+zr*sp)*f,depth];
  }
  function resize() {
    W=innerWidth; H=innerHeight; dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(W*dpr); canvas.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const mobile=W<700 && W<H;
    F=Math.min(H*(mobile?.3:.46)*1.16,W*.79)*D/size;
    thin=Math.min(1,(F/D)/3.45);
    const pitch=mobile?.365:.385;
    cp=Math.cos(pitch); sp=Math.sin(pitch);
    vignette=[[0,0,0,.16*H],[0,H,0,.70*H],[0,0,.10*W,0],[W,0,.90*W,0]].map(args=>{
      const g=ctx.createLinearGradient(...args);
      g.addColorStop(0,"#0c0d0f"); g.addColorStop(1,"rgba(12,13,15,0)");return g;
    });
    for(let i=0;i<count;i++) {px[i]=random()*W; py[i]=random()*H;}
    lastBucket=null;
    request();
  }
  function path(p,close=true) {
    ctx.beginPath(); ctx.moveTo(p[0][0],p[0][1]);
    for(let i=1;i<p.length;i++) ctx.lineTo(p[i][0],p[i][1]);
    if(close) ctx.closePath();
  }
  function ground(p) {return project(p[0],0,p[1]);}
  function terrain(t) {
    ctx.globalAlpha=smooth(t/900);
    ctx.fillStyle="rgba(200,206,214,.16)";
    for(let x=x0;x<=x1;x+=20) for(let z=z0;z<=z1;z+=20) {
      const [u,v]=project(x,0,z); ctx.fillRect(u-.6,v-.6,1.2,1.2);
    }
    ctx.save();
    path([[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(ground)); ctx.clip();
    ctx.fillStyle="rgba(116,145,133,.045)";
    for(const p of parks) {path(p.map(ground));ctx.fill();}
    ctx.fillStyle="rgba(70,86,130,.22)";ctx.strokeStyle="rgba(185,200,255,.3)";
    for(const p of water) {path(p.map(ground));ctx.fill();ctx.stroke();}
    ctx.strokeStyle="rgba(185,200,255,.12)";
    for(const p of rivers) {path(p.map(ground),false);ctx.stroke();}
    ctx.strokeStyle="rgba(185,200,255,.2)";
    for(const [z,a,b] of map.wm) if(Math.abs(z-z0)%12<6) {
      path([project(a,0,z),project(b,0,z)],false);ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle="rgb(205,211,219)";
    for(let rank=1;rank<=3;rank++) {
      ctx.globalAlpha=[0,.13,.26,.48][rank]; ctx.beginPath();
      for(const road of roads) {
        if(road.rank!==rank || t<road.begin) continue;
        const {line,lengths}=road;
        const len=smooth((t-road.begin)/500)*lengths[lengths.length-1];
        let a=ground(line[0]);ctx.moveTo(a[0],a[1]);
        for(let k=1;k<line.length;k++) {
          const b=ground(line[k]);
          if(lengths[k]>len) {
            const r=(len-lengths[k-1])/(lengths[k]-lengths[k-1]);
            ctx.lineTo(a[0]+r*(b[0]-a[0]),a[1]+r*(b[1]-a[1]));break;
          }
          ctx.lineTo(b[0],b[1]);a=b;
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha=1;
  }
  function house(b,t) {
    if(t<=b.begin) return;
    const mid=project(b.x,b.h/2,b.z), r=(b.radius+b.h)*F/Math.max(1,D+mid[2]-b.radius);
    if(mid[0]+r<0 || mid[0]-r>W || mid[1]+r<0 || mid[1]-r>H) return;
    const h=b.h*smooth((t-b.begin)/900), top=b.p.map(([x,z])=>project(x,h,z));
    if(top.every(q=>q[0]<0)||top.every(q=>q[0]>W)||top.every(q=>q[1]>H)) return;
    const low=b.p.map(ground), n=top.length;
    if(low.every(q=>q[1]<0)) return;
    const strength=smooth((1-Math.hypot(mx-mid[0],my-mid[1])/(.17*Math.min(W,H)))*2.3);
    const ex=target[0]-D*cp*sv, ez=target[2]-D*cp*cv;
    ctx.globalAlpha=1-.77*strength;
    for(let i=0;i<n;i++) {
      const j=(i+1)%n, {nx,nz,shade}=b.sides[i], [x,z]=b.p[i];
      if((ex-x)*nx+(ez-z)*nz<=0) continue;
      path([low[i],low[j],top[j],top[i]]);
      ctx.fillStyle=shade;ctx.fill();
      if(h>6) {
        path([low[i],top[i]],false);ctx.strokeStyle="rgba(225,230,238,.10)";ctx.stroke();
      }
    }
    path(top);ctx.fillStyle="rgb(30,33,38)";ctx.fill();
    ctx.globalAlpha=1;
    ctx.strokeStyle=h>6?"rgba(225,230,238,.3)":"rgba(225,230,238,.16)";ctx.stroke();
    if(strength>.005) {
      ctx.globalAlpha=strength;ctx.strokeStyle="#b9c8ff";ctx.stroke();
      ctx.strokeStyle="rgba(185,200,255,.38)";
      for(let y=3.4;y<h-.2;y+=3.4) {path(b.p.map(([x,z])=>project(x,y,z)));ctx.stroke();}
      for(let i=0;i<n;i++) {path([low[i],top[i]],false);ctx.stroke();}
      ctx.globalAlpha=1;
    }
  }

  // A small depth buffer hides the far edges of the church without drawing
  // opaque surfaces on the canvas. Cache it while the camera barely moves.
  const N=384, depths=new Float32Array(N*N), visible=new Uint8Array(count);
  let lastBucket=null;
  function visibility(angle) {
    const bucket=Math.round(angle*490);
    if(lastBucket===bucket) return;
    lastBucket=bucket;
    const scale=N*.77*D/(size*F);
    function screen(p) {
      const [x,y,z]=project(...p);
      return [(x-W/2)*scale+N/2,(y-H/2)*scale+N/2,z];
    }
    depths.fill(Infinity);
    for(const face of surfaces) {
      const [a,b,c]=face.map(screen);
      const ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-a[0],vy=c[1]-a[1], det=ux*vy-uy*vx;
      if(Math.abs(det)<.001) continue;
      const left=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))), right=Math.min(N-1,Math.max(a[0],b[0],c[0]));
      const up=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))), bottom=Math.min(N-1,Math.max(a[1],b[1],c[1]));
      for(let y=up;y<=bottom;y++) for(let x=left;x<=right;x++) {
        const u=((x-a[0])*vy-(y-a[1])*vx)/det, v=(ux*(y-a[1])-uy*(x-a[0]))/det;
        if(u<0||v<0||u+v>1) continue;
        const k=y*N+x, z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]);
        if(z<depths[k]) depths[k]=z;
      }
    }
    for(let i=0;i<count;i++) {
      const [x,y,z]=screen(points[i]);
      visible[i]=+(z<=depths[Math.round(x)+N*Math.round(y)]+1.05);
    }
  }
  function cathedral(t,dt,angle) {
    if(t<1300) return;
    visibility(angle);
    const col=[240,243,248].map((v,i)=>Math.round(v+([185,200,255][i]-v)*mix));
    ctx.fillStyle='rgb('+col.join(',')+')';
    // Keep narrow shafts and arches distinct on small screens.
    const dot=1.5*Math.max(.64,thin), mobileScale=.68+.32*thin;
    for(let pass=0;pass<2;pass++) {
      ctx.globalAlpha=pass?.9:.052+.12*mix;
      for(let i=0;i<count;i++) {
        if(visible[i]!==pass || sample[i]>mobileScale || t<delay[i]) continue;
        const a=points[i], b=grid[i];
        const dx=a[0]+(b[0]-a[0])*mix-target[0], dy=a[1]+(b[1]-a[1])*mix-target[1], dz=a[2]+(b[2]-a[2])*mix-target[2];
        const zr=dx*sv+dz*cv, f=F/(D+zr*cp-dy*sp);
        let x=W*.5+(dx*cv-dz*sv)*f, y=H*.5-(dy*cp+zr*sp)*f;
        if(t<delay[i]+1700) {
          const s=(t-delay[i])/1700;
          const weight=1-Math.pow(1-(.06+.3*s)*s,dt/(1000/60));
          x=px[i]+=(x-px[i])*weight; y=py[i]+=(y-py[i])*weight;
        }
        ctx.fillRect(x-dot/2,y-dot/2,dot,dot);
      }
    }
    ctx.globalAlpha=1;
  }
  function draw(now) {
    raf=0;
    if(document.hidden) return;
    const dt=previous?Math.max(0,now-previous):16;
    previous=now;
    tick=motion.matches?10000:tick+dt;
    const t=tick, angle=(-9+(motion.matches?0:7*Math.sin(t/9000)))*Math.PI/180;
    sv=Math.sin(angle);cv=Math.cos(angle);
    const hint=(!hinted && t>3800 && t<6200)?Math.sin(Math.PI*(t-3800)/2400):0;
    const goal=hover||tapped?1:hint;
    mix=motion.matches?goal:mix+(goal-mix)*(1-Math.exp(-dt/155));
    ctx.fillStyle="#0C0D0F";ctx.fillRect(0,0,W,H);
    terrain(t);
    // Soften the far cut of the OSM extract before placing the landmark.
    const farLeft=project(x0,0,z1), farRight=project(x1,0,z1);
    const slope=(farRight[1]-farLeft[1])/(farRight[0]-farLeft[0]);
    const horizon=ctx.createLinearGradient(farLeft[0],farLeft[1],farLeft[0]-slope*H*.12,farLeft[1]+H*.12);
    horizon.addColorStop(0,"#0c0d0f");horizon.addColorStop(1,"rgba(12,13,15,0)");
    ctx.fillStyle=horizon;ctx.fillRect(0,0,W,H);
    for(const b of houses) b.depth=b.x*sv+b.z*cv;
    houses.sort((a,b)=>b.depth-a.depth);
    for(const b of houses) {
      if(b===landmark) cathedral(t,dt,angle);
      else house(b,t);
    }
    for(const g of vignette) {ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}
    if(!motion.matches) request();
  }
  function request() {
    if(!raf && !document.hidden) raf=requestAnimationFrame(draw);
  }
  canvas.addEventListener("pointermove",e=>{
    if(e.pointerType!=="mouse") return;
    tapped=false;mx=e.clientX;my=e.clientY;
    hover=Math.hypot(mx-W/2,my-H/2)<.16*Math.min(W,H);
    if(hover) hinted=true;
    request();
  });
  canvas.addEventListener("pointerleave",e=>{
    if(e.pointerType!=="mouse") return;
    hover=false;mx=my=-1e5;request();
  });
  canvas.addEventListener("pointerup",e=>{
    if(e.pointerType==="mouse"||!e.isPrimary) return;
    hover=false;tapped=!tapped;hinted=true;
    mx=tapped?e.clientX:-1e5;my=tapped?e.clientY:-1e5;request();
  });
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden) {cancelAnimationFrame(raf);raf=0;previous=0;}
    else request();
  });
  motion.addEventListener("change",()=>{previous=0;request();});
  window.addEventListener("resize",resize);
  resize();
})();
