import { lstatSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

// Reserve before making an external call. Ambiguous failures require reconciliation.
export function claim(dir, key) {
  if (!isAbsolute(dir) || !/^[a-z]+-[0-9]+$/.test(key))
    throw Error("Invalid event reservation");
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw Error("Private state directory required");
  try {
    writeFileSync(join(dir, key), "", { flag: "wx", mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}
