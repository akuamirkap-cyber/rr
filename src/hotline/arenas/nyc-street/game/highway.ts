import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DETAIL_ORDER, mergeParts, ROAD_HALF, ROAD_W, type City, type CityMaterials, type DetailMat, type Part, type StreetTreeAsset,
} from './city';
import { makeRng } from './cityTextures';
import {
  block, chrysler, empireState, GROUND_Y, oneWtc, put, setbackTower, statueOfLiberty, suspensionBridge, uvBox, type MatIndex,
} from './highwayParts';
import { DAY_CONFIG, type TimeOfDay } from './lighting';
import { trafficBody, type CivilianCar, type CivilianFleet } from './trafficModel';

/**
 * "New York Expressway" scenery.
 *
 * An elevated six-lane expressway (the same lanes, walls and traffic rules as the
 * Manhattan avenue) with concrete median barriers and steel guardrails. Left of
 * the road the Manhattan skyline rises out of brick blocks, with Empire State,
 * Chrysler and One WTC. Right of the road a park embankment drops to the East
 * River, with the Statue of Liberty and a suspension bridge on the horizon.
 * The sky is the CC0 Poly Haven golden-hour HDRI loaded by lighting.ts.
 */
const LEN = 84;            // multiple of 12 (dash cycle) and 10.5 (asphalt tile)
const POOL = 32;           // 32 x 84 = 2.7 km of road ahead
const BEHIND = 2;
const SKY_LEN = 400;
const SKY_POOL = 9;
const WATER_Y = -6.6;
const RIVER_NEAR = 62;
const RIVER_FAR = 1000;
const TERRAIN_W = 76;
const BARRIER_X = ROAD_HALF + 0.35;

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function noiseTex(base: string, spread: number, seed: number, streaks = false) {
  return canvasTex(256, 256, (ctx, w, h) => {
    const rng = makeRng(seed);
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const v = Math.floor(128 + (rng() - 0.5) * spread * 2);
      ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
    }
    if (streaks) for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(30,30,28,${0.03 + rng() * 0.05})`;
      ctx.fillRect(rng() * w, 0, 2 + rng() * 6, h);
    }
  });
}
function waterNormalTex() {
  const N = 256, h = new Float32Array(N * N);
  const waves = [[1, 2, 0.5, 0.0], [3, 1, 0.3, 1.7], [2, 5, 0.18, 0.6], [6, 3, 0.1, 2.9], [9, 7, 0.06, 4.2], [14, 11, 0.035, 5.5]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const [kx, ky, a, p] of waves) v += a * Math.sin((kx * x + ky * y) / N * Math.PI * 2 + p);
    h[y * N + x] = v;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const l = h[y * N + ((x - 1 + N) % N)], r = h[y * N + ((x + 1) % N)], u = h[((y - 1 + N) % N) * N + x], d = h[((y + 1) % N) * N + x];
    const nx = (l - r) * 1.8, ny = (u - d) * 1.8, nz = 1, len = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    data[i] = (nx / len * 0.5 + 0.5) * 255; data[i + 1] = (ny / len * 0.5 + 0.5) * 255; data[i + 2] = (nz / len * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
function drawShield(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, label: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-50, -52); ctx.quadraticCurveTo(0, -70, 50, -52); ctx.lineTo(50, 12); ctx.quadraticCurveTo(46, 52, 0, 66); ctx.quadraticCurveTo(-46, 52, -50, 12); ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-43, -45); ctx.quadraticCurveTo(0, -61, 43, -45); ctx.lineTo(43, 10); ctx.quadraticCurveTo(40, 45, 0, 58); ctx.quadraticCurveTo(-40, 45, -43, 10); ctx.closePath();
  ctx.fillStyle = '#1c4f9c'; ctx.fill();
  ctx.fillStyle = '#c8202f'; ctx.fillRect(-43, -52, 86, 22);
  ctx.fillStyle = '#fff'; ctx.font = '700 62px "Arial Narrow", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 12);
  ctx.restore();
}
function interstateSign() {
  return canvasTex(1024, 640, (ctx, w, h) => {
    ctx.fillStyle = '#0b4aa3'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.strokeRect(16, 16, w - 32, h - 32);
    drawShield(ctx, 150, 112, 1.05, '95');
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '700 84px "Arial Narrow", Arial, sans-serif';
    ctx.fillText('SOUTH', 290, 112);
    ctx.fillRect(16, 214, w - 32, 8); ctx.fillRect(16, 372, w - 32, 8);
    ctx.font = '700 100px "Arial Narrow", Arial, sans-serif';
    ctx.fillText('Manhattan', 60, 296); ctx.fillText('Brooklyn', 60, 456);
    ctx.fillText('JFK', 60, 556);
    ctx.textAlign = 'right';
    ctx.fillText('5', w - 70, 296); ctx.fillText('7', w - 70, 456); ctx.fillText('18', w - 190, 556);
    ctx.lineWidth = 18; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(w - 120, 518); ctx.lineTo(w - 120, 590); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w - 152, 558); ctx.lineTo(w - 120, 592); ctx.lineTo(w - 88, 558); ctx.stroke();
  }, true, false);
}
function gantrySign() {
  return canvasTex(2048, 512, (ctx, w, h) => {
    ctx.fillStyle = '#0a6a3b'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
    ctx.font = '700 120px "Arial Narrow", Arial, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('FDR DRIVE', 80, 130); ctx.fillText('Brooklyn Bridge', 80, 270);
    ctx.fillText('Lower Manhattan', 80, 410);
    ctx.textAlign = 'right'; ctx.fillText('NORTH', w - 90, 130); ctx.fillText('2 MILES', w - 90, 270); ctx.fillText('EXIT 1', w - 90, 410);
  }, true, false);
}
function welcomeBoard() {
  return canvasTex(1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0e2f78'); g.addColorStop(0.55, '#1b52b6'); g.addColorStop(1, '#0a2058');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 0.12; ctx.fillStyle = '#9ec6ff';
    for (let i = 0; i < 18; i++) { ctx.beginPath(); ctx.moveTo(i * 70 - 100, h); ctx.lineTo(i * 70 + 80, 0); ctx.lineTo(i * 70 + 120, 0); ctx.lineTo(i * 70 - 60, h); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '600 92px "Arial Narrow", Arial, sans-serif'; ctx.fillText('Welcome to', 70, 120);
    ctx.font = '900 188px "Arial Narrow", Impact, sans-serif'; ctx.fillText('NEW YORK', 60, 285);
    ctx.font = '600 50px "Arial Narrow", Arial, sans-serif'; ctx.fillText('The City That Never Sleeps', 80, 430);
  }, true, false);
}
function serviceRoadMarkings() {
  return canvasTex(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(236,236,230,0.9)';
    ctx.fillRect(w * 0.04, 0, 8, h); ctx.fillRect(w * 0.96 - 8, 0, 8, h);
    ctx.fillStyle = 'rgba(232,186,60,0.95)'; ctx.fillRect(w / 2 - 4, 0, 8, h * 0.45);
  });
}

/** Height of the park embankment as a function of the distance `d` from the barrier. */
function terrainY(d: number) {
  if (d < 0) return -0.9;
  if (d < 22) { const t = d / 22; return -0.9 - 2.0 * t * t * (3 - 2 * t); }
  if (d < 36) return -2.9 - (d - 22) * 0.012;
  const t = Math.min(1, (d - 36) / 40);
  return -3.07 - 5.4 * t * t * (3 - 2 * t);
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createHighway(scene: THREE.Scene, mats: CityMaterials, treeAsset?: StreetTreeAsset, fleet?: CivilianFleet): City {
  const group = new THREE.Group();
  group.name = 'New York expressway';
  scene.add(group);
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // ---- Materials ----
  // Warm-grey expressway tarmac with reduced noise contrast and soft specular response.
  mats.asphalt.color.setHex(DAY_CONFIG.road.colorHex);
  mats.asphalt.roughness = DAY_CONFIG.road.roughness;
  mats.asphalt.metalness = DAY_CONFIG.road.metalness;
  mats.asphalt.envMapIntensity = DAY_CONFIG.road.envMapIntensity;
  mats.asphalt.normalScale.set(DAY_CONFIG.road.normalScale, DAY_CONFIG.road.normalScale);
  const concreteMap = own(noiseTex('#b4afa5', 36, 91, true));
  const stdMat = (p: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial(p));
  const wtcMap = own(canvasTex(64, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9cc0dc'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20,40,70,0.55)'; for (let x = 0; x < w; x += 8) ctx.fillRect(x, 0, 1.5, h);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; for (let y = 0; y < h; y += 16) ctx.fillRect(0, y, w, 1.5);
  }));
  wtcMap.repeat.set(10, 5);
  const extraMats = [
    stdMat({ map: concreteMap, color: 0xa8a49b, roughness: 0.93 }),
    stdMat({ color: 0xaeb6bd, roughness: 0.38, metalness: 0.88 }),
    stdMat({ color: 0x2e3338, roughness: 0.5, metalness: 0.7 }),
    stdMat({ color: 0xe6ebf1, roughness: 0.16, metalness: 1, envMapIntensity: 1.5 }),
    stdMat({ map: wtcMap, color: 0xffffff, roughness: 0.1, metalness: 0.92, envMapIntensity: 1.7 }),
    stdMat({ color: 0xc2b9a9, roughness: 0.85 }),
    stdMat({ color: 0x69b3a2, roughness: 0.55, metalness: 0.25 }),
    stdMat({ color: 0xffd27a, emissive: 0xffa62b, emissiveIntensity: 2.4, roughness: 0.4 }),
    stdMat({ color: 0x7d8a98, roughness: 0.5, metalness: 0.6 }),
    stdMat({ color: 0x2b2e33, roughness: 0.9 }),
    stdMat({ color: 0x66784c, roughness: 1 }),
    stdMat({ color: 0xf0f0ee, roughness: 0.45 }),
  ];
  const F = mats.facades.length;
  const detailBase = F + 1;
  const extraBase = detailBase + DETAIL_ORDER.length;
  const ALL: THREE.Material[] = [...mats.facades.map(f => f.material), mats.roof, ...DETAIL_ORDER.map(k => mats.details[k]), ...extraMats];
  const names = ['concrete', 'steel', 'darkSteel', 'chrome', 'wtc', 'stone', 'patina', 'torch', 'bridge', 'deck', 'island', 'white'] as const;
  const extra = {} as MatIndex['extra'];
  names.forEach((n, i) => { extra[n] = extraBase + i; });
  const M: MatIndex = {
    facades: mats.facades, roof: F, extra,
    facade: n => Math.max(0, mats.facades.findIndex(f => f.name === n)),
    detail: n => detailBase + DETAIL_ORDER.indexOf(n as DetailMat),
  };
  const styleBrick = ['brick-red', 'brick-brown', 'limestone', 'concrete-70s', 'white-terracotta', 'brick-brown', 'artdeco'].map(n => M.facade(n));
  const styleModern = ['glass-blue', 'glass-green', 'dark-steel', 'limestone', 'glass-blue', 'concrete-70s', 'artdeco', 'glass-blue'].map(n => M.facade(n));

  const signMats = [interstateSign(), gantrySign(), welcomeBoard()].map(t => own(t)).map(t => stdMat({ map: t, roughness: 0.45, metalness: 0.05, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.06 }));
  const grassMap = own(noiseTex('#c9d6b4', 40, 33));
  const terrainMat = stdMat({ map: grassMap, vertexColors: true, roughness: 1 });
  const markMap = own(serviceRoadMarkings());
  const serviceMarks = stdMat({ map: markMap, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const waterNormal = own(waterNormalTex());
  waterNormal.repeat.set(1, 1);
  const waterMat = stdMat({
    color: 0x16465f, roughness: 0.07, metalness: 0.15, normalMap: waterNormal, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.9,
  });
  const groundMat = stdMat({ color: 0x4d4b46, roughness: 1 });
  const farGroundMat = stdMat({ color: 0x5b6552, roughness: 1 });

  // ---- Helpers ----
  const merged = (parts: Part[], cast: boolean, name: string, receive = true) => {
    const geo = mergeParts(parts);
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, ALL);
    mesh.name = name; mesh.castShadow = cast; mesh.receiveShadow = receive;
    return mesh;
  };
  function roofKit(out: Part[], rng: () => number, cx: number, cz: number, w: number, d: number, top: number) {
    if (rng() < 0.1) {
      const tx = cx + (rng() - 0.5) * Math.max(1, w - 8), tz = cz + (rng() - 0.5) * Math.max(1, d - 8), legs = 3.2;
      for (const [ox, oz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) put(out, M.detail('metal'), new THREE.BoxGeometry(0.22, legs, 0.22), tx + ox, top + legs / 2, tz + oz);
      put(out, M.detail('wood'), new THREE.CylinderGeometry(1.9, 1.75, 3.6, 14), tx, top + legs + 1.8, tz);
      put(out, M.detail('wood'), new THREE.ConeGeometry(2.1, 1.4, 14), tx, top + legs + 4.3, tz);
    }
    for (let i = 0, n = 1 + Math.floor(rng() * 3); i < n; i++) {
      const bw = 2 + rng() * 3, bd = 1.5 + rng() * 2.5, bh = 1 + rng() * 1.6;
      put(out, M.detail('metal'), new THREE.BoxGeometry(bw, bh, bd), cx + (rng() - 0.5) * Math.max(1, w - bw - 2), top + bh / 2, cz + (rng() - 0.5) * Math.max(1, d - bd - 2));
    }
    put(out, M.detail('parapet'), new THREE.BoxGeometry(w + 0.2, 1.1, 0.5), cx, top + 0.55, cz - d / 2);
    put(out, M.detail('parapet'), new THREE.BoxGeometry(w + 0.2, 1.1, 0.5), cx, top + 0.55, cz + d / 2);
  }
  function terrainGeo() {
    const segX = 38, segZ = LEN / 4;
    const geo = new THREE.PlaneGeometry(TERRAIN_W, LEN, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3), TAU = Math.PI * 2;
    for (let i = 0; i < pos.count; i++) {
      const d = pos.getX(i) + TERRAIN_W / 2, lz = pos.getZ(i) + LEN / 2;
      const amp = smooth(2, 6, d) * (1 - smooth(18, 24, d)) + smooth(38, 46, d) * 0.9;
      const n = (Math.sin(d * 0.27) * Math.cos(TAU * 2 * lz / LEN) * 0.22 + Math.sin(d * 0.71 + 1.3) * Math.sin(TAU * 5 * lz / LEN + d * 0.2) * 0.14) * amp;
      pos.setXYZ(i, -11.2 - d, terrainY(d) + n, lz);
      uv.setXY(i, d / 5, lz / 5);
      const v = Math.sin(d * 0.9) * Math.sin(TAU * 7 * lz / LEN) * 0.5 + 0.5, dirt = 1 - smooth(1.5, 4, d) * 0.9 + (d > 60 ? smooth(60, 70, d) * 0.8 : 0);
      col[i * 3] = 0.13 + 0.05 * v + 0.12 * dirt; col[i * 3 + 1] = 0.24 + 0.07 * v + 0.0 * dirt; col[i * 3 + 2] = 0.06 + 0.02 * v + 0.03 * dirt;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  // ---- Road chunk ----
  type Chunk = { group: THREE.Group; slot: number; far: THREE.Object3D[]; casters: THREE.Mesh[]; trees: THREE.Object3D[] };
  const chunks: Chunk[] = [];
  const signAt = (i: number) => (i === 3 || i === 19 ? 'interstate' : i === 10 || i === 26 ? 'gantry' : i === 2 || i === 18 ? 'welcome' : '');

  function buildRoadChunk(i: number): Chunk {
    const rng = makeRng(4001 + i * 131);
    const g = new THREE.Group();
    const casters: THREE.Mesh[] = [], far: THREE.Object3D[] = [], trees: THREE.Object3D[] = [];
    const sign = signAt(i);

    // asphalt and lane markings: the exact materials of the avenue, so lane geometry matches traffic
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, LEN, 1, 1), mats.asphalt);
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0, LEN / 2); road.receiveShadow = true;
    const ruv = road.geometry.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < ruv.count; k++) ruv.setXY(k, ruv.getX(k) * (ROAD_W / 10.5), ruv.getY(k) * (LEN / 10.5));
    g.add(road);
    const marks = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, LEN, 1, 1), mats.markings);
    marks.rotation.x = -Math.PI / 2; marks.position.set(0, 0.03, LEN / 2); marks.receiveShadow = true;
    const muv = marks.geometry.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < muv.count; k++) muv.setXY(k, muv.getX(k), muv.getY(k) * (LEN / 12));
    g.add(marks);

    const base: Part[] = [], details: Part[] = [], towers: Part[] = [], boards: Part[] = [];
    const conc = M.extra.concrete, steel = M.extra.steel, dark = M.extra.darkSteel;

    // deck ledges beside the barriers (no slab under the asphalt, which used to z-fight with the road)
    for (const s of [-1, 1]) put(base, conc, uvBox(1.4, 1.6, LEN), s * (ROAD_HALF + 0.7), -0.82, LEN / 2);

    // Keep the right-hand parapet below the driver's horizon without touching collision boundaries.
    for (const s of [-1, 1]) {
      const x = s * BARRIER_X;
      const right = s === -1;
      put(base, conc, uvBox(0.72, right ? 1.55 : 1.73, LEN), x, right ? -0.575 : -0.485, LEN / 2);
      put(base, conc, uvBox(0.52, right ? 0.38 : 0.55, LEN), x, right ? 0.47 : 0.65, LEN / 2);
      put(base, conc, uvBox(0.36, right ? 0.14 : 0.22, LEN), x, right ? 0.72 : 1.03, LEN / 2);
      const rx = s * (ROAD_HALF - 0.02);
      for (const ry of (right ? [0.83, 0.7, 0.98] : [1.34, 1.2, 1.48])) put(base, steel, new THREE.BoxGeometry(0.05, ry === (right ? 0.83 : 1.34) ? 0.25 : 0.07, LEN), rx - s * (ry === (right ? 0.83 : 1.34) ? 0 : 0.03), ry, LEN / 2);
      for (let z = 2; z < LEN; z += 4) put(details, dark, new THREE.BoxGeometry(0.14, right ? 0.35 : 0.5, 0.14), s * (ROAD_HALF + 0.12), right ? 0.86 : 1.34, z);
    }
    // cobra-head lamps on both barriers
    for (let k = 0; k < 3; k++) {
      const z = 14 + k * 28, s = (k + i) % 2 === 0 ? -1 : 1, x = s * (ROAD_HALF + 0.6);
      put(details, dark, new THREE.CylinderGeometry(0.12, 0.2, 11, 8), x, 6.2, z);
      put(details, dark, new THREE.BoxGeometry(4.6, 0.16, 0.16), x - s * 2.3, 11.6, z);
      put(details, dark, new THREE.BoxGeometry(1.2, 0.26, 0.46), x - s * 4.5, 11.5, z);
      put(details, M.detail('lamp'), new THREE.BoxGeometry(0.9, 0.08, 0.34), x - s * 4.5, 11.33, z);
    }

    // ---- right side: park embankment, service road, trees ----
    const terrain = new THREE.Mesh(terrainGeo(), terrainMat);
    terrain.receiveShadow = true; g.add(terrain);
    const svc = new THREE.Mesh(new THREE.PlaneGeometry(9.4, LEN, 1, 1), mats.asphalt);
    svc.rotation.x = -Math.PI / 2; svc.position.set(-39.2, -2.5, LEN / 2); svc.receiveShadow = true;
    const suv = svc.geometry.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < suv.count; k++) suv.setXY(k, suv.getX(k) * (9.4 / 10.5), suv.getY(k) * (LEN / 10.5));
    g.add(svc);
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(9.4, LEN, 1, 1), serviceMarks);
    sm.rotation.x = -Math.PI / 2; sm.position.set(-39.2, -2.48, LEN / 2);
    const smu = sm.geometry.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < smu.count; k++) smu.setXY(k, smu.getX(k), smu.getY(k) * (LEN / 12));
    g.add(sm);
    // service-road guardrail on the highway side
    put(base, steel, new THREE.BoxGeometry(0.05, 0.32, LEN), -33.9, -1.9, LEN / 2);
    for (let z = 2; z < LEN; z += 4) put(details, dark, new THREE.BoxGeometry(0.12, 0.7, 0.12), -33.9, -2.15, z);
    // street lamps along the service road
    for (let z = 20; z < LEN; z += 42) {
      put(details, dark, new THREE.CylinderGeometry(0.1, 0.16, 9, 8), -44.3, 2, z);
      put(details, dark, new THREE.BoxGeometry(3.6, 0.14, 0.14), -42.5, 6.5, z);
      put(details, M.detail('lamp'), new THREE.BoxGeometry(0.8, 0.08, 0.3), -40.8, 6.4, z);
    }
    if (sign === 'interstate') {
      const z = 38, x = -15.6;
      for (const ox of [-3.2, 3.2]) put(details, dark, new THREE.CylinderGeometry(0.14, 0.16, 9.4, 8), x + ox, 3.2, z);
      put(details, dark, new THREE.BoxGeometry(9.2, 6, 0.3), x, 7.2, z + 0.28);
      const sg = new THREE.PlaneGeometry(8.8, 5.5); sg.rotateY(Math.PI - 0.1); sg.translate(x, 7.2, z);
      boards.push({ geo: sg, mat: 0 });
    }

    // ---- left side: elevated-viaduct view of brick blocks and towers ----
    const gapLo = sign === 'welcome' ? 16 : -1, gapHi = sign === 'welcome' ? 62 : -1;
    const row = (x0: number, dMin: number, dMax: number, hMin: number, hMax: number, styles: number[], clutter: boolean, skipGap: boolean) => {
      let z = 0;
      while (z < LEN - 6) {
        let w = 14 + rng() * 18;
        if (LEN - z - w < 8) w = LEN - z;
        const d = dMin + rng() * (dMax - dMin), h = hMin + Math.pow(rng(), 1.4) * (hMax - hMin), cz = z + w / 2;
        const st = styles[Math.floor(rng() * styles.length)];
        if (!(skipGap && cz > gapLo && cz < gapHi)) {
          const cx = x0 + d / 2;
          if (h > 95) setbackTower(towers, M, st, cx, cz, w, d, h, rng() < 0.5);
          else { const b = block(towers, M, st, cx, cz, w, d, h); if (clutter) roofKit(towers, rng, cx, cz, b.w, d, b.top); }
        }
        z += w + 0.4;
      }
    };
    row(17, 24, 36, 9, 22, styleBrick, true, true);
    row(58, 28, 44, 14, 40, styleBrick, true, false);
    row(112, 40, 64, 24, 62, styleBrick.concat(styleModern), false, false);
    row(182, 44, 70, 40, 96, styleModern, false, false);
    if (sign === 'welcome') {
      const z = 40, x = 27;
      for (const ox of [-7, 7]) put(details, dark, new THREE.CylinderGeometry(0.35, 0.45, 18, 8), x + ox, 1, z + 0.6);
      put(details, dark, new THREE.BoxGeometry(25.2, 12.6, 0.6), x, 14.5, z + 0.5, 0.2);
      const bg = new THREE.PlaneGeometry(24.4, 12.2); bg.rotateY(Math.PI + 0.2); bg.translate(x, 14.5, z);
      boards.push({ geo: bg, mat: 2 });
    }
    if (sign === 'gantry') {
      const z = 40;
      for (const s of [-1, 1]) put(details, dark, new THREE.BoxGeometry(0.8, 11, 0.8), s * 12.6, 4.5, z);
      put(details, dark, new THREE.BoxGeometry(26, 0.9, 0.9), 0, 9.8, z);
      put(details, dark, new THREE.BoxGeometry(26, 0.5, 0.5), 0, 8.9, z);
      put(details, dark, new THREE.BoxGeometry(11.6, 3.4, 0.3), -5.2, 7.2, z + 0.3);
      const gg = new THREE.PlaneGeometry(11.2, 3.0); gg.rotateY(Math.PI); gg.translate(-5.2, 7.2, z);
      boards.push({ geo: gg, mat: 1 });
    }

    // ---- trees (Haruna V3 maples) on the embankment and in the park ----
    const leafGeos: THREE.BufferGeometry[] = [], barkGeos: THREE.BufferGeometry[] = [];
    if (treeAsset?.templates.length) {
      const roadsideCount = 7;
      const count = 13;
      for (let k = 0; k < count; k++) {
        const park = k >= roadsideCount;
        const d = park ? 36 + rng() * 22 : 1.65 + rng() * 3.35;
        const lz = park ? rng() * LEN : ((k + 0.15 + rng() * 0.7) / roadsideCount) * LEN;
        const scale = park ? 0.8 + rng() * 0.45 : 1.25 + rng() * 0.42;
        const tmpl = treeAsset.templates[Math.floor(rng() * treeAsset.templates.length)];
        const yPos = park ? terrainY(d) - 0.1 : terrainY(d) + 1.65;
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(-11.2 - d, yPos, lz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.05, rng() * Math.PI * 2, (rng() - 0.5) * 0.05)),
          new THREE.Vector3(scale, scale * (0.98 + rng() * 0.24), scale),
        );
        leafGeos.push(tmpl.leaves.clone().applyMatrix4(m));
        if (tmpl.bark) barkGeos.push(tmpl.bark.clone().applyMatrix4(m));
      }
      const lg = mergeGeometries(leafGeos, false);
      leafGeos.forEach(x => x.dispose());
      if (lg) { const mesh = new THREE.Mesh(lg, treeAsset.leafMat); mesh.castShadow = true; mesh.receiveShadow = true; if (treeAsset.leafDepth) mesh.customDepthMaterial = treeAsset.leafDepth; g.add(mesh); trees.push(mesh); casters.push(mesh); }
      const bg = barkGeos.length && treeAsset.barkMat ? mergeGeometries(barkGeos, false) : null;
      barkGeos.forEach(x => x.dispose());
      if (bg && treeAsset.barkMat) { const mesh = new THREE.Mesh(bg, treeAsset.barkMat); mesh.castShadow = true; if (treeAsset.barkDepth) mesh.customDepthMaterial = treeAsset.barkDepth; g.add(mesh); trees.push(mesh); casters.push(mesh); }
    }

    const baseMesh = merged(base, true, 'Expressway structure'); if (baseMesh) { g.add(baseMesh); casters.push(baseMesh); }
    const detailMesh = merged(details, true, 'Expressway details'); if (detailMesh) { g.add(detailMesh); far.push(detailMesh); casters.push(detailMesh); }
    const towerMesh = merged(towers, true, 'Left bank towers'); if (towerMesh) { g.add(towerMesh); casters.push(towerMesh); }
    if (boards.length) {
      for (const b of boards) { const mesh = new THREE.Mesh(b.geo, signMats[b.mat]); mesh.receiveShadow = true; g.add(mesh); }
    }
    trees.forEach(t => far.push(t));
    return { group: g, slot: i, far, casters, trees };
  }
  for (let i = 0; i < POOL; i++) { const c = buildRoadChunk(i); chunks.push(c); group.add(c.group); }
  let head = -BEHIND;
  function layout() {
    for (let i = 0; i < POOL; i++) {
      const slot = head + i, c = chunks[((slot % POOL) + POOL) % POOL];
      c.group.position.z = slot * LEN; c.slot = slot;
    }
  }
  layout();

  // ---- Skyline chunks: midtown towers, landmarks, far bank, bridge, Statue of Liberty ----
  type Sky = { mesh: THREE.Mesh | null; group: THREE.Group };
  const skyChunks: Sky[] = [];
  function buildSkyChunk(i: number): Sky {
    const rng = makeRng(9001 + i * 977);
    const parts: Part[] = [];
    const avoid: [number, number, number][] = i === 2 ? [[430, 230, 120], [600, 330, 90]] : i === 4 ? [[380, 120, 100]] : [];
    // downtown / midtown blocks
    for (let x = 300; x < 1500; x += 62 + rng() * 22) {
      for (let z = rng() * 30; z < SKY_LEN - 20; z += 46 + rng() * 22) {
        const w = 28 + rng() * 26, d = 28 + rng() * 26;
        if (avoid.some(([ax, az, r]) => Math.abs(x + d / 2 - ax) < r && Math.abs(z + w / 2 - az) < r)) continue;
        const tall = rng();
        const h = (tall < 0.1 ? 260 + rng() * 120 : tall < 0.45 ? 140 + rng() * 120 : 70 + rng() * 80) * (x > 1000 ? 0.85 : 1);
        const st = rng() < 0.18 ? styleBrick[Math.floor(rng() * styleBrick.length)] : styleModern[Math.floor(rng() * styleModern.length)];
        if (h > 120) setbackTower(parts, M, st, x + d / 2, z + w / 2, w, d, h, rng() < 0.4);
        else block(parts, M, st, x + d / 2, z + w / 2, w, d, h);
      }
    }
    // Brooklyn across the river
    for (let x = RIVER_FAR + 60; x < RIVER_FAR + 360; x += 60 + rng() * 30) {
      for (let z = rng() * 24; z < SKY_LEN - 16; z += 34 + rng() * 22) {
        const w = 20 + rng() * 18, d = 22 + rng() * 20, h = 18 + Math.pow(rng(), 2) * 90;
        block(parts, M, styleBrick.concat(styleModern)[Math.floor(rng() * 13)], -x - d / 2, z + w / 2, w, d, h);
      }
    }
    if (i === 2) { empireState(parts, M, 430, 230); chrysler(parts, M, 600, 330); }
    if (i === 4) oneWtc(parts, M, 380, 120);
    if (i === 3) statueOfLiberty(parts, M, -410, 150, WATER_Y - 1.2 + 2.4);
    if (i === 5) suspensionBridge(parts, M, 200, -(RIVER_NEAR + 18), -(RIVER_FAR - 10), -262, -762);
    const g = new THREE.Group();
    const mesh = merged(parts, false, `Skyline ${i}`, false);
    if (mesh) { mesh.frustumCulled = true; g.add(mesh); }
    return { mesh, group: g };
  }
  for (let i = 0; i < SKY_POOL; i++) { const s = buildSkyChunk(i); skyChunks.push(s); group.add(s.group); }
  let skyHead = -1;
  function skyLayout() { for (let i = 0; i < SKY_POOL; i++) { const slot = skyHead + i; skyChunks[((slot % SKY_POOL) + SKY_POOL) % SKY_POOL].group.position.z = slot * SKY_LEN; } }
  skyLayout();

  // ---- River, ground planes ----
  const water = new THREE.Mesh(new THREE.PlaneGeometry(RIVER_FAR - RIVER_NEAR, 12000), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(-(RIVER_FAR + RIVER_NEAR) / 2, WATER_Y, 0);
  waterNormal.repeat.set((RIVER_FAR - RIVER_NEAR) / 24, 12000 / 24);
  water.receiveShadow = false; water.frustumCulled = false;
  group.add(water);
  const groundL = new THREE.Mesh(new THREE.PlaneGeometry(7000, 12000), groundMat);
  groundL.rotation.x = -Math.PI / 2; groundL.position.set(3512, GROUND_Y, 0); groundL.frustumCulled = false;
  const groundR = new THREE.Mesh(new THREE.PlaneGeometry(6000, 12000), farGroundMat);
  groundR.rotation.x = -Math.PI / 2; groundR.position.set(-(RIVER_FAR + 3000), GROUND_Y, 0); groundR.frustumCulled = false;
  group.add(groundL, groundR);
  [groundL, groundR, water].forEach(m => disposables.push(m.geometry));

  // ---- Decorative taxis on the lower service road (they sell the speed and the scale) ----
  type Deco = { car: CivilianCar; dir: number; v: number; s0: number; x: number };
  const decos: Deco[] = [];
  if (fleet) {
    const rng = makeRng(5150);
    for (let i = 0; i < 9; i++) {
      const taxi = i % 3 !== 2, car = fleet.create(taxi ? trafficBody('NYC Taxi', i) : trafficBody('White', i), taxi ? 0xf4b41a : 0xe9eaec);
      car.rotation.order = 'YXZ';
      const dir = i % 2 === 0 ? 1 : -1;
      car.rotation.y = dir > 0 ? 0 : Math.PI;
      group.add(car);
      decos.push({ car, dir, v: 20 + rng() * 8, s0: rng() * 900, x: dir > 0 ? -41.6 : -36.8 });
    }
  }

  // ---- Per-frame update ----
  let last = performance.now() / 1000;
  const lampWindow = 900;
  return {
    group,
    materials: mats,
    update(playerZ: number) {
      const now = performance.now() / 1000, dt = Math.min(0.1, now - last); last = now;
      const desired = Math.floor(playerZ / LEN) - BEHIND;
      if (desired !== head) { head = desired; layout(); }
      const sdesired = Math.floor(playerZ / SKY_LEN) - 1;
      if (sdesired !== skyHead) { skyHead = sdesired; skyLayout(); }
      for (const c of chunks) {
        const dist = Math.abs(c.group.position.z + LEN / 2 - playerZ);
        const show = dist < lampWindow, cast = dist < LEN * 2.5;
        for (const o of c.far) o.visible = show;
        for (const m of c.casters) m.castShadow = cast;
      }
      const snap = Math.round(playerZ / 24) * 24;
      water.position.z = snap; groundL.position.z = snap; groundR.position.z = snap;
      waterNormal.offset.set((now * 0.012) % 1, (now * 0.007) % 1);
      const W = 800;
      for (const d of decos) {
        const lo = playerZ - 160;
        const z = lo + ((((d.s0 + d.dir * d.v * now - lo) % W) + W) % W);
        d.car.position.set(d.x, -2.46, z);
        d.car.userData.tick(dt, { speed: d.v * d.dir, steer: 0, serviceBrake: false, distance: Math.abs(z - playerZ) });
      }
    },
    setMood(mood: TimeOfDay) {
      const night = mood === 'night', dusk = mood === 'dusk';
      if (mood === 'day') {
        mats.asphalt.color.setHex(DAY_CONFIG.road.colorHex);
        mats.asphalt.roughness = DAY_CONFIG.road.roughness;
        mats.asphalt.metalness = DAY_CONFIG.road.metalness;
        mats.asphalt.envMapIntensity = DAY_CONFIG.road.envMapIntensity;
        mats.asphalt.normalScale.set(DAY_CONFIG.road.normalScale, DAY_CONFIG.road.normalScale);
      } else {
        mats.asphalt.color.setHex(0xffffff);
        mats.asphalt.roughness = 0.92;
        mats.asphalt.metalness = 0.02;
        mats.asphalt.envMapIntensity = 0.56;
        mats.asphalt.normalScale.set(1.4, 1.4);
      }
      for (const f of mats.facades) f.material.emissiveIntensity = night ? 1.6 : dusk ? 0.9 : 0.22;
      mats.details.lamp.emissiveIntensity = night ? 6 : dusk ? 3 : 0.6;
      for (const s of signMats) s.emissiveIntensity = night ? 0.8 : dusk ? 0.4 : 0.06;
      (extraMats[7] as THREE.MeshStandardMaterial).emissiveIntensity = night ? 4 : 2.4;
      waterMat.envMapIntensity = night ? 0.9 : 1.9;
      for (const d of decos) d.car.userData.setHeadlights(mood !== 'day');
    },
    dispose() {
      scene.remove(group);
      group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry && !disposables.includes(m.geometry)) m.geometry.dispose(); });
      disposables.forEach(d => d.dispose());
      for (const f of mats.facades) { f.material.map?.dispose(); f.material.roughnessMap?.dispose(); (f.material.userData.dayEmissiveMap as THREE.Texture).dispose(); (f.material.userData.nightEmissiveMap as THREE.Texture).dispose(); f.material.dispose(); }
      mats.roof.map?.dispose(); mats.roof.dispose();
      mats.markings.map?.dispose(); mats.markings.dispose();
      mats.crosswalk.map?.dispose(); mats.crosswalk.dispose();
      mats.sidewalk.map?.dispose(); mats.sidewalk.roughnessMap?.dispose(); mats.sidewalk.dispose();
      for (const s of mats.storefronts) { s.map?.dispose(); s.dispose(); }
      for (const b of mats.billboards) { b.map?.dispose(); b.dispose(); }
      for (const k of DETAIL_ORDER) mats.details[k].dispose();
      mats.asphalt.dispose();
    },
  };
}
