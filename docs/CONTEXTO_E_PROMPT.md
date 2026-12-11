# Contexto completo e prompt para o próximo chat

Este documento leva para outro chat as decisões relevantes da conversa e o estado atual do código. O resumo é técnico; credenciais e dados locais não devem ser copiados para o repositório.

## Resumo da conversa

### Como a ideia evoluiu

A conversa começou com uma busca por oportunidades de renda ativa fora do negócio atual de lanches. As primeiras ideias de alimentação foram descartadas. A direção escolhida passou a ser um sistema de pesquisa de oportunidades no Facebook Marketplace, inspirado no acompanhamento de leilões do Zygor para World of Warcraft: observar anúncios ao longo do tempo, registrar preços, encontrar itens potencialmente abaixo do padrão e destacar oportunidades para ação humana.

### Resultado desejado

- Procurar anúncios num raio definido pelo usuário e em cidades adjacentes.
- Catalogar item, preço anunciado, localização, link e observações repetidas.
- Comparar produtos semelhantes, acompanhar mudanças de preço e estimar um teto de compra.
- Destacar anúncios que possam deixar pelo menos R$ 300 de margem mínima, configurável depois.
- Notificar o usuário e permitir abrir o anúncio. A compra, conversa com vendedor, reforma e revenda são manuais.
- O objetivo é uso próprio num PC Windows, sem depender de um chat de IA aberto durante cada varredura.

### Decisões de produto e experiência

- **Execução:** painel web servido localmente no próprio PC, em vez de nuvem ou serviço pago. O painel abre em `http://127.0.0.1:4317`; ainda não há `.exe`.
- **Visual:** o usuário escolheu “Mesa de oportunidades”: fila de anúncios à esquerda e análise do selecionado à direita.
- **Busca:** termos, raio, cidades, margem e outros limites são configurações do programa, não decisões para o brainstorm inicial.
- **Frequência:** duas varreduras diárias, inicialmente 08:00 e 20:00, ajustáveis no painel. O Agendador do Windows inicia o agente ao entrar na sessão; o PC precisa estar ligado e o agente ativo.
- **Controle humano:** o programa informa e organiza; não manda propostas, não conversa nem compra.
- **Interface:** preferir seletores, botões e opções claras a pedir que o usuário escreva respostas longas.

### De onde vem a IA e como observa

- A IA **não é este chat** e não fica embutida no código. A proposta escolhida é Ollama rodando localmente no computador, sem API paga.
- Playwright abre um perfil de navegador dedicado e persistente. O usuário faz o primeiro login manualmente nessa janela; a senha não é solicitada nem armazenada. Cookies ficam no perfil local e podem exigir novo login se expirarem.
- O coletor abre buscas, rola a página e captura telas. Ele também lê links e texto visíveis para ajudar a associar os dados do modelo ao anúncio correto.
- O modelo de visão extrai título, preço, categoria, condição e localização. O código trata deduplicação, histórico e cálculos; IA não decide compra.
- Capturas temporárias são removidas; capturas de anúncios identificados podem ser mantidas localmente conforme configuração.

### Dados e privacidade

- SQLite, configurações, logs, capturas selecionadas e perfil do navegador ficam em `%LOCALAPPDATA%\BuscadorMarketplace`.
- Essa pasta não deve ser colocada no GitHub. Não subir cookies, senha, perfil persistente, banco pessoal ou capturas privadas.
- O usuário autorizou que **o código-fonte** fique no repositório público indicado abaixo.
- Há exportação manual de dados em JSON e CSV; o JSON exclui o caminho da captura e não leva o perfil/cookies do navegador.

## Estado atual do repositório

- Repositório público: [felipesiqueiracloss0609-pixel/Buscador-Marketplace](https://github.com/felipesiqueiracloss0609-pixel/Buscador-Marketplace), branch `main`.
- Leia primeiro [`README.md`](../README.md) para instalação e [`RETOMADA.md`](RETOMADA.md) para a lista curta de tarefas.
- Código Node.js ESM com painel HTML/CSS/JS, servidor HTTP local, `node:sqlite`, Playwright e integração REST com Ollama.
- Requisito declarado: Node.js 22.13+, npm, Chromium do Playwright e Ollama com modelo de visão adequado ao hardware.
- Há configuração de consultas, raio, cidades, margem mínima, modelo e telas por consulta; históricos de preço, feedback de compra/reparo/venda, logs JSONL, notificações do Windows, exportação CSV/backup JSON e scripts de tarefa do Windows.
- A referência atual usa a mediana dos preços pedidos de pelo menos três anúncios comparáveis observados nos últimos 60 dias. O teto é essa mediana menos a margem mínima. É um sinal exploratório: preço anunciado não é preço vendido e o cálculo ainda não desconta reparos, deslocamento ou outros custos.
- A contagem de vendas é apenas das vendas que o usuário registrar. Ainda não há medida confiável de demanda externa.
- Foi feita verificação de sintaxe; o navegador, o login, a leitura real do Marketplace, os avisos e a agenda **não** foram testados no PC hospedeiro.

## Pendências conhecidas

1. **Localização:** raio e cidades adjacentes são salvos, mas ainda não filtram os resultados. Implementar a ligação aos controles/localização reais do Marketplace e validar na sessão hospedeira.
2. **Validação real:** instalar dependências no PC, autenticar manualmente, testar rolagem, capturas, links, preços, deduplicação e sessão persistente; ajustar o coletor às páginas reais.
3. **Economia da operação:** adicionar custos configuráveis (reparo, deslocamento e outros) antes de chamar o valor de lucro líquido. Manter preços pedidos separados de vendas concluídas.
4. **Demanda:** só adicionar uma métrica se houver sinal observável e explicável; não tratar quantidade de anúncios como demanda comprovada.
5. **Windows:** validar Agendador, Ollama em horários programados e notificação nativa na sessão do usuário.
6. Seleção do modelo Ollama depende de memória/GPU do PC hospedeiro. Não escolher modelo pesado até conhecer o hardware.

## Prompt pronto para copiar e colar

```text
Você vai continuar o desenvolvimento de um projeto existente, o Buscador Marketplace. Não reinicie o brainstorm nem repita perguntas já respondidas.

Repositório: https://github.com/felipesiqueiracloss0609-pixel/Buscador-Marketplace (público, branch main). Clone/abra esse repositório no computador atual e leia primeiro README.md, docs/RETOMADA.md e docs/CONTEXTO_E_PROMPT.md. Inspecione o estado atual dos arquivos antes de editar; não suponha que o histórico anterior está disponível.

Objetivo: painel web local no Windows que acompanha anúncios do Facebook Marketplace e destaca possíveis oportunidades de compra e revenda para avaliação humana. A interface escolhida é “Mesa de oportunidades”: fila à esquerda e análise do anúncio à direita.

Decisões já tomadas:
- Rodar no PC local, como site em http://127.0.0.1:4317; não migrar para nuvem nem exigir que um chat de IA fique aberto.
- Playwright controla um perfil de navegador dedicado e persistente. Primeiro login no Facebook é manual. Nunca peça, leia, grave ou envie a senha do usuário.
- Ollama local analisa capturas de tela; não usar API paga como requisito. Escolher modelo apenas após considerar o hardware do PC.
- O coletor rola a página, captura telas e associa a extração visual a links/texto observados.
- Duas varreduras ao dia, horários ajustáveis; Windows Task Scheduler inicia o agente ao entrar no Windows.
- O sistema somente cataloga, calcula e alerta. Não envia mensagens, ofertas nem compras.
- Dados, cookies, perfil, capturas e SQLite ficam em %LOCALAPPDATA%\BuscadorMarketplace e nunca devem entrar no GitHub. O repositório contém código e documentação, não dados pessoais.
- Priorizar controles selecionáveis e instruções diretas; evitar brainstorm amplo ou formulários que peçam respostas longas.

Estado importante: raio e cidades adjacentes aparecem nas configurações, mas ainda não filtram os resultados. A referência de preço atual é baseada em anúncios pedidos, não vendas; requer pelo menos três comparáveis observados em até 60 dias. O teto subtrai a margem mínima configurada, mas ainda não desconta reparo/deslocamento. Vendas são as que o usuário registrar. Não afirmar que isso mede demanda real.

O README contém a instalação. O PC hospedeiro não estava disponível quando a base foi escrita; portanto login, seletores reais, Ollama, notificações e agendamento ainda não foram validados. Se esse PC continuar indisponível, avance no que for independente e deixe claro qual passo exige a sessão real. Quando depender de ação minha, faça primeiro todo o trabalho independente e peça somente a informação ou ação indispensável. Não pare apenas para perguntar preferência já decidida.

Mantenha a conversa focada no desenvolvimento do software. Não reabra ideias descartadas de negócios de alimentação. Não revele nem solicite credenciais. Faça alterações pequenas e coerentes, atualize a documentação e informe exatamente o que foi implementado, o que foi verificado e o que ainda depende do computador hospedeiro.

Comece lendo os três documentos indicados e auditando a branch main. Depois continue pelo item de maior prioridade que não dependa de login ou dados que ainda não forneci; se localização exata for indispensável, primeiro avance a estrutura de configuração e só então peça essa informação.
```
