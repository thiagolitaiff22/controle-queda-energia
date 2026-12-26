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

## Sistema novo (no oficial desde 24/12/2026)

- `index.html` é o sistema novo (5 etapas no topo + card lateral). O antigo saiu do site e está guardado no branch `sistema-antigo`.
- Arquivos: `index.html`, `novo.css`, `novo.js`, `novo-acesso.js` (login), `novo-config.js` (logins da equipe, prospectadores, aplicativo, indicações, mensagens), `novo-convites.js`, `novo-recorte.js` e `novo-robo.js` (desligado). `novo.html` só leva para `./`.
- Campos novos em `clientes.data`: `listaEnviadaEm`, `confirmouEm`, `execucaoEm`, `alvaraEm`, `recebidoEm`, `valorRecebido`, `cobradoEm`, `peticaoReservaEm`.
- Tarefas automáticas (petição e conferência das pastas das renovações) usam a função `cliente_reservar` do banco, para só um computador fazer cada uma.
- `?leitura=1`: abre com os dados reais sem gravar nem criar nada. `?login=1` (só no teste): mostra a tela de entrada.
- `liberadoPagar` = o Thiago autorizou pagar sem renovação ou talão. Cliente já pago conta como procedente mesmo sem sentença lançada.

- Toda lista de clientes tem o botão "Pasta" no canto direito da linha (Thiago, 24/12; `btPasta` em `novo.js`). Ação sem pasta ligada abre a de outra ação do mesmo CPF; sem nenhuma, o botão fica apagado.

- Foto do cliente no círculo da lista e no card, recortada no rosto (Thiago, 24/12): `novo-rosto.js` recorta e `novo-rosto-calculo.js` acha o rosto fora da tela (`vendor/pico.js` + `vendor/rosto.bin`, MIT), uma vez por foto em cada navegador (posição guardada em `localStorage['am-rosto-1']`). `buscarFotos` só busca as fotos das linhas na tela. Sem foto, ficam as iniciais.

- Bairro: `bairros.js` tem a lista única de bairros e comunidades, usada pelo sistema e pelo aplicativo (Thiago, 24/12: "escrever e já aparecer para selecionar"). Fora da lista só com o toque em "Usar". Endereço antigo que ninguém mexeu não é alterado. Lugar novo: acrescentar em `LISTA` e gerar APK para chegar aos celulares.

## Protocolo no sistema novo

- Duas fases (Thiago, 24/12): "Protocolar" (`#protocolo`, sem número de processo) e "Protocolados" (`#protocolados`, com processo e sem audiência marcada). Ficam em `ET.protocolo.fases`; cada uma tem colunas, botões e filtro próprios. Quando a audiência é marcada, o cliente vai para Audiência.

- Documentação ok leva o cliente sozinho do Cadastro para o Protocolo (`conferidos` em `novo.js`). Documento que ninguém conferiu ("Conferir") segura no Cadastro.
- A petição SÓ é criada com clique ("Gerar petição" na linha ou em lote no filtro "Falta petição"). Nunca sozinha: em 24/12 ela saiu sozinha para 55 clientes no oficial e o Thiago não queria. `petFila` guarda quem foi clicado; o banco nega a reserva das páginas antigas (SQL 47). Se um dado mudar, volta para "Falta petição".
- Cadastro: na renovação o RG e o CPF aparecem como "Já temos", menos quando `rgCpfSt = 'naoTem'` (já se olhou no Drive e não havia). Aí aparece "Falta" e entra na cobrança do WhatsApp. Não segura o cliente no Cadastro.
- Período: cada cliente tem o seu, informado por uma pessoa em "Definir período" (uma linha por cliente). A data "usar dd/mm" é só atalho (dia seguinte ao último protocolo). Período que repete dia já pedido não vale e volta para "Falta período".
- Audiência em duas fases (Thiago, 25/12), no desenho do Pagamento: `#avisos` (audiência que ainda não aconteceu: falta avisar, avisados sem resposta, confirmaram) e `#resultados` (falta lançar, conclusos, ausências, improcedentes, procedentes). As três telas usam `PAINEL` em `novo.js`. O cliente passa sozinho de Avisos para Resultados quando a hora da audiência passa. Sem cartões de entrada (ele não quis os "balõezões"): abre na audiência em andamento e troca de mês no seletor em cima do gráfico (`direto`). No Pagamento os cartões continuam. O robô que lê as pautas no PROJUDI fica para depois.
- Dados fictícios: 20 clientes `fic-mar27-*` com audiência em março de 2027, para a aba Avisos.
- Toda lista mostra nome e CPF embaixo; o número do processo fica em coluna própria (Protocolados) e no card. "Renovação/Novo" só existe antes de protocolar (Thiago, 24/12).
- Em Protocolar, clicar no período (ou em "Definir") abre a janela para informar ou alterar; mudar o período faz a petição pronta voltar para "Falta petição".
- Contagem dos 6 meses (`seis`, `seisHtml`, `seisProc`): o juízo reconhece os R$ 2.000 quando o período inteira 6 meses. A tela mostra "5 meses e 2 dias"; o dia em que completa 6 aparece em "Definir período" e ao passar o mouse. Depois de protocolar, conta até o dia do protocolo (`perProc`, `seisProc`); com menos de 6 meses e audiência por vir os meses ficam em laranja, sem a palavra "aditar" (Thiago pediu só os meses; filtro "Precisa aditar" em Protocolados e Audiência). "Lançar aditamento" no card grava `aditadoEm`: o período passa a contar até ele e a renovação seguinte começa depois dele. Só mostra; não grava nem define período.
- Publicação (Thiago, 24/12): primeiro só no branch `teste`; no `main` só depois do ok dele.
- UC e endereço em branco usam os da ação anterior (`ef`). Se o número da casa mudou, pede para conferir a UC.
- Renovação: o período começa, no mínimo, no dia seguinte ao protocolo da última ação que cobrou um período. Se o cliente FALTOU, aquela ação não conta e o período pode ser pedido de novo.
- 24/12: o robô está DESLIGADO (`ROBO = false` em `novo.js`) até resolver o acesso ao PROJUDI. O protocolo é feito à mão e o número é lançado um a um (card do cliente) ou no botão "Protocolar" do topo (era "Lançar números"; nome pedido pelo Thiago, porque é ali que o robô vai entrar), que lista todos a protocolar, com ou sem petição pronta. A coluna da lista abre a PASTA do cliente, não a petição. Os itens abaixo valem para quando ele for ligado.
- Protocolar é sempre com clique ("Protocolar em massa" ou "Protocolar" na linha). O robô (`novo-robo.js`) usa as mesmas mensagens da extensão (`extensao-projudi/protocolo.js`).
- No teste, a aba do PROJUDI é `teste/projudi-simulado.html`. Ela tem um botão para simular um problema. `?rapido=1` acelera a simulação.
- Antes de usar de verdade: ensaio no PROJUDI (a extensão só preenche a primeira tela), `google/campo.gs` publicado (o pacote de PDFs aceita os nomes das pastas e busca RG/CPF na pasta da ação anterior).

## Saídas para o cliente não ficar preso (24/12)

- Card: "Tirar número" (processo errado), "Corrigir datas da execução" e "Desfazer pagamento" (exige motivo, guardado em `pagamentosDesfeitos`).
- Audiência adiada sem data nova volta para "Esperando a pauta". O filtro de mês tem "Todos".
- "há N dias" aparece quando a situação passa do prazo normal (`NORMAL` em `novo.js`). Não aparece no Cadastro nem em "Protocolar" (pedidos do Thiago, 24/12).
- Configurações > "Cadastros descartados" devolve um cadastro para a lista.
- Cadastro: botão "Filtrar" com lista (Thiago não quis abas expostas) por documento pendente (RG, CPF, procuração, talão). Pendente = "Falta" ou "Conferir"; "Já temos" (renovação) não conta.
- Topo (24/12, pedido do Thiago): o TÍTULO da etapa fica ao lado da logo; as etapas ficam na linha de baixo, com os botões da etapa à direita na mesma linha.
- Filtro em lista ("Filtrar") em todas as etapas. O botão de lote aparece acima da tabela quando o filtro certo está ligado.
- "Cobrar documentos" (Cadastro e card): mensagem pronta com o que falta; marca `cobradoEm`. Texto em Configurações (`config.novo_sistema.waCobra`).
- "Baixar documentos" (card e "Lançar número"): usa a ação `pacote` do `google/campo.gs` (publicar o script antes do oficial). No teste os PDFs são de mentira.
- Pagamento por audiência (mês): a entrada mostra um cartão por audiência; dentro dela, painel à esquerda com o gráfico e as situações (`GRUPOS`) e, à direita, a lista da situação escolhida. Cada cliente fica em um grupo só (`grupoDe`). A audiência aparece quando tem pauta já realizada e vai sozinha para "Encerradas" quando não sobra ninguém em `ABERTO`.

## Dashboard (24/12, modelo 3 escolhido pelo Thiago)

- É a primeira tela (`#dashboard`; a logo também leva a ela). As etapas do topo não têm mais número de ordem.
- `dashboardHtml` em `novo.js`: totais, cadastros e protocolos dos últimos 6 meses, cadastros por prospectador, resultado das duas últimas audiências e pendentes por etapa.
- Todo número abre a lista de quem está nele: `#ver/<tipo>/<valor>` (tipos em `VER`: cad, prot, ganhas, pagos, prosp, aud). Tipo novo = uma linha em `VER`.
- "Clientes" conta pessoas (CPF); os outros números contam ações, porque quem renovou tem mais de uma.

## Filtro das etapas (24/12, pedido do Thiago)

- "Filtrar" abre um painel com grupos que se combinam: Documentação (no Cadastro) ou Situação, Cliente (novo ou renovação), Bairro e Prospectador. No mesmo grupo vale qualquer um marcado; entre grupos, todos. O que está ligado aparece acima da tabela.
- Grupo novo = uma linha em `FIL` (`novo.js`). As quantidades já consideram os outros grupos marcados.
- `bairroTxt` junta as formas de escrever o mesmo bairro (`LUGAR` e `BAIRRO`) e usa o nome da comunidade na zona rural. Sem endereço, vale o da outra ação do cliente.
- Cobrar documentos, completar, marcar procedentes e iniciar execuções em lote valem só para a lista filtrada.
- Apto para protocolar (regra do Thiago, 24/12): RG, CPF, procuração, talão e petição na pasta DESTA ação (`naPasta`/`faltaPasta`). Na renovação o RG e o CPF costumam estar só na pasta da ação anterior ("Pasta antiga"): o botão "Conferir" (um ou em lote) só olha a pasta do cliente; sem RG/CPF lá, vira "Anexar". O sistema NÃO copia PDF da ação anterior: os antigos misturam RG com procuração e talão velhos (em 24/12 a separação foi feita página por página, com conferência de nome e CPF).

## Avisos: colunas e foto no convite (25/12)

- Avisos mostra foto, nome e CPF, WhatsApp, endereço (só a rua), bairro (chip colorido, cor fixa por bairro) e data com horário da audiência (chip colorido, uma cor por dia).
- O convite em PDF leva a foto do cliente ao lado do nome, já recortada no rosto (`fotosProntas` no novo.js espera os recortes). Quem não tem foto sai com o convite de antes.
- As "fotos" dos clientes fictícios de março de 2027 são desenhos.

## Execução: Em andamento e Finalizados (25/12)

- Cliente já pago sai de "Em andamento" e vai para "Finalizados" (`execFim` no novo.js), mesmo sem as datas de execução, alvará e recebimento. É só leitura: nada é gravado, e desfazer o pagamento devolve o cliente.
- Exceção: se a execução foi iniciada no sistema e o cliente foi pago antes, fica em andamento até lançar o "Recebido".

## Audiências: um lugar só (25/12, substitui as abas Audiência, Execução e Pagamento)

- Topo: Dashboard, Cadastro, Protocolo, Audiências. Ao lançar a pauta, o cliente entra na audiência do mês dele.
- Cada cliente fica em UMA etapa (`filaDe` no novo.js): Avisos > Resultados > Execução (até lançar o dinheiro recebido) > Pagamento > Finalizados.
- Fora da fila, sem segurar a finalização: Conclusos (com a sentença voltam para a Execução), Ausências e Improcedentes.
- A audiência fica "Finalizada" sozinha quando não sobra ninguém nas quatro etapas. Nada é gravado para isso.
- `FILA` define colunas, situações e botões de cada etapa. "Lançar dinheiro recebido" grava `recebidoEm` e `valorRecebido` de vários clientes.
- Endereços: #audiencias, #avisos, #resultados, #execucao, #pagamento, #conclusos, #ausencias, #finalizados.
