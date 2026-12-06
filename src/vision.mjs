function endpoint(base, route) {
  return `${base.replace(/\/+$/, '')}${route}`;
}

export async function checkVisionService(settings) {
  if (!settings.visionModel?.trim()) return { available: false, message: 'Informe o nome do modelo de visão.' };
  try {
    const response = await fetch(endpoint(settings.ollamaUrl, '/api/tags'), { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return { available: false, message: `Ollama respondeu com HTTP ${response.status}.` };
    const data = await response.json();
    const modelFound = (data.models ?? []).some((model) => model.name === settings.visionModel || model.name.startsWith(`${settings.visionModel}:`));
    return modelFound
      ? { available: true, message: `Modelo ${settings.visionModel} conectado.` }
      : { available: false, message: `Ollama conectado, mas não encontrei ${settings.visionModel} na lista de modelos.` };
  } catch {
    return { available: false, message: 'Não consegui conectar ao Ollama local.' };
  }
}

export async function extractListingsFromScreenshot({ imageBuffer, visibleCards, pageUrl, settings }) {
  const cards = visibleCards.slice(0, 35).map(({ text, url }) => ({ text, url }));
  const prompt = `Você está catalogando ofertas visíveis no Facebook Marketplace para um painel privado de pesquisa.\n` +
    `Use a captura da tela e a lista de cartões/links para devolver somente anúncios de produtos.\n` +
    `Nunca invente preço, condição, localização ou URL. O preço deve ser um número em reais, sem símbolo; se ilegível, null.\n` +
    `Retorne JSON no formato {"listings":[{"url":"...","title":"...","product_key":"marca modelo tipo de produto","price_brl":123.45,"category":"...","condition":"...","location":"...","confidence":0.0,"note":"..."}]}.\n` +
    `product_key deve resumir apenas marca/modelo/tipo para agrupar anúncios do mesmo produto; se não der para identificar, use o título sem detalhes promocionais.\n` +
    `A URL precisa ser uma das URLs fornecidas quando houver correspondência. Não inclua produtos patrocinados sem preço visível.\n` +
    `URL da página: ${pageUrl}\nCartões e URLs extraídos da página: ${JSON.stringify(cards)}`;

  const response = await fetch(endpoint(settings.ollamaUrl, '/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: settings.visionModel,
      stream: false,
      format: 'json',
      messages: [{ role: 'user', content: prompt, images: [imageBuffer.toString('base64')] }],
      options: { temperature: 0.1 },
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`Ollama respondeu com HTTP ${response.status}.`);
  const result = await response.json();
  let decoded;
  try {
    decoded = JSON.parse(result.message?.content ?? '{}');
  } catch {
    throw new Error('O modelo retornou uma resposta que não pôde ser lida como JSON.');
  }
  return Array.isArray(decoded.listings) ? decoded.listings : [];
}

