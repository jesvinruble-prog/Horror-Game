import * as THREE from 'three';

/**
 * Dresses the bare south-east corner of the Sector 5 depot (next to the main breaker) so it reads as a lived-in
 * storage corner: shelving with stock, a pallet/crate stack, oil drums, hazard banding, conduit runs, a first-aid
 * cabinet, a fire extinguisher, a caged work lamp, a stencilled sign and floor grime.
 * Coordinates are written for the east wall (x=+9) and south wall (z=-12) of the room (origin = world 400, 30, 400) and
 * the whole group is mirrored in x, so in the game it fills the SOUTH-WEST corner (the bare corner left of the breaker
 * lever). The lever (x=-1.05 -> world 398.95), fuse box and receptacle stay clear.
 */
export const CORNER_MIRRORED = true;      // built as a south-EAST corner, mirrored onto the south-WEST one (x -> -x)
export const CORNER_BOUNDS = { xMin: 2.0, xMax: 9.0, zMin: -12.0, zMax: -6.5 };   // before mirroring

/** Footprints (centre x/z, size w/d, height) used for collision and for tests. */
export const CORNER_PROPS = [
  { name: 'shelfA', x: 8.62, z: -10.35, w: 0.7, d: 1.9, h: 2.2 },
  { name: 'shelfB', x: 8.62, z: -8.35, w: 0.7, d: 1.9, h: 2.2 },
  { name: 'crateStack1', x: 6.5, z: -11.2, w: 1.1, d: 1.1, h: 2.0 },
  { name: 'crateStack2', x: 5.15, z: -11.35, w: 0.9, d: 0.9, h: 1.0 },
  { name: 'drum1', x: 3.9, z: -11.35, w: 0.62, d: 0.62, h: 0.95 },
  { name: 'drum2', x: 3.15, z: -11.2, w: 0.62, d: 0.62, h: 0.95 },
  { name: 'drum3', x: 7.75, z: -11.4, w: 0.62, d: 0.62, h: 0.95 },
];

const rnd = (() => { let s = 90210; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();

function canvasTex(w, h, draw, repeat, flip = false) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  if (flip) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1; }   // undo the x-mirroring of the group so text reads correctly
  return t;
}

export function buildSector5Corner(roomGroup, colliders = []) {
  const g = new THREE.Group(); g.name = 'Sector5CornerDressing';
  const M = (color, rough = 0.85, metal = 0.1, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  const steel = M(0x59626b, 0.6, 0.7), darkSteel = M(0x2b3036, 0.7, 0.6), wood = M(0x8a6b45, 0.95, 0), woodDark = M(0x5e4630, 0.95, 0);
  const cardboard = [0xa88457, 0x96744a, 0xb59363].map((c) => M(c, 0.98, 0));
  const box = (w, h, d, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = false; m.receiveShadow = true; parent.add(m); return m; };
  const cyl = (rt, rb, h, mat, x, y, z, parent = g, seg = 18) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); m.receiveShadow = true; parent.add(m); return m; };

  // --- hazard band along the base of both walls ---------------------------------------------------------------
  const hazard = canvasTex(256, 64, (c, w, h) => {
    c.fillStyle = '#d9a514'; c.fillRect(0, 0, w, h); c.fillStyle = '#141414';
    for (let x = -h; x < w + h; x += 48) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + 24, h); c.lineTo(x + 24 + h, 0); c.lineTo(x + h, 0); c.fill(); }
  }, [7, 1]);
  const hazMat = new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.8, metalness: 0 });
  box(0.04, 0.28, 5.4, hazMat, 8.97, 0.14, -9.3);           // side wall band
  box(7.0, 0.28, 0.04, hazMat, 5.5, 0.14, -11.97);          // south wall band
  // lower wall: dirty rust / damp wash so the corner is not a flat paint colour
  const grime = canvasTex(256, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, 'rgba(20,16,10,0.55)'); gr.addColorStop(0.5, 'rgba(30,24,16,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(${90 + rnd() * 40},${50 + rnd() * 30},20,${0.05 + rnd() * 0.08})`; c.fillRect(rnd() * w, 0, 2 + rnd() * 5, h * (0.3 + rnd() * 0.7)); }
  });
  const grimeMat = new THREE.MeshBasicMaterial({ map: grime, transparent: true, depthWrite: false, opacity: 0.9 });
  const gE = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.6), grimeMat); gE.position.set(8.96, 1.3, -9.3); gE.rotation.y = -Math.PI / 2; g.add(gE);
  const gS = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 2.6), grimeMat); gS.position.set(5.5, 1.3, -11.96); g.add(gS);

  // --- steel shelving along the east wall ---------------------------------------------------------------------
  const shelf = (cx, cz) => {
    const s = new THREE.Group(); s.position.set(cx, 0, cz); g.add(s);
    const W = 0.62, L = 1.9, H = 2.2;
    for (const dx of [-W / 2 + 0.03, W / 2 - 0.03]) for (const dz of [-L / 2 + 0.03, L / 2 - 0.03]) box(0.05, H, 0.05, steel, dx, H / 2, dz, s);
    for (const y of [0.12, 0.8, 1.45, 2.1]) box(W, 0.04, L, darkSteel, 0, y, 0, s);
    box(0.02, H, L, M(0x20252a, 0.9, 0.3), W / 2 - 0.01, H / 2, 0, s);             // back panel against the wall
    for (const y of [0.14, 0.82, 1.47]) {                                           // stock
      let z = -L / 2 + 0.2;
      while (z < L / 2 - 0.2) {
        const kind = rnd();
        if (kind < 0.5) { const bw = 0.25 + rnd() * 0.18, bh = 0.2 + rnd() * 0.25, bd = 0.22 + rnd() * 0.18; box(bd, bh, bw, cardboard[(rnd() * 3) | 0], -0.04 + rnd() * 0.04, y + 0.02 + bh / 2, z + bw / 2, s).rotation.y = (rnd() - 0.5) * 0.15; z += bw + 0.06; }
        else if (kind < 0.8) { const r = 0.07 + rnd() * 0.03; cyl(r, r, 0.22, M([0x7b2a22, 0x2c4d63, 0x666a3a][(rnd() * 3) | 0], 0.5, 0.4), -0.02, y + 0.13, z + r, s, 12); z += r * 2 + 0.05; }
        else z += 0.22;
      }
    }
    return s;
  };
  shelf(8.62, -10.35); shelf(8.62, -8.35);

  // --- pallets and crates in the corner ---------------------------------------------------------------------
  const pallet = (x, z, w = 1.1) => { for (const dx of [-w / 2 + 0.07, 0, w / 2 - 0.07]) box(0.14, 0.1, w, woodDark, x + dx, 0.05, z); for (let i = 0; i < 5; i++) box(w, 0.025, 0.16, wood, x, 0.113, z - w / 2 + 0.1 + i * (w - 0.2) / 4); };
  pallet(6.5, -11.2); pallet(5.15, -11.35, 0.9);
  const crate = (x, y, z, s, rot = 0) => { const c = box(s, s * 0.9, s, M(0x6e5a3c, 0.95, 0), x, y + s * 0.45, z); c.rotation.y = rot; for (const k of [-1, 1]) { const b = box(s + 0.02, 0.05, 0.05, woodDark, x, y + s * 0.45, z + k * s * 0.3); b.rotation.y = rot; } return c; };
  crate(6.5, 0.125, -11.2, 1.0, 0.02); crate(6.45, 1.03, -11.18, 0.85, -0.08); crate(5.15, 0.125, -11.35, 0.8, 0.12);
  box(0.5, 0.3, 0.4, cardboard[1], 6.5, 1.9, -11.1).rotation.y = 0.4;
  // a tarp half thrown over the small stack
  const tarp = box(0.95, 0.04, 0.95, M(0x2a3b3f, 1, 0), 5.15, 1.03, -11.35); tarp.rotation.set(0.05, 0.3, -0.08);

  // --- oil drums ---------------------------------------------------------------------------------------------
  const drum = (x, z, color) => { const d = cyl(0.29, 0.29, 0.92, M(color, 0.45, 0.6), x, 0.46, z, g, 20); for (const y of [0.2, 0.46, 0.72]) cyl(0.3, 0.3, 0.025, darkSteel, x, y, z, g, 20); cyl(0.2, 0.2, 0.02, darkSteel, x, 0.925, z, g, 16); return d; };
  drum(3.9, -11.35, 0x2f5a78); drum(3.15, -11.2, 0x8e2f24); drum(7.75, -11.4, 0xb88c1b);
  const spill = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), new THREE.MeshBasicMaterial({ color: 0x050506, transparent: true, opacity: 0.55, depthWrite: false }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(3.5, 0.012, -10.2); spill.scale.set(1.2, 0.8, 1); g.add(spill);

  // --- wall fittings -------------------------------------------------------------------------------------------
  // first-aid cabinet (south wall) and extinguisher (east wall)
  const fa = box(0.5, 0.42, 0.14, M(0xe9e9e4, 0.6, 0.1), 3.4, 1.55, -11.9);
  const crossMat = M(0xc21d1d, 0.6, 0, { emissive: 0x300505, emissiveIntensity: 0.4 });
  box(0.24, 0.07, 0.01, crossMat, 3.4, 1.55, -11.82); box(0.07, 0.24, 0.01, crossMat, 3.4, 1.55, -11.82);
  const ext = cyl(0.09, 0.09, 0.45, M(0xb81e1e, 0.4, 0.5), 8.78, 1.15, -6.75, g, 14); cyl(0.03, 0.03, 0.1, darkSteel, 8.78, 1.43, -6.75, g, 8);
  box(0.06, 0.04, 0.2, darkSteel, 8.9, 1.25, -6.75); box(0.01, 0.3, 0.22, M(0xf0f0ea, 0.7, 0), 8.97, 1.6, -6.75);
  // stencilled sign on the south wall
  const sign = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#c9b48b'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1a1a1a'; c.lineWidth = 6; c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = '#1a1a1a'; c.font = 'bold 54px monospace'; c.textAlign = 'center'; c.fillText('SECTOR 05 // DOCK C', w / 2, 62);
    c.font = 'bold 26px monospace'; c.fillText('AUTHORISED PERSONNEL ONLY', w / 2, 102);
    for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(60,40,20,${rnd() * 0.12})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3); }
  }, null, CORNER_MIRRORED);
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.9 })); signMesh.position.set(6.4, 2.65, -11.96); g.add(signMesh);
  const warn = canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = '#e0b21a'; c.beginPath(); c.moveTo(w / 2, 8); c.lineTo(w - 8, h - 12); c.lineTo(8, h - 12); c.closePath(); c.fill();
    c.strokeStyle = '#111'; c.lineWidth = 7; c.stroke(); c.fillStyle = '#111'; c.font = 'bold 64px sans-serif'; c.textAlign = 'center'; c.fillText('!', w / 2, h - 28);
  }, null, CORNER_MIRRORED);
  const warnMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshStandardMaterial({ map: warn, roughness: 0.8, transparent: true })); warnMesh.position.set(8.96, 1.75, -7.2); warnMesh.rotation.y = -Math.PI / 2; g.add(warnMesh);

  // --- conduit and cable runs ------------------------------------------------------------------------------------
  const pipeMat = M(0x6a737c, 0.5, 0.7), cableMat = M(0x101215, 0.9, 0.1);
  const eastPipe = cyl(0.045, 0.045, 6.0, pipeMat, 8.85, 3.0, -9.0, g, 10); eastPipe.rotation.x = Math.PI / 2;
  const eastPipe2 = cyl(0.03, 0.03, 6.0, cableMat, 8.85, 3.14, -9.0, g, 8); eastPipe2.rotation.x = Math.PI / 2;
  const southPipe = cyl(0.045, 0.045, 6.0, pipeMat, 6.0, 3.0, -11.85, g, 10); southPipe.rotation.z = Math.PI / 2;
  cyl(0.06, 0.06, 0.12, pipeMat, 8.85, 3.0, -11.85, g, 10);
  for (const z of [-11.5, -9.5, -7.5]) box(0.06, 0.18, 0.04, darkSteel, 8.92, 3.04, z);
  for (const x of [3.5, 5.2, 6.9, 8.3]) box(0.04, 0.18, 0.06, darkSteel, x, 3.04, -11.92);
  const jb = box(0.34, 0.4, 0.14, M(0x3d4a45, 0.6, 0.5), 5.0, 2.4, -11.9);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a1a })); led.position.set(5.12, 2.52, -11.82); g.add(led);

  // --- caged work lamp on a wall arm ---------------------------------------------------------------------------
  box(0.04, 0.04, 0.5, darkSteel, 8.4, 3.55, -11.7); box(0.04, 0.04, 0.3, darkSteel, 8.4, 3.4, -11.85);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe2a8 })); bulb.position.set(8.4, 3.38, -11.45); g.add(bulb);
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.26, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x15171a, wireframe: true })); cage.position.copy(bulb.position); g.add(cage);
  const lamp = new THREE.PointLight(0xffd7a0, 5.5, 11, 2); lamp.position.set(8.2, 3.3, -11.0); lamp.castShadow = false; g.add(lamp);
  const spillLight = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), new THREE.MeshBasicMaterial({ color: 0xffc66e, transparent: true, opacity: 0.07, depthWrite: false }));
  spillLight.rotation.x = -Math.PI / 2; spillLight.position.set(7.6, 0.02, -10.2); g.add(spillLight);

  // --- floor grate + scuffs ----------------------------------------------------------------------------------------
  box(0.9, 0.012, 0.9, darkSteel, 5.4, 0.008, -8.8);
  for (let i = 0; i < 7; i++) box(0.9, 0.016, 0.02, M(0x0a0b0c), 5.4, 0.012, -9.2 + i * 0.13);

  // --- collision ---------------------------------------------------------------------------------------------------
  for (const p of CORNER_PROPS) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), new THREE.MeshBasicMaterial({ visible: false }));
    c.position.set(p.x, p.h / 2, p.z); c.name = `CornerCollider_${p.name}`; g.add(c); colliders.push(c);
  }
  if (CORNER_MIRRORED) g.scale.x = -1;
  roomGroup.add(g);
  g.updateMatrixWorld(true);
  return g;
}
