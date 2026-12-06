const $ = (selector) => document.querySelector(selector);
const state = { settings: null, items: [], scans: [], summary: {}, scan: null, browser: {}, vision: {}, filter: 'active', view: 'fila', selectedId: null, search: '', bootstrapped: false };
const notifiedDealIds = new Set();

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Erro ${response.status}`);
  return body;
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function money(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Number(cents) / 100);
}

function relativeDate(iso) {
  if (!iso) return 'sem data';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.floor(hours / 24)} d`;
}

function statusName(status) {
  return ({ new: 'Novo anúncio', watching: 'Observando', offer_made: 'Oferta feita', bought: 'Comprado', repairing: 'Em reparo', sold: 'Vendido', discarded: 'Descartado' })[status] ?? status;
}

function currentItems() {
  let items = [...state.items];
  if (state.filter !== 'active') items = items.filter((item) => item.status === state.filter);
  if (state.view === 'resultados') items = items.filter((item) => item.status === 'sold');
  if (state.view === 'historico') items = [...items].sort((a, b) => new Date(a.first_seen_at) - new Date(b.first_seen_at));
  if (state.search.trim()) {
    const search = state.search.toLowerCase();
    items = items.filter((item) => `${item.title} ${item.category ?? ''} ${item.location ?? ''}`.toLowerCase().includes(search));
  }
  items.sort((a, b) => Number(Boolean(b.potentialDeal)) - Number(Boolean(a.potentialDeal))
    || (Number(b.potentialProfitCents) || 0) - (Number(a.potentialProfitCents) || 0)
    || new Date(b.last_seen_at) - new Date(a.last_seen_at));
  return items;
}

function renderMetrics() {
  const summary = state.summary;
  $('#metric-opportunities').textContent = Number(summary.opportunities ?? 0).toLocaleString('pt-BR');
  $('#metric-progress').textContent = Number(summary.in_progress ?? 0).toLocaleString('pt-BR');
  $('#metric-sold').textContent = Number(summary.sold ?? 0).toLocaleString('pt-BR');
  $('#metric-margin').textContent = money(summary.realized_margin_cents ?? 0);
  $('#nav-count').textContent = Number(summary.opportunities ?? 0).toLocaleString('pt-BR');
  $('#active-count').textContent = Number(summary.opportunities ?? 0).toLocaleString('pt-BR');
}

function renderSystem() {
  const browserReady = Boolean(state.browser.loggedIn);
  $('#browser-indicator').classList.toggle('live', browserReady);
  $('#browser-label').textContent = state.browser.open ? (browserReady ? 'Sessão Marketplace pronta' : 'Janela aberta; entre no Facebook') : 'Navegador desconectado';
  $('#vision-indicator').classList.toggle('live', Boolean(state.vision.available));
  $('#vision-label').textContent = state.vision.available ? 'Modelo de visão conectado' : 'IA local não configurada';
  $('#agent-dot').classList.toggle('busy', state.scan?.status === 'running');
  $('#agent-dot').classList.toggle('live', Boolean(state.scan?.status === 'completed'));
  $('#agent-state').textContent = state.scan?.status === 'running' ? 'trabalhando' : 'parado';
  const latest = state.summary.latestScan;
  $('#last-scan-label').textContent = latest?.finished_at ? `Última varredura ${relativeDate(latest.finished_at)}` : 'Ainda sem varredura';
  $('#data-location').textContent = state.dataDirectory ? `Dados locais • ${state.dataDirectory}` : 'Banco local pronto';
  const progress = $('#scan-progress');
  const isRunning = state.scan?.status === 'running';
  progress.classList.toggle('hidden', !isRunning);
  if (isRunning) {
    $('#progress-title').textContent = state.scan.currentTerm ? `Buscando “${state.scan.currentTerm}”` : 'Varredura em andamento';
    $('#progress-message').textContent = state.scan.message ?? 'Lendo anúncios…';
    $('#progress-count').textContent = Number(state.scan.screens ?? 0).toLocaleString('pt-BR');
  }
  $('#scan-button').disabled = isRunning;
  $('#scan-button').innerHTML = isRunning ? '<span class="scan-icon">◌</span> Varredura ativa' : '<span class="scan-icon">⌕</span> Iniciar varredura';
}

function renderQueue() {
  const items = currentItems();
  $('#queue-title').textContent = state.view === 'historico' ? 'Histórico de anúncios' : state.view === 'resultados' ? 'Vendas registradas' : 'Anúncios para avaliar';
  $('#queue-subtitle').textContent = items.length ? `${items.length} anúncio${items.length === 1 ? '' : 's'} catalogado${items.length === 1 ? '' : 's'}` : 'Ordenados pelos mais recentes';
  if (!items.length) {
    const configured = state.settings?.searchTerms?.length;
    $('#queue-list').innerHTML = `<div class="queue-empty"><div class="queue-empty-mark">⌕</div><strong>${state.search ? 'Nenhum anúncio corresponde à busca.' : 'Sua fila começa com a primeira varredura.'}</strong><p>${state.search ? 'Tente outro termo.' : configured ? 'Abra a sessão do Facebook e inicie uma varredura para catalogar anúncios.' : 'Adicione termos de busca em Configurações e conecte a sessão do Facebook.'}</p></div>`;
    $('#detail-panel').innerHTML = '<div class="detail-empty"><div class="empty-illustration"><span>⌕</span><i></i></div><h3>Escolha um anúncio</h3><p>Selecione um item da fila para ver preço observado, histórico e próximos passos.</p></div>';
    state.selectedId = null;
    return;
  }
  $('#queue-list').innerHTML = items.map((item) => `
    <button class="queue-row ${item.id === state.selectedId ? 'active' : ''}" data-item-id="${escapeHtml(item.id)}">
      <span class="item-thumb">${item.screenshot_path ? `<img src="/api/captures/${encodeURIComponent(item.id)}" alt="">` : '◇'}</span>
      <span class="item-copy"><span class="item-title">${escapeHtml(item.title)}</span><span class="item-meta"><span>${escapeHtml(item.potentialDeal ? 'Abaixo do teto-alvo' : item.category || statusName(item.status))}</span><span>•</span><span>${escapeHtml(item.location || 'Localização não identificada')}</span><span>•</span><span>${relativeDate(item.last_seen_at)}</span></span></span>
      <span class="item-price">${money(item.price_cents)}<small>${item.potentialDeal ? `ref. ${money(item.reference_ask_cents)}` : 'preço anunciado'}</small></span>
      <span class="confidence ${Number(item.confidence) < .65 ? 'low' : ''}" title="Confiança de leitura">${Math.round(Number(item.confidence) * 100)}%</span>
    </button>`).join('');
  const selected = items.find((item) => item.id === state.selectedId) ?? items[0];
  state.selectedId = selected.id;
  renderDetail(selected);
}

function renderDetail(item) {
  const image = item.screenshot_path ? `<img class="detail-image" src="/api/captures/${encodeURIComponent(item.id)}" alt="Captura do anúncio">` : '';
  const nextStatus = item.status === 'new' ? 'watching' : item.status === 'watching' ? 'offer_made' : item.status === 'offer_made' ? 'bought' : item.status === 'bought' ? 'repairing' : item.status === 'repairing' ? 'sold' : 'watching';
  const history = (item.priceHistory ?? []).slice(0, 5);
  const historyHtml = history.length > 1
    ? `<div class="price-history">${history.map((entry) => `<div><span>${relativeDate(entry.observedAt)}</span><strong>${money(entry.priceCents)}</strong></div>`).join('')}</div>`
    : `<div class="reference-note">O histórico de preço deste anúncio aparece após novas varreduras.</div>`;
  const priceReference = Number(item.comparable_count) >= 3
    ? `<div class="reference-grid"><div><small>Mediana de anúncios semelhantes</small><strong>${money(item.reference_ask_cents)}</strong></div><div><small>Teto para meta atual*</small><strong>${money(item.maxOfferCents)}</strong></div></div><div class="reference-note">Base: ${item.comparable_count} anúncios semelhantes. ${item.potentialDeal ? 'O preço anunciado está abaixo do teto calculado.' : 'O preço anunciado supera o teto calculado.'}</div>`
    : `<div class="price-unavailable"><strong>Juntando anúncios comparáveis</strong>${Math.max(0, Number(item.comparable_count) || 0)} de 3 anúncios comparáveis observados. Sem base suficiente para calcular uma referência.</div>`;
  $('#detail-panel').innerHTML = `${image}<span class="detail-tag">${escapeHtml(item.category || statusName(item.status))}</span>
    <h3 class="detail-title">${escapeHtml(item.title)}</h3><div class="detail-location">${escapeHtml(item.location || 'Localização não identificada')} · visto ${relativeDate(item.last_seen_at)}</div>
    <div class="detail-price-row"><div><small>Preço anunciado</small><strong>${money(item.price_cents)}</strong></div><div class="confidence-label">Leitura do anúncio<strong>${Math.round(Number(item.confidence) * 100)}% confiança</strong></div></div>
    <div class="detail-section"><div class="detail-section-title">Referência de preço anunciado</div>${priceReference}<div class="reference-note">${Number(item.known_sales) ? `${item.known_sales} venda(s) deste grupo registrada(s) por você.` : 'Ainda sem vendas concluídas registradas neste grupo.'}</div></div>
    <div class="detail-section"><div class="detail-section-title">Condição identificada</div><div class="detail-note">${escapeHtml(item.condition_label || 'Não foi possível identificar com segurança.')}${item.ai_note ? ` · ${escapeHtml(item.ai_note)}` : ''}</div></div>
    <div class="detail-section"><div class="detail-section-title">Histórico do anúncio · ${Number(item.observations) || 0} observações</div>${historyHtml}</div>
    <div class="detail-actions"><button class="action-primary" data-status="${nextStatus}" data-selected="${escapeHtml(item.id)}">${nextStatus === 'sold' ? 'Registrar venda' : `Marcar: ${statusName(nextStatus)}`}</button><button class="action-light" data-status="discarded" data-selected="${escapeHtml(item.id)}">Descartar</button></div>
    <div class="calculation-foot">*Teto calculado pela mediana observada menos sua margem mínima; ainda sem custo de reparo, deslocamento ou negociação.</div>
    <a class="listing-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Abrir anúncio no Facebook ↗</a>`;
}

function renderScans() {
  const scans = state.scans ?? [];
  $('#scan-history').innerHTML = scans.length ? scans.slice(0, 5).map((scan) => `<div class="scan-entry"><span class="scan-status-dot ${scan.status === 'failed' ? 'failed' : ''}"></span><span>${new Date(scan.started_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ${scan.searches} buscas</span><span class="scan-result">${scan.listings_found} anúncios</span></div>`).join('') : '<div class="empty-inline">Nenhuma varredura registrada.</div>';
}

async function loadState() {
  const result = await api('/api/state');
  Object.assign(state, result);
  const itemResult = await api(`/api/items?status=${encodeURIComponent(state.filter)}`);
  const previousDeals = new Set(state.items.filter((item) => item.potentialDeal).map((item) => item.id));
  state.items = itemResult.items;
  if (!state.bootstrapped) {
    state.items.filter((item) => item.potentialDeal).forEach((item) => notifiedDealIds.add(item.id));
    state.bootstrapped = true;
  } else {
    for (const item of state.items.filter((candidate) => candidate.potentialDeal && !previousDeals.has(candidate.id) && !notifiedDealIds.has(candidate.id))) {
      notifiedDealIds.add(item.id);
      toast(`Nova oportunidade potencial: ${item.title}`);
      if ('Notification' in window && Notification.permission === 'granted') {
        const notification = new Notification('O radar encontrou um preço abaixo do teto', {
          body: `${item.title} · anúncio ${money(item.price_cents)} · referência ${money(item.reference_ask_cents)}`,
          tag: `deal-${item.id}`,
        });
        notification.onclick = () => { window.open(item.url, '_blank', 'noopener,noreferrer'); notification.close(); };
      }
    }
  }
  renderMetrics();
  renderSystem();
  renderQueue();
  renderScans();
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), 2800);
}

function openSettings() {
  const settings = state.settings ?? {};
  $('#search-terms').value = (settings.searchTerms ?? []).join('\n');
  $('#radius-km').value = settings.radiusKm ?? 25;
  $('#min-profit').value = Number(settings.minProfitCents ?? 30000) / 100;
  $('#adjacent-cities').value = (settings.adjacentCities ?? []).join('\n');
  $('#ollama-url').value = settings.ollamaUrl ?? 'http://127.0.0.1:11434';
  $('#vision-model').value = settings.visionModel ?? '';
  $('#scroll-count').value = settings.scrollScreensPerSearch ?? 5;
  $('#save-screenshots').checked = settings.saveCandidateScreenshots !== false;
  $('#scan-time-1').value = settings.scheduledTimes?.[0] ?? '08:00';
  $('#scan-time-2').value = settings.scheduledTimes?.[1] ?? '20:00';
  $('#settings-dialog').showModal();
}

$('#open-settings').addEventListener('click', openSettings);
$('#configure-search').addEventListener('click', openSettings);
$('#cancel-settings').addEventListener('click', () => $('#settings-dialog').close());
$('#settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const settings = {
      searchTerms: $('#search-terms').value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
      radiusKm: Number($('#radius-km').value),
      minProfitCents: Math.round(Number($('#min-profit').value) * 100),
      adjacentCities: $('#adjacent-cities').value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
      ollamaUrl: $('#ollama-url').value.trim(),
      visionModel: $('#vision-model').value.trim(),
      scrollScreensPerSearch: Number($('#scroll-count').value),
      saveCandidateScreenshots: $('#save-screenshots').checked,
      scheduledTimes: [$('#scan-time-1').value, $('#scan-time-2').value].filter(Boolean),
    };
    await api('/api/settings', { method: 'PUT', body: JSON.stringify(settings) });
    $('#settings-dialog').close();
    await loadState();
    toast('Configurações salvas neste computador.');
  } catch (error) { toast(error.message); }
});

$('#connect-browser').addEventListener('click', async () => {
  try {
    await api('/api/browser/open', { method: 'POST', body: '{}' });
    toast('Janela aberta. Entre manualmente e volte ao painel.');
    setTimeout(() => loadState().catch(() => {}), 1500);
  } catch (error) { toast(error.message); }
});

$('#scan-button').addEventListener('click', async () => {
  if ('Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch { /* O painel continua funcional sem permissão. */ }
  }
  try {
    await api('/api/scan/start', { method: 'POST', body: '{}' });
    toast('Varredura iniciada.');
    await loadState();
  } catch (error) { toast(error.message); }
});
$('#stop-scan').addEventListener('click', async () => {
  try { await api('/api/scan/stop', { method: 'POST', body: '{}' }); toast('O agente vai parar ao concluir a tela atual.'); }
  catch (error) { toast(error.message); }
});
$('#refresh-button').addEventListener('click', () => loadState().then(() => toast('Painel atualizado.')).catch((error) => toast(error.message)));
$('#filter-search').addEventListener('input', (event) => { state.search = event.target.value; renderQueue(); });
$('#queue-list').addEventListener('click', (event) => {
  const row = event.target.closest('[data-item-id]');
  if (!row) return;
  state.selectedId = row.dataset.itemId;
  renderQueue();
});
$('#detail-panel').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-status]');
  if (!button) return;
  const status = button.dataset.status;
  const payload = { status };
  if (status === 'bought') {
    const value = prompt('Quanto você pagou? (R$)');
    if (value === null) return;
    payload.purchaseCostCents = Math.round(Number(value.replace(',', '.')) * 100);
  }
  if (status === 'sold') {
    const value = prompt('Por quanto vendeu? (R$)');
    if (value === null) return;
    payload.soldPriceCents = Math.round(Number(value.replace(',', '.')) * 100);
  }
  try {
    await api(`/api/items/${encodeURIComponent(button.dataset.selected)}/status`, { method: 'PATCH', body: JSON.stringify(payload) });
    await loadState();
    toast(`Status atualizado: ${statusName(status)}.`);
  } catch (error) { toast(error.message); }
});

document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', async () => {
  state.filter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach((tab) => tab.classList.toggle('active', tab === button));
  await loadState().catch((error) => toast(error.message));
}));
document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => {
  state.view = button.dataset.view;
  state.filter = state.view === 'historico' ? 'all' : state.view === 'resultados' ? 'sold' : 'active';
  document.querySelectorAll('[data-view]').forEach((item) => item.classList.toggle('selected', item === button));
  $('#page-title').textContent = state.view === 'fila' ? 'Oportunidades' : state.view === 'historico' ? 'Histórico' : 'Resultados';
  $('#headline').textContent = state.view === 'fila' ? 'Encontre o próximo bom negócio.' : state.view === 'historico' ? 'Tudo o que o radar observou.' : 'Acompanhe o que virou resultado.';
  loadState().catch((error) => toast(error.message));
}));

loadState().catch((error) => toast(error.message));
setInterval(() => loadState().catch(() => {}), 5000);

