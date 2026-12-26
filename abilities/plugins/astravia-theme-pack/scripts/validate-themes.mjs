// Validates the pure-appearance theme pack: plugin.json identity, every declared theme file,
// and the core light/dark tokens each theme must provide. Works with any tooling version,
// including hosts whose SDK predates the `themes` manifest field.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "plugin.json"), "utf8"));
const required = ["background", "foreground", "card", "primary", "border"];
const errors = [];

const imageExtensions = /\.(?:webp|png|jpg|jpeg|svg)$/;
const checkImage = (label, image) => {
  const paths = typeof image === "string" ? [image] : [image?.light, image?.dark];
  if (typeof image !== "string" && (!image?.light || !image?.dark)) {
    errors.push(`${label}: image needs a path or both light and dark paths`);
    return;
  }
  for (const path of paths) {
    if (!path || !imageExtensions.test(path)) errors.push(`${label}: unsupported image ${path}`);
    else if (!existsSync(join(root, path))) errors.push(`${label}: image missing: ${path}`);
  }
};
if (manifest.id !== "astravia-theme-pack") errors.push(`plugin.json id must be astravia-theme-pack (got ${manifest.id})`);
for (const field of ["themes", "backgrounds", "ornaments"]) {
  for (const item of manifest[field] ?? []) {
    if (!item.id || !item.label) errors.push(`${field} entry missing id/label`);
    if (field === "backgrounds") {
      checkImage(`backgrounds.${item.id}`, item.image);
      if (item.fit !== "cover" && item.fit !== "tile") errors.push(`backgrounds.${item.id}: fit must be cover or tile`);
      if (item.tileSize !== undefined && (item.fit !== "tile" || !Number.isInteger(item.tileSize) || item.tileSize < 8 || item.tileSize > 1024)) {
        errors.push(`backgrounds.${item.id}: invalid tileSize`);
      }
      if (item.opacity !== undefined && (typeof item.opacity !== "number" || item.opacity < 0.05 || item.opacity > 1)) {
        errors.push(`backgrounds.${item.id}: invalid opacity`);
      }
      for (const surface of item.surfaces ?? []) {
        if (surface !== "new-session" && surface !== "chat") errors.push(`backgrounds.${item.id}: invalid surface ${surface}`);
      }
    }
    if (field === "ornaments") {
      checkImage(`ornaments.${item.id}`, item.image);
      if (item.width !== undefined && (item.width < 32 || item.width > 240)) errors.push(`ornaments.${item.id}: invalid width`);
      if (item.overlap !== undefined && (item.overlap < 0 || item.overlap > 48)) errors.push(`ornaments.${item.id}: invalid overlap`);
    }
    if (field !== "themes") continue;
    const file = join(root, item.path);
    if (!existsSync(file)) {
      errors.push(`theme file missing: ${item.path}`);
      continue;
    }
    try {
      const theme = JSON.parse(readFileSync(file, "utf8"));
      for (const mode of ["light", "dark"]) {
        if (!theme[mode]) {
          errors.push(`${item.path}: missing ${mode}`);
          continue;
        }
        for (const token of required) {
          if (!theme[mode][token]) errors.push(`${item.path}: ${mode}.${token} missing`);
        }
      }
    } catch (error) {
      errors.push(`${item.path}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
    }
  }
}
if (!(manifest.themes ?? []).length) errors.push("no themes declared in plugin.json");
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`astravia-theme-pack: ${manifest.themes.length} themes, ${(manifest.backgrounds ?? []).length} backgrounds, ${(manifest.ornaments ?? []).length} ornaments valid`);
