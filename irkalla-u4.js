/* Kurnugi — the authored ruins collection arranged on the existing U4 approach. */
(function (root) {
  'use strict';
  const MODEL = 'assets/اثاث ارض اللاعودة.glb';
  const GROUND = 'assets/خامات ارضية اللاعودة.JPG';
  const RELIEFS = 'assets/نقوش ارض اللاعودة.JPG';
  const HEADING = Math.atan2(44, 60), S = Math.sin(HEADING), C = Math.cos(HEADING);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const q = clamp((x - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
  const point = (a, u, v) => [a[0] - C * u + S * v, a[2] + S * u + C * v];
  const local = (a, x, z) => [-C * (x - a[0]) + S * (z - a[2]), S * (x - a[0]) + C * (z - a[2])];
  function within(a, x, z, pad = 0) {
    const [u, v] = local(a, x, z);
    return Math.abs(u) < 51 + pad && v > -62 - pad && v < 58 + pad;
  }

  // Local u faces screen-right from the road. Each group is placed independently in the composition.
  // [asset, u, v, scale (or x/y/z), turn, embed, collision footprint]
  const LAYOUT = [
    ['Processional_Temple_Gate', 0, 24.2, [3.18, 3.04, 2.25], 0, 0],
    ['Ruined_Stairway', 0, 13.7, [2.52, 1.58, 8.5], 0, .06],
    ['Lamassu_Fortified_Wall', -27.3, 12.4, [2.87, 3.35, 2.65], .22, .28, [8.2, 1.55]],
    ['Ruined_Double_Arch_Wall', -27.5, 31, [3.52, 4.9, 3], -.12, .24, [11, 1.45]],
    ['Ruined_Double_Arch_Wall', 26, 31.4, [3.64, 4.7, 3.2], .13, .34, [11.1, 1.53]],
    ['Ruined_Double_Arch_Wall', 44, 34.7, [2.55, 3.28, 3], -.31, .35, [7.6, 1.37]],
    ['Ruined_Double_Arch_Wall', -41.4, 45, [3.4, 3.8, 3], .24, .35, [10.8, 1.5]],
    ['Ruined_Double_Arch_Wall', 35, 49, [4.8, 3.95, 3], -.22, .35, [15.4, 1.5]],
    ['Ruined_Rectangular_Portal', -11.7, -5.9, 2.2, .14, .12],
    ['Four_Bay_Colonnade', 18.9, 6.2, [3.37, 3.27, 2.4], -.66, .13],
    ['Inscribed_Royal_Stela', 19.7, -14.7, 2.05, -.21, .17, [.97, .29]],
    ['Inscribed_Royal_Stela', -8.2, -25.3, 1.02, .18, .34, [.56, .27]],
    ['Ruined_Double_Arch_Wall', 14.8, -25.8, 1.04, -.24, .20, [3.12, .43]],
    ['Column_Tall_Capital', 9.8, -5.7, 1.75, .19, .15, [.53, .53]],
    ['Column_Small_Capital', 6.9, -1.8, 1.74, -.32, .14, [.48, .48]],
    ['Column_Broken_Medium', 7.3, -6.9, 1.36, -.12, .20, [.48, .48]],
    ['Column_Broken_Stump', 13.5, -10.2, 1.35, .31, .17, [.47, .47]],
    ['Column_Broken_Tall', -12.3, 2.3, 1.75, .26, .18, [.54, .54]],
    ['Column_Broken_Medium', -17.2, 5.7, 1.35, .38, .23, [.41, .42]],
    ['Column_Broken_Stump', -4.9, 2.1, 1.15, .4, .29, [.49, .49]],
    ['Dead_Gnarled_Tree', -8.9, -31.5, 2.88, -.23, .24, [.63, .68]],
    ['Fallen_Royal_Head', -6.6, -32.9, [1.31, 1.36, 1.42], .32, 1.19, [1.62, .59]],
    ['Carved_Stone_Trough', -6, -39.1, 1.10, -.32, .39, [1.93, .49]],
    ['Relief_Drum_Pedestal', 4.8, -37.4, 1.31, .09, .12, [1.19, 1.19]],
    ['Brazier_With_Fire', 6.7, -30.7, 1.10, .08, .12, [.68, .68]],
    ['Brazier_Unlit', 8.6, -29.3, 1.22, -.24, .13, [.76, .76]],
    ['Tattered_Sun_Banner', 16.6, -16.4, 1.81, .20, .12, [.29, .29]],
    ['Brazier_With_Fire', -2.4, 19.5, .63, -.33, -3.34, [.39, .39]],
    ['Brazier_With_Fire', 2.2, 19.5, .61, .51, -3.34, [.39, .39]],
    ['Fallen_Masonry_Rubble', -12.4, -11.3, 1.39, -.37, .46, [2.6, .62]],
    ['Fallen_Masonry_Rubble', 12, -32.1, 1.51, .26, .43, [2.65, .73]],
    ['Fallen_Masonry_Rubble', 6.1, -11.4, .92, -.49, .33],
    ['Fallen_Masonry_Rubble', -19.7, 1.5, 1.72, .18, .55],
    ['Fallen_Masonry_Rubble', 14.5, 12.3, 1.86, -.42, .48],
    ['Fallen_Masonry_Rubble', -10.5, 17.3, 1.36, .29, .42],
    ['Fallen_Masonry_Rubble', -4.2, -35.3, .65, -.22, .22],
    ['Fallen_Masonry_Rubble', 6.1, -43.1, .92, .40, .27],
    ['Fallen_Masonry_Rubble', 6.9, -22.2, 1.08, .26, .34],
    ['Boulder_Low', -4.5, -27.6, .77, .32, .31],
    ['Boulder_Upright', -8.2, -34.5, 1.31, -.05, .55, [.85, .59]],
    ['Boulder_Low', -3.95, -30.1, 1.2, .70, .48, [.94, .36]],
    ['Boulder_Upright', 10.7, -39.6, 1.85, -.29, .56, [1.51, .78]],
    ['Boulder_Low', 7.6, -42.7, 1.13, .55, .32, [1.00, .39]],
    ['Boulder_Upright', 18.9, -19.1, 1.66, -.49, .46, [1.28, .72]],
    ['Boulder_Low', -13.4, -33.8, 1.45, .43, .49],
    ['Dry_Reeds_Tall', -6.6, -42.2, .86, -.47, .18],
    ['Dry_Reeds_Tall', 8, -39.3, .91, .29, .14],
    ['Dry_Reeds_Tall', -9.9, -34.8, 1.06, -.26, .17],
    ['Dry_Reeds_Tall', 11.0, -34.3, .72, .45, .14],
    ['Dry_Grass_Clump', -3.7, -38.4, .60, .14, .11],
    ['Dry_Grass_Clump', 3.9, -41.4, .61, -.61, .12],
    ['Dry_Grass_Clump', 4.3, -28.0, .72, .42, .14],
    ['Dry_Grass_Clump', -5.5, -23.2, .68, -.33, .16],
    ['Dry_Thorn_Bush', 12.8, -20.4, .84, .35, .18],
    ['Dry_Thorn_Bush', -13.9, -13.7, .69, -.45, .16]
  ];

  // Remnants of the processional quarter, terrace walls, and the outer workshops.
  // The openings between these groups follow the existing routes.
  const OUTSKIRTS = [
    ['Column_Broken_Stump', -23, -105, 1.34, .36, .23, [.50,.50]],
    ['Fallen_Masonry_Rubble', -28, -100, 1.53, -.45, .38, [2.75,.72]],
    ['Ruined_Double_Arch_Wall', -35, -97, [1.68,1.42,1.62], .35, .54, [5.2,.72]],
    ['Fallen_Masonry_Rubble', 28, -63, 1.29, -.49, .38, [2.15,.64]],
    ['Ruined_Rectangular_Portal', -41, -77, 2.12, .39, .16, [2.95,.58]],
    ['Column_Broken_Tall', -47, -74, 1.7, -.21, .28, [.55,.55]],
    ['Column_Broken_Stump', -35, -81, 1.27, .31, .21, [.44,.44]],
    ['Fallen_Masonry_Rubble', -49, -80, 1.58, .52, .32],
    ['Dry_Reeds_Tall', -42, -85, .96, -.25, .20],
    ['Ruined_Double_Arch_Wall', -65, -86, [2.15,1.68,1.9], .36, .51, [6.7,.85]],
    ['Fallen_Masonry_Rubble', -61, -70, 1.27, .16, .30],
    ['Boulder_Low', -77, -81, 1.7, -.45, .48, [1.34,.81]],
    ['Carved_Stone_Trough', -44, -111, 1.6, .63, .55, [2.7,.63]],
    ['Dry_Thorn_Bush', -49, -115, .91, -.3, .30],
    ['Four_Bay_Colonnade', 41, -65, [2.28,1.5,1.6], -.67, .57, [5.1,.62]],
    ['Column_Broken_Medium', 45, -59, 1.44, -.19, .36, [.45,.45]],
    ['Fallen_Masonry_Rubble', 55, -57, 1.41, -.51, .39],
    ['Dry_Grass_Clump', 42, -71, 1.2, .51, .20],
    ['Ruined_Double_Arch_Wall', 80, -59, [2.68,1.92,2], -.34, .67, [8.3,.88]],
    ['Column_Broken_Stump', 74, -66, 1.42, -.49, .18, [.49,.49]],
    ['Fallen_Masonry_Rubble', 88, -62, 2.2, -.29, .69, [4.1,.72]],
    ['Dry_Reeds_Tall', 67, -71, .93, -.13, .26],
    ['Ruined_Double_Arch_Wall', -63, 17, [2.44,2.07,2], .47, .51, [7.5,.9]],
    ['Column_Broken_Tall', -53, 16, 1.76, .31, .23, [.55,.55]],
    ['Fallen_Masonry_Rubble', -59, 11, 1.55, .34, .47],
    ['Dry_Grass_Clump', -62, 8, 1.15, -.21, .13],
    ['Ruined_Double_Arch_Wall', -87, 32, [3.05,2.55,2.24], .53, .74, [9.3,1.02]],
    ['Fallen_Masonry_Rubble', -96, 40, 1.9, .37, .64],
    ['Four_Bay_Colonnade', -68, 57, [2.8,1.74,2], .22, .51, [6.2,.83]],
    ['Column_Broken_Medium', -69, 50, 1.5, -.2, .24, [.52,.52]],
    ['Ruined_Double_Arch_Wall', 61, 50, [2.66,2.3,2.1], -.33, .55, [8.1,.95]],
    ['Ruined_Double_Arch_Wall', 84, 58, [2.38,1.8,1.9], -.49, .72, [7.3,.85]],
    ['Column_Broken_Tall', 65, 42, 1.42, .23, .23, [.58,.58]],
    ['Fallen_Masonry_Rubble', 73, 47, 1.52, -.52, .45],
    ['Dry_Reeds_Tall', 76, 51, .95, .25, .24],
    ['Ruined_Double_Arch_Wall', 107, 84, [2.55,2.16,2.4], -.35, .8, [8,1.05]],
    ['Fallen_Masonry_Rubble', 105, 77, 1.68, -.41, .45]
  ];
  // Low, overlapping scan faces divide the terraces and rim the far basin.
  // [shared U2 scan, u, v, dimensions, yaw offset, embed]
  const ESCARPMENTS = [
    ['namaqualand_cliff_02', -103, 39, [37,12,19], .46, 2.6],
    ['rock_face_01', -110, 57, [29,14,21], .06, 2.6],
    ['mountainside', -118, 42, [33,18,24], .28, 3.7],
    ['namaqualand_cliff_02', -81, 76, [36,13,22], .16, 2.8],
    ['mountainside', -65, 95, [31,16,23], .30, 3.0],
    ['rock_face_01', -41, 99, [32,10,18], .41, 2.0],
    ['rock_face_01', -75, 92, [26,13,21], .43, 3.6],
    ['namaqualand_cliff_02', 94, 85, [43,13,24], -.05, 2.5],
    ['rock_face_01', 119, 96, [43,16,27], -.36, 3.1],
    ['mountainside', 138, 109, [38,21,30], -.45, 3.5],
    ['namaqualand_cliff_02', 116, 139, [54,15,27], -.13, 3.0],
    ['rock_face_01', 136, 144, [39,18,28], -.30, 3.6],
    ['mountainside', 96, 159, [43,17,26], -.04, 3.4],
    ['namaqualand_cliff_02', 68, 179, [50,16,29], .08, 3.3],
    ['rock_face_01', 37, 191, [51,17,29], -.22, 3.3],
    ['mountainside', 12, 205, [36,19,28], .31, 3.4],
    ['namaqualand_cliff_02', -20, 185, [39,14,27], .25, 3.0],
    ['mountainside', -33, 204, [34,21,27], -.16, 3.9],
    ['rock_face_01', -63, 191, [45,16,26], .04, 3.0],
    ['rock_face_01', -88, 178, [41,15,23], .23, 2.8],
    ['namaqualand_cliff_02', -114, 158, [47,14,26], -.22, 3.2]
  ];
  // Broad banks tuck the scan backs into the ground. The low aprons continue
  // past the walls as walkable ground between the existing processional ways.
  const BANKS = [
    [-54,-82,31,22,2.3], [-76,-111,29,25,-1.4], [58,-62,43,23,2.1], [101,-47,32,27,-1.4],
    [-83,33,44,36,3.1], [-127,48,35,39,10.4], [-82,100,42,37,8.0], [-38,113,34,27,4.4],
    [73,61,47,30,2.8], [131,103,47,43,9.3], [148,139,39,43,11.2], [109,158,49,30,7.5],
    [-115,177,36,37,9.4], [-61,210,48,35,8.1], [-13,211,41,39,8.8], [43,213,48,38,10.3],
    [78,192,38,36,4.6]
  ];

  function backdrop(a,x,z,pad = 0) {
    const [u,v] = local(a,x,z);
    return Math.abs(u) < 178 + pad && v > 44 - pad && v < 286 + pad;
  }
  function surrounds(u,v,pad = 0) {
    return Math.abs(u) < 166 + pad && v > -128 - pad && v < 229 + pad;
  }
  function exclusion(a,x,z,pad = 0) {
    const [u,v] = local(a,x,z);
    return surrounds(u,v,pad) || backdrop(a,x,z,pad);
  }
  function lightWeight(a,x,z) {
    const [u,v] = local(a,x,z);
    return (1-smooth(108,169,Math.abs(u))) * smooth(-146,-90,v) * (1-smooth(108,193,v));
  }

  function routeClearance(a,I) {
    const segments = I.PATHS.filter(({ id }) => id.startsWith('U4-') || id === 'U5-a').flatMap(({ pts }) => {
      const route = pts.map(([x,z,,width])=>[...local(a,x,z),width]);
      return route.slice(1).map(([u,v,w],i)=>{
        const [u0,v0,w0] = route[i];
        const du = u-u0, dv = v-v0;
        return { u0,v0,w0,du,dv,dw:w-w0,length2:du*du+dv*dv };
      });
    });
    return (u,v) => {
      let distance = Infinity;
      for (const { u0,v0,w0,du,dv,dw,length2 } of segments) {
        const t = clamp(((u-u0)*du+(v-v0)*dv)/length2,0,1);
        distance = Math.min(distance, Math.hypot(u-u0-du*t,v-v0-dv*t)-w0-dw*t);
      }
      return distance;
    };
  }
  const id = 'U4', YAW = HEADING + Math.PI;
  const UP = 3.45;
  // Match the original stair and keep its side routes at grade. The shallow terrace behind the façade also
  // lets players exit the central portal, independently of the original road to the Seven Gates.
  function terrain(a, grid, I) {
    const { nx, nz, h } = grid, { minX, cell } = I.WORLD;
    const clearance = routeClearance(a,I);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = minX + i * cell, z = -j * cell;
      if (Math.abs(x - a[0]) > 295 || Math.abs(z - a[2]) > 296) continue;
      const [u, v] = local(a, x, z);
      if (!surrounds(u,v,12)) continue;
      const k = j * nx + i;
      const w = (1 - smooth(37, 56, Math.abs(u))) * smooth(-64, -42, v) * (1 - smooth(51, 70, v));
      const plaza = a[1] - .40 * (1 - smooth(-42, 0, v));
      const terrace = UP * smooth(16.6, 20.1, v) * (1 - smooth(29, 43, v)) * (1 - smooth(17.5, 29, Math.abs(u)));
      h[k] += w * (plaza + terrace - h[k]);
      if (w > .995) continue;
      const roadside = smooth(4,22,clearance(u,v));
      if (roadside < .001) continue;
      // Cut the untextured legacy peaks into a bench behind the dressed faces.
      // The 4 m grid keeps these pockets and their camera floor in agreement.
      const rim = Math.max(smooth(72,111,Math.abs(u)),smooth(65,111,v))*smooth(-117,-82,v);
      const bench = a[1] + 7 - 3*Math.max(smooth(190,227,v),smooth(145,173,Math.abs(u)));
      h[k] += (Math.min(h[k],bench)-h[k])*rim*roadside;
      let lift = 0, cut = 0;
      for (const [bu,bv,ru,rv,rise] of BANKS) {
        const r = ((u-bu)/ru)**2 + ((v-bv)/rv)**2;
        if (r >= 1) continue;
        const y = rise * (1-r)**2;
        lift = Math.max(lift,y);
        cut = Math.min(cut,y);
      }
      const edge = (1-smooth(33,56,Math.abs(u))) * smooth(-70,-48,v) * (1-smooth(49,73,v));
      h[k] += (lift+cut) * roadside * (1-edge);
    }
  }

  const stoneShader = `
    varying vec3 u4StonePoint;
    uniform sampler2D u4Reliefs;
    vec3 u4WallTile(vec2 p, vec2 cell) {
      return texture2D(u4Reliefs, (cell + .07 + fract(p) * .86) / vec2(4.,3.)).rgb;
    }
  `;
  function wallMaterial(m, atlas) {
    m.onBeforeCompile = shader => {
      shader.uniforms.u4Reliefs = { value: atlas };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 u4StonePoint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nu4StonePoint=position;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + stoneShader)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 u4Abs = abs(normalize(cross(dFdx(u4StonePoint), dFdy(u4StonePoint))));
          vec2 u4Projection = (u4Abs.y > max(u4Abs.x,u4Abs.z) ? u4StonePoint.xz :
            u4Abs.x > u4Abs.z ? u4StonePoint.zy : u4StonePoint.xy) * 2.4;
          vec3 u4Masonry = u4WallTile(u4Projection, vec2(1.,1.));
          diffuseColor.rgb *= mix(vec3(1.), clamp(u4Masonry * 3.8, .48, 1.46), .63);`);
    };
    m.customProgramCacheKey = () => 'u4-reliefs-v1';
  }

  function disposeImported(scene) {
    const materials = new Set(), geometry = new Set(), textures = new Set();
    scene.traverse(o => {
      if (o.geometry) geometry.add(o.geometry);
      if (o.material) for (const m of [o.material].flat()) materials.add(m);
    });
    for (const m of materials) {
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
      m.dispose();
    }
    for (const g of geometry) g.dispose();
    for (const t of textures) t.dispose();
  }

  function create(T, ctx) {
    const I = root.SinIrkalla, a = I.ANCHOR.U4, group = new T.Group();
    group.name = 'U4_ReturnlessLand_Authored';
    const clearance = routeClearance(a,I);
    const layout = LAYOUT.concat(OUTSKIRTS.filter(([,u,v,, , ,shape]) =>
      clearance(u,v) > (shape ? Math.hypot(...shape) : 3) + 1));
    const rocks = ESCARPMENTS.filter(([,u,v,[w,,d]]) => clearance(u,v) > Math.hypot(w,d)*.5 + 2);
    const assets = root.SinIrkallaAssets;
    const state = { phase: 'idle', placements: layout.length, rocks: rocks.length, triangles: 0, draws: 0, rockLOD: [], error: null };
    const url = src => root.__sinAsset ? root.__sinAsset(src) : src;
    const lightDirection = [S, C];
    const samples = [], flames = new Map(), rockBatches = [], ruinBatches = [], held = [];
    const scanNames = [...new Set(rocks.map(([name])=>name))];
    const eye = new T.Vector3();
    let scene = null, pending = null, textures = [], active = false, disposed = false, clock = 0;
    let focusX = a[0], focusZ = a[2], scanClock = 0;
    const floor = (x,z) => I.sampleGrid(ctx.grid,x,z);
    const base = (name, x, z, embed) => name === 'Processional_Temple_Gate' ? a[1] + UP - .04 : floor(x,z) - embed;
    const boxes = [];
    function solid(u,v,hx,hz,y,h,yaw) {
      const [cx,cz] = point(a,u,v);
      boxes.push({ cx, cz, hx, hz, y0:y-.15, y1:y+h, yaw, c:Math.cos(yaw), s:Math.sin(yaw), tag:'u4-authored' });
    }
    for (const [name,u,v,scale,turn,embed,shape] of layout) {
      if (!shape) continue;
      const [x,z] = point(a,u,v), y = base(name,x,z,embed);
      if (name === 'Ruined_Rectangular_Portal' || name === 'Four_Bay_Colonnade') {
        const piers = name === 'Ruined_Rectangular_Portal' ? [-.76,.76] : [-.88,-.30,.30,.88];
        for (const offset of piers) {
          const span = offset*shape[0];
          solid(u+Math.cos(turn)*span,v+Math.sin(turn)*span,.48,shape[1],y,5.9,YAW+turn);
        }
        continue;
      }
      solid(u,v,...shape,y, Math.max(.62, (Array.isArray(scale) ? scale[1] : scale) * 2.1-embed),YAW+turn);
    }
    // The portal colliders leave the actual openings free. There are no visible collision proxies.
    solid(-10.3,-5.7,.66,.51, a[1],6,YAW+.14);
    solid(-13.1,-6.1,.66,.51, a[1],6,YAW+.14);
    solid(-10.7,24.2,6.5,1.87,a[1]+2.1,15,YAW);
    solid(10.7,24.2,6.5,1.87,a[1]+2.1,15,YAW);
    // The four retained colonnade bases, never the open arcade bays.
    for (const x of [-5.1,-1.7,1.7,5.1]) {
      const u=18.9+x*Math.cos(-.66), v=6.2+x*Math.sin(-.66);
      solid(u,v,.46,.46,a[1]-.5,7,YAW-.66);
    }
    const rockSeats = rocks.map(([name,u,v,[w,h,d],turn,embed]) => {
      const [x,z] = point(a,u,v), yaw = Math.atan2(a[0]-x,a[2]-z)+turn;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const frontX = x+fx*d*.34, frontZ = z+fz*d*.34, side = w*.36;
      const y = Math.min(floor(x,z),floor(frontX,frontZ),
        floor(frontX+fz*side,frontZ-fx*side), floor(frontX-fz*side,frontZ+fx*side))-embed;
      solid(u,v,w*.37,d*.32,y,h,yaw);
      return { name,x,y,z,yaw,size:[w,h,d] };
    });

    function clear() {
      ctx.material().userData.setU4Ground?.(null);
      group.removeFromParent();
      for (const o of group.children) if (o.isInstancedMesh) o.dispose();
      group.clear();
      if (scene) disposeImported(scene);
      for (const t of textures) t.dispose();
      for (const key of held.splice(0)) assets.release(key);
      rockBatches.length = 0;
      ruinBatches.length = 0;
      scene = null; textures = []; flames.clear(); samples.length = 0;
    }
    async function load() {
      state.phase = 'loading';
      state.error = null;
      const renderer = ctx.renderer(), loader = await assets.gltfLoader(T, renderer);
      if (disposed) return;
      const image = new T.TextureLoader();
      const hold = (key,promise) => { held.push(key); return promise; };
      const results = await Promise.allSettled([
        loader.loadAsync(url(MODEL)), image.loadAsync(url(GROUND)), image.loadAsync(url(RELIEFS)),
        hold('terrain-layers',assets.terrainLayers(T,renderer)),
        ...scanNames.map(name=>hold('kit:'+name,assets.kit(T,renderer,name)))
      ]);
      const [model,ground,reliefs,layers,...kits] = results;
      scene = model.value?.scene || null;
      textures = [ground.value, reliefs.value].filter(Boolean);
      if (disposed || !active) { clear(); if (!disposed) state.phase = 'idle'; return; }
      const failure = results.find(r=>r.status === 'rejected');
      if (failure) throw failure.reason;
      for (const t of textures) { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; }
      scene.updateMatrixWorld(true);
      const matrix = new T.Matrix4(), rotation = new T.Quaternion(), height = new T.Vector3(), sizing = new T.Vector3();
      const groups = new Map();
      for (const [i,[name,u,v,scale,turn,embed]] of layout.entries()) {
        const template = scene.getObjectByName(name);
        if (!template) throw Error('Missing U4 asset: ' + name);
        if (!groups.has(template)) groups.set(template,[]);
        const [x,z] = point(a,u,v), y = base(name,x,z,embed);
        height.set(x,y,z);
        rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP,YAW+turn);
        if (Array.isArray(scale)) sizing.fromArray(scale);
        else sizing.setScalar(scale);
        const transform = new T.Matrix4().compose(height,rotation,sizing);
        const range = i < LAYOUT.length ? Infinity : name.startsWith('Dry_') ? 69 :
          /Rubble|Column|Boulder|Trough/.test(name) ? 142 : 275;
        groups.get(template).push({x,z,range,transform});
      }
      state.triangles = state.draws = 0;
      for (const [template, placements] of groups) {
        matrix.copy(template.matrixWorld).invert();
        template.traverse(mesh => {
          if (!mesh.isMesh) return;
          const relative = matrix.clone().multiply(mesh.matrixWorld);
          const mats = [mesh.material].flat();
          for (const m of mats) {
            if (m.name === 'Weathered_Sandstone' && !m.userData.u4) { wallMaterial(m,reliefs.value); m.userData.u4 = true; }
            if (m.name.startsWith('Fire_Emissive')) flames.set(m, m.emissiveIntensity);
          }
          const item = new T.InstancedMesh(mesh.geometry, mesh.material, placements.length);
          item.name = 'U4_' + template.name;
          placements.forEach(({transform},i)=>item.setMatrixAt(i,transform.clone().multiply(relative)));
          if (placements.some(({range})=>range!==Infinity)) {
            item.instanceMatrix.setUsage(T.DynamicDrawUsage);
            ruinBatches.push({item,relative,placements,visible:null});
          }
          item.computeBoundingSphere();
          item.receiveShadow = true;
          item.castShadow = /Lamassu|Temple|Tree|Column_Tall|Stela/.test(template.name);
          item.userData.noReflect = true;
          group.add(item);
          state.draws += mats.length;
          state.triangles += (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * placements.length;
          if (template.name === 'Ruined_Stairway') samples.push(item);
        });
      }
      for (const { value:kit } of kits) {
        const { name,levels,meta } = kit, [,low,coarse,horizon] = levels;
        // A scanned bank is always at least 50 m from the core. Reuse the kit's
        // three coarse meshes and shared compressed material, without a new shadow pass.
        const placements = rockSeats.filter(seat=>seat.name===name).map(({x,y,z,yaw,size})=>{
          height.set(x,y,z);
          sizing.set(...size.map((n,i)=>n/meta.size[i]));
          rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP,yaw-Math.atan2(...meta.front));
          return { x,z, level:-1, transform:new T.Matrix4().compose(height,rotation,sizing) };
        });
        const variant = [low,coarse,horizon].map(({geometry,material,matrix},i)=>{
          const batch = new T.InstancedMesh(geometry,material,placements.length);
          batch.name = 'U4_Escarpment_' + name + '_LOD' + (i+1);
          batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
          for (let j=0;j<placements.length;j++) batch.setColorAt(j,rockTint);
          batch.userData.noReflect = true;
          batch.receiveShadow = true;
          batch.count = 0;
          group.add(batch);
          return { batch,matrix };
        });
        rockBatches.push({ placements,variant });
      }
      updateOutskirts(focusX,focusZ);
      ctx.material().userData.setU4Ground?.({ map:ground.value, origin:a, direction:lightDirection, layers:layers.value });
      group.updateMatrixWorld(true);
      stair = [];
      for (let i=0;i<=140;i++) {
        const [px,pz] = point(a,0,6+i*.11);
        stair.push(stairHeight(px,pz));
      }
      ctx.root.add(group);
      group.updateMatrixWorld(true);
      state.phase = 'ready';
    }

    const scanTransform = new T.Matrix4(), rockTint = new T.Color().setRGB(.81,.70,.59);
    function updateOutskirts(x,z) {
      for (const b of ruinBatches) {
        const visible = b.placements.map((p,i)=>Math.hypot(x-p.x,z-p.z)<p.range+(b.visible?.[i] ? 10 : 0));
        if (b.visible && visible.every((shown,i)=>shown===b.visible[i])) continue;
        b.visible = visible;
        b.item.count = 0;
        for (let i=0;i<b.placements.length;i++) {
          if (visible[i]) b.item.setMatrixAt(b.item.count++,scanTransform.copy(b.placements[i].transform).multiply(b.relative));
        }
        b.item.visible = b.item.count > 0;
        if (!b.item.visible) continue;
        b.item.instanceMatrix.needsUpdate = true;
        b.item.computeBoundingSphere();
      }
      const counts = [0,0,0];
      for (const { placements,variant } of rockBatches) {
        let changed = false;
        for (const p of placements) {
          const distance = Math.hypot(p.x-x,p.z-z);
          const next = distance < (p.level===0 ? 92 : 80) ? 0 : distance < (p.level===2 ? 159 : 177) ? 1 : 2;
          changed ||= next !== p.level;
          p.level = next;
          counts[next]++;
        }
        if (!changed) continue;
        for (const {batch} of variant) batch.count = 0;
        for (const p of placements) {
          const {batch,matrix} = variant[p.level];
          batch.setMatrixAt(batch.count++,scanTransform.copy(p.transform).multiply(matrix));
        }
        for (const {batch} of variant) {
          batch.visible = batch.count > 0;
          if (!batch.visible) continue;
          batch.instanceMatrix.needsUpdate = true;
          batch.computeBoundingSphere();
        }
      }
      state.rockLOD = counts;
    }

    let ray, origin, down, stair = null;
    function stairHeight(x,z) {
      if (!samples.length) return null;
      const [u,v] = local(a,x,z);
      if (Math.abs(u) > 5.82 || v < 6.0 || v > 21.45) return null;
      if (!ray) { ray = new T.Raycaster(); origin = new T.Vector3(); down = new T.Vector3(0,-1,0); }
      origin.set(x,a[1]+6,z);
      ray.set(origin,down);
      const hit = ray.intersectObjects(samples,false)[0];
      return hit ? hit.point.y : null;
    }
    // Bake exact tread heights when the model becomes resident. Ground and stairs then use the same local floor.
    function floorAt(x,z) {
      if (!samples.length) return null;
      const [u,v] = local(a,x,z);
      if (!stair || Math.abs(u) > 5.82 || v < 6 || v > 21.4) return null;
      return stair[Math.round((v-6)/.11)];
    }

    return { id, state, boxes, floorAt, viewDirection:lightDirection,
      lightWeight: (x,z) => lightWeight(a,x,z),
      update(x,z) {
        focusX = x; focusZ = z;
        const d = Math.hypot(x-a[0],z-a[2]);
        if (d < 280) {
          active = true;
          if (!pending && state.phase === 'idle') pending = load().catch(e=>{
            clear(); if (!disposed) { state.error = String(e); state.phase = 'failed'; console.error('[U4]',e); }
          }).finally(()=>{ pending = null; });
        } else if (d > 335 && active) {
          active = false;
          if (!pending) { clear(); stair = null; state.phase = 'idle'; }
        }
      },
      frame(dt,camera) {
        if (state.phase !== 'ready') return;
        clock += dt;
        for (const [m,n] of flames) m.emissiveIntensity = n * (.87 + .06*Math.sin(clock*7.1) + .035*Math.sin(clock*11.3));
        scanClock += dt;
        if (camera && scanClock >= .24) {
          scanClock = 0;
          ctx.root.worldToLocal(camera.getWorldPosition(eye));
          updateOutskirts(eye.x,eye.z);
        }
      },
      ready() { return pending || Promise.resolve(); },
      dispose() { disposed = true; active = false; clear(); state.phase = 'disposed'; }
    };
  }
  root.SinIrkallaU4 = { id, point, local, within, exclusion, lightWeight, terrain, create, heading:HEADING };
  if (typeof module === 'object') module.exports = root.SinIrkallaU4;
})(typeof window === 'undefined' ? globalThis : window);
