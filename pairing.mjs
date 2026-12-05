import { randomBytes } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const file = process.env.MIAM_PAIR_FILE ??
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "miam", "pairing");

export async function readToken() {
  const token = (await readFile(file, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Code d’association Miam invalide.");
  return token;
}

export async function ensureToken() {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  try {
    await writeFile(file, randomBytes(32).toString("hex") + "\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return readToken();
}
