import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";

/** Thư mục nằm ngoài public/. Không phục vụ tĩnh. */
export function tryOnRoot() {
  return process.env.TRY_ON_DIR || path.join(process.cwd(), "data", "try-on");
}

export function jobDir(id: string, root = tryOnRoot()) {
  if (!/^[\w-]+$/.test(id)) return null;
  const base = path.resolve(/*turbopackIgnore: true*/ root);
  const dir = path.resolve(/*turbopackIgnore: true*/ base, id);
  if (!dir.startsWith(base + path.sep)) return null;
  return dir;
}

export async function writeJobFiles(id: string, source: Uint8Array, result: Uint8Array, root = tryOnRoot()) {
  const dir = jobDir(id, root);
  if (!dir) throw new Error("id không hợp lệ");
  await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ path.join(dir, "source.bin"), source);
  await writeFile(/*turbopackIgnore: true*/ path.join(dir, "result.bin"), result);
  return { sourceName: "source.bin", resultName: "result.bin" };
}

export async function readJobFile(id: string, name: "source.bin" | "result.bin", root = tryOnRoot()) {
  const dir = jobDir(id, root);
  if (!dir) return null;
  try {
    return await readFile(/*turbopackIgnore: true*/ path.join(dir, name));
  } catch {
    return null;
  }
}

export async function removeJobFiles(id: string, root = tryOnRoot()) {
  const dir = jobDir(id, root);
  if (!dir) return;
  await rm(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
}
