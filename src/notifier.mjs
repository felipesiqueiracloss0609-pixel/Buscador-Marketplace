import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { writeLog } from './logger.mjs';

const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/show-notification.ps1');

export function notifyDesktop(title, message) {
  if (process.platform !== 'win32') {
    writeLog('info', 'Notificação de oportunidade disponível apenas no Windows.', { title });
    return false;
  }
  try {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass',
      '-File', scriptPath,
      '-Title', String(title).slice(0, 100),
      '-Message', String(message).slice(0, 220),
    ], { windowsHide: true, stdio: 'ignore' });
    child.on('error', (error) => writeLog('error', 'Falha ao exibir notificação do Windows.', { error: error.message }));
    child.unref();
    return true;
  } catch (error) {
    writeLog('error', 'Falha ao iniciar notificação do Windows.', { error: error.message });
    return false;
  }
}

