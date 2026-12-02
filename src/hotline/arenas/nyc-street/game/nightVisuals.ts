import * as THREE from 'three';
import { NIGHT_CONFIG } from './lighting';
import type { TrafficCar } from './traffic';

function makeFlareTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(size, size);
  const rays = [
    { angle: -Math.PI / 4, width: 2.3, forward: 115, back: 85, strength: 0.78 },
    { angle: Math.PI / 4, width: 2.0, forward: 82, back: 110, strength: 0.68 },
    { angle: 0, width: 1.3, forward: 74, back: 63, strength: 0.3 },
    { angle: Math.PI / 2, width: 1.2, forward: 55, back: 69, strength: 0.22 },
  ];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x - size / 2 + 0.5, dy = y - size / 2 + 0.5;
    const radius = Math.hypot(dx, dy);
    const core = Math.exp(-Math.pow(radius / 5.2, 2));
    let alpha = core * 0.92 + Math.exp(-Math.pow(radius / 19, 2)) * 0.3
      + Math.exp(-Math.pow(radius / 62, 2)) * 0.045;
    for (const ray of rays) {
      const along = dx * Math.cos(ray.angle) + dy * Math.sin(ray.angle);
      const across = -dx * Math.sin(ray.angle) + dy * Math.cos(ray.angle);
      const length = along > 0 ? ray.forward : ray.back;
      const taper = Math.max(0, 1 - Math.abs(along) / length);
      alpha += ray.strength * Math.exp(-Math.pow(across / ray.width, 2)) * taper * taper;
    }
    const i = (y * size + x) * 4;
    pixels.data[i] = 255;
    pixels.data[i + 1] = 247 - Math.min(22, radius * 0.15);
    pixels.data[i + 2] = 223 - Math.min(48, radius * 0.3);
    pixels.data[i + 3] = Math.round(Math.min(1, alpha) * 255);
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Reuses a small pool of real lights; all other lamps are cheap instanced halos and road pools. */
export function createNightVisuals(scene: THREE.Scene, highway: boolean, quality: 'balanced' | 'high' | 'ultra') {
  const count = quality === 'balanced' ? 18 : 32;
  const group = new THREE.Group();
  group.name = 'Night street illumination';
  scene.add(group);
  const lights = Array.from({ length: quality === 'balanced' ? 4 : NIGHT_CONFIG.street.realLights }, () => {
    const light = new THREE.PointLight(NIGHT_CONFIG.street.color, 0, NIGHT_CONFIG.street.distance, 2);
    light.layers.enable(2);
    group.add(light);
    return light;
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,232,176,0.65)');
  gradient.addColorStop(0.18, 'rgba(255,184,90,0.32)');
  gradient.addColorStop(1, 'rgba(255,171,75,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Soft asymmetric diffraction rays, with a compact core instead of an orange disk.
  const glintTexture = makeFlareTexture();
  const poolMat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, blending: THREE.AdditiveBlending });
  const haloMat = poolMat.clone();
  haloMat.map = glintTexture;
  haloMat.color.setHex(0xffd18a);
  haloMat.side = THREE.DoubleSide;
  const reflectionMat = poolMat.clone();
  reflectionMat.opacity = 0;
  const poolGeo = new THREE.PlaneGeometry(26, 31);
  const haloGeo = new THREE.PlaneGeometry(4.5, 4.5);
  const reflectionGeo = new THREE.PlaneGeometry(3.2, 19);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, count);
  const halos = new THREE.InstancedMesh(haloGeo, haloMat, count);
  const reflections = new THREE.InstancedMesh(reflectionGeo, reflectionMat, count);
  for (const mesh of [pools, halos, reflections]) {
    mesh.frustumCulled = false;
    mesh.layers.enable(2);
    group.add(mesh);
  }
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = lightCanvas.height = 64;
  const lightCtx = lightCanvas.getContext('2d')!;
  const lightGradient = lightCtx.createRadialGradient(32, 32, 1, 32, 32, 32);
  lightGradient.addColorStop(0, 'rgba(255,255,255,1)');
  lightGradient.addColorStop(0.1, 'rgba(255,255,255,0.78)');
  lightGradient.addColorStop(0.34, 'rgba(255,255,255,0.22)');
  lightGradient.addColorStop(1, 'rgba(255,255,255,0)');
  lightCtx.fillStyle = lightGradient;
  lightCtx.fillRect(0, 0, 64, 64);
  const lightTexture = new THREE.CanvasTexture(lightCanvas);
  lightTexture.colorSpace = THREE.SRGBColorSpace;
  const coreGeo = new THREE.PlaneGeometry(0.95, 0.95);
  const coreMat = new THREE.MeshBasicMaterial({ map: lightTexture, color: 0xffe4b2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  coreMat.color.setRGB(2.2, 1.55, 0.88);
  const cores = new THREE.InstancedMesh(coreGeo, coreMat, count);
  cores.frustumCulled = false;
  cores.layers.enable(2);
  group.add(cores);
  const carGeo = new THREE.PlaneGeometry(1.65, 1.65);
  const outerGeo = new THREE.PlaneGeometry(4.3, 4.3);
  const carReflectionGeo = new THREE.PlaneGeometry(1.25, 11);
  const beamGeo = new THREE.PlaneGeometry(3.2, 17);
  const whiteMat = new THREE.MeshBasicMaterial({ map: glintTexture, color: 0xfff2dc, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  whiteMat.color.setRGB(1.55, 1.36, 1.13);
  const redMat = whiteMat.clone();
  redMat.color.setRGB(1.35, 0.12, 0.08);
  const whiteRoadMat = whiteMat.clone();
  const redRoadMat = redMat.clone();
  const whiteOuterMat = whiteMat.clone();
  const redOuterMat = redMat.clone();
  const beamMat = whiteMat.clone();
  for (const mat of [whiteRoadMat, redRoadMat, whiteOuterMat, redOuterMat, beamMat]) mat.map = lightTexture;
  const maxCars = 96;
  const whiteHalos = new THREE.InstancedMesh(carGeo, whiteMat, maxCars);
  const redHalos = new THREE.InstancedMesh(carGeo, redMat, maxCars);
  const whiteStreaks = new THREE.InstancedMesh(carReflectionGeo, whiteRoadMat, maxCars);
  const redStreaks = new THREE.InstancedMesh(carReflectionGeo, redRoadMat, maxCars);
  const whiteOuter = new THREE.InstancedMesh(outerGeo, whiteOuterMat, maxCars / 2);
  const redOuter = new THREE.InstancedMesh(outerGeo, redOuterMat, maxCars / 2);
  const beams = new THREE.InstancedMesh(beamGeo, beamMat, maxCars / 2);
  const carMeshes = [whiteHalos, redHalos, whiteStreaks, redStreaks, whiteOuter, redOuter, beams];
  for (const mesh of carMeshes) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.layers.enable(2);
    group.add(mesh);
  }
  const matrix = new THREE.Matrix4();
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const upright = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const interval = highway ? 28 : 30;
  const zOffset = highway ? 14 : 15;
  let lastIndex = Infinity;
  let amount = 0;

  function location(index: number) {
    const z = zOffset + index * interval;
    const side = highway
      ? ((index % 3 + Math.floor(index / 3)) % 2 === 0 ? -1 : 1)
      : ((index + (1337 + (((Math.floor(index / 2) % 15) + 15) % 15) * 101)) % 2 === 0 ? -1 : 1);
    return { z, x: side * (highway ? 6.6 : 7.2) };
  }
  function update(playerZ: number, blend: number, cars: TrafficCar[]) {
    const first = Math.floor((playerZ - zOffset) / interval) - 3;
    if (first !== lastIndex) {
      lastIndex = first;
      for (let i = 0; i < count; i++) {
        const { x, z } = location(first + i);
        pos.set(x, highway ? 0.055 : 0.045, z);
        matrix.compose(pos, flat, scale);
        pools.setMatrixAt(i, matrix);
        pos.set(x, highway ? 0.06 : 0.05, z + 2);
        matrix.compose(pos, flat, scale);
        reflections.setMatrixAt(i, matrix);
        // The lens is inside a solid lamp housing. Draw the flare just in
        // front of its near face so depth testing does not hide the rays.
        pos.set(x, highway ? 11.33 : 9.05, z - 0.38);
        matrix.compose(pos, upright, scale);
        halos.setMatrixAt(i, matrix);
        cores.setMatrixAt(i, matrix);
      }
      pools.instanceMatrix.needsUpdate = true;
      reflections.instanceMatrix.needsUpdate = true;
      halos.instanceMatrix.needsUpdate = true;
      cores.instanceMatrix.needsUpdate = true;
    }
    amount = blend;
    poolMat.opacity = blend * NIGHT_CONFIG.street.poolOpacity;
    haloMat.opacity = blend * NIGHT_CONFIG.street.haloOpacity;
    coreMat.opacity = blend * NIGHT_CONFIG.street.coreOpacity;
    reflectionMat.opacity = blend * NIGHT_CONFIG.street.reflectionOpacity;
    whiteMat.opacity = blend * NIGHT_CONFIG.trafficGlow.headOpacity;
    redMat.opacity = blend * NIGHT_CONFIG.trafficGlow.tailOpacity;
    whiteRoadMat.opacity = blend * NIGHT_CONFIG.trafficGlow.headRoadOpacity;
    redRoadMat.opacity = blend * NIGHT_CONFIG.trafficGlow.tailRoadOpacity;
    whiteOuterMat.opacity = redOuterMat.opacity = blend * NIGHT_CONFIG.trafficGlow.outerOpacity;
    beamMat.opacity = blend * NIGHT_CONFIG.trafficGlow.beamOpacity;
    let whiteCount = 0, redCount = 0;
    if (blend > 0.001) for (const car of cars) {
      const distance = car.z - playerZ;
      if (!car.car.visible || distance < -35 || distance > 320 || !car.car.userData.headlights) continue;
      const approaching = car.dir < 0;
      const halo = approaching ? whiteHalos : redHalos;
      const streak = approaching ? whiteStreaks : redStreaks;
      const outer = approaching ? whiteOuter : redOuter;
      const slot = approaching ? whiteCount++ : redCount++;
      if (slot >= maxCars / 2) continue;
      const farScale = THREE.MathUtils.clamp(1.25 - distance / 450, 0.35, 1);
      const lampZ = car.z - car.halfLength - 0.18;
      scale.setScalar(farScale);
      pos.set(car.x, 0.85, lampZ);
      matrix.compose(pos, upright, scale);
      outer.setMatrixAt(slot, matrix);
      if (approaching) {
        pos.set(car.x, 0.06, car.z - 9.5);
        matrix.compose(pos, flat, scale);
        beams.setMatrixAt(slot, matrix);
      }
      scale.setScalar(farScale);
      for (const offset of [-0.67, 0.67]) {
        const n = slot * 2 + (offset > 0 ? 1 : 0);
        pos.set(car.x + offset, 0.85, lampZ);
        matrix.compose(pos, upright, scale);
        halo.setMatrixAt(n, matrix);
        pos.set(car.x + offset, 0.065, car.z - 4);
        matrix.compose(pos, flat, scale);
        streak.setMatrixAt(n, matrix);
      }
    }
    whiteHalos.count = whiteStreaks.count = Math.min(whiteCount * 2, maxCars);
    redHalos.count = redStreaks.count = Math.min(redCount * 2, maxCars);
    whiteOuter.count = beams.count = Math.min(whiteCount, maxCars / 2);
    redOuter.count = Math.min(redCount, maxCars / 2);
    for (const mesh of carMeshes) mesh.instanceMatrix.needsUpdate = true;
    const nearest = Math.round((playerZ - zOffset) / interval);
    for (let i = 0; i < lights.length; i++) {
      const index = nearest + i - Math.floor(lights.length / 2) + 1;
      const { x, z } = location(index);
      const distance = Math.abs(z - playerZ);
      lights[i].position.set(x, highway ? 10.8 : 8.65, z);
      lights[i].intensity = amount * NIGHT_CONFIG.street.intensity * THREE.MathUtils.clamp((NIGHT_CONFIG.street.visibleDistance - distance) / 80, 0, 1);
    }
    group.visible = blend > 0.001;
  }
  return {
    update,
    dispose() {
      scene.remove(group);
      poolGeo.dispose(); haloGeo.dispose(); reflectionGeo.dispose(); coreGeo.dispose(); carGeo.dispose(); outerGeo.dispose(); carReflectionGeo.dispose(); beamGeo.dispose();
      poolMat.dispose(); haloMat.dispose(); reflectionMat.dispose(); coreMat.dispose(); texture.dispose(); glintTexture.dispose();
      whiteMat.dispose(); redMat.dispose(); whiteRoadMat.dispose(); redRoadMat.dispose(); whiteOuterMat.dispose(); redOuterMat.dispose(); beamMat.dispose(); lightTexture.dispose();
      lights.forEach(light => light.dispose());
    },
  };
}