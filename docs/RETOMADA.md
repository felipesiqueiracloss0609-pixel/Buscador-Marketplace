# Retomada do Buscador Marketplace

Este arquivo resume o estado técnico do projeto para continuar o trabalho em outro computador sem depender do histórico do chat.

Para o resumo mais amplo da conversa e um prompt pronto para copiar em um chat novo, consulte [`CONTEXTO_E_PROMPT.md`](CONTEXTO_E_PROMPT.md).

## Fonte de verdade

- Repositório: https://github.com/felipesiqueiracloss0609-pixel/Buscador-Marketplace
- Branch: `main`
- O repositório é público, conforme autorizado pelo proprietário.
- Instalação: seguir o `README.md`.

## Objetivo e decisões já tomadas

- Aplicação pessoal com painel web servido localmente no Windows.
- Dados de anúncios e configurações em SQLite/JSON dentro de `%LOCALAPPDATA%\BuscadorMarketplace`, fora do repositório.
- Perfil de navegador Playwright separado e persistente. A primeira autenticação no Facebook é manual; o programa não pede nem grava a senha.
- Ollama local recebe capturas de tela para extrair informações dos anúncios.
- Duas varreduras por dia, por padrão às 08:00 e 20:00; uma tarefa do Agendador do Windows inicia o agente ao entrar na conta.
- Compras, mensagens e negociações continuam manuais.

## O que está implementado

- Painel de fila, histórico, resultados e configurações.
- Captura por rolagem, leitura visual com Ollama, deduplicação e histórico de preços observados.
- Registro manual de etapas: observando, oferta feita, comprado, em reparo, vendido ou descartado.
- Sinal potencial quando o preço anunciado fica abaixo da mediana de pelo menos três anúncios semelhantes observados nos últimos 60 dias, menos a margem mínima configurada.
- Aviso do Windows para um novo sinal potencial, logs locais, exportação CSV e backup JSON.
- Script para instalar/remover a tarefa de inicialização do agente.

## Limitações conhecidas

- **Raio e cidades adjacentes ainda são salvos nas configurações, mas não são aplicados pelo coletor.** A localização precisa ser ligada aos controles reais do Marketplace e validada na sessão do computador hospedeiro.
- A mediana é de preços pedidos, não de vendas concluídas. O teto não desconta reparos, deslocamento ou outros custos.
- Contagem de vendas vem apenas dos resultados que o usuário registrar; ainda não há medida confiável de demanda externa.
- A leitura visual, os avisos nativos e os horários agendados ainda não foram testados no PC hospedeiro.
- O painel é um site local; não foi empacotado como `.exe`.

## Próxima sessão no PC hospedeiro

1. Clonar `main` e seguir os passos de instalação do `README.md`.
2. Instalar Ollama e escolher um modelo de visão compatível com o hardware disponível.
3. Iniciar o painel, configurar o modelo e os termos de busca.
4. Abrir a janela dedicada do Facebook e autenticar manualmente.
5. Validar uma varredura real: links, títulos, preços, localização, captura de tela e persistência da sessão.
6. A partir da página real, implementar e validar raio/localização/cidades adjacentes.
7. Ajustar o Agendador do Windows e confirmar notificações e logs.

Não adicionar cookies, perfil do navegador, senha ou banco local ao GitHub.
