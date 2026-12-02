import * as THREE from 'three';
import { laneX, ONCOMING_LANES, PLAYER_LANES, ROAD_HALF } from './city';
import { acquireCivilianFleet, trafficBody, type CivilianCar, type CivilianFleet } from './trafficModel';

/** Half extents of the civilian car body used for OBB collision (metres). */
export const CAR_HALF_W = 1.9 / 2;
export const CAR_HALF_L = 1.77;

export type Body = { x: number; z: number; yaw: number; halfWidth?:number;halfLength?:number;mass?:number };
const spanX=(b:Body)=>Math.abs(Math.cos(b.yaw))*(b.halfWidth??CAR_HALF_W)+Math.abs(Math.sin(b.yaw))*(b.halfLength??CAR_HALF_L);
const spanZ=(b:Body)=>Math.abs(Math.sin(b.yaw))*(b.halfWidth??CAR_HALF_W)+Math.abs(Math.cos(b.yaw))*(b.halfLength??CAR_HALF_L);

/** Existing traffic mix; paint is applied only to the GLB's body finish. */
const PALETTES: Record<'black' | 'blue' | 'green', { ink: number; dim: number }> = {
  black: { ink: 0x282931, dim: 0x4d4f55 },
  blue: { ink: 0x1c56b2, dim: 0x4574bc },
  green: { ink: 0x176d46, dim: 0x4c9670 },
};
type Livery = { name: string; theme: keyof typeof PALETTES; ink?: number; dim?: number; weight: number };
const LIVERIES: Livery[] = [
  { name: 'NYC Taxi', theme: 'green', ink: 0xf4b41a, dim: 0xf9c94a, weight: 3.2 },
  { name: 'Silver', theme: 'black', ink: 0xb8bcc4, dim: 0xd3d6dc, weight: 1.4 },
  { name: 'White', theme: 'black', ink: 0xe9eaec, dim: 0xf4f4f6, weight: 1.4 },
  { name: 'Black', theme: 'black', weight: 1.3 },
  { name: 'Navy', theme: 'blue', ink: 0x1b2f5a, dim: 0x2d4677, weight: 1 },
  { name: 'Burgundy', theme: 'blue', ink: 0x6e1a28, dim: 0x8c2a3a, weight: 0.8 },
  { name: 'Graphite', theme: 'green', ink: 0x3a3d42, dim: 0x5a5e66, weight: 1 },
  { name: 'Forest', theme: 'green', weight: 0.5 },
  { name: 'Ocean', theme: 'blue', weight: 0.6 },
];

function pickLivery(rng: () => number) {
  const total = LIVERIES.reduce((s, l) => s + l.weight, 0);
  let r = rng() * total;
  for (const l of LIVERIES) { r -= l.weight; if (r <= 0) return l; }
  return LIVERIES[0];
}

// ---------- 2D OBB (SAT) ----------
const axes: THREE.Vector2[] = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];
function project(b: Body, hw: number, hl: number, axis: THREE.Vector2) {
  const c = b.x * axis.x + b.z * axis.y;
  const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw); // forward
  const rx = fz, rz = -fx;                            // right
  const r = Math.abs((rx * axis.x + rz * axis.y) * hw) + Math.abs((fx * axis.x + fz * axis.y) * hl);
  return [c - r, c + r];
}
export type Contact = { nx: number; nz: number; depth: number } | null;
/** Returns the minimum translation vector pushing `a` out of `b` (normal points from b to a). */
export function obbContact(a: Body, b: Body, hw = CAR_HALF_W, hl = CAR_HALF_L): Contact {
  axes[0].set(Math.cos(a.yaw), -Math.sin(a.yaw));
  axes[1].set(Math.sin(a.yaw), Math.cos(a.yaw));
  axes[2].set(Math.cos(b.yaw), -Math.sin(b.yaw));
  axes[3].set(Math.sin(b.yaw), Math.cos(b.yaw));
  let best = Infinity, bx = 0, bz = 0;
  for (const ax of axes) {
    const [a0, a1] = project(a, a.halfWidth??hw, a.halfLength??hl, ax);
    const [b0, b1] = project(b, b.halfWidth??hw, b.halfLength??hl, ax);
    const overlap = Math.min(a1 - b0, b1 - a0);
    if (overlap <= 0) return null;
    if (overlap < best) {
      best = overlap;
      const sign = (a.x * ax.x + a.z * ax.y) - (b.x * ax.x + b.z * ax.y) >= 0 ? 1 : -1;
      bx = ax.x * sign; bz = ax.y * sign;
    }
  }
  return { nx: bx, nz: bz, depth: best };
}

export type TrafficCar = {
  halfWidth:number;halfLength:number;mass:number;previousClearance:number;minSideGap:number;
  car: CivilianCar;
  livery: string;
  lane: number;
  targetLane: number;
  dir: 1 | -1;
  x: number; z: number; yaw: number;
  v: number;           // speed magnitude (m/s)
  cruise: number;
  laneTimer: number;
  braking: boolean;
  passed: boolean;
  hitCooldown: number;
  spin: number;        // yaw kick after a hit
  pitch: number; pitchVel: number;
  roll: number; rollVel: number;
  hopY: number; hopVel: number;
};

export type TrafficEvent =
  | { type: 'nearMiss'; closeness: number; oncoming: boolean; x: number; z: number }
  | { type: 'overtake' }
  | { type: 'crash'; impact: number; nx: number; nz: number; oncoming: boolean; headOn: boolean; /** contact offset along the player's heading (+ = ahead of centre) */ ahead: number; /** tangential (side-swipe) closing speed in m/s */ tangent: number };

export type PlayerBody = Body & { vx: number; vz: number; speed: number };

export type Traffic = {
  group: THREE.Group;
  cars: TrafficCar[];
  update(dt: number, player: PlayerBody, playerYawRate: number, active: boolean): TrafficEvent[];
  density(level: number): void;
  reset(playerZ: number): void;
  setHeadlights(on: boolean): void;
  dispose(): void;
};

const SPAWN_MIN = 195, SPAWN_MAX = 500;
const SAME_LANE_GAP = 34;
const MANEUVER_GAP = 25;

export async function createTraffic(scene: THREE.Scene, count: number, onProgress?: (done: number, total: number) => void, prepared?: CivilianFleet): Promise<Traffic> {
  const fleet = prepared ?? await acquireCivilianFleet();
  const group = new THREE.Group();
  group.name = 'NYC traffic';
  scene.add(group);
  let seed = 4242;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const cars: TrafficCar[] = [];
  for (let i = 0; i < count; i++) {
    const livery = pickLivery(rng);
    const car = fleet.create(trafficBody(livery.name,i),livery.ink ?? PALETTES[livery.theme].ink);
    car.rotation.order = 'YXZ';
    car.name = `Traffic ${livery.name} ${i + 1}`;
    group.add(car);
    cars.push({ car, halfWidth:car.userData.width*.5,halfLength:car.userData.length*.5,mass:car.userData.mass,previousClearance:Infinity,minSideGap:Infinity,livery: livery.name, lane: 0, targetLane: 0, dir: 1, x: 0, z: 0, yaw: 0, v: 0, cruise: 0, laneTimer: 0, braking: false, passed: false, hitCooldown: 0, spin: 0, pitch: 0, pitchVel: 0, roll: 0, rollVel: 0, hopY: 0, hopVel: 0 });
    onProgress?.(i + 1, count);
    // Yield briefly so the loading screen can paint between procedural builds.
    if (i % 6 === 5) await new Promise(r => setTimeout(r, 0));
  }

  let densityLevel = 1;
  let activeCount = count;
  let playerSpeed = 0; // m/s, lets spawn distance & lane-change etiquette scale with NOS speeds

  function laneFree(lane: number, z: number, gap: number, except?: TrafficCar) {
    for (const c of cars) {
      if (c === except || !c.car.visible) continue;
      if ((c.lane === lane || c.targetLane === lane) && Math.abs(c.z - z) < gap + c.halfLength + (except?.halfLength ?? 2.4)) return false;
    }
    return true;
  }
  function hasOpenEscapeLane(lanes: readonly number[], targetLane: number, z: number, halfLength: number, except?: TrafficCar) {
    let blocked = 0;
    for (const l of lanes) {
      if (l === targetLane) { blocked++; continue; }
      for (const o of cars) {
        if (o === except || !o.car.visible) continue;
        if ((o.lane === l || o.targetLane === l) && Math.abs(o.z - z) < MANEUVER_GAP + halfLength + o.halfLength) {
          blocked++;
          break;
        }
      }
    }
    return blocked < lanes.length;
  }
  function cruiseSpeedFor(c: TrafficCar, lane: number, oncoming: boolean) {
    const lanes = oncoming ? ONCOMING_LANES : PLAYER_LANES;
    const tier = Math.max(0, lanes.indexOf(lane)); // 0 = outer, 1 = middle, 2 = fast inner (or reverse for oncoming)
    const speedTier = oncoming ? (lanes.length - 1 - tier) : tier;
    let speed = oncoming
      ? 31 + speedTier * 4.5 + rng() * 7.5
      : 29 + speedTier * 5 + rng() * 7;
    if (c.halfLength > 3) speed *= c.halfLength > 5 ? 0.8 : 0.9;
    return speed;
  }
  function spawn(c: TrafficCar, playerZ: number, far = false) {
    const oncoming = rng() < 0.34;
    const lanes = oncoming ? ONCOMING_LANES : PLAYER_LANES;
    const lead = Math.min(340, playerSpeed * 1.85);
    let z = playerZ + SPAWN_MIN + lead + rng() * (SPAWN_MAX - SPAWN_MIN) + (far ? 120 : 0);
    const heavy = c.halfLength > 4.5;
    const preferred = heavy ? (oncoming ? [lanes[1], lanes[2]] : [lanes[0], lanes[1]]) : lanes;
    let lane = preferred[Math.floor(rng() * preferred.length)];
    for (let tries = 0; tries < 28; tries++) {
      const pool = tries < 14 ? preferred : lanes;
      const start = Math.floor(rng() * pool.length);
      let found = false;
      for (let k = 0; k < pool.length; k++) {
        const candidate = pool[(start + k) % pool.length];
        if (laneFree(candidate, z, SAME_LANE_GAP, c) && hasOpenEscapeLane(lanes, candidate, z, c.halfLength, c)) {
          lane = candidate;
          found = true;
          break;
        }
      }
      if (found) break;
      z += 32 + rng() * 28;
    }
    c.dir = oncoming ? -1 : 1;
    c.lane = c.targetLane = lane;
    c.z = z;
    c.x = laneX(lane);
    c.cruise = cruiseSpeedFor(c, lane, oncoming);
    c.v = c.cruise;
    c.yaw = oncoming ? Math.PI : 0;
    c.laneTimer = 4 + rng() * 9;
    c.passed = false;
    c.previousClearance=Infinity;c.minSideGap=Infinity;
    c.braking = false;
    c.hitCooldown = 0;
    c.spin = 0;
    c.pitch = c.pitchVel = c.roll = c.rollVel = c.hopY = c.hopVel = 0;
    c.car.visible = true;
  }

  function reset(playerZ: number) {
    for (const c of cars) {
      c.z = -99999;
      c.car.visible = false;
    }
    const seeded = new Set<number>();
    // Seed the first city block with clean staggered gaps so there is always a wide lane to weave into.
    const initial: [number, number, number][] = [[0, 2, 32], [1, 0, 54], [3, 1, 108], [4, 3, 118], [6, 4, 178], [8, 2, 198]];
    for (const [index, lane, z] of initial) {
      const c = cars[index];
      if (!c) continue;
      seeded.add(index);
      const oncoming = lane >= 3;
      c.dir = oncoming ? -1 : 1;
      c.lane = c.targetLane = lane;
      c.yaw = oncoming ? Math.PI : 0;
      c.x = laneX(lane);
      c.z = playerZ + z;
      c.cruise = cruiseSpeedFor(c, lane, oncoming);
      c.v = c.cruise;
      c.laneTimer = 5 + rng() * 8;
      c.passed = false;
      c.previousClearance = Infinity;
      c.minSideGap = Infinity;
      c.braking = false;
      c.hitCooldown = 0;
      c.spin = 0;
      c.pitch = c.pitchVel = c.roll = c.rollVel = c.hopY = c.hopVel = 0;
      c.car.visible = index < activeCount;
    }
    cars.forEach((c, i) => {
      if (seeded.has(i)) return;
      spawn(c, playerZ + 40 + i * 18, false);
      c.z = Math.max(c.z, playerZ + 225 + i * 14);
      c.car.visible = i < activeCount;
    });
  }
  reset(0);

  const events: TrafficEvent[] = [];
  const tmpPlayer: Body = { x: 0, z: 0, yaw: 0 };

  function update(dt: number, player: PlayerBody, _playerYawRate: number, active: boolean) {
    events.length = 0;
    playerSpeed = player.vz;
    Object.assign(tmpPlayer,player);

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (i >= activeCount) { c.car.visible = false; continue; }
      c.car.visible = true;

      // ---- recycle ----
      const rel = c.z - player.z;
      if ((c.dir === 1 && rel < -70) || (c.dir === -1 && rel < -30) || rel > SPAWN_MAX + 260) spawn(c, player.z);

      if (active) {
        // ---- AI: follow leader in lane, anti-wall gap maintenance, smart lane changes ----
        let desired = c.cruise;
        c.braking = false;
        for (const o of cars) {
          if (o === c || o.dir !== c.dir || !o.car.visible) continue;
          const sameLane = o.lane === c.lane || o.targetLane === c.lane || o.targetLane === c.targetLane;
          const ahead = (o.z - c.z) * c.dir;
          const room = 18 + c.halfLength + o.halfLength + c.v * 0.28;
          if (sameLane && ahead > 0 && ahead < room) {
            const gapSpeed = Math.max(0, o.v - (room - ahead) * 0.55);
            if (gapSpeed < desired) { desired = gapSpeed; c.braking = o.v < c.v - 1.5; }
          }
        }
        // Prevent 3-wide rolling roadblocks: if the other 2 lanes are occupied at this Z, hold back smoothly.
        const lanes = c.dir === 1 ? PLAYER_LANES : ONCOMING_LANES;
        let otherBlocked = 0;
        let pairZSum = 0;
        let pairMinV = Infinity;
        for (const l of lanes) {
          if (l === c.lane || l === c.targetLane) continue;
          for (const o of cars) {
            if (o === c || o.dir !== c.dir || !o.car.visible) continue;
            if ((o.lane === l || o.targetLane === l) && Math.abs(o.z - c.z) < MANEUVER_GAP + c.halfLength + o.halfLength) {
              otherBlocked++;
              pairZSum += o.z;
              if (o.v < pairMinV) pairMinV = o.v;
              break;
            }
          }
        }
        if (otherBlocked >= lanes.length - 1) {
          const pairAvgZ = pairZSum / otherBlocked;
          if ((c.z - pairAvgZ) * c.dir <= 6) {
            const yieldSpeed = Math.max(16, pairMinV - 6.5);
            if (yieldSpeed < desired) {
              desired = yieldSpeed;
              if (c.v > yieldSpeed + 2) c.braking = true;
            }
          }
        }
        // React to the player sitting in front (brake lights, no ghosting)
        const relP = (player.z - c.z) * c.dir;
        if (relP > 0 && relP < 12+c.halfLength+spanZ(player) && Math.abs(player.x - c.x) < c.halfWidth+spanX(player)+.2) {
          const pSpeed = player.vz * c.dir;
          if (pSpeed < desired) { desired = Math.max(0, pSpeed - 1); c.braking = true; }
        }
        c.v += THREE.MathUtils.clamp(desired - c.v, -11 * dt, 5.5 * dt);
        if (c.v < 0) c.v = 0;

        c.laneTimer -= dt;
        const stuckBehindSlow = desired < c.cruise - 4.5 && !c.braking;
        if (c.halfLength < 4.8 && c.lane === c.targetLane && (c.laneTimer <= 0 || stuckBehindSlow)) {
          c.laneTimer = stuckBehindSlow ? 1.8 + rng() * 2.5 : 4.5 + rng() * 9;
          const idx = lanes.indexOf(c.lane);
          const options = [lanes[idx - 1], lanes[idx + 1]].filter(l => l !== undefined) as number[];
          const next = options[Math.floor(rng() * options.length)];
          // Never cut across the player's nose and never close the last open maneuver lane.
          const bubble = 20 + (c.dir === 1 ? Math.max(0, player.vz - c.v) : player.vz + c.v) * 0.95;
          if (
            next !== undefined &&
            laneFree(next, c.z, SAME_LANE_GAP, c) &&
            hasOpenEscapeLane(lanes, next, c.z, c.halfLength, c) &&
            Math.abs(c.z - player.z) > bubble
          ) {
            c.targetLane = next;
          }
        }
        const tx = laneX(c.targetLane);
        const dx = tx - c.x;
        const lateral = THREE.MathUtils.clamp(dx * 1.8, -2.8, 2.8) * (c.v > 1 ? 1 : 0);
        c.x += lateral * dt;
        if (Math.abs(dx) < 0.08) { c.lane = c.targetLane; c.x = tx; }
        c.z += c.v * c.dir * dt;
        const heading = c.dir === 1 ? 0 : Math.PI;
        const steerYaw = Math.atan2(lateral * c.dir, Math.max(c.v, 3));
        c.spin *= Math.exp(-dt * 2.2);
        c.yaw = heading + steerYaw * 0.9 + c.spin;
        c.hitCooldown = Math.max(0, c.hitCooldown - dt);

        // ---- near miss / overtake bookkeeping ----
        const relNow = c.z - player.z;
        const combined=spanZ(c)+spanZ(player),clearance=relNow+combined;
        if(Math.abs(relNow)<=combined+Math.abs(player.vz-c.v*c.dir)*dt)c.minSideGap=Math.min(c.minSideGap,Math.abs(c.x-player.x)-spanX(c)-spanX(player));
        if (!c.passed && clearance < 0 && c.previousClearance >= 0) {
          c.passed = true;
          const gap=c.minSideGap;
          if (c.hitCooldown <= 0 && gap>=0 && gap < 1.15 && player.speed > 18) {
            events.push({ type: 'nearMiss', closeness: THREE.MathUtils.clamp(1 - gap / 1.15, 0, 1), oncoming: c.dir === -1, x: c.x, z: c.z });
          } else if (c.dir === 1 && c.hitCooldown <= 0) {
            events.push({ type: 'overtake' });
          }
        }
        c.previousClearance=clearance;
      }

      // Contact impulses use the mass and footprint of each actual GLB.
      const contact = obbContact(tmpPlayer, c);
      if (contact) {
        // Split the de-penetration (player is pushed a bit further than the NPC so the world feels solid)
        const weight=c.mass/(c.mass+(player.mass??1220));
        player.x += contact.nx * contact.depth * weight;
        player.z += contact.nz * contact.depth * weight;
        c.x -= contact.nx * contact.depth * (1-weight);
        c.z -= contact.nz * contact.depth * (1-weight);
        c.x = THREE.MathUtils.clamp(c.x, -ROAD_HALF + spanX(c), ROAD_HALF - spanX(c));
        tmpPlayer.x = player.x; tmpPlayer.z = player.z;
        const nx = contact.nx, nz = contact.nz;
        const tx = -nz, tz = nx; // contact tangent
        const relVx = player.vx, relVz = player.vz - c.v * c.dir;
        const vn = relVx * nx + relVz * nz;
        const vt = relVx * tx + relVz * tz;
        if (vn < 0) {
          const headOn = c.dir === -1 && Math.abs(nz) > 0.7;
          const e = headOn ? 0.28 : 0.16; // frontal hits rebound harder, sideswipes smear along the body
           const j = -(1 + e) * vn * c.mass/(c.mass+(player.mass??1220));
          const jt = THREE.MathUtils.clamp(-vt * 0.38, -(Math.abs(j) * 0.9 + 0.9), Math.abs(j) * 0.9 + 0.9); // friction along the flank
          player.vx += nx * j + tx * jt;
          player.vz += nz * j + tz * jt;
          // NPC reacts on its axis of travel plus a lateral kick, so the car gets shoved across the lane
          const massRatio = THREE.MathUtils.clamp((player.mass ?? 1220) / c.mass, 0.14, 1.35);
          c.v = THREE.MathUtils.clamp(c.v - (nz * j + tz * jt) * c.dir * (player.mass??1220)/c.mass, 0, 56);
          c.x -= THREE.MathUtils.clamp(nx * (Math.abs(j) * 0.055 + Math.abs(jt) * 0.045), -1.25, 1.25)*(1-weight);
          c.spin += THREE.MathUtils.clamp((-nx * j * 0.020 * c.dir - tz * jt * 0.010) * Math.min(1.15, 0.4 + massRatio * 0.75), -0.68, 0.68);
          c.v *= 1 - Math.min(0.18, Math.abs(jt) * 0.008); // scrubbing sideways bleeds speed
          const sev = THREE.MathUtils.clamp((-vn - 1.5) / 22, 0.14, 1.45) * massRatio;
          const cFwd = Math.sin(c.yaw), cFz = Math.cos(c.yaw);
          const cRx = Math.cos(c.yaw), cRz = -Math.sin(c.yaw);
          const hitFront = nx * cFwd + nz * cFz;
          const hitRight = nx * cRx + nz * cRz;
          // Hit from rear: tail squats/kicks; hit head-on: nose lifts realistically while staying grounded
          c.pitchVel = THREE.MathUtils.clamp(c.pitchVel - hitFront * (1.05 + 1.25 * sev), -2.2, 2.2);
          c.rollVel = THREE.MathUtils.clamp(c.rollVel + hitRight * (1.25 + 1.55 * sev), -2.4, 2.4);
          c.hopVel = THREE.MathUtils.clamp(c.hopVel + (0.25 + 0.75 * sev), -0.8, 1.2);
          c.hitCooldown = 1.2;
          c.passed = true;
          const ahead = (c.x - player.x) * Math.sin(player.yaw) + (c.z - player.z) * Math.cos(player.yaw);
          events.push({ type: 'crash', impact: -vn, nx, nz, oncoming: c.dir === -1, headOn, ahead, tangent: Math.abs(vt) });
        }
      }

      // ---- NPC suspension spring-damper integration ----
      if (active && dt > 0) {
        if (c.pitch !== 0 || c.pitchVel !== 0) {
          c.pitchVel += (-135 * c.pitch - 13.5 * c.pitchVel) * dt;
          c.pitch = THREE.MathUtils.clamp(c.pitch + c.pitchVel * dt, -0.12, 0.12);
          if (Math.abs(c.pitch) < 1e-4 && Math.abs(c.pitchVel) < 1e-3) { c.pitch = 0; c.pitchVel = 0; }
        }
        if (c.roll !== 0 || c.rollVel !== 0) {
          c.rollVel += (-140 * c.roll - 14 * c.rollVel) * dt;
          c.roll = THREE.MathUtils.clamp(c.roll + c.rollVel * dt, -0.13, 0.13);
          if (Math.abs(c.roll) < 1e-4 && Math.abs(c.rollVel) < 1e-3) { c.roll = 0; c.rollVel = 0; }
        }
        if (c.hopY !== 0 || c.hopVel !== 0) {
          if (c.hopY > 0.001) {
            c.hopVel -= 32 * dt;
            c.hopY = THREE.MathUtils.clamp(c.hopY + c.hopVel * dt, 0, 0.07);
            if (c.hopY <= 0) {
              const slam = Math.abs(c.hopVel);
              c.hopY = 0;
              c.hopVel = -slam * 0.42;
            }
          } else {
            c.hopVel += (-260 * c.hopY - 22 * c.hopVel) * dt;
            c.hopY = THREE.MathUtils.clamp(c.hopY + c.hopVel * dt, -0.05, 0.07);
            if (Math.abs(c.hopY) < 4e-4 && Math.abs(c.hopVel) < 4e-3) { c.hopY = 0; c.hopVel = 0; }
          }
        }
      }

      // ---- present ----
      c.car.position.set(c.x, 0, c.z);
      c.car.rotation.y = c.yaw;
      c.car.userData.tick(dt, {
        speed: active ? c.v : 0,
        steer: THREE.MathUtils.clamp((laneX(c.targetLane) - c.x) * 0.6, -1, 1),
        serviceBrake: c.braking || c.hitCooldown > 0.35,
        distance: Math.hypot(c.x-player.x,c.z-player.z),
        pitch: c.pitch,
        roll: c.roll,
        hop: c.hopY,
      });
    }
    return events;
  }

  return {
    group,
    cars,
    update,
    density(level) {
      densityLevel = level;
      activeCount = Math.round(THREE.MathUtils.clamp(count * (0.62 + densityLevel * 0.13), 6, count));
    },
    reset,
    setHeadlights(on) { for (const c of cars) c.car.userData.setHeadlights(on); },
    dispose() {
      scene.remove(group);
      group.clear();if(!prepared)fleet.release();
    },
  };
}

/* ================= Intersection (cross-street) traffic =================
 * Cars crossing the avenue use the same licensed GLB library as avenue traffic.
 * They wait at the far curb while the player barrels through (they yield), then
 * stream across — so the intersections finally live.
 */
export const CROSS_SPACING = 240;
export const CROSS_OFFSET = 210;
/** World z of the k-th intersection (every 4th 60 m chunk is a cross street). */
export function crossingZ(k: number) { return CROSS_OFFSET + CROSS_SPACING * k; }

export type CrossCar = {
  halfWidth:number;halfLength:number;mass:number;
  car: CivilianCar;
  k: number;
  dir: 1 | -1;
  x: number; z: number; yaw: number;
  v: number; cruise: number;
  hold: boolean; // true while yielding to the player
  pitch: number; pitchVel: number;
  roll: number; rollVel: number;
  hopY: number; hopVel: number;
};
export type CrossTraffic = {
  group: THREE.Group;
  cars: CrossCar[];
  update(dt: number, player: PlayerBody, active: boolean): TrafficEvent[];
  reset(playerZ: number): void;
  setHeadlights(on: boolean): void;
  dispose(): void;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export async function createCrossTraffic(scene: THREE.Scene, count: number, onProgress?: (done: number, total: number) => void, prepared?: CivilianFleet): Promise<CrossTraffic> {
  const fleet = prepared ?? await acquireCivilianFleet();
  const group = new THREE.Group();
  group.name = 'NYC intersection traffic';
  scene.add(group);
  let seed = 99173;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const cars: CrossCar[] = [];
  for (let i = 0; i < count; i++) {
    const livery = pickLivery(rng);
    const car = fleet.create(trafficBody(livery.name,i+3),livery.ink ?? PALETTES[livery.theme].ink);
    car.rotation.order = 'YXZ';
    car.name = `Cross traffic ${livery.name} ${i + 1}`;
    group.add(car);
    cars.push({ car,halfWidth:car.userData.width*.5,halfLength:car.userData.length*.5,mass:car.userData.mass, k: i, dir: 1, x: 0, z: 0, yaw: 0, v: 0, cruise: 11 + rng() * 4, hold: true, pitch: 0, pitchVel: 0, roll: 0, rollVel: 0, hopY: 0, hopVel: 0 });
    onProgress?.(i + 1, count);
    if (i % 6 === 5) await new Promise(r => setTimeout(r, 0));
  }

  let farK = count;
  function respawn(c: CrossCar) {
    const side = rng() < 0.5 ? -1 : 1;
    c.dir = side > 0 ? -1 : 1;
    c.x = side * (ROAD_HALF + 42 + rng() * 48);
    c.z = crossingZ(c.k);
    c.yaw = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    c.v = 0;
    c.cruise = 12 + rng() * 4;
    c.hold = true;
    c.pitch = c.pitchVel = c.roll = c.rollVel = c.hopY = c.hopVel = 0;
  }

  function reset(playerZ: number) {
    const startK = Math.ceil((playerZ - 120) / CROSS_SPACING);
    cars.forEach((c, i) => { c.k = startK + i; respawn(c); });
    farK = startK + count + 1;
  }
  reset(0);

  const events: TrafficEvent[] = [];
  const body: Body = { x: 0, z: 0, yaw: 0 };

  function update(dt: number, player: PlayerBody, active: boolean): TrafficEvent[] {
    events.length = 0;
    Object.assign(body,player);
    for (const c of cars) {
      let z = crossingZ(c.k);
      // Fell behind the player: beam it onto a fresh intersection ahead
      if (z < player.z - 90) { c.k = farK++; respawn(c); z = c.z; }
      c.z = z;
      c.yaw = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2;

      const outside = Math.abs(c.x) > ROAD_HALF + c.halfLength + .25;
      // Time-based yield: only hold back if the player will reach the junction before this car can clear its half.
      const tPlayer = (z - player.z) / Math.max(player.vz, 1);
      const need = Math.max(0, (Math.abs(c.x-player.x) + c.halfLength + spanX(player)) / Math.max(c.cruise, 6));
      const threat = outside && player.vz > 6 && tPlayer > -0.4 && tPlayer < need + 0.5;
      if (active && threat) {
        c.v = Math.max(0, c.v - 26 * dt);
        c.hold = true;               // yield at the curb: brake lights on
      } else {
        c.v = Math.min(c.cruise, c.v + 8.5 * dt);
        c.hold = false;
      }
      if (active) c.x += c.dir * c.v * dt;
      // Crossed the whole block: move to the next crossing ahead
      if (Math.abs(c.x) > ROAD_HALF + 88) { c.k = farK++; respawn(c); }

      // Collision with the player (same two-body impulse model)
      const contact = obbContact(body, c);
      if (contact) {
        player.x += contact.nx * contact.depth * 0.62;
        player.z += contact.nz * contact.depth * 0.62;
        body.x = player.x; body.z = player.z;
        c.x = clamp(c.x - contact.nx * contact.depth * 0.38, -ROAD_HALF - 86, ROAD_HALF + 86);
        const nx = contact.nx, nz = contact.nz;
        const tx = -nz, tz = nx;
        const relVx = player.vx - c.dir * c.v, relVz = player.vz;
        const vn = relVx * nx + relVz * nz;
        const vt = relVx * tx + relVz * tz;
        if (vn < 0) {
          const e = 0.2;
          const j = -(1 + e) * vn * c.mass/(c.mass+(player.mass??1220));
          const jt = clamp(-vt * 0.38, -(Math.abs(j) * 0.9 + 0.9), Math.abs(j) * 0.9 + 0.9);
          player.vx += nx * j + tx * jt;
          player.vz += nz * j + tz * jt;
          // Cross car loses/gains crossing-axis speed and gets shoved & rocked
          const massRatio = clamp((player.mass ?? 1220) / c.mass, 0.14, 1.35);
          c.v = clamp(Math.abs(c.v + (nx * j + tx * jt) * c.dir * 0.5), 0, 18);
          c.x = clamp(c.x + nx * Math.min(0.8, Math.abs(j) * 0.06), -ROAD_HALF - 86, ROAD_HALF + 86);
          const sev = clamp((-vn - 1.5) / 22, 0.14, 1.45) * massRatio;
          const cFwd = Math.sin(c.yaw), cFz = Math.cos(c.yaw);
          const cRx = Math.cos(c.yaw), cRz = -Math.sin(c.yaw);
          c.pitchVel = clamp(c.pitchVel - (nx * cFwd + nz * cFz) * (1.05 + 1.2 * sev), -2.2, 2.2);
          c.rollVel = clamp(c.rollVel + (nx * cRx + nz * cRz) * (1.25 + 1.5 * sev), -2.4, 2.4);
          c.hopVel = clamp(c.hopVel + (0.25 + 0.7 * sev), -0.8, 1.2);
          const ahead = (c.x - player.x) * Math.sin(player.yaw) + (c.z - player.z) * Math.cos(player.yaw);
          events.push({ type: 'crash', impact: -vn, nx, nz, oncoming: false, headOn: false, ahead, tangent: Math.abs(vt) });
        }
      }

      if (active && dt > 0) {
        if (c.pitch !== 0 || c.pitchVel !== 0) {
          c.pitchVel += (-135 * c.pitch - 13.5 * c.pitchVel) * dt;
          c.pitch = clamp(c.pitch + c.pitchVel * dt, -0.12, 0.12);
          if (Math.abs(c.pitch) < 1e-4 && Math.abs(c.pitchVel) < 1e-3) { c.pitch = 0; c.pitchVel = 0; }
        }
        if (c.roll !== 0 || c.rollVel !== 0) {
          c.rollVel += (-140 * c.roll - 14 * c.rollVel) * dt;
          c.roll = clamp(c.roll + c.rollVel * dt, -0.13, 0.13);
          if (Math.abs(c.roll) < 1e-4 && Math.abs(c.rollVel) < 1e-3) { c.roll = 0; c.rollVel = 0; }
        }
        if (c.hopY !== 0 || c.hopVel !== 0) {
          if (c.hopY > 0.001) {
            c.hopVel -= 32 * dt;
            c.hopY = clamp(c.hopY + c.hopVel * dt, 0, 0.07);
            if (c.hopY <= 0) {
              const slam = Math.abs(c.hopVel);
              c.hopY = 0;
              c.hopVel = -slam * 0.42;
            }
          } else {
            c.hopVel += (-260 * c.hopY - 22 * c.hopVel) * dt;
            c.hopY = clamp(c.hopY + c.hopVel * dt, -0.05, 0.07);
            if (Math.abs(c.hopY) < 4e-4 && Math.abs(c.hopVel) < 4e-3) { c.hopY = 0; c.hopVel = 0; }
          }
        }
      }

      c.car.position.set(c.x, 0, c.z);
      c.car.rotation.y = c.yaw;
      c.car.userData.tick(dt, { speed: active ? c.v : 0, steer: 0, serviceBrake: c.hold, distance: Math.hypot(c.x-player.x,c.z-player.z), pitch: c.pitch, roll: c.roll, hop: c.hopY });
    }
    return events;
  }

  return {
    group,
    cars,
    update,
    reset,
    setHeadlights(on: boolean) { for (const c of cars) c.car.userData.setHeadlights(on); },
    dispose() {
      scene.remove(group);
      group.clear();if(!prepared)fleet.release();
    },
  };
}
