import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { applyCurvedWorld } from "./curveWorld";
import { makeContactShadow } from "./trafficShadow";
import {loadLocalModel} from '../../../../game/localAssets';

export const FLEET_MODELS = [
  "avenue-sedan",
  "metro-taxi",
  "city-sedan",
  "urban-crossover",
  "passenger-van",
  'shuttle', 'school-bus', 'city-bus', 'freight-truck',
] as const;
export type FleetModel = (typeof FLEET_MODELS)[number];
type VehicleFrame = {
  speed: number;
  steer?: number;
  serviceBrake?: boolean;
  distance?: number;
  pitch?: number;
  roll?: number;
  hop?: number;
};
export type CivilianCar = T.Group & {
  userData: {
    modelId: FleetModel;
    sourceGLB: string;
    lod: "near" | "far";
    wheelPhase: number;
    brakeLights: boolean;
    headlights: boolean;
    width:number;
    length:number;
    mass:number;
    tick: (dt: number, state: VehicleFrame) => void;
    setHeadlights: (on: boolean) => void;
  };
};
type Template = { near: T.Group; far: T.Group; size:T.Vector3 };
type Wheel = { pivot: T.Object3D; front: boolean; radius: number };
type Library = {
  models: Map<FleetModel, Template>;
  materials: Map<string, T.MeshStandardMaterial>;
  dispose: () => void;
};

// These are render resources, not AI vehicles: every spawn keeps its own
// transform, animation and lamp state, but never fetches its own copy of a GLB.
let pending: Promise<Library> | undefined;
let holders = 0;
const materialType = (name: string) =>
  name.toLowerCase().replace(/[^a-z]/g, "");

async function loadLibrary(): Promise<Library> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const models = new Map<FleetModel, Template>(),
    geometries = new Set<T.BufferGeometry>(),
    mats = new Set<T.Material>(),
    textures = new Set<T.Texture>();
  const materials = new Map<string, T.MeshStandardMaterial>();
  const track = (scene: T.Group) =>
    scene.traverse((o) => {
      const mesh = o as T.Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      for (const m of Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material]) {
        mats.add(m);
        for (const v of Object.values(m))
          if (v instanceof T.Texture) textures.add(v);
      }
    });
  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    materials.forEach((m) => m.dispose());
    const images = new Set<ImageBitmap>();
    textures.forEach((t) => {
      if (typeof ImageBitmap !== "undefined" && t.image instanceof ImageBitmap)
        images.add(t.image);
      t.dispose();
    });
    images.forEach((i) => i.close());
    models.clear();
    materials.clear();
  };
  const load = async (id: FleetModel, far: boolean) => {
    const path = `/assets/traffic/${id}${far ? "-far" : ""}.glb`;
    const { scene } = await loadLocalModel(loader,path);
    track(scene);
    let wheelCount = 0;
    scene.traverse((o) => {
      if (o.userData.role === "wheel") wheelCount++;
      if ((o as T.Mesh).isMesh) {
        o.userData.shared = true;
        (o as T.Mesh).castShadow = false;
        (o as T.Mesh).receiveShadow = true;
      }
    });
    if (wheelCount < 4 || wheelCount % 2 !== 0)
      throw new Error(`Pivot roda pada ${id} tidak lengkap.`);
    return scene;
  };
  // Settle all jobs before releasing partially loaded resources on failure.
  const jobs = FLEET_MODELS.flatMap((id) =>
    [false, true].map(async (far) => ({ id, far, scene: await load(id, far) })),
  );
  const results = await Promise.allSettled(jobs);
  const failed = results.find((r) => r.status === "rejected");
  if (failed?.status === "rejected") {
    dispose();
    throw failed.reason;
  }
  for (const id of FLEET_MODELS) {
    const tiers = results.flatMap((r) =>
      r.status === "fulfilled" && r.value.id === id ? [r.value] : [],
    );
    const near=tiers.find(t=>!t.far)!.scene;
    models.set(id, {
      near, size:new T.Box3().setFromObject(near,true).getSize(new T.Vector3()),
      far: tiers.find((t) => t.far)!.scene,
    });
  }
  return { models, materials, dispose };
}

function getFinish(
  lib: Library,
  source: T.Material,
  paint: number,
  light: "off" | "on" | "brake" = "off",
) {
  const role = materialType(source.name),
    texture = (source as T.MeshStandardMaterial).map;
  const key =
    role === "paint"
      ? `paint:${paint}`
      : `${source.uuid}:${role}:${light}${texture ? ":" + texture.uuid : ""}`;
  let m = lib.materials.get(key);
  if (m) return m;
  m = (source as T.MeshStandardMaterial).clone();
  m.flatShading = false;
  m.fog = true;
  if (role === "paint") {
    m.color.setHex(paint);
    m.envMapIntensity = Math.min(m.envMapIntensity ?? 1, 0.78);
  }
  if (role.startsWith("taillens")) {
    m.emissive.setHex(0xff1820);
    m.emissiveIntensity =
      light === "brake" ? 1.85 : light === "on" ? 0.75 : 0.027;
  } else if (role.startsWith("headlens")) {
    m.emissive.setHex(0xfff0d8);
    m.emissiveIntensity = light === "on" ? 2.5 : 0.055;
  } else if (role !== "paint") {
    m.envMapIntensity = Math.min(m.envMapIntensity ?? 1, 0.72);
  }
  m.name = key;
  applyCurvedWorld(m);
  lib.materials.set(key, m);
  return m;
}

function makeCar(lib: Library, id: FleetModel, color: number): CivilianCar {
  const group = new T.Group() as CivilianCar,
    model = lib.models.get(id)!;
  const wheels: Wheel[][] = [[], []],
    headlights: T.Mesh[] = [],
    tails: T.Mesh[] = [];
  const branches = [model.near.clone(true), model.far.clone(true)];
  let headOff!: T.Material,
    headOn!: T.Material,
    tailOff!: T.Material,
    tailNight!: T.Material,
    tailBrake!: T.Material;
  const bodyPivot = new T.Group();
  bodyPivot.name = 'TrafficBodyPivot';
  bodyPivot.rotation.order = 'YXZ';
  group.add(bodyPivot);
  branches.forEach((branch, tier) => {
    branch.name = tier ? "GLB | distance" : "GLB | close detail";
    branch.traverse((o) => {
      if (o.userData.role === "wheel")
        wheels[tier].push({
          pivot: o,
          front: !!o.userData.front,
          radius: Number(o.userData.radius),
        });
      const mesh = o as T.Mesh;
      if (!mesh.isMesh) return;
      const original = mesh.material as T.Material,
        role = materialType(original.name);
      mesh.material = getFinish(lib, original, color);
      if (role.startsWith("headlens")) {
        headlights.push(mesh);
        headOff = mesh.material;
        headOn = getFinish(lib, original, color, "on");
      } else if (role.startsWith("taillens")) {
        tails.push(mesh);
        tailOff = mesh.material;
        tailNight = getFinish(lib, original, color, "on");
        tailBrake = getFinish(lib, original, color, "brake");
      }
      mesh.frustumCulled = true;
    });
    branch.visible = tier === 0;
    bodyPivot.add(branch);
  });
  group.add(
    makeContactShadow(model.size.x*1.06,model.size.z*1.04,0.64),
  );
  group.traverse((o) => o.layers.enable(2));
  let night = false,
    braking = false,
    far = false,
    spin = 0,
    steering = 0;
  const axleRadius = wheels[0][0].radius;
  const updateLamps = () => {
    for (const h of headlights) h.material = night ? headOn : headOff;
    for (const t of tails)
      t.material = braking ? tailBrake : night ? tailNight : tailOff;
    group.userData.headlights = night;
    group.userData.brakeLights = braking;
  };
  group.userData = {
    modelId: id,
    width:model.size.x, length:model.size.z,
    mass:id==='freight-truck'?18000:id==='city-bus'?12500:id==='school-bus'?9200:id==='shuttle'?2760:id==='passenger-van'?2400:1540,
    sourceGLB: `/assets/traffic/${id}.glb`,
    lod: "near",
    wheelPhase: 0,
    brakeLights: false,
    headlights: false,
    tick(dt, state) {
      const distance = state.distance ?? 0;
      // Hysteresis prevents a car near the threshold from flickering between meshes.
      const useFar = far ? distance > 86 : distance > 106;
      if (useFar !== far) {
        far = useFar;
        branches[0].visible = !far;
        branches[1].visible = far;
        group.userData.lod = far ? "far" : "near";
      }
      const brake = !!state.serviceBrake;
      if (brake !== braking) {
        braking = brake;
        updateLamps();
      }
      spin =
        (spin + (Math.max(0, dt) * state.speed) / axleRadius) % (Math.PI * 2);
      steering = T.MathUtils.damp(
        steering,
        T.MathUtils.clamp(state.steer ?? 0, -1, 1) * 0.16,
        10,
        dt,
      );
      bodyPivot.position.y = state.hop ?? 0;
      bodyPivot.rotation.set(state.pitch ?? 0, 0, state.roll ?? 0, "YXZ");
      for (const w of wheels[far ? 1 : 0])
        w.pivot.rotation.set(spin, w.front ? steering : 0, 0, "YXZ");
      group.userData.wheelPhase = spin;
    },
    setHeadlights(on) {
      if (night !== on) {
        night = on;
        updateLamps();
      }
    },
  };
  updateLamps();
  return group;
}

export async function acquireCivilianFleet() {
  holders++;
  const load = (pending ??= loadLibrary());
  let lib: Library;
  try {
    lib = await load;
  } catch (e) {
    holders--;
    if (pending === load) pending = undefined;
    throw e;
  }
  let released = false;
  return {
    create(id: FleetModel, color: number) {
      if (released) throw new Error("Traffic library already released");
      return makeCar(lib, id, color);
    },
    release() {
      if (released) return;
      released = true;
      if (--holders === 0) {
        lib.dispose();
        pending = undefined;
      }
    },
  };
}

export function trafficBody(livery: string, index: number): FleetModel {
  const special:Partial<Record<number,FleetModel>>={1:'school-bus',3:'shuttle',4:'city-bus',6:'passenger-van',8:'freight-truck'};
  const fixed=special[index%20];if(fixed)return fixed;
  if (livery === "NYC Taxi") return "metro-taxi";
  const mix: FleetModel[] = [
    "avenue-sedan",
    "city-sedan",
    "urban-crossover",
    "city-sedan",
    "passenger-van",
    "urban-crossover",
    "city-sedan",
    "avenue-sedan",
  ];
  return mix[index % mix.length];
}

export type CivilianFleet = Awaited<ReturnType<typeof acquireCivilianFleet>>;
