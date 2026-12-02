import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { gunzipSync } from "fflate";

export async function assetBytes(path: string) {
  const response = await fetch(path).catch(() => null);
  if (
    response?.ok &&
    !response.headers.get("content-type")?.includes("text/html")
  ) {
    const bytes = await response.arrayBuffer(),
      head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
    if (
      path.endsWith(".glb")
        ? bytes.byteLength >= 20 &&
          head[0] === 103 &&
          head[1] === 108 &&
          head[2] === 84 &&
          head[3] === 70 &&
          new DataView(bytes).getUint32(8, true) === bytes.byteLength
        : head[0] === 35
    )
      return bytes;
  }
  const backup = await fetch(`${path}.packed.json`);
  if (!backup.ok) throw new Error(`Aset lokal tidak tersedia: ${path}`);
  const record = (await backup.json()) as { data: string; bytes: number };
  const source = Uint8Array.from(atob(record.data), (c) => c.charCodeAt(0));
  const bytes =
    typeof DecompressionStream !== "undefined"
      ? await new Response(
          new Blob([source])
            .stream()
            .pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer()
      : Uint8Array.from(gunzipSync(source)).buffer;
  if (bytes.byteLength !== record.bytes)
    throw new Error(`Aset tidak lengkap: ${path}`);
  return bytes;
}
export const loadLocalModel = async (loader: GLTFLoader, path: string) =>
  loader.parseAsync(
    await assetBytes(path),
    path.slice(0, path.lastIndexOf("/") + 1),
  );
export async function downloadModel(path: string, name: string) {
  const bytes = await assetBytes(path),
    url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `supergt-${name}.glb`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
