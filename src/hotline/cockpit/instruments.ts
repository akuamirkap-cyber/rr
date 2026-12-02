import * as T from "three";
import { cabinCanvas } from "./cabinFinish";

export type InstrumentSample = {
  speed: number;
  rpm: number;
  gear: string;
  shifting: boolean;
  braking: boolean;
};

function trackText(
  c: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
) {
  for (const ch of text) {
    c.fillText(ch, x, y);
    x += c.measureText(ch).width + spacing;
  }
}

// This is the physical LCD behind the wheel. The original HUD and the
// switchable GT analogue cluster remain separate and keep their own telemetry.
export function makeRaceDisplay() {
  const W = 1024,
    H = 322,
    { canvas, ctx: c } = cabinCanvas(W, H),
    backdrop = cabinCanvas(W, H),
    bg = backdrop.ctx;
  const gradient = bg.createLinearGradient(0, 0, 0, H);
  gradient.addColorStop(0, "#142126");
  gradient.addColorStop(0.44, "#0a1114");
  gradient.addColorStop(1, "#0d1417");
  bg.fillStyle = gradient;
  bg.fillRect(0, 0, W, H);
  bg.fillStyle = "#b5c4c4";
  bg.font = "italic 750 22px Arial";
  bg.fillText("APEX", 64, 37);
  bg.fillStyle = "#94a6a9";
  bg.font = "500 12px monospace";
  trackText(bg, "MOTORSPORT", 139, 36, 2);
  bg.fillStyle = "#b6c77b";
  bg.textAlign = "right";
  bg.font = "600 13px monospace";
  bg.fillText("GROUP B  /  DIGITAL", 958, 36);
  bg.textAlign = "left";
  bg.strokeStyle = "#374447";
  bg.lineWidth = 1.8;
  bg.beginPath();
  bg.moveTo(264, 121);
  bg.lineTo(264, 248);
  bg.moveTo(758, 121);
  bg.lineTo(758, 248);
  bg.stroke();
  bg.fillStyle = "#9cacac";
  bg.font = "600 16px Arial";
  trackText(bg, "GEAR", 99, 137, 3);
  trackText(bg, "ENGINE", 800, 137, 3);
  bg.fillStyle = "#98a5a8";
  bg.font = "500 16px monospace";
  bg.fillText("KM/H", 611, 248);
  bg.fillText("RPM x 1000", 786, 242);
  bg.strokeStyle = "#344044";
  bg.lineWidth = 1.5;
  bg.beginPath();
  bg.moveTo(59, 273);
  bg.lineTo(965, 273);
  bg.stroke();
  bg.fillStyle = "#889b9e";
  bg.font = "500 12px monospace";
  trackText(bg, "SEQUENTIAL", 61, 299, 2);
  bg.textAlign = "right";
  bg.fillText("GT SPORT", 963, 299);
  bg.textAlign = "left";
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = T.LinearFilter;
  tex.anisotropy = 4;
  tex.name = "APEX GT live instrument LCD";
  const material = new T.MeshBasicMaterial({ map: tex, toneMapped: false });
  material.name = "Inboard LCD | anti-glare";
  let last = "";
  const update = (s: InstrumentSample) => {
    const kmh = Math.max(0, Math.round(s.speed)),
      rpm = Math.round(s.rpm / 25) * 25;
    const key = [kmh, rpm, s.gear, s.shifting, s.braking].join(":");
    if (key === last) return;
    last = key;
    c.drawImage(backdrop.canvas, 0, 0);
    const level = Math.max(1, Math.min(34, Math.round((rpm / 7400) * 34)));
    for (let i = 0; i < 34; i++) {
      c.fillStyle =
        i >= level
          ? "#283539"
          : i < 25
            ? "#bcd6a3"
            : i < 30
              ? "#e4bb6b"
              : "#e28466";
      const x = 59 + i * 26.9;
      c.beginPath();
      c.moveTo(x + 4, 59);
      c.lineTo(x + 25, 59);
      c.lineTo(x + 21, 79);
      c.lineTo(x, 79);
      c.closePath();
      c.fill();
    }
    c.fillStyle = "#dce8e4";
    c.textAlign = "center";
    c.font = "600 81px Arial";
    c.fillText(s.gear === "R" ? "R" : s.gear, 135, 224);
    c.fillStyle = "#eef6ef";
    c.font = "italic 600 149px Arial";
    c.fillText(String(kmh), 497, 243);
    c.fillStyle = "#c4d5c5";
    c.font = "500 52px Arial";
    c.fillText((rpm / 1000).toFixed(1), 844, 207);
    c.font = "600 13px monospace";
    c.fillStyle = s.braking ? "#f2c38b" : s.shifting ? "#e6c67a" : "#a8c8b4";
    c.fillText(s.braking ? "E-BRAKE" : s.shifting ? "SHIFT" : "AUTO", 512, 299);
    c.textAlign = "left";
    tex.needsUpdate = true;
  };
  update({ speed: 0, rpm: 680, gear: "1", shifting: false, braking: false });
  return {
    material,
    update,
    dispose() {
      tex.dispose();
      material.dispose();
    },
  };
}

export function makeTachFace() {
  const { canvas, ctx: c } = cabinCanvas(320, 320),
    cx = 160,
    cy = 160;
  const fill = c.createRadialGradient(125, 95, 5, 165, 160, 166);
  fill.addColorStop(0, "#313b3d");
  fill.addColorStop(0.74, "#172025");
  fill.addColorStop(1, "#0c1215");
  c.fillStyle = fill;
  c.fillRect(0, 0, 320, 320);
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI * (0.76 + (i / 40) * 1.48),
      major = i % 5 === 0,
      rr = major ? 113 : 124;
    c.strokeStyle = i > 32 ? "#dfa25b" : "#c7d1d1";
    c.lineWidth = major ? 4.4 : 1.8;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    c.lineTo(cx + Math.cos(a) * 134, cy + Math.sin(a) * 134);
    c.stroke();
    if (major) {
      c.font = "600 21px Arial";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = "#e8edeb";
      c.fillText(String(i / 5), cx + Math.cos(a) * 94, cy + Math.sin(a) * 94);
    }
  }
  c.textAlign = "center";
  c.fillStyle = "#d2dbd9";
  c.font = "italic 700 18px Arial";
  c.fillText("APEX", 160, 214);
  c.fillStyle = "#93a3a6";
  c.font = "600 12px monospace";
  c.fillText("RPM x 1000", 160, 235);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return new T.MeshBasicMaterial({ map: tex, toneMapped: false });
}

export function makeTransmissionDisplay() {
  const { canvas, ctx: c } = cabinCanvas(600, 226),
    tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = T.LinearFilter;
  tex.anisotropy = 4;
  const material = new T.MeshBasicMaterial({ map: tex, toneMapped: false });
  material.name = "Integrated transmission display";
  let key = "";
  function update(s: InstrumentSample) {
    const mode = s.braking ? "BRAKE" : s.shifting ? "SHIFT" : "AUTO",
      current = `${s.gear}:${mode}`;
    if (current === key) return;
    key = current;
    const bg = c.createLinearGradient(0, 0, 600, 226);
    bg.addColorStop(0, "#131b1e");
    bg.addColorStop(1, "#101618");
    c.fillStyle = bg;
    c.fillRect(0, 0, 600, 226);
    c.fillStyle = "#99a9ac";
    c.font = "600 20px Arial";
    trackText(c, "GEAR", 39, 45, 4);
    trackText(c, "TRANSMISSION", 221, 45, 3);
    c.fillStyle = "#eef4ed";
    c.font = "500 103px Arial";
    c.fillText(s.gear === "R" ? "R" : s.gear, 42, 157);
    c.strokeStyle = "#425056";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(172, 39);
    c.lineTo(172, 172);
    c.stroke();
    c.fillStyle = s.shifting || s.braking ? "#e2b877" : "#bfceaf";
    c.beginPath();
    c.arc(230, 105, 5.5, 0, 2 * Math.PI);
    c.fill();
    c.font = "600 53px Arial";
    c.fillText(mode, 252, 124);
    c.fillStyle = "#a1adaf";
    c.font = "400 20px monospace";
    c.fillText("7-SPEED DCT", 226, 166);
    c.fillStyle = "#303e42";
    c.fillRect(38, 194, 524, 2);
    c.fillStyle = "#a6b88d";
    c.fillRect(
      38,
      194,
      524 * T.MathUtils.clamp((Number(s.gear) || 0) / 7, 0, 1),
      2,
    );
    tex.needsUpdate = true;
  }
  return { material, update };
}
