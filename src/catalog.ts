const streetCars = [
  {
    id: "skyline",
    name: "Skyline",
    model: "GT-R R34",
    make: "Nissan",
    finish: "Bayside Silver",
    color: "#c4cbd4",
  },
  {
    id: "supra",
    name: "Supra",
    model: "Supra MK4",
    make: "Toyota",
    finish: "Competition Orange",
    color: "#f77725",
  },
  {
    id: "ferrari",
    name: "Ferrari",
    model: "F40",
    make: "Ferrari",
    finish: "Rosso Corsa",
    color: "#e63834",
  },
  {
    id: "porsche",
    name: "Porsche",
    model: "911 GT3",
    make: "Porsche",
    finish: "GT Silver",
    color: "#cdd1d8",
  },
  {
    id: "lamborghini",
    name: "Lamborghini",
    model: "Aventador LP700-4",
    make: "Lamborghini",
    finish: "Verde Mantis",
    color: "#8bd32e",
  },
  {
    id: "bugatti",
    name: "Bugatti",
    model: "Chiron",
    make: "Bugatti",
    finish: "French Racing Blue",
    color: "#246ed0",
  },
] as const;

export type Category = "Street" | "Prestige" | "Traffic";
export type Car = {
  id: string;
  name: string;
  model: string;
  make: string;
  finish: string;
  color: string;
  category: Category;
  description: string;
};
export const cars: Car[] = [
  ...streetCars.map((car) => ({
    ...car,
    category: "Street" as const,
    description: "Bodi sport dengan material metalik dan sasis Group B Rally.",
  })),
  {
    id: "limousine",
    name: "Limousine",
    model: "Stretch XJ",
    make: "Prestige",
    finish: "Obsidian Black",
    color: "#232b36",
    category: "Prestige",
    description:
      "Tantangan VIP: tempuh 1 km tanpa tabrakan. Antisipasi belokan dan jarak pengereman bodi panjang.",
  },
  {
    id: "shuttle",
    name: "Shuttle Van",
    model: "Sprinter Airport",
    make: "Mercedes-Benz",
    finish: "Airport Pearl",
    color: "#e3e6e2",
    category: "Prestige",
    description:
      "Shuttle bandara kelas pemula. Akselerasi sedang dan respons kemudi yang stabil untuk mengenal Manhattan.",
  },
  {
    id: "school-bus",
    name: "School Bus",
    model: "Vision School Bus",
    make: "Armada sekolah",
    finish: "School Bus Yellow",
    color: "#f4ba25",
    category: "Traffic",
    description:
      "Bus sekolah panjang bergaya Blue Bird Vision. Lewati seluruh bodinya untuk mencetak near miss.",
  },
  {
    id: "city-bus",
    name: "City Transit",
    model: "Xcelsior Transit",
    make: "NYC Transit",
    finish: "Metropolitan Blue",
    color: "#507b9c",
    category: "Traffic",
    description:
      "Bus kota lebar bergaya New Flyer Xcelsior. Perhatikan ruang di lajur sebelah sebelum menyalip.",
  },
  {
    id: "freight-truck",
    name: "Freight Truck",
    model: "Interstate Hauler",
    make: "Interstate Freight",
    finish: "Freight Red",
    color: "#c43f32",
    category: "Traffic",
    description:
      "Truk kap panjang dengan trailer kargo. Kendaraan terpanjang di armada lalu lintas NYC.",
  },
];
export const assetPath = (id: string) =>
  `/assets/${cars.find((c) => c.id === id)?.category === "Traffic" ? "traffic" : "racers"}/${id}.glb`;
export type CockpitSettings = {
  /** Internal preset migration version so outdated overly-forward saved configs reset cleanly. */
  version?: number;
  /** Diagonal screen size in inches (15..65, default 34). */
  screenInch: number;
  /** Eye-to-monitor distance in cm (35..130, default 40). */
  viewDistanceCm: number;
  /** Seat longitudinal offset in metres (+forward toward wheel, -back; default -0.02 matches classic eye position). */
  seatOffset: number;
  /** Eye vertical offset in metres (-0.08..+0.10, default 0). */
  seatHeight: number;
  /** Pitch angle in degrees (-8..+2, default -4.5). */
  pitchDeg: number;
  /** Look-to-Apex strength percentage (0..100, default 100 = full 5°..15° yaw into the bend). */
  lookToApex: number;
  /** Lock-to-Horizon blend percentage (0..100, default 40 = recommended 30..50% blend). */
  lockToHorizon: number;
  /** G-Force head inertia percentage (0..100, default 50). */
  gForce: number;
  /** Road / kerb vibration percentage (0..100, default 60). */
  surfaceShake: number;
  /** Camera motion intensity percentage (0..100, default 100). Scales head, body and vibration motion. 0 = calm view. */
  motionScale: number;
  /** Collision feel percentage (0..100, default 100): directional jolt, FOV punch, post FX and hit-stop. 0 = off. */
  impactScale: number;
};

export const DEFAULT_COCKPIT: CockpitSettings = {
  version: 3,
  screenInch: 34,
  viewDistanceCm: 40,
  seatOffset: -0.02,
  seatHeight: 0,
  pitchDeg: -4.5,
  lookToApex: 100,
  lockToHorizon: 40,
  gForce: 50,
  surfaceShake: 60,
  motionScale: 100,
  impactScale: 100,
};

const clampNum = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function sanitizeCockpit(raw?: Partial<CockpitSettings> | null): CockpitSettings {
  // v2 saves keep their calibration (screen, distance, seat, pitch). The camera-dynamics percentages were
  // re-baselined in v3, so v2 values fall back to the new defaults instead of being read on the new scale.
  const c: Partial<CockpitSettings> = raw && (raw.version === 2 || raw.version === 3) ? raw : {};
  const d: Partial<CockpitSettings> = c.version === 3 ? c : {};
  return {
    version: 3,
    screenInch: Math.round(clampNum(c.screenInch, 15, 65, DEFAULT_COCKPIT.screenInch)),
    viewDistanceCm: Math.round(clampNum(c.viewDistanceCm, 35, 130, DEFAULT_COCKPIT.viewDistanceCm)),
    seatOffset: Math.round(clampNum(c.seatOffset, -0.22, 0.28, DEFAULT_COCKPIT.seatOffset) * 100) / 100,
    seatHeight: Math.round(clampNum(c.seatHeight, -0.08, 0.1, DEFAULT_COCKPIT.seatHeight) * 100) / 100,
    pitchDeg: Math.round(clampNum(c.pitchDeg, -8, 2, DEFAULT_COCKPIT.pitchDeg) * 10) / 10,
    lookToApex: Math.round(clampNum(d.lookToApex, 0, 100, DEFAULT_COCKPIT.lookToApex)),
    lockToHorizon: Math.round(clampNum(d.lockToHorizon, 0, 100, DEFAULT_COCKPIT.lockToHorizon)),
    gForce: Math.round(clampNum(d.gForce, 0, 100, DEFAULT_COCKPIT.gForce)),
    surfaceShake: Math.round(clampNum(d.surfaceShake, 0, 100, DEFAULT_COCKPIT.surfaceShake)),
    motionScale: Math.round(clampNum(d.motionScale, 0, 100, DEFAULT_COCKPIT.motionScale)),
    impactScale: Math.round(clampNum(d.impactScale, 0, 100, DEFAULT_COCKPIT.impactScale)),
  };
}

/**
 * Sim Racing FOV Calculator: computes physically accurate vertical FOV (degrees)
 * from monitor diagonal (inches), viewing distance (cm), and viewport aspect ratio
 * so braking points keep true 1:1 perspective without fisheye warp.
 */
export function calcSimFovDeg(
  cfg: Pick<CockpitSettings, "screenInch" | "viewDistanceCm">,
  aspect = 16 / 9,
): number {
  const effectiveAspect = Math.max(0.7, Math.min(2.6, aspect || 16 / 9));
  const diagCm = cfg.screenInch * 2.54;
  const screenHeightCm = diagCm / Math.hypot(1, effectiveAspect);
  const vFovRad = 2 * Math.atan((screenHeightCm * 0.5) / Math.max(25, cfg.viewDistanceCm));
  const vFovDeg = (vFovRad * 180) / Math.PI;
  return Math.round(Math.min(68, Math.max(24, vFovDeg)) * 10) / 10;
}

export function calcHorizontalFovDeg(vFovDeg: number, aspect = 16 / 9): number {
  const effectiveAspect = Math.max(0.7, Math.min(2.6, aspect || 16 / 9));
  const vRad = (vFovDeg * Math.PI) / 180;
  const hRad = 2 * Math.atan(Math.tan(vRad * 0.5) * effectiveAspect);
  return Math.round(((hRad * 180) / Math.PI) * 10) / 10;
}

export type Preferences = {
  originalBody: boolean;
  sound: boolean;
  volume: number;
  quality: "balanced" | "high" | "ultra";
  camera: "chase" | "cockpit" | "hood" | "far";
  mood: "night" | "dusk" | "day";
  /** "blue": new crisp blue sky with clouds (default). "classic": the original golden-hour sky. */
  sky: "blue" | "classic";
  traffic: "light" | "normal" | "dense";
  /** "highway": New York expressway with HDRI sky (default). "avenue": the original Manhattan street canyon. */
  scenery: "highway" | "avenue";
  /** "arcade": mobile-racer HUD (default). "classic": the original SUPERGT HUD. */
  hud: "arcade" | "classic";
  cockpit: CockpitSettings;
};
export const defaults: Preferences = {
  originalBody: false,
  sound: true,
  volume: 0.45,
  quality: "high",
  camera: "chase",
  mood: "day",
  sky: "blue",
  traffic: "normal",
  scenery: "highway",
  hud: "arcade",
  cockpit: { ...DEFAULT_COCKPIT },
};
export const number = (n: number) => String(n).padStart(2, "0");
export function store(key: string, value: unknown) {
  try {
    localStorage.setItem(`hotline.${key}`, JSON.stringify(value));
  } catch {
    /* Storage is optional. */
  }
}
function read(key: string) {
  try {
    return JSON.parse(localStorage.getItem(`hotline.${key}`) || "null");
  } catch {
    return null;
  }
}
export function readCar() {
  const found = cars.findIndex(
    (car) => car.category !== "Traffic" && car.id === read("vehicle"),
  );
  return found < 0 ? cars.findIndex((car) => car.id === "ferrari") : found;
}
export function readPreferences(): Preferences {
  const p = read("preferences") || {};
  return {
    originalBody: p.originalBody === true,
    sound: typeof p.sound === "boolean" ? p.sound : defaults.sound,
    volume: Number.isFinite(p.volume)
      ? Math.max(0, Math.min(1, p.volume))
      : defaults.volume,
    quality: ["balanced", "high", "ultra"].includes(p.quality)
      ? p.quality
      : defaults.quality,
    camera: ["chase", "cockpit", "hood", "far"].includes(p.camera)
      ? p.camera
      : defaults.camera,
    mood: ["night", "dusk", "day"].includes(p.mood) ? p.mood : defaults.mood,
    sky: p.sky === "classic" ? "classic" : defaults.sky,
    traffic: ["light", "normal", "dense"].includes(p.traffic)
      ? p.traffic
      : defaults.traffic,
    scenery: ["highway", "avenue"].includes(p.scenery)
      ? p.scenery
      : defaults.scenery,
    hud: ["arcade", "classic"].includes(p.hud) ? p.hud : defaults.hud,
    cockpit: sanitizeCockpit(p.cockpit),
  };
}
let menuAudio: AudioContext | undefined;
export function menuClick(prefs: Preferences, pitch = 330) {
  if (!prefs.sound || !prefs.volume) return;
  try {
    menuAudio ??= new AudioContext();
    void menuAudio.resume();
    const tone = menuAudio.createOscillator(),
      gain = menuAudio.createGain();
    const t = menuAudio.currentTime;
    tone.type = "sine";
    tone.frequency.setValueAtTime(pitch, t);
    tone.frequency.exponentialRampToValueAtTime(pitch * 1.4, t + 0.065);
    gain.gain.setValueAtTime(0.045 * prefs.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
    tone.connect(gain).connect(menuAudio.destination);
    tone.start(t);
    tone.stop(t + 0.1);
    tone.onended = () => {
      tone.disconnect();
      gain.disconnect();
    };
  } catch {
    /* Muted and restricted browsers still have full gameplay. */
  }
}
