# Site de teste do BI

- Endereço: https://am-energia-teste.vercel.app (projeto `am-energia` na Vercel, time RL ADVOGADOS)
- Publica sozinho a cada push no branch `teste`. Pushes em outros branches são ignorados pela Vercel.
- Abre direto, SEM LOGIN, com clientes FICTÍCIOS (`teste/dados-ficticios.json`). Não fala com o banco de verdade:
  `teste/bi-teste.js` troca o Supabase por um banco falso no navegador (o que for salvo fica só naquele navegador;
  botão "Recomeçar teste" volta ao início). Drive, script do Google, WhatsApp e Asaas são simulados.
- `teste/bi-teste.js` só age em *.vercel.app ou localhost; no site oficial não faz nada.
- Fluxo: mudança vai para `teste` → usuário confere no site de teste → aprovado, entra no `main` (site oficial no GitHub Pages).
- Os fictícios são gerados de uma amostra do banco SÓ com campos de situação/datas; nome, CPF, telefone, endereço, Pix,
  processo e pasta são inventados.

## Sistema novo (em teste desde 24/12/2026)

- O endereço de teste abre em `novo.html` (5 etapas no topo + card lateral). O sistema atual continua em `/?atual=1`.
- Arquivos: `novo.html`, `novo.css`, `novo.js`, `novo-convites.js` (convites em PDF) e `novo-recorte.js` (recorte automático); os dois últimos copiados do `index.html`.
- `novo.js` só funciona no site de teste (`window.QE_TESTE`). No site oficial mostra um aviso e não acessa o banco.
- Campos novos em `clientes.data`: `listaEnviadaEm`, `confirmouEm`, `execucaoEm`, `alvaraEm`, `recebidoEm`, `valorRecebido`.
- Antes de ir para o `main`: aprovação do Thiago, login na página nova e conferência dos campos novos no banco.
