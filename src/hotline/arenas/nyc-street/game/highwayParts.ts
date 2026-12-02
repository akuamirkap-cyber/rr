import * as THREE from 'three';
import { boxParts, FLOOR, part, placed, type Part } from './city';
import type { FacadeStyle } from './cityTextures';

/** Indices into the shared material array used by every merged highway mesh. */
export type MatIndex = {
  facades: FacadeStyle[];
  roof: number;
  facade(name: string): number;
  detail(name: string): number;
  extra: Record<'concrete' | 'steel' | 'darkSteel' | 'chrome' | 'wtc' | 'stone' | 'patina' | 'torch' | 'bridge' | 'deck' | 'island' | 'white', number>;
};

export const GROUND_Y = -8;

/** Box with metre-based planar UVs so long concrete / steel pieces never stretch their texture. */
export function uvBox(w: number, h: number, d: number, tile = 4) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const s: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * s[f][0] / tile, uv.getY(k) * s[f][1] / tile);
  }
  return geo;
}

export const put = (out: Part[], mat: number, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, ry = 0) => {
  out.push(part(placed(geo, x, y, z, ry), mat));
};

/** Plain facade block (box with tiled facade + roof). `y0` is the footprint level. */
export function block(out: Part[], M: MatIndex, style: number, cx: number, cz: number, w: number, d: number, h: number, y0 = GROUND_Y) {
  const st = M.facades[style];
  const floors = Math.max(3, Math.round(h / FLOOR));
  const hh = floors * FLOOR;
  const colW = st.tileW / 6;
  const ww = Math.max(colW * 3, Math.round(w / colW) * colW);
  boxParts(ww, hh, d, st.tileW, st.tileH, style, M.roof).forEach(p => { placed(p.geo, cx, y0 + hh / 2, cz); out.push(p); });
  return { w: ww, d, top: y0 + hh };
}

/** Wedding-cake tower with setbacks and a crown; used for the mid-town fillers. */
export function setbackTower(out: Part[], M: MatIndex, style: number, cx: number, cz: number, w: number, d: number, h: number, spire: boolean, y0 = GROUND_Y) {
  const st = M.facades[style];
  const colW = st.tileW / 6;
  const tiers = h > 150 ? [[1, 0.5], [0.78, 0.3], [0.58, 0.2]] : [[1, 0.65], [0.72, 0.35]];
  let y = y0, lastW = w, lastD = d;
  for (const [f, hf] of tiers) {
    const tw = Math.max(colW * 3, Math.round(w * f / colW) * colW), td = d * f;
    const th = Math.max(FLOOR * 3, Math.round(h * hf / FLOOR) * FLOOR);
    boxParts(tw, th, td, st.tileW, st.tileH, style, M.roof).forEach(p => { placed(p.geo, cx, y + th / 2, cz); out.push(p); });
    y += th; lastW = tw; lastD = td;
  }
  if (spire) {
    put(out, M.extra.steel, new THREE.CylinderGeometry(0.3, 1.1, h * 0.06, 8), cx, y + h * 0.03, cz);
    put(out, M.extra.steel, new THREE.CylinderGeometry(0.05, 0.25, h * 0.08, 6), cx, y + h * 0.06 + h * 0.04, cz);
  } else {
    // flat roof with a mechanical penthouse
    const bh = 5 + (lastW % 4), bw = lastW * 0.4;
    put(out, M.detail('parapet'), new THREE.BoxGeometry(bw, bh, lastD * 0.4), cx, y + bh / 2, cz);
    put(out, M.detail('metal'), new THREE.CylinderGeometry(0.1, 0.16, 14, 6), cx + lastW * 0.2, y + 7, cz);
  }
  return y;
}

/** Empire State Building: limestone setbacks, mooring-mast crown and an antenna (~443 m). */
export function empireState(out: Part[], M: MatIndex, cx: number, cz: number) {
  const style = M.facade('limestone');
  const tiers: [number, number, number][] = [[120, 58, 60], [62, 48, 88], [52, 40, 66], [46, 34, 58], [38, 28, 48], [28, 22, 34], [17, 13, 18]];
  let y = GROUND_Y;
  for (const [w, d, h] of tiers) {
    block(out, M, style, cx, cz, w, d, h, y);
    // setback terraces
    put(out, M.detail('parapet'), new THREE.BoxGeometry(w + 0.6, 1.3, d + 0.6), cx, y + h + 0.65, cz);
    y += Math.round(h / FLOOR) * FLOOR + 1.3;
  }
  put(out, M.extra.stone, new THREE.CylinderGeometry(5.2, 6, 24, 20), cx, y + 12, cz);
  put(out, M.extra.chrome, new THREE.CylinderGeometry(2.8, 4.8, 9, 16), cx, y + 28.5, cz);
  put(out, M.extra.chrome, new THREE.CylinderGeometry(0.25, 2.4, 52, 10), cx, y + 33 + 26, cz);
  return y + 85;
}

/** Chrysler Building: tapered brick-and-steel Art Deco tower with the iconic stacked arch crown (~319 m). */
export function chrysler(out: Part[], M: MatIndex, cx: number, cz: number) {
  const style = M.facade('white-terracotta');
  let y = GROUND_Y;
  for (const [s, h] of [[38, 120], [34, 44], [29, 40], [24, 36]] as [number, number][]) {
    block(out, M, style, cx, cz, s, s, h, y);
    y += Math.round(h / FLOOR) * FLOOR;
  }
  // stainless-steel crown: seven receding arches
  let r = 11.5;
  for (let i = 0; i < 7; i++) {
    put(out, M.extra.chrome, new THREE.CylinderGeometry(r * 0.78, r, 8.5, 28, 1), cx, y + 4.25, cz);
    put(out, M.extra.darkSteel, new THREE.TorusGeometry(r * 0.9, 0.35, 6, 28).rotateX(Math.PI / 2), cx, y + 0.3, cz);
    y += 8.2; r *= 0.8;
  }
  put(out, M.extra.chrome, new THREE.ConeGeometry(r * 1.4, 42, 12), cx, y + 21, cz);
  return y + 42;
}

/** One World Trade Center: square base, tapering octagonal glass shaft, spire (541 m). */
export function oneWtc(out: Part[], M: MatIndex, cx: number, cz: number) {
  put(out, M.extra.darkSteel, new THREE.BoxGeometry(69, 62, 69), cx, GROUND_Y + 31, cz);
  put(out, M.extra.wtc, new THREE.CylinderGeometry(33, 49, 292, 8, 1).rotateY(Math.PI / 8), cx, GROUND_Y + 62 + 146, cz);
  put(out, M.extra.wtc, new THREE.CylinderGeometry(33.8, 33, 6, 8, 1).rotateY(Math.PI / 8), cx, GROUND_Y + 354 + 3, cz);
  put(out, M.extra.white, new THREE.CylinderGeometry(1.1, 3.6, 186, 10), cx, GROUND_Y + 360 + 93, cz);
  put(out, M.extra.torch, new THREE.SphereGeometry(1.8, 8, 6), cx, GROUND_Y + 548, cz);
  return GROUND_Y + 550;
}

/** Statue of Liberty on its star-fort island (~93 m with pedestal). */
export function statueOfLiberty(out: Part[], M: MatIndex, cx: number, cz: number, baseY: number) {
  const st = M.extra.stone, pat = M.extra.patina;
  put(out, M.extra.island, new THREE.CylinderGeometry(78, 96, 4.5, 40), cx, baseY - 1.2, cz);
  put(out, st, new THREE.BoxGeometry(58, 6, 58), cx, baseY + 3, cz, Math.PI / 4);
  put(out, st, new THREE.BoxGeometry(44, 6, 44), cx, baseY + 9, cz, Math.PI / 8);
  put(out, st, new THREE.BoxGeometry(24, 6, 24), cx, baseY + 15, cz);
  put(out, st, new THREE.BoxGeometry(17, 21, 17), cx, baseY + 28.5, cz);
  put(out, st, new THREE.BoxGeometry(20, 1.8, 20), cx, baseY + 39.9, cz);
  const y0 = baseY + 40.8;
  const profile = [[0.01, 0], [5.6, 0], [6, 5], [5.2, 14], [4.4, 22], [3.4, 27], [3.8, 31], [2.6, 33], [0.01, 33.5]].map(([x, y]) => new THREE.Vector2(x, y));
  put(out, pat, new THREE.LatheGeometry(profile, 16), cx, y0, cz);
  put(out, pat, new THREE.SphereGeometry(2.3, 12, 10), cx, y0 + 36, cz);
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * 0.45 + i * Math.PI * 0.15;
    const spike = new THREE.BoxGeometry(0.35, 0.35, 4.2).rotateX(-0.45).rotateY(a);
    put(out, pat, spike, cx + Math.sin(a) * 2.5, y0 + 38.4, cz + Math.cos(a) * 2.5);
  }
  // raised right arm with the torch
  put(out, pat, new THREE.CylinderGeometry(1.0, 1.4, 17, 8).rotateZ(-0.16), cx - 4.2, y0 + 40, cz);
  put(out, pat, new THREE.CylinderGeometry(1.6, 0.9, 3, 10), cx - 5.7, y0 + 50, cz);
  put(out, M.extra.torch, new THREE.ConeGeometry(1.5, 4.2, 10), cx - 5.7, y0 + 53.6, cz);
  // tablet in the left arm
  put(out, pat, new THREE.BoxGeometry(1.2, 4.5, 3.2), cx + 4.6, y0 + 28, cz + 1.2);
  return y0 + 56;
}

/** Suspension bridge across the river (x runs along the span). Manhattan Bridge style steel towers. */
export function suspensionBridge(out: Part[], M: MatIndex, cz: number, xNear: number, xFar: number, towerA: number, towerB: number) {
  const deckY = 20, topY = 96;
  const steel = M.extra.bridge, conc = M.extra.concrete, deck = M.extra.deck;
  const len = Math.abs(xFar - xNear), mid = (xNear + xFar) / 2;
  // truss + road deck
  put(out, steel, new THREE.BoxGeometry(len, 7, 22), mid, deckY - 3.8, cz);
  put(out, deck, new THREE.BoxGeometry(len, 0.5, 24), mid, deckY + 0.1, cz);
  put(out, steel, new THREE.BoxGeometry(len, 1.5, 0.5), mid, deckY + 1.2, cz - 11.8);
  put(out, steel, new THREE.BoxGeometry(len, 1.5, 0.5), mid, deckY + 1.2, cz + 11.8);
  // concrete anchorages
  for (const ax of [xNear + 4, xFar - 4]) put(out, conc, new THREE.BoxGeometry(46, deckY - GROUND_Y + 14, 38), ax, GROUND_Y + (deckY - GROUND_Y + 14) / 2, cz);
  // piers in the water
  for (const tx of [towerA, towerB]) {
    put(out, conc, new THREE.BoxGeometry(24, 14, 36), tx, GROUND_Y + 5, cz);
    for (const lz of [-13, 13]) {
      put(out, steel, new THREE.BoxGeometry(8, topY - GROUND_Y, 7), tx, GROUND_Y + (topY - GROUND_Y) / 2, cz + lz);
      put(out, steel, new THREE.BoxGeometry(9.5, 3, 8.5), tx, topY + 1.5, cz + lz);
    }
    for (const by of [38, 62, 84]) put(out, steel, new THREE.BoxGeometry(6, 4.5, 32), tx, by, cz);
    for (const s of [-1, 1]) for (const lz of [-13, 13])
      put(out, steel, new THREE.BoxGeometry(1.2, 52, 1.2).rotateZ(s * 0.5), tx + s * 2.4, 50, cz + lz * 0.0 + lz);
  }
  // main + side cables with hangers
  const mainHalf = Math.abs(towerB - towerA) / 2, mainMid = (towerA + towerB) / 2, sag = 30;
  const cableY = (x: number) => {
    const lo = Math.min(towerA, towerB), hi = Math.max(towerA, towerB);
    if (x >= lo && x <= hi) { const t = (x - mainMid) / mainHalf; return deckY + 8 + (topY - deckY - 8) * t * t; }
    const anchor = x < lo ? xFar : xNear, tower = x < lo ? lo : hi;
    const t = (x - anchor) / (tower - anchor);
    return deckY + 2 + (topY - deckY - 2) * Math.pow(t, 1.6) - Math.sin(Math.PI * t) * 4 + (0 * sag);
  };
  for (const lz of [-11.6, 11.6]) {
    const pts: THREE.Vector3[] = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) { const x = xNear + (xFar - xNear) * i / steps; pts.push(new THREE.Vector3(x, cableY(x), cz + lz * 1.12)); }
    put(out, steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.85, 6, false));
    for (let x = Math.min(xNear, xFar) + 10; x < Math.max(xNear, xFar) - 8; x += 14) {
      const cy = cableY(x), hh = cy - deckY;
      if (hh > 2) put(out, steel, new THREE.BoxGeometry(0.22, hh, 0.22), x, deckY + hh / 2, cz + lz * 1.12);
    }
  }
  return deckY;
}
