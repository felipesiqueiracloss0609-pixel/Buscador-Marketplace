import fs from 'node:fs';
import path from 'node:path';
import { ensureDataDirectories, paths } from './config.mjs';

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function writeLog(level, message, details = {}) {
  try {
    ensureDataDirectories();
    const entry = { at: new Date().toISOString(), level, message, ...details };
    const filePath = path.join(paths.logs, `${localDateKey()}.jsonl`);
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}${requireNewline()}`, 'utf8');
  } catch (error) {
    console.error('Não foi possível gravar o log local:', error.message);
  }
}

function requireNewline() {
  return process.platform === 'win32' ? '\r\n' : '\n';
}

