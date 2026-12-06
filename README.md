# Buscador Marketplace

Aplicativo local para observar anúncios do Facebook Marketplace, manter histórico de preços e organizar possíveis oportunidades de compra e revenda.

## O que já existe nesta primeira versão

- Painel local no navegador, sem conta de usuário ou serviço hospedado.
- Perfil de navegador persistente separado do Chrome pessoal. O primeiro acesso ao Facebook é feito manualmente nessa janela; a sessão fica no computador.
- Coleta visual por navegador Playwright: captura da tela por etapas de rolagem e leitura dos anúncios visíveis.
- Integração preparada para análise local de imagens usando Ollama. O modelo não compra, não envia mensagens e não fecha negócio.
- Histórico local em SQLite, fora do repositório. O preço de revenda não é inventado: fica sem estimativa até haver comparáveis ou dados de vendas registrados.
- Configurações de consultas, raio, margem mínima, modelo de visão e quantidade de telas por busca.
- Notificação do Windows quando um anúncio passa a ficar abaixo do teto calculado.
- Logs locais em JSONL com início, conclusão e falha de varreduras.
- Exportação manual do histórico em JSON e da fila em CSV, sem cookies ou perfil do Facebook.

## Requisitos no PC que vai hospedar o programa

- Windows 10 ou 11
- Node.js 22.13 ou superior
- Ollama instalado localmente e um modelo de visão compatível baixado

## Instalação inicial

1. Instale o Git, Node.js e Ollama.
2. No PowerShell, execute `git clone https://github.com/felipesiqueiracloss0609-pixel/Buscador-Marketplace.git` e depois `cd Buscador-Marketplace`.
3. Execute `npm install`.
4. Execute `npx playwright install chromium`.
5. Inicie o Ollama e baixe um modelo de visão nele.
6. Execute `npm start` e abra `http://127.0.0.1:4317`.
7. No painel, ajuste o nome do modelo e as consultas. Clique em **Abrir sessão do Facebook**, entre manualmente e depois inicie uma varredura.

Os dados da aplicação ficam em `%LOCALAPPDATA%\BuscadorMarketplace` (banco, perfil de navegador e capturas selecionadas). Essa pasta não é enviada ao GitHub.

Para iniciar o agente automaticamente ao entrar no Windows, execute `scripts\install-startup-task.ps1` no PowerShell. O servidor local mantém os horários agendados configurados no painel (padrão: 08:00 e 20:00); o computador precisa estar ligado e o Ollama precisa estar ativo nesses horários. Para remover a inicialização automática, execute `scripts\remove-startup-task.ps1`.

## Privacidade e limites da primeira versão

- A senha do Facebook não é solicitada nem armazenada pelo aplicativo.
- A janela usa um perfil dedicado e persistente, com cookies locais da sessão iniciada pelo usuário.
- As imagens analisadas são enviadas apenas ao serviço local do Ollama configurado no painel.
- O Marketplace muda com frequência. A leitura visual e os seletores podem exigir ajustes quando a página mudar.
- “Preço observado” significa preço anunciado. Só dados de venda marcados manualmente serão usados como histórico de preço realizado.
- A coleta automática usa os horários locais configurados e só funciona enquanto o agente está rodando no Windows.
- A notificação nativa depende de a tarefa estar rodando na sessão Windows do usuário conectado.

## Estrutura

- `src/server.mjs`: servidor local e API do painel
- `src/db.mjs`: SQLite local e persistência
- `src/browser.mjs`: perfil persistente do Playwright
- `src/scanner.mjs`: rolagem, capturas e catalogação
- `src/vision.mjs`: integração com modelo de visão local via Ollama
- `public/`: painel visual

