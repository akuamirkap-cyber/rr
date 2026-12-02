import type { WheelId } from '../../rc-drift/pigeon/drift-physics.js';
import { cars } from '../../../../catalog';
import { SPEEDO_KMH, type Chassis } from '../../../../game/chassis';
import { ROAD_HALF } from './city';

/**
 * Two-stage suspension for the NYC street cars.
 *
 * Layer 1 (this file, wheel -> chassis): four corner springs. Each corner is a base-excited spring-damper whose
 * static target comes from load transfer: brake dive loads the front, acceleration squat loads the rear, and a bend
 * loads the outer corners. The road adds a long-wave undulation that the springs filter. Body heave, pitch and roll
 * are read back from the four corner positions.
 *
 * Structure-borne vibration (surface texture, kerb rumble, tire scuff, redline buzz) skips the corner springs and is
 * scaled by the class. All of it stays below ~15 Hz, so a 60 fps camera samples it without aliasing.
 *
 * Layer 2 (driverCamera.ts, chassis -> head): the driver's head is a spring-damper "neck" that follows the sustained
 * part of the body motion and absorbs most of the quick wobble.
 */

export type SuspensionClass = 'race' | 'road';

export type SuspensionTune = {
  /** Corner springs: natural frequency (Hz) and damping ratio. */
  bodyHz: number;
  bodyZeta: number;
  /** Static load transfer in degrees of body pitch / roll per G. */
  diveDeg: number;
  rollDeg: number;
  /** Bump-stop travel in metres. Soft road springs have the longer travel. */
  travel: number;
  /** Share of structure-borne vibration that reaches the body. */
  hfGain: number;
  /** Share of quick (wobble) body motion that the driver's head follows. The rest is absorbed by the neck and posture. */
  headFollowFast: number;
  /** Driver neck, translation: natural frequency, damping and head offset per G at 100% G-force gain (m). */
  neckHz: number;
  neckZeta: number;
  neckM: { lat: number; long: number };
  /** Driver neck, rotation: natural frequency and damping for head pitch and roll. */
  neckRotHz: number;
  neckRotZeta: number;
  /** Gear-shift pulse on the neck: head displacement (m) and head pitch (rad) at full strength. */
  shiftM: number;
  shiftRad: number;
};

export const G_ACC = 9.81;
const DEG = Math.PI / 180;
/** Long-wave road undulation: amplitude (m) and wavelength (m). */
const ROAD_WAVE_M = 0.007;
const ROAD_WAVE_LEN = 7;

/**
 * Race setup (Street category, GT-style sport bodies) versus road setup (Prestige and Traffic).
 * Race: higher corner frequency, short travel, more fast texture reaching the head, tight neck, sharp shift pulses.
 * Road: slow body with low frequency sway, long travel, most quick wobble absorbed, calm neck, soft shift pulses.
 */
export const SUSPENSION_TUNE: Record<SuspensionClass, SuspensionTune> = {
  race: {
    bodyHz: 3.0,
    bodyZeta: 0.65,
    diveDeg: 0.6,
    rollDeg: 1.0,
    travel: 0.07,
    hfGain: 1,
    headFollowFast: 0.3,
    neckHz: 3.4,
    neckZeta: 0.7,
    neckM: { lat: 0.02, long: 0.012 },
    neckRotHz: 3.0,
    neckRotZeta: 0.75,
    shiftM: 0.006,
    shiftRad: 0.012,
  },
  road: {
    bodyHz: 1.2,
    bodyZeta: 0.4,
    diveDeg: 1.1,
    rollDeg: 3.0,
    travel: 0.11,
    hfGain: 0.25,
    headFollowFast: 0.12,
    neckHz: 2.0,
    neckZeta: 0.8,
    neckM: { lat: 0.03, long: 0.02 },
    neckRotHz: 2.4,
    neckRotZeta: 0.8,
    shiftM: 0.004,
    shiftRad: 0.008,
  },
};

export type ChassisTelemetry = {
  cls: SuspensionClass;
  /** Body heave in metres, + = up. */
  heave: number;
  /** Nose-down pitch in radians (braking dive > 0, acceleration squat < 0). */
  pitch: number;
  /** Right-side-down roll in radians (a left bend leans right, so > 0). */
  roll: number;
  /** Vertical body acceleration in m/s², + = up. */
  upAcc: number;
  /** Structure-borne vibration: vertical (m) and rotational (rad). */
  hfY: number;
  hfPitch: number;
  hfRoll: number;
  /** Load transfer used by the corners, in G. */
  longG: number;
  latG: number;
  /** Kerb proximity 0..1 and mean tire slip 0..1. */
  kerb: number;
  scuff: number;
};

export type ChassisInput = {
  /** Body accelerations in m/s² (+ forward, + left). */
  longAccel: number;
  latAccel: number;
  /** Forward speed in m/s (physics units). */
  speed: number;
  /** Engine RPM, for the redline buzz. */
  rpm: number;
  /** Wheel lateral world position (x) and tire slip 0..1. */
  wheels: Record<WheelId, { x: number; slip: number }>;
  /** Impact shocks from walls and crashes: heave (m, + up), pitch (nose down, rad), roll (right down, rad). */
  shockY: number;
  shockPitch: number;
  shockRoll: number;
};

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

const smoothstep = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const hash1 = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** 1-D Perlin gradient noise, roughly in [-1, 1]. Its dominant frequency is about 0.4 x (x-rate in 1/s). */
export function perlin1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const g0 = hash1(i + seed) * 2 - 1;
  const g1 = hash1(i + 1 + seed) * 2 - 1;
  return (g0 * f + u * (g1 * (f - 1) - g0 * f)) * 2;
}

/** Street-category cars (GT-style sport bodies) get the race setup. Prestige and Traffic vehicles get the road setup. */
export function suspensionClassFor(id?: string): SuspensionClass {
  const car = id ? cars.find((c) => c.id === id) : undefined;
  return !car || car.category === 'Street' ? 'race' : 'road';
}

export function createChassisSuspension(cls: SuspensionClass, chassis: Chassis) {
  const tune = SUSPENSION_TUNE[cls];
  const wheelbase = chassis.frontAxle - chassis.rearAxle;
  const track = chassis.halfTrack * 2;
  // Corner compression (m) that produces the tuned pitch and roll per G.
  const diveM = (tune.diveDeg * DEG * wheelbase) / 2;
  const rollM = (tune.rollDeg * DEG * track) / 2;
  const w = 2 * Math.PI * tune.bodyHz;
  const K = w * w;
  const C = 2 * tune.bodyZeta * w;

  // Corner order: FL, FR, RL, RR.
  const isFront = [true, true, false, false];
  const sideOf = [1, -1, 1, -1]; // +1 = left, -1 = right
  const ids: WheelId[] = ['FL', 'FR', 'RL', 'RR'];
  const u = [0, 0, 0, 0]; // body displacement at each corner (m, + up)
  const v = [0, 0, 0, 0];
  const r = [0, 0, 0, 0]; // road height under each corner (m)
  const rv = [0, 0, 0, 0];
  const acc = [0, 0, 0, 0];
  const target = [0, 0, 0, 0];
  let odo = 0;
  let clock = 0;

  const telemetry: ChassisTelemetry = {
    cls, heave: 0, pitch: 0, roll: 0, upAcc: 0, hfY: 0, hfPitch: 0, hfRoll: 0, longG: 0, latG: 0, kerb: 0, scuff: 0,
  };

  function reset() {
    for (let i = 0; i < 4; i++) {
      u[i] = 0;
      v[i] = 0;
      r[i] = 0;
      rv[i] = 0;
      acc[i] = 0;
    }
    odo = 0;
    Object.assign(telemetry, { heave: 0, pitch: 0, roll: 0, upAcc: 0, hfY: 0, hfPitch: 0, hfRoll: 0, longG: 0, latG: 0, kerb: 0, scuff: 0 });
  }

  function update(dt0: number, input: ChassisInput): ChassisTelemetry {
    const dt = clamp(dt0, 1 / 400, 1 / 20);
    clock += dt;
    const kmh = input.speed * SPEEDO_KMH;
    const speedF = smoothstep(kmh, 15, 110);
    const longG = clamp(input.longAccel / G_ACC, -1.2, 1.2);
    const latG = clamp(input.latAccel / G_ACC, -1.3, 1.3);

    // Static load-transfer targets (corner compression, m).
    // Braking (longG < 0) compresses the front and extends the rear; acceleration does the opposite (squat).
    // A left bend (latG > 0) compresses the right corners and extends the left ones.
    for (let i = 0; i < 4; i++) {
      target[i] = (isFront[i] ? -longG : longG) * diveM - sideOf[i] * latG * rollM;
    }

    // Road: long-wave undulation. The rear axle meets each bump one wheelbase after the front axle.
    odo += input.speed * dt;
    for (let i = 0; i < 4; i++) {
      const s = odo - (isFront[i] ? 0 : wheelbase) + sideOf[i] * 0.4;
      const next = ROAD_WAVE_M * speedF * perlin1(s / ROAD_WAVE_LEN, 3.1 + i * 17.3);
      rv[i] = (next - r[i]) / dt;
      r[i] = next;
    }

    // Corner springs: u'' = K (r - u - target) + C (rv - v). Sub-stepped for stability.
    const n = Math.max(1, Math.ceil(dt * 400));
    const h = dt / n;
    const cMax = tune.travel;
    const cMin = -0.8 * tune.travel;
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < 4; i++) {
        acc[i] = K * (r[i] - u[i] - target[i]) + C * (rv[i] - v[i]);
        v[i] += acc[i] * h;
        u[i] += v[i] * h;
        // Bump stops: the compression c = r - u must stay inside the travel.
        const c = r[i] - u[i];
        if (c > cMax) {
          u[i] = r[i] - cMax;
          if (v[i] < rv[i]) v[i] = rv[i];
        } else if (c < cMin) {
          u[i] = r[i] - cMin;
          if (v[i] > rv[i]) v[i] = rv[i];
        }
      }
    }

    // Body pose from the four corners. Positive pitch = nose down, positive roll = right side down.
    const frontAvg = (u[0] + u[1]) / 2;
    const rearAvg = (u[2] + u[3]) / 2;
    const leftAvg = (u[0] + u[2]) / 2;
    const rightAvg = (u[1] + u[3]) / 2;
    // Impact shocks join the same chain, so the driver's neck damps them like any other body motion.
    telemetry.heave = (u[0] + u[1] + u[2] + u[3]) / 4 + input.shockY;
    telemetry.pitch = (rearAvg - frontAvg) / wheelbase + input.shockPitch;
    telemetry.roll = (leftAvg - rightAvg) / track + input.shockRoll;
    telemetry.upAcc = (acc[0] + acc[1] + acc[2] + acc[3]) / 4;
    telemetry.longG = longG;
    telemetry.latG = latG;

    // Structure-borne vibration: bypasses the corner springs, scaled by the class (hfGain).
    let kerb = 0;
    let slip = 0;
    for (const id of ids) {
      const wh = input.wheels[id];
      kerb = Math.max(kerb, smoothstep(Math.abs(wh.x), ROAD_HALF - 0.9, ROAD_HALF - 0.15));
      slip += wh.slip;
    }
    const scuff = clamp(slip / 4, 0, 1);
    const revF = smoothstep(input.rpm, 6150, 7000);
    const hf = tune.hfGain;
    telemetry.hfY = hf * (
      speedF * (0.0010 * perlin1(clock * 17, 11.3) + 0.0007 * perlin1(clock * 29, 52.1)) +
      kerb * speedF * 0.0028 * perlin1(clock * 31, 91.7) +
      Math.pow(scuff, 1.3) * 0.0018 * perlin1(clock * 33, 7.9) +
      revF * 0.0009 * perlin1(clock * 37, 33.3)
    );
    telemetry.hfPitch = hf * (
      speedF * 0.0004 * perlin1(clock * 19, 5.5) +
      scuff * 0.0004 * perlin1(clock * 31, 2.2) +
      revF * 0.0003 * perlin1(clock * 37, 33.3)
    );
    telemetry.hfRoll = hf * (
      kerb * speedF * 0.0006 * perlin1(clock * 21, 3.3) +
      scuff * 0.0004 * perlin1(clock * 29, 8.8)
    );
    telemetry.kerb = kerb;
    telemetry.scuff = scuff;
    return telemetry;
  }

  return { update, reset, telemetry };
}
