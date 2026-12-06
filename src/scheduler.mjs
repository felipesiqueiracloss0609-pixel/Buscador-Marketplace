import { readSettings } from './config.mjs';

let timer;
let lastCheck = Date.now();
const firedSlots = new Set();

function localSlot(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return { dateKey: `${year}-${month}-${day}`, timeKey: `${hour}:${minute}` };
}

export function startScheduler(startScheduledScan) {
  if (timer) return;
  timer = setInterval(() => {
    const now = Date.now();
    const date = new Date(now);
    const { dateKey, timeKey } = localSlot(date);
    const slotKey = `${dateKey}@${timeKey}`;
    const shouldRun = readSettings().scheduledTimes.includes(timeKey)
      && now - lastCheck < 60000
      && !firedSlots.has(slotKey);
    lastCheck = now;
    for (const oldSlot of firedSlots) {
      if (!oldSlot.startsWith(`${dateKey}@`)) firedSlots.delete(oldSlot);
    }
    if (!shouldRun) return;
    firedSlots.add(slotKey);
    void startScheduledScan().catch((error) => console.error('Varredura agendada falhou:', error.message));
  }, 15000);
  timer.unref();
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

