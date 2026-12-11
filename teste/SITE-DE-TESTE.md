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
