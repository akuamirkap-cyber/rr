import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { assetPath, cars, type Preferences } from "../catalog";
import { assetBytes, loadLocalModel } from "./localAssets";
import {
  heroCamera,
  naturalPaint,
  prepareRoom,
  ROOM_HDR,
  ROOM_URL,
  showroomFloor,
} from "./showroom";

type Mood = Preferences["mood"];
type Port = {
  el: HTMLElement;
  id: string;
  kind: "hero" | "tile" | "garage";
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  model?: T.Group;
  size: T.Vector3;
  yaw: number;
  pitch: number;
  zoom: number;
  mood: Mood;
  ready: (s: "ready" | "error") => void;
  software?: Triangle[];
  room?: T.Group;
  reflector?: ReturnType<typeof showroomFloor>;
};
type Triangle = {
  a: T.Vector3;
  b: T.Vector3;
  c: T.Vector3;
  color: string;
  normal: T.Vector3;
};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const viewDirection = new T.Vector3(),
  target = new T.Vector3(),
  extrema = new T.Vector3();
function shadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 64);
  g.addColorStop(0, "rgba(0,0,0,.98)");
  g.addColorStop(0.47, "rgba(0,0,0,.88)");
  g.addColorStop(0.78, "rgba(0,0,0,.39)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(canvas);
}
function fit(p: Port, aspect: number) {
  const { size, camera, kind } = p;
  if (kind === "hero") {
    heroCamera(camera, size, aspect, p.pitch, p.zoom);
    return;
  }
  const tile = kind === "tile";
  const elevation = p.pitch,
    yaw = p.yaw;
  viewDirection.set(
    Math.sin(yaw) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(yaw) * Math.cos(elevation),
  );
  target.set(0, size.y * (tile ? 0.46 : 0.47), 0);
  const tan = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
  const sx = Math.sin(yaw),
    cx = Math.cos(yaw),
    se = Math.sin(elevation),
    ce = Math.cos(elevation);
  let fitDistance = 0;
  for (const x of [-size.x / 2, size.x / 2])
    for (const y of [0, size.y])
      for (const z of [-size.z / 2, size.z / 2]) {
        const dy = y - target.y,
          depth =
            x * viewDirection.x + dy * viewDirection.y + z * viewDirection.z;
        const px = x * cx - z * sx,
          py = dy * ce - (x * sx + z * cx) * se;
        fitDistance = Math.max(
          fitDistance,
          depth + Math.abs(px) / (tan * aspect * 0.94),
          depth + Math.abs(py) / (tan * 0.92),
        );
      }
  const distance = fitDistance * p.zoom;
  camera.aspect = aspect;
  camera.near = 0.05;
  camera.far = 180;
  camera.position.copy(target).addScaledVector(viewDirection, distance);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// A real triangle renderer also keeps GLB inspection available on machines without WebGL2.
function softwareTriangles(root: T.Group) {
  const out: Triangle[] = [],
    a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    normal = new T.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((n) => {
    const m = n as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    if (!m.isMesh || m.material.opacity < 0.25) return;
    const g = m.geometry,
      pos = g.getAttribute("position"),
      idx = g.index,
      base = m.material.color?.clone() || new T.Color(0.4, 0.4, 0.4);
    if (/tire|tyre|rubber|material\.010/.test(m.material.name.toLowerCase()))
      base.setHex(0x25272c);
    if (/glass|glazing|material\.006/.test(m.material.name.toLowerCase()))
      base.setHex(0x314559);
    for (let i = 0; i < (idx?.count || pos.count); i += 3) {
      for (const [j, v] of [
        [0, a],
        [1, b],
        [2, c],
      ] as const)
        v.fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(
          m.matrixWorld,
        );
      normal.subVectors(b, a).cross(extrema.subVectors(c, a)).normalize();
      const light =
        0.34 +
        0.62 * Math.max(0, normal.y * 0.78 + normal.x * 0.32 + normal.z * 0.48);
      let col = base.clone().multiplyScalar(light);
      if (
        m.material.userData.surface === "paint" &&
        root.userData.previewId === "skyline"
      ) {
        const x = Math.abs((a.x + b.x + c.x) / 3);
        if (x > 0.035 && x < 0.17 && normal.y > 0.25)
          col = new T.Color("#2457af").multiplyScalar(light);
      }
      out.push({
        a: a.clone(),
        b: b.clone(),
        c: c.clone(),
        normal: normal.clone(),
        color: `#${col.getHexString()}`,
      });
    }
  });
  return out;
}
function renderSoftware(
  ctx: CanvasRenderingContext2D,
  p: Port,
  w: number,
  h: number,
) {
  if (!p.model) return;
  p.software ??= softwareTriangles(p.model);
  const mat = new T.Matrix4().multiplyMatrices(
    p.camera.projectionMatrix,
    p.camera.matrixWorldInverse,
  );
  const v = new T.Vector3();
  const polys = [] as { pts: number[]; z: number; color: string }[];
  for (const t of p.software) {
    if (t.normal.dot(v.subVectors(p.camera.position, t.a)) <= 0) continue;
    const pts: number[] = [];
    let z = 0;
    for (const point of [t.a, t.b, t.c]) {
      v.copy(point).applyMatrix4(mat);
      pts.push((v.x + 1) * w * 0.5, (1 - v.y) * h * 0.5);
      z += v.z;
    }
    polys.push({ pts, z, color: t.color });
  }
  polys.sort((a, b) => b.z - a.z);
  ctx.save();
  ctx.scale(1, 1);
  ctx.fillStyle = "rgba(0,0,0,.36)";
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.78, w * 0.4, h * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 0.55;
  for (const { pts, color } of polys) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    ctx.lineTo(pts[2], pts[3]);
    ctx.lineTo(pts[4], pts[5]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export class MenuRenderer {
  private gl?: T.WebGLRenderer;
  private ctx?: CanvasRenderingContext2D;
  private environment?: T.WebGLRenderTarget;
  private ports = new Set<Port>();
  private templates = new Map<string, Promise<T.Group>>();
  private resources = new Set<T.Group>();
  private observer: ResizeObserver;
  private stamp = shadowTexture();
  private frame = 0;
  private closed = false;
  private roomAsset?: Promise<T.Group>;
  private studioProbe?: T.WebGLRenderTarget;
  readonly canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    try {
      this.gl = new T.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        stencil: false,
      });
    } catch {
      this.ctx = canvas.getContext("2d") || undefined;
    }
    if (this.gl) {
      const gl = this.gl;
      gl.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
      gl.setClearColor(0, 0);
      gl.toneMapping = T.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.0;
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = T.PCFSoftShadowMap;
      gl.autoClear = false;
      void assetBytes(ROOM_HDR)
        .then((bytes) => {
          if (this.closed) return;
          const hdr = new HDRLoader().parse(bytes);
          const tex = new T.DataTexture(
            hdr.data,
            hdr.width,
            hdr.height,
            T.RGBAFormat,
            hdr.type,
          );
          tex.colorSpace = T.LinearSRGBColorSpace;
          tex.flipY = true;
          tex.needsUpdate = true;
          const gen = new T.PMREMGenerator(gl);
          this.environment = gen.fromEquirectangular(tex);
          gen.dispose();
          tex.dispose();
          this.ports.forEach((p) => {
            p.scene.environment = this.environment!.texture;
          });
          this.invalidate();
        })
        .catch(() => this.invalidate());
    }
    this.observer = new ResizeObserver(() => this.invalidate());
    this.observer.observe(document.documentElement);
    window.addEventListener("resize", this.invalidate);
    document.addEventListener("scroll", this.invalidate, true);
    this.invalidate();
  }
  add(
    el: HTMLElement,
    id: string,
    kind: Port["kind"],
    mood: Mood,
    ready: Port["ready"],
  ) {
    const scene = new T.Scene(),
      key = new T.DirectionalLight(0xfff2e2, 1.3),
      fill = new T.DirectionalLight(0xdce9ff, 0.52),
      rim = new T.DirectionalLight(0xffe8d0, 0.36),
      soft = new T.HemisphereLight(0xeef4ff, 0x7a726a, 0.56);
    key.position.set(3.5, 6.5, 4.8);
    fill.position.set(-4.2, 2.8, 4.5);
    rim.position.set(-2.5, 3.2, -5.0);
    if (kind === "hero") {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.normalBias = 0.028;
      key.shadow.bias = -0.0005;
      Object.assign(key.shadow.camera, {
        left: -6,
        right: 6,
        top: 6,
        bottom: -6,
        near: 0.15,
        far: 30,
      });
      scene.background = new T.Color("#d9dfe1");
    }
    scene.add(key, fill, rim, soft);
    scene.environment = this.environment?.texture || null;
    scene.environmentRotation.y = 0.84;
    const zoom =
      cars.find((c) => c.id === id)?.category === "Street"
        ? kind === "tile"
          ? 0.87
          : kind === "hero"
            ? 0.91
            : 1
        : 1;
    const p: Port = {
      el,
      id,
      kind,
      scene,
      camera: new T.PerspectiveCamera(kind === "hero" ? 37 : 29, 1, 0.05, 180),
      size: new T.Vector3(2, 1.2, 4),
      yaw: kind === "hero" ? 0.79 : 1.0,
      pitch: kind === "hero" ? 0.136 : 0.18,
      zoom,
      mood,
      ready,
    };
    this.ports.add(p);
    this.observer.observe(el);
    if (kind === "hero" && this.gl) {
      // The atelier GLB is optional: without it the hero still shows the car on a plain studio floor.
      this.roomAsset ??= loadLocalModel(loader, ROOM_URL).then(
        (g) => {
          if (this.closed) {
            this.clearModel(g.scene);
            return g.scene;
          }
          this.resources.add(g.scene);
          return g.scene;
        },
        () => new T.Group(),
      );
      this.roomAsset
        .then((room) => {
          if (this.closed || !this.ports.has(p)) return;
          p.room = prepareRoom(room);
          scene.add(p.room);
          p.reflector = showroomFloor();
          scene.add(p.reflector);
          el.dataset.showroom = room.children.length ? ROOM_URL : "studio";
          if (p.model) ready("ready");
          this.invalidate();
        })
        .catch(() => {
          if (!this.closed && this.ports.has(p)) ready("error");
        });
    }
    const url = assetPath(id);
    el.dataset.renderSource = url;
    let pending = this.templates.get(url);
    if (!pending) {
      pending = loadLocalModel(loader, url).then((g) => {
        if (this.closed) {
          this.clearModel(g.scene);
          return g.scene;
        }
        naturalPaint(g.scene, id);
        this.resources.add(g.scene);
        return g.scene;
      });
      this.templates.set(url, pending);
    }
    pending
      .then((root) => {
        if (this.closed || !this.ports.has(p)) return;
        p.model = root.clone(true);
        p.model.userData.previewId = id;
        const bounds = new T.Box3().setFromObject(p.model, true);
        bounds.getSize(p.size);
        const center = bounds.getCenter(new T.Vector3());
        p.model.position.set(-center.x, -bounds.min.y, -center.z);
        scene.add(p.model);
        const shadow = new T.Mesh(
          new T.PlaneGeometry(p.size.x * 1.43, p.size.z * 1.23),
          new T.MeshBasicMaterial({
            map: this.stamp,
            transparent: true,
            depthWrite: false,
            opacity: kind === "tile" ? 0.77 : 0.98,
          }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.set(0.035, kind === "hero" ? 0.012 : -0.004, -0.025);
        shadow.renderOrder = 2;
        shadow.name = "Contact shadow";
        scene.add(shadow);
        this.light(p, mood);
        if (kind !== "hero" || !this.gl || p.room) ready("ready");
        this.invalidate();
      })
      .catch(() => {
        if (!this.closed && this.ports.has(p)) ready("error");
        this.templates.delete(url);
      });
    return {
      rotate: (dx: number, dy: number) => {
        p.yaw += dx * 0.009;
        p.pitch = T.MathUtils.clamp(p.pitch + dy * 0.003, 0.035, 0.62);
        if (kind === "hero" && p.model) {
          p.model.rotation.y = -(p.yaw - 0.79);
          p.software = undefined;
        }
        el.dataset.orbit = p.yaw.toFixed(4);
        this.invalidate();
      },
      zoom: (k: number) => {
        p.zoom = T.MathUtils.clamp(p.zoom * k, 0.78, 1.45);
        this.invalidate();
      },
      reset: () => {
        p.yaw = kind === "hero" ? 0.79 : 1.0;
        p.pitch = kind === "hero" ? 0.136 : 0.18;
        if (kind === "hero" && p.model) {
          p.model.rotation.y = 0;
          p.software = undefined;
        }
        p.zoom = zoom;
        this.invalidate();
      },
      light: (m: Mood) => this.light(p, m),
      remove: () => {
        this.ports.delete(p);
        this.observer.unobserve(el);
        const shadow = scene.getObjectByName("Contact shadow") as
          | T.Mesh<T.BufferGeometry, T.Material>
          | undefined;
        shadow?.geometry.dispose();
        shadow?.material.dispose();
        p.reflector?.geometry.dispose();
        p.reflector?.dispose();
        scene.clear();
        this.invalidate();
      },
    };
  }
  private light(p: Port, mood: Mood) {
    p.mood = mood;
    const day = mood === "day",
      night = mood === "night";
    p.scene.environmentIntensity =
      p.kind === "tile" ? 1.02 : night ? 0.6 : 1.12;
    const light = p.scene.children[0] as T.DirectionalLight;
    light.intensity =
      p.kind === "tile" ? 1.2 : day ? 1.38 : night ? 0.54 : 0.96;
    light.color.setHex(night ? 0xb5c9ed : day ? 0xfff1df : 0xffceaa);
    this.invalidate();
  }
  private calibrateStudio(p: Port) {
    if (
      !this.gl ||
      !this.environment ||
      !p.room ||
      !p.model ||
      p.el.dataset.lighting === "room-probe"
    )
      return;
    p.room.scale.setScalar(Math.max(1, p.size.z / 5.15));
    if (!this.studioProbe) {
      // Capture the actual interior, glazing and practical lights at paint height.
      // The vehicle is excluded, so the paint never reflects a duplicate car.
      const capture = new T.Scene();
      capture.background = new T.Color("#d9dfe1");
      capture.environment = this.environment.texture;
      capture.environmentIntensity = 0.62;
      capture.add(
        p.room.clone(true),
        new T.HemisphereLight(0xdce8f0, 0x575a5c, 0.49),
      );
      const sun = new T.DirectionalLight(0xf5e4d1, 1.04);
      sun.position.set(3, 7, 4);
      capture.add(sun);
      const panel = new T.Mesh(
        new T.PlaneGeometry(6.8, 3.4),
        new T.MeshBasicMaterial({
          color: new T.Color(2.35, 2.3, 2.24),
          side: T.DoubleSide,
        }),
      );
      panel.position.set(-1.2, 3.55, 2.8);
      panel.lookAt(0, 0.65, 0);
      capture.add(panel);
      const bounce = new T.Mesh(
        new T.PlaneGeometry(3.6, 3.2),
        new T.MeshBasicMaterial({
          color: new T.Color(1.45, 1.56, 1.68),
          side: T.DoubleSide,
        }),
      );
      bounce.position.set(4.6, 1.8, -2.3);
      bounce.lookAt(0, 0.7, 0);
      capture.add(bounce);
      const gen = new T.PMREMGenerator(this.gl);
      this.studioProbe = gen.fromScene(capture, 0.036, 0.08, 100, {
        size: 128,
        position: new T.Vector3(0, 0.8, 0),
      });
      gen.dispose();
      panel.geometry.dispose();
      panel.material.dispose();
      bounce.geometry.dispose();
      bounce.material.dispose();
      capture.clear();
    }
    const reflection = this.studioProbe.texture;
    p.model.traverse((node) => {
      const m = node as T.Mesh;
      if (m.isMesh)
        for (const mat of Array.isArray(m.material) ? m.material : [m.material])
          if (mat instanceof T.MeshStandardMaterial) {
            mat.envMap = reflection;
            mat.envMapIntensity = 0.95;
            mat.needsUpdate = true;
          }
    });
    p.el.dataset.lighting = "room-probe";
  }
  invalidate = () => {
    if (!this.closed && !this.frame)
      this.frame = requestAnimationFrame(this.draw);
  };
  private draw = () => {
    this.frame = 0;
    if (this.closed) return;
    const menu = document.querySelector(".menu-shell")?.getBoundingClientRect();
    if (!menu) return;
    const width = Math.ceil(menu.width),
      height = Math.ceil(menu.height),
      gl = this.gl;
    if (gl) {
      if (
        gl.domElement.style.width !== `${width}px` ||
        gl.domElement.style.height !== `${height}px`
      )
        gl.setSize(width, height);
      gl.setScissorTest(false);
      gl.clear(true, true, true);
      gl.setScissorTest(true);
    } else {
      if (this.canvas.width !== width) this.canvas.width = width;
      if (this.canvas.height !== height) this.canvas.height = height;
      this.ctx?.clearRect(0, 0, width, height);
    }
    for (const p of this.ports) {
      if (!p.model) continue;
      if (p.kind === "hero" && gl && !p.room) continue;
      const r = p.el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.left >= width || r.right <= 0)
        continue;
      const clip =
        p.el.closest(".car-grid,.hero,.garage-hero")?.getBoundingClientRect() ||
        r;
      const l = Math.max(0, r.left, clip.left),
        rr = Math.min(width, r.right, clip.right),
        t = Math.max(0, r.top - menu.top, clip.top - menu.top),
        b = Math.min(height, r.bottom - menu.top, clip.bottom - menu.top);
      if (l >= rr || t >= b) continue;
      fit(p, r.width / r.height);
      if (gl) {
        if (p.kind === "hero") this.calibrateStudio(p);
        gl.setViewport(r.left, height - r.bottom + menu.top, r.width, r.height);
        gl.setScissor(l, height - b, rr - l, b - t);
        gl.clearDepth();
        gl.render(p.scene, p.camera);
      } else if (this.ctx) {
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.rect(l, t, rr - l, b - t);
        this.ctx.clip();
        this.ctx.translate(r.left, r.top - menu.top);
        renderSoftware(this.ctx, p, r.width, r.height);
        this.ctx.restore();
      }
    }
    this.canvas.dataset.renderer = gl ? "WebGL2" : "GLB software";
  };
  private clearModel(root: T.Group) {
    const materials = new Set<T.Material>(),
      textures = new Set<T.Texture>();
    root.traverse((n) => {
      const m = n as T.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material])
        materials.add(mat);
    });
    materials.forEach((m) => {
      Object.values(m).forEach((v) => {
        if (v instanceof T.Texture) textures.add(v);
      });
      m.dispose();
    });
    textures.forEach((t) => {
      t.dispose();
      if (typeof ImageBitmap !== "undefined" && t.image instanceof ImageBitmap)
        t.image.close();
    });
  }
  dispose() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.invalidate);
    document.removeEventListener("scroll", this.invalidate, true);
    this.observer.disconnect();
    this.resources.forEach((g) => this.clearModel(g));
    this.resources.clear();
    this.templates.clear();
    this.ports.clear();
    this.stamp.dispose();
    this.environment?.dispose();
    this.studioProbe?.dispose();
    this.gl?.dispose();
    this.gl?.forceContextLoss();
  }
}
