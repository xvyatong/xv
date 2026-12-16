import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isSettingsSchema } from './module-schema.mjs';

// Installed modules are the .mjs files in crawler-modules/. Adding Gitee is a new file there.
const DEFAULT_DIR = path.dirname(fileURLToPath(new URL('./crawler-modules/github.mjs', import.meta.url)));
const FILE_NAME = /^[a-z][a-z0-9-]{0,40}\.mjs$/;
const CAPABILITIES = new Set(['start', 'pause', 'schedule', 'settings']);
const cache = new Map();

export function modulesDirectory() {
  return DEFAULT_DIR;
}

export async function discoverModules(dir = DEFAULT_DIR) {
  const key = path.resolve(dir);
  if (cache.has(key)) return cache.get(key);
  const found = [];
  let names = [];
  try { names = fs.readdirSync(key); } catch { names = []; }
  for (const name of names.filter((item) => FILE_NAME.test(item)).sort()) {
    const file = path.join(key, name);
    let loaded;
    try {
      loaded = await import(pathToFileURL(file).href);
    } catch {
      continue;
    }
    if (!acceptModule(loaded, name)) continue;
    found.push(loaded);
  }
  cache.set(key, found);
  return found;
}

function acceptModule(mod, filename) {
  const manifest = mod?.manifest;
  const id = filename.slice(0, -4);
  if (!manifest || manifest.id !== id || typeof mod.run !== 'function') return false;
  if (typeof manifest.name !== 'string' || manifest.name.length < 1 || manifest.name.length > 40) return false;
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) return false;
  if (manifest.summary !== undefined && (typeof manifest.summary !== 'string' || manifest.summary.length > 200)) return false;
  if (!Array.isArray(manifest.capabilities) || !manifest.capabilities.length) return false;
  if (manifest.capabilities.some((item) => !CAPABILITIES.has(item))) return false;
  if (manifest.capabilities.includes('settings') && !isSettingsSchema(mod.settingsSchema)) return false;
  if (mod.settingsSchema && !isSettingsSchema(mod.settingsSchema)) return false;
  return true;
}
