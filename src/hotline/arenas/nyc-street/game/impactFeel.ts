/**
 * Collision feel for the NYC street cars.
 *
 *  - Directional head jolt: the unrestrained head keeps moving toward the contact point while the car is pushed away.
 *    Frontal: forward toward the wheel. Rear-end: back into the seat, stopped by the headrest.
 *    Side hit: toward the impact side. Each axis is a damped spring with soft stops (belt, seat back, side bolster).
 *  - Instant but not a teleport: each push is a half-sine force over about 70 ms, so the head reaches full speed within
 *    a few frames instead of jumping in one.
 *  - Rotational jolt: nod (pitch), tilt (roll) and look (yaw) from the same direction, plus random torque drawn once
 *    per impact. Recovery is a damped spring: a fast first swing, an exponentially decaying tail, and a small bounce.
 *  - FOV punch: narrows on a frontal hit and widens on a rear hit, peaking within about 50 ms.
 *  - Hit-stop: heavy crashes run the simulation at 30% for about 70 ms of real time, with a 1.2 s cooldown.
 *  - Screen: a neutral dark vignette on the edges for 0.5 s on heavy crashes. It only darkens, with no colour shift.
 *
 * Coordinates (car space): +x = left, +y = up, +z = forward. Angles: +pitch looks up, +roll tilts right, +yaw looks left.
 * Random torque is applied once per impact, never per frame, so the view does not flicker.
 */

export type ImpactTrigger = {
  /** Push on the car in car space (+x left, +z forward), i.e. the contact normal pointing into the car. */
  nLat: number;
  nLong: number;
  /** 0..1 crash severity (1 = heavy). */
  severity: number;
  /** Glancing contact speed along the flank (engine units). Adds a little extra random yaw. */
  tangent?: number;
  /** Heavy crash: hit-stop and the edge darkening. */
  heavy?: boolean;
  /** Player setting "Efek Benturan" as 0..1. Zero disables the whole reaction. */
  scale: number;
  /** Random source in [0, 1). Defaults to Math.random. */
  rand?: () => number;
};

export type ImpactMotion = {
  /** Head offset in metres, car space (already scaled by the motion intensity). */
  head: { x: number; y: number; z: number };
  /** Head rotation in radians: pitch (+ up), roll (+ right), yaw (+ left). */
  rot: { pitch: number; roll: number; yaw: number };
  /** FOV punch in degrees (negative = narrower). Scaled by the motion intensity. */
  fovDeg: number;
  /** Post effect: neutral edge darkening, 0..1. */
  fx: { dark: number };
};

type Spring = { x: number; v: number };
type Coef = { k: number; c: number };
type Pulse = { s: Spring; F: number; T: number; t: number };

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const spring0 = (): Spring => ({ x: 0, v: 0 });
const coef = (hz: number, zeta: number): Coef => {
  const w = TAU * hz;
  return { k: w * w, c: 2 * zeta * w };
};

// Natural frequency (Hz) and damping ratio. Lower damping gives a clearer bounce back to the seat.
const HEAD_XZ = coef(3.4, 0.42);
const HEAD_Y = coef(4.5, 0.5);
const ROT = coef(4.2, 0.42);
const YAW = coef(3.6, 0.42);
const FOV = coef(4.0, 0.45);
const STOP = coef(12, 0.7);

// Soft stops in metres: belt (forward), seat back and headrest (backward), side bolster, belt dip.
const LIMIT = { fwd: 0.085, back: -0.05, side: 0.07, up: 0.03, down: -0.04 };

// Velocity changes the pushes deliver (m/s and rad/s). They are tuned so the springs reach the peaks above.
const V_FWD = 3.0, V_REAR = 2.7, V_SIDE = 2.6, V_DIP = 1.0;
const W_PITCH = 3.6, W_ROLL = 3.2, W_YAW = 2.8;
const W_RANDOM = 1.2; // random torque amplitude per impact
const FOV_FRONT = 3.0, FOV_SIDE = 0.8; // degrees of punch at full severity
const FOV_RATE = 43.8; // deg/s of initial rate per degree of peak punch
const T_HEAD = 0.07, T_ROT = 0.06; // push durations in seconds
const ROT_KNEE = 5 * DEG, ROT_MAX = 7 * DEG;
const YAW_KNEE = 4 * DEG, YAW_MAX = 6.5 * DEG;

// Screen darkening and hit-stop timing (real seconds).
const VIG_TIME = 0.5, VIG_RISE = 0.06;
const HIT_TIME = 0.07, HIT_SCALE = 0.3, HIT_COOLDOWN = 1.2;

/** Smooth saturation: linear up to `knee`, then eases toward `max`. There is no hard clip, so no visible snap. */
function soft(x: number, knee: number, max: number): number {
  const a = Math.abs(x);
  if (a <= knee) return x;
  const y = knee + (max - knee) * Math.tanh((a - knee) / (max - knee));
  return x < 0 ? -y : y;
}

function spring(s: Spring, c: Coef, h: number, f: number) {
  s.v += (-c.k * s.x - c.c * s.v + f) * h;
  s.x += s.v * h;
}

/** Spring with soft stops: past a limit a stiff spring pushes back, and only the outward speed is damped. */
function bounded(s: Spring, c: Coef, lo: number, hi: number, h: number, f: number) {
  let a = -c.k * s.x - c.c * s.v + f;
  if (s.x > hi) a += -STOP.k * (s.x - hi) - STOP.c * Math.max(0, s.v);
  else if (s.x < lo) a += -STOP.k * (s.x - lo) - STOP.c * Math.min(0, s.v);
  s.v += a * h;
  s.x += s.v * h;
}

export function createImpactFeel() {
  const hx = spring0(), hy = spring0(), hz = spring0(); // head offsets: side, height, forward
  const rp = spring0(), rl = spring0(), ry = spring0(); // head rotation: pitch, roll, yaw
  const fv = spring0(); // FOV punch
  const pulses: Pulse[] = []; // active half-sine pushes
  let vigT = VIG_TIME, vigAmp = 0;
  let hitLeft = 0, hitCool = 0;
  const motion: ImpactMotion = {
    head: { x: 0, y: 0, z: 0 },
    rot: { pitch: 0, roll: 0, yaw: 0 },
    fovDeg: 0,
    fx: { dark: 0 },
  };

  /**
   * Half-sine force whose total velocity change is `v`. The force is F·sin(πt/T), so its integral is 2FT/π = v.
   * The head is accelerated over T seconds (a smooth push, not a one-frame jump).
   */
  function pulse(s: Spring, v: number, T: number) {
    if (Math.abs(v) < 1e-6) return;
    pulses.push({ s, F: (v * Math.PI) / (2 * T), T, t: 0 });
  }

  function forceOn(s: Spring): number {
    let f = 0;
    for (const p of pulses) if (p.s === s) f += p.F * Math.sin((Math.PI * p.t) / p.T);
    return f;
  }

  function trigger(t: ImpactTrigger) {
    const sev = clamp(t.severity, 0, 1) * clamp(t.scale, 0, 1);
    if (sev < 0.02) return;
    const rand = t.rand ?? Math.random;
    const jitter = () => rand() * 2 - 1;

    // Direction toward the contact point in car space (+x left, +z forward).
    let dx = -t.nLat, dz = -t.nLong;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) { dx = 0; dz = 1; } else { dx /= len; dz /= len; }
    const glance = clamp((t.tangent ?? 0) / 12, 0, 1);

    // Head: a smooth push toward the contact point. The belt, seat back or side bolster then decides how far it goes.
    pulse(hz, dz * (dz >= 0 ? V_FWD : V_REAR) * sev, T_HEAD);
    pulse(hx, dx * V_SIDE * sev, T_HEAD);
    pulse(hy, -V_DIP * Math.abs(dz) * sev, T_HEAD);

    // Rotation: directional torque plus random torque, drawn once per impact.
    pulse(rp, sev * (-dz * W_PITCH + jitter() * W_RANDOM), T_ROT);
    pulse(rl, sev * (-dx * W_ROLL + jitter() * W_RANDOM), T_ROT);
    pulse(ry, sev * (dx * W_YAW + jitter() * W_RANDOM * (0.6 + 0.8 * glance)), T_ROT);

    // FOV punch within about 50 ms: a frontal hit narrows (zoom in), a rear hit widens (pull back), a side hit widens a little.
    fv.v += (-dz * FOV_FRONT + Math.abs(dx) * FOV_SIDE) * sev * FOV_RATE;

    // Screen darkening and hit-stop (heavy crashes only).
    if (t.heavy) {
      vigT = 0;
      vigAmp = clamp(0.4 + 0.4 * sev, 0, 0.8);
      if (hitCool <= 0) {
        hitLeft = HIT_TIME;
        hitCool = HIT_COOLDOWN;
      }
    }
  }

  /** Advance one frame. `dt` is simulation time (already scaled by hit-stop), `wallDt` is real time. */
  function update(dt0: number, wallDt0: number, motionScale: number): ImpactMotion {
    const dt = clamp(dt0, 0, 1 / 20);
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * 240));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        bounded(hz, HEAD_XZ, LIMIT.back, LIMIT.fwd, h, forceOn(hz));
        bounded(hx, HEAD_XZ, -LIMIT.side, LIMIT.side, h, forceOn(hx));
        bounded(hy, HEAD_Y, LIMIT.down, LIMIT.up, h, forceOn(hy));
        spring(rp, ROT, h, forceOn(rp));
        spring(rl, ROT, h, forceOn(rl));
        spring(ry, YAW, h, forceOn(ry));
        spring(fv, FOV, h, 0);
        for (const p of pulses) p.t += h;
      }
      for (let i = pulses.length - 1; i >= 0; i--) if (pulses[i].t >= pulses[i].T) pulses.splice(i, 1);
    }
    // Screen and hit-stop timers run on real time, so a hit-stop never stretches the darkening.
    const wall = clamp(wallDt0, 0, 1 / 10);
    vigT += wall;
    hitLeft = Math.max(0, hitLeft - wall);
    hitCool = Math.max(0, hitCool - wall);

    const k = clamp(motionScale, 0, 1);
    motion.head.x = hx.x * k;
    motion.head.y = hy.x * k;
    motion.head.z = hz.x * k;
    motion.rot.pitch = soft(rp.x, ROT_KNEE, ROT_MAX) * k;
    motion.rot.roll = soft(rl.x, ROT_KNEE, ROT_MAX) * k;
    motion.rot.yaw = soft(ry.x, YAW_KNEE, YAW_MAX) * k;
    motion.fovDeg = fv.x * k; // a zoom is motion too, so calm mode turns it off
    motion.fx.dark = vigT < VIG_TIME ? vigAmp * Math.min(1, vigT / VIG_RISE) * (1 - vigT / VIG_TIME) ** 2 : 0;
    return motion;
  }

  function reset() {
    for (const s of [hx, hy, hz, rp, rl, ry, fv]) {
      s.x = 0;
      s.v = 0;
    }
    pulses.length = 0;
    vigT = VIG_TIME;
    vigAmp = 0;
    hitLeft = 0;
    hitCool = 0;
  }

  return {
    trigger,
    update,
    reset,
    /** Simulation time scale for the next frame: 1 normally, HIT_SCALE during a heavy-crash hit-stop. */
    timeScale: () => (hitLeft > 0 ? HIT_SCALE : 1),
    motion,
  };
}
