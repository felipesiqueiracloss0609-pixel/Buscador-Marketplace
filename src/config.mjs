import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const baseDirectory = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'BuscadorMarketplace')
  : path.join(os.homedir(), '.buscador-marketplace');

export const paths = Object.freeze({
  base: baseDirectory,
  database: path.join(baseDirectory, 'buscador.sqlite'),
  browserProfile: path.join(baseDirectory, 'browser-profile'),
  captures: path.join(baseDirectory, 'captures'),
  logs: path.join(baseDirectory, 'logs'),
  settings: path.join(baseDirectory, 'settings.json'),
});

export const defaultSettings = Object.freeze({
  searchTerms: [],
  radiusKm: 25,
  adjacentCities: [],
  minProfitCents: 30000,
  maxPurchaseCents: null,
  ollamaUrl: 'http://127.0.0.1:11434',
  visionModel: '',
  scrollScreensPerSearch: 5,
  saveCandidateScreenshots: true,
  scheduledTimes: ['08:00', '20:00'],
});

export function ensureDataDirectories() {
  for (const directory of [paths.base, paths.browserProfile, paths.captures, paths.logs]) {
    fs.mkdirSync(directory, { recursive: true });
  }
}

export function readSettings() {
  ensureDataDirectories();
  try {
    const saved = JSON.parse(fs.readFileSync(paths.settings, 'utf8'));
    return { ...defaultSettings, ...saved };
  } catch {
    return { ...defaultSettings };
  }
}

export function writeSettings(patch) {
  const current = readSettings();
  const next = { ...current, ...patch };
  fs.writeFileSync(paths.settings, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

