import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { assetPath, type Car } from "../catalog";
import { DAY_CONFIG } from "../hotline/arenas/nyc-street/game/lighting";
import { loadLocalModel } from "./localAssets";
import { naturalPaint } from "./showroom";

type LampCluster = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cy: number;
  n: number;
};

function makeBrakeHaloTexture(): T.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  // Pure saturated crimson gradient (zero pink/white washout)
  g.addColorStop(0, "rgba(220, 8, 8, 1.0)");
  g.addColorStop(0.28, "rgba(196, 0, 0, 0.78)");
  g.addColorStop(0.6, "rgba(140, 0, 0, 0.25)");
  g.addColorStop(1, "rgba(90, 0, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function makeRecessAoTexture(): T.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, "rgba(0, 0, 0, 0.78)");
  g.addColorStop(0.55, "rgba(0, 0, 0, 0.42)");
  g.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(canvas);
}

function clusterPoints(pts: T.Vector3[], radius: number): LampCluster[] {
  const clusters: LampCluster[] = [];
  for (const p of pts) {
    let best: LampCluster | undefined;
    let bestD = radius;
    for (const c of clusters) {
      const d = Math.hypot(p.x - c.cx, p.y - c.cy);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      best.n++;
      best.minX = Math.min(best.minX, p.x);
      best.maxX = Math.max(best.maxX, p.x);
      best.minY = Math.min(best.minY, p.y);
      best.maxY = Math.max(best.maxY, p.y);
      best.minZ = Math.min(best.minZ, p.z);
      best.maxZ = Math.max(best.maxZ, p.z);
      best.cx = (best.minX + best.maxX) * 0.5;
      best.cy = (best.minY + best.maxY) * 0.5;
    } else {
      clusters.push({
        minX: p.x,
        maxX: p.x,
        minY: p.y,
        maxY: p.y,
        minZ: p.z,
        maxZ: p.z,
        cx: p.x,
        cy: p.y,
        n: 1,
      });
    }
  }
  return clusters;
}

/**
 * Splits rear triangles (z < -0.5 in car space) out of a shared front+rear light mesh
 * (e.g. Lamborghini `lights` or Limousine `Lights`) so braking illuminates ONLY the rear lamps.
 */
function splitRearLightMesh(mesh: T.Mesh, rearZCut = -0.5): T.Mesh | undefined {
  const geo = mesh.geometry;
  const pos = geo.getAttribute("position");
  if (!pos) return undefined;
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const nPos = nonIdx.getAttribute("position");
  const count = nPos.count;
  const vA = new T.Vector3(),
    vB = new T.Vector3(),
    vC = new T.Vector3();
  const rearIdx: number[] = [];
  const frontIdx: number[] = [];
  for (let i = 0; i < count; i += 3) {
    vA.fromBufferAttribute(nPos, i).applyMatrix4(mesh.matrixWorld);
    vB.fromBufferAttribute(nPos, i + 1).applyMatrix4(mesh.matrixWorld);
    vC.fromBufferAttribute(nPos, i + 2).applyMatrix4(mesh.matrixWorld);
    const avgZ = (vA.z + vB.z + vC.z) / 3;
    const target = avgZ < rearZCut ? rearIdx : frontIdx;
    target.push(i, i + 1, i + 2);
  }
  if (!rearIdx.length || !frontIdx.length) {
    if (nonIdx !== geo) nonIdx.dispose();
    return undefined;
  }

  const buildSubset = (indices: number[]) => {
    const out = new T.BufferGeometry();
    for (const [key, attr] of Object.entries(nonIdx.attributes)) {
      const itemSize = attr.itemSize;
      const arr = new Float32Array(indices.length * itemSize);
      for (let i = 0; i < indices.length; i++) {
        const src = indices[i];
        arr[i * itemSize] = attr.getX(src);
        if (itemSize > 1) arr[i * itemSize + 1] = attr.getY(src);
        if (itemSize > 2) arr[i * itemSize + 2] = attr.getZ(src);
        if (itemSize > 3) arr[i * itemSize + 3] = attr.getW(src);
      }
      out.setAttribute(key, new T.BufferAttribute(arr, itemSize));
    }
    return out;
  };

  const frontGeo = buildSubset(frontIdx);
  const rearGeo = buildSubset(rearIdx);
  if (nonIdx !== geo) nonIdx.dispose();
  geo.dispose();
  mesh.geometry = frontGeo;

  const baseMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const rearMat = baseMat.clone();
  rearMat.name = `${baseMat.name || "lights"}_rear`;
  const rearMesh = new T.Mesh(rearGeo, rearMat);
  rearMesh.name = `${mesh.name}_rear_brake`;
  rearMesh.position.copy(mesh.position);
  rearMesh.rotation.copy(mesh.rotation);
  rearMesh.scale.copy(mesh.scale);
  rearMesh.castShadow = mesh.castShadow;
  rearMesh.receiveShadow = mesh.receiveShadow;
  mesh.parent?.add(rearMesh);
  return rearMesh;
}

export async function loadPlayerModel(id: Car["id"]) {
  const { scene: root } = await loadLocalModel(
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
    assetPath(id),
  );
  naturalPaint(root, id);
  root.updateMatrixWorld(true);

  const geometries = new Set<T.BufferGeometry>(),
    materials = new Set<T.Material>(),
    textures = new Set<T.Texture>();
  const wheelPivots: T.Object3D[] = [],
    brakeLamps: { mat: T.MeshStandardMaterial; idle: number; peak: number }[] = [];
  const brakeMeshes: T.Mesh[] = [];
  const haloSourceMeshes: T.Mesh[] = [];
  const sampleLampColor = new T.Color(DAY_CONFIG.tailLight.emissiveHex);

  // Pre-split any shared front+rear `lights` mesh (e.g. Lamborghini, Limousine)
  const sharedLightMeshes: T.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as T.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.some((m) => /^lights$/i.test(m.name))) {
      sharedLightMeshes.push(mesh);
    }
  });
  for (const sm of sharedLightMeshes) {
    splitRearLightMesh(sm, -0.5);
  }
  root.updateMatrixWorld(true);

  root.traverse((o) => {
    if (o.userData.role === "wheel") {
      o.rotation.order = "YXZ";
      wheelPivots.push(o);
    }
    const mesh = o as T.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let mi = 0; mi < mats.length; mi++) {
      let m = mats[mi];

      // Upgrade opaque/dark car windows to crisp reflective MeshPhysicalMaterial glass.
      if (
        m instanceof T.MeshStandardMaterial &&
        !(m instanceof T.MeshPhysicalMaterial) &&
        /^(glass|window|f40_window|ext_glass_windows|shuttle glass)/i.test(m.name) &&
        !/glass_light|glass_sefid/i.test(m.name)
      ) {
        const phys = new T.MeshPhysicalMaterial({
          name: m.name,
          color: DAY_CONFIG.glass.colorHex,
          metalness: DAY_CONFIG.glass.metalness,
          roughness: DAY_CONFIG.glass.roughness,
          clearcoat: DAY_CONFIG.glass.clearcoat,
          clearcoatRoughness: DAY_CONFIG.glass.clearcoatRoughness,
          ior: DAY_CONFIG.glass.ior,
          envMapIntensity: DAY_CONFIG.glass.envMapIntensity,
          transparent: m.transparent,
          opacity: m.transparent ? Math.max(m.opacity, 0.72) : 1,
          depthWrite: !m.transparent,
        });
        phys.userData = { ...m.userData, surface: "glass" };
        m.dispose();
        m = phys;
        if (Array.isArray(mesh.material)) mesh.material[mi] = phys;
        else mesh.material = phys;
      }

      materials.add(m);
      for (const v of Object.values(m)) {
        if (v instanceof T.Texture) {
          v.anisotropy = DAY_CONFIG.road.anisotropy;
          v.minFilter = T.LinearMipmapLinearFilter;
          v.magFilter = T.LinearFilter;
          textures.add(v);
        }
      }

      // Tone down Skyline's milky outer clear lens cover so deep #c40000 tail lights never look washed-out pink.
      if (
        id === "skyline" &&
        m instanceof T.MeshStandardMaterial &&
        /glass_sefid/i.test(m.name)
      ) {
        m.color.setHex(0xb8c6d6);
        m.opacity = 0.05;
        m.roughness = 0.04;
        m.depthWrite = false;
      }

      // Ground recessed bumper/underbody cavities with low ambient reflection (occlusion depth).
      if (
        m instanceof T.MeshStandardMaterial &&
        /^(black|plastic\.001|underside|f40_carbon|f40_grid|rrpbrglossblack)$/i.test(
          m.name,
        )
      ) {
        m.envMapIntensity = 0.18;
      }

      const isSkylineRings = id === "skyline" && m.name === "Material.001";
      const isSkylineCore = id === "skyline" && m.name === "white_light";
      const isBrakeLamp =
        isSkylineRings ||
        isSkylineCore ||
        m.userData.surface === "taillight" ||
        /brakelight|taillight|tail_lamp|rearlight|shuttle tail|glass_light_int|esta80_brake|esta80_running|lights_rear/i.test(
          m.name,
        );

      if (isBrakeLamp && m instanceof T.MeshStandardMaterial) {
        if (isSkylineCore) {
          // Bright red-orange layered inner core inside Skyline's 4 circular rings
          m.color.setHex(DAY_CONFIG.tailLight.coreColorHex);
          m.emissive.setHex(DAY_CONFIG.tailLight.coreEmissiveHex);
          m.roughness = 0.12;
          m.metalness = 0.05;
          m.emissiveIntensity = DAY_CONFIG.tailLight.coreIdleEmissive;
          brakeLamps.push({
            mat: m,
            idle: DAY_CONFIG.tailLight.coreIdleEmissive,
            peak: DAY_CONFIG.tailLight.coreBrakeEmissive,
          });
        } else {
          // Deep ruby-red (#c40000) layered lens with controlled medium emissive (zero pink clipping)
          m.color.setHex(DAY_CONFIG.tailLight.colorHex);
          m.emissive.setHex(DAY_CONFIG.tailLight.emissiveHex);
          m.roughness = DAY_CONFIG.tailLight.roughness;
          m.metalness = 0.06;
          if (m instanceof T.MeshPhysicalMaterial) {
            m.clearcoat = DAY_CONFIG.tailLight.clearcoat;
            m.clearcoatRoughness = DAY_CONFIG.tailLight.clearcoatRoughness;
          }
          if (m.map && !m.emissiveMap) m.emissiveMap = m.map;
          m.emissiveIntensity = DAY_CONFIG.tailLight.idleEmissive;
          brakeLamps.push({
            mat: m,
            idle: DAY_CONFIG.tailLight.idleEmissive,
            peak: DAY_CONFIG.tailLight.brakeEmissive,
          });
        }

        if (!brakeMeshes.includes(mesh)) brakeMeshes.push(mesh);

        const isPrimaryHalo =
          id === "skyline"
            ? m.name === "Material.001"
            : id === "supra"
              ? m.name === "esta80_brake"
              : true;
        if (isPrimaryHalo && !haloSourceMeshes.includes(mesh)) {
          haloSourceMeshes.push(mesh);
        }
      }
    }
  });

  root.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(root, true);
  const size = box.getSize(new T.Vector3());
  const front = wheelPivots
    .filter((w) => w.userData.front)
    .map((w) => w.getWorldPosition(new T.Vector3()));
  const rear = wheelPivots
    .filter((w) => !w.userData.front)
    .map((w) => w.getWorldPosition(new T.Vector3()));
  const chassis = {
    width: size.x,
    length: size.z,
    height: size.y,
    halfTrack: Math.abs(front[0].x - front[1].x) * 0.5,
    frontAxle: (front[0].z + front[1].z) * 0.5,
    rearAxle: (rear[0].z + rear[1].z) * 0.5,
    wheelRadius: wheelPivots[0].userData.radius as number,
  };

  // Subtle under-spoiler & rear-bumper/exhaust contact AO planes so rear aero and exhaust tips feel grounded.
  const aoTex = makeRecessAoTexture();
  textures.add(aoTex);
  const aoMat = new T.MeshBasicMaterial({
    map: aoTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  materials.add(aoMat);
  const rearAoGeo = new T.PlaneGeometry(size.x * 0.86, 0.52);
  geometries.add(rearAoGeo);
  const rearBumperAo = new T.Mesh(rearAoGeo, aoMat);
  rearBumperAo.rotation.x = -Math.PI / 2;
  rearBumperAo.position.set(0, 0.025, box.min.z + 0.16);
  rearBumperAo.renderOrder = 2;
  root.add(rearBumperAo);

  // Extract rear taillight cluster centers for exact glow halos & left/right spill PointLights.
  const haloPts: T.Vector3[] = [];
  const tmpV = new T.Vector3();
  const sourceList = haloSourceMeshes.length ? haloSourceMeshes : brakeMeshes;
  for (const mesh of sourceList) {
    const pos = mesh.geometry.getAttribute("position");
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (tmpV.z < -0.5) haloPts.push(tmpV.clone());
    }
  }
  const mergeRadius = id === "bugatti" ? 0.28 : 0.105;
  const clusters = clusterPoints(haloPts, mergeRadius);

  const haloTex = clusters.length ? makeBrakeHaloTexture() : undefined;
  const haloSprites: { mat: T.SpriteMaterial; maxAlpha: number }[] = [];
  if (haloTex) {
    textures.add(haloTex);
    for (const c of clusters) {
      if (id !== "bugatti" && Math.abs(c.cx) < 0.16 && c.n < 40) continue;
      const spanX = Math.max(0.06, c.maxX - c.minX);
      const spanY = Math.max(0.06, c.maxY - c.minY);
      const mat = new T.SpriteMaterial({
        map: haloTex,
        color: sampleLampColor,
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
      });
      materials.add(mat);
      const sprite = new T.Sprite(mat);
      sprite.position.set(c.cx, c.cy, c.minZ - 0.014);
      sprite.scale.set(
        Math.max(0.15, spanX * 2.15),
        Math.max(0.15, spanY * 2.05),
        1,
      );
      sprite.visible = false;
      root.add(sprite);
      haloSprites.push({ mat, maxAlpha: DAY_CONFIG.tailLight.haloMaxAlpha });
    }
  }

  // Place left & right PointLights directly behind the actual tail light clusters
  const leftPts = haloPts.filter((p) => p.x > 0.12);
  const rightPts = haloPts.filter((p) => p.x < -0.12);
  const avgVec = (list: T.Vector3[], fallbackX: number) => {
    if (!list.length) {
      return new T.Vector3(
        fallbackX,
        Math.max(0.48, size.y * 0.52),
        box.min.z - 0.16,
      );
    }
    const acc = new T.Vector3();
    let minZ = Infinity;
    for (const v of list) {
      acc.add(v);
      if (v.z < minZ) minZ = v.z;
    }
    acc.divideScalar(list.length);
    acc.z = minZ - 0.15;
    return acc;
  };
  const leftLight = new T.PointLight(sampleLampColor, 0, 3.0, 2.0);
  const rightLight = new T.PointLight(sampleLampColor, 0, 3.0, 2.0);
  leftLight.position.copy(avgVec(leftPts, size.x * 0.34));
  rightLight.position.copy(avgVec(rightPts, -size.x * 0.34));
  root.add(leftLight, rightLight);

  let brakeLevel = 0;

  return {
    root,
    chassis,
    materials,
    reset() {
      brakeLevel = 0;
      leftLight.intensity = 0;
      rightLight.intensity = 0;
      wheelPivots.forEach((w) => w.rotation.set(0, 0, 0, "YXZ"));
      brakeLamps.forEach(({ mat, idle }) => {
        mat.emissiveIntensity = idle;
      });
      for (const h of haloSprites) {
        h.mat.opacity = 0;
      }
      root.traverse((o) => {
        if (o instanceof T.Sprite) o.visible = false;
      });
    },
    tick(dt: number, speed: number, steer: number, brake: boolean) {
      for (const w of wheelPivots) {
        w.rotation.x =
          (w.rotation.x + (speed * dt) / Math.max(0.18, w.userData.radius)) %
          (Math.PI * 2);
        w.rotation.y = w.userData.front ? steer : 0;
      }
      const target = brake ? 1 : 0;
      const rate = brake ? 28 : 12;
      brakeLevel += (target - brakeLevel) * Math.min(1, dt * rate);
      const lightPower = brakeLevel * 1.45;
      leftLight.intensity = lightPower;
      rightLight.intensity = lightPower;
      for (const { mat, idle, peak } of brakeLamps) {
        mat.emissiveIntensity = idle + (peak - idle) * brakeLevel;
      }
      const showHalo = brakeLevel > 0.015;
      for (let i = 0; i < haloSprites.length; i++) {
        haloSprites[i].mat.opacity = showHalo
          ? brakeLevel * haloSprites[i].maxAlpha
          : 0;
      }
      if (haloSprites.length) {
        root.traverse((o) => {
          if (o instanceof T.Sprite) o.visible = showHalo;
        });
      }
    },
    dispose() {
      root.removeFromParent();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => {
        t.dispose();
        if (
          typeof ImageBitmap !== "undefined" &&
          t.image instanceof ImageBitmap
        )
          t.image.close();
      });
    },
  };
}
export function softboxEnvironment(renderer: T.WebGLRenderer) {
  const room = new RoomEnvironment();
  room.traverse((node) => {
    const mesh = node as T.Mesh<T.BufferGeometry, T.Material>;
    if (!mesh.isMesh) return;
    if (mesh.material instanceof T.MeshStandardMaterial)
      mesh.material.color.setHex(0x586579);
    if (mesh.material instanceof T.MeshLambertMaterial) {
      mesh.material.emissiveIntensity *= 0.65;
      mesh.material.emissive.setHex(
        mesh.position.x < 0
          ? 0xc6dcff
          : mesh.position.z < 0
            ? 0xffdfbf
            : 0xf9fbff,
      );
    }
  });
  const gen = new T.PMREMGenerator(renderer);
  const target = gen.fromScene(room, 0.04);
  gen.dispose();
  room.dispose();
  return target;
}
