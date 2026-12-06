import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSettings, writeSettings, paths, ensureDataDirectories } from './config.mjs';
import { exportLocalBackup, getListing, getSummary, listListings, listScans, updateListingStatus } from './db.mjs';
import { getBrowserStatus, openFacebookSession } from './browser.mjs';
import { checkVisionService } from './vision.mjs';
import { currentScanState, startScan, stopScan } from './scanner.mjs';
import { startScheduler } from './scheduler.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(root, '../public');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 4317);
let scanPromise;

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(value));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Corpo da requisição maior que 1 MB.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function clampInteger(value, min, max, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function validateSettings(input) {
  const current = readSettings();
  const terms = Array.isArray(input.searchTerms) ? input.searchTerms : current.searchTerms;
  const cities = Array.isArray(input.adjacentCities) ? input.adjacentCities : current.adjacentCities;
  const minimumProfit = Number(input.minProfitCents);
  const maximumPurchase = input.maxPurchaseCents === '' || input.maxPurchaseCents === null
    ? null : Number(input.maxPurchaseCents);
  const ollamaUrl = String(input.ollamaUrl ?? current.ollamaUrl).trim();
  let parsedOllamaUrl;
  try { parsedOllamaUrl = new URL(ollamaUrl); } catch { throw new Error('Informe uma URL válida para o Ollama local.'); }
  if (!['http:', 'https:'].includes(parsedOllamaUrl.protocol) || !['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsedOllamaUrl.hostname)) {
    throw new Error('A análise de imagens desta versão só aceita um Ollama rodando neste computador.');
  }
  return {
    searchTerms: terms.map((term) => String(term).trim().slice(0, 120)).filter(Boolean).slice(0, 25),
    adjacentCities: cities.map((city) => String(city).trim().slice(0, 100)).filter(Boolean).slice(0, 50),
    radiusKm: clampInteger(input.radiusKm, 1, 500, current.radiusKm),
    minProfitCents: Number.isFinite(minimumProfit) ? Math.max(0, Math.round(minimumProfit)) : current.minProfitCents,
    maxPurchaseCents: maximumPurchase === null ? null : Number.isFinite(maximumPurchase) ? Math.max(0, Math.round(maximumPurchase)) : current.maxPurchaseCents,
    ollamaUrl,
    visionModel: String(input.visionModel ?? current.visionModel).trim().slice(0, 120),
    scrollScreensPerSearch: clampInteger(input.scrollScreensPerSearch, 1, 20, current.scrollScreensPerSearch),
    saveCandidateScreenshots: input.saveCandidateScreenshots !== false,
    scheduledTimes: Array.isArray(input.scheduledTimes)
      ? input.scheduledTimes.filter((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)).slice(0, 4)
      : current.scheduledTimes,
  };
}

function mimeType(filePath) {
  return ({ '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' })[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function sendDownload(response, name, type, content) {
  response.writeHead(200, {
    'content-type': type,
    'content-disposition': `attachment; filename="${name}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(content);
}

async function serveStatic(pathname, response) {
  const requested = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const target = path.resolve(publicRoot, `.${requested}`);
  if (target !== publicRoot && !target.startsWith(publicRoot + path.sep)) {
    sendJson(response, 403, { error: 'Acesso negado.' });
    return;
  }
  try {
    const data = await fs.readFile(target);
    response.writeHead(200, {
      'content-type': mimeType(target),
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
    });
    response.end(data);
  } catch {
    sendJson(response, 404, { error: 'Arquivo não encontrado.' });
  }
}

async function handleApi(request, response, url) {
  const method = request.method;
  const route = url.pathname;

  if (method === 'GET' && route === '/api/state') {
    const settings = readSettings();
    const [browser, vision] = await Promise.all([getBrowserStatus(), checkVisionService(settings)]);
    sendJson(response, 200, { settings, summary: getSummary(), scans: listScans(12), scan: currentScanState(), browser, vision, dataDirectory: paths.base });
    return;
  }
  if (method === 'GET' && route === '/api/items') {
    sendJson(response, 200, { items: listListings({ status: url.searchParams.get('status') ?? 'active' }) });
    return;
  }
  if (method === 'GET' && route === '/api/backup') {
    const stamp = new Date().toISOString().slice(0, 10);
    sendDownload(response, `BuscadorMarketplace-backup-${stamp}.json`, 'application/json; charset=utf-8', JSON.stringify(exportLocalBackup(), null, 2));
    return;
  }
  if (method === 'GET' && route === '/api/export.csv') {
    const items = listListings({ status: 'all', limit: 10000 });
    const headers = ['Título', 'Preço anunciado', 'Mediana de anúncios comparáveis', 'Comparáveis', 'Teto de compra sugerido', 'Oportunidade potencial', 'Categoria', 'Condição', 'Localização', 'Status', 'URL', 'Primeira observação', 'Última observação'];
    const lines = [headers, ...items.map((item) => [
      item.title,
      item.price_cents === null ? '' : (item.price_cents / 100).toFixed(2),
      item.reference_ask_cents === null ? '' : (item.reference_ask_cents / 100).toFixed(2),
      item.comparable_count,
      item.maxOfferCents === null ? '' : (item.maxOfferCents / 100).toFixed(2),
      item.potentialDeal ? 'Sim' : 'Não',
      item.category,
      item.condition_label,
      item.location,
      item.status,
      item.url,
      item.first_seen_at,
      item.last_seen_at,
    ])].map((row) => row.map(csvCell).join(';')).join('\r\n');
    sendDownload(response, 'BuscadorMarketplace-anuncios.csv', 'text/csv; charset=utf-8', `\uFEFF${lines}`);
    return;
  }
  if (method === 'GET' && route.startsWith('/api/captures/')) {
    const id = route.slice('/api/captures/'.length);
    const item = getListing(id);
    if (!item?.screenshot_path) return sendJson(response, 404, { error: 'Sem captura salva para este anúncio.' });
    const target = path.resolve(item.screenshot_path);
    const captureRoot = path.resolve(paths.captures) + path.sep;
    if (!target.startsWith(captureRoot)) return sendJson(response, 403, { error: 'Caminho inválido.' });
    try {
      const data = await fs.readFile(target);
      response.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=60', 'x-content-type-options': 'nosniff' });
      response.end(data);
    } catch {
      sendJson(response, 404, { error: 'Captura não encontrada.' });
    }
    return;
  }
  if (method === 'POST' && route === '/api/browser/open') {
    try {
      sendJson(response, 200, await openFacebookSession());
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
    return;
  }
  if (method === 'POST' && route === '/api/scan/start') {
    if (scanPromise) return sendJson(response, 409, { error: 'Já existe uma varredura em andamento.' });
    const settings = readSettings();
    scanPromise = startScan(settings).catch(() => {}).finally(() => { scanPromise = null; });
    sendJson(response, 202, { started: true });
    return;
  }
  if (method === 'POST' && route === '/api/scan/stop') {
    sendJson(response, 200, { stopped: stopScan() });
    return;
  }
  if (method === 'PUT' && route === '/api/settings') {
    try {
      const body = await readBody(request);
      sendJson(response, 200, { settings: writeSettings(validateSettings(body)) });
    } catch (error) {
      sendJson(response, 400, { error: error.message });
    }
    return;
  }
  const itemMatch = route.match(/^\/api\/items\/([a-f0-9-]+)\/status$/i);
  if (method === 'PATCH' && itemMatch) {
    try {
      const body = await readBody(request);
      updateListingStatus(itemMatch[1], {
        status: body.status,
        purchaseCostCents: body.purchaseCostCents === undefined ? undefined : Math.max(0, Math.round(Number(body.purchaseCostCents))),
        soldPriceCents: body.soldPriceCents === undefined ? undefined : Math.max(0, Math.round(Number(body.soldPriceCents))),
        note: typeof body.note === 'string' ? body.note.slice(0, 1000) : null,
      });
      sendJson(response, 200, { item: getListing(itemMatch[1]) });
    } catch (error) {
      sendJson(response, 400, { error: error.message });
    }
    return;
  }
  sendJson(response, 404, { error: 'Rota não encontrada.' });
}

ensureDataDirectories();
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? `${host}:${port}`}`);
  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(request, response, url);
    } catch (error) {
      if (!response.headersSent) sendJson(response, 500, { error: error.message });
      else response.end();
    }
  } else if (request.method === 'GET') {
    try { await serveStatic(url.pathname, response); }
    catch (error) { sendJson(response, 400, { error: error.message }); }
  } else {
    sendJson(response, 405, { error: 'Método não permitido.' });
  }
});

server.listen(port, host, () => {
  console.log(`Buscador Marketplace disponível em http://${host}:${port}`);
  console.log(`Dados locais: ${paths.base}`);
});

startScheduler(async () => {
  if (scanPromise) return;
  scanPromise = startScan(readSettings()).catch((error) => console.error('Varredura agendada falhou:', error.message)).finally(() => { scanPromise = null; });
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));

