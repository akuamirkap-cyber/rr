import * as T from "three";
import { createSteeringAssembly } from "./assembly";
import { RIM_RADIUS } from "./wheel";
import { neutralSillAnchor } from "./handPostures";
import type { LeverContact } from "./leverGrip";
import { readHandleHulls } from "./leverContact";
import type { RallyModel } from "../hotline/arenas/rc-drift/pigeon/rally-model";

export type HotlineDriverFrame = {
  wheel: number;
  hands: number;
  window: number;
  reach: number;
  mode: "wheel" | "gear" | "brake";
  gear: string;
  visible: boolean;
  contact: boolean;
  skin: number;
};

// The native car looks along +Z with +X to the driver's left. APEX faces
// the driver. The conversion belongs at the mount, never in vehicle physics.
export async function mountHotlineDriver(
  car: RallyModel,
  layer: number,
  canvas: HTMLCanvasElement,
) {
  const required = (name: string) => {
    const obj = car.getObjectByName(name);
    if (!obj) throw new Error(`HOTLINE cockpit socket is missing: ${name}`);
    return obj;
  };
  const cockpit = required("cockpit"),
    column = required("steeringColumn");
  const gear = required("gearHandAnchor"),
    brake = required("brakeHandAnchor");
  const rig = createSteeringAssembly();
  const scale = 0.257 / RIM_RADIUS;
  rig.root.scale.setScalar(scale);
  rig.root.rotation.y = Math.PI;
  column.add(rig.root);
  rig.root.updateWorldMatrix(true, false);
  const contact: LeverContact = {
    kind: "gear",
    amount: 0,
    anchor: new T.Vector3(),
    rotation: new T.Quaternion(),
  };
  const inverseMount = new T.Matrix4(),
    mountQ = new T.Quaternion();
  const driverFacing = new T.Quaternion().setFromAxisAngle(
    new T.Vector3(0, 1, 0),
    Math.PI,
  );
  const debug = new URLSearchParams(location.search).has("rigDebug");
  const sill = new T.Vector3(0.982, 1.36, 0.19);
  rig.root.worldToLocal(cockpit.localToWorld(sill));
  // The HOTLINE seat is higher than the calibration seat. Fit the same
  // relaxed finger cascade once to the door, never to a moving camera.
  const referenceView = new T.Vector3(0, 0.035, 0.585)
    .applyAxisAngle(new T.Vector3(1, 0, 0), 0.17)
    .sub(neutralSillAnchor)
    .normalize();
  const eye = car.userData.sockets.driverEye.getWorldPosition(new T.Vector3());
  const seatView = rig.root.worldToLocal(eye).sub(sill).normalize();
  rig.setWindowAnchor(
    sill,
    new T.Quaternion().setFromUnitVectors(referenceView, seatView),
  );
  try {
    await rig.ready;
  } catch (error) {
    rig.dispose();
    throw error;
  }
  for (const [kind, socket] of [
    ["gear", gear],
    ["brake", brake],
  ] as const) {
    const position = socket.getWorldPosition(new T.Vector3());
    const orientation = socket
      .parent!.getWorldQuaternion(new T.Quaternion())
      .multiply(driverFacing);
    const units = rig.root.getWorldScale(new T.Vector3());
    const controlFromWorld = new T.Matrix4()
      .compose(position, orientation, units)
      .invert();
    rig.fitLever(kind, readHandleHulls(socket.parent!, controlFromWorld));
  }
  rig.root.traverse((node) => node.layers.enable(layer));
  const skinSurfaces = new Map<T.MeshPhysicalMaterial, T.Color>();
  rig.root.traverse((node) => {
    if (
      !node.name.includes("handMeshNode") &&
      !node.name.endsWith("continuous forearm")
    )
      return;
    const mat = (node as T.Mesh).material as T.MeshPhysicalMaterial;
    if (mat?.isMeshPhysicalMaterial) skinSurfaces.set(mat, mat.color.clone());
  });
  const nativePeach = new T.Color(0xf0c1a4),
    tint = new T.Color();
  let lastSkin = -1;
  canvas.dataset.driverRig = "APEX";
  const sync = (f: HotlineDriverFrame) => {
    if (lastSkin !== f.skin) {
      lastSkin = f.skin;
      tint.setHex(f.skin);
      tint.r /= nativePeach.r;
      tint.g /= nativePeach.g;
      tint.b /= nativePeach.b;
      skinSurfaces.forEach((base, mat) => mat.color.copy(base).multiply(tint));
    }
    rig.root.updateWorldMatrix(true, false);
    rig.setDriverVisible(f.visible);
    let target: LeverContact | undefined;
    if (f.visible && f.mode !== "wheel" && f.reach > 0) {
      const socket = f.mode === "gear" ? gear : brake;
      socket.updateWorldMatrix(true, false);
      inverseMount.copy(rig.root.matrixWorld).invert();
      contact.anchor
        .setFromMatrixPosition(socket.matrixWorld)
        .applyMatrix4(inverseMount);
      rig.root.getWorldQuaternion(mountQ).invert();
      socket.parent!.getWorldQuaternion(contact.rotation);
      contact.rotation.multiply(driverFacing).premultiply(mountQ);
      contact.amount = f.reach;
      contact.kind = f.mode;
      target = contact;
    }
    rig.setDriveFrame(f.wheel, f.hands, f.window, target);
    if (debug) {
      canvas.dataset.driverFrame = JSON.stringify({
        ...f,
        joints: rig.diagnostics().joints,
        wheelDegrees: T.MathUtils.radToDeg(f.wheel),
        target: target ? target.anchor.toArray() : null,
      });
    }
  };
  car.userData.syncApexDriver = sync;
  sync(car.userData.apexFrame);
  return {
    rig,
    dispose() {
      delete car.userData.syncApexDriver;
      rig.dispose();
    },
  };
}
