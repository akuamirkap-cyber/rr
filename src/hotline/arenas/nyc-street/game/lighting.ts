import * as THREE from 'three';
import { normalizeV2Lighting, readV2Lighting, saveV2Lighting, type HarunaV2Lighting, type V2LightingSettings } from '../../rc-drift/pigeon/haruna-v2/lighting';
import { DEFAULT_LIGHTING, normalizeLighting, readLighting, saveLighting, type LightingState } from '../../rc-drift/pigeon/drive-lighting';
import { smoothstep } from '../../rc-drift/pigeon/haruna-v2/noise';
import { createHdrSkyMaterial, HDRI_SUN_PHI, type SkyAsset } from './skyHdr';
import { BLUE_SUN_AZIMUTH, BLUE_SUN_ELEVATION, type BlueSkyAsset } from './blueSky';

/**
 * Centralized Day Mode visual & performance calibration.
 * Night Mode, Dusk Mode, gameplay, physics, cameras, and HUD remain separate.
 */
export const DAY_CONFIG = {
  paint: {
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    metalness: 0.44,
    roughness: 0.25,
    envMapIntensity: 1.05,
    specularIntensity: 0.9,
    ior: 1.52,
  },
  tailLight: {
    colorHex: 0xc40000,
    emissiveHex: 0xc40000,
    coreColorHex: 0xff3b2c,
    coreEmissiveHex: 0xff2214,
    idleEmissive: 0.16,
    brakeEmissive: 1.45,
    coreIdleEmissive: 0.28,
    coreBrakeEmissive: 1.85,
    roughness: 0.14,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
    haloMaxAlpha: 0.36,
  },
  glass: {
    colorHex: 0x0c1219,
    metalness: 0.18,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    envMapIntensity: 1.68,
  },
  sun: {
    colorHex: 0xfff1d6,
    intensity: 4.25,
    hemiSkyHex: 0x9fc4ee,
    hemiGroundHex: 0x4b4238,
    hemiIntensity: 0.34,
    envIntensity: 0.72,
    hdrSkyGain: 0.86,
    hdrEnvGain: 0.84,
  },
  shadow: {
    radius: 3.6,
    bias: -0.00025,
    normalBias: 0.024,
    frustumHalf: 54,
  },
  road: {
    colorHex: 0x8a8680,
    roughness: 0.78,
    metalness: 0.02,
    normalScale: 0.28,
    envMapIntensity: 0.36,
    anisotropy: 16,
  },
  tone: {
    exposure: 1.0,
    saturation: 0.08,
    contrast: 0.07,
    brightness: 0.0,
    bloomIntensity: 0.16,
    bloomThreshold: 1.05,
    sharpenAmount: 0.24,
  },
  sharpness: {
    minPixelRatio: 1.5,
    maxPixelRatio: 2.0,
  },
  quality: {
    low: { pixelCap: 1.5, shadowMap: 2048, shadowEvery: 2, msaa: 0, anisotropy: 16, godRays: false, volumetric: false },
    medium: { pixelCap: 1.75, shadowMap: 2048, shadowEvery: 1, msaa: 2, anisotropy: 16, godRays: true, volumetric: false },
    high: { pixelCap: 2.0, shadowMap: 4096, shadowEvery: 1, msaa: 4, anisotropy: 16, godRays: true, volumetric: true },
  },
} as const;

/** Night-only calibration. Day values above are deliberately left untouched. */
export const NIGHT_CONFIG = {
  transitionSeconds: 2,
  sky: { zenith: '#0c1624', horizon: '#343442', fog: '#263348', fogScale: 0.9 },
  moon: { color: '#b3c6df', intensity: 0.37, sky: 0x8398b2, ground: 0x292936, ambient: 0.34 },
  environmentIntensity: 0.38,
  exposure: 0.94,
  street: { color: 0xffc37c, intensity: 36, distance: 37, height: 10.8, realLights: 8, visibleDistance: 420, fixtureEmission: 0.4, poolOpacity: 0.5, haloOpacity: 1, coreOpacity: 0.88, reflectionOpacity: 0.24 },
  headlights: { color: 0xffedd5, intensity: 80, range: 62, angle: 0.5, penumbra: 0.7 },
  trafficGlow: { headOpacity: 0.78, tailOpacity: 0.68, outerOpacity: 0.13, headRoadOpacity: 0.19, tailRoadOpacity: 0.26, beamOpacity: 0.14 },
  road: { color: 0x9297a0, roughness: 0.32, metalness: 0.08, envMapIntensity: 0.72, normalScale: 0.75 },
  windows: { emissiveIntensity: 1.22, litChance: 0.46, modernLitChance: 0.32 },
  cockpit: { skyFill: 0.42, sunFill: 0.16, bounce: 0.24, windshield: 0.2 },
  bloom: { threshold: 0.8, strength: 0.68, radius: 0.6 },
} as const;

/** Sun placement used with the golden-hour HDRI: degrees right of the driving direction, and light elevation. */
const HDRI_SUN_RIGHT_DEG = 48;
const HDRI_SUN_ELEVATION = 27;

/**
 * NYC Street lighting rig.
 *
 * The original Haruna sun, shadows and exposure are retained. The city uses
 * a clear-air horizon: distance scattering follows the sky's blue chroma,
 * rather than mixing green fog with warm concrete. Surface and volumetric
 * extinction are tuned together so Ultra does not reintroduce a grey veil.
 */
/** Same adjustable sun model as Mt. Haruna V3 (shared localStorage key, so both maps stay in sync). */
export type CityLightingSettings = V2LightingSettings;
export const CITY_LIGHTING: CityLightingSettings = { sunElevation: 42, sunAzimuth: 28, godRays: 1, fog: 1, wind: 1, exposure: 1, smoke: false };

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uZenith: { value: new THREE.Color('#4d94dc') },
      uHorizon: { value: new THREE.Color('#c4e3fc') },
      uSunColor: { value: new THREE.Color(1, 0.93, 0.8) },
      uSunGain: { value: 1 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      uniform vec3 uSunDir; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform float uSunGain;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunColor * uSunGain * (pow(s, 1800.0) * 60.0 + pow(s, 60.0) * 1.2 + pow(s, 8.0) * 0.35);
        if (d.y < 0.0) col = mix(uHorizon, uHorizon * 0.6, min(-d.y * 3.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

export type TimeOfDay = 'day' | 'dusk' | 'night';

/** Day sky look. "blue" = the new crisp blue sky with clouds (default). "classic" = the golden-hour HDRI. */
export type SkyStyle = 'blue' | 'classic';

export function createCityLighting(scene: THREE.Scene, renderer: THREE.WebGLRenderer, shadowSize = 2048, hdri?: SkyAsset, fogDensity = 0.0012, blueSky?: BlueSkyAsset, skyStyle: SkyStyle = 'blue') {
  let settings: CityLightingSettings = readV2Lighting();
  let state: LightingState = readLighting();
  let mood: TimeOfDay = 'day';
  let nightBlend = 0;
  let blendFrom = 0;
  let blendTo = 0;
  let blendStart = 0;

  const skyMat = skyMaterial();
  // Game frame: the road runs along +Z and the right-hand side is -X, so a sun 48 deg to the right sits at atan2(z, x) = 90 + 48.
  const hdriYaw = hdri ? HDRI_SUN_PHI - THREE.MathUtils.degToRad(90 + HDRI_SUN_RIGHT_DEG) : 0;
  const hdrSkyMat = hdri ? createHdrSkyMaterial(hdri.texture, hdriYaw, 24) : undefined;
  if (hdrSkyMat) hdrSkyMat.uniforms.uGain.value = DAY_CONFIG.sun.hdrSkyGain;
  const hdrEnvMat = hdri ? createHdrSkyMaterial(hdri.texture, hdriYaw, 7) : undefined;
  if (hdrEnvMat) hdrEnvMat.uniforms.uGain.value = DAY_CONFIG.sun.hdrEnvGain;
  // New default day sky: baked blue sky + clouds, sampled with the same dome shader as the HDRI.
  const blueSkyMat = blueSky ? createHdrSkyMaterial(blueSky.texture, 0, 1.25) : undefined;
  if (blueSkyMat) blueSkyMat.uniforms.uGain.value = 1.0;
  const blueEnvMat = blueSky ? createHdrSkyMaterial(blueSky.texture, 0, 1.1) : undefined;
  if (blueEnvMat) blueEnvMat.uniforms.uGain.value = 0.95;
  let style: SkyStyle = skyStyle;
  /** The textured sky for the current day mood, or undefined on dusk / night (the procedural dome is used). */
  const daySkyMat = () => {
    if (mood !== 'day') return undefined;
    if (style === 'classic') return hdrSkyMat ?? blueSkyMat;
    return blueSkyMat ?? hdrSkyMat;
  };
  const envMatFor = (active: THREE.ShaderMaterial | undefined) =>
    active === blueSkyMat ? blueEnvMat! : active === hdrSkyMat ? hdrEnvMat! : skyMat;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
  sky.name = 'NYC sky dome';
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  const baseFog = fogDensity;
  const fog = new THREE.FogExp2('#82aad8', baseFog);
  scene.fog = fog;
  const background = new THREE.Color('#82aad8');
  scene.background = background;

  const sun = new THREE.DirectionalLight(DAY_CONFIG.sun.colorHex, DAY_CONFIG.sun.intensity);
  sun.castShadow = true;
  const clampedShadow = Math.min(renderer.capabilities.maxTextureSize, shadowSize);
  sun.shadow.mapSize.set(clampedShadow, clampedShadow);
  const c = sun.shadow.camera;
  c.left = c.bottom = -DAY_CONFIG.shadow.frustumHalf;
  c.right = c.top = DAY_CONFIG.shadow.frustumHalf;
  c.near = 1;
  c.far = 480;
  c.updateProjectionMatrix();
  sun.shadow.bias = DAY_CONFIG.shadow.bias;
  sun.shadow.normalBias = DAY_CONFIG.shadow.normalBias;
  sun.shadow.radius = DAY_CONFIG.shadow.radius;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(DAY_CONFIG.sun.hemiSkyHex, DAY_CONFIG.sun.hemiGroundHex, DAY_CONFIG.sun.hemiIntensity);
  scene.add(hemi);

  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(18, 24, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.94, 0.82), transparent: true, depthWrite: false, fog: false }),
  );
  sunMesh.frustumCulled = false;
  sunMesh.layers.enable(2);

  const sunDir = new THREE.Vector3(0, 1, 0);
  const sunCol = new THREE.Color(DAY_CONFIG.sun.colorHex);
  // Avenue runs along +Z; azimuth 0 = straight down the avenue so god rays pour between the towers ahead.
  const startFwd = new THREE.Vector3(0, 0, 1);
  const startRight = new THREE.Vector3(-startFwd.z, 0, startFwd.x).normalize();

  let effectiveGodRays = settings.godRays;
  let effectiveVolDensity = 0.0021;
  let effectiveExposure = settings.exposure;

  function sync() {
    const fillScale = state.hemiOn ? state.hemi / 100 : 0;
    const directScale = state.dirOn ? state.dir / 100 : 0;
    const elDeg = mood === 'night' ? 24 : mood === 'dusk' ? Math.min(14, settings.sunElevation) : settings.sunElevation;
    const el = THREE.MathUtils.degToRad(elDeg);
    const az = THREE.MathUtils.degToRad(settings.sunAzimuth);

    sunDir
      .copy(startFwd).multiplyScalar(Math.cos(az) * Math.cos(el))
      .addScaledVector(startRight, Math.sin(az) * Math.cos(el))
      .add(new THREE.Vector3(0, Math.sin(el), 0))
      .normalize();

    const warm = smoothstep(4, 40, elDeg);
    const zen = new THREE.Color('#407fbc').lerp(new THREE.Color('#4d94dc'), warm);
    const hor = new THREE.Color('#d5dfee').lerp(new THREE.Color('#c4e3fc'), warm);
    sunCol.set(DAY_CONFIG.sun.colorHex);

    let sunIntensity = DAY_CONFIG.sun.intensity * (0.4 + 0.6 * smoothstep(-2, 25, elDeg)) * directScale;
    let hemiIntensity = DAY_CONFIG.sun.hemiIntensity * fillScale;
    const fogCol = hor.clone().lerp(zen, 0.12);
    let fogScale = Math.pow(settings.fog, 0.72);
    let raysScale = settings.godRays * directScale * 0.55;

    if (mood === 'dusk') {
      zen.set('#2d4d86');
      hor.set('#edbd99');
      sunCol.setRGB(1, 0.66, 0.42);
      fogCol.set('#bac0d4');
      sunIntensity *= 0.82;
      hemiIntensity = 0.48 * fillScale;
      fogScale *= 1.06;
      raysScale *= 1.25;
    }

    const active = daySkyMat();
    if (active === blueSkyMat) {
      // New default: noon blue sky with baked clouds. The sun sits higher (50 deg), shines harder, and the air
      // is clean, so the distance fog stays a thin light blue instead of the warm golden-hour haze.
      const az = THREE.MathUtils.degToRad(BLUE_SUN_AZIMUTH), el = THREE.MathUtils.degToRad(BLUE_SUN_ELEVATION);
      sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
      sunCol.setHex(0xfff3da);
      sunIntensity = DAY_CONFIG.sun.intensity * 1.2 * directScale;
      hemiIntensity = DAY_CONFIG.sun.hemiIntensity * 1.12 * fillScale;
      hemi.color.setHex(DAY_CONFIG.sun.hemiSkyHex);
      hemi.groundColor.setHex(DAY_CONFIG.sun.hemiGroundHex);
      fogCol.set('#9cc3e6');
      fogScale = Math.pow(settings.fog, 0.72) * 0.7;
      raysScale = settings.godRays * directScale * 0.08;
    } else if (active === hdrSkyMat) {
      // Classic option: warm daylight sun (#fff1d6) matched to the golden-hour sky HDRI.
      const az = THREE.MathUtils.degToRad(90 + HDRI_SUN_RIGHT_DEG), el = THREE.MathUtils.degToRad(HDRI_SUN_ELEVATION);
      sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
      sunCol.setHex(DAY_CONFIG.sun.colorHex);
      sunIntensity = DAY_CONFIG.sun.intensity * directScale;
      hemiIntensity = DAY_CONFIG.sun.hemiIntensity * fillScale;
      hemi.color.setHex(DAY_CONFIG.sun.hemiSkyHex);
      hemi.groundColor.setHex(DAY_CONFIG.sun.hemiGroundHex);
      fogCol.set('#8db2db');
      fogScale = Math.pow(settings.fog, 0.72);
      raysScale = settings.godRays * directScale * 0.12;
    } else {
      hemi.color.set(0xc3d6e2);
      hemi.groundColor.set(0x4a3b28);
    }
    if (nightBlend > 0) {
      zen.lerp(new THREE.Color(NIGHT_CONFIG.sky.zenith), nightBlend);
      hor.lerp(new THREE.Color(NIGHT_CONFIG.sky.horizon), nightBlend);
      fogCol.lerp(new THREE.Color(NIGHT_CONFIG.sky.fog), nightBlend);
      sunCol.lerp(new THREE.Color(NIGHT_CONFIG.moon.color), nightBlend);
      sunIntensity = THREE.MathUtils.lerp(sunIntensity, NIGHT_CONFIG.moon.intensity * directScale, nightBlend);
      hemiIntensity = THREE.MathUtils.lerp(hemiIntensity, NIGHT_CONFIG.moon.ambient * fillScale, nightBlend);
      hemi.color.lerp(new THREE.Color(NIGHT_CONFIG.moon.sky), nightBlend);
      hemi.groundColor.lerp(new THREE.Color(NIGHT_CONFIG.moon.ground), nightBlend);
      fogScale = THREE.MathUtils.lerp(fogScale, NIGHT_CONFIG.sky.fogScale, nightBlend);
      raysScale *= 1 - nightBlend;
    }
    sky.material = active ?? skyMat;
    if (active) active.uniforms.uHaze.value.copy(fogCol);
    if (active !== blueSkyMat && hdrSkyMat) hdrSkyMat.uniforms.uHaze.value.copy(fogCol);
    if (blueEnvMat) blueEnvMat.uniforms.uHaze.value.copy(fogCol);

    sun.color.copy(sunCol);
    sun.intensity = sunIntensity;
    if ('intensity' in sun.shadow) (sun.shadow as unknown as { intensity: number }).intensity = state.shadow / 100;
    hemi.intensity = hemiIntensity;

    skyMat.uniforms.uSunDir.value.copy(sunDir);
    skyMat.uniforms.uSunColor.value.copy(sunCol);
    skyMat.uniforms.uSunGain.value = 1 - nightBlend;
    skyMat.uniforms.uZenith.value.copy(zen);
    skyMat.uniforms.uHorizon.value.copy(hor);

    fog.density = baseFog * fogScale;
    fog.color.copy(fogCol);
    background.copy(fogCol);

    effectiveGodRays = raysScale;
    effectiveVolDensity = (active ? 0.0005 : 0.0018) * (0.22 + 0.78 * fogScale);
    effectiveExposure = THREE.MathUtils.lerp(DAY_CONFIG.tone.exposure, NIGHT_CONFIG.exposure, nightBlend) * settings.exposure * (active === blueSkyMat ? 1.06 : 1);
    renderer.toneMappingExposure = effectiveExposure;
    scene.environmentIntensity = THREE.MathUtils.lerp(active ? DAY_CONFIG.sun.envIntensity : 0.45, NIGHT_CONFIG.environmentIntensity, nightBlend);
    (sunMesh.material as THREE.MeshBasicMaterial).color.copy(sunCol);
  }

  // PMREM sky environment: car paint & dark glass clearly reflect the real daylight sky and clouds.
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  sync();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), envMatFor(daySkyMat()));
  envScene.add(envSky);
  let envRT = pm.fromScene(envScene, 0.025);
  scene.environment = envRT.texture;
  scene.environmentIntensity = daySkyMat() ? DAY_CONFIG.sun.envIntensity : 0.45;
  envSky.geometry.dispose();
  pm.dispose();

  function rebuildEnvironment() {
    const gen = new THREE.PMREMGenerator(renderer);
    const es = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), envMatFor(daySkyMat()));
    es.add(m);
    const next = gen.fromScene(es, 0.025);
    envRT.dispose();
    envRT = next;
    scene.environment = envRT.texture;
    scene.environmentIntensity = daySkyMat() ? DAY_CONFIG.sun.envIntensity : 0.45;
    m.geometry.dispose();
    gen.dispose();
  }

  const fwdVec = new THREE.Vector3();
  const centreVec = new THREE.Vector3();
  const lzVec = new THREE.Vector3();
  const lxVec = new THREE.Vector3();
  const lyVec = new THREE.Vector3();
  const snappedVec = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  function update(carPos: THREE.Vector3, viewPos: THREE.Vector3, yaw: number, viewDir?: THREE.Vector3) {
    if (nightBlend !== blendTo) {
      const t = THREE.MathUtils.clamp((performance.now() - blendStart) / (NIGHT_CONFIG.transitionSeconds * 1000), 0, 1);
      nightBlend = THREE.MathUtils.lerp(blendFrom, blendTo, t * t * (3 - 2 * t));
      if (t === 1) {
        nightBlend = blendTo;
        rebuildEnvironment();
      }
      sync();
    }
    sky.position.copy(viewPos);
    sunMesh.position.copy(viewPos).addScaledVector(sunDir, 800);
    sunMesh.updateMatrixWorld(true);

    if (viewDir) fwdVec.copy(viewDir);
    else {
      fwdVec.subVectors(carPos, viewPos);
      if (fwdVec.lengthSq() < 0.25) fwdVec.set(Math.sin(yaw), 0, Math.cos(yaw));
    }
    fwdVec.y = 0;
    if (fwdVec.lengthSq() < 1e-4) fwdVec.set(Math.sin(yaw), 0, Math.cos(yaw));
    fwdVec.normalize();

    // Texel-snapped shadow frustum centred 38 m ahead of the eye (V3 behaviour).
    centreVec.copy(viewPos).addScaledVector(fwdVec, 38);
    const cam = sun.shadow.camera;
    const span = cam.right - cam.left;
    const texel = span / sun.shadow.mapSize.x;
    lzVec.copy(sunDir);
    lxVec.crossVectors(worldUp, lzVec).normalize();
    lyVec.crossVectors(lzVec, lxVec).normalize();
    const px = Math.round(centreVec.dot(lxVec) / texel) * texel;
    const py = Math.round(centreVec.dot(lyVec) / texel) * texel;
    const pz = centreVec.dot(lzVec);
    snappedVec.copy(lxVec).multiplyScalar(px).addScaledVector(lyVec, py).addScaledVector(lzVec, pz);
    sun.target.position.copy(snappedVec);
    sun.position.copy(snappedVec).addScaledVector(sunDir, 250);
    sun.target.updateMatrixWorld();
    // NOTE: shadow map refresh is driven by the engine (every 2nd frame) to keep frame time low.
  }

  const api = {
    scene,
    hemi,
    dir: sun,
    dome: sky,
    background,
    fog,
    sunMesh,
    sunDirection: sunDir,
    hasDaylightAtmosphere: true,
    hdri: !!hdri,
    get sunGain() { return mood === 'day' ? 1 : 0.2; },
    get mood() { return mood; },
    get godRaysStrength() { return effectiveGodRays; },
    get volDensity() { return effectiveVolDensity; },
    get exposure() { return effectiveExposure; },
    get sunColor() { return sunCol; },
    get settings() { return settings; },
    get state() { return state; },
    setMood(next: TimeOfDay) {
      blendFrom = nightBlend;
      blendTo = next === 'night' ? 1 : 0;
      blendStart = performance.now();
      mood = next;
      sync(); rebuildEnvironment();
    },
    /** Switch the day sky: "blue" (new default) or "classic" (golden-hour HDRI). Dusk and night are untouched. */
    setSkyStyle(next: SkyStyle) {
      style = next;
      sync(); rebuildEnvironment();
    },
    get skyStyle() { return style; },
    get nightBlend() { return nightBlend; },
    /** Sun angle / god rays / fog / exposure — persisted to the shared Haruna V3 key. */
    applyV2(next: Partial<CityLightingSettings>) {
      settings = normalizeV2Lighting({ ...settings, ...next });
      saveV2Lighting(settings);
      sync();
      return settings;
    },
    /** Hemisphere / sun / shadow percentages (the launcher's "Pencahayaan" sliders). */
    apply(next: Partial<LightingState>) {
      state = normalizeLighting({ ...state, ...next });
      saveLighting(state);
      sync();
      return state;
    },
    resetAll() {
      settings = { ...CITY_LIGHTING };
      state = { ...DEFAULT_LIGHTING };
      saveV2Lighting(settings); saveLighting(state);
      sync(); rebuildEnvironment();
    },
    rebuildEnvironment,
    update,
    dispose() {
      scene.environment = null;
      envRT.dispose();
      (sunMesh.material as THREE.Material).dispose();
      sunMesh.geometry.dispose();
      sky.geometry.dispose();
      skyMat.dispose();
      hdrSkyMat?.dispose(); hdrEnvMat?.dispose(); hdri?.dispose();
      blueSkyMat?.dispose(); blueEnvMat?.dispose(); blueSky?.dispose();
    },
  };
  return api;
}

export type CityLighting = ReturnType<typeof createCityLighting>;
/** The V3 composer only touches the members shared with Haruna V2 lighting, so this cast is safe. */
export const asHarunaLighting = (l: CityLighting) => l as unknown as HarunaV2Lighting;
