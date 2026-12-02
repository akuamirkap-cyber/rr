import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { assetBytes } from '../../../../game/localAssets';

/**
 * Golden-hour HDRI sky for the New York expressway scenery.
 *
 * Source: "Kloppenheim 06 (Pure Sky)" by Greg Zaal, Poly Haven, CC0
 * https://polyhaven.com/a/kloppenheim_06_puresky (4k, 4096 x 2048 RGBE).
 *
 * The sky is sampled by direction inside a dome shader, so it can be rotated
 * freely and the very same material is baked into the PMREM reflection probe.
 * Values measured offline from the file: the sun sits at elevation 7.5 deg and
 * azimuth 38.5 deg (atan2(z, x) in the HDRI frame).
 */
export const HDRI_PATH = '/assets/sky/nyc-golden-hour.hdr';
export const HDRI_SUN_PHI = THREE.MathUtils.degToRad(38.5);

export type SkyAsset = {
  texture: THREE.DataTexture;
  dispose(): void;
};

export async function loadGoldenSky(): Promise<SkyAsset | undefined> {
  try {
    const bytes = await assetBytes(HDRI_PATH);
    const parsed = new HDRLoader().parse(bytes);
    const texture = new THREE.DataTexture(
      parsed.data as unknown as Uint16Array,
      parsed.width,
      parsed.height,
      THREE.RGBAFormat,
      parsed.type,
    );
    texture.colorSpace = THREE.LinearSRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.flipY = true;
    texture.needsUpdate = true;
    return { texture, dispose: () => texture.dispose() };
  } catch (error) {
    console.warn('HDRI sky unavailable, using procedural sky.', error);
    return undefined;
  }
}

export function createHdrSkyMaterial(texture: THREE.Texture, yaw: number, clampValue: number) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uMap: { value: texture },
      uYaw: { value: yaw },
      uGain: { value: 1 },
      uClamp: { value: clampValue },
      uHaze: { value: new THREE.Color('#82aad8') },
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uYaw; uniform float uGain; uniform float uClamp; uniform vec3 uHaze;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float c = cos(uYaw), s = sin(uYaw);
        vec3 q = vec3(d.x * c - d.z * s, d.y, d.x * s + d.z * c);
        vec2 uv = vec2(atan(q.z, q.x) * 0.15915494 + 0.5, asin(clamp(q.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 col = min(texture2D(uMap, uv).rgb * uGain, vec3(uClamp));
        // Blend only the lowest horizon sliver into distance haze so blue sky and clouds keep full depth.
        col = mix(col, uHaze * 0.94, smoothstep(0.06, -0.015, d.y) * 0.38);
        col = mix(col, uHaze * 0.88, smoothstep(0.0, -0.07, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
