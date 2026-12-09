/* ABZU water art direction, independent of the gameplay layout.
   Everything is anchored to authored places: the viewing rail, spout pools,
   and the sides of the six moorings. Nothing is added to boat collisions. */
(function (root) {
  'use strict';
  const CLEAR_RUN = 8.0;
  const PI = Math.PI;
  function dockSpace(m, x, z) {
    const c = Math.cos(m.yaw), s = Math.sin(m.yaw), a = x - m.b.cx, b = z - m.b.cz;
    return [a*c-b*s,a*s+b*c];
  }
  function dockPoint(m, f, l) {
    const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    return [m.b.cx+s*f+c*l,m.b.cz+c*f-s*l];
  }
  function clearBerths(moorings, x, z, padding = 0) {
    return !moorings.some(m=>{
      const [u,v] = dockSpace(m,x,z);
      return Math.abs(u) < Math.max(CLEAR_RUN,m.b.hx + 4)+padding &&
        v > -m.b.hz-5-padding && v < m.b.hz+20+padding;
    });
  }
  // [shore-local u,v, shape, size ratio, yaw]. Short runs and open negative
  // space let the same four approved stones read as distinct outcrops.
  const MOAT = [
    [-32.3,52.8,0,.48,.24],[-33.5,53.9,2,.31,1.14],[-34.6,55.1,1,.39,2.53],
    [-35.5,72.7,3,.43,1.21],[-35.9,74.1,0,.28,2.22],
    [32.1,52.3,1,.45,1.6],[32.9,54.1,3,.46,.87],[33.8,55.4,2,.34,.31],
    [34.8,72.9,2,.51,2.12],[35.2,74.4,3,.26,.51],[36.1,75.4,0,.34,1.43],
    [-15.8,26.5,2,.33,2.41],[-14.6,27.3,3,.44,.23],[14.4,26.6,1,.48,1.88],[16.1,27.8,0,.31,2.59],
    [-12.1,99.3,0,.43,.14],[-14.1,100.2,1,.32,2.44],[14.1,100.5,3,.47,3.63],[15.7,101.2,2,.32,2.9]
  ];
  // Closest to the water stair, skirting the main voyage line. At this scale
  // the outcrop is visible from the quay but remains well below the keel.
  const HARBOUR = [
    [-11.4,132.1,3,1.48,1.05],[-12.6,132.9,1,.75,2.16],[-14.1,134.5,0,.52,.42],
    [11.1,132.3,2,1.46,.17],[12.3,133.4,0,.68,1.20],[14.6,134.2,3,.66,2.84],
    [-9.3,135.2,3,1.48,.44],[-9.4,137.2,1,1.57,.62],[-11.3,137.9,2,.6,2.22],[9.0,134.9,0,1.40,.71],[9.6,136.6,0,1.51,.47],
    [10.4,138.1,3,.78,1.47],[12,139.1,1,.55,1.88],
    [-22.8,132.7,0,1.59,2.98],[-24.6,134,2,.62,.28],[22.4,132.5,1,1.50,2.69],[23.8,134.1,3,.72,1.45]
  ];
  const HABITATS = [
    // u, v, cross-radius, along-radius, species, fish count, depth, scale,
    // angle relative to Abzu's arrival frame. The moat is less than a metre deep.
    [-32.7,52.6,2.4,4.0,0,7,.38,.88,0], [33.4,53.8,2.4,4.2,0,8,.39,.90,0],
    [-35.5,74.3,2.7,3.9,0,6,.42,.87,0], [35.3,74.9,2.7,3.5,0,7,.43,.88,0],
    [-13.0,26.8,3.0,2.7,0,5,.40,.85,0],[14.6,27.8,3.1,2.6,0,5,.42,.88,0],
    [-8.9,135.2,3.8,4.9,0,9,.57,1.19,0],[8.9,138.0,3.5,5.6,0,8,.61,1.22,0],
    [-12.7,139.8,4.1,6.0,1,3,1.00,1.01,0],[14.4,138.9,5.0,6.0,1,3,.94,1.04,0],
    [-6.2,145.8,3.3,6.0,1,3,.86,1.08,0],
    // The larger gold-backed fish also patrol the clear quayside, not just
    // dark water at the end of the pier. Keep them out of the shallow moat.
    [-11.9,137.2,4.2,4.7,2,1,.83,1.01,-.15],[10.7,137.8,4.1,4.9,2,1,.86,1.08,.21],
    [-8.0,153.3,5.2,8.0,2,2,1.26,1.09,.14],[14.0,149.0,5.4,6.4,2,2,1.40,.97,-.19]
  ];
  const DOCK_REEFS = [
    // Two pockets of differing shapes at each mooring. Positive offset has
    // a wider sandy shelf at M2/M6; pull the nearest shoal into the same view.
    [[-2,-10.5], [3.4,10.2]],
    [[-1.4,-10.1],[1.1,11.3]],
    [[.5,-10.4],[1.3,10.8]],
    [[-.5,-9.8],[1.7,10.8]],
    [[.7,-10.1],[-2.0,11.3]]
  ];
  function create(A, moorings, bottom, blocked) {
    const habitats=[], rocks=[], viable=(x,y,z,r) => !blocked(x,y,z,r) && bottom(x,z) <= y-r;
    function shoal(x,z,rx,rz,species,count,depth,scale,angle) {
      if (!viable(x,-depth,z,.14) && !viable(x, -.32,z,.13)) return;
      const seed=(habitats.length+1)*7573;
      habitats.push({x,z,rx,rz,angle,species,count,depth,scale,seed});
    }
    function deposit(x,z,kind,scale,yaw,moat) {
      const y=bottom(x,z), deep=moat ? y<-.64 && y> -1.1 : y< -1.55 && y> -5.4;
      if(!deep || !clearBerths(moorings,x,z,.32) || blocked(x,y+.14,z,.08) || blocked(x,Math.min(-.24,y+.58*scale),z,.29*scale)) return;
      // Exclude painted shoreline cliffs and any offset whose real bottom rises sharply.
      if ([[.38,0],[-.38,0],[0,.38],[0,-.38]].some(([a,b])=>Math.abs(bottom(x+a,z+b)-y)>.44)) return;
      rocks.push({x,z,kind,scale,yaw,maxHeight:moat ? Math.max(.18,-y-.12) : Math.max(.20,-y-1.22)});
    }
    for(const [u,v,kind,scale,yaw] of MOAT) deposit(...A.W(u,v),kind,scale,yaw,true);
    for(const [u,v,kind,scale,yaw] of HARBOUR) deposit(...A.W(u,v),kind,scale,yaw,false);
    for(const [u,v,rx,rz,sp,n,d,k,a] of HABITATS) shoal(...A.W(u,v),rx,rz,sp,n,d,k,A.THETA+a);
    const farMoorings=moorings.filter(m=>m.id!=='M1');
    for(const [i,m] of farMoorings.entries()) {
      const sockets=DOCK_REEFS[i];
      if(!sockets) continue;
      for(const [side,[f,l]] of sockets.entries()) {
        for(const [j,[df,dl,k]] of [[0,0,1],[1.2,1.2,.63],[-.7,1.8,.52]].entries()) {
          const sign=Math.sign(l);
          deposit(...dockPoint(m,f+df,l+sign*dl),(j+i*2+side)%4,k,m.yaw+.84+i*.71+j*.68,false);
        }
        shoal(...dockPoint(m,f+5.5,l*.89),4.0,5.5,0,side?6:7,.73,1.02,m.yaw);
      }
      shoal(...dockPoint(m,m.b.hz+4,6.6),4.2,6.4,1,3,1.06,1.05,m.yaw);
      shoal(...dockPoint(m,m.b.hz+9,-6.3),6.7,7.0,2,2,1.50,1.0,m.yaw+PI/5);
    }
    return {habitats,rocks};
  }
  const api={create,clearBerths,dockPoint};
  root.SinAbzuAquaticLayout=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
