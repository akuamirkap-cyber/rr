import base from "./group-b.json";

export type Chassis = {
  width: number;
  length: number;
  height: number;
  halfTrack: number;
  frontAxle: number;
  rearAxle: number;
  wheelRadius: number;
};
export const baseChassis: Chassis = {
  ...base,
  height: 1.35,
  wheelRadius: 0.3326,
};
/** World-speed to speedometer km/h ratio: keeps 250 km/h visually fast on wide 6-lane NYC avenues. */
export const SPEEDO_KMH = 2.5;

export const tuningFor = (id?: string) =>
  id === "limousine"
    ? {
        acceleration: 0.49,
        braking: 0.67,
        turn: 0.5,
        grip: 1.08,
        cap: 175 / SPEEDO_KMH,
        boost: 1.45,
        mass: 3150,
      }
    : id === "shuttle"
      ? {
          acceleration: 0.59,
          braking: 0.81,
          turn: 0.73,
          grip: 1.16,
          cap: 150 / SPEEDO_KMH,
          boost: 1.35,
          mass: 2760,
        }
      : {
          acceleration: 1,
          braking: 1,
          turn: 1,
          grip: 1,
          cap: 250 / SPEEDO_KMH,
          boost: 1.8,
          mass: 1220,
        };
