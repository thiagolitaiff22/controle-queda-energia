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

## Protocolo no sistema novo

- Documentação ok leva o cliente sozinho do Cadastro para o Protocolo (`conferidos` em `novo.js`). Documento que ninguém conferiu ("Conferir") segura no Cadastro.
- A petição sai sozinha quando nome, CPF, endereço, UC e período estão completos (sem pasta no Drive, ela é criada na hora), e é refeita se um desses dados mudar.
- Renovação: o período começa, no mínimo, no dia seguinte ao protocolo da última ação que cobrou um período. Se o cliente FALTOU, aquela ação não conta e o período pode ser pedido de novo.
- 24/12: o robô está DESLIGADO (`ROBO = false` em `novo.js`) até resolver o acesso ao PROJUDI. O protocolo é feito à mão e o número é lançado um a um ou em "Lançar números em lote". Os itens abaixo valem para quando ele for ligado.
- Protocolar é sempre com clique ("Protocolar em massa" ou "Protocolar" na linha). O robô (`novo-robo.js`) usa as mesmas mensagens da extensão (`extensao-projudi/protocolo.js`).
- No teste, a aba do PROJUDI é `teste/projudi-simulado.html`. Ela tem um botão para simular um problema. `novo?rapido=1` acelera a simulação.
- Antes de usar de verdade: ensaio no PROJUDI (a extensão só preenche a primeira tela), `google/campo.gs` publicado (o pacote de PDFs aceita os nomes das pastas e busca RG/CPF na pasta da ação anterior) e login na página nova.

## Saídas para o cliente não ficar preso (24/12)

- Card: "Tirar número" (processo errado), "Corrigir datas da execução" e "Desfazer pagamento" (exige motivo, guardado em `pagamentosDesfeitos`).
- Audiência adiada sem data nova volta para "Esperando a pauta". O filtro de mês tem "Todos".
- "há N dias" aparece quando a situação passa do prazo normal (`NORMAL` em `novo.js`).
- Configurações > "Cadastros descartados" devolve um cadastro para a lista.
- Cadastro: botão "Filtrar" com lista (Thiago não quis abas expostas) por documento pendente (RG, CPF, procuração, talão). Pendente = "Falta" ou "Conferir"; "Já temos" (renovação) não conta.
- Topo (24/12, pedido do Thiago): o TÍTULO da etapa fica ao lado da logo; as etapas ficam na linha de baixo, com os botões da etapa à direita na mesma linha.
- Filtro em lista ("Filtrar") em todas as etapas. O botão de lote aparece acima da tabela quando o filtro certo está ligado.
- "Cobrar documentos" (Cadastro e card): mensagem pronta com o que falta; marca `cobradoEm`. Texto em Configurações (`config.novo_sistema.waCobra`).
- "Baixar documentos" (card e "Lançar número"): usa a ação `pacote` do `google/campo.gs` (publicar o script antes do oficial). No teste os PDFs são de mentira.
- Pagamento por audiência (mês): a entrada mostra um cartão por audiência; dentro dela, etapas com lista (`PASSOS`): Sentença, Renovação, Documentos, Pix, Pagar e Pago, e à parte Faltaram, Não quiseram renovar e Improcedentes. Cada cliente fica só na etapa da primeira pendência (`passoDe`). A audiência aparece quando tem pauta já realizada e vai sozinha para "Encerradas" quando não sobra ninguém em `ABERTO`.
