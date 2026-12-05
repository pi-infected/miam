import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = fileURLToPath(new URL("../", import.meta.url));
const extension = join(root, "extension");
const output = join(root, "dist");
const manifest = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
const files = {};

async function collect(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    if (entry.name.startsWith(".")) continue;
    const relative = prefix + entry.name;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) await collect(full, relative + "/");
    else if (entry.isFile()) files[relative] = await readFile(full);
    else throw new Error(`Type de fichier inattendu dans l’extension : ${relative}`);
  }
}

await collect(extension);
const target = join(output, `miam-chrome-${manifest.version}.zip`);
await mkdir(output, { recursive: true });
await writeFile(target, zipSync(files, { level: 9, mtime: new Date(2000, 0, 1) }));
console.log(target);
