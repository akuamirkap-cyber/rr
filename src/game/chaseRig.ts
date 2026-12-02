import * as T from "three";

export function createCloseChase() {
  let bearing: number | undefined,
    lens = 56;
  const position = new T.Vector3(),
    target = new T.Vector3();
  const angleDelta = (a: number, b: number) =>
    Math.atan2(Math.sin(a - b), Math.cos(a - b));
  return {
    reset() {
      bearing = undefined;
    },
    sample(
      dt: number,
      body: {
        x: number;
        z: number;
        yaw: number;
        speed: number;
        vx: number;
        vz: number;
      },
      length: number,
      height: number,
      aspect: number,
      nos: number,
    ) {
      const pace = T.MathUtils.clamp(body.speed / 125, 0, 1);
      const forward =
        body.vx * Math.sin(body.yaw) + body.vz * Math.cos(body.yaw);
      const slip =
        forward > 2
          ? T.MathUtils.clamp(
              angleDelta(Math.atan2(body.vx, body.vz), body.yaw),
              -0.65,
              0.65,
            )
          : 0;
      const desired = body.yaw + slip * 0.24;
      bearing ??= desired;
      bearing +=
        angleDelta(desired, bearing) * (1 - Math.exp(-dt * (10 + pace * 13)));
      bearing =
        body.yaw + T.MathUtils.clamp(angleDelta(bearing, body.yaw), -0.4, 0.4);
      const bumperGap = 2.48 - 0.12 * pace + 0.18 * nos + Math.max(0, 1.22 - aspect) * 1.45;
      const distance = length * 0.5 + bumperGap;
      // Only orientation and the lens are damped. Translation follows the current physics pose exactly.
      position.set(
        body.x - Math.sin(bearing) * distance,
        1.25 + height * 0.48 + pace * 0.04,
        body.z - Math.cos(bearing) * distance,
      );
      const lead = length * 0.5 + 2.3 + pace * 2.2;
      target.set(
        body.x + Math.sin(bearing) * lead,
        0.65 + height * 0.15,
        body.z + Math.cos(bearing) * lead,
      );
      lens = T.MathUtils.damp(lens, 54 + pace * 16 + nos * 7.5, 8, dt);
      return { position, target, fov: lens, bumperGap };
    },
  };
}
