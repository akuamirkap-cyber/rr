import * as THREE from 'three';

/**
 * New default day sky: a crisp blue sky with baked cumulus clouds, in the spirit of a clear afternoon drive.
 *
 * The whole sky (gradient, clouds, sun disk and halo) is painted once into an equirectangular canvas at load time,
 * then sampled by the exact same dome shader as the golden-hour HDRI, so it also feeds the PMREM environment
 * (car paint reflects the blue sky and the clouds). Below the horizon a neutral haze is baked, which is hidden
 * behind the street and the skyline anyway.
 *
 * Texture layout matches the HDRI sampler in skyHdr.ts: u = azimuth / 2π + 0.5, v = elevation / π + 0.5,
 * so v = 0.5 is the horizon, v = 1 is the zenith, and the sun is baked at (BLUE_SUN_AZIMUTH, BLUE_SUN_ELEVATION).
 */

export type BlueSkyAsset = {
  texture: THREE.CanvasTexture;
  dispose(): void;
};

/** Same azimuth as the golden-hour HDRI sun (right of the driving direction), but a higher noon sun. */
export const BLUE_SUN_AZIMUTH = 138;
export const BLUE_SUN_ELEVATION = 50;

export type SkyNoise = (x: number, y: number) => number;

/** Deterministic value noise with a hashed table (bilinear, smooth). Range roughly 0..1. */
export function makeValueNoise(seed: number): SkyNoise {
  const size = 256;
  const table = new Float32Array(size * size);
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < table.length; i++) table[i] = rnd();
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255;
    const x1 = (xi + 1) & 255;
    const y0 = (yi & 255) << 8;
    const y1 = ((yi + 1) & 255) << 8;
    const a = table[y0 + x0];
    const b = table[y0 + x1];
    const c = table[y1 + x0];
    const d = table[y1 + x1];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

export function fbm4(noise: SkyNoise, x: number, y: number, octaves: number): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise(x * f, y * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Pure sky colour for one direction (u = azimuth 0..1, v = elevation 0..1). Returns sRGB 0..1 channels.
 * Kept side-effect free so the look can be verified numerically without a DOM.
 */
export function blueSkySample(
  u: number,
  v: number,
  noise: { base: SkyNoise; detail: SkyNoise; shade: SkyNoise },
): [number, number, number] {
  const el = (v - 0.5) * Math.PI; // radians, + at zenith
  const t = clamp01(Math.max(el, 0) / (Math.PI / 2)); // 0 at horizon, 1 at zenith

  // Blue gradient: pale hazy horizon -> bright mid azure -> deep vivid zenith blue (noon, high saturation).
  let r: number, g: number, b: number;
  if (t < 0.5) {
    const k = Math.pow(t * 2, 0.85);
    r = mix(206 / 255, 76 / 255, k);
    g = mix(236 / 255, 164 / 255, k);
    b = mix(252 / 255, 248 / 255, k);
  } else {
    const k = Math.pow((t - 0.5) * 2, 0.9);
    r = mix(76 / 255, 18 / 255, k);
    g = mix(164 / 255, 94 / 255, k);
    b = mix(248 / 255, 226 / 255, k);
  }

  // Cumulus field. Domain units are angular: one cell spans about 22 deg azimuth and 6 deg elevation,
  // so clouds read wide, like real cumulus seen from the road.
  const cu = u * 16;
  const cv = (v - 0.5) * 30;
  if (v > 0.5) {
    const base = fbm4(noise.base, cu, cv, 4);
    const detail = fbm4(noise.detail, cu * 2.17 + 9.3, cv * 2.17 + 4.1, 3);
    const F = base * 0.72 + detail * 0.36;
    let cover = smooth(0.5, 0.74, F);
    cover *= smooth(0.5, 0.555, v); // clouds fade out above the street haze
    if (cover > 0.002) {
      const shade = fbm4(noise.shade, cu * 1.31 + 21.7, cv * 1.31 + 8.9, 3);
      const light = Math.min(1, 0.56 + 0.95 * shade); // crisp white tops, soft grey bases
      const cr = light * 0.995;
      const cg = light;
      const cb = Math.min(1, light * 1.04);
      r = mix(r, cr, cover);
      g = mix(g, cg, cover);
      b = mix(b, cb, cover);
    }
  }

  // Sun: bright disk, tight core and a wide warm halo, baked at the pinned sun direction.
  // u follows the dome sampler: azimuth / 360 + 0.5, so the glow sits exactly where the directional light points.
  const su = BLUE_SUN_AZIMUTH / 360 + 0.5;
  const sv = 0.5 + BLUE_SUN_ELEVATION / 180;
  let dAz = Math.abs(u - su) * 360;
  if (dAz > 180) dAz = 360 - dAz;
  const dEl = (v - sv) * 180;
  const d = Math.hypot(dAz * 0.85, dEl);
  const glow = Math.exp(-d * 0.2) * 0.6 + Math.exp(-d * d * 0.05) * 0.4;
  const disk = smooth(2.6, 1.4, d) * 0.95;
  r += (glow * 0.6 + disk) + Math.exp(-d * 0.06) * 0.07;
  g += (glow * 0.6 + disk) * 0.99 + Math.exp(-d * 0.06) * 0.06;
  b += (glow * 0.6 + disk) * 0.93 + Math.exp(-d * 0.06) * 0.04;

  // Below the horizon: neutral haze (mostly hidden by the street and skyline).
  if (el < 0) {
    const k = Math.min(1, -el / (Math.PI / 6));
    r = mix(r, 185 / 255 * (1 - 0.45 * k), Math.min(1, k * 3));
    g = mix(g, 205 / 255 * (1 - 0.45 * k), Math.min(1, k * 3));
    b = mix(b, 224 / 255 * (1 - 0.45 * k), Math.min(1, k * 3));
  }

  return [clamp01(r), clamp01(g), clamp01(b)];
}

export function makeBlueSkyNoise(seed = 1337) {
  return { base: makeValueNoise(seed), detail: makeValueNoise(seed + 101), shade: makeValueNoise(seed + 202) };
}

/** Paint the equirectangular sky into a canvas (top row = zenith, because the texture uses flipY). */
function paintBlueSky(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const noise = makeBlueSkyNoise();
  let px = 0;
  for (let y = 0; y < height; y++) {
    const v = 1 - y / height; // canvas top = zenith (v = 1)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = blueSkySample(x / width, v, noise);
      // 1/255 dither keeps the gradient banding-free.
      const n = (((x * 374761393 + y * 668265263) >>> 0) / 4294967296 - 0.5) / 255;
      data[px] = Math.max(0, Math.min(255, Math.round((r + n) * 255)));
      data[px + 1] = Math.max(0, Math.min(255, Math.round((g + n) * 255)));
      data[px + 2] = Math.max(0, Math.min(255, Math.round((b + n) * 255)));
      data[px + 3] = 255;
      px += 4;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Builds the blue sky texture (default day sky). Yields a frame first so the loading screen can paint. */
export async function loadBlueSky(): Promise<BlueSkyAsset> {
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
  }
  const canvas = paintBlueSky(1024, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return { texture, dispose: () => texture.dispose() };
}
