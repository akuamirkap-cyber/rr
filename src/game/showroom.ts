import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

export const ROOM_URL = "/assets/showroom/atelier-01.glb";
export const ROOM_HDR = "/assets/showroom/skylit-garage.hdr";

function applyCreasedPaintNormals(
  geometry: T.BufferGeometry,
  creaseDeg = 35,
): T.BufferGeometry {
  const posInput = geometry.getAttribute("position");
  if (!posInput) return geometry;
  const result = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const posAttr = result.getAttribute("position");
  const vertexCount = posAttr.count;
  const faceCount = Math.floor(vertexCount / 3);
  if (faceCount <= 0) return result;

  const positions = new Float64Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    positions[3 * i] = posAttr.getX(i);
    positions[3 * i + 1] = posAttr.getY(i);
    positions[3 * i + 2] = posAttr.getZ(i);
  }

  const creaseDot = Math.cos(T.MathUtils.degToRad(creaseDeg));
  const rawNormals = new Float64Array(faceCount * 3);
  const unitNormals = new Float64Array(faceCount * 3);

  for (let f = 0; f < faceCount; f++) {
    const f9 = 9 * f;
    const ax = positions[f9],
      ay = positions[f9 + 1],
      az = positions[f9 + 2];
    const bx = positions[f9 + 3],
      by = positions[f9 + 4],
      bz = positions[f9 + 5];
    const cx = positions[f9 + 6],
      cy = positions[f9 + 7],
      cz = positions[f9 + 8];
    const v1x = cx - bx,
      v1y = cy - by,
      v1z = cz - bz;
    const v2x = ax - bx,
      v2y = ay - by,
      v2z = az - bz;
    const nx = v1y * v2z - v1z * v2y;
    const ny = v1z * v2x - v1x * v2z;
    const nz = v1x * v2y - v1y * v2x;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const f3 = 3 * f;
    rawNormals[f3] = nx;
    rawNormals[f3 + 1] = ny;
    rawNormals[f3 + 2] = nz;
    if (len > 1e-12) {
      const inv = 1 / len;
      unitNormals[f3] = nx * inv;
      unitNormals[f3 + 1] = ny * inv;
      unitNormals[f3 + 2] = nz * inv;
    } else {
      unitNormals[f3] = 0;
      unitNormals[f3 + 1] = 1;
      unitNormals[f3 + 2] = 0;
    }
  }

  const hashScale = 2e4;
  const vertexIds = new Int32Array(vertexCount);
  const quantized = new Int32Array(vertexCount * 3);
  let tableSize = 1;
  while (tableSize < vertexCount * 2) tableSize <<= 1;
  const tableMask = tableSize - 1;
  const table = new Int32Array(tableSize);

  let uniqueCount = 0;
  for (let i = 0; i < vertexCount; i++) {
    const i3 = 3 * i;
    const qx = Math.round(positions[i3] * hashScale);
    const qy = Math.round(positions[i3 + 1] * hashScale);
    const qz = Math.round(positions[i3 + 2] * hashScale);
    let slot =
      (Math.imul(qx, 73856093) ^
        Math.imul(qy, 19349663) ^
        Math.imul(qz, 83492791)) &
      tableMask;
    while (true) {
      const id = table[slot];
      if (id === 0) {
        const q3 = 3 * uniqueCount;
        quantized[q3] = qx;
        quantized[q3 + 1] = qy;
        quantized[q3 + 2] = qz;
        table[slot] = uniqueCount + 1;
        vertexIds[i] = uniqueCount++;
        break;
      }
      const q3 = 3 * (id - 1);
      if (
        quantized[q3] === qx &&
        quantized[q3 + 1] === qy &&
        quantized[q3 + 2] === qz
      ) {
        vertexIds[i] = id - 1;
        break;
      }
      slot = (slot + 1) & tableMask;
    }
  }

  const bucketOffsets = new Int32Array(uniqueCount + 1);
  for (let i = 0; i < vertexCount; i++) bucketOffsets[vertexIds[i] + 1]++;
  for (let i = 0; i < uniqueCount; i++)
    bucketOffsets[i + 1] += bucketOffsets[i];

  const bucketFaces = new Int32Array(vertexCount);
  const bucketCursors = bucketOffsets.slice(0, uniqueCount);
  for (let f = 0; f < faceCount; f++) {
    const f3 = 3 * f;
    bucketFaces[bucketCursors[vertexIds[f3]]++] = f;
    bucketFaces[bucketCursors[vertexIds[f3 + 1]]++] = f;
    bucketFaces[bucketCursors[vertexIds[f3 + 2]]++] = f;
  }

  const normalArray = new Float32Array(vertexCount * 3);
  for (let f = 0; f < faceCount; f++) {
    const f3 = 3 * f;
    const ux = unitNormals[f3],
      uy = unitNormals[f3 + 1],
      uz = unitNormals[f3 + 2];
    for (let n = 0; n < 3; n++) {
      const i = f3 + n;
      const id = vertexIds[i];
      let sumX = 0,
        sumY = 0,
        sumZ = 0;
      for (
        let k = bucketOffsets[id], end = bucketOffsets[id + 1];
        k < end;
        k++
      ) {
        const o3 = 3 * bucketFaces[k];
        const ox = unitNormals[o3],
          oy = unitNormals[o3 + 1],
          oz = unitNormals[o3 + 2];
        if (ux * ox + uy * oy + uz * oz > creaseDot) {
          sumX += rawNormals[o3];
          sumY += rawNormals[o3 + 1];
          sumZ += rawNormals[o3 + 2];
        }
      }
      const lenSq = sumX * sumX + sumY * sumY + sumZ * sumZ;
      if (lenSq > 1e-18) {
        const inv = 1 / Math.sqrt(lenSq);
        normalArray[3 * i] = sumX * inv;
        normalArray[3 * i + 1] = sumY * inv;
        normalArray[3 * i + 2] = sumZ * inv;
      } else {
        normalArray[3 * i] = ux;
        normalArray[3 * i + 1] = uy;
        normalArray[3 * i + 2] = uz;
      }
    }
  }

  result.setAttribute("normal", new T.BufferAttribute(normalArray, 3));
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

export function naturalPaint(root: T.Object3D, id: string) {
  const seen = new Set<T.Material>();
  const fixedGeos = new Map<T.BufferGeometry, T.BufferGeometry>();
  root.traverse((node) => {
    const mesh = node as T.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const hasPaint = mats.some((m) => m.userData?.surface === "paint");
    if (hasPaint && mesh.geometry) {
      let clean = fixedGeos.get(mesh.geometry);
      if (!clean) {
        clean = applyCreasedPaintNormals(mesh.geometry, 35);
        fixedGeos.set(mesh.geometry, clean);
      }
      mesh.geometry = clean;
    }
    for (const mat of mats) {
      if (seen.has(mat) || !(mat instanceof T.MeshStandardMaterial)) continue;
      seen.add(mat);
      if (
        mat.userData.surface === "paint" &&
        mat instanceof T.MeshPhysicalMaterial
      ) {
        // Rich metallic clearcoat (clearcoat 1.0, roughness ~0.05) reflecting sky & clouds while keeping strong sun/shadow contrast.
        mat.metalness = ["skyline", "porsche", "bugatti"].includes(id)
          ? 0.44
          : id === "ferrari"
            ? 0.4
            : 0.42;
        mat.roughness = 0.25;
        mat.clearcoat = 1.0;
        mat.clearcoatRoughness = 0.05;
        mat.ior = 1.52;
        mat.specularIntensity = 0.9;
        mat.envMapIntensity = 1.05;
        mat.emissive.setHex(0);
        mat.emissiveIntensity = 0;
      } else if (
        /tyre|tire|rubber/.test(mat.name.toLowerCase()) ||
        (id === "ferrari" && mat.name === "Scene_-_Root.002")
      ) {
        mat.metalness = 0.015;
        mat.roughness = 0.82;
        if (id === "ferrari" && mat.name === "Scene_-_Root.002")
          mat.color.setHex(0x252526);
      } else if (
        /^(glass|window|f40_window|ext_glass_windows|shuttle glass)/i.test(
          mat.name,
        ) &&
        !/glass_light|glass_sefid/i.test(mat.name)
      ) {
        mat.color.setHex(0x0c1219);
        mat.roughness = 0.04;
        mat.metalness = 0.22;
        mat.envMapIntensity = 1.68;
        if (mat instanceof T.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.03;
          mat.ior = 1.52;
        }
        if (mat.transparent) {
          mat.opacity = Math.max(mat.opacity, 0.72);
          mat.depthWrite = false;
        }
      } else if (id === "ferrari" && /F40_Glass/.test(mat.name)) {
        mat.roughness = 0.045;
        mat.metalness = 0.18;
        mat.envMapIntensity = 1.55;
        if (mat.transparent) {
          mat.color.setHex(0x1e2732);
          mat.opacity = 0.65;
          mat.depthWrite = false;
        }
      }
    }
  });
  fixedGeos.forEach((clean, orig) => {
    if (clean !== orig) orig.dispose();
  });
}

export function prepareRoom(source: T.Group) {
  const room = source.clone(true);
  room.name = "SUPERGT / Atelier 01";
  room.traverse((node) => {
    const mesh = node as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    if (mesh.material.name === "Concrete_Tiles") {
      mesh.material.metalness = 0.09;
      mesh.material.roughness = 0.69;
      mesh.material.envMapIntensity = 0.27;
      mesh.material.emissiveIntensity = 0.5;
    }
    if (mesh.material.name === "Linear luminaires")
      mesh.material.emissiveIntensity = 3.8;
  });
  room.position.y = -0.006;
  return room;
}

export function showroomFloor() {
  const floor = new Reflector(new T.PlaneGeometry(34, 34), {
    color: 0xc9c8c5,
    textureWidth: 512,
    textureHeight: 512,
    multisample: 0,
    clipBias: 0.002,
  });
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.008;
  floor.name = "Satin floor reflection";
  const mat = floor.material as T.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.fragmentShader = mat.fragmentShader
    .replace(
      "vec4 base = texture2DProj( tDiffuse, vUv );",
      `
    vec2 uv = vUv.xy / vUv.w;
    vec4 base = texture2D(tDiffuse, uv) * 0.24;
    for (int i=0; i<8; i++) {
      float a = float(i) * 0.785398;
      base += texture2D(tDiffuse, uv + vec2(cos(a)*0.004, sin(a)*0.008)) * 0.095;
    }
  `,
    )
    .replace(
      "vec4( blendOverlay( base.rgb, color ), 1.0 )",
      "vec4(base.rgb, 0.13)",
    );
  floor.renderOrder = 1;
  return floor;
}

export function heroCamera(
  camera: T.PerspectiveCamera,
  size: T.Vector3,
  aspect: number,
  pitch: number,
  zoom: number,
) {
  const narrow = aspect < 0.94,
    yaw = 0.89;
  camera.fov = narrow
    ? T.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(T.MathUtils.degToRad(37 / 2)) / aspect),
      )
    : 37;
  const fy = T.MathUtils.clamp(pitch, 0.075, 0.38);
  const direction = new T.Vector3(
    Math.sin(yaw) * Math.cos(fy),
    Math.sin(fy),
    Math.cos(yaw) * Math.cos(fy),
  );
  const focus = new T.Vector3(0, size.y * 0.45, 0),
    tan = Math.tan(T.MathUtils.degToRad(camera.fov * 0.5));
  const width = narrow ? 0.95 : 0.68,
    height = narrow ? 0.31 : 0.45;
  let distance = 0;
  for (const x of [-size.x / 2, size.x / 2])
    for (const y of [0, size.y])
      for (const z of [-size.z / 2, size.z / 2]) {
        const dy = y - focus.y,
          depth = x * direction.x + dy * direction.y + z * direction.z;
        const px = x * Math.cos(yaw) - z * Math.sin(yaw),
          py =
            dy * Math.cos(fy) -
            (x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(fy);
        distance = Math.max(
          distance,
          depth + Math.abs(px) / (tan * aspect * width),
          depth + Math.abs(py) / (tan * height),
        );
      }
  camera.aspect = aspect;
  camera.near = 0.06;
  camera.far = 160;
  camera.position.copy(focus).addScaledVector(direction, distance * zoom);
  camera.lookAt(focus);
  camera.setViewOffset(
    1200 * aspect,
    1200,
    -1200 * aspect * (narrow ? 0.015 : 0.125),
    -1200 * (narrow ? -0.034 : 0.063),
    1200 * aspect,
    1200,
  );
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
