import * as THREE from 'three';
import { loadPlayerModel } from '../../../../game/playerModel';
import { calcSimFovDeg, sanitizeCockpit, type Car, type CockpitSettings, type Preferences } from '../../../../catalog';
import { createCloseChase } from '../../../../game/chaseRig';
import { createDriverCamera, smoothNoise, type DriverCamMotion } from './driverCamera';
import { createImpactFeel, type ImpactMotion } from './impactFeel';
import { suspensionClassFor } from './chassisSuspension';
import { baseChassis, tuningFor } from '../../../../game/chassis';
import { mountHotlineDriver } from '../../../../steering/hotlineDriver';
import { installSportInterior } from '../../../cockpit/sportInterior';
import { createRallyCarModel, type RallyModel } from '../../rc-drift/pigeon/rally-model.js';
import { readBuild } from '../../rc-drift/pigeon/rally-config';
import { CAR_SCALE } from '../../rc-drift/pigeon/rmx-drift-adapter';
import { createStreetRoad, createStreetMaple } from './streetAssets';
import { createHarunaV2Post } from '../../rc-drift/pigeon/haruna-v2/post';
import { GroundKind, type GroundAt } from '../../rc-drift/pigeon/pigeon-world/suspension';
import { createBmwDriveAudio } from '../../rc-drift/pigeon/bmw/sound';
import { createDriftEffects } from '../../rc-drift/pigeon/drift-effects';
import { batchRigidParts } from '../../rc-drift/pigeon/render-batching';
import type { LightingState } from '../../rc-drift/pigeon/drive-lighting';
import { asHarunaLighting, createCityLighting, DAY_CONFIG, NIGHT_CONFIG, type CityLightingSettings, type SkyStyle, type TimeOfDay } from './lighting';
import { createNightVisuals } from './nightVisuals';
export { DAY_CONFIG };
import { createCity, createCityMaterials, type City } from './city';
import { createHighway } from './highway';
import { loadGoldenSky } from './skyHdr';
import { loadBlueSky, type BlueSkyAsset } from './blueSky';
import { createCrossTraffic, createTraffic, type CrossTraffic, type Traffic, type TrafficEvent } from './traffic';
import { acquireCivilianFleet } from './trafficModel';
import { makeContactShadow } from './trafficShadow';
import { FrameGovernor, QUALITY_PROFILES, detectQuality, type PerfSnapshot, type PerformanceSettings, type QualityTier } from './performance';
import { createSfx } from './sfx';
import { BASE_MAX, createStreetCar, NITRO_MAX, SPEEDO_KMH } from './driftCar';
import { createNycCockpitUpgrades, type SpeedoStyle } from './gtCockpit';
import { applyCurvedWorld, createCurveWorldController, patchObjectCurvedWorld, type CurveWorldMode } from './curveWorld';

export type Scenery = 'highway' | 'avenue';
export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'far';
export type HandPoseMode = 'window' | 'wheel';
export type GamePhase = 'ready' | 'running' | 'paused' | 'wrecked';

export type Telemetry = {
  vip: 'inactive'|'active'|'complete'|'failed';
  phase: GamePhase;
  kmh: number;
  nitro: number;        // 0..100
  nitroActive: boolean;
  health: number;       // 0..100
  score: number;
  distance: number;     // metres
  time: number;         // seconds
  combo: number;
  nearMisses: number;
  overtakes: number;
  crashes: number;
  gear: string;
  rpm: number;          // 0..1
  camera: CameraMode;
  mood: TimeOfDay;
  topSpeed: number;     // km/h reached this run
  best: number;
  slipDeg: number;
  drifting: boolean;
  driftPoints: number;  // pending (un-banked) drift score
  driftBanked: number;  // total banked drift score this run
  handbrake: boolean;
  /** Live renderer budget — shown in the HUD and the performance panel. */
  perf: PerfSnapshot;
};

export type GameEvent =
  | {type:'vip';success:boolean}
  | { type: 'nearMiss'; points: number; combo: number; oncoming: boolean }
  | { type: 'crash'; damage: number; headOn: boolean }
  | { type: 'scrape' }
  | { type: 'nitro'; on: boolean }
  | { type: 'drift'; points: number; lost: boolean; seconds: number }
  | { type: 'wrecked'; score: number; best: boolean }
  | { type: 'milestone'; distance: number };

export type Input = { steer: number; brake: boolean; nitro: boolean; power: boolean; handbrake: boolean };

export type LightingSnapshot = { v2: CityLightingSettings; state: LightingState };

export type Engine = {
  start(): void;
  restart(): void;
  pause(p: boolean): void;
  setInput(patch: Partial<Input>): void;
  camera(mode: CameraMode): void;
  cycleCamera(): CameraMode;
  mood(next: TimeOfDay): void;
  cycleMood(): TimeOfDay;
  /** Day sky look ("blue" = crisp blue with clouds, default | "classic" = golden-hour HDRI). */
  sky(next?: SkyStyle): SkyStyle;
  sound(on: boolean): void;
  /** Master volume 0..1 shared by the engine model + SFX (mute is independent). */
  volume(v: number): void;
  /** Steering sensitivity 0.7..1.6 (1 = default physical lock). */
  steering(v: number): number;
  /** Switch speedometer style ('classic' default | 'gt' twin-dial option). */
  speedoStyle(style: SpeedoStyle): SpeedoStyle;
  /** Subway Surfers–style Curved World horizon bending ('normal' default | 'cinematic' | 'off'). */
  curveWorld(mode?: CurveWorldMode): CurveWorldMode;
  /** Cockpit left-arm pose ('window' casual left-window rest DEFAULT | 'wheel' 2-hands grip). */
  handPose(mode?: HandPoseMode): HandPoseMode;
  /** Sim-racing cockpit camera calibration (FOV calculator, seat offset/pitch, Lock-to-Horizon, Look-to-Apex, G-force). */
  cockpit(next?: Partial<CockpitSettings>): CockpitSettings;
  /** Exact live speed & engine RPM for the 60 fps speedometer, read straight from physics. */
  speed(): {
    kmh: number;
    forwardKmh: number;
    baseKmh: number;
    maxKmh: number;
    ratio: number;
    gear: string;
    rpm: number;
    rpmActual: number;
    nitro: number;
    nitroActive: boolean;
    distanceKm: number;
  };
  unlockAudio(): void;
  lighting(): LightingSnapshot;
  setSun(next: Partial<CityLightingSettings>): LightingSnapshot;
  setLightLevels(next: Partial<LightingState>): LightingSnapshot;
  resetLighting(): LightingSnapshot;
  /** Runtime quality controls (safe to call while driving). */
  performance(): PerfSnapshot;
  setPerformance(next: Partial<PerformanceSettings>): PerfSnapshot;
  resize(): void;
  dispose(): void;
};

const NITRO_DRAIN = 18;       // units/s (full tank ≈ 5.6 s)
const NITRO_PASSIVE = 1.4;    // units/s
const BEST_KEY = 'nyc-street.best.v1';
const PHYS_STEP = 1 / 120;
const COCKPIT_LAYER = 2;

function readBest() { try { return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0); } catch { return 0; } }
function writeBest(v: number) { try { localStorage.setItem(BEST_KEY, String(Math.floor(v))); } catch { /* optional */ } }

const groundAt: GroundAt = (_x, _z, out) => {
  const g = out ?? { y: 0, kind: GroundKind.Asphalt };
  g.y = 0; g.kind = GroundKind.Asphalt;
  return g;
};

export async function createEngine(
  host: HTMLDivElement,
  callbacks: { onTelemetry: (t: Telemetry) => void; onEvent: (e: GameEvent) => void; onProgress: (label: string, pct: number) => void },
  signal: AbortSignal,
  opts: { sound: boolean; headlights: boolean; body?: Car['id']; traffic?:Preferences['traffic']; camera?: CameraMode; mood?: TimeOfDay; sky?: SkyStyle; performance?: PerformanceSettings; volume?: number; steering?: number; speedoStyle?: SpeedoStyle; curveWorld?: CurveWorldMode; handPose?: HandPoseMode; scenery?: Scenery; cockpit?: Partial<CockpitSettings> },
): Promise<Engine | undefined> {
  await Promise.resolve();
  if (signal.aborted) return;
  callbacks.onProgress('Memuat kendaraan pilihan...',0.01);
  // Validate the selected body before allocating the city or a WebGL context.
  // Some archived showroom selections have no GLB in the distributed ZIP.
  // The built-in Rally body keeps the race playable instead of aborting loading.
  const playerSkin=opts.body?await loadPlayerModel(opts.body).catch(error => {
    console.warn(`Model ${opts.body} unavailable; using the built-in rally body.`, error);
    return undefined;
  }):undefined;
  if(signal.aborted){playerSkin?.dispose();return;}
  callbacks.onProgress('Memuat armada kendaraan GLB...', 0.02);
  let fleet:Awaited<ReturnType<typeof acquireCivilianFleet>>;
  try{fleet=await acquireCivilianFleet();}catch(error){playerSkin?.dispose();throw error;}
  if(signal.aborted){fleet.release();playerSkin?.dispose();return;}

  // ---- Renderer / performance budget ----
  // The composer resolves the final image, so MSAA on the default framebuffer
  // would allocate an extra full-resolution buffer for nothing.
  let renderer:THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false }); }
  catch(error){fleet.release();playerSkin?.dispose();throw error;}
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const softwareGpu = /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(gpuName);
  const compactGpu = window.matchMedia('(pointer: coarse)').matches;
  const requestedQuality = opts.performance?.quality ?? detectQuality();
  let perfSettings: PerformanceSettings = {
    quality: softwareGpu ? 'balanced' : requestedQuality,
    lock60: opts.performance?.lock60 ?? true,
    adaptive: opts.performance?.adaptive ?? true,
  };
  let renderScale = 1;
  let drawCalls = 0;

  const qualityProfile = () => QUALITY_PROFILES[perfSettings.quality];
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DAY_CONFIG.tone.exposure;
  renderer.shadowMap.enabled = !softwareGpu;
  renderer.domElement.dataset.renderPath=softwareGpu?'software-balanced':'hardware';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.setPixelRatio(softwareGpu ? 1 : Math.min(DAY_CONFIG.sharpness.maxPixelRatio, Math.max(DAY_CONFIG.sharpness.minPixelRatio, Math.min(window.devicePixelRatio || 1.5, qualityProfile().pixelCap))));
  // Keep counters for the whole composited frame instead of the last pass.
  renderer.info.autoReset = false;
  renderer.domElement.setAttribute('aria-label', 'NYC street racing 3D');
  renderer.domElement.style.display = 'block';
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  callbacks.onProgress('Menyalakan matahari Manhattan (rig Haruna V3)…', 0.05);
  const shadowSize = softwareGpu ? 512 : compactGpu ? 1024 : qualityProfile().shadowMap;
  const highway = (opts.scenery ?? 'highway') === 'highway';
  renderer.domElement.dataset.scenery = highway ? 'highway' : 'avenue';
  let hdri: Awaited<ReturnType<typeof loadGoldenSky>>;
  let blueSky: BlueSkyAsset | undefined;
  if (highway) {
    callbacks.onProgress('Memuat langit (biru berawan + golden hour)…', 0.045);
    [hdri, blueSky] = await Promise.all([loadGoldenSky(), loadBlueSky()]);
  } else {
    blueSky = await loadBlueSky();
  }
  const lighting = createCityLighting(scene, renderer, shadowSize, hdri, highway ? 0.0005 : 0.0012, blueSky, opts.sky ?? 'blue');
  const staged: (() => void)[] = [() => playerSkin?.dispose(), () => fleet.release(), () => { renderer.domElement.remove(); renderer.dispose(); renderer.forceContextLoss(); }, () => lighting.dispose()];
  function cancelled() {
    if (!signal.aborted) return false;
    staged.reverse().forEach(dispose => dispose()); staged.length=0;
    return true;
  }
  async function stagedLoad<T>(load:Promise<T>):Promise<T> {
    try{return await load;}catch(error){
      for(const dispose of staged.splice(0).reverse()){try{dispose();}catch{/* Continue releasing partial resources. */}}
      throw error;
    }
  }

  // Adaptive resolution: fewer pixels before lower-quality textures.
  const governor = new FrameGovernor(
    () => perfSettings.adaptive,
    step => {
      const profile = QUALITY_PROFILES[perfSettings.quality];
      if (step > 0) {
        if (renderScale > profile.minScale + 0.02) {
          renderScale = Math.max(profile.minScale, renderScale - 0.08);
          resize();
          return true;
        }
        if (perfSettings.quality !== 'balanced') {
          perfSettings = { ...perfSettings, quality: perfSettings.quality === 'ultra' ? 'high' : 'balanced' };
          applyQuality();
          return true;
        }
        return false;
      }
      if (renderScale < 1) {
        renderScale = Math.min(1, renderScale + 0.04);
        resize();
        return true;
      }
      return false;
    },
  );

  const camera = new THREE.PerspectiveCamera(58, 1, highway ? 0.3 : 0.1, highway ? 6000 : 12000);
  const cockpitCamera = new THREE.PerspectiveCamera(60, 1, 0.032, highway ? 4500 : 12000);
  cockpitCamera.layers.set(COCKPIT_LAYER);
  const mirrorCamera = new THREE.PerspectiveCamera(34, 3.09, 0.25, highway ? 4500 : 12000);
  mirrorCamera.layers.set(COCKPIT_LAYER);
  const mirrorTarget = new THREE.WebGLRenderTarget(softwareGpu?192:512, softwareGpu?64:168, { depthBuffer: true });
  staged.push(() => mirrorTarget.dispose());
  mirrorTarget.texture.colorSpace = THREE.SRGBColorSpace;
  mirrorTarget.texture.generateMipmaps = false;
  mirrorTarget.texture.wrapS = THREE.RepeatWrapping;
  mirrorTarget.texture.repeat.x = -1; mirrorTarget.texture.offset.x = 1;
  scene.add(camera);

  callbacks.onProgress('Mengaspal avenue (tekstur HD V3)…', 0.15);
  await new Promise(r => setTimeout(r, 0));
  if (cancelled()) return;
  // Textures stay 2048 px HD. Capping anisotropy at 8 cuts texture sampling
  // cost at grazing angles while being indistinguishable in the chase camera.
  const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), qualityProfile().anisotropy);
  const v3 = createStreetRoad(aniso);
  staged.push(() => v3.dispose());
  callbacks.onProgress('Membangun pencakar langit…', 0.3);
  await new Promise(r => setTimeout(r, 0));
  const cityMats = createCityMaterials(v3, aniso);
  callbacks.onProgress('Menanam pohon Haruna V3…', 0.26);
  await new Promise(r => setTimeout(r, 0));
  const v2Tex = createStreetMaple(aniso);
  const treeAsset = v2Tex.asset;
  callbacks.onProgress(highway ? 'Membangun skyline Manhattan, East River, dan jembatan…' : 'Membangun pencakar langit…', 0.3);
  const city: City = highway ? createHighway(scene, cityMats, treeAsset, fleet) : createCity(scene, cityMats, treeAsset);
  staged.push(() => { city.dispose(); treeAsset.templates.forEach(t => { t.leaves.dispose(); t.bark?.dispose(); }); v2Tex.dispose(); });
  const nightVisuals = createNightVisuals(scene, highway, perfSettings.quality);
  staged.push(() => nightVisuals.dispose());
  if (cancelled()) return;

  // 2× the original avenue density (18 → 38 cars) and 2× intersection traffic.
  // Both traffic streams share one decoded library of detailed civilian GLBs.
  // Only the appropriate distance mesh is drawn; density and AI are unchanged.
  const densityFactor=opts.traffic==='light'?.66:opts.traffic==='dense'?1.4:1;
  const trafficCount = Math.max(8,Math.round((softwareGpu ? 12 : compactGpu ? Math.min(30, qualityProfile().traffic) : qualityProfile().traffic)*densityFactor));
  const traffic: Traffic = await createTraffic(scene, trafficCount, (done, total) => callbacks.onProgress(`Mengisi lalu lintas ${done}/${total} mobil…`, 0.34 + 0.38 * done / total),fleet);
  staged.push(() => traffic.dispose());
  if (cancelled()) return;
  const crossCount = highway ? 0 : Math.max(2,Math.round((softwareGpu ? 4 : compactGpu ? Math.min(9, qualityProfile().crossTraffic) : qualityProfile().crossTraffic)*densityFactor));
  const crossTraffic: CrossTraffic = await createCrossTraffic(scene, crossCount, (done, total) => callbacks.onProgress(`Mobil perempatan ${done}/${total}…`, 0.72 + 0.16 * done / total),fleet);
  staged.push(() => crossTraffic.dispose());
  if (cancelled()) return;

  // Drift smoke + rubber marks straight from PRODRIFT, bent cleanly with the Curved World road
  const effects = createDriftEffects(THREE);
  patchObjectCurvedWorld(effects.root);
  scene.add(effects.root);
  const curveCtrl = createCurveWorldController(highway ? 'off' : opts.curveWorld ?? 'normal');

  // ---- Speed streaks (wind) ----
  const STREAKS = 90;
  const streakGeo = new THREE.PlaneGeometry(0.04, 1);
  const streakMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const streaks = new THREE.InstancedMesh(streakGeo, streakMat, STREAKS);
  streaks.frustumCulled = false;
  const streakPos = Array.from({ length: STREAKS }, () => new THREE.Vector3((Math.random() - 0.5) * 16, Math.random() * 6 + 0.3, Math.random() * 40));
  scene.add(streaks);

  // Everything built so far is visible from inside the cabin (cockpit layer), exactly like the studio does for its courses.
  scene.traverse(o => o.layers.enable(COCKPIT_LAYER));

  callbacks.onProgress('Memanggil mobil pemain dari garasi…', 0.9);
  await new Promise(r => setTimeout(r, 0));
  let currentHandPose: HandPoseMode = opts.handPose ?? 'window';
  const car: RallyModel = createRallyCarModel({
    THREE,
    build: readBuild(),
    headlights: opts.headlights,
    leftArmWindow: currentHandPose === 'window',
    apexCockpit: true,
    canvasFactory: softwareGpu ? (w,h) => { const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d',{willReadFrequently:true});return c; } : undefined,
  });
  car.scale.setScalar(CAR_SCALE);
  car.rotation.order = 'YXZ';
  car.traverse(node => { const m = node as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  const cabinTrim = installSportInterior(car);

  let cabinSky: THREE.HemisphereLight;
  let cabinSun: THREE.DirectionalLight;
  let cabinBounce: THREE.PointLight;
  let cabinWindshield: THREE.PointLight;
  function cockpitLights(model: RallyModel) {
    // The first-person camera renders only the cockpit layer, so that layer gets its own bright daylight rig.
    const skyFill = new THREE.HemisphereLight(0xeaf4ff, 0x7a6248, 1.62);
    skyFill.layers.set(COCKPIT_LAYER); model.add(skyFill);
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.35);
    sun.position.set(.22, 2.26, 1.14); sun.target.position.set(.47, 1.168, -.193);
    sun.layers.set(COCKPIT_LAYER); model.add(sun, sun.target);
    const bounce = new THREE.PointLight(0xf3f7ff, .56, 2.55, 1.55);
    bounce.layers.set(COCKPIT_LAYER); bounce.position.set(.248, 1.729, -.412); model.add(bounce);
    const windshieldFill = new THREE.PointLight(0xffe4bc, .44, 2.7, 1.65);
    windshieldFill.layers.set(COCKPIT_LAYER); windshieldFill.position.set(.48, 1.46, .49); model.add(windshieldFill);
    cabinSky = skyFill; cabinSun = sun; cabinBounce = bounce; cabinWindshield = windshieldFill;
  }
  function enableCabin(model: RallyModel) {
    // Remove the old boxy interior rear-view mirror & stem BEFORE rigid batching so zero polygons remain.
    for (const oldPart of ['cabinMirror', 'interiorMirrorStem']) {
      const node = model.getObjectByName(oldPart);
      node?.parent?.remove(node);
    }
    for (const part of ['cabin', 'hood', 'mirrors', 'evoHeritageDecals', 'classicHeritageDecals', 'evoRallyDecals', 'classicRallyDecals']) {
      model.getObjectByName(part)?.traverse(object => object.layers.enable(COCKPIT_LAYER));
    }
    model.getObjectByName('lights')?.traverse(object => { if ((object as THREE.PointLight).isPointLight) object.layers.enable(COCKPIT_LAYER); });
    cockpitLights(model);
    // Interior blackout shell (cockpit layer only): an unlit matte floor + dash backer so the road
    // and asphalt can never show through the gaps between the steering column, pedals and floor.
    const shellMat = new THREE.MeshBasicMaterial({ color: 0x0a0b0e, fog: false, side: THREE.DoubleSide });
    const shell = new THREE.Group();
    shell.name = 'cockpit blackout shell';
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.7), shellMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.52, -0.12);
    const dashBacker = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 1.06), shellMat);
    dashBacker.position.set(0, 0.78, 0.86);
    dashBacker.rotation.set(-0.22, Math.PI, 0);
    const tunnel = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.9), shellMat);
    tunnel.rotation.x = -Math.PI / 2;
    tunnel.position.set(0, 0.62, -0.35);
    const kickLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.1), shellMat);
    kickLeft.rotation.set(0, Math.PI / 2, 0); kickLeft.position.set(-0.78, 0.78, 0.55);
    const kickRight = kickLeft.clone();
    kickRight.position.x = 0.78;
    const doorLeft = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), shellMat);
    doorLeft.rotation.set(0, Math.PI / 2, 0); doorLeft.position.set(-1.094, 0.72, -0.25);
    const doorRight = doorLeft.clone();
    doorRight.position.x = 1.094;
    shell.add(floor, dashBacker, tunnel, kickLeft, kickRight, doorLeft, doorRight);
    shell.traverse(object => object.layers.set(COCKPIT_LAYER));
    model.add(shell);
    batchRigidParts(model);
  }
  enableCabin(car);
  const apexDriver = await stagedLoad(mountHotlineDriver(car, COCKPIT_LAYER, renderer.domElement));
  staged.push(() => apexDriver.dispose());
  if (cancelled()) return;
  callbacks.onProgress('Memasang bodi dan material mobil...', 0.96);
  const chassis=playerSkin?.chassis??baseChassis, profile=tuningFor(opts.body);
  const chaseRig=createCloseChase();
  // Driver-head dynamics: G-force head inertia, look-to-apex, road/kerb vibration, dynamic FOV.
  const driverCam = createDriverCamera();
  // Collision feel: directional head jolt, rotational jolt, FOV punch, post FX timing and hit-stop.
  const impactFeel = createImpactFeel();
  renderer.domElement.dataset.playerBody=opts.body??'group-b';
  renderer.domElement.dataset.chassis=JSON.stringify(chassis);
  renderer.domElement.dataset.trafficModels=[...new Set(traffic.cars.map(c=>c.car.userData.modelId))].join(',');
  const playerShadowHost = new THREE.Group();
  playerShadowHost.name = 'PlayerContactShadowHost';
  // Two-layer grounded shadow: a wide soft penumbra plus a dense contact core under the body.
  const playerShadowMesh = makeContactShadow(
    playerSkin ? chassis.width * 1.55 : 3.2,
    playerSkin ? chassis.length * 1.5 : 5.6,
    0.5,
  );
  const playerContactCore = makeContactShadow(
    playerSkin ? chassis.width * 1.04 : 2.1,
    playerSkin ? chassis.length * 1.06 : 4.0,
    0.95,
  );
  // Independent materials so the player's shadow can react to suspension lift without touching the shared traffic materials.
  playerShadowMesh.material = applyCurvedWorld((playerShadowMesh.material as THREE.Material).clone() as THREE.MeshBasicMaterial)!;
  playerContactCore.material = applyCurvedWorld((playerContactCore.material as THREE.Material).clone() as THREE.MeshBasicMaterial)!;
  playerContactCore.position.y = 0.024;
  playerContactCore.renderOrder = 2;
  playerShadowHost.add(playerShadowMesh, playerContactCore);
  scene.add(playerShadowHost);
  if (playerSkin) {
    // Reflect the real Day HDRI sky & clouds (scene.environment).
    playerSkin.materials.forEach(material => {
      if (material instanceof THREE.MeshStandardMaterial) {
        const surf = material.userData.surface;
        material.envMap = null;
        material.envMapIntensity = surf === 'paint'
          ? DAY_CONFIG.paint.envMapIntensity
          : surf === 'glass' || /window|glass/i.test(material.name)
            ? DAY_CONFIG.glass.envMapIntensity
            : 0.28;
      }
    });
    scene.add(playerSkin.root);
  }
  if (cancelled()) return;
  staged.length=0;

  // Attach the new rounded-stadium rear-view mirror + optional GT speedometer inside the classic cockpit.
  const cockpitUpgrades = createNycCockpitUpgrades(car, COCKPIT_LAYER, CAR_SCALE, opts.speedoStyle ?? 'classic');

  scene.add(car);
  const roadHeadlights = new THREE.SpotLight(NIGHT_CONFIG.headlights.color, 0, NIGHT_CONFIG.headlights.range, NIGHT_CONFIG.headlights.angle, NIGHT_CONFIG.headlights.penumbra, 2);
  roadHeadlights.layers.enable(COCKPIT_LAYER);
  roadHeadlights.target.layers.enable(COCKPIT_LAYER);
  scene.add(roadHeadlights, roadHeadlights.target);
  let lampsActive = opts.headlights;
  car.userData.setHeadlights(lampsActive);

  // CPU-backed WebGL cannot afford a second full-resolution bloom/SMAA chain.
  // Keep the genuine 3D scene and APEX rig, but spend its budget on one pass.
  const post = softwareGpu ? {
    quality:'balanced' as QualityTier,
    setQuality(){},
    setNightMix(_mix: number){},
    setImpactFx(_dark: number){},
    setSpeedBlur(_v: number, _glassMask: number){},
    render(s:THREE.Scene,c:THREE.Camera){renderer.render(s,c);},
    dispose(){},
  } : createHarunaV2Post(
    renderer, scene, camera, asHarunaLighting(lighting), groundAt,
    softwareGpu || compactGpu, true, perfSettings.quality,
  );

  /**
   * Applies a render tier without touching any HD texture/geometry:
   * - balanced: bloom + SMAA only, no volumetric/god rays/sharpen
   * - high: bloom + sharper image, 2× MSAA
   * - ultra: full V3 atmosphere, 4× MSAA
   * Sun shadows, resolution cap and effect passes follow automatically.
   */
  function applyQuality(tier?: QualityTier) {
    if (tier) perfSettings = { ...perfSettings, quality: tier };
    post.setQuality(perfSettings.quality);
    renderScale = 1;
    renderer.shadowMap.needsUpdate = true;
    resize();
  }
  const audio = createBmwDriveAudio();
  audio.setEnabled(opts.sound);
  audio.setVolume(opts.volume ?? 0.5);
  audio.setDrivetrain({ engine: 's63', trans: 'dct' });
  const sfx = createSfx();
  sfx.setEnabled(opts.sound);
  sfx.setVolume(opts.volume ?? 0.5);

  // ---- State ----
  const sim = createStreetCar(chassis, profile, suspensionClassFor(opts.body));
  let vip:Telemetry['vip']=opts.body==='limousine'?'active':'inactive';
  const S = sim.state;
  let phase: GamePhase = 'ready';
  let cameraMode: CameraMode = opts.camera ?? 'chase';
  let mood: TimeOfDay = opts.mood ?? 'day';
  let lastNonNightMood: TimeOfDay = mood === 'night' ? 'day' : mood;
  const input: Input = { steer: 0, brake: false, nitro: false, power: false, handbrake: false };
  // Player-tuned input gain. It scales the keyboard/steer command, not the car's
  // physical lock, so max grip and NOS stability stay identical for everyone.
  let steeringSensitivity = THREE.MathUtils.clamp(opts.steering ?? 1.15, 0.7, 1.6);
  const p = {
    nitro: 55, nitroActive: false, health: 100, score: 0, distance: 0, time: 0,
    combo: 0, comboTimer: 0, nearMisses: 0, overtakes: 0, crashes: 0, topSpeed: 0,
    regenDelay: 0, scrapeTimer: 0, milestone: 500, shake: 0, lastImpactAt: 0,
    driftPoints: 0, driftBanked: 0, driftSeconds: 0, driftCooldown: 0, lastZ: 0, curbCooldown: 0,
  };
  let best = readBest();
  let elapsed = 0, reportAt = 0, mirrorFrame = 0, envRebuildAt = 0;

  const camPos = new THREE.Vector3(0, 2.6, -7.5), camLook = new THREE.Vector3(), camTarget = new THREE.Vector3(), camDesired = new THREE.Vector3();
  const viewDir = new THREE.Vector3(), carPos = new THREE.Vector3(), heading = new THREE.Vector3(), velDir = new THREE.Vector3(), blendDir = new THREE.Vector3();
  const eyeRotation = new THREE.Quaternion(), driverLocal = new THREE.Vector3(), aim = new THREE.Vector3(), mirrorPos = new THREE.Vector3(), mirrorAim = new THREE.Vector3();
  const Y_AXIS = new THREE.Vector3(0, 1, 0), carLevelQuat = new THREE.Quaternion(), horizonQuat = new THREE.Quaternion(), rollQuat = new THREE.Quaternion();
  let cockpitCfg: CockpitSettings = sanitizeCockpit(opts.cockpit);
  let nitroFov = 0, speedBlurAmt = 0;
  // The old camera jolt springs are replaced by impactFeel (no second, overlapping jolt system).
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();

  function placeAtStart() {
    sim.reset(-5.25, 0, 0);
    Object.assign(p, { nitro: 55, nitroActive: false, health: 100, score: 0, distance: 0, time: 0, combo: 0, comboTimer: 0, nearMisses: 0, overtakes: 0, crashes: 0, topSpeed: 0, regenDelay: 0, scrapeTimer: 0, milestone: 500, shake: 0, lastImpactAt: 0, driftPoints: 0, driftBanked: 0, driftSeconds: 0, driftCooldown: 0, lastZ: 0, curbCooldown: 0 });
    impactFeel.reset();
    driverCam.reset();
    car.position.set(S.x, 0, S.z); car.rotation.y = 0;
    playerShadowHost.position.set(S.x, 0, S.z); playerShadowHost.rotation.y = 0;
    car.userData.resetDriver?.('1');
    traffic.reset(0);
    traffic.density(1);
    crossTraffic.reset(0);
    city.update(0);
    effects.reset();
    camPos.set(S.x + 0.4, 2.6, S.z - 7.5);
    camLook.set(S.x, 1.2, S.z + 4);
    curveCtrl.sync(1 / 60, S.z, S.z, cameraMode, true);
    audio.grid();
  }
  placeAtStart();
  applyMood(mood);
  applyCameraMode();

  function applyMood(next: TimeOfDay) {
    mood = next;
    if (next !== 'night') lastNonNightMood = next;
    renderer.domElement.dataset.timeOfDay=next;
    playerSkin?.materials.forEach(material => {
      if (material instanceof THREE.MeshStandardMaterial) {
        const surf = material.userData.surface;
        const base = surf === 'paint'
          ? DAY_CONFIG.paint.envMapIntensity
          : surf === 'glass' || /window|glass/i.test(material.name)
            ? DAY_CONFIG.glass.envMapIntensity
            : 0.28;
        material.envMapIntensity = base * (next === 'night' ? 0.52 : next === 'dusk' ? 0.85 : 1.0);
      }
    });
    lighting.setMood(next);
    city.setMood(next);
    for (const facade of city.materials.facades) {
      const map = facade.material.userData[next === 'night' ? 'nightEmissiveMap' : 'dayEmissiveMap'] as THREE.Texture;
      if (facade.material.emissiveMap !== map) { facade.material.emissiveMap = map; facade.material.needsUpdate = true; }
    }
    const lamps = next !== 'day';
    lampsActive = lamps;
    car.userData.setHeadlights(lamps);
    traffic.setHeadlights(next !== 'day');
    crossTraffic.setHeadlights(next !== 'day');
    cockpitUpgrades.setMood(next);
    streakMat.color.set(next === 'night' ? 0xcfe3ff : 0xffffff);
  }
  function updateNightAppearance() {
    const t = lighting.nightBlend;
    const asphalt = city.materials.asphalt;
    const dayHighway = highway && lastNonNightMood === 'day';
    asphalt.color.setHex(dayHighway ? DAY_CONFIG.road.colorHex : 0xffffff).lerp(new THREE.Color(NIGHT_CONFIG.road.color), t);
    asphalt.roughness = THREE.MathUtils.lerp(dayHighway ? DAY_CONFIG.road.roughness : 0.92, NIGHT_CONFIG.road.roughness, t);
    asphalt.metalness = THREE.MathUtils.lerp(dayHighway ? DAY_CONFIG.road.metalness : 0.02, NIGHT_CONFIG.road.metalness, t);
    asphalt.envMapIntensity = THREE.MathUtils.lerp(dayHighway ? DAY_CONFIG.road.envMapIntensity : 0.56, NIGHT_CONFIG.road.envMapIntensity, t);
    const normal = THREE.MathUtils.lerp(dayHighway ? DAY_CONFIG.road.normalScale : 1.4, NIGHT_CONFIG.road.normalScale, t);
    asphalt.normalScale.set(normal, normal);
    for (const facade of city.materials.facades) {
      facade.material.emissiveIntensity = THREE.MathUtils.lerp(lastNonNightMood === 'dusk' ? 0.9 : 0.22, NIGHT_CONFIG.windows.emissiveIntensity, t);
      facade.material.color.setHex(0xffffff).lerp(new THREE.Color(facade.name.startsWith('glass') || facade.name === 'dark-steel' ? 0x65717c : 0x83868d), t);
    }
    city.materials.details.lamp.emissiveIntensity = THREE.MathUtils.lerp(lastNonNightMood === 'dusk' ? 3 : 0.6, NIGHT_CONFIG.street.fixtureEmission, t);
    city.materials.details.lamp.color.setHex(0xfff2d0).lerp(new THREE.Color(0x9c7545), t);
    cabinSky.intensity = THREE.MathUtils.lerp(1.62, NIGHT_CONFIG.cockpit.skyFill, t);
    cabinSun.intensity = THREE.MathUtils.lerp(2.35, NIGHT_CONFIG.cockpit.sunFill, t);
    cabinSun.color.setHex(0xfff0d6).lerp(new THREE.Color(0x99b5d8), t);
    cabinBounce.intensity = THREE.MathUtils.lerp(0.56, NIGHT_CONFIG.cockpit.bounce, t);
    cabinWindshield.intensity = THREE.MathUtils.lerp(0.44, NIGHT_CONFIG.cockpit.windshield, t);
    roadHeadlights.intensity = NIGHT_CONFIG.headlights.intensity * t;
    roadHeadlights.position.set(S.x, 1.05, S.z).add(new THREE.Vector3(Math.sin(S.yaw) * 1.5, 0, Math.cos(S.yaw) * 1.5));
    roadHeadlights.target.position.set(S.x + Math.sin(S.yaw) * 36, 0, S.z + Math.cos(S.yaw) * 36);
    roadHeadlights.target.updateMatrixWorld();
    nightVisuals.update(S.z, t, traffic.cars);
    post.setNightMix?.(t);
  }
  function applyCameraMode() {
    chaseRig.reset();
    driverCam.reset();
    renderer.domElement.dataset.camera=cameraMode;
    const interior = cameraMode === 'cockpit';
    if (playerSkin) { car.visible = interior; playerSkin.root.visible = !interior; }
    car.userData.setCockpitView(interior, true);
    cockpitUpgrades.setMirrorTexture(interior ? mirrorTarget.texture : null);
    if (interior) {
      mirrorFrame = 0;
      cockpitUpgrades.update({
        kmh: Math.max(0, S.speed * SPEEDO_KMH),
        rpm: phase === 'running' ? sim.tele.rpm : 680,
        gear: S.gear,
        nitro: p.nitro,
        nitroActive: p.nitroActive,
        distanceKm: p.distance / 1000,
        headlights: lampsActive,
        drifting: sim.tele.drifting,
      });
    }
  }

  // ---- Physics ----
  function stepPhysics(dt: number) {
    const wantNitro = input.nitro && phase === 'running';
    if (wantNitro && !p.nitroActive && p.nitro >= 8) { p.nitroActive = true; callbacks.onEvent({ type: 'nitro', on: true }); sfx.nitro(true); }
    if (p.nitroActive && (!wantNitro || p.nitro <= 0)) { p.nitroActive = false; callbacks.onEvent({ type: 'nitro', on: false }); sfx.nitro(false); }
    if (p.nitroActive) p.nitro = Math.max(0, p.nitro - NITRO_DRAIN * dt);
    else p.nitro = Math.min(100, p.nitro + NITRO_PASSIVE * dt);

    sim.step(dt, { steer: input.steer, response: steeringSensitivity, brake: input.brake ? 1 : 0, handbrake: input.handbrake, nitro: p.nitroActive, power: input.power, auto: true });
    effects.step(dt, S);

    // curb impacts: real hits (approach > 1.5 m/s) damage once per 0.3 s, grinding only scrubs speed + sparks sfx
    p.curbCooldown -= dt; p.scrapeTimer -= dt;
    if (sim.tele.wallHit > 0) {
      const hit = sim.tele.wallHit;
      if (hit > 1.5 && p.curbCooldown <= 0) {
        p.curbCooldown = 0.3;
        const sideSign = S.x > 0 ? 1 : -1;
        const curbSev = THREE.MathUtils.clamp((hit - 1.5) / 14, 0.15, 1.0);
        sim.impact(-0.12 * curbSev, sideSign * 0.25 * curbSev, -0.06 * curbSev);
        // Kerb strike: the wall pushes the car away from the kerb, so the head is thrown toward the kerb (inertia).
        const wallPush = -sideSign; // world-x push on the car
        const wallLat = wallPush * Math.cos(S.yaw);
        impactFeel.trigger({ nLat: wallLat, nLong: wallPush * Math.sin(S.yaw), severity: curbSev * 0.7, scale: cockpitCfg.impactScale / 100 });
        sfx.thud(curbSev * 0.6, wallLat);
        damage(Math.min(16, hit * 0.9 + S.speed * 0.01), false, false);
        p.shake = Math.max(p.shake, Math.min(0.6, hit / 12));
        bankDrift(true);
      }
      if (p.scrapeTimer <= 0) { callbacks.onEvent({ type: 'scrape' }); sfx.scrape(Math.min(1, hit / 8)); p.scrapeTimer = 0.4; }
    }

    // progress & score
    const dz = S.z - p.lastZ; p.lastZ = S.z;
    if (dz > 0) p.distance += dz;
    p.time += dt;
    p.topSpeed = Math.max(p.topSpeed, S.speed * SPEEDO_KMH);
    p.score += Math.max(0, S.forwardSpeed) * dt * (0.5 + (p.nitroActive ? 0.5 : 0));
    p.comboTimer -= dt;
    if (p.comboTimer <= 0 && p.combo > 0) p.combo = 0;
    p.regenDelay -= dt;
    if (p.regenDelay <= 0 && p.health > 0) p.health = Math.min(100, p.health + 1.2 * dt);
    if (p.distance >= p.milestone) { callbacks.onEvent({ type: 'milestone', distance: p.milestone }); p.score += 150; p.milestone += 500; }

    // drift scoring (PRODRIFT style: bank when the slide ends)
    if (sim.tele.drifting) {
      p.driftSeconds += dt;
      p.driftPoints += dt * (Math.abs(sim.tele.slipDeg) * 0.9 + S.speed * 0.6) * (1 + p.combo * 0.1);
      p.driftCooldown = 0.55;
    } else if (p.driftPoints > 0) {
      p.driftCooldown -= dt;
      if (p.driftCooldown <= 0) bankDrift(false);
    }
  }

  function bankDrift(lost: boolean) {
    if (p.driftPoints <= 0) return;
    const pts = Math.round(p.driftPoints);
    if (!lost && p.driftSeconds > 0.6) {
      p.score += pts; p.driftBanked += pts;
      p.nitro = Math.min(100, p.nitro + Math.min(22, pts / 35));
      callbacks.onEvent({ type: 'drift', points: pts, lost: false, seconds: p.driftSeconds });
      audio.feedback('bank');
    } else if (lost && pts > 40) {
      callbacks.onEvent({ type: 'drift', points: pts, lost: true, seconds: p.driftSeconds });
      audio.feedback('lost');
    }
    p.driftPoints = 0; p.driftSeconds = 0; p.driftCooldown = 0;
  }

  function damage(amount: number, headOn: boolean, notify: boolean) {
    if (phase !== 'running') return;
    if(vip==='active'&&amount>0){vip='failed';callbacks.onEvent({type:'vip',success:false});}
    p.health -= amount;
    p.regenDelay = 6;
    if (notify) callbacks.onEvent({ type: 'crash', damage: amount, headOn });
    if (p.health <= 0) {
      p.health = 0;
      phase = 'wrecked';
      p.nitroActive = false;
      const isBest = p.score > best;
      if (isBest) { best = p.score; writeBest(best); }
      callbacks.onEvent({ type: 'wrecked', score: p.score, best: isBest });
      sfx.wreck();
      audio.silence();
    }
  }

  function handleTrafficEvents(events: TrafficEvent[]) {
    for (const e of events) {
      if (e.type === 'nearMiss') {
        if (phase !== 'running') continue;
        p.combo = Math.min(20, p.combo + 1);
        p.comboTimer = 3.2;
        p.nearMisses++;
        const points = Math.round(100 * (0.6 + e.closeness) * (1 + p.combo * 0.35) * (e.oncoming ? 2 : 1) * (sim.tele.drifting ? 1.5 : 1));
        p.score += points;
        p.nitro = Math.min(100, p.nitro + (e.oncoming ? 16 : 10) * (0.6 + e.closeness));
        callbacks.onEvent({ type: 'nearMiss', points, combo: p.combo, oncoming: e.oncoming });
        sfx.whoosh(e.closeness, e.oncoming);
      } else if (e.type === 'overtake') {
        if (phase !== 'running') continue;
        p.overtakes++;
        p.score += 15;
        p.nitro = Math.min(100, p.nitro + 2.5);
      } else if (e.type === 'crash') {
        if(vip==='active'){vip='failed';callbacks.onEvent({type:'vip',success:false});}
        // Physical impact response: yaw kick + "njengat" front pitch lift + roll + chassis hop
        const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw);
        const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
        const nLat = e.nx * rx + e.nz * rz;
        const nLong = e.nx * fx + e.nz * fz; // negative when colliding into traffic ahead
        const yawKick = THREE.MathUtils.clamp(nLat * Math.sign(e.ahead || 1) * Math.min(1.15, e.impact * 0.045), -1.15, 1.15);
        const sev = THREE.MathUtils.clamp((e.impact - 1.2) / 24, 0.18, 1.25) * (e.headOn ? 1.15 : 1);
        const frontal = nLong < -0.22 || e.ahead > 0.2;
        const rearHit = !frontal && (nLong > 0.22 || e.ahead < -0.2);
        // Firm heavy-car impact response without toy body flip or bounce
        const pitchVel = frontal
          ? -(0.28 + 0.26 * sev)
          : rearHit
            ? +(0.24 + 0.22 * sev)
            : -(0.12 * sev);
        const rollVel = nLat * (0.28 + 0.26 * sev);
        const bounceVel = -(0.08 + 0.12 * sev);
        sim.impact(pitchVel, rollVel, bounceVel, yawKick);

        // Collision feel (impactFeel.ts): the head moves toward the contact point, then the neck springs back.
        // Heavy hits also trigger the hit-stop and the edge vignette.
        const hitSev = THREE.MathUtils.clamp((e.impact - 2) / 22, 0, 1);
        impactFeel.trigger({
          nLat,
          nLong,
          severity: Math.min(1, hitSev * (e.headOn ? 1.15 : 1)),
          tangent: e.tangent,
          heavy: hitSev >= 0.7,
          scale: cockpitCfg.impactScale / 100,
        });

        if (elapsed - p.lastImpactAt < 0.25) continue;
        p.lastImpactAt = elapsed;
        p.crashes++;
        p.combo = 0;
        bankDrift(true);
        const swipe = Math.min(10, e.tangent * 0.35); // glancing blow along the flank still hurts
        const dmg = Math.min(85, Math.max(0, (e.impact - 2.0) * 2.1) * (e.headOn ? 1.35 : 1) + (e.impact > 1.5 ? swipe : 0));
        p.shake = Math.max(p.shake, Math.min(1.4, e.impact / 12));
        p.nitroActive = false;
        sfx.crash(Math.min(1, e.impact / 25), nLat); // panned to the side that was hit
        damage(dmg, e.headOn, true);
      }
    }
  }

  // ---- Cameras (pure optical NOS FOV warp — zero blue screen tint) ----
  function updateCamera(dt: number, wallDt: number) {
    const speed = S.speed;
    const rush = THREE.MathUtils.smoothstep(speed, 12, NITRO_MAX * 0.9);
    // Punchy acceleration onset when NOS triggers, smooth optical settle when released
    nitroFov = THREE.MathUtils.damp(nitroFov, p.nitroActive ? 1 : 0, p.nitroActive ? 9.5 : 4.2, dt);
    carPos.set(S.x, 0, S.z);
    heading.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    if (speed > 1.5) velDir.set(S.vx, 0, S.vz).normalize(); else velDir.copy(heading);
    // Drift-sim chase: follow a blend of heading and velocity so slides show the car's angle
    blendDir.copy(heading).lerp(velDir, 0.38).normalize();

    // Collision feel: directional head jolt, rotational jolt, FOV punch and post timing (impactFeel.ts).
    // Its simulation time is hit-stop scaled, its effect timers use real time.
    const imp: ImpactMotion = impactFeel.update(dt, wallDt, cockpitCfg.motionScale / 100);

    const motion = driverCam.update(dt, S, cockpitCfg, sim.chassis);
    if (cameraMode === 'cockpit') {
      cockpitPose(dt, motion, imp);
      cockpitCamera.getWorldDirection(viewDir);
      return;
    }
    let fov = 58;
    if (cameraMode === 'chase') {
      const close=chaseRig.sample(dt,S,chassis.length,chassis.height,camera.aspect,nitroFov);
      camDesired.copy(close.position);camTarget.copy(close.target);fov=close.fov;
      // Body-mounted collision share is applied after this chain (see below).
    } else if (cameraMode === 'far') {
      const back = 12 + rush * 4 + nitroFov * 2.6, height = 4.6 + rush * 1.2 + nitroFov * 0.2;
      camDesired.copy(carPos).addScaledVector(blendDir, -back); camDesired.y = height;
      camTarget.copy(carPos).addScaledVector(heading, 10 + nitroFov * 5); camTarget.y = 1.2;
      fov = 50 + rush * 18 + nitroFov * 13.5;
    } else {
      camDesired.copy(carPos).addScaledVector(heading, chassis.length*.35); camDesired.y = chassis.height*.81 + motion.viewY;
      camTarget.copy(carPos).addScaledVector(heading, 30 + nitroFov * 8); camTarget.y = 0.9 - rush * 0.2 + Math.sin(motion.pitch) * 9;
      fov = 66 + rush * 22 + nitroFov * 15.0;
    }
    // Body-mounted cameras (chase, hood, far) take a share of the collision motion, so the whole car reacts with the driver.
    const bodyShare = cameraMode === 'hood' ? 0.5 : cameraMode === 'far' ? 0.2 : 0.35;
    const cosY = Math.cos(S.yaw), sinY = Math.sin(S.yaw);
    const jx = imp.head.x * bodyShare, jz = imp.head.z * bodyShare;
    camDesired.x += cosY * jx + sinY * jz;
    camDesired.z += -sinY * jx + cosY * jz;
    camDesired.y += imp.head.y * bodyShare;
    camTarget.y += imp.rot.pitch * 8 * bodyShare;
    camTarget.x += cosY * imp.rot.yaw * 8 * bodyShare;
    camTarget.z += -sinY * imp.rot.yaw * 8 * bodyShare;
    fov += imp.fovDeg; // FOV punch: full strength on every body camera
    const posLag = cameraMode !== 'far' ? 1 : 1 - Math.exp(-dt * (7.5 + rush * 4));
    const lookLag = cameraMode !== 'far' ? 1 : 1 - Math.exp(-dt * 11);
    camPos.lerp(camDesired, posLag);
    camLook.lerp(camTarget, lookLag);
    p.shake = Math.max(0, p.shake - dt * 2.2);
    const jitter = p.shake * 0.1 + nitroFov * 0.012 * rush + rush * rush * 0.006;
    // Shake is smooth noise (about 8 Hz), not per-frame random. The camera follows the head, not the raw chassis.
    const shakeT = performance.now() * 0.02;
    camera.position.copy(camPos);
    camera.position.x += smoothNoise(shakeT, 61.3) * jitter;
    camera.position.y += smoothNoise(shakeT, 17.7) * jitter + motion.viewY * 0.8;
    camera.lookAt(camLook);
    camera.rotation.z += smoothNoise(shakeT, 93.1) * jitter * 0.08 + S.yawRate * 0.012 + motion.shakeRoll * 0.6 - imp.rot.roll * bodyShare * 1.5 - motion.roll * (cameraMode === 'hood' ? 0.6 : 0.4);
    const nextFov = THREE.MathUtils.damp(camera.fov, fov, 9.5, dt);
    if (Math.abs(camera.fov - nextFov) > 0.02) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
    camera.getWorldDirection(viewDir);
  }

  function cockpitPose(dt: number, m: DriverCamMotion, imp: ImpactMotion) {
    const eye = car.userData.sockets.driverEye;
    eye.getWorldPosition(cockpitCamera.position);
    eye.getWorldQuaternion(eyeRotation);

    // 1. Sim FOV calculator (true 1:1 geometry) + dynamic speed zoom-out (+3°..+8°) from DriverCamera
    const targetFov = calcSimFovDeg(cockpitCfg, cockpitCamera.aspect) + m.fovBoost + imp.fovDeg;
    const nextFov = THREE.MathUtils.damp(cockpitCamera.fov, targetFov, 14, dt);
    if (Math.abs(cockpitCamera.fov - nextFov) > 0.01) {
      cockpitCamera.fov = nextFov;
      cockpitCamera.updateProjectionMatrix();
    }

    // 2. Horizon lock now lives inside the driver neck (DriverCamera). The view frame is the car heading,
    // and pitch / roll arrive already horizon-compensated. lockFrac still calms the rotational shake below.
    const lockFrac = THREE.MathUtils.clamp(cockpitCfg.lockToHorizon / 100, 0, 1);
    carLevelQuat.setFromAxisAngle(Y_AXIS, S.yaw);
    horizonQuat.copy(carLevelQuat);

    // 3. Head position: seat + G-force inertia + suspension coupling + road vibration (DriverCamera).
    // Horizon lock calms the rotational shake only; the head itself still feels the road.
    const shakeMult = 1 - lockFrac * 0.9;
    p.shake = Math.max(0, p.shake - dt * 2.2);
    const microShake = p.shake * 0.016 * shakeMult;
    driverLocal
      .set(
        m.headX + imp.head.x + smoothNoise(performance.now() * 0.02, 4.2) * microShake,
        cockpitCfg.seatHeight + m.headY + imp.head.y,
        THREE.MathUtils.clamp(cockpitCfg.seatOffset + m.headZ + imp.head.z, -0.2, 0.3),
      )
      .applyQuaternion(eyeRotation);
    cockpitCamera.position.add(driverLocal);

    // 4. Eye pitch (-4.5° default) + G pitch + vibration. Roll = centrifugal roll + vibration + impact roll.
    // Look-to-apex yaw (5°..15° into the bend) is applied to the aim direction.
    const pitchRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(cockpitCfg.pitchDeg, -10, 4))
      + m.pitch
      + m.shakePitch * shakeMult
      + imp.rot.pitch;
    const rollRad = m.roll + m.shakeRoll * shakeMult + imp.rot.roll;
    rollQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), rollRad);
    cockpitCamera.up.set(0, 1, 0).applyQuaternion(rollQuat).applyQuaternion(horizonQuat);

    const cosP = Math.cos(pitchRad);
    aim.set(
      Math.sin(-0.04 + m.yaw + imp.rot.yaw) * cosP,
      Math.sin(pitchRad),
      Math.cos(-0.04 + m.yaw + imp.rot.yaw) * cosP,
    ).applyQuaternion(horizonQuat).add(cockpitCamera.position);
    cockpitCamera.lookAt(aim);
  }

  function renderMirror() {
    mirrorPos.set(0, 1.24 / CAR_SCALE, -2.05 / CAR_SCALE);
    car.localToWorld(mirrorPos);
    mirrorAim.set(0, 1.12 / CAR_SCALE, -45 / CAR_SCALE);
    car.localToWorld(mirrorAim);
    mirrorCamera.position.copy(mirrorPos);
    mirrorCamera.up.set(0, 1, 0);
    mirrorCamera.lookAt(mirrorAim);
    const prevVis = car.visible;
    car.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(mirrorTarget);
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(prev);
    car.visible = prevVis;
  }

  function updateStreaks(dt: number) {
    const v = S.speed;
    const strength = THREE.MathUtils.smoothstep(v, 36, NITRO_MAX * 0.9) * (p.nitroActive ? 1 : 0.78);
    // Kept deliberately subtle: the post-pass speed blur carries the sense of speed, so these lines only hint at it.
    streakMat.opacity = strength * 0.28;
    if (strength <= 0.001) { streaks.visible = false; return; }
    streaks.visible = true;
    const len = 2 + v * 0.095;
    const origin = cameraMode === 'cockpit' ? cockpitCamera.position : camPos;
    for (let i = 0; i < STREAKS; i++) {
      const s = streakPos[i];
      s.z -= v * dt * 1.25;
      if (s.z < -6) { s.z = 40 + Math.random() * 30; s.x = (Math.random() - 0.5) * 18; s.y = Math.random() * 7 + 0.2; }
      tmpP.set(origin.x + s.x, s.y, origin.z + s.z);
      tmpS.set(1, len, 1);
      tmpM.compose(tmpP, tmpQ, tmpS);
      streaks.setMatrixAt(i, tmpM);
    }
    streaks.instanceMatrix.needsUpdate = true;
  }

  // ---- Main loop ----
  let frame = 0, last = performance.now(), accumulator = 0, shadowFrame = 0, lastReport = 0;
  const renderInterval = 1000 / 60;
  let nextRenderDue = performance.now();
  function loop(now: number) {
    frame = requestAnimationFrame(loop);
    if (perfSettings.lock60) {
      // Frame pacing based on a due-time (not a simple interval test). This
      // renders a true ~60 fps on 60/75/120/144/165 Hz panels and lets the
      // display skip/take frames without speeding physics up.
      if (now + 2 < nextRenderDue) return;
      nextRenderDue = Math.max(now, nextRenderDue) + renderInterval;
      if (nextRenderDue < now - 40) nextRenderDue = now + renderInterval;
    }
    const sinceRender = now - last;
    const frameDt = Math.min(0.05, sinceRender / 1000);
    last = now;
    if (phase === 'paused') {
      if (now - lastReport > 200) { lastReport = now; reportTelemetry(now); }
      return;
    }
    governor.sample(sinceRender, frameDt);
    renderer.info.reset();
    elapsed += frameDt;
    if (envRebuildAt && elapsed >= envRebuildAt) { envRebuildAt = 0; lighting.rebuildEnvironment(); }

    const running = phase === 'running';
    const wrecked = phase === 'wrecked';
    // Hit-stop (heavy crash): the simulation, traffic and camera slow briefly. Audio and HUD stay real time.
    const hitScale = impactFeel.timeScale();
    const simDt = (wrecked ? frameDt * 0.35 : frameDt) * hitScale;
    if (running || wrecked) {
      accumulator += simDt;
      let steps = 0;
      while (accumulator >= PHYS_STEP && steps < 12) {
        if (running) stepPhysics(PHYS_STEP);
        else { sim.step(PHYS_STEP, { steer: 0, brake: 1, handbrake: false, nitro: false, power: false, auto: false }); effects.step(PHYS_STEP, S); }
        accumulator -= PHYS_STEP; steps++;
      }
    }
    const body = { x: S.x, z: S.z, yaw: S.yaw, vx: S.vx, vz: S.vz, speed: S.speed,halfWidth:chassis.width*.5,halfLength:chassis.length*.5,mass:profile.mass };
    const events = traffic.update(simDt, body, S.yawRate, running || wrecked || phase === 'ready');
    const crossEvents = crossTraffic.update(simDt, body, running || wrecked || phase === 'ready');
    if (body.x !== S.x || body.z !== S.z || body.vx !== S.vx || body.vz !== S.vz) {
      S.x = body.x; S.z = body.z; S.vx = body.vx; S.vz = body.vz; sim.refresh();
    }
    handleTrafficEvents([...events, ...crossEvents]);
    if(vip==='active'&&p.distance>=1000){vip='complete';p.score+=2500;callbacks.onEvent({type:'vip',success:true});}
    traffic.density(Math.min(3, 1 + p.distance / 2500));

    city.update(S.z);
    const hopY = S.bodyY || 0;
    car.position.set(S.x, hopY, S.z);
    // The cabin (dashboard, steering wheel, driver eye) rides the chassis: heave, pitch and roll.
    car.rotation.set(S.bodyPitch || 0, S.yaw, S.bodyRoll || 0, 'YXZ');
    const interior = cameraMode === 'cockpit';
    playerShadowHost.position.set(S.x, 0, S.z);
    playerShadowHost.rotation.y = S.yaw;
    playerShadowHost.visible = !interior;
    // When the body lifts off the road (suspension hop), the contact shadow spreads and lightens.
    const shadowSpread = 1 + Math.min(0.2, Math.max(0, hopY) * 0.5);
    playerShadowMesh.scale.set(shadowSpread, shadowSpread, 1);
    playerContactCore.scale.set(shadowSpread * 0.99, shadowSpread * 0.99, 1);
    const shadowLift = Math.max(0, hopY);
    (playerShadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.5 - shadowLift * 2;
    (playerContactCore.material as THREE.MeshBasicMaterial).opacity = 0.95 - shadowLift * 4;
    const liveRpm = running ? sim.tele.rpm : 680;
    const brakingNow = S.brake > 0.05 || S.handbrake;
    if (playerSkin) {
      // The original APEX cabin stays intact; only the external body is exchanged.
      car.visible = interior;
      playerSkin.root.visible = !interior;
      playerSkin.root.position.set(S.x, hopY, S.z);
      playerSkin.root.rotation.set(S.bodyPitch || 0, S.yaw, S.bodyRoll || 0, 'YXZ');
      playerSkin.tick(frameDt, S.forwardSpeed, S.steerAngle, brakingNow);
    }
    // Map actual RPM (680..7200) cleanly onto the classic cockpit's (1.1 + rev * 7.9) × 1000 display formula
    const classicRev = THREE.MathUtils.clamp(((liveRpm / 1000) - 1.1) / 7.9, 0, 1);
    car.userData.tick(frameDt, {
      ...S,
      serviceBrake: brakingNow,
      rev: classicRev,
      instrumentRpm: liveRpm,
      speed: S.forwardSpeed,
      displayKmh: S.speed * SPEEDO_KMH,
      animateCabin: interior,
      roughness: 0.03 + (p.nitroActive ? 0.06 : 0),
    });
    if (interior) {
      cockpitUpgrades.update({
        kmh: Math.max(0, S.speed * SPEEDO_KMH),
        rpm: liveRpm,
        gear: S.gear,
        nitro: p.nitro,
        nitroActive: p.nitroActive,
        distanceKm: p.distance / 1000,
        headlights: lampsActive,
        drifting: sim.tele.drifting,
      });
    }
    car.userData.updateGlow(interior ? cockpitCamera.position : camera.position);

    updateCamera(frameDt * hitScale, frameDt);
    updateStreaks(frameDt * hitScale);
    const view = interior ? cockpitCamera : camera;
    curveCtrl.sync(frameDt * hitScale, S.z, view.position.z, cameraMode);
    lighting.update(carPos, view.position, S.yaw, viewDir);
    updateNightAppearance();
    if ((shadowFrame = (shadowFrame + 1) % qualityProfile().shadowEvery) === 0) renderer.shadowMap.needsUpdate = true;
    effects.update(1, view.position);

    // Engine audio locked 1:1 to actual vehicle speed, gear, RPM & load (from 0 and 1 km/h up to 500 km/h NOS)
    audio.sample(S, 0, interior, {
      v: running || wrecked ? S.speed : 0,
      rpm: running ? sim.tele.rpm : 680,
      gear: running ? sim.tele.gearNum : 0,
      load: running ? sim.tele.load : 0.05,
    });
    sfx.update(frameDt, S.speed / NITRO_MAX, p.nitroActive);

    if (interior && (mirrorFrame++ % (softwareGpu?8:3)) === 0) renderMirror();
    // Collision post FX: neutral edge darkening (0.5 s, heavy crashes). Zero = pass-through.
    post.setImpactFx(impactFeel.motion.fx.dark);
    // Speed motion blur: the world streaks in proportion to the speedometer speed, time-smoothed so it never pops
    // when NOS kicks in or off. Chase/hood use the radial car-safe mask; the cockpit uses the glass-zone mask, so
    // the outside world through the windows blurs while the cabin, cluster and wheel stay perfectly readable.
    const kmhNow = S.speed * SPEEDO_KMH;
    const blurMode = cameraMode === 'cockpit' ? 0.6 : cameraMode === 'hood' ? 0.7 : 1;
    const blurTarget = Math.min(1, THREE.MathUtils.smoothstep(kmhNow, 45, 215) * blurMode * (p.nitroActive ? 1.12 : 1));
    speedBlurAmt += (blurTarget - speedBlurAmt) * (1 - Math.exp(-frameDt * (blurTarget > speedBlurAmt ? 7 : 3)));
    post.setSpeedBlur(speedBlurAmt, cameraMode === 'cockpit' ? 1 : 0);
    post.render(scene, view, frameDt, elapsed);
    drawCalls = renderer.info.render.calls;

    if (now >= reportAt) {
      reportAt = now + 66;
      reportTelemetry(now);
    }
  }

  function reportTelemetry(now: number) {
    lastReport = now;
    callbacks.onTelemetry({
      phase, vip, kmh: S.speed * SPEEDO_KMH, nitro: p.nitro, nitroActive: p.nitroActive, health: p.health,
      score: p.score, distance: p.distance, time: p.time, combo: p.combo, nearMisses: p.nearMisses, overtakes: p.overtakes, crashes: p.crashes,
      gear: S.gear, rpm: S.rev, camera: cameraMode, mood, topSpeed: p.topSpeed, best,
      slipDeg: sim.tele.slipDeg, drifting: sim.tele.drifting, driftPoints: p.driftPoints, driftBanked: p.driftBanked, handbrake: S.handbrake,
      perf: {
        ...perfSettings,
        fps: Math.round(governor.fps),
        frameMs: Math.round(governor.frameMs * 10) / 10,
        pixelRatio: Math.round(renderer.getPixelRatio() * 100) / 100,
        drawCalls,
        traffic: trafficCount + crossCount,
        degraded: governor.degraded,
      },
    });
  }

  function resize() {
    // This is the only place resolution changes: CSS layout always stays 1:1,
    // only the internal pixel grid scales. HUD typography remains razor sharp.
    const profile = QUALITY_PROFILES[perfSettings.quality];
    const base = Math.min(
      DAY_CONFIG.sharpness.maxPixelRatio,
      Math.max(DAY_CONFIG.sharpness.minPixelRatio, Math.min(window.devicePixelRatio || 1.5, profile.pixelCap)),
    );
    const w = host.clientWidth || window.innerWidth, h = host.clientHeight || window.innerHeight;
    renderer.setPixelRatio(softwareGpu ? Math.min(.72, Math.sqrt(270000 / (w * h)), base * renderScale) : Math.max(0.85, base * renderScale));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    camera.aspect = w / h; camera.updateProjectionMatrix();
    cockpitCamera.aspect = w / h; cockpitCamera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  const onVisibility = () => { if (document.hidden && phase === 'running') { phase = 'paused'; audio.silence(); } };
  document.addEventListener('visibilitychange', onVisibility);
  try {
    scene.updateMatrixWorld(true);
    renderer.compile(scene, cameraMode === 'cockpit' ? cockpitCamera : camera);
    renderer.shadowMap.needsUpdate = true;
  } catch { /* prewarm is best-effort */ }
  frame = requestAnimationFrame(loop);
  callbacks.onProgress('Siap balapan', 1);

  function cleanup() {
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', onVisibility);
    ro.disconnect();
    try { post.dispose(); } catch { /* composer may be half-built */ }
    traffic.dispose();
    crossTraffic.dispose();
    fleet.release();
    scene.remove(roadHeadlights, roadHeadlights.target);
    roadHeadlights.dispose();
    nightVisuals.dispose();
    city.dispose();
    for (const t of treeAsset.templates) t.leaves.dispose();
    treeAsset.templates.forEach(t => t.bark?.dispose());
    v2Tex.dispose();
    lighting.dispose();
    v3.dispose();
    cockpitUpgrades.dispose();
    cabinTrim.dispose();
    playerSkin?.dispose();
    apexDriver.dispose();
    mirrorTarget.dispose();
    streakGeo.dispose(); streakMat.dispose();
    car.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry?.dispose(); } });
    audio.dispose();
    sfx.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    renderer.forceContextLoss();
  }

  const snapshot = (): LightingSnapshot => ({ v2: { ...lighting.settings }, state: { ...lighting.state } });
  const cameraOrder: CameraMode[] = ['chase', 'cockpit', 'hood', 'far'];
  const moodOrder: TimeOfDay[] = ['day', 'dusk', 'night'];
  return {
    start() { if (phase === 'ready') { phase = 'running'; audio.unlock(); sfx.unlock(); audio.wake(); } },
    restart() {
      // Reuse the loaded arena, renderer, and driver rig. Only run state is reset.
      Object.assign(input, { steer:0, brake:false, nitro:false, power:false, handbrake:false });
      phase='running'; vip=opts.body==='limousine'?'active':'inactive';
      elapsed=0; accumulator=0; reportAt=0; mirrorFrame=0; nitroFov=0;
      last=performance.now(); nextRenderDue=last; lastReport=last; streaks.visible=false;
      sfx.nitro(false); placeAtStart(); applyCameraMode();
      playerSkin?.reset();
      if(playerSkin){playerSkin.root.position.copy(car.position);playerSkin.root.rotation.set(0,S.yaw,0);}
      audio.unlock(); sfx.unlock(); audio.wake(); renderer.shadowMap.needsUpdate=true;
      renderer.domElement.dataset.run=String(Number(renderer.domElement.dataset.run||1)+1);
      reportTelemetry(last);
    },
    pause(pz) {
      if (pz && phase === 'running') { phase = 'paused'; audio.silence(); }
      else if (!pz && phase === 'paused') { phase = 'running'; last = performance.now(); audio.wake(); }
    },
    setInput(patch) { Object.assign(input, patch); },
    camera(m) { cameraMode = m; applyCameraMode(); },
    cycleCamera() { cameraMode = cameraOrder[(cameraOrder.indexOf(cameraMode) + 1) % cameraOrder.length]; applyCameraMode(); return cameraMode; },
    mood(next) { applyMood(next); },
    cycleMood() { applyMood(moodOrder[(moodOrder.indexOf(mood) + 1) % moodOrder.length]); return mood; },
    sky(next) { if (next) lighting.setSkyStyle(next); return lighting.skyStyle; },
    sound(on) { audio.setEnabled(on); sfx.setEnabled(on); },
    volume(v) { const level = Math.max(0, Math.min(1, v)); audio.setVolume(level); sfx.setVolume(level); },
    steering(v) { steeringSensitivity = THREE.MathUtils.clamp(v, 0.7, 1.6); return steeringSensitivity; },
    speedoStyle(style) {
      cockpitUpgrades.setSpeedoStyle(style);
      if (cameraMode === 'cockpit') {
        cockpitUpgrades.update({
          kmh: Math.max(0, S.speed * SPEEDO_KMH),
          rpm: phase === 'running' ? sim.tele.rpm : 680,
          gear: S.gear,
          nitro: p.nitro,
          nitroActive: p.nitroActive,
          distanceKm: p.distance / 1000,
          headlights: lampsActive,
          drifting: sim.tele.drifting,
        });
      }
      return cockpitUpgrades.getSpeedoStyle();
    },
    curveWorld(next) {
      if (next) {
        curveCtrl.setMode(next);
        const view = cameraMode === 'cockpit' ? cockpitCamera : camera;
        curveCtrl.sync(1 / 60, S.z, view.position.z, cameraMode, true);
      }
      return curveCtrl.getMode();
    },
    handPose(next) {
      if (next) {
        currentHandPose = next;
        car.userData.setLeftArmWindow(next === 'window');
      }
      return currentHandPose;
    },
    cockpit(next) {
      if (next) cockpitCfg = sanitizeCockpit({ ...cockpitCfg, ...next });
      return { ...cockpitCfg };
    },
    speed() {
      const kmh = Math.max(0, S.speed * SPEEDO_KMH);
      return {
        kmh,
        forwardKmh: Math.max(0, S.forwardSpeed * SPEEDO_KMH),
        baseKmh: profile.cap * SPEEDO_KMH,
        maxKmh: profile.cap * profile.boost * SPEEDO_KMH,
        ratio: Math.min(1, kmh / (profile.cap * profile.boost * SPEEDO_KMH)),
        gear: S.gear,
        rpm: S.rev,
        rpmActual: phase === 'running' ? sim.tele.rpm : 680,
        nitro: p.nitro,
        nitroActive: p.nitroActive,
        distanceKm: p.distance / 1000,
      };
    },
    unlockAudio() { audio.unlock(); sfx.unlock(); },
    lighting: snapshot,
    setSun(next) { lighting.applyV2(next); envRebuildAt = elapsed + 0.35; return snapshot(); },
    setLightLevels(next) { lighting.apply(next); return snapshot(); },
    resetLighting() { lighting.resetAll(); return snapshot(); },
    performance() {
      return {
        ...perfSettings,
        fps: Math.round(governor.fps), frameMs: Math.round(governor.frameMs * 10) / 10,
        pixelRatio: Math.round(renderer.getPixelRatio() * 100) / 100,
        drawCalls, traffic: trafficCount + crossCount, degraded: governor.degraded,
      };
    },
    setPerformance(next) {
      const quality = next.quality && next.quality !== perfSettings.quality ? next.quality : perfSettings.quality;
      perfSettings = {
        ...perfSettings,
        ...next,
        quality,
      };
      if (next.quality && next.quality !== post.quality) applyQuality(next.quality);
      else resize();
      return {
        ...perfSettings,
        fps: Math.round(governor.fps), frameMs: Math.round(governor.frameMs * 10) / 10,
        pixelRatio: Math.round(renderer.getPixelRatio() * 100) / 100,
        drawCalls, traffic: trafficCount + crossCount, degraded: governor.degraded,
      };
    },
    resize,
    dispose: cleanup,
  };
}
export { BASE_MAX, NITRO_MAX };
