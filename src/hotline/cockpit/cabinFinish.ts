import * as T from "three";

export function cabinCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext("2d", { willReadFrequently: true })! };
}

function tile(canvas: HTMLCanvasElement, repeat: number, color = false) {
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.anisotropy = 4;
  if (color) map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function createCabinFinishes() {
  let seed = 73121;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const grain = cabinCanvas(256, 256),
    pixels = grain.ctx.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = 162 + 49 * random() + 20 * random();
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
    pixels.data[i + 3] = 255;
  }
  grain.ctx.putImageData(pixels, 0, 0);
  for (let i = 0; i < 3200; i++) {
    const x = random() * 256,
      y = random() * 256;
    grain.ctx.strokeStyle = `rgba(53,54,55,${0.09 + random() * 0.12})`;
    grain.ctx.lineWidth = 0.65;
    grain.ctx.beginPath();
    grain.ctx.moveTo(x, y);
    grain.ctx.quadraticCurveTo(x + 1.8, y - 0.8, x + 3.7, y + 0.6);
    grain.ctx.stroke();
  }
  const pores = tile(grain.canvas, 6.5);
  const leatherNormal = new T.TextureLoader().load(
    "/assets/surfaces/leather-normal.jpg",
  );
  leatherNormal.wrapS = leatherNormal.wrapT = T.RepeatWrapping;
  leatherNormal.repeat.set(5.4, 5.4);
  leatherNormal.anisotropy = 4;
  const leatherTone = new T.TextureLoader().load(
    "/assets/surfaces/leather-grain.jpg",
  );
  leatherTone.wrapS = leatherTone.wrapT = T.RepeatWrapping;
  leatherTone.repeat.copy(leatherNormal.repeat);
  leatherTone.anisotropy = 4;
  const brushed = cabinCanvas(256, 128);
  brushed.ctx.fillStyle = "#dedede";
  brushed.ctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 1400; i++) {
    brushed.ctx.fillStyle = `rgba(62,64,65,${random() * 0.13})`;
    brushed.ctx.fillRect(
      random() * 256,
      random() * 128,
      6 + random() * 145,
      0.4 + random() * 0.6,
    );
  }
  const brushMap = tile(brushed.canvas, 3.6, true);
  const carbon = cabinCanvas(128, 128),
    c = carbon.ctx;
  c.fillStyle = "#303333";
  c.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const horizontal = (x + y) % 4 < 2,
        bx = x * 8,
        by = y * 8;
      const g = c.createLinearGradient(
        bx,
        by,
        bx + (horizontal ? 0 : 8),
        by + (horizontal ? 8 : 0),
      );
      g.addColorStop(0, "#272a2b");
      g.addColorStop(0.42, horizontal ? "#43484a" : "#373c3e");
      g.addColorStop(1, "#252829");
      c.fillStyle = g;
      c.fillRect(bx, by, 8, 8);
      c.fillStyle = "#ffffff0b";
      for (let k = 1; k < 8; k += 2)
        c.fillRect(
          bx + (horizontal ? 0 : k),
          by + (horizontal ? k : 0),
          horizontal ? 8 : 0.6,
          horizontal ? 0.6 : 8,
        );
    }
  const weave = tile(carbon.canvas, 25, true);
  weave.rotation = 0.63;
  const cloth = cabinCanvas(128, 128);
  cloth.ctx.fillStyle = "#babbbc";
  cloth.ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 8000; i++) {
    const x = random() * 128,
      y = random() * 128;
    cloth.ctx.fillStyle = `rgba(54,55,55,${random() * 0.21})`;
    cloth.ctx.fillRect(x, y, 0.7, 1.3 + random() * 2.2);
  }
  const nap = tile(cloth.canvas, 9, true);
  const perforated = cabinCanvas(64, 64),
    p = perforated.ctx;
  p.fillStyle = "#767b7c";
  p.fillRect(0, 0, 64, 64);
  for (let y = -1; y <= 8; y++)
    for (let x = -1; x <= 8; x++) {
      const px = x * 8 + (y % 2) * 4,
        py = y * 8;
      p.fillStyle = "#9a9fa0";
      p.beginPath();
      p.ellipse(px, py + 0.55, 2.0, 1.8, 0, 0, Math.PI * 2);
      p.fill();
      p.fillStyle = "#171b1c";
      p.beginPath();
      p.ellipse(px, py, 1.95, 1.7, 0, 0, Math.PI * 2);
      p.fill();
    }
  const holes = tile(perforated.canvas, 21, true);
  const finish = (
    name: string,
    color: T.ColorRepresentation,
    roughness: number,
    metalness = 0,
    extra: T.MeshStandardMaterialParameters = {},
  ) => {
    const m = new T.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      envMapIntensity: 0.78,
      ...extra,
    });
    m.name = name;
    return m;
  };
  return {
    leather: finish("Graphite | fine-grain nappa", "#414447", 0.71, 0.015, {
      map: leatherTone,
      normalMap: leatherNormal,
      normalScale: new T.Vector2(0.39, 0.39),
      side: T.DoubleSide,
    }),
    lower: finish("Basalt | soft-touch fascia", "#292f33", 0.79, 0.025, {
      bumpMap: pores,
      bumpScale: 0.00017,
      side: T.DoubleSide,
    }),
    suede: finish("Anthracite | microfibre", "#4b5053", 0.96, 0, {
      map: nap,
      bumpMap: pores,
      bumpScale: 0.00021,
      side: T.DoubleSide,
    }),
    carbon: finish("Graphite | twill composite", "#c9cfd0", 0.48, 0.25, {
      map: weave,
      side: T.DoubleSide,
    }),
    metal: finish("Satin | bead-blasted aluminium", "#a0a7a7", 0.34, 0.66, {
      map: brushMap,
      side: T.DoubleSide,
    }),
    titanium: finish("Titanium | brushed trim", "#626a6e", 0.38, 0.55, {
      map: brushMap,
      side: T.DoubleSide,
    }),
    blade: finish("Vent vane | anodised graphite", "#3e484c", 0.44, 0.29),
    black: finish("Shadow | elastomer", "#101517", 0.78, 0.01, {
      side: T.DoubleSide,
    }),
    glass: finish("Smoked instrument bezel", "#172126", 0.22, 0.25, {
      side: T.DoubleSide,
    }),
    amber: finish("Warm amber | index", "#c79750", 0.42, 0.3, {
      emissive: "#a36b21",
      emissiveIntensity: 0.06,
    }),
    mesh: finish("Perforated acoustic grille", "#5a6163", 0.69, 0.22, {
      map: holes,
      side: T.DoubleSide,
    }),
    thread: finish("Warm grey saddle thread", "#98968a", 0.94, 0),
    shaft: finish("Honed | selector shaft", "#a3a9a9", 0.31, 0.76),
    knob: finish(
      "Sequential selector | graphite alloy",
      "#343a3d",
      0.43,
      0.42,
      { envMapIntensity: 0.62 },
    ),
    boot: finish("Gaiter | supple leather", "#292b2c", 0.65, 0.02, {
      bumpMap: pores,
      bumpScale: 0.00022,
      side: T.DoubleSide,
    }),
  };
}

export type CabinFinishes = ReturnType<typeof createCabinFinishes>;
