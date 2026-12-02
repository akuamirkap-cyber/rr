import type { DriftState } from '../../rc-drift/pigeon/drift-physics.js';
import type { CockpitSettings } from '../../../../catalog';
import { SPEEDO_KMH } from '../../../../game/chassis';
import { G_ACC, SUSPENSION_TUNE, perlin1, type ChassisTelemetry } from './chassisSuspension';

/**
 * Driver head ("neck") for the cockpit camera. Layer 2 of the two-stage suspension.
 *
 * Realistic, but calm. The body moves a lot, while the head moves the way a relaxed driver's head does:
 *  - Sustained motion is followed: G-force in corners, under braking and under throttle, and the slow lean and
 *    pitch of the body. Lock-to-Horizon sets how much of a sustained lean is held level (40% by default, so 60%
 *    is followed).
 *  - Quick wobble is mostly absorbed. Neck and posture isolate the head from fast bumps, and only a small,
 *    class-dependent share passes. Keeping the view still is the main defence against motion sickness.
 *  - Limits: head roll and pitch saturate softly, translation stays within a few centimetres, look-to-apex is
 *    rate-limited and smaller at high speed, and gear shifts are short smooth pulses.
 *  - Nothing is random per frame. Every channel is low-passed, spring-damped, or smooth noise.
 *
 * Intensity: `motionScale` (0..100%) scales every body-driven motion (neck, tilt, vibration, shift pulses).
 * Look-to-apex and dynamic FOV stay as they are.
 *
 * Sign convention (car space): +x = left, +y = up, +z = forward. Positive pitch looks up, positive roll tilts right.
 */

export type DriverCamMotion = {
  /** Head offset from the seat in car space, metres, relative to the chassis (cabin cameras). */
  headX: number;
  headY: number;
  headZ: number;
  /** Absolute vertical displacement of the head, metres (cameras mounted on the car body). */
  viewY: number;
  /** Neck rotation in radians: pitch (+ looks up), roll (+ tilts right), yaw (+ looks left, look-to-apex). */
  pitch: number;
  roll: number;
  yaw: number;
  /** Structure-borne vibration in radians. */
  shakePitch: number;
  shakeRoll: number;
  /** Speed zoom-out added to the vertical FOV in degrees (0 at standstill, 3..8 when moving). */
  fovBoost: number;
  /** Diagnostics: smoothed longitudinal and lateral G (+ accelerating, + left), kerb proximity 0..1. */
  gLong: number;
  gLat: number;
  kerb: number;
};

type Spring = { x: number; v: number };

const DEG = Math.PI / 180;
/** Yaw rate (rad/s) treated as a full-lock rotation for look-to-apex. */
const YAW_REF = 0.9;
/** G limit for the neck input. Comfort keeps the head well inside the physical peaks. */
const LIMIT_G = 1.2;
/** Low-pass rates (1/s). ACC: acceleration, about 1.6 Hz. TILT: separates sustained lean from wobble, about 1 Hz. */
const ACC_LP_RATE = 2 * Math.PI * 1.6;
const TILT_LP_RATE = 2 * Math.PI * 1.0;
/** Soft limits for the head: linear up to the knee, then saturating toward the maximum. */
const ROLL_KNEE = 2.5 * DEG;
const ROLL_MAX = 5 * DEG;
const PITCH_KNEE = 2 * DEG;
const PITCH_MAX = 4 * DEG;
/** Look-to-apex rotation speed limit (rad/s) and smoothing time (s). */
const APEX_RATE = 30 * DEG;
const APEX_SMOOTH = 0.4;
/** Gear-shift pulse duration (s). */
const SHIFT_TIME = 0.22;
/** Lowest allowed separation between body and head in the vertical (m). */
const Y_LIMIT = 0.08;

/** Smooth 1-D noise in about [-1, 1] for camera shake. Unlike Math.random, it does not flicker from frame to frame. */
export const smoothNoise = perlin1;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

const smoothstep = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential lerp. */
const expLerp = (cur: number, goal: number, rate: number, dt: number) =>
  cur + (goal - cur) * (1 - Math.exp(-rate * dt));

/** Linear up to `knee`, then saturating smoothly toward `max` (never a hard clip, so no visible snap). */
function kneeLimit(x: number, knee: number, max: number): number {
  const a = Math.abs(x);
  if (a <= knee) return x;
  const y = knee + (max - knee) * Math.tanh((a - knee) / (max - knee));
  return x < 0 ? -y : y;
}

/** Smooth 0..1 pulse, zero outside [0, SHIFT_TIME). Used for gear-shift pulses. */
const shiftPulse = (t: number) =>
  t >= 0 && t < SHIFT_TIME ? Math.sin((Math.PI * t) / SHIFT_TIME) ** 2 : 0;

const spring = (): Spring => ({ x: 0, v: 0 });

/** Second-order neck element: tracks `goal` with the given natural frequency and damping, sub-stepped for stability. */
function neckSpring(s: Spring, goal: number, hz: number, zeta: number, dt: number): number {
  const w = 2 * Math.PI * hz;
  const k = w * w;
  const c = 2 * zeta * w;
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-k * (s.x - goal) - c * s.v) * h;
    s.x += s.v * h;
  }
  return s.x;
}

/** Unity-style SmoothDamp for an angle, with a maximum rotation speed. */
function smoothDampAngle(s: Spring, goal: number, smoothTime: number, maxSpeed: number, dt: number): number {
  const st = Math.max(1e-4, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * st;
  const change = clamp(s.x - goal, -maxChange, maxChange);
  const target = s.x - change;
  const temp = (s.v + omega * change) * dt;
  s.v = (s.v - omega * temp) * e;
  let out = target + (change + temp) * e;
  if ((goal - s.x > 0) === (out > goal)) {
    out = goal;
    s.v = 0;
  }
  s.x = out;
  return out;
}

export function createDriverCamera() {
  const neckX = spring();
  const neckY = spring();
  const neckZ = spring();
  const headRoll = spring();
  const headPitch = spring();
  const apex = spring();
  const motion: DriverCamMotion = {
    headX: 0, headY: 0, headZ: 0, viewY: 0, pitch: 0, roll: 0, yaw: 0,
    shakePitch: 0, shakeRoll: 0, fovBoost: 0, gLong: 0, gLat: 0, kerb: 0,
  };

  let accLong = 0;
  let accLeft = 0;
  let tiltRoll = 0;
  let tiltPitch = 0;
  let heaveLow = 0;
  let fovBoost = 0;
  let prevVx = 0;
  let prevVz = 0;
  let prevX = 0;
  let prevZ = 0;
  let hasPrev = false;
  let prevGear: number | null = null;
  let shiftT = 1e9;
  let shiftSign = 0;
  let shiftCooldown = 0;

  function reset() {
    for (const s of [neckX, neckY, neckZ, headRoll, headPitch, apex]) {
      s.x = 0;
      s.v = 0;
    }
    accLong = 0;
    accLeft = 0;
    tiltRoll = 0;
    tiltPitch = 0;
    heaveLow = 0;
    fovBoost = 0;
    hasPrev = false;
    prevGear = null;
    shiftT = 1e9;
    shiftSign = 0;
    shiftCooldown = 0;
  }

  return {
    reset,

    update(
      dt0: number,
      S: DriftState,
      cfg: Pick<CockpitSettings, 'gForce' | 'lookToApex' | 'surfaceShake' | 'lockToHorizon' | 'motionScale'>,
      chassis: ChassisTelemetry,
    ): DriverCamMotion {
      const dt = clamp(dt0, 1 / 240, 1 / 20);
      const tune = SUSPENSION_TUNE[chassis.cls];
      const k = clamp(cfg.motionScale / 100, 0, 1); // camera motion intensity (comfort control)
      const gain = clamp(cfg.gForce / 100, 0, 1) * k; // head inertia
      const comp = clamp(cfg.lockToHorizon / 100, 0, 1); // horizon lock: share of a sustained lean the head keeps level
      const f = tune.headFollowFast; // share of quick wobble that reaches the head
      const apexStrength = clamp(cfg.lookToApex / 100, 0, 1);
      const hfScale = clamp(cfg.surfaceShake / 60, 0, 2) * k; // structure-borne vibration
      const kmh = S.speed * SPEEDO_KMH;
      const limit = LIMIT_G * G_ACC;

      // 1. Body acceleration from the frame-to-frame velocity change, (v_now - v_prev) / dt, then low-passed
      const jumped = !hasPrev || Math.hypot(S.x - prevX, S.z - prevZ) > 25; // restart or teleport guard
      if (jumped) {
        prevVx = S.vx;
        prevVz = S.vz;
        hasPrev = true;
        accLong = 0;
        accLeft = 0;
        tiltRoll = chassis.roll;
        tiltPitch = chassis.pitch;
        heaveLow = chassis.heave;
      }
      const ax = (S.vx - prevVx) / dt;
      const az = (S.vz - prevVz) / dt;
      prevVx = S.vx;
      prevVz = S.vz;
      prevX = S.x;
      prevZ = S.z;
      const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); // car forward in world space
      const lx = Math.cos(S.yaw), lz = -Math.sin(S.yaw); // car left in world space
      accLong = expLerp(accLong, clamp(ax * fx + az * fz, -limit, limit), ACC_LP_RATE, dt);
      accLeft = expLerp(accLeft, clamp(ax * lx + az * lz, -limit, limit), ACC_LP_RATE, dt);

      // 2. Gear shifts: a short smooth pulse on the neck. Upshift: head back and up. Downshift: forward and down.
      const gear = S.gear === 'R' ? -1 : Number(S.gear) || 0;
      shiftCooldown -= dt;
      if (prevGear !== null && gear > 0 && prevGear > 0 && gear !== prevGear && shiftCooldown <= 0) {
        shiftSign = gear > prevGear ? 1 : -1;
        shiftT = 0;
        shiftCooldown = 0.25;
      }
      if (gear > 0) prevGear = gear;
      shiftT += dt;
      const env = shiftPulse(shiftT) * (shiftSign > 0 ? 1 : 0.8);
      const shiftZ = -shiftSign * tune.shiftM * k * env;
      const shiftPitch = shiftSign * tune.shiftRad * k * env;

      // 3. Translation. Sustained G pushes the head (inertia). Vertically, the head keeps the slow part of the heave
      //    and only the share `f` of the quick part, so bumps are absorbed while the view still follows the car's pace.
      heaveLow = expLerp(heaveLow, chassis.heave, TILT_LP_RATE, dt);
      const heaveFast = chassis.heave - heaveLow;
      const goalX = clamp(-gain * tune.neckM.lat * (accLeft / G_ACC), -0.03, 0.03);
      const goalZ = clamp(-gain * tune.neckM.long * (accLong / G_ACC) + shiftZ, -0.04, 0.04);
      const goalY = clamp(-k * (1 - f) * heaveFast, -Y_LIMIT, Y_LIMIT);
      neckSpring(neckX, goalX, tune.neckHz, tune.neckZeta, dt);
      neckSpring(neckZ, goalZ, tune.neckHz, tune.neckZeta, dt);
      neckSpring(neckY, goalY, tune.neckHz, tune.neckZeta, dt);

      // 4. Rotation. The slow lean is partly followed (horizon lock), the quick wobble only by the share `f`.
      tiltRoll = expLerp(tiltRoll, chassis.roll, TILT_LP_RATE, dt);
      tiltPitch = expLerp(tiltPitch, chassis.pitch, TILT_LP_RATE, dt);
      const rollWant = (1 - comp) * tiltRoll + f * (chassis.roll - tiltRoll);
      const pitchWant = (1 - comp) * tiltPitch + f * (chassis.pitch - tiltPitch);
      const rollGoal = kneeLimit(rollWant, ROLL_KNEE, ROLL_MAX) * k;
      const pitchGoal = -kneeLimit(pitchWant, PITCH_KNEE, PITCH_MAX) * k + shiftPitch; // nose down -> look down
      neckSpring(headRoll, rollGoal, tune.neckRotHz, tune.neckRotZeta, dt);
      neckSpring(headPitch, pitchGoal, tune.neckRotHz, tune.neckRotZeta, dt);

      // 5. Look-to-apex: 5°..15° into the bend (less at high speed, the apex is further ahead).
      // Steering angle 60%, yaw rate 40%. Smoothed and rate-limited, so jerky steering never whips the view.
      const steerN = clamp(S.steer, -1, 1);
      const yawN = clamp(S.yawRate / YAW_REF, -1, 1);
      const c = clamp(0.6 * steerN + 0.4 * yawN, -1, 1);
      const mag = Math.abs(c);
      const maxDeg = 15 - 7 * smoothstep(kmh, 70, 200);
      const active = smoothstep(mag, 0.04, 0.18) * smoothstep(kmh, 4, 22);
      const apexGoal = Math.sign(c) * (5 + (maxDeg - 5) * mag) * active * apexStrength * DEG;
      smoothDampAngle(apex, apexGoal, APEX_SMOOTH, APEX_RATE, dt);

      // 6. Dynamic FOV: soft zoom-out, +3° at 40 km/h rising to +8° at 250 km/h, with a slow time constant.
      const fovGoal = 3 * smoothstep(kmh, 0, 40) + 5 * smoothstep(kmh, 40, 250);
      fovBoost = expLerp(fovBoost, fovGoal, 1.3, dt);

      // 7. Output: neck pose plus structure-borne vibration. The absolute height adds the chassis heave back in.
      motion.headX = neckX.x;
      // The cabin rides the full chassis heave. The share the head should not follow, (1 - k), is cancelled
      // here directly, with no spring lag, so motion intensity 0 gives a perfectly still head.
      motion.headY = neckY.x - (1 - k) * chassis.heave + chassis.hfY * hfScale;
      motion.headZ = neckZ.x;
      motion.viewY = k * chassis.heave + neckY.x + chassis.hfY * hfScale;
      motion.pitch = headPitch.x;
      motion.roll = headRoll.x;
      motion.shakePitch = chassis.hfPitch * hfScale;
      motion.shakeRoll = chassis.hfRoll * hfScale;
      motion.yaw = apex.x;
      motion.fovBoost = fovBoost;
      motion.gLong = accLong / G_ACC;
      motion.gLat = accLeft / G_ACC;
      motion.kerb = chassis.kerb;
      return motion;
    },
  };
}
