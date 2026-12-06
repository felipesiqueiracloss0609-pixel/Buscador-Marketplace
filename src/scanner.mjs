import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { paths } from './config.mjs';
import { claimPotentialDealAlert, createScan, finishScan, refreshMarketReference, upsertListing } from './db.mjs';
import { captureViewport, collectVisibleCards, marketplaceSearchUrl, withMarketplacePage } from './browser.mjs';
import { extractListingsFromScreenshot } from './vision.mjs';
import { notifyDesktop } from './notifier.mjs';
import { writeLog } from './logger.mjs';

let activeRun = null;

function normalizeTitle(title = '') {
  return title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parsePrice(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.round(value * 100);
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : null;
}

function marketplaceId(url = '') {
  return url.match(/\/marketplace\/item\/(\d+)/)?.[1] ?? null;
}

export function currentScanState() {
  return activeRun ? { ...activeRun.publicState } : null;
}

export async function startScan(settings, onProgress = () => {}) {
  if (activeRun) throw new Error('Já existe uma varredura em andamento.');
  const terms = settings.searchTerms.map((term) => term.trim()).filter(Boolean);
  if (!terms.length) throw new Error('Adicione ao menos um termo de busca nas configurações.');
  if (!settings.visionModel?.trim()) throw new Error('Configure um modelo de visão do Ollama antes da varredura.');

  const id = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const publicState = { id, status: 'running', startedAt, currentTerm: null, screens: 0, listingsFound: 0, message: 'Preparando navegador…' };
  activeRun = { id, publicState, cancelRequested: false };
  createScan(id, startedAt, terms.length);
  writeLog('info', 'Varredura iniciada.', { scanId: id, searches: terms.length });
  onProgress(publicState);

  try {
    const visionCheck = await fetch(`${settings.ollamaUrl.replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!visionCheck.ok) throw new Error('Ollama local não respondeu. Inicie o serviço e tente novamente.');
    const tags = await visionCheck.json();
    const modelFound = (tags.models ?? []).some((model) => model.name === settings.visionModel || model.name.startsWith(`${settings.visionModel}:`));
    if (!modelFound) throw new Error(`Modelo de visão não encontrado no Ollama: ${settings.visionModel}.`);

    let screens = 0;
    let listingsFound = 0;
    await withMarketplacePage(async (page) => {
      for (const term of terms) {
        if (activeRun?.cancelRequested) break;
        publicState.currentTerm = term;
        publicState.message = `Buscando “${term}”…`;
        onProgress(publicState);
        await page.goto(marketplaceSearchUrl(term), { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(2200);
        for (let screen = 0; screen < settings.scrollScreensPerSearch; screen += 1) {
          if (activeRun?.cancelRequested) break;
          const cards = await collectVisibleCards(page);
          const shotPath = path.join(paths.captures, `${id}-${String(screens + 1).padStart(4, '0')}.jpg`);
          const imageBuffer = await captureViewport(page, shotPath);
          let extracted;
          try {
            extracted = await extractListingsFromScreenshot({ imageBuffer, visibleCards: cards, pageUrl: page.url(), settings });
          } catch (error) {
            await fs.rm(shotPath, { force: true });
            throw error;
          }
          screens += 1;
          for (const candidate of extracted) {
            const url = typeof candidate.url === 'string' && candidate.url.startsWith('https://www.facebook.com/') ? candidate.url : null;
            const sourceCard = cards.find((card) => card.url === url);
            const title = String(candidate.title ?? '').trim().slice(0, 220);
            if (!url || !sourceCard || !title) continue;
            const priceCents = parsePrice(candidate.price_brl);
            const normalizedTitle = normalizeTitle(String(candidate.product_key || title));
            const itemId = crypto.randomUUID();
            const saveImage = settings.saveCandidateScreenshots && (candidate.confidence ?? 0) >= 0.65;
            let savedScreenshot;
            if (saveImage) {
              const itemDirectory = path.join(paths.captures, itemId);
              await fs.mkdir(itemDirectory, { recursive: true });
              savedScreenshot = path.join(itemDirectory, `${Date.now()}.jpg`);
              await fs.copyFile(shotPath, savedScreenshot);
            }
            const savedId = upsertListing({
              id: itemId,
              marketplaceId: marketplaceId(url),
              url,
              title,
              normalizedTitle,
              category: String(candidate.category ?? '').slice(0, 120),
              priceCents,
              condition: String(candidate.condition ?? '').slice(0, 80),
              location: String(candidate.location ?? '').slice(0, 160),
              confidence: Math.max(0, Math.min(1, Number(candidate.confidence) || 0)),
              note: String(candidate.note ?? '').slice(0, 500),
              screenshotPath: savedScreenshot,
            }, id);
            refreshMarketReference(savedId);
            if (claimPotentialDealAlert(savedId, settings.minProfitCents, settings.maxPurchaseCents)) {
              const priceLabel = priceCents === null ? 'preço não identificado' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(priceCents / 100);
              notifyDesktop('Possível oportunidade no Marketplace', `${title} · anunciado por ${priceLabel}`);
            }
            listingsFound += 1;
          }
          await fs.rm(shotPath, { force: true });
          publicState.screens = screens;
          publicState.listingsFound = listingsFound;
          publicState.message = `Tela ${screens} processada; ${listingsFound} anúncios catalogados.`;
          onProgress(publicState);
          await page.evaluate(() => window.scrollBy(0, Math.max(650, innerHeight * 0.78)));
          await page.waitForTimeout(800);
        }
      }
    });

    const cancelled = activeRun?.cancelRequested;
    const status = cancelled ? 'cancelled' : 'completed';
    const message = cancelled ? 'Varredura interrompida pelo usuário.' : 'Varredura concluída.';
    finishScan(id, { status, finishedAt: new Date().toISOString(), screens, listingsFound, message });
    writeLog('info', message, { scanId: id, status, screens, listingsFound });
    publicState.status = status;
    publicState.message = message;
    onProgress(publicState);
    return publicState;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha desconhecida na varredura.';
    finishScan(id, { status: 'failed', finishedAt: new Date().toISOString(), screens: publicState.screens, listingsFound: publicState.listingsFound, message });
    writeLog('error', 'Varredura falhou.', { scanId: id, message, screens: publicState.screens, listingsFound: publicState.listingsFound });
    publicState.status = 'failed';
    publicState.message = message;
    onProgress(publicState);
    throw error;
  } finally {
    activeRun = null;
  }
}

export function stopScan() {
  if (!activeRun) return false;
  activeRun.cancelRequested = true;
  activeRun.publicState.message = 'Parando após a tela atual…';
  return true;
}

