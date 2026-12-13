import { lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

function checkFile(file) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error("Expected a regular file");
  return !!info;
}

export function atomicWrite(file, text) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkFile(file);
  const tmp = join(dir, ".channel-" + randomUUID() + ".tmp");
  try {
    writeFileSync(tmp, text, { mode: 0o600, flag: "wx", flush: true });
    renameSync(tmp, file);
  } finally {
    try {
      unlinkSync(tmp);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }
}

// Stage files alongside the originals. A rejected registry write restores the old slot.
export function removeSlot(files, commit) {
  const staged = [];
  try {
    for (const file of new Set(files)) {
      if (!checkFile(file)) continue;
      const tmp = file + "." + randomUUID() + ".pending-delete";
      renameSync(file, tmp);
      staged.push([file, tmp]);
    }
    commit();
  } catch (error) {
    for (const [file, tmp] of staged.reverse()) renameSync(tmp, file);
    throw error;
  }
  for (const [, tmp] of staged) unlinkSync(tmp);
  return staged.map(([file]) => file);
}
