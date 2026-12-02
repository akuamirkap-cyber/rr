import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cabinCanvas, createCabinFinishes } from "./cabinFinish";
import {
  makeRaceDisplay,
  makeTransmissionDisplay,
  makeTachFace,
  type InstrumentSample,
} from "./instruments";

type Point = [number, number, number];
type Section = [number, number][];
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const pi = Math.PI;

function perimeter(w: number, h: number, r: number) {
  const shape = new T.Shape(),
    x = w * 0.5,
    y = h * 0.5;
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return shape;
}

function ribbon(
  rows: number,
  cols: number,
  point: (s: number, t: number) => T.Vector3,
  uvScale: [number, number],
  reverse = false,
) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const s = i / cols,
        t = j / rows;
      positions.push(...point(s, t).toArray());
      uvs.push(s * uvScale[0], t * uvScale[1]);
      if (i < cols && j < rows) {
        const k = j * (cols + 1) + i;
        if (reverse)
          indices.push(
            k,
            k + cols + 1,
            k + 1,
            k + 1,
            k + cols + 1,
            k + cols + 2,
          );
        else
          indices.push(
            k,
            k + 1,
            k + cols + 1,
            k + 1,
            k + cols + 2,
            k + cols + 1,
          );
      }
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Interior-only trim in the original Group B coordinate system: +X is left,
 * +Z is forward. The steering mount, windows, mirrors and all contact sockets
 * are deliberately outside this module's replacement list. */
export function installSportInterior(model: T.Object3D) {
  const cockpit = model.getObjectByName("cockpit");
  if (!cockpit)
    throw new Error("The GT interior requires the existing cockpit");
  const mats = createCabinFinishes(),
    root = new T.Group();
  root.name = "GT Sport | cabin trim";
  cockpit.add(root);
  const parts = new Set<T.Material>(Object.values(mats));
  const retire = (name: string) => {
    const node = cockpit.getObjectByName(name);
    if (!node) return;
    node.removeFromParent();
    node.traverse((o) => {
      if ((o as T.Mesh).isMesh) (o as T.Mesh).geometry.dispose();
    });
  };
  [
    "facetedDashboard",
    "dashboardFace",
    "dashEdge",
    "gloveboxPanel",
    "gloveboxHandle",
    "centreTunnel",
    "instrumentHood",
    "instrumentBezel",
    "gearDisplayHousing",
    "controlDisplayHousing",
    "gaugeCase",
    "gaugeDial",
    "gaugeNeedle",
    "shiftTellTaleHousing",
    "shiftBoot",
    "handbrakeBracket",
    "handbrakeMount",
    ...[1, -1].flatMap((s) =>
      [
        "frontCageUpright",
        "innerDoor",
        "doorSillCap",
        "doorPull",
        "doorRelease",
        "doorCageBar",
      ].map((n) => n + s),
    ),
    ...[0, 1, 2, 3].flatMap((i) =>
      [
        "dashVentSlat",
        "dashVentSlatPassenger",
        "consoleLabel",
        "toggleSwitch",
        "shiftGaiter",
      ].map((n) => n + i),
    ),
  ].forEach(retire);
  const mesh = (
    name: string,
    geo: T.BufferGeometry,
    mat: T.Material,
    p: Point = [0, 0, 0],
    parent: T.Object3D = root,
  ) => {
    const o = new T.Mesh(geo, mat);
    o.name = name;
    o.position.set(...p);
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const box = (
    name: string,
    w: number,
    h: number,
    d: number,
    p: Point,
    mat: T.Material,
    r = 0.004,
    parent: T.Object3D = root,
  ) =>
    mesh(
      name,
      new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)),
      mat,
      p,
      parent,
    );
  const line = (
    name: string,
    points: Point[],
    r: number,
    mat: T.Material,
    parent: T.Object3D = root,
    round = 6,
  ) => {
    const c = new T.CatmullRomCurve3(points.map((p) => v(...p)));
    return mesh(
      name,
      new T.TubeGeometry(c, Math.max(6, points.length * 4), r, round, false),
      mat,
      [0, 0, 0],
      parent,
    );
  };
  const bezel = (
    name: string,
    w: number,
    h: number,
    r: number,
    thick: number,
    depth: number,
    p: Point,
    mat: T.Material,
    parent: T.Object3D = root,
  ) => {
    const shape = perimeter(w, h, r),
      inner = perimeter(
        w - 2 * thick,
        h - 2 * thick,
        Math.max(0.0005, r - thick),
      );
    shape.holes.push(new T.Path(inner.getPoints(6).reverse()));
    const geo = new T.ExtrudeGeometry(shape, {
      depth,
      steps: 1,
      curveSegments: 5,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelThickness: 0.0009,
      bevelSize: 0.0009,
    });
    const o = mesh(name, geo, mat, p, parent);
    o.rotation.y = pi;
    return o;
  };
  const print = (
    name: string,
    w: number,
    h: number,
    p: Point,
    draw: (c: CanvasRenderingContext2D) => void,
    parent: T.Object3D = root,
  ) => {
    const { canvas, ctx } = cabinCanvas(640, 128);
    draw(ctx);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const m = new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    parts.add(m);
    const o = mesh(name, new T.PlaneGeometry(w, h), m, p, parent);
    o.rotation.y = pi;
    return o;
  };
  const text =
    (word: string, color = "#c9cfcd", size = 62) =>
    (c: CanvasRenderingContext2D) => {
      c.fillStyle = color;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `600 ${size}px Arial`;
      c.fillText(word, 320, 66);
    };
  const stitches = (name: string, path: Point[], pitch = 0.012) => {
    const c = new T.CatmullRomCurve3(path.map((p) => v(...p))),
      n = Math.ceil(c.getLength() / pitch),
      all: T.BufferGeometry[] = [];
    const q = new T.Quaternion(),
      matrix = new T.Matrix4(),
      up = v(0, 1, 0);
    const bead = new T.SphereGeometry(1, 5, 3);
    for (let i = 0; i < n; i++) {
      const a = c.getPointAt((i + 0.12) / n),
        b = c.getPointAt((i + 0.7) / n),
        length = a.distanceTo(b);
      q.setFromUnitVectors(up, b.clone().sub(a).normalize());
      matrix.compose(a.lerp(b, 0.5), q, v(0.00068, length * 0.5, 0.0006));
      all.push(bead.clone().applyMatrix4(matrix));
    }
    const geo = mergeGeometries(all);
    if (geo) mesh(name, geo, mats.thread);
    all.forEach((g) => g.dispose());
    bead.dispose();
  };
  const fixedFinish = (name: string, material: T.Material) => {
    const o = cockpit.getObjectByName(name) as T.Mesh | undefined;
    if (o?.isMesh) o.material = material;
  };

  // A rolled, continuous upper pad with a pocket for the existing instrument
  // screen, rather than a stack of intersecting rectangular dashboard parts.
  const pocket = (x: number) =>
    T.MathUtils.smoothstep(x, 0.135, 0.265) *
    (1 - T.MathUtils.smoothstep(x, 0.751, 0.868));
  const doorRelief = (x: number) => T.MathUtils.smoothstep(x, 0.805, 1.005);
  const bow = (x: number) =>
    0.072 * x * x + 0.01 * Math.max(-x, 0) + 0.118 * doorRelief(x);
  const upper: Section = [
    [1.215, 0.29],
    [1.224, 0.178],
    [1.234, 0.148],
    [1.247, 0.135],
    [1.265, 0.135],
    [1.283, 0.151],
    [1.295, 0.182],
    [1.303, 0.227],
    [1.31, 0.288],
    [1.321, 0.462],
    [1.346, 0.738],
    [1.359, 0.885],
    [1.35, 0.912],
    [1.291, 0.914],
  ];
  const surf = (x: number, y: number, z: number) => {
    const auxiliary =
      T.MathUtils.smoothstep(x, -0.348, -0.268) *
      (1 - T.MathUtils.smoothstep(x, 0.063, 0.133));
    return v(
      x,
      y -
        (0.069 * pocket(x) + 0.025 * auxiliary + 0.027 * doorRelief(x)) *
          (1 - T.MathUtils.smoothstep(z, 0.25, 0.59)),
      z + bow(x),
    );
  };
  mesh(
    "GT cross-car padded dashboard",
    ribbon(
      upper.length - 1,
      58,
      (s, t) => {
        const [y, z] = upper[Math.round(t * (upper.length - 1))];
        return surf(T.MathUtils.lerp(-1.068, 1.068, s), y, z);
      },
      [2.14, 0.92],
      true,
    ),
    mats.leather,
  );
  const lower: Section = [
    [0.893, 0.329],
    [0.94, 0.253],
    [1.011, 0.182],
    [1.06, 0.157],
    [1.078, 0.147],
    [1.199, 0.142],
    [1.225, 0.153],
    [1.243, 0.185],
  ];
  mesh(
    "Sculpted knee bolster",
    ribbon(
      lower.length - 1,
      36,
      (s, t) => {
        const x = 2.125 * s - 1.0625,
          [y, z] = lower[Math.round(t * (lower.length - 1))];
        return v(x, y, z + bow(x));
      },
      [2.125, 0.5],
      true,
    ),
    mats.lower,
  );
  const fascia: Section = [
    [1.077, 0.15],
    [1.081, 0.144],
    [1.093, 0.138],
    [1.204, 0.133],
    [1.217, 0.139],
    [1.22, 0.147],
  ];
  mesh(
    "Continuous graphite composite fascia",
    ribbon(
      fascia.length - 1,
      42,
      (s, t) => {
        const x = s * 2.09 - 1.045,
          [y, z] = fascia[Math.round(t * (fascia.length - 1))];
        return v(x, y, z + bow(x));
      },
      [2.09, 0.152],
      true,
    ),
    mats.carbon,
  );
  const waist = (y: number, z: number): Point[] =>
    Array.from({ length: 37 }, (_, i) => {
      const x = (i / 36) * 2.112 - 1.056;
      return [x, y, z + bow(x)];
    });
  line("Fascia shadow joint", waist(1.226, 0.136), 0.0042, mats.black);
  line(
    "Continuous satin alloy reveal",
    waist(1.225, 0.133),
    0.0021,
    mats.metal,
  );
  for (const offset of [0, 0.007]) {
    const path: Point[] = Array.from({ length: 45 }, (_, i) => {
      const x = -1.045 + (i / 44) * 2.09,
        z = 0.224 + offset + 0.019 * Math.pow(x, 2);
      return surf(x, 1.3046 + offset * 0.13, z).toArray() as Point;
    });
    stitches("Upper pad twin-needle seam", path, 0.0105);
  }
  const edgeAtGlass: Point[] = Array.from({ length: 21 }, (_, i) => {
    const x = i * 0.105 - 1.05;
    return [x, 1.354, 0.892 + bow(x)];
  });
  line("Windscreen base gasket", edgeAtGlass, 0.007, mats.black);
  for (const x of [-0.66, -0.22, 0.22, 0.66]) {
    const trim = box(
      "Recessed demister outlet",
      0.357,
      0.0028,
      0.027,
      [x, 1.337, 0.647 + bow(x)],
      mats.black,
      0.001,
    );
    trim.rotation.x = -0.1;
    for (let i = 0; i < 3; i++)
      box(
        "Demister vane",
        0.341,
        0.0024,
        0.002,
        [x, 1.34 + i * 0.0005, 0.64 + i * 0.007 + bow(x)],
        mats.blade,
        0.0009,
      );
  }

  // Organic, felt-lined binnacle. Its aperture follows the live display's
  // arched silhouette; both classic and twin-dial modes use the same opening.
  const hood: Section = [
    [-0.329, -0.097],
    [-0.326, -0.01],
    [-0.315, 0.041],
    [-0.272, 0.083],
    [-0.209, 0.109],
    [-0.098, 0.115],
    [0.027, 0.116],
    [0.175, 0.113],
    [0.236, 0.1],
    [0.293, 0.072],
    [0.319, 0.036],
    [0.329, -0.005],
    [0.328, -0.097],
  ];
  const curve = new T.CatmullRomCurve3(
    hood.map(([x, y]) => v(x, y, 0)),
    false,
    "catmullrom",
    0.35,
  );
  const hoodProfile: Point[] = [
    [0.958, 0.154, 0],
    [0.97, 0.124, 0.001],
    [0.993, 0.12, 0.003],
    [1.013, 0.141, 0.005],
    [1.007, 0.192, 0.005],
    [0.96, 0.29, 0.002],
    [0.86, 0.421, -0.019],
    [0.72, 0.543, -0.103],
  ];
  mesh(
    "Upholstered instrument brow",
    ribbon(
      hoodProfile.length - 1,
      86,
      (s, t) => {
        const p = curve.getPoint(s),
          [k, z, lift] = hoodProfile[Math.round(t * (hoodProfile.length - 1))];
        return v(
          0.501 + p.x * k,
          1.341 + p.y * k + lift,
          z + 0.012 * p.x * p.x,
        );
      },
      [0.94, 0.46],
    ),
    mats.suede,
  );
  const hoodLine = (k: number, z: number, yAdd = 0): Point[] =>
    Array.from({ length: 44 }, (_, i) => {
      const p = curve.getPoint(i / 43);
      return [0.501 + p.x * k, 1.341 + p.y * k + yAdd, z];
    });
  line(
    "Instrument aperture satin lip",
    hoodLine(0.97, 0.123),
    0.0017,
    mats.titanium,
  );
  stitches("Binnacle perimeter stitch", hoodLine(1.014, 0.142, 0.006), 0.01);
  const outline = new T.Shape(
    curve.getPoints(95).map((p) => new T.Vector2(p.x * 0.971, p.y * 0.971)),
  );
  outline.closePath();
  mesh(
    "Continuous arched instrument mask",
    new T.ShapeGeometry(outline),
    mats.black,
    [0.501, 1.341, 0.166],
  );
  const glassShape = new T.Shape();
  glassShape.moveTo(-0.292, -0.093);
  glassShape.quadraticCurveTo(-0.3, -0.093, -0.3, -0.084);
  glassShape.lineTo(-0.3, 0.01);
  glassShape.bezierCurveTo(-0.299, 0.057, -0.263, 0.093, -0.211, 0.093);
  glassShape.lineTo(0.209, 0.093);
  glassShape.bezierCurveTo(0.269, 0.093, 0.299, 0.059, 0.3, 0.009);
  glassShape.lineTo(0.3, -0.084);
  glassShape.quadraticCurveTo(0.3, -0.093, 0.292, -0.093);
  glassShape.closePath();
  const lcd = makeRaceDisplay();
  parts.add(lcd.material);
  const screen = cockpit.getObjectByName("instrumentScreen") as T.Mesh;
  screen.material = lcd.material;
  const lcdGeometry = new T.ShapeGeometry(glassShape, 24),
    lcdPosition = lcdGeometry.getAttribute("position"),
    lcdUV = lcdGeometry.getAttribute("uv");
  for (let i = 0; i < lcdPosition.count; i++)
    lcdUV.setXY(
      i,
      0.5 + lcdPosition.getX(i) / 0.601,
      0.5 + lcdPosition.getY(i) / 0.189,
    );
  screen.geometry.dispose();
  screen.geometry = lcdGeometry;
  // Leave the screen node and pivot intact for the existing G-key display switch.
  const badge = print(
    "Binnacle engraved identification",
    0.094,
    0.01,
    [0.501, 1.2365, 0.1165],
    text("GT  /  01", "#adb3aa", 73),
  );
  badge.rotation.x = 0.045;

  function vent(x: number, y: number, z: number, w: number, h: number) {
    const pod = new T.Group();
    pod.name = "Integrated air register";
    pod.position.set(x, y, z);
    root.add(pod);
    pod.rotation.y = -Math.atan((bow(x + 0.001) - bow(x - 0.001)) / 0.002);
    box(
      "Vent inner plenum",
      w,
      h,
      0.019,
      [0, 0, 0.008],
      mats.black,
      0.009,
      pod,
    );
    bezel(
      "Air outlet perimeter",
      w + 0.005,
      h + 0.004,
      0.009,
      0.0035,
      0.003,
      [0, 0, -0.004],
      mats.titanium,
      pod,
    );
    for (let i = 0; i < 3; i++) {
      const yy = (i - 1) * h * 0.225;
      const b = box(
        "Airfoil louvre",
        w - 0.019,
        0.0037,
        0.019,
        [0, yy, -0.002],
        mats.blade,
        0.0016,
        pod,
      );
      b.rotation.x = -0.17;
      box(
        "Satin vane leading edge",
        w - 0.02,
        0.001,
        0.0016,
        [0, yy - 0.001, -0.011],
        mats.titanium,
        0.0004,
        pod,
      );
    }
    for (const xx of [-0.26, 0.26])
      box(
        "Vent cross rib",
        0.0031,
        h - 0.012,
        0.015,
        [w * xx, 0, 0.006],
        mats.black,
        0.001,
        pod,
      );
    box(
      "Vent direction tab",
      0.022,
      0.0095,
      0.015,
      [w * 0.19, 0.0004, -0.011],
      mats.metal,
      0.0025,
      pod,
    );
  }
  vent(-0.036, 1.175, 0.127 + bow(-0.036), 0.304, 0.062);
  vent(-0.449, 1.175, 0.127 + bow(-0.449), 0.442, 0.062);
  vent(-0.852, 1.175, 0.127 + bow(-0.852), 0.243, 0.062);
  vent(0.932, 1.175, 0.127 + bow(0.932), 0.152, 0.062);
  const passengerBadge = print(
    "Passenger fascia signature",
    0.218,
    0.036,
    [-0.446, 1.084, 0.157 + bow(-0.446)],
    (c) => {
      c.fillStyle = "#c3b695";
      c.beginPath();
      c.moveTo(36, 90);
      c.lineTo(69, 39);
      c.lineTo(82, 39);
      c.lineTo(49, 90);
      c.fill();
      c.fillStyle = "#d1d7d5";
      c.font = "italic 700 58px Arial";
      c.fillText("GT", 102, 87);
      c.font = "500 28px Arial";
      trackSmall(c, "SPORT", 249, 80, 9);
    },
  );
  passengerBadge.rotation.x = -0.11;

  // A single low instrument island replaces the loose white dial and boxes.
  const pod = new T.Group();
  pod.name = "Centre telemetry island";
  pod.position.set(-0.068, 1.331, 0.284);
  root.add(pod);
  const sail = new T.CatmullRomCurve3(
    [
      [-0.206, -0.072],
      [-0.209, 0.006],
      [-0.201, 0.047],
      [-0.18, 0.067],
      [-0.115, 0.072],
      [0.06, 0.073],
      [0.158, 0.071],
      [0.192, 0.059],
      [0.205, 0.037],
      [0.211, 0.001],
      [0.208, -0.073],
    ].map(([x, y]) => v(x, y, 0)),
    false,
    "catmullrom",
    0.27,
  );
  const sailDepth: Point[] = [
    [0.978, -0.046, -0.002],
    [0.99, -0.051, 0],
    [1.014, -0.041, 0.003],
    [1.035, -0.01, 0.006],
    [1.075, 0.043, 0.004],
    [1.14, 0.127, -0.009],
    [1.24, 0.202, -0.037],
    [1.32, 0.272, -0.096],
  ];
  mesh(
    "Swept telemetry cowl",
    ribbon(
      sailDepth.length - 1,
      50,
      (u, t) => {
        const p = sail.getPoint(u),
          [k, z, lift] = sailDepth[Math.round(t * (sailDepth.length - 1))];
        return v(p.x * k, p.y * k + lift, z);
      },
      [0.57, 0.35],
    ),
    mats.leather,
    [0, 0, 0],
    pod,
  );
  box(
    "Telemetry smoked inset",
    0.379,
    0.126,
    0.011,
    [0, -0.002, -0.037],
    mats.glass,
    0.018,
    pod,
  );
  bezel(
    "Telemetry island inset rim",
    0.381,
    0.128,
    0.016,
    0.0022,
    0.0022,
    [0, -0.002, -0.044],
    mats.titanium,
    pod,
  );
  const tach = new T.Group();
  tach.name = "Auxiliary engine tachometer";
  tach.position.set(0.124, 0.0005, -0.047);
  tach.rotation.y = pi;
  pod.add(tach);
  const tmat = makeTachFace();
  parts.add(tmat);
  mesh(
    "Printed engine tachometer",
    new T.CircleGeometry(0.0503, 64),
    tmat,
    [0, 0, 0.001],
    tach,
  );
  mesh(
    "Machined dial bezel",
    new T.TorusGeometry(0.0523, 0.0026, 10, 64),
    mats.metal,
    [0, 0, 0],
    tach,
  );
  mesh(
    "Dial inner bevel",
    new T.TorusGeometry(0.0499, 0.0009, 6, 64),
    mats.black,
    [0, 0, 0.0016],
    tach,
  );
  const needle = new T.Group();
  needle.name = "Live RPM needle";
  tach.add(needle);
  const pointer = new T.Shape();
  pointer.moveTo(-0.006, -0.0014);
  pointer.lineTo(0.041, 0);
  pointer.lineTo(-0.006, 0.0014);
  pointer.closePath();
  mesh(
    "Amber tachometer needle",
    new T.ShapeGeometry(pointer),
    mats.amber,
    [0, 0, 0.0026],
    needle,
  );
  const pin = mesh(
    "Dial centre pin",
    new T.SphereGeometry(0.0047, 16, 8),
    mats.titanium,
    [0, 0, 0.003],
    tach,
  );
  pin.scale.z = 0.38;
  const gearScreen = cockpit.getObjectByName("gearDisplay")!,
    modeScreen = cockpit.getObjectByName("controlDisplay")!;
  gearScreen.position.set(-0.121, 1.332, 0.236);
  gearScreen.rotation.x = 0;
  const transmission = makeTransmissionDisplay(),
    mfd = gearScreen.getObjectByName("gearReadoutGlass") as T.Mesh;
  parts.add(transmission.material);
  mfd.material = transmission.material;
  mfd.geometry.dispose();
  mfd.geometry = new T.PlaneGeometry(0.241, 0.091);
  modeScreen.visible = false;
  const tell = cockpit.getObjectByName("shiftIndicator");
  if (tell) tell.position.set(-0.199, 1.288, 0.234);
  box(
    "Telemetry divider",
    0.0016,
    0.067,
    0.0015,
    [0.0, 1.331, 0.237],
    mats.titanium,
    0.0005,
  );

  // Door trim shares the dashboard's shoulder line. The upper pad stays
  // below the established window-hand support, leaving its contact untouched.
  for (const s of [1, -1]) {
    const from = v(s * 1.016, 1.246, 0.783),
      to = v(s * 0.829, 1.829, 0.248),
      dir = to.clone().sub(from);
    const pillar = mesh(
      "Wrapped front pillar",
      new T.CylinderGeometry(0.051, 0.055, dir.length(), 28),
      mats.suede,
      from.clone().lerp(to, 0.5).toArray() as Point,
    );
    pillar.quaternion.setFromUnitVectors(v(0, 1, 0), dir.normalize());
    const onPillar = (t: number) =>
      from
        .clone()
        .lerp(to, t)
        .add(v(-s * 0.034, 0.001, -0.035))
        .toArray() as Point;
    stitches(
      "Pillar cover seam",
      [onPillar(0.04), onPillar(0.36), onPillar(0.69), onPillar(0.98)],
      0.013,
    );
    const doorProfile: Section = [
      [1.113, 1.301],
      [1.111, 1.324],
      [1.104, 1.336],
      [1.089, 1.335],
      [1.073, 1.327],
      [1.061, 1.317],
      [1.058, 1.307],
      [1.056, 1.283],
      [1.055, 1.26],
      [1.058, 1.248],
    ];
    mesh(
      "Padded window shoulder",
      ribbon(
        doorProfile.length - 1,
        15,
        (u, t) => {
          const [x, y] = doorProfile[Math.round(t * (doorProfile.length - 1))];
          return v(x * s, y + u * 0.0015, -1.615 + 2.47 * u);
        },
        [2.47, 0.18],
        s === 1,
      ),
      mats.leather,
    );
    const rail = (x: number, y: number): Point[] =>
      [
        [-1.54, 0],
        [-0.64, 0.003],
        [-0.19, 0.004],
        [0.24, 0.006],
        [0.82, 0.008],
      ].map(([z, dy]) => [s * x, y + dy * 0.18, z]);
    line(
      "Door shoulder satin inlay",
      rail(1.055, 1.257),
      0.0024,
      mats.titanium,
    );
    stitches("Window rail topstitch", rail(1.08, 1.331), 0.011);
    const door = box(
      "Door card foundation",
      0.048,
      0.552,
      2.45,
      [s * 1.082, 0.99, -0.38],
      mats.lower,
      0.022,
    );
    door.rotation.z = s * 0.01;
    box(
      "Door upper upholstered insert",
      0.022,
      0.166,
      1.545,
      [s * 1.062, 1.164, -0.058],
      mats.suede,
      0.008,
    );
    const pull = new T.Group();
    pull.name = "Inset door release";
    pull.position.set(s * 1.021, 1.158, 0.235);
    pull.rotation.y = -s * (pi / 2 + 0.12);
    root.add(pull);
    box(
      "Door handle pocket",
      0.214,
      0.065,
      0.016,
      [0, 0, 0],
      mats.black,
      0.007,
      pull,
    );
    const handle = box(
      "Satin interior release",
      0.142,
      0.016,
      0.017,
      [0.006, 0.012, 0.017],
      mats.metal,
      0.005,
      pull,
    );
    handle.rotation.z = s * 0.065;
    box(
      "Release return stop",
      0.015,
      0.037,
      0.014,
      [-0.066, -0.002, 0.009],
      mats.titanium,
      0.004,
      pull,
    );
    const rest = box(
      "Sculpted arm pad",
      0.086,
      0.067,
      0.995,
      [s * 1.002, 1.033, -0.155],
      mats.leather,
      0.026,
    );
    rest.rotation.x = -0.013;
    const speaker = box(
      "Flush speaker grille",
      0.013,
      0.172,
      0.316,
      [s * 1.027, 0.917, 0.381],
      mats.mesh,
      0.006,
    );
    speaker.rotation.z = -s * 0.06;
    fixedFinish(`roofCageRail${s}`, mats.suede);
    fixedFinish(`rearCageUpright${s}`, mats.blade);
    fixedFinish(`bucketCushion${s}`, mats.suede);
    fixedFinish(`bucketBack${s}`, mats.suede);
  }
  fixedFinish("frontCrossTube", mats.suede);
  fixedFinish("rearCrossTube", mats.suede);

  // A tapered centre spine joins the dash and tunnel. The two actual lever
  // origins, axes, knob envelopes and hand anchors are not moved or rebuilt.
  const spine = (u: number) => T.MathUtils.smoothstep(u, 0, 1);
  const sections: Section = [
    [-0.189, -0.02],
    [-0.177, -0.001],
    [-0.147, 0.003],
    [0.146, 0.003],
    [0.188, -0.003],
    [0.209, -0.021],
    [0.218, -0.158],
    [0.185, -0.246],
    [-0.176, -0.246],
    [-0.2, -0.163],
    [-0.189, -0.02],
  ];
  mesh(
    "Contoured centre console",
    ribbon(
      sections.length - 1,
      27,
      (u, t) => {
        const [x, y] = sections[Math.round(t * (sections.length - 1))],
          z = -0.945 + u * 1.24;
        return v(
          x * (0.87 + 0.24 * spine(u)),
          0.843 + 0.161 * spine((z + 0.72) / 0.66) + y,
          z,
        );
      },
      [1.24, 1.16],
    ),
    mats.leather,
  );
  box(
    "Selector console inlay",
    0.394,
    0.015,
    0.386,
    [0.006, 1.008, -0.009],
    mats.carbon,
    0.007,
  );
  for (const s of [-1, 1]) {
    const pts: Point[] = Array.from({ length: 20 }, (_, i) => {
      const u = i / 19,
        z = -0.86 + u * 1.1;
      return [
        s * (0.168 + 0.026 * u),
        0.843 + 0.161 * spine((z + 0.72) / 0.66) + 0.005,
        z,
      ];
    });
    line("Tunnel rail brushed surround", pts, 0.0028, mats.titanium);
  }
  const shifter = cockpit.getObjectByName("gearShifter")!,
    brake = cockpit.getObjectByName("handbrakeLever")!;
  fixedFinish("shiftLever", mats.shaft);
  fixedFinish("sequentialGrip", mats.boot);
  fixedFinish("amberSequentialGearKnob", mats.knob);
  fixedFinish("handbrake", mats.titanium);
  fixedFinish("handbrakeGrip", mats.boot);
  fixedFinish("handbrakeCap", mats.knob);
  const knob = cockpit.getObjectByName("amberSequentialGearKnob") as T.Mesh;
  const kGeo = knob.geometry,
    kp = kGeo.getAttribute("position"),
    kuv = kGeo.getAttribute("uv");
  const topPrint = cabinCanvas(256, 256),
    kpctx = topPrint.ctx;
  kpctx.fillStyle = "#aeb3b3";
  kpctx.fillRect(0, 0, 256, 256);
  kpctx.strokeStyle = "#525c5e";
  kpctx.lineWidth = 2;
  kpctx.beginPath();
  kpctx.arc(128, 128, 106, 0, 2 * pi);
  kpctx.stroke();
  kpctx.textAlign = "center";
  kpctx.fillStyle = "#354044";
  kpctx.font = "600 42px Arial";
  kpctx.fillText("SEQ", 128, 143);
  kpctx.font = "500 27px Arial";
  kpctx.fillText("+", 128, 81);
  kpctx.fillText("-", 128, 196);
  const topMap = new T.CanvasTexture(topPrint.canvas);
  topMap.colorSpace = T.SRGBColorSpace;
  topMap.anisotropy = 4;
  const topMat = mats.metal.clone();
  topMat.name = "Engraved sequential cap";
  topMat.map = topMap;
  topMat.color.set("#c4c8c7");
  topMat.roughness = 0.38;
  parts.add(topMat);
  const ki = kGeo.index!;
  kGeo.clearGroups();
  let start = 0,
    group = -1;
  for (let i = 0; i < ki.count; i += 3) {
    const a = ki.getX(i),
      b = ki.getX(i + 1),
      c = ki.getX(i + 2),
      top = Math.min(kp.getY(a), kp.getY(b), kp.getY(c)) > 0.3539;
    const material = top ? 1 : 0;
    if (material !== group) {
      if (i > start) kGeo.addGroup(start, i - start, group);
      start = i;
      group = material;
    }
    if (top)
      for (const k of [a, b, c])
        kuv.setXY(k, 0.5 - kp.getX(k) / 0.095, 0.5 + kp.getZ(k) / 0.095);
  }
  kGeo.addGroup(start, ki.count - start, group);
  kuv.needsUpdate = true;
  knob.material = [mats.knob, topMat];
  const boots: {
    mesh: T.Mesh;
    rest: T.Float32BufferAttribute;
    driver: T.Object3D;
    last: T.Quaternion;
  }[] = [];
  function gaiter(
    name: string,
    lever: T.Object3D,
    rx: number,
    rz: number,
    height: number,
  ) {
    const flange = bezel(
      `${name} machined base`,
      rx * 2.29,
      rz * 2.32,
      0.018,
      0.006,
      0.003,
      [lever.position.x, lever.position.y - 0.003, lever.position.z],
      mats.titanium,
    );
    flange.rotation.set(-pi / 2, 0, 0);
    const rings: Section = [
      [1, 0.01],
      [0.97, 0.08],
      [0.82, 0.17],
      [0.87, 0.24],
      [0.66, 0.36],
      [0.73, 0.45],
      [0.51, 0.62],
      [0.53, 0.72],
      [0.31, 0.89],
      [0.29, 1.0],
    ];
    const geo = ribbon(
      rings.length - 1,
      40,
      (u, t) => {
        const [r, h] = rings[Math.round(t * (rings.length - 1))],
          a = 2 * pi * u,
          pleat = 1 + 0.063 * Math.cos(5 * a + 3 * h) * Math.sin(pi * h);
        return v(
          Math.cos(a) * rx * r * pleat,
          h * height,
          Math.sin(a) * rz * r * pleat,
        );
      },
      [0.48, height],
      true,
    );
    const boot = mesh(
      `${name} folded leather bellows`,
      geo,
      mats.boot,
      lever.position.toArray() as Point,
    );
    (geo.getAttribute("position") as T.BufferAttribute).setUsage(
      T.DynamicDrawUsage,
    );
    boots.push({
      mesh: boot,
      rest: geo.getAttribute("position").clone() as T.Float32BufferAttribute,
      driver: lever,
      last: new T.Quaternion(Infinity, 0, 0, 1),
    });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const screw = mesh(
          "Recessed flange screw",
          new T.CylinderGeometry(0.003, 0.003, 0.0018, 12),
          mats.shaft,
          [
            lever.position.x + sx * rx * 0.94,
            lever.position.y + 0.001,
            lever.position.z + sz * rz * 0.99,
          ],
        );
        screw.receiveShadow = false;
      }
  }
  gaiter("Selector", shifter, 0.068, 0.068, 0.089);
  gaiter("Brake", brake, 0.055, 0.062, 0.061);
  const bank = new T.Group();
  bank.name = "Console switch bank";
  bank.position.set(-0.071, 1.009, -0.107);
  root.add(bank);
  box(
    "Switch bank escutcheon",
    0.208,
    0.016,
    0.097,
    [0, 0, 0],
    mats.titanium,
    0.006,
    bank,
  );
  box(
    "Switch bank recessed carrier",
    0.198,
    0.011,
    0.088,
    [0, 0.009, 0],
    mats.black,
    0.004,
    bank,
  );
  for (let i = 0; i < 3; i++) {
    const xx = (i - 1) * 0.061;
    const rocker = box(
      "Recessed rocker",
      0.048,
      0.016,
      0.044,
      [xx, 0.015, -0.002],
      mats.blade,
      0.004,
      bank,
    );
    rocker.rotation.x = -0.09;
    box(
      "Rocker index",
      0.01,
      0.001,
      0.0023,
      [xx, 0.024, 0.008],
      i === 2 ? mats.amber : mats.metal,
      0.0004,
      bank,
    );
    const label = print(
      "Console switch legend",
      0.047,
      0.011,
      [xx, 0.009, -0.03],
      text(["AUX", "FAN", "IGN"][i], "#c6cdca", 84),
      bank,
    );
    label.rotation.set(-pi / 2, 0, pi);
  }
  const tunnelBadge = print(
    "Sequential transmission legend",
    0.089,
    0.016,
    [0.119, 1.018, -0.116],
    text("7 - DCT", "#c2c6c4", 68),
  );
  tunnelBadge.rotation.set(-pi / 2, 0, pi);

  const scratch = new T.Vector3(),
    rot = new T.Quaternion();
  function update(s: InstrumentSample) {
    if (screen.visible) lcd.update(s);
    transmission.update(s);
    needle.rotation.z =
      -(0.76 + 1.48 * T.MathUtils.clamp(s.rpm / 8000, 0, 1)) * pi;
    for (const b of boots) {
      if (
        Math.abs(b.last.dot(b.driver.quaternion)) > 1 - 0.00000001 &&
        Number.isFinite(b.last.x)
      )
        continue;
      b.last.copy(b.driver.quaternion);
      const g = b.mesh.geometry,
        pos = g.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const t = Math.floor(i / 41) / 9;
        rot
          .identity()
          .slerp(b.driver.quaternion, T.MathUtils.smoothstep(t, 0, 1));
        scratch.fromBufferAttribute(b.rest, i).applyQuaternion(rot);
        pos.setXYZ(i, scratch.x, scratch.y, scratch.z);
      }
      pos.needsUpdate = true;
      g.computeVertexNormals();
    }
  }
  const nativeTick = (model as T.Group).userData.tick;
  // Read the completed native frame, after the selectors have moved. This
  // observer never writes to steering, gear state or driver animation.
  if (typeof nativeTick === "function")
    model.userData.tick = (dt: number, state: Record<string, unknown> = {}) => {
      nativeTick(dt, state);
      const a = model.userData.driverAction;
      if (state.animateCabin !== false)
        update({
          speed:
            typeof state.displayKmh === "number"
              ? state.displayKmh
              : Math.abs(Number(state.speed) || 0) * 3.6,
          rpm:
            typeof state.instrumentRpm === "number"
              ? state.instrumentRpm
              : 680 + T.MathUtils.clamp(Number(state.rev) || 0, 0, 1) * 6520,
          gear: String(state.gear ?? "1"),
          shifting: a?.mode === "gear",
          braking: !!state.handbrake,
        });
    };
  update({ speed: 0, rpm: 680, gear: "1", shifting: false, braking: false });
  return {
    root,
    update,
    dispose() {
      if (nativeTick) model.userData.tick = nativeTick;
      const textures = new Set<T.Texture>();
      for (const m of parts) {
        for (const value of Object.values(m))
          if (value instanceof T.Texture) textures.add(value);
        m.dispose();
      }
      textures.forEach((t) => t.dispose());
      root.traverse((o) => (o as T.Mesh).geometry?.dispose());
      root.removeFromParent();
    },
  };
}

function trackSmall(
  c: CanvasRenderingContext2D,
  word: string,
  x: number,
  y: number,
  spacing: number,
) {
  for (const letter of word) {
    c.fillText(letter, x, y);
    x += c.measureText(letter).width + spacing;
  }
}
