import * as T from "three";
import { createAsphaltPBR } from "../../rc-drift/pigeon/haruna-v3/textures";
import {
  createMapleFoliage,
  createBarkBroad,
} from "../../rc-drift/pigeon/haruna-v2/textures";
import {
  barkMaterial,
  foliageMaterial,
} from "../../rc-drift/pigeon/haruna-v2/materials";
import { makeMaple } from "../../rc-drift/pigeon/haruna-v2/trees";
import type { StreetTreeAsset } from "./city";

// Manhattan uses precisely one road surface and one tree species. Keep its
// original maps, materials and seeds without allocating unused forest atlases.
export function createStreetRoad(aniso: number) {
  const asphalt = createAsphaltPBR(Math.min(16, Math.max(4, aniso)));
  return {
    asphalt,
    dispose() {
      Object.values(asphalt).forEach((t) => t.dispose());
    },
  };
}
export function createStreetMaple(aniso: number) {
  const maple = createMapleFoliage(),
    wood = createBarkBroad();
  Object.values(wood).forEach((t) => {
    t.anisotropy = Math.min(12, aniso);
  });
  maple.anisotropy = Math.min(8, aniso);
  const bark = barkMaterial(wood.map, wood.normal, 0.002);
  (bark.mat as T.MeshStandardMaterial).color.set("#8c8478");
  const leaf = foliageMaterial(maple, {
    bend: 0.002,
    flutter: 0.03,
    transl: 0.85,
    color: "#c6db9e",
  });
  const asset: StreetTreeAsset = {
    templates: [701, 1313, 2027].map((seed) => {
      const tree = makeMaple(seed);
      return { leaves: tree.leaves, bark: tree.bark };
    }),
    leafMat: leaf.mat,
    leafDepth: leaf.depth,
    barkMat: bark.mat,
    barkDepth: bark.depth,
  };
  return {
    asset,
    dispose() {
      maple.dispose();
      Object.values(wood).forEach((t) => t.dispose());
      leaf.mat.dispose();
      leaf.depth.dispose();
      bark.mat.dispose();
      bark.depth.dispose();
    },
  };
}
