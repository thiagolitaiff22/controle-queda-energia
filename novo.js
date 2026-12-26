/* SISTEMA AM ENERGIA.
   5 etapas no topo (Cadastro, Protocolo, Audiência, Execução, Pagamento) e um card lateral por cliente.
   Usa os mesmos campos do sistema atual. Campos novos em clientes.data:
   listaEnviadaEm, confirmouEm, execucaoEm, alvaraEm, recebidoEm, valorRecebido.
   Documentos ok levam o cliente sozinho ao Protocolo, onde a equipe define o período e clica para gerar a petição; protocolar é à mão no PROJUDI e o número é lançado aqui.
   O robô (novo-robo.js) está pronto e desligado (ROBO = false) até resolver o acesso ao PROJUDI. */
(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const cfg = window.QE_CONFIG || {};
  const SB = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });

  const LEITURA = /[?&]leitura=1/.test(location.search);   // ?leitura=1: abre com os dados reais sem gravar nem criar nada (conferência)

  /* ===== textos, datas e números ===== */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const dig = s => String(s || '').replace(/\D/g, '');
  const p2 = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const hoje = () => iso(new Date());
  const agora = () => new Date().toISOString();
  const dia = s => { s = String(s || ''); return s.length > 10 ? iso(new Date(s)) : s; };        // data com hora vira a data local
  const br = s => { const p = dia(s).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; };
  const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const valorDe = s => { s = String(s || '').replace(/[^\d,.]/g, ''); return Number(s.indexOf(',') >= 0 ? s.replace(/\./g, '').replace(',', '.') : s.replace(/\.(?=\d{3}(\D|$))/g, '')) || 0; };
  const nomeP = n => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\s(De|Da|Do|Dos|Das|E)(?=\s)/g, m => m.toLowerCase());
  const cpfOk = v => { const d = dig(v); if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false; for (let t = 9; t < 11; t++){ let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); if ((s * 10 % 11) % 10 !== +d[t]) return false; } return true; };
  const mCpf = v => dig(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})(\d{1,2})$/, (m, a, b) => dig(v).length > 9 ? a + '-' + b : m);
  const foneD = v => { let d = dig(v); if (d.length >= 12 && d.slice(0, 2) === '55') d = d.slice(2); return d.replace(/^0/, '').slice(0, 11); };
  const mTel = v => { const d = foneD(v); if (d.length < 3) return d; const c = d.length > 10 ? 7 : 6; return '(' + d.slice(0, 2) + ') ' + d.slice(2, c) + (d.length > c ? '-' + d.slice(c) : ''); };
  const temTel = r => foneD(r.contato).length >= 10;
  const mProc = v => { const d = dig(v).slice(0, 20); return [d.slice(0, 7), d.slice(7, 9), d.slice(9, 13), d.slice(13, 14), d.slice(14, 16), d.slice(16)].reduce((s, p, i) => p ? s + (i ? (i === 1 ? '-' : '.') : '') + p : s, ''); };
  const MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const mesTxt = (ym, ano) => ym === '*' ? 'todos os meses' : MES[+ym.slice(5, 7) - 1] + (ano ? ' de ' + ym.slice(0, 4) : '');
  const url = u => /^https:\/\//i.test(String(u || '')) ? String(u) : '';
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);

  /* ===== dados ===== */
  const E = { rows: [], prosp: [], cfg: {}, eu: '', nome: '', equipe: [], pronto: false, etapa: 'cadastro', fil: {}, mes: {}, busca: '', max: 150, grupo: '', card: null, acao: null, ctx: '' };
  let porId = {}, porCpf = {};
  function indexar(){
    porId = {}; porCpf = {};
    E.rows.forEach(r => { porId[r.id] = r; if (r.descartado) return; const d = dig(r.cpf); if (d.length === 11) (porCpf[d] = porCpf[d] || []).push(r); });
  }
  async function lerTudo(t){
    let l = [], de = 0;
    for (;;){
      const q = await SB.from(t).select('*').order('id').range(de, de + 999);
      if (q.error) throw q.error;
      l = l.concat(q.data); if (q.data.length < 1000) return l; de += 1000;
    }
  }
  const linhaDe = x => { const d = Object.assign({ id: x.id }, x.data || {}); if (d.fotoCliente){ d.temFoto = true; delete d.fotoCliente; } if (/[A-ZÀ-Ý]{2}/.test(d.nome) && d.nome === d.nome.toUpperCase()) d.nome = nomeP(d.nome); return d; };   // o aplicativo manda o nome em maiúsculas
  async function gravar(id, campos){
    if (LEITURA) throw new Error('Modo só leitura: nada foi gravado.');
    campos = Object.assign({ atualizadoEm: agora() }, campos);
    const q = await SB.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: id, p_campos: campos });
    if (q.error) throw new Error('Não foi possível salvar. Confira a internet e tente de novo.');
    if (porId[id]) Object.assign(porId[id], campos);
  }
  // grava em um ou vários clientes e oferece Desfazer (volta os campos ao que eram)
  async function salvar(lista, campos, msg){
    lista = [].concat(lista).map(r => porId[r.id] || r);
    const antes = [], feitos = [];
    try {
      for (let i = 0; i < lista.length; i += 8) await Promise.all(lista.slice(i, i + 8).map(async r => {
        const c = typeof campos === 'function' ? campos(r) : campos, a = {};
        Object.keys(c).forEach(k => { a[k] = r[k] === undefined ? null : r[k]; });
        await gravar(r.id, c); antes.push([r.id, a]); feitos.push(r.id);
      }));
    } finally { indexar(); desenhar(); }
    if (msg) toast(msg, async () => { for (const [id, a] of antes) await gravar(id, a); indexar(); desenhar(); toast('Desfeito.'); });
  }

  /* ===== regras ===== */
  const proc = r => String(r.processo || '').trim();
  const ref = r => String(r.protocolo || r.criadoEm || r.dataCadastro || '').slice(0, 10);
  const mesmos = r => porCpf[dig(r.cpf)] || [r];
  const novaAcao = r => dig(r.cpf).length !== 11 ? null : mesmos(r).filter(x => x.id !== r.id && (x.acaoAnteriorId === r.id || ref(x) > ref(r))).sort((a, b) => ref(b).localeCompare(ref(a)))[0] || null;
  const anterior = r => porId[r.acaoAnteriorId] || (dig(r.cpf).length !== 11 ? null : mesmos(r).filter(x => x.id !== r.id && proc(x) && ref(x) < (ref(r) || '9')).sort((a, b) => ref(b).localeCompare(ref(a)))[0]) || null;
  const renov = r => r.renovacao === true || !!anterior(r);
  const curu = r => mesmos(r).some(x => norm(x.endereco).indexOf('sebastiao do curumit') >= 0);
  const ganhou = r => r.resultado === 'parcial' || r.resultado === 'procedente' || (pago(r) && !perdeu(r) && !faltou(r));   // já recebeu: a sentença saiu, mesmo sem lançar
  const perdeu = r => r.resultado === 'improcedente' || r.resultado === 'extinto';
  const faltou = r => r.comparecimento === 'faltou' || r.resultado === 'ausente';
  const concl = r => !ganhou(r) && (r.resultado === 'aguardando' || !!r.concluso);
  const pago = r => !!(r.repasse && r.repasse.data) || r.pagamento === 'pago';
  // cliente pago encerra a execução, mesmo sem as datas (Thiago, 25/12); se a execução foi iniciada aqui, espera o dinheiro do escritório entrar
  const execFim = r => !!r.recebidoEm || (pago(r) && !r.execucaoEm && !r.alvaraEm);
  const passou = r => { const h = hoje(); if (r.audData !== h) return r.audData < h; const n = new Date(); return !!r.audHora && r.audHora <= p2(n.getHours()) + ':' + p2(n.getMinutes()); };
  const valorCli = r => Math.round((Number(r.valorCondenacao) > 0 ? Number(r.valorCondenacao) : 2000) * 50) / 100;   // metade da condenação (padrão: R$ 1.000)
  const pixErrado = r => r.formaReceber !== 'dinheiro' && !!r.pixErrado && !!r.pixChave && String(r.pixErradoChave || '') === String(r.pixChave);
  const terceiro = r => !!String(r.pixTitular || '').trim() && norm(r.pixTitular) !== norm(r.nome);
  const pixCopia = r => { const c = String(r.pixChave || '').trim(); return /^[\d\s().\/+-]+$/.test(c) ? dig(c) : c; };
  const DOC = { rg_frente: 'RG', cpf: 'CPF', procuracao: 'Procuração', luz: 'Talão de luz', cliente: 'Foto do cliente' };
  const docTxt = k => k === 'rg_frente' || k === 'cpf' ? DOC[k] : DOC[k].toLowerCase();
  const docsDe = r => renov(r) ? ['procuracao', 'luz'] : ['rg_frente', 'cpf', 'procuracao', 'luz'];
  function doc(r, k){   // 'ok' | 'falta' | 'tem' (já está na ação anterior) | '?' (ninguém conferiu)
    if (renov(r) && (k === 'rg_frente' || k === 'cpf')) return 'tem';
    if ((r.faltaDocs || []).indexOf(k) >= 0) return 'falta';
    if (r.docsCompletos === true || proc(r) || r.peticaoEm || (r.campoDocs || []).concat(r.pastaDocs || []).some(x => x === k || (k === 'rg_frente' && x === 'rg_verso'))) return 'ok';
    return '?';
  }
  // para protocolar, os documentos têm que estar na pasta DESTA ação; na renovação o RG e o CPF costumam estar só na pasta da ação anterior
  function naPasta(r, k){
    const d = doc(r, k); if (d !== 'tem' || proc(r)) return d;
    const deu = l => (l || []).some(x => x === k || (k === 'rg_frente' && x === 'rg_verso')), rg = l => (l || []).some(x => x === 'rg_frente' || x === 'rg_verso');
    // a leitura automática conta o CPF escrito na procuração; sem RG na pasta, "cpf" lido sozinho não é documento
    if (deu(r.campoDocs) || (deu(r.pastaDocs) && (k !== 'cpf' || rg(r.pastaDocs) || rg(r.campoDocs)))) return 'ok';
    return r.rgCpfSt !== 'naoTem' && (anterior(r) || {}).pastaId ? 'antiga' : 'falta';
  }
  const faltaPasta = r => ['rg_frente', 'cpf', 'procuracao', 'luz'].filter(k => naPasta(r, k) !== 'ok');
  // no Cadastro a renovação aproveita o RG e o CPF da ação anterior, menos quando já se olhou e não havia
  const docCad = (r, k) => r.rgCpfSt === 'naoTem' && doc(r, k) === 'tem' ? naPasta(r, k) : doc(r, k);
  const aPedir = r => ['rg_frente', 'cpf', 'procuracao', 'luz'].filter(k => docCad(r, k) === 'falta');
  const faltam = r => docsDe(r).filter(k => doc(r, k) === 'falta');
  const conferidos = r => docsDe(r).every(k => { const d = doc(r, k); return d === 'ok' || d === 'tem'; });

  /* petição: o que falta no cadastro, o período certo e se a petição pronta é a dos dados de hoje */
  const amanha = d => { const p = dia(d).split('-'); return iso(new Date(+p[0], +p[1] - 1, +p[2] + 1)); };
  // última ação que já cobrou um período; quando o cliente faltou, a ação acabou sem julgar e o período pode ser pedido de novo
  const cobrou = r => {
    const an = anterior(r), l = dig(r.cpf).length === 11 ? mesmos(r).filter(x => ref(x) < (ref(r) || '9')) : []; if (an && l.indexOf(an) < 0) l.push(an);
    return l.filter(x => x.id !== r.id && proc(x) && x.protocolo && !faltou(x)).sort((a, b) => ref(b).localeCompare(ref(a)))[0] || null;
  };
  // período é decisão de uma pessoa ("Definir período"); aqui só vale o que não repete dia já pedido na ação anterior
  // "até a presente data" na petição é o dia em que ela foi protocolada; com aditamento, o dia dele
  const ateDe = r => dia(r.aditadoEm || r.protocolo) || hoje();
  function periodo(r){ const c = cobrou(r), t = String(r.periodo || '').trim(), i = perLer(t).ini; return !i || (c && i <= ateDe(c)) ? '' : t; }
  function periodoSug(r){   // sugestão: renovação começa no dia seguinte ao último protocolo; quem faltou repete o período daquela ação
    const an = anterior(r), c = cobrou(r), t = String((an && faltou(an) && an.periodo) || '').trim();
    return c && !(perLer(t).ini > ateDe(c)) ? perUm(amanha(ateDe(c))) + ' ATÉ A PRESENTE DATA' : t;
  }
  const perTxt = t => { const p = perLer(t); return p.ini ? (p.cheio ? mesCurto(p.ini.slice(0, 7)) + '/' + p.ini.slice(0, 4) : br(p.ini)) + (p.fim ? ' a ' + br(p.fim) : ' até hoje') : ''; };
  // o juízo reconhece os R$ 2.000 quando o período inteira 6 meses (Thiago, 24/12): aqui só se conta, nada é gravado
  const maisMeses = (d, n) => { const p = d.split('-'), u = new Date(+p[0], +p[1] + n, 0).getDate(); return iso(new Date(+p[0], +p[1] - 1 + n, Math.min(+p[2], u))); };
  const contaMeses = (ini, ate) => { let n = 0; while (n < 600 && maisMeses(ini, n + 1) <= ate) n++; return n; };
  function seis(ini, fim){   // t: "5 meses e 2 dias"; f: "completa 6 meses em 21/03/2027" (só enquanto o período está correndo)
    if (!ini || ini > (fim || hoje())) return null;
    const ate = fim || hoje(), n = contaMeses(ini, ate), ok = n >= 6, d = Math.round((new Date(ate + 'T12:00') - new Date(maisMeses(ini, n) + 'T12:00')) / 864e5);
    return { n, ok, t: [n ? plural(n, 'mês', 'meses') : '', d || !n ? plural(d, 'dia', 'dias') : ''].filter(Boolean).join(' e '), f: ok || fim ? '' : 'completa 6 meses em ' + br(maisMeses(ini, 6)) };
  }
  const seisSmall = s => s ? '<small class="ha ' + (s.ok ? 'v' : 'c') + '"' + (s.f ? ' title="' + s.f[0].toUpperCase() + s.f.slice(1) + '"' : '') + '>' + s.t + '</small>' : '';
  const seisHtml = t => { const p = perLer(t); return seisSmall(seis(p.ini, p.fim)); };
  const seisCheio = s => seisSmall(s) + (s && s.f ? '<small class="ha c">6 meses em ' + s.f.slice(-10) + '</small>' : ''), seisDe = t => { const p = perLer(t); return seisCheio(seis(p.ini, p.fim)); };   // na janela, com a data em que completa
  // já protocolado: o período fecha no dia do protocolo (ou do aditamento). Menos de 6 meses e audiência por vir = precisa aditar (Thiago, 24/12)
  const perProc = r => { const p = perLer(r.periodo); return p.fim ? perTxt(r.periodo) : perTxt(r.periodo).replace('até hoje', 'a ' + br(ateDe(r))); };
  const seisProc = r => { const p = perLer(r.periodo); return p.ini ? seis(p.ini, p.fim || ateDe(r)) : null; };
  const aditar = r => { const s = proc(r) && !r.resultado && !(r.audData && passou(r)) && seisProc(r); return !!s && !s.ok; };
  const procHtml = r => { const s = seisProc(r); return s ? '<small class="ha ' + (s.ok ? 'v' : aditar(r) ? 'm' : 'c') + '">' + s.t + '</small>' : ''; };
  const cPer = w => ({ t: 'Período da ação', w, x: perProc, h: r => '<span class="pr">' + esc(perProc(r).replace(/\/20(\d\d)/g, '/$1')) + '</span>' + procHtml(r) });
  const deAlvaraes = e => /alvar[aã]es/i.test(String(e || '').normalize('NFC')) || /69\.?475/.test(e || '');
  // renovação: UC e endereço em branco valem os da ação anterior
  const ef = r => { const an = anterior(r), v = k => String(r[k] || '').trim() || String(an && an[k] || '').trim(); return Object.assign({}, r, { uc: v('uc'), endereco: v('endereco') }); };
  // endereço novo com outro número: a UC antiga pode não ser a desta casa
  const ucDuvida = r => { const an = anterior(r), n = e => dig(endSep(e).num); return !String(r.uc || '').trim() && !!an && (r.enderecoMudou === true || !!(n(r.endereco) && n(an.endereco) && n(r.endereco) !== n(an.endereco))); };
  function faltaDado(r0){
    const f = [], r = ef(r0);
    if (!String(r.nome || '').trim()) f.push('nome');
    if (!cpfOk(r.cpf)) f.push('CPF certo');
    if (!r.endereco) f.push('endereço'); else if (!deAlvaraes(r.endereco)) f.push('endereço de Alvarães');
    if (!r.uc) f.push('UC'); else if (ucDuvida(r0)) f.push('conferir a UC');
    if (!periodo(r) || perLer(periodo(r)).ini > hoje()) f.push('período');
    return f;
  }
  const chavePet = r0 => { const r = ef(r0); return [r.nome, r.cpf, r.endereco, r.uc, periodo(r0)].map(v => String(v || '').trim()).join('|'); };   // mesma chave do sistema antigo
  const olhando = new Set();   // clientes com a pasta sendo conferida agora
  const NAO_TEM = 'Não achei na pasta do cliente.';   // rgCpfSt === 'naoTem': a pasta já foi olhada e falta o RG ou o CPF
  const petFila = new Set();   // clientes com "Gerar petição" clicado nesta página
  const petPronta = r => !!r.peticaoUrl && r.peticaoChave === chavePet(r);
  const ROBO = false, robo = ROBO ? window.NovoRobo : { estado: () => '', ocupado: () => false, barra: () => {} };
  const prosp = r => (E.prosp.filter(p => p.id === r.responsavelId)[0] || {}).nome || '';
  const MEIO = { whatsapp: 'WhatsApp', convite: 'Convite', prospectador: 'Prospectador' };
  const avisado = r => r.situacao === 'avisado' || r.avisado === true;

  // onde a ação está (Execução e Pagamento correm juntos depois da procedência)
  function em(r, et){
    if (r.descartado) return false;
    if (et === 'cadastro') return !proc(r) && !conferidos(r);
    if (et === 'protocolo') return (!proc(r) && conferidos(r)) || (!!proc(r) && !r.audData && !r.resultado);
    if (et === 'audiencia') return !!proc(r) && !!r.audData;
    return ganhou(r);
  }
  const etapaDe = r => ganhou(r) ? (E.ctx === 'execucao' || pago(r) ? 'execucao' : 'pagamento') : ['cadastro', 'protocolo', 'audiencia'].filter(e => em(r, e))[0] || 'cadastro';
  // situação dentro da etapa: k (aba), t (etiqueta), c (cor), ac/bt (próxima ação), pri (botão preto), f (frase do próximo passo), fim (não conta como pendência)
  function sit(r, et){
    if (et === 'cadastro'){
      const f = faltam(r);
      return f.length ? { k: 'falta', t: 'Falta documento', c: 'a', ac: 'anexar', bt: 'Anexar', f: 'Anexar ' + f.map(docTxt).join(', ') } : { k: 'conferir', t: 'Só falta conferir', c: 'n', ac: 'conferirDocs', bt: 'Conferir', pri: 1, f: 'Conferir os documentos na pasta' };
    }
    if (et === 'protocolo'){
      if (!proc(r)){
        const ro = robo.estado(r), f = faltaDado(r);
        if (ro === 'rodando') return { k: 'pronto', o: 0, t: 'Protocolando', c: 'b', f: 'Robô protocolando' };
        if (ro === 'fila') return { k: 'pronto', o: 1, t: 'Na fila', c: 'b', f: 'Esperando a vez no robô' };
        if (ro === 'outro') return { k: 'pronto', o: 1, t: 'Em outro computador', c: 'b', f: 'Sendo protocolado em outro computador' };
        if (ro === 'revisar') return { k: 'revisar', o: 0, t: 'Revisar', c: 'r', ac: 'revisar', bt: 'Revisar', pri: 1, f: 'Conferir por que o robô parou' };
        const fp = faltaPasta(r), nao = r.rgCpfSt === 'naoTem' || !r.pastaId;
        if (olhando.has(r.id)) return { k: 'pasta', o: 2, t: 'Olhando a pasta', c: 'n', f: 'Vendo se o RG e o CPF estão na pasta do cliente' };
        if (fp.length) return Object.assign({ k: 'pasta', o: 5, t: 'Falta ' + fp.map(k => DOC[k]).join(' e '), c: 'a' }, nao ? { ac: 'anexarPasta', bt: 'Anexar', f: 'Anexar ' + fp.map(docTxt).join(' e ') } : { ac: 'olharPasta', bt: 'Conferir', f: 'Ver se ' + fp.map(docTxt).join(' e ') + ' já está na pasta do cliente' });
        if (f.length === 1 && f[0] === 'período') return { k: 'periodo', o: 3, t: 'Falta período', c: 'a', ac: 'periodo', bt: 'Definir', f: 'Definir o período para gerar a petição' };
        if (f.length) return { k: 'dados', o: 4, t: (f[0] === 'conferir a UC' ? 'Conferir UC' : 'Falta ' + f[0]) + (f.length > 1 ? ' +' + (f.length - 1) : ''), c: 'a', ac: 'dados', bt: 'Completar', f: 'Completar: ' + f.join(', ') };
        if (petPronta(r)) return { k: 'pronto', o: 2, t: 'Pronto', c: 'g', ac: ROBO ? 'protocolar' : 'numero', bt: 'Protocolar', pri: 1, f: ROBO ? 'Protocolar' : 'Protocolar no PROJUDI e lançar o número' };
        return petErro[r.id] === chavePet(r) && !petFila.has(r.id) ? { k: 'dados', o: 3, t: 'Petição não saiu', c: 'r', ac: 'tentarPet', bt: 'Tentar de novo', f: 'Gerar a petição de novo' } : petFila.has(r.id) ? { k: 'gerando', o: 2, t: 'Criando petição', c: 'n', f: 'A petição está sendo criada' } : { k: 'gerar', o: 2, t: 'Falta petição', c: 'a', ac: 'gerarPet', bt: 'Gerar petição', pri: 1, f: 'Gerar a petição inicial' };
      }
      return r.listaEnviadaEm ? { k: 'espera', t: 'Esperando a pauta', c: 'b', ac: 'pautar', bt: 'Lançar pauta', f: 'Esperar a secretaria marcar a audiência' } : { k: 'parado', t: 'Parado', c: 'a', ac: 'pautar', bt: 'Lançar pauta', f: 'Mandar na lista para a secretaria' };
    }
    if (et === 'audiencia'){
      if (ganhou(r)) return { k: 'proc', t: 'Procedente', c: 'g', fim: 1 };
      if (perdeu(r)) return { k: 'improc', t: 'Improcedente', c: 'r', fim: 1, f: 'Ação encerrada' };
      if (faltou(r)) return novaAcao(r) ? { k: 'faltou', t: 'Faltou', c: 'r', fim: 1, f: 'Já entrou com nova ação' } : { k: 'faltou', t: 'Faltou', c: 'r', ac: 'nova', bt: 'Nova ação', f: 'Entrar com nova ação' };
      if (concl(r)) return { k: 'conc', t: 'Conclusos', c: 'b', ac: 'resultado', bt: 'Sentença', f: 'Lançar a sentença quando sair' };
      if (passou(r)) return { k: 'lancar', t: 'Falta lançar', c: 'a', ac: 'resultado', bt: 'Lançar', pri: 1, f: 'Lançar o resultado da audiência' };
      return avisado(r) ? { k: 'marcada', t: 'Marcada', c: 'b', f: 'Esperar a audiência de ' + br(r.audData) } : { k: 'marcada', t: 'Falta avisar', c: 'a', ac: 'avisar', bt: 'Avisar', pri: 1, f: 'Avisar o cliente da audiência' };
    }
    if (et === 'execucao'){
      if (execFim(r)) return { k: 'rec', t: r.recebidoEm ? 'Recebido' : 'Finalizado', c: 'g', fim: 1 };
      if (r.alvaraEm) return { k: 'alv', t: 'Alvará expedido', c: 'b', ac: 'recebido', bt: 'Recebido', f: 'Conferir se o dinheiro caiu' };
      if (r.execucaoEm) return { k: 'amb', t: 'Esperando a Âmbar', c: 'n', ac: 'alvara', bt: 'Alvará saiu', f: 'Esperar o alvará' };
      return { k: 'nao', t: 'Não iniciada', c: 'a', ac: 'executar', bt: 'Iniciar', pri: 1, f: 'Iniciar a execução' };
    }
    if (pago(r)) return { k: 'pago', t: 'Pago', c: 'g', fim: 1 };
    const n = novaAcao(r), lib = r.liberadoPagar === true;   // liberadoPagar: o Thiago autorizou pagar sem renovação ou talão
    if (!n && !lib) return r.naoRenova ? { k: 'pagar', o: 5, t: 'Não quis renovar', c: 'r', ac: 'renovar', bt: 'Renovar', f: 'Cliente não quis renovar' } : { k: 'pagar', o: 4, t: 'Não renovou', c: 'n', ac: 'renovar', bt: 'Renovar', f: 'Renovar para poder pagar' };
    if (!lib && doc(n, 'luz') !== 'ok') return { k: 'pagar', o: 3, t: 'Falta talão', c: 'a', ac: 'anexarNova', bt: 'Anexar', f: 'Anexar o talão de luz da renovação' };
    if (pixErrado(r)) return { k: 'pagar', o: 1, t: 'Pix errado', c: 'r', ac: 'pix', bt: 'Corrigir Pix', f: 'Corrigir a chave Pix' };
    if (r.formaReceber !== 'dinheiro' && !r.pixChave) return { k: 'pagar', o: 2, t: 'Falta o Pix', c: 'a', ac: 'pix', bt: 'Informar Pix', f: 'Informar o Pix ou dinheiro' };
    return { k: 'pagar', o: 0, t: 'Pagar', c: 'b', ac: 'pagar', bt: 'Pago', pri: 1, f: 'Pagar ' + brl(valorCli(r)) + ' ao cliente' };
  }
  // desde quando está nesta situação; só aparece quando passa do normal (antes de protocolar não há contagem, a pedido do Thiago)
  const NORMAL = { parado: 10, espera: 20, lancar: 1, conc: 30, faltou: 10, nao: 10, amb: 30, alv: 10, pagar: 10 };
  function parado(r, et){
    if (et === 'cadastro') return 0; const s = sit(r, et); if (s.fim || !(s.k in NORMAL)) return 0;
    const d = dia({ parado: r.protocolo, espera: r.listaEnviadaEm, amb: r.execucaoEm, alv: r.alvaraEm }[s.k] || r.audData || ''); if (!d) return 0;
    const n = Math.round((new Date(hoje() + 'T12:00') - new Date(d + 'T12:00')) / 864e5); return n > NORMAL[s.k] ? n : 0;
  }
  // próximo passo do card: o da etapa aberta; se ela já terminou, o da outra que corre junto
  function proximo(r){
    const l = ganhou(r) ? (E.ctx === 'execucao' ? ['execucao', 'pagamento'] : ['pagamento', 'execucao']) : [etapaDe(r)];
    return l.map(e => sit(r, e)).filter(s => !s.fim)[0] || Object.assign({ fim: 1 }, sit(r, l[0]));
  }

  /* ===== etapas (listas) ===== */
  const chip = (t, c) => '<span class="chip ' + (c || '') + '">' + (c === 'g' ? '✓ ' : '') + esc(t) + '</span>';
  const DS = { ok: ['OK', 'g'], falta: ['Falta', 'a'], tem: ['Já temos', ''], '?': ['Conferir', ''], antiga: ['Pasta antiga', 'a'] };
  const docCol = (t, w, f) => ({ t, w, x: r => DS[f(r)][0], h: r => chip(...DS[f(r)]) });
  const col = (t, w, x) => ({ t, w, x });
  const simNao = (t, w, f, nao, cor) => ({ t, w, x: r => f(r) == null ? '' : f(r) ? 'Sim' : nao, h: r => f(r) == null ? '' : f(r) ? chip('Sim', 'g') : chip(nao, cor) });
  const cTel = w => ({ t: 'Telefone', w, x: r => temTel(r) ? mTel(r.contato) : 'Sem número', h: r => temTel(r) ? esc(mTel(r.contato)) : chip('Sem número', 'r') });
  const cSit = (et, w) => ({ t: 'Situação', w, sit: 1, x: r => sit(r, et).t, h: r => { const s = sit(r, et), n = parado(r, et); return chip(s.t, s.c) + (n ? '<small class="ha">há ' + n + ' dias</small>' : et === 'cadastro' && r.cobradoEm && s.k === 'falta' ? '<small class="ha c">cobrado em ' + br(r.cobradoEm).slice(0, 5) + '</small>' : ''); } });
// "Pasta" no canto de toda lista (Thiago, 24/12). Ação sem pasta ligada abre a de outra ação do mesmo cliente
  const pastaDe = (r, todas) => (todas ? ordAcoes(r) : [r].concat(ordAcoes(r))).filter(x => url(x.pastaUrl))[0];
  const PASTA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>Pasta';
  const btPasta = (r, todas) => { const p = pastaDe(r, todas); return p ? '<a class="btn pst" target="_blank" rel="noopener" href="' + esc(url(p.pastaUrl)) + '" title="Abrir a pasta do cliente' + (p.id !== r.id && !todas ? ' (é a de outra ação dele)' : '') + '" aria-label="Abrir a pasta de ' + esc(r.nome) + '">' + PASTA + '</a>' : '<button type="button" class="btn pst" disabled title="Este cliente não tem pasta ligada no sistema">' + PASTA + '</button>'; };
  const porNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt');
  const ET = {
    cadastro: { n: 'Cadastro', sub: r => r.cpf,
      cols: [cTel(13), col('Tipo', 10, r => renov(r) ? 'Renovação' : 'Novo'), docCol('RG', 9, r => docCad(r, 'rg_frente')), docCol('CPF', 9, r => docCad(r, 'cpf')), docCol('Procuração', 10, r => doc(r, 'procuracao')), docCol('Talão de luz', 10, r => doc(r, 'luz')), cSit('cadastro', 13)],
      abas: [['', 'Todos'], ['rg_frente', 'RG pendente'], ['cpf', 'CPF pendente'], ['procuracao', 'Procuração pendente'], ['luz', 'Talão pendente'], ['conferir', 'Só falta conferir']], topo: [['cobrar', 'Cobrar documentos', 1]],
      ord: (a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')) },
    // duas fases (Thiago, 24/12): "Protocolar" é quem ainda não tem processo; "Protocolados", quem já tem e espera a audiência ser marcada
    protocolo: { n: 'Protocolo', sub: r => r.cpf, cols: [], abas: [], fases: {
      fazer: { r: 'Protocolar', de: r => !proc(r),
        cols: [docCol('RG', 9, r => naPasta(r, 'rg_frente')), docCol('CPF', 9, r => naPasta(r, 'cpf')), docCol('Procuração', 8, r => naPasta(r, 'procuracao')), docCol('Talão de luz', 8, r => naPasta(r, 'luz')), docCol('Petição', 7, r => petPronta(r) ? 'ok' : 'falta'),
          { t: 'Período', w: 14, x: r => perTxt(periodo(r)), h: r => periodo(r) ? '<button type="button" class="pe" data-ac="periodo" title="Alterar o período">' + esc(perTxt(periodo(r)).replace(/\/20(\d\d)/g, '/$1')) + '</button>' + seisHtml(periodo(r)) : '<button type="button" class="pe" data-ac="periodo" title="Definir o período">' + chip('Definir', 'a') + '</button>' + seisHtml(periodoSug(r)) }, cSit('protocolo', 13)],
        abas: [['', 'Todos'], ['periodo', 'Falta período'], ['dados', 'Faltam dados'], ['pasta', 'Falta RG ou CPF na pasta'], ['gerar', 'Falta petição'], ['gerando', 'Criando petição'], ['pronto', 'Prontos para protocolar'], ['revisar', 'Revisar']], some: ['gerando', 'revisar'],
        topo: [[ROBO ? 'massa' : 'numerosLote', ROBO ? 'Protocolar em massa' : 'Protocolar'], ['periodo', 'Definir período', 1]], lote: [['dados', 'dadosLote', 'Completar em lote'], ['pasta', 'olharLote', 'Conferir pastas'], ['gerar', 'gerarLote', 'Gerar petições']] },
      feito: { r: 'Protocolados', de: r => !!proc(r),
        cols: [col('Processo', 20, proc), col('Protocolado em', 13, r => br(r.protocolo)), cPer(18), cSit('protocolo', 15)],
        abas: [['', 'Todos'], ['parado', 'Parados'], ['espera', 'Esperando a pauta'], ['aditar', 'Precisa aditar']],
        topo: [['listaSec', 'Lista para a secretaria'], ['pauta', 'Lançar pauta', 1]] }
    },
      ord: (a, b) => (sit(a, 'protocolo').o || 0) - (sit(b, 'protocolo').o || 0) || String(a.protocolo || '').localeCompare(String(b.protocolo || '')) || porNome(a, b) },
    // duas fases (Thiago, 25/12): "Avisos" enquanto a audiência não acontece; "Resultados" depois dela. Desenho igual ao do Pagamento (PAINEL)
    audiencia: { n: 'Audiência', sub: r => r.cpf, cols: [], abas: [], fases: {
      avisos: { r: 'Avisos', de: r => !r.resultado && !passou(r), abas: [['', 'Todos'], ['aditar', 'Precisa aditar']], topo: [['convites', 'Convites'], ['avisarLote', 'Avisar clientes', 1]] },
      resultados: { r: 'Resultados', de: r => !!r.resultado || passou(r), abas: [['', 'Todos']], lote: [['lancar', 'loteProc', 'Marcar todos como procedentes']] }
    },
      ord: (a, b) => (sit(a, 'audiencia').fim || 0) - (sit(b, 'audiencia').fim || 0) || String(a.audData + (a.audHora || '')).localeCompare(b.audData + (b.audHora || '')) || porNome(a, b) },
    execucao: { n: 'Execução', mes: 1, sub: r => r.cpf,
      cols: [col('Audiência', 9, r => br(r.audData)), col('Execução iniciada', 12, r => br(r.execucaoEm)), col('Alvará expedido', 12, r => br(r.alvaraEm)), col('Recebido em', 10, r => br(r.recebidoEm)), col('Valor recebido', 11, r => r.valorRecebido ? brl(r.valorRecebido) : ''), cSit('execucao', 14)],
      abas: [], fases: {
        andamento: { r: 'Em andamento', de: r => !execFim(r), abas: [['', 'Todos'], ['nao', 'Não iniciadas'], ['amb', 'Esperando a Âmbar'], ['alv', 'Alvará expedido']], lote: [['nao', 'loteExec', 'Iniciar todas']] },
        finalizados: { r: 'Finalizados', tudo: 1, de: execFim,
          cols: [col('Audiência', 11, r => br(r.audData)), col('Pago ao cliente', 13, r => br(r.repasse && r.repasse.data)), col('Valor pago', 11, r => pago(r) ? brl(r.repasse && r.repasse.valor || valorCli(r)) : ''), col('Recebido em', 12, r => br(r.recebidoEm)), col('Valor recebido', 12, r => r.valorRecebido ? brl(r.valorRecebido) : ''), cSit('execucao', 13)] }
      },
      ord: (a, b) => (sit(a, 'execucao').fim || 0) - (sit(b, 'execucao').fim || 0) || porNome(a, b) },
    pagamento: { n: 'Pagamento', sub: r => r.cpf, cols: [], abas: [],   // desenho próprio: escolhe a audiência e depois a situação (GRUPOS)
      ord: (a, b) => (sitAud(a).o ?? 9) - (sitAud(b).o ?? 9) || String(a.audData || '').localeCompare(String(b.audData || '')) || porNome(a, b) }
  };
  const KS = Object.keys(ET);
  // Pagamento: dentro da audiência, cada cliente fica em um grupo só, conforme a situação dele
  const sitAud = r => sit(r, ganhou(r) ? 'pagamento' : 'audiencia');
  const grupoDe = r => { const s = sitAud(r); return s.k !== 'pagar' ? s.k : s.o === 0 ? 'pagar' : s.o === 5 ? 'naoquis' : 'resolver'; };
  const cAud = col('Audiência', 10, r => br(r.audData)), cVal = col('Valor', 10, r => brl(r.repasse && r.repasse.valor || valorCli(r))),
    cForma = col('Forma', 8, r => pago(r) && r.repasse ? (r.repasse.forma === 'dinheiro' ? 'Dinheiro' : 'Pix') : r.formaReceber === 'dinheiro' ? 'Dinheiro' : r.pixChave ? 'Pix' : ''),
    cPix = { t: 'Chave Pix', w: 16, x: r => r.formaReceber === 'dinheiro' ? '' : r.pixChave || '', h: r => r.formaReceber === 'dinheiro' || !r.pixChave ? '' : '<button type="button" class="lk" data-ac="copiar" data-v="' + esc(pixCopia(r)) + '" title="Copiar a chave' + (terceiro(r) ? ' · no nome de ' + esc(r.pixTitular) : '') + '">' + esc(r.pixChave) + '</button>' },
    cSitAud = { t: 'Situação', w: 14, sit: 1, x: r => sitAud(r).t, h: r => cSit(ganhou(r) ? 'pagamento' : 'audiencia').h(r) };
  // chave, nome, cor no gráfico, colunas da lista e se aparece mesmo vazio
  const GRUPOS = [
    ['pagar', 'Pagar agora', '#141414', [cAud, cForma, cPix, cVal, cSitAud], 1],
    ['resolver', 'Falta resolver', '#d9942f', [simNao('Renovou', 9, r => !!novaAcao(r), 'Não', ''), { t: 'Talão de luz', w: 10, x: r => novaAcao(r) ? DS[doc(novaAcao(r), 'luz')][0] : '', h: r => novaAcao(r) ? chip(...DS[doc(novaAcao(r), 'luz')]) : '' }, cPix, cVal, cSitAud], 1],
    ['lancar', 'Falta lançar resultado', '#a9b2c0', [cTel(13), cAud, col('Hora', 7, r => r.audHora || ''), cSitAud]],
    ['conc', 'Conclusos', '#6d9bd8', [cTel(13), cAud, cSitAud], 1],
    ['marcada', 'Audiência marcada', '#b9a3d6', [cTel(13), cAud, col('Hora', 7, r => r.audHora || ''), cSitAud]],
    ['naoquis', 'Não quiseram renovar', '#d0d5de', [cTel(13), cAud, col('Motivo', 18, r => r.naoRenovaMotivo || ''), cSitAud]],
    ['faltou', 'Faltaram', '#c8372d', [cTel(13), cAud, cSitAud]],
    ['improc', 'Improcedentes', '#7d3a35', [cTel(13), cAud, cSitAud]],
    ['pago', 'Já pagos', 'var(--g)', [cAud, cForma, cPix, cVal, col('Pago em', 10, r => br(r.repasse && r.repasse.data)), cSitAud], 1]];
  const ABERTO = ['pagar', 'resolver', 'lancar', 'conc', 'marcada'];
  const cDia = col('Dia', 9, r => br(r.audData).replace(/\/20(\d\d)$/, '/$1')), cHora = col('Hora', 6, r => r.audHora || '');
  // Avisos mostra só o que serve para achar e avisar a pessoa (Thiago, 25/12). Cada bairro tem sempre a mesma cor; Curumitá é azul
  const corDia = d => Math.floor(Date.parse(d + 'T00:00Z') / 864e5 + 1) % 7 || 0;   // cada dia de audiência com a sua cor
  const corBairro = b => { const l = window.Bairros.buscar(''), i = l.indexOf(window.Bairros.achar(b)), n = i >= 0 ? i : 8 + Array.from(norm(b)).reduce((t, c) => t + c.charCodeAt(0), 0); return /curumit/.test(norm(b)) ? 7 : n < 7 ? n : n % 7; };
  const endDe = r => String(r.endereco || (mesmos(r).filter(x => x.endereco)[0] || {}).endereco || ''), ruaDe = r => { const e = endSep(endDe(r)); return [e.log, e.num].filter(Boolean).join(', '); };
  const COLS_AVISO = [Object.assign(cTel(15), { t: 'WhatsApp' }), { t: 'Endereço', w: 19, x: ruaDe, h: r => ruaDe(r) ? '<span class="pr" title="' + esc(endDe(r)) + '">' + esc(ruaDe(r)) + '</span>' : '' },
    { t: 'Bairro', w: 17, sit: 1, x: r => bairroDe(r), h: r => { const b = bairroDe(r); return b ? '<span class="chip bai b' + corBairro(b) + '" title="' + esc(b) + '">' + esc(b) + '</span>' : chip('Sem bairro', ''); } },
    { t: 'Audiência', w: 17, x: r => br(r.audData).replace(/\/20(\d\d)$/, '/$1') + (r.audHora ? ' às ' + r.audHora : ''), h: r => '<span class="chip bai dia b' + corDia(r.audData) + '">' + esc(br(r.audData).replace(/\/20(\d\d)$/, '/$1') + (r.audHora ? ' às\u00a0' + r.audHora : '')) + '</span>' }];
  const conta = (l, f) => l.filter(f).length, marcas = l => l.filter(x => x[0]);
  // etapas com cartões por audiência, gráfico e situações ao lado. marcas/feitos/pe: o que vai no cartão da audiência; rodape: embaixo do gráfico
  const PAINEL = {
    pagamento: { grupos: GRUPOS, de: r => grupoDe(r), sit: sitAud, aberto: ABERTO, feito: 'pago', pct: 'pagos',
      marcas: l => { const n = k => conta(l, r => sitAud(r).k === k), pg = n('pago'); return marcas([[pg, pg === 1 ? 'pago' : 'pagos', 'g'], [aPagar(l).length, 'a pagar', 'a'], [n('conc'), n('conc') === 1 ? 'concluso' : 'conclusos', 'b'], [n('lancar'), 'sem resultado', 'n'], [n('faltou'), n('faltou') === 1 ? 'faltou' : 'faltaram', 'r']]); },
      pe: l => aPagar(l).length ? 'Falta pagar ' + brl(somaCli(aPagar(l))) : 'Nada a pagar',
      rodape: l => '<p>Pago <b>' + brl(somaCli(l.filter(pago))) + '</b></p><p>Falta pagar <b class="a">' + brl(somaCli(aPagar(l))) + '</b></p>' },
    'audiencia-avisos': { direto: 1, densa: 1, de: r => !avisado(r) ? 'avisar' : r.confirmouEm ? 'confirmou' : 'avisado', aberto: ['avisar', 'avisado', 'confirmou'], cres: 1, pct: 'avisados', feitos: l => conta(l, avisado),
      vazio: 'Nenhuma audiência marcada. Quando você lançar a pauta em Protocolados, os clientes aparecem aqui para avisar.',
      sit: r => avisado(r) && !r.confirmouEm ? { ac: 'confirmou', bt: 'Confirmou' } : sit(r, 'audiencia'),
      grupos: [['avisar', 'Falta avisar', '#d9942f', COLS_AVISO, 1], ['avisado', 'Avisados, sem resposta', '#6d9bd8', COLS_AVISO, 1], ['confirmou', 'Confirmaram', 'var(--g)', COLS_AVISO, 1]],
      marcas: l => { const c = conta(l, r => r.confirmouEm), a = conta(l, avisado) - c; return marcas([[c, c === 1 ? 'confirmou' : 'confirmaram', 'g'], [a, a === 1 ? 'avisado' : 'avisados', 'b'], [conta(l, r => !avisado(r)), 'sem aviso', 'a']]); },
      pe: l => { const f = conta(l, r => !avisado(r)); return f ? 'Falta avisar ' + f : 'Todos avisados'; },
      rodape: l => { const f = l.filter(r => !avisado(r)), n = conta(f, temTel); return f.length ? '<p>Avisar no WhatsApp <b>' + n + '</b></p><p>Sem número, por convite <b' + (f.length - n ? ' class="a"' : '') + '>' + (f.length - n) + '</b></p>' : ''; } },
    'audiencia-resultados': { direto: 1, de: r => sit(r, 'audiencia').k, aberto: ['lancar', 'conc'], feito: 'proc', pct: 'ganhas', sit: r => sit(r, 'audiencia'), vazio: 'Nenhuma audiência realizada ainda.',
      grupos: [['lancar', 'Falta lançar', '#d9942f', [cTel(14), cDia, cHora, cPer(15), cSit('audiencia', 13)], 1], ['conc', 'Conclusos', '#6d9bd8', [cTel(14), cDia, cPer(15), cSit('audiencia', 13)], 1], ['faltou', 'Ausências', '#c8372d', [cTel(14), cDia, cPer(15), simNao('Nova ação', 11, r => !!novaAcao(r), 'Ainda não', 'a')], 1], ['improc', 'Improcedentes', '#7d3a35', [cTel(14), cDia, cPer(15)]], ['proc', 'Procedentes', 'var(--g)', [cDia, cPer(15), Object.assign(cSit('pagamento', 14), { t: 'Pagamento' })], 1]],
      marcas: l => { const n = k => conta(l, r => sit(r, 'audiencia').k === k); return marcas([[n('proc'), n('proc') === 1 ? 'procedente' : 'procedentes', 'g'], [n('conc'), n('conc') === 1 ? 'concluso' : 'conclusos', 'b'], [n('faltou'), n('faltou') === 1 ? 'ausência' : 'ausências', 'r'], [n('improc'), n('improc') === 1 ? 'improcedente' : 'improcedentes', 'r'], [n('lancar'), 'sem resultado', 'a']]); },
      pe: l => { const f = conta(l, r => sit(r, 'audiencia').k === 'lancar'); return f ? 'Falta lançar ' + f : 'Tudo lançado'; }, rodape: () => '' }
  };
  const feitosDe = (pn, l) => pn.feitos ? pn.feitos(l) : conta(l, r => pn.de(r) === pn.feito);
  const mesAud = r => String(r.audData || '').slice(0, 7) || 'sem';
  const TODOS = { n: 'Todos os clientes', sub: r => r.cpf, ord: porNome, abas: [],
    cols: [cTel(13), { t: 'Bairro', w: 17, x: r => endSep(r.endereco).bai || r.endereco || '' }, { t: 'Ações', w: 32, sit: 1, x: r => mesmos(r).length + ': ' + sit(r, etapaDe(r)).t, h: r => ordAcoes(r).slice(0, 3).map(x => { const s = proximo(x); return chip(ET[etapaDe(x)].n + (s.fim ? '' : ': ' + s.t), s.fim ? 'g' : s.c); }).join('') }, { t: 'Prospectador', w: 14, x: prosp }] };
  const ordAcoes = r => mesmos(r).slice().sort((a, b) => ref(b).localeCompare(ref(a)) || String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));   // a mais nova primeiro

  function lista(et){ return E.rows.filter(r => em(r, et)); }
  function meses(l){ return Array.from(new Set(l.map(r => String(r.audData || '').slice(0, 7)).filter(Boolean))).sort(); }
  const filDe = () => E.etapa + (ET[E.etapa] && ET[E.etapa].fases ? '-' + E.fase : '');   // cada fase do Protocolo guarda o seu filtro
  function visao(){   // o que está na tela: etapa, linhas do mês, aba e linhas filtradas
    const b = norm(E.busca), bd = dig(E.busca);
    if (b || E.etapa === 'todos'){
      const visto = {}, l = [];
      E.rows.forEach(r => {
        if (r.descartado) return;
        if (b && norm(r.nome).indexOf(b) < 0 && !(bd.length >= 3 && (dig(r.cpf).indexOf(bd) >= 0 || dig(proc(r)).indexOf(bd) >= 0))) return;
        const k = dig(r.cpf).length === 11 ? dig(r.cpf) : r.id; if (visto[k]) return; visto[k] = 1; l.push(ordAcoes(r)[0] || r);
      });
      return { et: 'todos', def: TODOS, base: l, aba: '', linhas: l.sort(porNome) };
    }
    if (E.etapa === 'dashboard') return { et: 'dashboard', def: { n: 'Dashboard', abas: [] }, base: [], aba: '', linhas: [] };
    if (E.etapa === 'ver'){ const l = ativos().filter(E.ver[1]).sort(porNome); return { et: 'todos', ver: 1, def: Object.assign({}, VER_DEF, { n: E.ver[0] }), base: l, aba: '', linhas: l }; }
    if (E.etapa === 'audiencia' && !E.fase) E.fase = lista('audiencia').some(ET.audiencia.fases.avisos.de) || !lista('audiencia').length ? 'avisos' : 'resultados';   // abre em Resultados quando não há ninguém a avisar
    const et = E.etapa, fase = ET[et].fases && ET[et].fases[E.fase], def = fase ? Object.assign({}, ET[et], fase) : ET[et]; let base = lista(et).filter(fase ? fase.de : () => true), ms = [], mes = '';
    const ch = filDe(), pn = PAINEL[ch];
    if (pn){
      const auds = {}, l = et === 'pagamento' ? E.rows.filter(r => ganhou(r) && !r.descartado || em(r, 'audiencia')) : base;
      l.forEach(r => { const m = mesAud(r); (auds[m] = auds[m] || []).push(r); });
      ms = Object.keys(auds).filter(m => et !== 'pagamento' || auds[m].some(r => sitAud(r).k !== 'marcada')).sort(); if (!pn.cres) ms.reverse();
      // a audiência encerra sozinha quando não sobra ninguém nas situações em aberto
      const ab = ms.filter(m => auds[m].some(r => pn.aberto.indexOf(pn.de(r)) >= 0)), enc = ms.filter(m => ab.indexOf(m) < 0);
      mes = E.mes[ch] || ''; if (mes !== '*' && ms.indexOf(mes) < 0) mes = E.mes[ch] = '';
      if (!mes && pn.direto) mes = E.mes[ch] = ab[0] || ms[0] || '';   // sem cartões de entrada: abre na audiência em andamento; as outras ficam no seletor do painel (Thiago, 25/12)
      if (!mes) return { et, def: Object.assign({}, def, { abas: [] }), pn, auds, ab, enc, mes, aba: '', base: et === 'pagamento' ? [] : l, vis: l, linhas: [] };
      base = mes === '*' ? [].concat(...ab.map(m => auds[m])) : auds[mes];
      const fil = E.fil[ch] || {}, vis = base.filter(r => passa(r, et, fil)), g = pn.grupos;
      if (!g.some(x => x[0] === E.grupo)) E.grupo = pn.aberto.concat(g[g.length - 1][0]).filter(k => vis.some(r => pn.de(r) === k))[0] || g[g.length - 1][0];
      return { et, def: Object.assign({}, def, { cols: g.filter(x => x[0] === E.grupo)[0][3] }), pn, ms, base, vis, fil, auds, ab, enc, mes, aba: '', linhas: vis.filter(r => pn.de(r) === E.grupo).sort(def.ord) };
    }
    if (def.mes){
      ms = meses(base); mes = E.mes[ch];
      if (mes !== '*' && ms.indexOf(mes) < 0) mes = ms.slice().reverse().filter(m => base.some(r => r.audData.slice(0, 7) === m && !sit(r, et).fim))[0] || ms[ms.length - 1] || '';
      E.mes[ch] = mes;   // não pula de mês sozinho quando a última pendência termina
      if (mes !== '*') base = base.filter(r => String(r.audData || '').slice(0, 7) === mes);
    }
    const fil = E.fil[filDe()] || {}, sel = fil.aba || [];
    return { et, def, base, meses: ms, mes, fil, aba: sel.length === 1 ? sel[0] : '', linhas: base.filter(r => passa(r, et, fil)).sort(def.ord) };
  }

  // aba do Cadastro com nome de documento: quem está com ele faltando ou sem conferir
  const naAba = (r, et, k) => !k || (k === 'aditar' ? aditar(r) : et === 'cadastro' && DOC[k] ? docCad(r, k) === 'falta' || docCad(r, k) === '?' : sit(r, et).k === k);

  /* ===== filtro: grupos que se combinam (dentro do grupo vale qualquer um marcado) ===== */
  // o mesmo bairro é escrito de vários jeitos; aqui vira um nome só. Sem endereço, vale o da outra ação do cliente
  const LUGAR = [[/sebastiao do curumit/, 'São Sebastião do Curumitá'], [/sebastiao do bau/, 'São Sebastião do Baú'], [/porto (de )?nazare/, 'Porto Nazaré'], [/marajai/, 'Marajaí'], [/\b(cm|com|comunidade)\.? (de |do )?nogueira/, 'Nogueira'], [/ponta da castanha/, 'Ponta da Castanha'], [/orc?in[ei]+ (i )?l[ia]t/, 'Orcine Litaiff'], [/perseveranca/, 'Perseverança']];
  const BAIRRO = [[/lazaro/, 'São Lázaro'], [/^sao francisco$/, 'São Francisco'], [/santa lu(zia|iza)/, 'Santa Luzia'], [/fati(m)?a|^nsf$/, 'Nossa Senhora de Fátima'], [/^centro/, 'Centro']];
  const bairros = {};
  function bairroTxt(end){
    if (end in bairros) return bairros[end];
    const t = norm(end), e = endSep(end), lugar = LUGAR.filter(x => x[0].test(t))[0], rural = /zonas? rural/.test(t);
    const limpo = x => x.replace(/^(bairro|cm|com|comunidade(?! nova)|aldeia|al)\.?(\s+|$)/i, '').replace(/^(de|da|do)\s+/i, '').replace(/[\s\\/-]*alvar(a|ã)es.*$/i, '').trim();
    const partes = e.bai.split(/\s*,\s*|\s+[–-]\s+/).filter(x => !/zonas? rural/i.test(x)).map(limpo).filter(x => /[a-z]{3}/i.test(x) && !/^(ame|km|lg|estrada|\d)/i.test(x));
    const urb = partes.map(x => BAIRRO.filter(b => b[0].test(norm(x)))[0]).filter(Boolean)[0];
    const certo = window.Bairros.doEndereco(e.log, e.bai).replace(/^Comunidade (?!Nova )/, '');
    const n = certo ? certo : lugar ? lugar[1] : urb ? urb[1] : partes[0] || (/^(estrada|et)\b.*nogueira/i.test(e.log) ? 'Estrada Alvarães-Nogueira' : rural || /^(cm|com|comunidade|aldeia)\b/i.test(e.log) ? limpo(e.log.split(/\s+[–-]\s+/)[0]) : '');
    return bairros[end] = n && n[0].toUpperCase() + n.slice(1);
  }
  const bairroDe = r => bairroTxt(String(r.endereco || (mesmos(r).filter(x => x.endereco)[0] || {}).endereco || ''));
  const FIL = {   // grupo: [título, valor do cliente, nome do valor]
    tipo: ['Cliente', r => renov(r) ? 'renov' : 'novo', { novo: 'Novo', renov: 'Renovação' }],
    bairro: ['Bairro', r => norm(bairroDe(r)), 'Sem bairro'],
    prosp: ['Prospectador', r => prosp(r) ? r.responsavelId : '', 'Sem prospectador']
  };
  const passa = (r, et, f, menos) => (menos === 'aba' || !(f.aba || []).length || f.aba.some(k => naAba(r, et, k))) && Object.keys(FIL).every(g => g === menos || !(f[g] || []).length || f[g].indexOf(FIL[g][1](r)) >= 0);
  const filNome = (v, g, k) => { if (g === 'aba') return (v.def.abas.filter(a => a[0] === k)[0] || ['', k])[1]; const n = FIL[g][2]; if (typeof n === 'object') return n[k]; if (!k) return n; const r = E.rows.filter(x => FIL[g][1](x) === k)[0]; return r ? g === 'prosp' ? prosp(r) : bairroDe(r) : k; };
  const filMarcados = v => ['aba'].concat(Object.keys(FIL)).reduce((l, g) => l.concat(((v.fil || {})[g] || []).map(k => [g, k])), []);
  function filtroHtml(v){
    const f = v.fil, d = v.def, n = filMarcados(v).length;
    const op = (g, k, t, q) => '<button type="button" data-ac="' + (g === 'aba' ? 'aba' : 'fil') + '" data-g="' + g + '" data-v="' + esc(k) + '" aria-pressed="' + ((f[g] || []).indexOf(k) >= 0) + '"><i aria-hidden="true"></i><em title="' + esc(t) + '">' + esc(t) + '</em><span>' + q + '</span></button>';
    const grupo = (t, h, g) => '<div class="fg" role="group" aria-label="' + t + '"><b>' + t + '</b><div data-rola="' + g + '">' + h + '</div></div>';
    const sit1 = v.base.filter(r => passa(r, v.et, f, 'aba')), qa = k => sit1.filter(r => naAba(r, v.et, k)).length;
    const abas = d.abas.filter(a => a[0] && ((d.some || []).indexOf(a[0]) < 0 || qa(a[0]) || (f.aba || []).indexOf(a[0]) >= 0)).map(a => op('aba', a[0], a[1], qa(a[0]))).join('');
    const outros = g => { const c = {}; (f[g] || []).forEach(k => { c[k] = 0; }); v.base.forEach(r => { if (passa(r, v.et, f, g)){ const k = FIL[g][1](r); c[k] = (c[k] || 0) + 1; } });
      return Object.keys(c).map(k => [k, filNome(v, g, k), c[k]]).sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || a[1].localeCompare(b[1], 'pt')).map(x => op(g, ...x)).join(''); };
    return '<details class="filtro"><summary class="btn' + (n ? ' on' : '') + '">Filtrar' + (n ? '<span class="qt">' + n + '</span>' : '') + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="menu"><div class="fgs">' +
      '<div>' + grupo(v.et === 'cadastro' ? 'Documentação' : 'Situação', abas, 'aba') + (v.base.some(r => !proc(r)) ? grupo(FIL.tipo[0], outros('tipo'), 'tipo') : '') + '</div>' + grupo(FIL.bairro[0], outros('bairro'), 'bairro') + grupo(FIL.prosp[0], outros('prosp'), 'prosp') +
      '</div><footer><button type="button" class="lk" data-ac="filLimpa"' + (n ? '' : ' disabled') + '>Limpar filtros</button><button type="button" class="btn pri" data-ac="filFecha">Ver ' + plural(v.linhas.length, 'cliente', 'clientes') + '</button></footer></div></details>';
  }
  const ativosHtml = v => { const l = filMarcados(v); return l.length ? '<div class="ativos"><span>' + plural(v.linhas.length, 'cliente', 'clientes') + '</span>' + l.map(x => { const t = filNome(v, x[0], x[1]); return '<button type="button" data-ac="fil" data-g="' + x[0] + '" data-v="' + esc(x[1]) + '" aria-label="Tirar o filtro ' + esc(t) + '">' + esc(t) + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>'; }).join('') + '<button type="button" class="lk" data-ac="filLimpa">Limpar filtros</button></div>' : ''; };

  /* ===== dashboard: totais e gráficos; todo número abre a lista de quem está nele (#ver/tipo/valor) ===== */
  const ativos = () => E.rows.filter(r => !r.descartado);
  const mesDe = d => dia(d).slice(0, 7);
  const mesCurto = m => mesTxt(m).slice(0, 3).replace(/^./, c => c.toUpperCase());
  const RES = [['proc', 'Ganhas', '#1b6e47'], ['improc', 'Improcedentes', '#7d3a35'], ['conc', 'Conclusos', '#6d9bd8'], ['marcada', 'Marcadas', '#b9a3d6'], ['lancar', 'Falta lançar', '#d9942f'], ['faltou', 'Faltaram', '#c8372d']];
  const VER = {   // tipo da lista: [título, quem entra]
    cad: m => ['Cadastrados em ' + mesTxt(m, 1).toLowerCase(), r => mesDe(r.criadoEm) === m],
    prot: m => m ? ['Protocolados em ' + mesTxt(m, 1).toLowerCase(), r => proc(r) && mesDe(r.protocolo) === m] : ['Protocolados', r => proc(r)],
    ganhas: () => ['Ações ganhas', ganhou],
    pagos: () => ['Clientes pagos', pago],
    prosp: id => id === 'sem' ? ['Sem prospectador', r => !prosp(r)] : ['Prospectador: ' + (prosp({ responsavelId: id }) || 'não encontrado'), r => r.responsavelId === id],
    aud: (m, k) => ['Audiência de ' + mesTxt(m, 1).toLowerCase() + (k ? ' · ' + (RES.filter(x => x[0] === k)[0] || ['', ''])[1] : ''), r => mesAud(r) === m && (!k || sit(r, 'audiencia').k === k)]
  };
  function verDe(h){   // lê o endereço; se não fizer sentido, volta para o dashboard
    const [t, a, b] = h.split('/').slice(1).map(decodeURIComponent);
    return !Object.prototype.hasOwnProperty.call(VER, t) || (a ? t !== 'prosp' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(a) : /cad|prosp|aud/.test(t)) ? null : VER[t](a, b);
  }
  const VER_DEF = { n: '', sub: r => r.cpf, ord: porNome, abas: [],
    cols: [cTel(13), col('Cadastro', 10, r => br(dia(r.criadoEm))), col('Audiência', 10, r => br(r.audData)), { t: 'Situação', w: 20, sit: 1, x: r => proximo(r).t, h: r => { const s = proximo(r), e = ET[etapaDe(r)].n; return chip(e + ': ' + s.t, s.c); } }, { t: 'Prospectador', w: 15, x: prosp }] };
  function dashboardHtml(){
    const l = ativos(), h = hoje().slice(0, 7), n = f => l.filter(f).length, num = x => x.toLocaleString('pt-BR');
    const pessoas = new Set(l.map(r => dig(r.cpf).length === 11 ? dig(r.cpf) : r.id)).size, pg = l.filter(pago), falta = aPagar(l.filter(ganhou));
    const real = v => 'R$ ' + num(Math.round(v)), quadro = (t, c, x) => '<section class="dq"><h2>' + t + (x ? '<small>' + x + '</small>' : '') + '</h2>' + c + '</section>';
    const total = (t, v, sub, u) => '<a class="dq" href="#' + u + '"><small>' + t + '</small><b>' + v + '</b><span>' + sub + '</span></a>';
    const ms = Array.from({ length: 6 }, (_, i) => { const d = new Date(+h.slice(0, 4), +h.slice(5) - 6 + i, 15); return iso(d).slice(0, 7); });
    const conta = f => { const c = {}; l.forEach(r => { const k = f(r); if (k) c[k] = (c[k] || 0) + 1; }); return c; };
    const cad = conta(r => mesDe(r.criadoEm)), pro = conta(r => proc(r) && mesDe(r.protocolo)), topo = Math.max(1, ...ms.map(m => Math.max(cad[m] || 0, pro[m] || 0)));
    const colunas = (c, t, cor) => '<div class="colunas">' + ms.map(m => { const v = c[m] || 0, d = '<b>' + num(v) + '</b><i style="height:' + (v / topo * 100).toFixed(1) + '%;background:' + cor + '"></i>'; return (v ? '<a href="#ver/' + t + '/' + m + '" title="Ver a lista de ' + mesTxt(m, 1) + '">' : '<div>') + '<span class="cx">' + d + '</span><span>' + mesCurto(m) + '</span>' + (v ? '</a>' : '</div>'); }).join('') + '</div>';
    const barras = b => { const mx = Math.max(1, ...b.map(x => x[1])); return '<div class="barras">' + b.map(x => { const t = '<span>' + esc(x[0]) + '</span><i><u style="width:' + (x[1] / mx * 100).toFixed(1) + '%' + (x[3] ? ';background:' + x[3] : '') + '"></u></i><b>' + num(x[1]) + '</b>'; return x[2] ? '<a href="#' + esc(x[2]) + '" title="' + esc(x[0]) + '">' + t + '</a>' : '<div>' + t + '</div>'; }).join('') + '</div>'; };
    // prospectadores: os cinco maiores; o resto soma em "Outros"
    const cp = conta(r => prosp(r) ? r.responsavelId : 'sem'), ps = E.prosp.filter(p => cp[p.id]).sort((a, b) => cp[b.id] - cp[a.id]);
    const curto = s => { const p = String(s).trim().split(/\s+/), i = /^(dr|dra|dona|seu)\.?$/i.test(p[0]) ? 2 : 1; return p.length <= i + 1 ? p.join(' ') : p.slice(0, i).join(' ') + ' ' + p.filter(x => !/^(jr|junior|júnior|filho|neto)\.?$/i.test(x)).pop() + (/^(jr|junior|júnior|filho|neto)\.?$/i.test(p[p.length - 1]) ? ' ' + p[p.length - 1] : ''); };
    const fora = ps.length > 6 ? ps.splice(5) : [], bp = ps.map(p => [curto(p.nome), cp[p.id], 'ver/prosp/' + encodeURIComponent(p.id)]);
    if (fora.length) bp.push(['Outros (' + fora.length + ')', fora.reduce((t, p) => t + cp[p.id], 0), '']);
    if (cp.sem) bp.push(['Sem prospectador', cp.sem, 'ver/prosp/sem', '#d0d5de']);
    // audiências: as duas últimas que têm data; as outras ficam na etapa
    const auds = {}; l.filter(r => r.audData).forEach(r => { const m = mesAud(r); (auds[m] = auds[m] || []).push(r); });
    const res = Object.keys(auds).sort().slice(-2).map(m => { const p = RES.map(x => x.concat(auds[m].filter(r => sit(r, 'audiencia').k === x[0]).length)).filter(x => x[3]), u = k => '#ver/aud/' + m + (k ? '/' + k : '');
      return '<div class="pilha"><p><b>' + mesTxt(m, 1).replace(/^./, c => c.toUpperCase()) + '</b><a href="' + u() + '">' + plural(auds[m].length, 'cliente', 'clientes') + '</a></p><div aria-hidden="true">' + p.map(x => '<i style="flex:' + x[3] + ';background:' + x[2] + '" title="' + x[1] + ': ' + x[3] + '"></i>').join('') + '</div><nav aria-label="Resultado de ' + mesTxt(m, 1) + '">' + p.map(x => '<a href="' + u(x[0]) + '"><i style="background:' + x[2] + '"></i>' + x[1] + ' <b>' + num(x[3]) + '</b></a>').join('') + '</nav></div>'; }).join('');
    const conc = n(r => em(r, 'audiencia') && sit(r, 'audiencia').k === 'conc'), sem = n(r => !proc(r));
    return '<div class="dash"><div class="dtot">' +
      total('Clientes', num(pessoas), num(l.length) + ' ações, ' + num(cad[h] || 0) + ' cadastradas neste mês', 'todos') + total('Protocolados', num(l.length - sem), sem ? num(sem) + ' ainda sem processo' : 'Todos com processo', 'ver/prot') +
      total('Ações ganhas', num(n(ganhou)), conc ? num(conc) + (conc === 1 ? ' concluso esperando' : ' conclusos esperando') + ' sentença' : 'Nenhum concluso', 'ver/ganhas') + total('Pago aos clientes', real(somaCli(pg)), falta.length ? 'Falta pagar ' + real(somaCli(falta)) : 'Nada a pagar', 'ver/pagos') + '</div>' +
      '<div class="d3">' + quadro('Cadastrados por mês', colunas(cad, 'cad', 'var(--ink)')) + quadro('Protocolados por mês', colunas(pro, 'prot', '#6d9bd8')) + quadro('Clientes por prospectador', barras(bp)) + '</div>' +
      '<div class="d2">' + quadro('Resultado das audiências', res || '<p class="vazio">Nenhuma audiência marcada ainda.</p>') + quadro('Onde estão os clientes', barras(KS.map(k => [ET[k].n, lista(k).filter(r => !sit(r, k).fim).length, k])), 'pendentes em cada etapa') + '</div></div>';
  }

  /* ===== desenho ===== */
  function linha(r, d, s){
    const p = String(r.nome || '?').trim().split(/\s+/);
    return '<tr data-id="' + esc(r.id) + '"><th scope="row"><button type="button" class="cli" data-ac="abrir" title="' + esc(r.nome) + '"><i aria-hidden="true">' + (fotoDe(r) ? '<img alt="" src="' + esc(fotoDe(r)) + '">' : esc(p[0][0] + (p.length > 1 ? p[p.length - 1][0] : ''))) + '</i><span><b' + (curu(r) ? ' class="curu"' : '') + '>' + esc(r.nome) + '</b><small>' + esc(d.sub(r) || 'Sem CPF') + '</small></span></button></th>' +
      d.cols.map(c => { const x = c.h ? c.h(r) : esc(c.x(r)); return '<td' + (c.sit ? ' class="sit"' : c.h ? '' : ' title="' + x + '"') + '>' + (x || '<span class="nada">–</span>') + '</td>'; }).join('') +
      '<td><button type="button" class="btn' + (s.pri ? ' pri' : '') + '" data-ac="' + (s.ac || 'abrir') + '">' + (s.bt || 'Ver') + '</button>' + btPasta(r, d === TODOS) + '</td></tr>';
  }
  const cabeca = d => { const tot = 49 + d.cols.reduce((s, c) => s + c.w, 0), w = n => ' style="width:' + (n * 100 / tot).toFixed(2) + '%"'; return '<div class="rolar"><table class="t' + (V.pn && V.pn.densa ? ' densa' : '') + '"><thead><tr><th scope="col"' + w(26) + '>Cliente</th>' + d.cols.map(c => '<th scope="col"' + w(c.w) + '>' + c.t + '</th>').join('') + '<th scope="col"' + w(23) + ' aria-label="Próxima ação e pasta do cliente"></th></tr></thead><tbody>'; };
  const nomeAud = m => m === '*' ? 'Todas em aberto' : m === 'sem' ? 'Sem data' : mesTxt(m, 1);
  const somaCli = l => l.reduce((t, r) => t + Number(r.repasse && r.repasse.valor || valorCli(r)), 0);
  const aPagar = l => l.filter(r => grupoDe(r) === 'pagar' || grupoDe(r) === 'resolver');
  // entrada: um cartão por audiência
  function audienciasHtml(v){
    if (!v.ab.length && !v.enc.length) return '<section class="quadro"><p class="vazio">' + (v.pn.vazio || 'Nenhuma audiência realizada ainda.') + '</p></section>';
    const cartao = m => {
      const l = v.auds[m], dias = Array.from(new Set(l.map(r => r.audData).filter(Boolean))).sort().map(d => br(d).slice(0, 5));
      return '<button type="button" class="aud" data-ac="aud" data-v="' + m + '"><b>' + nomeAud(m) + '</b><strong>' + l.length + '</strong><span>' + (l.length === 1 ? 'cliente' : 'clientes') + (dias.length ? ' · ' + (dias.length === 1 ? 'dia ' + dias[0] : dias.length + ' dias (' + dias[0] + ' a ' + dias[dias.length - 1] + ')') : '') + '</span><small>' + v.pn.marcas(l).map(x => '<em class="' + x[2] + '">' + x[0] + ' ' + x[1] + '</em>').join('') + '</small><i aria-hidden="true"><u style="width:' + (feitosDe(v.pn, l) * 100 / l.length).toFixed(1) + '%"></u></i><span class="pe">' + v.pn.pe(l) + '<em>Abrir ›</em></span></button>';
    };
    const lk = (ac, t, x) => '<button type="button" class="lk" data-ac="' + ac + '"' + (x || '') + '>' + t + '</button>', mostra = E.enc || !v.ab.length;
    return (v.ab.length ? '<div class="auds">' + v.ab.map(cartao).join('') + '</div>' : '') +
      (v.enc.length || v.ab.length > 1 ? '<div class="audl">' + (v.ab.length > 1 ? lk('aud', 'Ver todas juntas', ' data-v="*"') : '') + (v.enc.length ? lk('encerradas', 'Encerradas (' + v.enc.length + ')', ' aria-expanded="' + !!mostra + '"') : '') + '</div>' : '') +
      (v.enc.length && mostra ? '<div class="auds">' + v.enc.map(cartao).join('') + '</div>' : '');
  }
  // dentro da audiência: painel com o gráfico e as situações; a lista ao lado é a da situação escolhida
  function painelHtml(v){
    const G = v.pn.grupos, tot = v.vis.length || 1, n = k => conta(v.vis, r => v.pn.de(r) === k), vis = G.filter(g => g[4] || n(g[0]) || E.grupo === g[0]), pe = v.pn.rodape(v.vis);
    let ini = 25; const arco = G.slice(-1).concat(G.slice(0, -1)).filter(g => n(g[0])).map(g => { const p = n(g[0]) * 100 / tot, h = '<circle cx="21" cy="21" r="15.9" style="stroke:' + g[2] + '" stroke-dasharray="' + p.toFixed(2) + ' ' + (100 - p).toFixed(2) + '" stroke-dashoffset="' + ini.toFixed(2) + '"/>'; ini -= p; return h; }).join('');
    return '<aside class="painel">' + (v.pn.direto ? '<select class="btn" id="aud-sel" aria-label="Escolher a audiência">' + v.ms.concat(v.ab.length > 1 ? '*' : []).map(m => '<option value="' + m + '"' + (m === v.mes ? ' selected' : '') + '>' + nomeAud(m) + (v.ms.length > 1 && m !== '*' ? ' · ' + v.auds[m].length : '') + '</option>').join('') + '</select>' : '<b class="mesn">' + nomeAud(v.mes) + '</b>') + '<div class="rosca"><svg viewBox="0 0 42 42" aria-hidden="true">' + arco + '</svg><p><b>' + Math.floor(feitosDe(v.pn, v.vis) * 100 / tot) + '%</b>' + v.pn.pct + '</p></div>' +
      '<nav aria-label="Situação dos clientes">' + vis.map(g => '<button type="button" data-ac="grupo" data-v="' + g[0] + '" aria-pressed="' + (E.grupo === g[0]) + '"><i style="background:' + g[2] + '" aria-hidden="true"></i>' + g[1] + '<b>' + n(g[0]) + '</b></button>').join('') + '</nav>' +
      (pe ? '<div class="din">' + pe + '</div>' : '') + '</aside>';
  }
  function desenhar(){
    if (!E.pronto) return;
    clearTimeout(petT); petT = setTimeout(criarPeticoes, 500);
    robo.barra();
    const v = visao(); V = v;
    $('etapas').innerHTML = '<a href="#dashboard"' + (v.et === 'dashboard' ? ' aria-current="page"' : '') + '>Dashboard</a>' + KS.map(k => '<a href="#' + k + '"' + (v.et === k ? ' aria-current="page"' : '') + '>' + ET[k].n + '<span title="Pendentes nesta etapa">' + lista(k).filter(r => !sit(r, k).fim).length + '</span></a>').join('');
    const at = $('etapas').querySelector('[aria-current]'); if (at && $('etapas').scrollWidth > $('etapas').clientWidth) $('etapas').scrollLeft = at.offsetLeft - 16;   // celular: mostra a etapa aberta
    const d = v.def;
    $('titulo').innerHTML = E.busca.trim() ? 'Busca' : d.n + (v.auds && v.mes && !v.pn.direto ? '<span> · ' + nomeAud(v.mes) + '</span>' : ''); $('titulo').className = v.et === 'todos' ? 'fora' : '';
    let h = '';   // primeiro os botões da etapa (vão na linha das etapas), depois a lista
    if (v.meses && v.meses.length){
      const ult = v.meses.slice(-4), anos = new Set(v.meses.map(m => m.slice(0, 4))).size > 1;
      if (v.mes !== '*' && ult.indexOf(v.mes) < 0) ult[0] = v.mes;
      if (v.meses.length > 1) ult.unshift('*');
      h += '<div class="meses" role="group" aria-label="Mês da audiência">' + ult.map(m => '<button type="button" data-ac="mes" data-v="' + m + '" aria-pressed="' + (m === v.mes) + '">' + (m === '*' ? 'Todos' : mesTxt(m, anos)) + '</button>').join('') + '</div>';
      if (v.meses.length > 4) h += '<select class="btn" id="mes-sel" aria-label="Outro mês">' + v.meses.concat(v.mes === '*' ? '*' : []).reverse().map(m => '<option value="' + m + '"' + (m === v.mes ? ' selected' : '') + '>' + mesTxt(m, 1) + '</option>').join('') + '</select>';
    }
    if (d.fases) h += '<div class="meses fases" role="group" aria-label="Fase da etapa">' + Object.keys(d.fases).map(k => '<button type="button" data-ac="fase" data-v="' + k + '" aria-pressed="' + (k === E.fase) + '">' + d.fases[k].r + '<span>' + lista(v.et).filter(r => d.fases[k].de(r) && (d.fases[k].tudo || !sit(r, v.et).fim)).length + '</span></button>').join('') + '</div>';
    h += (d.abas.length ? filtroHtml(v) : '') + (d.topo || []).map(t => '<button type="button" class="btn' + (t[2] ? ' pri' : '') + '" data-ac="' + t[0] + '">' + t[1] + '</button>').join('');
    // redesenho no meio do uso não fecha o filtro nem perde a rolagem e o foco
    const aberto = document.querySelector('.filtro[open]'), foco = aberto && aberto.contains(document.activeElement) ? document.activeElement.dataset : null, rola = {};
    if (aberto) aberto.querySelectorAll('[data-rola]').forEach(x => { rola[x.dataset.rola] = x.scrollTop; }); const rm = aberto ? aberto.querySelector('.fgs').scrollTop : 0;
    $('acoes').innerHTML = h; const nf = document.querySelector('.filtro');
    if (aberto && nf){
      nf.open = true; nf.querySelector('.fgs').scrollTop = rm; nf.querySelectorAll('[data-rola]').forEach(x => { x.scrollTop = rola[x.dataset.rola] || 0; });
      const b = foco && Array.from(nf.querySelectorAll('button')).filter(x => x.dataset.ac === foco.ac && x.dataset.g === foco.g && x.dataset.v === foco.v)[0]; if (b) b.focus({ preventScroll: true });
    }
    if (v.et === 'dashboard'){ $('tela').innerHTML = dashboardHtml(); return pintarCard(); }
    const dentro = v.auds && v.mes;
    h = (v.ver ? '<div class="volta"><a class="lk" href="#dashboard">‹ Dashboard</a><span>' + plural(v.linhas.length, 'cliente', 'clientes') + '</span></div>' : dentro ? (v.pn.direto ? '' : '<div><button type="button" class="lk" data-ac="sairAud">‹ Todas as audiências</button></div>') + (v.fil ? ativosHtml(v) : '') + '<div class="lado">' + painelHtml(v) : ativosHtml(v)) + '<section class="quadro">' + (dentro ? '<header class="gt"><b>' + v.pn.grupos.filter(g => g[0] === E.grupo)[0][1] + '</b>' + plural(v.linhas.length, 'cliente', 'clientes') + '</header>' : '');
    const lote = (d.lote || []).filter(x => x[0] === (v.pn ? E.grupo : v.aba))[0];
    if (lote && v.linhas.length > 1) h += '<div class="lote"><span>' + plural(v.linhas.length, 'cliente', 'clientes') + ' nesta lista</span><button type="button" class="btn" data-ac="' + lote[1] + '">' + lote[2] + '</button></div>';
    if (!v.linhas.length) h += '<p class="vazio">' + (E.busca.trim() ? 'Nenhum cliente encontrado com "' + esc(E.busca.trim()) + '".' : filMarcados(v).length ? 'Nenhum cliente com esses filtros.' : v.auds ? 'Nenhum cliente aqui agora.' : 'Nenhum cliente nesta situação.') + '</p>';
    else {
      h += cabeca(d) +
        v.linhas.slice(0, E.max).map(r => linha(r, d, v.et === 'todos' ? {} : v.pn ? v.pn.sit(r) : sit(r, v.et))).join('') + '</tbody></table></div>' + (v.linhas.length > E.max ? '<button type="button" class="btn mais" data-ac="mais">Mostrar mais (' + (v.linhas.length - E.max) + ')</button>' : '');
    }
    const rolagem = document.querySelector('.rolar'), x = rolagem ? rolagem.scrollLeft : 0;
    $('tela').innerHTML = v.auds && !v.mes ? audienciasHtml(v) : h + '</section>' + (dentro ? '</div>' : '');
    if (x && document.querySelector('.rolar')) document.querySelector('.rolar').scrollLeft = x;
    pintarCard();
    if (v.linhas && !(v.auds && !v.mes)) buscarFotos(v.linhas.slice(0, E.max));
  }
  let V = null;
  const fecharFiltro = () => { const f = document.querySelector('.filtro[open]'); if (f) f.open = false; return !!f; };

  /* ===== petição inicial: só nasce com o clique de uma pessoa (Thiago, 24/12). O clique põe o cliente em petFila; aqui sai uma por vez ===== */
  const petErro = {}, petFora = {}; let petT = 0, petOn = false;
  // um computador por vez: o banco diz se a vez é deste (cliente_reservar)
  const reservar = async (id, campo, min) => { const q = await SB.rpc('cliente_reservar', { p_id: id, p_campo: campo, p_minutos: min }); return !q.error && q.data === true; };
  async function criarPeticoes(){
    if (petOn || LEITURA) return; petOn = true;
    try {
      for (;;){
        const r = lista('protocolo').filter(x => petFila.has(x.id) && sit(x, 'protocolo').k === 'gerando' && !(petFora[x.id] > Date.now()))[0]; if (!r) break;
        const c = chavePet(r), per = periodo(r), v = ef(r);
        if (!(await reservar(r.id, 'peticaoCliqueEm', 5))){ petFora[r.id] = Date.now() + 5 * 60e3; continue; }   // outro computador está fazendo
        try {
          await garantirPasta(r);
          const s = await SB.auth.getSession(), d = await post({ acao: 'peticao', jwt: s.data.session ? s.data.session.access_token : '', pastaId: porId[r.id].pastaId, dados: { nome: nomeP(r.nome), cpf: String(r.cpf).trim(), endereco: v.endereco, uc: v.uc, periodo: per } });
          await gravar(r.id, { periodo: per, endereco: v.endereco, uc: v.uc, peticaoUrl: d.url, peticaoEm: agora(), peticaoChave: c, peticaoCliqueEm: '' });
        } catch(e){ petErro[r.id] = c; try { await gravar(r.id, { peticaoCliqueEm: '' }); } catch(x){} }
        petFila.delete(r.id); desenhar();
      }
    } finally { petOn = false; }
  }

  /* renovação: olha a pasta do Drive até chegarem a procuração e o talão, no máximo a cada 6 horas por cliente e 12 por abertura */
  let vigN = 0;
  async function vigiarPastas(){
    if (LEITURA) return; const seis = 6 * 3600e3;
    while (vigN < 12){
      const r = lista('cadastro').filter(x => x.pastaId && renov(x) && !(Date.now() - Date.parse(x.pastaConfEm || 0) < seis)).sort((a, b) => String(a.pastaConfEm || '').localeCompare(String(b.pastaConfEm || '')))[0]; if (!r) return;
      vigN++;
      const minha = await reservar(r.id, 'pastaConfEm', 360); r.pastaConfEm = agora(); if (!minha) continue;
      try {
        const s = await SB.auth.getSession(), d = await post({ acao: 'conferirDocs', jwt: s.data.session ? s.data.session.access_token : '', pastaId: r.pastaId }), x = porId[r.id] || r, tem = d.tem; if (!tem) continue;
        const pd = Array.from(new Set((x.pastaDocs || []).concat([['procuracao', 'procuracao'], ['rg', 'rg_frente'], ['cpf', 'cpf'], ['luz', 'luz']].filter(c => tem[c[0]]).map(c => c[1])))), falta = ['procuracao', 'luz'].filter(k => pd.concat(x.campoDocs || []).indexOf(k) < 0);
        await gravar(r.id, Object.assign({ pastaDocs: pd, faltaDocs: falta }, falta.length ? {} : { docsCompletos: true })); indexar(); desenhar();
        if (!falta.length) toast('Documentos completos · ' + r.nome + ' foi para o Protocolo');
      } catch(e){}
    }
  }

  /* ===== card lateral ===== */
  const X = '<button type="button" class="x" data-ac="fechar" aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button>';
  // fotos: só as dos clientes que estão na tela, já recortadas no rosto; ficam na memória até fechar a página
  const fotos = {};
  const fotoDe = r => mesmos(r).map(x => fotos[x.id]).filter(Boolean)[0] || '';
  const fotosVindo = new Set();
  function buscarFotos(l){ const p = lerFotos(l).catch(() => {}); fotosVindo.add(p); p.then(() => fotosVindo.delete(p)); return p; }
  // para o convite: espera as fotos já recortadas (no máximo 1 minuto) e devolve { id: foto }
  async function fotosProntas(l){ buscarFotos(l); await Promise.race([Promise.all([...fotosVindo]), new Promise(ok => setTimeout(ok, 60000))]); const m = {}; l.forEach(r => { const f = fotoDe(r); if (f) m[r.id] = f; }); return m; }
  async function lerFotos(l){
    const rostos = [];
    const ids = []; l.forEach(r => { if (fotoDe(r)) return; const x = ordAcoes(r).filter(y => y.temFoto && !(y.id in fotos))[0]; if (x && ids.indexOf(x.id) < 0) ids.push(x.id); });
    ids.forEach(id => { fotos[id] = ''; });
    for (let i = 0; i < ids.length; i += 30){
      const p = ids.slice(i, i + 30), q = await SB.from('clientes').select('id,foto:data->>fotoCliente').in('id', p);
      if (q.error){ p.forEach(id => { delete fotos[id]; }); continue; }
      for (const y of q.data || []){
        if (!/^data:image\/(jpeg|png);base64,/.test(y.foto || '')) continue;
        rostos.push(window.NovoRosto(y.id, y.foto, f => {
          fotos[y.id] = f; const c = porId[y.id]; if (!c) return;
          mesmos(c).forEach(m => document.querySelectorAll('#tela tr[data-id="' + CSS.escape(m.id) + '"] .cli>i').forEach(e => { e.innerHTML = '<img alt="" src="' + esc(f) + '">'; }));
          if (E.card && mesmos(c).some(m => m.id === E.card)) pintarCard();
        }).catch(() => {}));
      }
    }
    await Promise.all(rostos);
  }
  let focoAntes = null;
  function abrirCard(id){
    const r = porId[id]; if (!r) return;
    if (!E.card) focoAntes = id;
    E.card = r.id; E.ctx = V && ET[V.et] ? V.et : '';
    pintarCard(true); $('card').scrollTop = 0; $('card').focus({ preventScroll: true });
    buscarFotos([r]);
  }
  function fecharCard(){
    guardarObs(); E.card = null; $('card').hidden = $('veu').hidden = true;
    const b = focoAntes && document.querySelector('tr[data-id="' + CSS.escape(focoAntes) + '"] .cli'); if (b) b.focus({ preventScroll: true });
  }
  async function guardarObs(){
    const t = $('obs'); if (!t) return; const r = porId[t.dataset.id];
    if (r && t.value.trim() !== String(r.obs || '').trim()) try { await gravar(r.id, { obs: t.value.trim() }); toast('Observação salva.'); } catch(e){ toast(e.message); }
  }
  const li = (a, b, c) => '<div class="li"><span>' + a + '</span><div>' + b + '</div>' + (c || '') + '</div>';
  const lk = (t, ac, r, c, x) => '<button type="button" class="lk' + (c ? ' ' + c : '') + '" data-ac="' + ac + '" data-id="' + esc(r.id) + '"' + (x || '') + '>' + t + '</button>';
  const lkUrl = (t, u) => url(u) ? '<a class="lk" target="_blank" rel="noopener" href="' + esc(url(u)) + '">' + t + '</a>' : '';
  function trilha(r){
    const at = etapaDe(r), ix = KS.indexOf(at);
    const d = { cadastro: br(r.criadoEm).slice(0, 5), protocolo: br(r.protocolo).slice(0, 5), audiencia: br(r.audData).slice(0, 5), execucao: ganhou(r) ? (r.recebidoEm ? 'Recebido' : execFim(r) ? 'Finalizada' : r.alvaraEm ? 'Alvará' : r.execucaoEm ? br(r.execucaoEm).slice(0, 5) : 'Não iniciada') : '', pagamento: pago(r) ? 'Pago ' + br(r.repasse && r.repasse.data).slice(0, 5) : ganhou(r) ? 'A pagar' : '' };
    return '<ol class="trilha" aria-label="Etapas da ação">' + KS.map((k, i) => {
      const ok = k === 'execucao' ? execFim(r) : k === 'pagamento' ? pago(r) : i < ix;
      return '<li class="' + (ok ? 'ok' : i === ix ? 'on' : '') + '"' + (i === ix ? ' aria-current="step"' : '') + '>' + ET[k].n + '<small>' + (d[k] || '–') + '</small></li>';
    }).join('') + '</ol>';
  }
  function historico(r){
    const h = [], ad = (d, t) => { if (d) h.push([dia(d), t]); };
    ad(r.criadoEm, (renov(r) ? 'Renovação cadastrada' : 'Cliente cadastrado') + (r.origem === 'campo' ? ' pelo app' : ''));
    ad(r.cobradoEm, 'Documentos cobrados no WhatsApp'); ad(r.peticaoEm, 'Petição pronta'); ad(r.protocolo, 'Protocolado'); ad(r.listaEnviadaEm, 'Enviado na lista para a secretaria');
    if (avisado(r)) ad(r.avisadoEm, 'Avisado' + (MEIO[r.meioAviso] ? ' por ' + MEIO[r.meioAviso] : ''));
    ad(r.confirmouEm, 'Confirmou que vai');
    if (r.audData && passou(r)) ad(r.audData, 'Audiência' + (sit(r, 'audiencia').k === 'lancar' ? '' : ': ' + sit(r, 'audiencia').t.toLowerCase()));
    ad(r.execucaoEm, 'Execução iniciada'); ad(r.alvaraEm, 'Alvará expedido'); ad(r.recebidoEm, 'Recebido ' + (r.valorRecebido ? brl(r.valorRecebido) : ''));
    if (r.repasse && r.repasse.data) ad(r.repasse.data, 'Pago ' + brl(r.repasse.valor) + (r.repasse.forma === 'dinheiro' ? ' em dinheiro' : ' no Pix'));
    (r.pagamentosDesfeitos || []).forEach(x => ad(x.desfeitoEm, 'Pagamento de ' + brl(x.valor) + ' desfeito: ' + x.motivo));
    if (r.aditadoEm) ad(r.aditadoEm, 'Aditamento do período');
    if (r.naoRenova) ad(r.naoRenovaEm, 'Não quis renovar' + (r.naoRenovaMotivo ? ': ' + r.naoRenovaMotivo : ''));
    return h.reverse().sort((a, b) => b[0].localeCompare(a[0]));
  }
  function pintarCard(novo){
    const c = $('card'); if (!E.card) return;
    const r = porId[E.card]; if (!r){ E.card = null; c.hidden = $('veu').hidden = true; return; }
    if (!novo && document.activeElement === $('obs')) return;   // não apaga o que está sendo digitado
    const ac = ordAcoes(r), f = fotoDe(r), s = proximo(r), et = etapaDe(r), pasta = url(r.pastaUrl);
    let h = '<div class="cc"><div class="foto">' + (f ? '<img alt="Foto do cliente" src="' + f + '">' : '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="31" r="15"/><path d="M10 84c0-22 13-33 30-33s30 11 30 33z"/></svg>') + '</div><div><h2' + (curu(r) ? ' class="curu"' : '') + '>' + esc(r.nome) + '</h2><p>' + esc(r.cpf || 'Sem CPF') + ' · ' + (temTel(r) ? esc(mTel(r.contato)) : 'Sem número') + '</p></div>' + X + '</div>';
    h += '<div class="linha-b">' + (temTel(r) ? '<button type="button" class="btn" data-ac="conversar" data-id="' + esc(r.id) + '">WhatsApp</button>' : '') + (pasta ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(pasta) + '">Pasta no Drive</a>' : '') + '<button type="button" class="btn" data-ac="editar" data-id="' + esc(r.id) + '">Editar</button></div>';
    h += '<nav class="acoes" aria-label="Ações do cliente">' + ac.map((x, i) => { const p = proximo(x); return '<button type="button" data-ac="trocar" data-id="' + esc(x.id) + '" aria-pressed="' + (x.id === r.id) + '">' + (ac.length - i) + 'ª ação' + chip(ET[etapaDe(x)].n, p.fim ? 'g' : p.c) + '</button>'; }).join('') + '</nav>' + trilha(r);
    h += '<div class="prox"><div><small>' + (s.fim ? 'Situação' : 'Próximo passo') + '</small><b>' + esc(s.f || (ganhou(r) ? 'Tudo concluído' : s.t)) + '</b></div>' + (s.ac ? '<button type="button" data-ac="' + s.ac + '" data-id="' + esc(r.id) + '">' + s.bt + '</button>' : '') + '</div>';
    if (et === 'cadastro' || (et === 'protocolo' && !proc(r))){
      const ds = ['rg_frente', 'cpf', 'procuracao', 'luz'];
      h += '<section><h3>Documentos</h3>' + ds.map(k => li(DOC[k], chip(...DS[(et === 'protocolo' ? naPasta : docCad)(r, k)]), (et === 'protocolo' && naPasta(r, k) === 'falta') || docCad(r, k) === 'falta' || doc(r, k) === '?' ? lk('Anexar', 'arquivo', r, '', ' data-k="' + k + '"') : lkUrl('Ver', (naPasta(r, k) === 'antiga' && anterior(r) || r).pastaUrl))).join('') + (petPronta(r) || proc(r) && r.peticaoUrl ? li('Petição', chip('Pronta', 'g'), lkUrl('Abrir', r.peticaoUrl)) : '') + (et === 'cadastro' && faltam(r).length && temTel(r) ? li('Cobrança', r.cobradoEm ? 'Cobrado em ' + br(r.cobradoEm) : 'Ainda não cobrado', lk('Cobrar no WhatsApp', 'cobrar', r)) : '') + '</section>';
    }
    if (!proc(r) && em(r, 'protocolo')){
      const at = robo.ocupado(r);
      h += '<section><h3>Protocolo</h3>' + li('Período', (periodo(r) ? esc(perTxt(periodo(r))) + seisHtml(periodo(r)) : 'Não definido' + seisHtml(periodoSug(r))), at ? '' : lk('Alterar dados', 'dados', r)) + (at || (!ROBO && sit(r, 'protocolo').ac === 'numero') ? '' : li('Processo', 'Ainda sem número', lk('Protocolar', 'numero', r))) + (petPronta(r) && !at ? li('PDFs', 'Para anexar no PROJUDI', lk('Baixar documentos', 'baixarDocs', r)) : '') + (ROBO && r.robo && (r.robo.log || []).length ? li('Robô', esc(r.robo.log[r.robo.log.length - 1].msg), lk('Ver passos', 'revisar', r)) : '') + '</section>';
    }
    if (proc(r)){
      h += '<section><h3>Processo</h3>' + li('Número', esc(proc(r)), lk('Copiar', 'copiar', r, '', ' data-v="' + esc(proc(r)) + '"')) + li('Protocolo', esc(br(r.protocolo)) || '–', !r.audData && !r.resultado ? lk('Tirar número', 'tirarNumero', r, 'r') : '') + (perTxt(r.periodo) ? li('Período', esc(perProc(r)) + procHtml(r), aditar(r) || r.aditadoEm ? lk(r.aditadoEm ? 'Alterar aditamento' : 'Lançar aditamento', 'aditamento', r) : '') : '') +
        li('Audiência', r.audData ? esc(br(r.audData) + (r.audHora ? ', ' + r.audHora : '')) : 'Ainda não marcada', ganhou(r) ? '' : lk(r.audData ? 'Alterar' : 'Lançar', 'pautar', r));
      if (r.audData){
        if (!passou(r) || avisado(r)) h += li('Aviso', avisado(r) ? chip(MEIO[r.meioAviso] || 'Avisado', 'g') : chip('Falta avisar', 'a'), passou(r) ? '' : lk(avisado(r) ? 'Avisar de novo' : 'Avisar', 'avisar', r));
        if (!passou(r) && avisado(r)) h += li('Confirmou', r.confirmouEm ? chip('Sim', 'g') : chip('Não respondeu', 'a'), lk(r.confirmouEm ? 'Desmarcar' : 'Marcar que confirmou', 'confirmou', r));
        const a = sit(r, 'audiencia'); if (a.k !== 'marcada') h += li('Resultado', chip(a.t, a.c), lk(a.k === 'lancar' ? 'Lançar' : 'Alterar', 'resultado', r));
      }
      h += '</section>';
    }
    if (ganhou(r)){
      const p = sit(r, 'pagamento'), e = sit(r, 'execucao'), din = r.formaReceber === 'dinheiro';
      h += '<section><h3>Dinheiro</h3>' + li('Cliente', pago(r) ? chip('Recebeu ' + brl(r.repasse && r.repasse.valor || valorCli(r)), 'g') : chip(p.t, p.c), !pago(r) && s !== p && p.ac && p.ac !== s.ac ? lk(p.bt, p.ac, r) : '');
      if (!pago(r)) h += li('Recebe por', din ? 'Dinheiro' : r.pixChave ? esc(r.pixChave) + (terceiro(r) ? '<br><small>no nome de ' + esc(r.pixTitular) + '</small>' : '') : 'Não informado', lk(din || r.pixChave ? 'Alterar' : 'Informar', 'pix', r)) + (!din && r.pixChave && !pixErrado(r) ? li('', '', lk('Marcar Pix como errado', 'pixErrado', r, 'r')) : '') + (r.liberadoPagar === true ? li('Liberado', 'Pode pagar sem renovação') : '') + (!novaAcao(r) ? li('Renovação', r.naoRenova ? 'Não quis' + (r.naoRenovaMotivo ? ': ' + esc(r.naoRenovaMotivo) : '') : 'Ainda não renovou', r.naoRenova ? lk('Desfazer', 'renovaSim', r) : lk('Não quis renovar', 'naoQuis', r)) : '');
      h += li('Execução', chip(e.t, e.c), e.ac && e.ac !== s.ac ? lk(e.bt, e.ac, r) : '') + (r.recebidoEm ? li('Escritório', 'Recebeu ' + brl(r.valorRecebido)) : '') + (r.execucaoEm || r.alvaraEm || r.recebidoEm ? li('', '', lk('Corrigir datas da execução', 'corrigirExec', r)) : '') + (pago(r) ? li('', '', lk('Desfazer pagamento', 'desfazerPago', r, 'r')) : '') + '</section>';
    }
    const en = [r.endereco && li('Endereço', esc(r.endereco)), r.uc && li('UC', esc(r.uc)), prosp(r) && li('Prospectador', esc(prosp(r)))].filter(Boolean).join('');
    if (en) h += '<section><h3>Dados</h3>' + en + '</section>';
    h += '<section><h3>Histórico</h3><dl class="hist">' + historico(r).map(x => '<dt>' + br(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl></section><section><h3><label for="obs">Observação</label></h3><textarea id="obs" data-id="' + esc(r.id) + '" placeholder="Escreva algo sobre este cliente">' + esc(r.obs || '') + '</textarea></section>';
    c.innerHTML = h; c.hidden = $('veu').hidden = false;
  }

  /* ===== avisos e janelas ===== */
  let toastT = 0, desfaz = null;
  function toast(t, volta){
    clearTimeout(toastT); desfaz = volta || null;
    $('toast').innerHTML = '<span>' + esc(t) + '</span>' + (volta ? '<button type="button" data-ac="desfazer">Desfazer</button>' : '');
    $('toast').hidden = false; toastT = setTimeout(() => { $('toast').hidden = true; }, volta ? 9000 : 4500);
  }
  // janela única: fn(form) devolve/lança; Error vira a mensagem vermelha no rodapé
  function janela(o){
    const d = $('dlg'); d.className = 'dlg' + (o.g ? ' g' : '');
    d.innerHTML = '<form novalidate><header><div><h2 id="dlg-t">' + esc(o.t) + '</h2>' + (o.s ? '<p>' + esc(o.s) + '</p>' : '') + '</div>' + X.replace('data-ac="fechar"', 'data-ac="fecharDlg"') + '</header><div class="corpo">' + o.c + '</div><footer><p class="erro" role="alert"></p>' + (o.extra || '') + '<button type="button" class="btn" data-ac="fecharDlg">' + (o.ok ? 'Cancelar' : 'Fechar') + '</button>' + (o.ok ? '<button type="submit" class="btn pri">' + o.ok + '</button>' : '') + '</footer></form>';
    const f = d.querySelector('form'), er = f.querySelector('.erro');
    f.addEventListener('submit', async e => {
      e.preventDefault(); const b = f.querySelector('[type=submit]'); if (!b || b.disabled) return;
      const t = b.textContent; b.disabled = true; er.textContent = '';
      try { b.textContent = 'Salvando…'; if (await o.fn(f, m => { b.textContent = m; }) !== false) d.close(); }
      catch(x){ er.textContent = x.message || String(x); if (x.campo && f.elements[x.campo]) f.elements[x.campo].focus(); }
      b.disabled = false; b.textContent = t;
    });
    f.addEventListener('input', e => {
      const m = { cpf: mCpf, tel: mTel, processo: mProc }[e.target.dataset.m]; if (m && e.target.selectionStart === e.target.value.length) e.target.value = m(e.target.value);
      if (o.muda) o.muda(f, e.target);
    });
    window.Bairros.ligar(f.elements.bai);
    if (!d.open) d.showModal();
    if (o.muda) o.muda(f, null);
    const p = f.querySelector('.corpo input:not([type=radio]):not([type=checkbox]):not([type=file]),.corpo textarea'); if (p && !p.value) p.focus();
    return f;
  }
  const falha = (m, campo) => { const e = new Error(m); e.campo = campo; throw e; };
  const cp = (t, nome, v, o) => { o = o || {}; return '<label class="cp ' + (o.w || '') + '"><span>' + t + '</span><input name="' + nome + '" value="' + esc(v || '') + '" type="' + (o.tipo || 'text') + '" autocomplete="off"' + (o.m ? ' data-m="' + o.m + '" inputmode="numeric"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.x || '') + '>' + (o.d ? '<small>' + o.d + '</small>' : '') + '</label>'; };
  const ops = (nome, l, v) => '<div class="op" role="radiogroup">' + l.map(o => '<label><input type="radio" name="' + nome + '" value="' + o[0] + '"' + (o[0] === v ? ' checked' : '') + '>' + o[1] + '</label>').join('') + '</div>';
  const val = (f, n) => { const e = f.elements[n]; return e ? String(e.value || '').trim() : ''; };
  const confirmar = (t, c, ok) => new Promise(res => { let sim = false; janela({ t, c: '<p style="margin:0">' + c + '</p>', ok, fn: () => { sim = true; } }); $('dlg').addEventListener('close', () => res(sim), { once: true }); });

  /* endereço em 3 campos + cidade fixa */
  const FIM = 'Alvarães/AM, CEP 69475-000';
  function endSep(v){
    const p = String(v || '').split(/\s*,\s*/).filter(x => x && !/^alvar(a|ã)es|^cep|^am$|69475/i.test(x)), i = p.findIndex(x => /^(n[º°o]?\.?\s*)?(\d+[a-z]?|s\s*\/?\s*n)\.?$/i.test(x));
    if (!p.length) return { log: '', num: '', bai: '' };
    return i > 0 ? { log: p.slice(0, i).join(', '), num: p[i], bai: p.slice(i + 1).join(', ') } : { log: p[0], num: '', bai: p.slice(1).join(', ') };
  }
  const endHtml = v => { const e = endSep(v); return cp('Logradouro', 'log', e.log, { w: 'c4', ph: 'Rua, avenida, comunidade' }) + cp('Número', 'num', e.num, { w: 'c2', ph: '123 ou S/N' }) + cp('Bairro ou comunidade', 'bai', e.bai, { w: 'c6', ph: 'Escreva e escolha na lista', d: FIM }); };
  // endereço da ação anterior com o bairro já no nome da lista
  const endArrumado = v => { const e = endSep(v), b = window.Bairros.doEndereco(e.log, e.bai); return b ? Object.assign(e, { bai: b }) : e; };
  function endLer(f, obrig){
    const l = val(f, 'log'), n = val(f, 'num'), b = val(f, 'bai');
    if (!l && !n && !b && !obrig) return '';
    if (!l) falha('Preencha o logradouro.', 'log'); if (!n) falha('Preencha o número (sem número, escreva S/N).', 'num'); if (!b) falha('Preencha o bairro.', 'bai');
    const eb = f.elements.bai;   // endereço antigo que ninguém mexeu passa como está; bairro escrito agora tem que sair da lista
    if ((eb.dataset.exige || b !== eb.defaultValue.trim()) && !window.Bairros.valido(b, eb.dataset.livre)) falha('Escolha o bairro na lista. Se ele não estiver lá, toque em Usar.', 'bai');
    return [l, /^s\s*\/?\s*n\.?$/i.test(n) ? 'S/N' : n, b, FIM].join(', ');
  }
  const prospSel = v => '<label class="cp"><span>Prospectador</span><select name="prosp"><option value="">Sem prospectador</option>' + E.prosp.slice().sort(porNome).map(p => '<option value="' + esc(p.id) + '"' + (p.id === v ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>';
  function telLer(f){ const t = val(f, 'tel'); if (t && foneD(t).length < 10) falha('O telefone está incompleto. Use DDD e número.', 'tel'); return t ? '+55 ' + mTel(t) : ''; }

  /* período da petição: "[DIA DE] MÊS DE ANO ATÉ A PRESENTE DATA" */
  const MM = MES.map(m => m.toUpperCase());
  const perUm = (d, cheio) => { const p = d.split('-'); return (cheio ? '' : p[2] + ' DE ') + MM[+p[1] - 1] + ' DE ' + p[0]; };
  function perLer(t){
    const m = String(t || '').toUpperCase().match(/^(?:(\d{1,2}) (?:DE )?)?([A-ZÇ]+) DE (\d{4}) ATÉ (?:A PRESENTE DATA|(?:(\d{1,2}) DE )?([A-ZÇ]+) DE (\d{4}))\.?$/), n = x => MM.indexOf(x) + 1;
    if (!m || !n(m[2])) return { ini: '', cheio: false, fim: '' };
    return { ini: m[3] + '-' + p2(n(m[2])) + '-' + p2(m[1] || 1), cheio: !m[1], fim: m[6] && n(m[5]) ? m[6] + '-' + p2(n(m[5])) + '-' + p2(m[4] || new Date(+m[6], n(m[5]), 0).getDate()) : '' };
  }

  /* ===== Drive (script do escritório) ===== */
  const FALTA = { peticao: 'petição inicial', procuracao: 'procuração', documentos: 'documentos pessoais', identidade: 'RG e CPF (pasta da ação anterior)', luz: 'talão de luz' };
  async function post(corpo, parcial){   // parcial: devolve o que veio mesmo com documento faltando
    if (LEITURA) throw new Error('Modo só leitura: nada foi enviado.');
    const u = await SB.rpc('campo_url_equipe'); if (u.error || !u.data) throw new Error('O envio para o Drive não está configurado.');
    const r = await fetch(u.data, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corpo) });
    let d = null; try { d = JSON.parse(await r.text()); } catch(e){}
    if (parcial && d && Array.isArray(d.arquivos)) return d;
    if (d && d.falta && d.falta.length) throw new Error('Falta na pasta do Drive: ' + d.falta.map(k => FALTA[k] || k).join(', ') + '.');
    if (!d || !d.ok) throw new Error(d && d.erro || 'O Drive não respondeu. Tente de novo.');
    return d;
  }
  const b64 = b => new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1]); l.onerror = no; l.readAsDataURL(b); });
  function script(src, pronto){ return pronto() ? Promise.resolve(pronto()) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = () => pronto() ? ok(pronto()) : no(new Error('Não carregou.')); s.onerror = () => no(new Error('Não carregou. Tente de novo.')); document.head.appendChild(s); }); }
  const pdfLib = () => script('vendor/jspdf.umd.min.js', () => window.jspdf && window.jspdf.jsPDF);
  async function reduzir(arq, max, q){
    const u = URL.createObjectURL(arq);
    try {
      const im = new Image(); im.src = u; await im.decode().catch(() => { throw new Error('Não consegui abrir a foto ' + arq.name + '. Use JPG, PNG ou PDF.'); });
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return { d: c.toDataURL('image/jpeg', q), w: c.width, h: c.height };
    } finally { URL.revokeObjectURL(u); }
  }
  const NOMEDOC = { procuracao: 'PROCURAÇÃO', rg_frente: 'RG', cpf: 'CPF', luz: 'TALÃO DE LUZ', cliente: 'FOTO DO CLIENTE' };
  // escolhe os arquivos e passa cada foto pelo recorte; cancelar o recorte deixa a foto de fora
  function pegar(k, fn){
    escolher(k, async arqs => {
      const l = [], imgs = arqs.filter(a => /^image\//.test(a.type)); let n = 0;
      if (arqs.some(a => imgs.indexOf(a) < 0 && (a.type !== 'application/pdf' || k === 'cliente'))) return avisoArq(k === 'cliente' ? 'A foto do cliente tem que ser imagem.' : 'Só fotos (JPG, PNG) ou PDF.');
      try {
        for (const a of arqs){
          if (imgs.indexOf(a) < 0){ l.push({ pdf: true, file: a, nome: a.name }); continue; }
          const it = await window.NovoRecorte.nova(k, a); n++;
          if (await window.NovoRecorte.editar(DOC[k] + (imgs.length > 1 ? ' · foto ' + n + ' de ' + imgs.length : ''), k, it)) l.push(it);
        }
      } catch(e){ return avisoArq(e.message); }
      if (l.length) fn(l);
    });
  }
  // com janela aberta o aviso preto fica atrás dela: a mensagem vai para o rodapé da janela
  function avisoArq(m){ const e = $('dlg').open && $('dlg').querySelector('.erro'); if (e) e.textContent = m; else toast(m); }
  // fotos recortadas viram um PDF só; PDF vai como está; a foto do cliente vai em JPG
  async function montar(k, itens, ren){
    const base = NOMEDOC[k] + (ren && k === 'luz' ? ' ATUALIZADO' : ren && k === 'procuracao' ? ' ATUALIZADA' : ''), out = [], pdfs = itens.filter(a => a.pdf), imgs = itens.filter(a => !a.pdf);
    for (const [i, p] of pdfs.entries()) out.push({ nome: base + (pdfs.length + imgs.length > 1 ? ' - ' + (i + 1) : '') + '.pdf', mime: 'application/pdf', b64: await b64(p.file) });
    if (k === 'cliente') for (const im of imgs) out.push({ nome: base + '.jpg', mime: 'image/jpeg', b64: await b64(im.blob) });
    else if (imgs.length){
      const J = await pdfLib(), doc = new J({ unit: 'mm', format: 'a4' });
      for (const [i, im] of imgs.entries()){ const s = Math.min(194 / im.w, 281 / im.h); if (i) doc.addPage(); doc.addImage('data:image/jpeg;base64,' + await b64(im.blob), 'JPEG', (210 - im.w * s) / 2, (297 - im.h * s) / 2, im.w * s, im.h * s); }
      out.push({ nome: base + '.pdf', mime: 'application/pdf', b64: doc.output('datauristring').split(',')[1] });
    }
    return out;
  }
  async function token(p){ const q = await SB.rpc('painel_token_envio', { p_prosp: p || null }); if (q.error) throw new Error('Sem permissão para enviar arquivos.'); return q.data; }
  const novoEnvio = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  // cliente sem pasta: cria na hora (a renovação ganha nome próprio, para não cair na pasta da ação anterior)
  async function garantirPasta(r){
    if (r.pastaId) return;
    const s = await SB.auth.getSession(), d = await post({ acao: 'pasta', jwt: s.data.session ? s.data.session.access_token : '', nome: r.nome + (renov(r) ? ' - RENOVAÇÃO ' + br(hoje()).replace(/\//g, '.') : ''), etapa: 'pendente', pastaId: '' });
    if (!d.id) throw new Error('Não consegui criar a pasta no Drive.');
    await gravar(r.id, { pastaId: d.id, pastaUrl: d.url });
  }
  async function anexar(r, k, arqs){
    await garantirPasta(r); r = porId[r.id];
    const l = await montar(k, arqs, renov(r)), tk = await token(r.responsavelId), envio = novoEnvio(), d = new Date(), q = ' - ' + p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p2(d.getHours()) + 'h' + p2(d.getMinutes());
    for (const a of l) await post({ acao: 'arquivo', token: tk, envio, completar: r.id, cliente: r.nome, nome: a.nome.replace(/(\.\w+)$/, q + '$1'), mime: a.mime, b64: a.b64 });
    try { await post({ acao: 'completar', token: tk, envio, completar: r.id, docs: [k] }); } catch(e){}
    await gravar(r.id, { campoDocs: (r.campoDocs || []).filter(x => x !== k).concat(k), faltaDocs: (r.faltaDocs || []).filter(x => x !== k), docsAnexadosPainel: (r.docsAnexadosPainel || []).concat({ k, em: agora(), por: E.eu }) });
    indexar(); desenhar();
  }
  // vê se o RG e o CPF estão na pasta do cliente. Não copia da ação anterior: os PDFs antigos misturam RG com procuração e talão velhos
  async function olharDocs(r){
    let ok = false;
    if (r.pastaId){
      const s = await SB.auth.getSession(), t = (await post({ acao: 'conferirDocs', jwt: s.data.session ? s.data.session.access_token : '', pastaId: r.pastaId })).tem || {}, x = porId[r.id];
      await gravar(r.id, { pastaDocs: Array.from(new Set((x.pastaDocs || []).concat(t.rg ? 'rg_frente' : [], t.cpf ? 'cpf' : []))) });
      ok = !faltaPasta(porId[r.id]).length;
    }
    await gravar(r.id, { rgCpfSt: ok ? 'ok' : 'naoTem', rgCpfEm: agora() }); return ok;
  }
  function escolher(k, fn){ const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = k === 'cliente' ? 'image/*' : 'image/*,application/pdf'; i.id = 'arq-tmp'; i.hidden = true; const velho = $('arq-tmp'); if (velho) velho.remove(); document.body.appendChild(i); i.onchange = () => { const l = Array.from(i.files); i.remove(); if (l.length) fn(l); }; i.click(); }

  /* ===== planilhas e PDF ===== */
  function baixar(nome, blob){ const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
  async function excel(titulo, cols, linhas, nome){
    const XL = await script('vendor/exceljs.min.js', () => window.ExcelJS), wb = new XL.Workbook(), ws = wb.addWorksheet(titulo.slice(0, 30), { views: [{ state: 'frozen', ySplit: 3 }], pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow([titulo]).font = { size: 15, bold: true }; ws.addRow([plural(linhas.length, 'cliente', 'clientes') + ' · ' + br(hoje())]).font = { color: { argb: 'FF6B7280' } };
    const c = ws.addRow(cols.map(x => x[0])); c.height = 22;
    c.eachCell(x => { x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF141414' } }; x.alignment = { vertical: 'middle' }; });
    linhas.forEach((r, i) => ws.addRow(cols.map(x => x[1](r, i))));
    ws.columns.forEach((x, i) => { x.width = Math.min(60, Math.max(cols[i][0].length, ...linhas.slice(0, 400).map((r, j) => String(cols[i][1](r, j)).length)) + 3); });
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: cols.length } };
    baixar(nome + ' ' + hoje() + '.xlsx', new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }
  async function pdfSecretaria(l){
    const J = await pdfLib(), d = new J({ unit: 'mm', format: 'a4' }); let y = 0, pag = 0;
    const topo = () => {
      if (pag++) d.addPage(); y = 18;
      if (pag === 1){ d.setFont('helvetica', 'bold'); d.setFontSize(14); d.text('Processos aguardando designação de audiência', 14, y); d.setFont('helvetica', 'normal'); d.setFontSize(10); d.text('Rodrigues Litaiff Advogados Associados · Ré: Âmbar Energia · ' + plural(l.length, 'processo', 'processos') + ' · ' + br(hoje()), 14, y + 6); y += 15; }
      d.setFillColor(20, 20, 20); d.rect(14, y - 5, 182, 7.5, 'F'); d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(9.5);
      d.text('Nº', 16, y); d.text('Processo', 26, y); d.text('Autor', 82, y); d.text('Protocolo', 175, y); d.setTextColor(20, 20, 20); d.setFont('helvetica', 'normal'); y += 8;
    };
    topo();
    l.forEach((r, i) => { if (y > 282) topo(); d.text(String(i + 1), 16, y); d.text(proc(r), 26, y); d.text(d.splitTextToSize(r.nome || '', 90)[0], 82, y); d.text(br(r.protocolo), 175, y); d.setDrawColor(226, 228, 234); d.line(14, y + 2.2, 196, y + 2.2); y += 7; });
    for (let i = 1; i <= pag; i++){ d.setPage(i); d.setFontSize(8.5); d.text('Página ' + i + ' de ' + pag, 196, 291, { align: 'right' }); }
    baixar('Lista para a secretaria ' + hoje() + '.pdf', d.output('blob'));
  }

  /* ===== WhatsApp ===== */
  const WA = 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nPassando para lembrar da audiência contra a Âmbar Energia:\n{audiencia}\n📍 *Novo Fórum de Justiça da Comarca de Alvarães*\n\nÉ obrigatório levar documento com foto (RG ou CNH). Se faltar, o processo pode ser encerrado.\n\nPor favor, responda *OK* para confirmar que recebeu. Qualquer dúvida, é só responder esta mensagem.';
  const CONV = { local: 'Novo Fórum de Justiça da Comarca de Alvarães', escritorio: 'Dr. Thiago Litaiff - Advogado - OAB/AM 19.876', telefone: '', orientacao: 'É obrigatório levar documento com foto (RG ou CNH). Se faltar, o processo pode ser encerrado.' };
  const SEM = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  function msgAviso(r){
    const p = r.audData.split('-'), d = '📅 *' + p[2] + ' de ' + MES[+p[1] - 1].toLowerCase() + ' de ' + p[0] + ' (' + SEM[new Date(+p[0], +p[1] - 1, +p[2]).getDay()] + ')*\n🕑 *' + window.NovoConvites.hora(r.audHora) + '*';
    const t = (E.cfg.waAviso || WA).split('{nome}').join(String(r.nome || '').trim().split(/\s+/)[0]).split('{audiencia}').join(d);
    return r.online ? t.replace(/📍.*\n?/, '💻 *Audiência online, por videochamada*\n') : t;
  }
  const COBRA = 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nPara darmos andamento na sua ação contra a Âmbar Energia, ainda falta:\n{documentos}\n\nVocê pode responder por aqui. Assim que recebermos, damos entrada no processo.';
  const PEDE = { rg_frente: 'Foto do RG (frente e verso)', cpf: 'Foto do CPF', procuracao: 'Procuração assinada', luz: 'Talão de luz mais recente' };
  const msgCobra = r => (E.cfg.waCobra || COBRA).split('{nome}').join(String(r.nome || '').trim().split(/\s+/)[0]).split('{documentos}').join(aPedir(r).map(k => '• *' + PEDE[k] + '*').join('\n'));
  // lista de clientes para abrir a conversa e marcar um por um: o = { t, s, msg(r), dica, sub(r), campos, feito }
  function listaWa(o, l){
    const f = janela({ g: 1, t: o.t, s: o.s, c: '<p class="msg">' + esc(o.msg(l[0])) + '</p><p class="dica">' + o.dica + '</p><div class="lista">' + l.map(r => '<div data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>' + esc(mTel(r.contato) + ' · ' + o.sub(r)) + '</small></div><button type="button" class="btn" data-w="abrir">Abrir conversa</button><button type="button" class="btn pri" data-w="ok">' + o.feito + '</button></div>').join('') + '</div>' });
    f.addEventListener('click', async e => {
      const b = e.target.closest('[data-w]'); if (!b) return; const x = b.closest('[data-r]'), r = porId[x.dataset.r];
      if (b.dataset.w === 'abrir'){ f.querySelector('.msg').textContent = o.msg(r); if (window.QE_TESTE) f.querySelector('.erro').textContent = 'No site de teste o WhatsApp não abre (número inventado).'; else abrirWa(r, o.msg(r)); return; }
      b.disabled = true; try { await salvar(r, o.campos()); x.innerHTML = '<div class="nm">' + esc(r.nome) + '</div>' + chip(o.feito, 'g'); } catch(er){ b.disabled = false; f.querySelector('.erro').textContent = er.message; }
    });
  }
  function abrirWa(r, t){   // no teste os números são inventados: não abre conversa com ninguém
    if (window.QE_TESTE) return toast('No site de teste o WhatsApp não abre (número inventado).');
    window.open('https://wa.me/55' + foneD(r.contato) + (t ? '?text=' + encodeURIComponent(t) : ''), '_blank', 'noopener');
  }
  const campoAviso = m => ({ situacao: 'avisado', avisado: true, avisadoEm: hoje(), meioAviso: m });

  /* ===== botões ===== */
  const SEM_RES = { resultado: '', comparecimento: '', concluso: false };
  const pautaCampos = (d, h) => Object.assign({ audData: d, audHora: h, situacao: 'pendente', avisado: false, avisadoEm: '', meioAviso: '', confirmouEm: '' }, SEM_RES);
  // janela com uma data só (execução, alvará…)
  function janelaData(r, t, campo, rot, msg, mais){
    janela({ t, s: r.nome, ok: 'Salvar', c: '<div class="cps">' + cp(rot, campo, hoje(), { tipo: 'date', x: ' max="' + hoje() + '"' }) + (mais || '') + '</div>',
      fn: async f => { const d = val(f, campo), c = {}; if (!d || d > hoje()) falha('Informe a data (não pode ser no futuro).', campo); c[campo] = d; if (mais){ c.valorRecebido = valorDe(val(f, 'valor')); if (!c.valorRecebido) falha('Informe o valor recebido.', 'valor'); } await salvar(r, c, msg + ' · ' + r.nome); } });
  }
  const A = {
    abrir: r => abrirCard(r.id), trocar: async r => { await guardarObs(); E.card = r.id; pintarCard(true); }, fechar: fecharCard, fecharDlg: () => $('dlg').close(),
    desfazer: async () => { const f = desfaz; $('toast').hidden = true; desfaz = null; if (f) await f(); },
    fil: (r, b) => { const f = E.fil[filDe()] = E.fil[filDe()] || {}, g = b.dataset.g, k = b.dataset.v, l = f[g] || []; f[g] = l.indexOf(k) >= 0 ? l.filter(x => x !== k) : l.concat(k); E.max = 150; desenhar(); },
    aba: (r, b) => A.fil(r, b), filLimpa: () => { E.fil[filDe()] = {}; E.max = 150; desenhar(); }, filFecha: () => { fecharFiltro(); },
    mes: (r, b) => { E.mes[filDe()] = b.dataset.v; E.max = 150; desenhar(); }, mais: () => { E.max += 300; desenhar(); },
    aud: (r, b) => { E.mes[filDe()] = b.dataset.v; E.grupo = ''; E.max = 150; desenhar(); scrollTo(0, 0); }, sairAud: () => { E.mes[filDe()] = ''; E.grupo = ''; desenhar(); scrollTo(0, 0); }, encerradas: () => { E.enc = !E.enc; desenhar(); },
    grupo: (r, b) => { const k = b.dataset.v; E.grupo = k; E.max = 150; desenhar(); document.querySelector('.painel [data-v="' + k + '"]').focus({ preventScroll: true }); if (innerWidth <= 900) document.querySelector('.gt').scrollIntoView(); else if (scrollY > 200) scrollTo(0, 0); },
    todos: () => { location.hash = 'todos'; }, fase: (r, b) => { location.hash = { fazer: 'protocolo', feito: 'protocolados', andamento: 'execucao' }[b.dataset.v] || b.dataset.v; },
    copiar: async (r, b) => { try { await navigator.clipboard.writeText(b.dataset.v); toast('Copiado: ' + b.dataset.v); } catch(e){ toast('Não consegui copiar.'); } },
    conversar: r => abrirWa(r),

    /* cadastro */
    cobrar: r => {   // na lista: todos do filtro aberto; no card: só aquele cliente
      const l = (r ? [r] : V.linhas).filter(x => faltam(x).length).sort((a, b) => String(a.cobradoEm || '').localeCompare(String(b.cobradoEm || ''))), c = l.filter(temTel), sem = l.length - c.length;
      if (!l.length) return toast('Ninguém com documento faltando nesta lista.');
      if (!c.length) return toast(r ? 'Este cliente está sem número. Peça ao prospectador.' : 'Os ' + sem + ' que faltam documento estão sem número.');
      listaWa({ t: 'Cobrar documentos', s: plural(c.length, 'cliente com documento faltando', 'clientes com documento faltando') + (sem ? ' · ' + sem + ' sem número' : ''), msg: msgCobra, feito: 'Cobrado', campos: () => ({ cobradoEm: hoje() }),
        dica: 'Abra a conversa, envie e marque como cobrado. A mensagem já vai com o nome e o que falta de cada um.', sub: x => 'Falta ' + aPedir(x).map(docTxt).join(', ') + (x.cobradoEm ? ' · cobrado em ' + br(x.cobradoEm) : '') }, c);
    },
    adicionar: () => formCliente(null), nova: r => formCliente(r), renovar: r => formCliente(r),
    arquivo: (r, b) => { const k = b.dataset.k, antes = em(r, 'cadastro'); pegar(k, async l => { toast('Enviando ' + docTxt(k) + '…'); try { await anexar(r, k, l); toast(antes && em(porId[r.id], 'protocolo') ? 'Documentos completos · ' + r.nome + ' foi para o Protocolo' : DOC[k] + ': anexado na pasta de ' + r.nome + '.'); } catch(e){ toast(e.message); } }); },
    anexarNova: r => A.anexar(novaAcao(r)),
    anexar: r => {
      const corpo = () => ((em(r, 'protocolo') && !proc(r)) || r.rgCpfSt === 'naoTem' ? ['rg_frente', 'cpf', 'procuracao', 'luz'] : docsDe(r)).map(k => '<div><div class="nm">' + DOC[k] + '</div>' + chip(...DS[naPasta(r, k) === 'antiga' && !em(r, 'protocolo') ? 'tem' : naPasta(r, k)]) + '<button type="button" class="btn" data-doc="' + k + '">' + (doc(r, k) === 'ok' ? 'Trocar' : 'Anexar') + '</button></div>').join('');
      const f = janela({ t: 'Anexar documentos', s: r.nome, c: '<div class="lista">' + corpo() + '</div><p class="dica">Foto ou PDF. Pode escolher mais de um arquivo.</p>' });
      f.addEventListener('click', e => { const b = e.target.closest('[data-doc]'); if (!b) return; const k = b.dataset.doc; f.querySelector('.erro').textContent = ''; pegar(k, async l => {
        const er = f.querySelector('.erro'); er.textContent = ''; b.disabled = true; b.textContent = 'Enviando…';
        try { await anexar(r, k, l); r = porId[r.id]; } catch(x){ er.textContent = x.message; }
        if (f.isConnected) f.querySelector('.lista').innerHTML = corpo();
        if (!faltam(r).length && $('dlg').open && f.isConnected && !er.textContent){ $('dlg').close(); toast('Documentos completos · ' + r.nome + ' foi para o Protocolo'); }
      }); });
    },
    conferirDocs: r => janela({ t: 'Conferir documentos', s: r.nome, ok: 'Salvar', extra: url(r.pastaUrl) ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(url(r.pastaUrl)) + '">Ver documentos</a>' : '',
      c: '<p class="dica">Marque o que está certo na pasta. Se estiver tudo certo, ele vai para o Protocolo.</p><div class="cks">' + docsDe(r).map(k => '<label class="ck"><input type="checkbox" name="doc" value="' + k + '"' + (doc(r, k) === 'ok' ? ' checked' : '') + '>' + DOC[k] + '</label>').join('') + '</div>',
      fn: async f => {
        const l = Array.from(f.querySelectorAll('[name=doc]')), ok = l.filter(x => x.checked).map(x => x.value), nao = l.filter(x => !x.checked).map(x => x.value);
        await salvar(r, { faltaDocs: nao, docsCompletos: !nao.length, conferirDados: false, campoDocs: Array.from(new Set((r.campoDocs || []).filter(k => nao.indexOf(k) < 0).concat(ok))) }, nao.length ? 'Falta ' + nao.map(docTxt).join(', ') + ' · ' + r.nome : 'Documentos completos · ' + r.nome + ' foi para o Protocolo');
      } }),
    editar: r => janela({ t: 'Editar cliente', s: r.nome, ok: 'Salvar', extra: proc(r) ? '' : '<button type="button" class="lk r" data-ac="descartar" data-id="' + esc(r.id) + '">Descartar cadastro</button>',
      c: '<div class="cps">' + cp('Nome', 'nome', r.nome) + cp('CPF', 'cpf', r.cpf, { m: 'cpf' }) + cp('Telefone', 'tel', mTel(r.contato), { m: 'tel', ph: '(97) 90000-0000' }) + prospSel(r.responsavelId) + endHtml(r.endereco) + cp('UC (unidade consumidora)', 'uc', r.uc) + (proc(r) ? cp('Número do processo', 'proc', proc(r), { m: 'processo' }) : '') + '</div>',
      fn: async f => {
        const c = { nome: val(f, 'nome').replace(/\s+/g, ' '), cpf: mCpf(val(f, 'cpf')), uc: val(f, 'uc'), responsavelId: val(f, 'prosp') };
        if (!c.nome) falha('Preencha o nome.', 'nome'); if (c.cpf !== r.cpf && !cpfOk(c.cpf)) falha('Este CPF não existe. Confira os números.', 'cpf');
        c.contato = telLer(f); const e = endSep(r.endereco); if (['log', 'num', 'bai'].some(k => val(f, k) !== e[k])) c.endereco = endLer(f);
        if (f.elements.proc){ c.processo = mProc(val(f, 'proc')); if (c.processo !== proc(r)) livre(c.processo, r); }
        await salvar(r, c, 'Cadastro salvo · ' + c.nome);
      } }),
    descartar: r => janela({ t: 'Descartar cadastro', s: r.nome, ok: 'Descartar', c: '<p style="margin:0">Ele sai das listas. Dá para desfazer logo em seguida.</p><label class="cp"><span>Motivo</span><select name="m"><option>Já tem processo com outro advogado</option><option>Desistiu</option><option>Não é de Alvarães</option><option>Cadastro repetido</option><option>Outro motivo</option></select></label>',
      fn: async f => { const m = val(f, 'm'); E.card = null; $('card').hidden = $('veu').hidden = true; await salvar(r, { descartado: true, descarteMotivo: m, descartadoEm: agora() }, 'Descartado · ' + r.nome); } }),

    /* protocolo */
    dados: r => {
      if (robo.ocupado(r)) return toast('O robô está com este cliente. Espere terminar.');
      const p = perLer(periodo(r)), an = anterior(r), cb = cobrou(r), de = k => !String(r[k] || '').trim() && an && an[k] ? 'Veio da ação anterior. Confira no talão novo.' : '';
      janela({ g: 1, t: 'Dados da petição', s: r.nome, ok: 'Salvar', extra: url(r.pastaUrl) ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(url(r.pastaUrl)) + '">Ver documentos</a>' : '',
        c: '<div class="cps">' + cp('Nome', 'nome', r.nome) + cp('CPF', 'cpf', r.cpf, { m: 'cpf' }) + endHtml(r.endereco || (an && an.endereco)) + cp('UC (unidade consumidora)', 'uc', r.uc || (an && an.uc), { w: 'c2', d: de('uc') }) + cp('Sem energia desde', 'ini', p.ini, { w: 'c2', tipo: 'date', d: cb ? 'Depois de ' + br(ateDe(cb)) + ', protocolo da ação anterior' : an && faltou(an) ? 'O mesmo período da ação em que ele faltou' : '' }) + cp('Até', 'fim', p.fim, { w: 'c2', tipo: 'date', d: 'Em branco: até a presente data' }) + '</div>' + (de('endereco') ? '<p class="dica">O endereço veio da ação anterior. Confira no talão novo.</p>' : '') + '<label class="ck"><input type="checkbox" name="cheio"' + (p.cheio ? ' checked' : '') + '>Contar o mês inteiro (sem dizer o dia)</label>',
        fn: async f => {
          const c = { nome: val(f, 'nome').replace(/\s+/g, ' '), cpf: mCpf(val(f, 'cpf')), uc: val(f, 'uc') }, fim = val(f, 'fim'), ch = f.elements.cheio.checked; let ini = val(f, 'ini');
          if (!c.nome) falha('Preencha o nome.', 'nome'); if (!cpfOk(c.cpf)) falha('Este CPF não existe. Confira os números.', 'cpf');
          c.endereco = endLer(f, true); if (!c.uc) falha('Preencha a UC (está no talão de luz).', 'uc'); if (!ini) falha('Informe desde quando ficou sem energia.', 'ini');
          if (ch) ini = ini.slice(0, 8) + '01';
          if (ini > hoje() || (fim && (fim < ini || fim > hoje()))) falha('Confira as datas do período.', 'ini');
          if (cb && ini <= ateDe(cb)) falha('O início precisa ser depois do protocolo da ação anterior (' + br(ateDe(cb)) + ').' + (ch ? ' Desmarque o mês inteiro.' : ''), 'ini');
          c.periodo = perUm(ini, ch) + ' ATÉ ' + (fim ? perUm(fim, ch) : 'A PRESENTE DATA'); delete petErro[r.id];
          await salvar(r, c, 'Dados salvos · ' + c.nome);
        } });
    },
    // cada cliente tem o seu período: uma linha por cliente, com a data dele. A data mínima da renovação é só um atalho; salvar não cria petição
    periodo: r0 => {
      const l = (r0 ? [r0] : V.linhas).filter(r => !proc(r) && (r0 || !periodo(r)) && !robo.ocupado(r)), alt = !!r0 && !!periodo(r0); if (!l.length) return toast(r0 ? 'Este período não pode mudar agora.' : 'Todos desta lista já têm período.');
      const lin = r => { const c = cobrou(r), an = anterior(r), s = perLer(periodoSug(r)), p = perLer(periodo(r)), u = url(r.pastaUrl), ant = an && perTxt(an.periodo);
        return '<div class="lin per" data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>' + (renov(r) ? 'Renovação' : 'Cliente novo') + (ant ? ' · última ação: ' + esc(ant.replace('até hoje', 'até ' + br(ateDe(an)))) + (faltou(an) ? ', faltou' : '') : '') + (u ? ' · <a target="_blank" rel="noopener" href="' + esc(u) + '">ver documentos</a>' : '') + '</small></div>' +
          (s.ini && s.ini !== p.ini ? '<button type="button" class="lk" data-usar="' + s.ini + '" title="' + (c ? 'Dia seguinte ao último protocolo' : 'O mesmo início da ação em que ele faltou') + '">usar ' + br(s.ini) + '</button>' : '') +
          '<label>De<input class="d" type="date" aria-label="Início do período de ' + esc(r.nome) + '" max="' + hoje() + '" value="' + p.ini + '"></label><label>Até<input class="d2" type="date" aria-label="Fim do período de ' + esc(r.nome) + '" max="' + hoje() + '" value="' + p.fim + '"></label><output class="mz" aria-live="polite">' + seisDe(periodo(r) || periodoSug(r)) + '</output></div>'; };
      const f = janela({ g: 1, t: alt ? 'Alterar período' : 'Definir período', s: r0 ? r0.nome : plural(l.length, 'cliente', 'clientes') + ' sem período', ok: 'Salvar',
        c: '<p class="dica">Preencha a data de cada cliente. "Até" em branco quer dizer até a presente data.' + (r0 ? '' : ' Quem ficar sem data continua na lista.') + (alt && petPronta(r0) ? ' A petição pronta traz o período atual: se você mudar a data, será preciso gerar a petição de novo.' : '') + '</p><div class="lista">' + l.map(lin).join('') + '</div>',
        fn: async g => {
          const c = {}, s = [];
          g.querySelectorAll('[data-r]').forEach(x => {
            const r = porId[x.dataset.r], i = x.querySelector('.d').value, fim = x.querySelector('.d2').value, cb = cobrou(r), v = ef(r); if (!i){ if (fim) falha(r.nome + ': falta a data de início.'); return; }
            if (i > hoje() || (fim && (fim < i || fim > hoje()))) falha('Confira as datas de ' + r.nome + '.');
            if (cb && i <= ateDe(cb)) falha(r.nome + ': o início precisa ser depois de ' + br(ateDe(cb)) + ', protocolo da ação anterior.');
            const at = perLer(periodo(r)); if (at.ini === i && at.fim === fim) return falha('O período continua o mesmo. Mude a data ou feche a janela.');
            c[r.id] = { periodo: perUm(i) + ' ATÉ ' + (fim ? perUm(fim) : 'A PRESENTE DATA') }; if (!ucDuvida(r)) Object.assign(c[r.id], { uc: v.uc, endereco: v.endereco }); s.push(r); delete petErro[r.id];
          });
          if (!s.length) falha('Informe a data de pelo menos um cliente.');
          await salvar(s, r => c[r.id], r0 ? (alt ? 'Período alterado · ' : 'Período definido · ') + r0.nome : plural(s.length, 'período definido', 'períodos definidos'));
        } });
      const contar = x => { const i = x.querySelector('.d').value, s = seis(i, x.querySelector('.d2').value); x.querySelector('.mz').innerHTML = i ? seisCheio(s) : seisDe(periodoSug(porId[x.dataset.r])); };
      f.addEventListener('input', e => { const x = e.target.closest('.per'); if (x) contar(x); });
      f.addEventListener('click', e => { const b = e.target.closest('[data-usar]'); if (b){ const d = b.closest('.lin').querySelector('.d'); d.value = b.dataset.usar; d.focus(); contar(b.closest('.lin')); } });
    },
    // todos os que faltam dados numa lista só, já preenchida com o que veio da ação anterior
    dadosLote: () => {
      const l = V.linhas.filter(r => faltaDado(r).length); if (!l.length) return toast('Nenhum cliente com dados faltando.');
      const cps = r => { const an = anterior(r) || {}, d = perLer(periodo(r)).ini; return '<div class="lin" data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>Falta ' + esc(faltaDado(r).join(', ')) + (url(r.pastaUrl) ? ' · <a target="_blank" rel="noopener" href="' + esc(url(r.pastaUrl)) + '">ver talão</a>' : '') + '</small></div><input class="e" aria-label="Endereço" placeholder="Endereço" value="' + esc(r.endereco || an.endereco || '') + '"><input class="u" aria-label="UC" placeholder="UC" value="' + esc(r.uc || an.uc || '') + '"><input class="d" type="date" aria-label="Sem energia desde" max="' + hoje() + '" value="' + d + '"></div>'; };
      janela({ g: 1, t: 'Completar em lote', s: plural(l.length, 'cliente', 'clientes') + ' com dados faltando', ok: 'Salvar os completos',
        c: '<p class="dica">Nas renovações, o endereço e a UC já vêm da ação anterior. Confira no talão novo antes de salvar.</p><div class="lista">' + l.map(cps).join('') + '</div>',
        fn: async f => {
          const c = {}, s = [];
          f.querySelectorAll('[data-r]').forEach(x => {
            const r = porId[x.dataset.r], e = x.querySelector('.e').value.trim(), u = x.querySelector('.u').value.trim(), i = x.querySelector('.d').value, velho = perLer(periodo(r)), n = { endereco: e && !deAlvaraes(e) ? e.replace(/[,\s]+$/, '') + ', ' + FIM : e, uc: u, periodo: i && i !== velho.ini ? perUm(i) + ' ATÉ A PRESENTE DATA' : periodo(r) };
            if (!faltaDado(Object.assign({}, r, n)).length){ c[r.id] = n; s.push(r); }
          });
          if (!s.length) falha('Nenhum cliente ficou completo. Preencha endereço, UC e data de pelo menos um.');
          await salvar(s, r => c[r.id], plural(s.length, 'cliente completo', 'clientes completos') + (l.length > s.length ? ' · ' + (l.length - s.length) + ' ainda com dados faltando' : ''));
        } });
    },
    olharPasta: async (r, b, quieto) => {
      if (olhando.has(r.id)) return; olhando.add(r.id); desenhar();
      try { const ok = await olharDocs(r); if (!quieto) toast(ok ? 'RG e CPF na pasta · ' + r.nome : r.nome + ': ' + NAO_TEM); }
      catch(e){ if (!quieto) toast(r.nome + ': ' + e.message); }   // falha de rede: continua em "Conferir"
      finally { olhando.delete(r.id); indexar(); desenhar(); }
    },
    // confere todos os que faltam, também os já olhados: a equipe pode ter posto o arquivo direto no Drive
    olharLote: async () => {
      const l = V.linhas.filter(r => sit(r, 'protocolo').k === 'pasta' && r.pastaId), fila = l.slice(); if (!l.length) return toast('Nenhuma pasta para conferir.');
      if (!await confirmar('Conferir pastas', 'Procura o RG e o CPF na pasta de <b>' + plural(l.length, 'cliente', 'clientes') + '</b> e marca quem já tem. Nada é copiado nem apagado. Deixe esta página aberta até terminar.', 'Conferir ' + l.length)) return;
      await Promise.all([1, 2, 3, 4].map(async () => { while (fila.length) await A.olharPasta(fila.shift(), null, true); }));
      const n = l.filter(r => !faltaPasta(porId[r.id]).length).length; toast(n + ' de ' + l.length + ' com RG e CPF na pasta.');
    },
    anexarPasta: r => A.anexar(r),
    tentarPet: r => A.gerarPet(r),
    gerarPet: r => { delete petErro[r.id]; delete petFora[r.id]; petFila.add(r.id); desenhar(); },
    gerarLote: async () => { const l = V.linhas.filter(r => sit(r, 'protocolo').k === 'gerar'); if (l.length && await confirmar('Gerar petições', 'Cria a petição inicial de <b>' + plural(l.length, 'cliente', 'clientes') + '</b>, cada uma com o período dele. Deixe esta página aberta até terminar.', 'Gerar ' + l.length)){ l.forEach(r => petFila.add(r.id)); desenhar(); } },
    protocolar: r => A.massa(null, null, [r]),
    // nada é protocolado sem este clique: a lista mostra quem está pronto e quem ficou de fora, com o motivo
    massa: (x, b, so) => {
      const l = (so || lista('protocolo').filter(r => !proc(r)).sort(ET.protocolo.ord)).filter(r => !robo.ocupado(r)), ok = l.filter(r => !problemas(r).length), fora = l.filter(r => problemas(r).length);
      if (!ok.length) return toast(fora.length ? 'Ninguém pronto para protocolar. ' + (so ? problemas(fora[0]).join(', ') + '.' : 'Complete primeiro quem está em Faltam dados.') : 'Nenhum cliente esperando protocolo.');
      const linha = r => '<label class="ck"><input type="checkbox" name="p" value="' + esc(r.id) + '" checked><span class="nm">' + esc(r.nome) + '<small>' + esc(r.cpf) + ' · ' + esc(periodo(r).toLowerCase()) + '</small></span>' + (url(r.peticaoUrl) ? '<a class="lk" target="_blank" rel="noopener" href="' + esc(url(r.peticaoUrl)) + '">Petição</a>' : '') + '</label>';
      const f = janela({ g: 1, t: so ? 'Protocolar' : 'Protocolar em massa', s: so ? so[0].nome : plural(ok.length, 'cliente pronto', 'clientes prontos') + (fora.length ? ' · ' + plural(fora.length, 'ficou de fora', 'ficaram de fora') : ''), ok: 'Protocolar ' + ok.length,
        c: '<p class="dica">Conferido em cada um: documentos, CPF, endereço, UC, período, petição e se já existe ação igual. O PROJUDI abre em outra aba e o robô faz um por vez. Depois de protocolado não dá para desfazer.</p>' + (so ? '' : '<label class="ck"><input type="checkbox" data-todos checked>Marcar todos</label>') + '<div class="lista">' + ok.map(linha).join('') + '</div>' + (fora.length ? '<details class="fora"><summary>Quem ficou de fora e por quê (' + fora.length + ')</summary><div class="lista">' + fora.map(r => '<div><span class="nm">' + esc(r.nome) + '<small>' + esc(problemas(r).join(' · ')) + '</small></span></div>').join('') + '</div></details>' : ''),
        fn: async g => {
          const s = Array.from(g.querySelectorAll('[name=p]:checked')).map(i => porId[i.value]); if (!s.length) falha('Marque pelo menos um cliente.');
          robo.comecar(s);   // antes de qualquer espera: o navegador só deixa abrir a aba no próprio clique
        } });
      const conta = () => { f.querySelector('[type=submit]').textContent = 'Protocolar ' + f.querySelectorAll('[name=p]:checked').length; };
      f.addEventListener('change', e => { if (e.target.dataset.todos != null) f.querySelectorAll('[name=p]').forEach(i => { i.checked = e.target.checked; }); conta(); });
    },
    revisar: r => {
      const ro = r.robo || {}, rev = robo.estado(r) === 'revisar';
      const f = janela({ t: rev ? 'Revisar protocolo' : 'Passos do robô', s: r.nome, ok: rev ? 'Tentar de novo' : '', extra: rev ? '<button type="button" class="btn" data-num>Já foi protocolado: lançar número</button>' : '',
        c: (rev ? '<p class="msg al">' + esc(robo.motivo(r)) + '</p>' : '') + '<ol class="passos">' + (ro.log || []).slice().reverse().map(x => '<li><time>' + esc(new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '</time>' + esc(x.msg) + '</li>').join('') + '</ol>' + (rev ? '<label class="ck"><input type="checkbox" name="certo">Conferi no PROJUDI e esta ação não foi protocolada</label>' : ''),
        fn: async g => { if (!g.elements.certo.checked) falha('Confira no PROJUDI antes, para não protocolar duas vezes.'); await gravar(r.id, { robo: { st: '', log: ro.log || [] } }); indexar(); desenhar(); toast('Liberado para protocolar de novo · ' + r.nome); } });
      const n = f.querySelector('[data-num]'); if (n) n.addEventListener('click', () => { $('dlg').close(); A.numero(porId[r.id]); });
    },
    roboPausar: () => robo.pausar(), roboParar: () => robo.parar(), roboAba: () => robo.verAba(),
    // PDFs do cliente, na ordem do protocolo e com o nome dele na frente, para não anexar o de outra pessoa
    baixarDocs: async (r, b) => {
      const t = b.textContent, er = $('dlg').open && $('dlg').querySelector('.erro'); b.disabled = true; b.textContent = 'Baixando…'; if (er) er.textContent = '';
      try {
        const an = anterior(r), s = await SB.auth.getSession(), jwt = s.data.session ? s.data.session.access_token : '', d = await post({ acao: 'pacote', jwt, pastaId: r.pastaId, renovacao: !!an, pastaAnteriorId: an && an.pastaId || '' }, true), l = d.arquivos || []; let falta = d.falta || [];
        // versão antiga do script do Google: não olha a pasta da ação anterior nem o talão
        if (an && !l.some(x => x.tipo === 'identidade') && falta.indexOf('identidade') < 0){
          const tem = l.some(x => x.tipo === 'documentos' || x.tipo === 'luz'), o = an.pastaId ? ((await post({ acao: 'pacote', jwt, pastaId: an.pastaId }, true)).arquivos || []).filter(x => x.tipo === 'documentos') : [];
          o.forEach(x => l.push(Object.assign({}, x, { nome: x.nome.replace(/(\.pdf)?$/i, ' (ação anterior).pdf') })));
          falta = falta.filter(k => k !== 'documentos').concat(o.length ? [] : ['identidade'], tem ? [] : ['luz']);
        }
        if (!l.length) throw new Error('A pasta do Drive está vazia.');
        for (let i = 0; i < l.length; i++){ baixar(nomeP(r.nome) + ' - ' + (i + 1) + ' ' + l[i].nome, new Blob([Uint8Array.from(atob(l[i].base64), c => c.charCodeAt(0))], { type: 'application/pdf' })); await new Promise(ok => setTimeout(ok, 300)); }
        b.textContent = '✓ ' + plural(l.length, 'arquivo baixado', 'arquivos baixados');
        if (falta.length) avisoArq('Não veio: ' + falta.map(k => FALTA[k] || k).join(', ') + '. Pegue na pasta do cliente no Drive.');
      } catch(e){
        b.textContent = t;   // campo_quem: o script publicado no Google ainda não conhece a ação "pacote"
        const m = /campo_quem/.test(e.message) ? 'O download direto ainda não está ligado. Pegue os documentos na pasta do cliente no Drive.' : e.message;
        if (!er) throw new Error(m); er.textContent = m;
      } finally { b.disabled = false; }
    },
    numero: r => janela({ t: 'Protocolar', s: r.nome, ok: 'Salvar', extra: (petPronta(r) ? '<button type="button" class="btn" data-ac="baixarDocs" data-id="' + esc(r.id) + '">Baixar documentos</button>' : '') + (url(r.peticaoUrl) ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(url(r.peticaoUrl)) + '">Abrir petição</a>' : ''),
      c: '<div class="cps">' + cp('Número do processo', 'proc', '', { w: 'c4', m: 'processo', ph: '0000000-00.2026.8.04.0000' }) + cp('Protocolado em', 'data', hoje(), { w: 'c2', tipo: 'date', x: ' max="' + hoje() + '"' }) + '</div>',
      fn: async f => {
        const n = mProc(val(f, 'proc')), d = val(f, 'data'); livre(n, r); if (!d || d > hoje()) falha('Informe a data do protocolo.', 'data');
        await lancarNumeros([[r, n]], d);
      } }),
    // vários de uma vez: digita ao lado do nome ou cola a lista (CPF ou nome + número do processo em cada linha)
    numerosLote: () => {
      const l = lista('protocolo').filter(r => !proc(r)).sort((a, b) => petPronta(b) - petPronta(a) || porNome(a, b)); if (!l.length) return toast('Nenhum cliente para protocolar.');
      const RE = /\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/;
      janela({ g: 1, t: 'Protocolar', s: plural(l.length, 'cliente a protocolar', 'clientes a protocolar'), ok: 'Salvar números',
        c: '<div class="cps">' + cp('Protocolado em', 'data', hoje(), { w: 'c2', tipo: 'date', x: ' max="' + hoje() + '"' }) + '<label class="cp c4"><span>Cole aqui a lista, se tiver</span><textarea name="cola" placeholder="Uma linha por cliente: CPF ou nome completo e o número do processo"></textarea><small data-lido></small></label></div><input type="search" name="acha" class="acha" autocomplete="off" aria-label="Buscar cliente" placeholder="Buscar por nome ou CPF"><div class="lista">' +
          l.map(r => '<div class="lin" data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>' + esc(r.cpf) + [['petição', r.peticaoUrl], ['pasta', r.pastaUrl]].filter(x => url(x[1])).map(x => ' · <a target="_blank" rel="noopener" href="' + esc(url(x[1])) + '">' + x[0] + '</a>').join('') + '</small></div><input class="n" data-m="processo" inputmode="numeric" autocomplete="off" aria-label="Número do processo de ' + esc(r.nome) + '" placeholder="Número do processo"></div>').join('') + '</div><p class="dica">Só muda quem estiver com o número preenchido.</p>',
        muda: (f, e) => {
          if (e && e.name === 'acha'){
            const q = norm(e.value).trim(), c = dig(e.value);
            f.querySelectorAll('[data-r]').forEach(x => { const r = porId[x.dataset.r]; x.style.display = !q || norm(r.nome).indexOf(q) >= 0 || (c.length > 2 && dig(r.cpf).indexOf(c) >= 0) || x.querySelector('.n').value ? '' : 'none'; });
            return;
          }
          if (!e || e.name !== 'cola') return; let ok = 0; const fora = [];
          e.value.split('\n').forEach(t => {
            const m = t.match(RE); if (!m) return; const x = t.replace(m[0], ' '), c = (x.match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/) || [''])[0], nm = ' ' + norm(x).replace(/[^a-z]+/g, ' ').trim() + ' ';
            const a = c ? l.filter(r => dig(r.cpf) === dig(c)) : l.filter(r => nm.indexOf(' ' + norm(r.nome).replace(/[^a-z]+/g, ' ').trim() + ' ') >= 0);
            if (a.length !== 1){ fora.push(m[0]); return; }   // nome repetido ou que não está na lista: não adivinha
            f.querySelector('[data-r="' + CSS.escape(a[0].id) + '"] .n').value = mProc(m[0]); ok++;
          });
          f.querySelector('[data-lido]').textContent = ok || fora.length ? plural(ok, 'número reconhecido', 'números reconhecidos') + (fora.length ? ' · não achei o cliente de ' + fora.slice(0, 3).join(', ') + (fora.length > 3 ? ' e mais ' + (fora.length - 3) : '') : '') : '';
        },
        fn: async f => {
          const d = val(f, 'data'), s = [], visto = {}; if (!d || d > hoje()) falha('Informe a data do protocolo.', 'data');
          for (const x of f.querySelectorAll('[data-r]')){
            const i = x.querySelector('.n'), r = porId[x.dataset.r], n = mProc(i.value); if (!n) continue;
            try { livre(n, r); if (visto[n]) falha('Número repetido: também está em ' + visto[n] + '.'); } catch(e){ i.focus(); falha(r.nome + ': ' + e.message); }
            visto[n] = r.nome; s.push([r, n]);
          }
          if (!s.length) falha('Preencha o número de pelo menos um cliente.');
          await lancarNumeros(s, d);
        } });
    },
    listaSec: () => {
      const l = lista('protocolo').filter(proc).sort(ET.protocolo.ord); if (!l.length) return toast('Nenhum processo parado.');
      let tipo = 'pdf';
      const f = janela({ t: 'Lista para a secretaria', s: 'Processos sem audiência marcada', ok: 'Baixar PDF', extra: '<button type="button" class="btn" data-xl>Baixar Excel</button>',
        c: '<div class="lista">' + l.map(r => '<label class="ck"><input type="checkbox" name="p" value="' + esc(r.id) + '"' + (r.listaEnviadaEm ? '' : ' checked') + '><span class="nm">' + esc(r.nome) + '<small>' + esc(proc(r)) + ' · protocolo ' + br(r.protocolo) + '</small></span>' + (r.listaEnviadaEm ? chip('Enviado em ' + br(r.listaEnviadaEm), 'b') : '') + '</label>').join('') + '</div><p class="dica">Ao baixar, os marcados passam para "Esperando a pauta".</p>',
        fn: async g => {
          const s = Array.from(g.querySelectorAll('[name=p]:checked')).map(x => porId[x.value]), t = tipo; tipo = 'pdf'; if (!s.length) falha('Marque pelo menos um processo.');
          if (t === 'xl') await excel('Processos aguardando audiência', [['Nº', (r, i) => i + 1], ['Processo', proc], ['Autor', r => r.nome || ''], ['Protocolo', r => br(r.protocolo)], ['Dia da audiência', () => ''], ['Hora', () => '']], s, 'Lista para a secretaria'); else await pdfSecretaria(s);
          await salvar(s, { listaEnviadaEm: hoje() }, 'Lista gerada com ' + plural(s.length, 'processo', 'processos'));
        } });
      f.querySelector('[data-xl]').addEventListener('click', () => { tipo = 'xl'; f.requestSubmit(); });
    },
    tirarNumero: async r => { if (await confirmar('Tirar o número do processo', 'O processo <b>' + esc(proc(r)) + '</b> sai deste cliente e ele volta para "Prontos para protocolar".', 'Tirar número')) await salvar(r, { processo: '', protocolo: '', listaEnviadaEm: '', aditadoEm: '' }, 'Número retirado · ' + r.nome); },
    // aditamento feito no processo: o período passa a contar até o dia dele
    aditamento: r => { const p = perLer(r.periodo), d6 = maisMeses(p.ini, 6);
      janela({ t: 'Lançar aditamento', s: r.nome, ok: 'Salvar', c: '<div class="cps">' + cp('Aditado em', 'd', r.aditadoEm || hoje(), { w: 'c2', tipo: 'date', x: ' max="' + hoje() + '"' }) + '</div><p class="dica">O período começa em ' + br(p.ini) + ' e completa 6 meses em ' + br(d6) + '.' + (r.audData && r.audData < d6 ? ' A audiência, em ' + br(r.audData) + ', é antes disso.' : '') + (r.aditadoEm ? ' Para tirar o aditamento, apague a data.' : '') + '</p>',
        fn: async f => { const d = val(f, 'd'); if (!d && !r.aditadoEm) falha('Informe a data do aditamento.', 'd'); if (d && (d > hoje() || d < dia(r.protocolo))) falha('A data precisa ficar entre o protocolo (' + br(r.protocolo) + ') e hoje.', 'd');
          await salvar(r, { aditadoEm: d }, (d ? 'Aditamento lançado · ' : 'Aditamento retirado · ') + r.nome); } }); },
    pautar: r => janela({ t: r.audData ? 'Alterar audiência' : 'Lançar audiência', s: r.nome, ok: 'Salvar', c: '<div class="cps">' + cp('Dia', 'd', r.audData, { tipo: 'date' }) + cp('Hora', 'h', r.audHora, { tipo: 'time' }) + '</div>' + (r.audData ? '<label class="ck"><input type="checkbox" name="sem">Foi adiada e ainda não tem data nova</label><p class="dica">Se mudar, o cliente volta para "Falta avisar" e o resultado lançado é limpo. Sem data nova, ele volta para "Esperando a pauta".</p>' : ''),
      fn: async f => {
        if (f.elements.sem && f.elements.sem.checked) return salvar(r, Object.assign(pautaCampos('', ''), { listaEnviadaEm: hoje() }), 'Voltou para "Esperando a pauta" · ' + r.nome);
        const d = val(f, 'd'), h = val(f, 'h'); if (!d) falha('Informe o dia.', 'd'); if (!h) falha('Informe a hora.', 'h'); if (d === r.audData && h === r.audHora) return; E.mes['audiencia-avisos'] = d.slice(0, 7); await salvar(r, pautaCampos(d, h), 'Audiência em ' + br(d) + ', ' + h + ' · ' + r.nome); } }),
    pauta: () => {
      const l = lista('protocolo').filter(proc).sort(ET.protocolo.ord); if (!l.length) return toast('Nenhum processo esperando pauta.');
      janela({ g: 1, t: 'Lançar pauta recebida', s: plural(l.length, 'processo esperando', 'processos esperando') + ' audiência', ok: 'Salvar pauta',
        c: '<div class="cps">' + cp('Dia da audiência', 'dg', '', { w: 'c2', tipo: 'date', d: 'Vale para quem ficar sem dia próprio' }) + '<label class="cp c4"><span>Cole aqui a pauta da secretaria</span><textarea name="cola" placeholder="Uma linha por processo, com o número e a hora. Ex.: 0000000-00.2026.8.04.0000 09:30"></textarea><small data-lido></small></label></div><div class="lista">' + l.map(r => '<div data-p="' + dig(proc(r)) + '" data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>' + esc(proc(r)) + '</small></div><input type="date" aria-label="Dia"><input type="time" aria-label="Hora"></div>').join('') + '</div><p class="dica">Só entra na pauta quem tiver a hora preenchida.</p>',
        muda: (f, e) => {
          if (!e || e.name !== 'cola') return; let ok = 0, fora = 0;
          e.value.split('\n').forEach(t => {
            const m = t.match(/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/); if (!m) return;
            const s = t.replace(m[0], ' '), h = s.match(/\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)?/), d = s.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{4}|\d{2})\b/), li = f.querySelector('[data-p="' + dig(m[0]) + '"]');
            if (!li || !h){ fora++; return; } ok++; const i = li.querySelectorAll('input'); i[1].value = p2(h[1]) + ':' + (h[2] || '00'); if (d) i[0].value = (d[3].length === 2 ? '20' : '') + d[3] + '-' + p2(d[2]) + '-' + p2(d[1]);
          });
          f.querySelector('[data-lido]').textContent = ok || fora ? plural(ok, 'processo reconhecido', 'processos reconhecidos') + (fora ? ' · ' + plural(fora, 'linha', 'linhas') + ' sem hora ou de processo que não está esperando pauta' : '') : '';
        },
        fn: async f => {
          const dg = val(f, 'dg'), c = {}, s = [];
          f.querySelectorAll('[data-r]').forEach(x => { const i = x.querySelectorAll('input'); if (i[1].value){ const d = i[0].value || dg; if (!d) falha('Informe o dia da audiência.', 'dg'); c[x.dataset.r] = pautaCampos(d, i[1].value); s.push(porId[x.dataset.r]); } else if (i[0].value) falha('Falta a hora de ' + porId[x.dataset.r].nome + '.'); });
          if (!s.length) falha('Preencha a hora de pelo menos um cliente.');
          E.mes['audiencia-avisos'] = c[s[0].id].audData.slice(0, 7); await salvar(s, r => c[r.id], plural(s.length, 'audiência lançada', 'audiências lançadas') + '. Agora é avisar os clientes.');
        } });
    },

    /* audiência */
    avisar: r => {
      const m = msgAviso(r);
      const f = janela({ t: 'Avisar da audiência', s: r.nome + ' · ' + br(r.audData) + ', ' + (r.audHora || 'sem hora'), ok: 'Marcar como avisado', extra: temTel(r) ? '<button type="button" class="btn" data-wa>Abrir WhatsApp</button>' : '',
        c: (temTel(r) ? '<p class="msg">' + esc(m) + '</p>' : '<p class="dica">Este cliente está sem número. Avise por convite ou pelo prospectador' + (prosp(r) ? ' (' + esc(prosp(r)) + ')' : '') + '.</p>') + '<div><p class="dica" style="margin-bottom:8px">Avisado por:</p>' + ops('m', [['whatsapp', 'WhatsApp'], ['convite', 'Convite'], ['prospectador', 'Prospectador']], temTel(r) ? 'whatsapp' : 'convite') + '</div>',
        fn: async g => { await salvar(r, campoAviso(val(g, 'm')), 'Avisado · ' + r.nome); } });
      const w = f.querySelector('[data-wa]'); if (w) w.addEventListener('click', () => abrirWa(r, m));
    },
    avisarLote: () => {
      const l = V.vis.filter(r => !ganhou(r) && !passou(r) && !avisado(r)).sort(ET.audiencia.ord), c = l.filter(temTel), sem = l.length - c.length;
      if (!l.length) return toast('Não há audiência futura sem aviso aqui.');
      if (!c.length) return toast('Os ' + sem + ' que faltam avisar estão sem número. Use Imprimir convites.');
      listaWa({ t: 'Avisar no WhatsApp', s: plural(c.length, 'cliente com número', 'clientes com número') + (sem ? ' · ' + sem + ' sem número (use o convite)' : ''), msg: msgAviso, feito: 'Avisado', campos: () => campoAviso('whatsapp'),
        dica: 'Abra a conversa, envie e marque como avisado. A mensagem já vai com o nome, o dia e a hora de cada um.', sub: r => br(r.audData) + ', ' + (r.audHora || '') }, c);
    },
    convites: () => {
      const l = V.vis.filter(r => !ganhou(r) && !passou(r) && !avisado(r)), s = l.filter(r => !temTel(r));
      if (!l.length) return toast('Não há audiência futura sem aviso aqui.');
      janela({ t: 'Imprimir convites', s: '8 convites por folha A4', ok: 'Baixar PDF', c: ops('q', [['sem', 'Só quem não tem número (' + s.length + ')'], ['todos', 'Todos sem aviso (' + l.length + ')']], s.length ? 'sem' : 'todos') + '<label class="ck"><input type="checkbox" name="m">Já marcar como avisados por convite</label>',
        fn: async f => { const x = val(f, 'q') === 'sem' ? s : l; if (!x.length) falha('Todos têm número. Escolha a outra opção.'); const ft = await fotosProntas(x), nf = Object.keys(ft).length, cf = ' (' + nf + ' com foto)'; baixar('Convites audiência ' + hoje() + '.pdf', window.NovoConvites.pdf(await pdfLib(), x, CONV, ft).output('blob')); if (f.elements.m.checked) await salvar(x, campoAviso('convite'), plural(x.length, 'avisado', 'avisados') + ' por convite' + cf); else toast(plural(x.length, 'convite gerado', 'convites gerados') + cf + '.'); } });
    },
    confirmou: r => salvar(r, { confirmouEm: r.confirmouEm ? '' : hoje() }, (r.confirmouEm ? 'Confirmação retirada · ' : 'Confirmou · ') + r.nome),
    resultado: r => janela({ t: concl(r) ? 'Lançar a sentença' : 'Resultado da audiência', s: r.nome + ' · ' + br(r.audData), ok: 'Salvar', c: ops('v', [['parcial', 'Procedente'], ['aguardando', 'Conclusos'], ['ausente', 'Faltou'], ['improcedente', 'Improcedente'], ['adiada', 'Adiada']], ganhou(r) ? 'parcial' : faltou(r) ? 'ausente' : perdeu(r) ? 'improcedente' : ''),
      fn: async f => { const v = val(f, 'v'); if (!v) falha('Escolha o resultado.'); if (v === 'adiada' && !pago(r) && !r.execucaoEm){ A.pautar(r); return false; } if (ganhou(r) && v !== 'parcial' && (pago(r) || r.execucaoEm)) falha('Esta ação já tem pagamento ou execução lançada. Desfaça antes de mudar o resultado.'); await salvar(r, resCampos(v), { parcial: 'Procedente: foi para Execução e Pagamento', aguardando: 'Conclusos', ausente: 'Faltou', improcedente: 'Improcedente' }[v] + ' · ' + r.nome); } }),
    loteProc: async () => { const l = V.linhas.slice(); if (await confirmar('Marcar como procedentes', 'Os <b>' + l.length + '</b> clientes desta lista, sem resultado em ' + mesTxt(V.mes, 1) + ', passam a procedentes e vão para Execução e Pagamento. Lance antes quem faltou ou ficou concluso.', 'Marcar ' + l.length)) await salvar(l, resCampos('parcial'), l.length + ' marcados como procedentes'); },

    /* execução */
    executar: r => janelaData(r, 'Iniciar a execução', 'execucaoEm', 'Execução iniciada em', 'Execução iniciada'),
    loteExec: async () => { const l = V.linhas.slice(); if (await confirmar('Iniciar todas as execuções', 'Marca a execução como iniciada hoje para os <b>' + l.length + '</b> clientes desta lista (' + mesTxt(V.mes, 1) + ').', 'Iniciar ' + l.length)) await salvar(l, { execucaoEm: hoje() }, l.length + ' execuções iniciadas'); },
    alvara: r => janelaData(r, 'Alvará expedido', 'alvaraEm', 'Alvará expedido em', 'Alvará expedido'),
    recebido: r => janelaData(r, 'Dinheiro recebido', 'recebidoEm', 'Recebido em', 'Recebido', cp('Valor recebido', 'valor', '', { ph: 'R$ 0,00', x: ' inputmode="decimal"' })),

    corrigirExec: r => janela({ t: 'Corrigir datas da execução', s: r.nome, ok: 'Salvar', c: '<div class="cps">' + [['Execução iniciada em', 'execucaoEm'], ['Alvará expedido em', 'alvaraEm'], ['Recebido em', 'recebidoEm']].map(x => cp(x[0], x[1], r[x[1]], { tipo: 'date', x: ' max="' + hoje() + '"' })).join('') + cp('Valor recebido', 'valor', r.valorRecebido ? brl(r.valorRecebido) : '', { ph: 'R$ 0,00', x: ' inputmode="decimal"' }) + '</div><p class="dica">Apague a data do que ainda não aconteceu: o cliente volta para a situação anterior.</p>',
      fn: async f => {
        const c = { execucaoEm: val(f, 'execucaoEm'), alvaraEm: val(f, 'alvaraEm'), recebidoEm: val(f, 'recebidoEm') }, l = [c.execucaoEm, c.alvaraEm, c.recebidoEm];
        if (l.some(d => d > hoje())) falha('A data não pode ser no futuro.'); if ((l[1] && !l[0]) || (l[2] && !l[1])) falha('Preencha na ordem: execução, alvará e recebimento.');
        if ((l[1] && l[1] < l[0]) || (l[2] && l[2] < l[1])) falha('As datas estão fora de ordem.');
        c.valorRecebido = c.recebidoEm ? valorDe(val(f, 'valor')) : ''; if (c.recebidoEm && !c.valorRecebido) falha('Informe o valor recebido.', 'valor');
        await salvar(r, c, 'Execução corrigida · ' + r.nome);
      } }),

    /* pagamento */
    desfazerPago: r => janela({ t: 'Desfazer pagamento', s: r.nome + ' · ' + brl(r.repasse && r.repasse.valor || valorCli(r)) + (r.repasse && r.repasse.data ? ' em ' + br(r.repasse.data) : ''), ok: 'Desfazer pagamento', c: '<p style="margin:0">Use só se foi marcado por engano ou se o dinheiro voltou. Ele volta para "A pagar".</p><div class="cps">' + cp('Motivo', 'm', '', { w: 'c6' }) + '</div>',
      fn: async f => { const m = val(f, 'm'); if (!m) falha('Escreva o motivo.', 'm'); await salvar(r, { repasse: null, pagamento: '', arquivado: false, arquivadoEm: '', pagamentosDesfeitos: (r.pagamentosDesfeitos || []).concat(Object.assign({}, r.repasse, { motivo: m, desfeitoEm: agora(), desfeitoPor: E.eu })) }, 'Pagamento desfeito · ' + r.nome); } }),
    descartados: () => {
      const l = E.rows.filter(r => r.descartado).sort((a, b) => String(b.descartadoEm || '').localeCompare(String(a.descartadoEm || '')));
      const f = janela({ t: 'Cadastros descartados', s: plural(l.length, 'cadastro', 'cadastros'), c: l.length ? '<div class="lista">' + l.map(r => '<div data-r="' + esc(r.id) + '"><div class="nm">' + esc(r.nome) + '<small>' + esc([r.descarteMotivo, br(r.descartadoEm)].filter(Boolean).join(' · ')) + '</small></div><button type="button" class="btn" data-volta>Voltar para a lista</button></div>').join('') + '</div>' : '<p style="margin:0">Nenhum cadastro descartado.</p>' });
      f.addEventListener('click', async e => { const b = e.target.closest('[data-volta]'); if (!b) return; const x = b.closest('[data-r]'), r = porId[x.dataset.r]; b.disabled = true; try { await salvar(r, { descartado: false, descarteMotivo: '', descartadoEm: '' }); x.innerHTML = '<div class="nm">' + esc(r.nome) + '</div>' + chip('Voltou', 'g'); } catch(er){ b.disabled = false; f.querySelector('.erro').textContent = er.message; } });
    },
    pix: r => janela({ t: 'Como o cliente vai receber', s: r.nome, ok: 'Salvar',
      c: ops('forma', [['pix', 'Pix'], ['dinheiro', 'Dinheiro']], r.formaReceber === 'dinheiro' ? 'dinheiro' : 'pix') + '<div class="cps" data-pix><label class="cp c2"><span>Tipo da chave</span><select name="tipo">' + [['cpf', 'CPF'], ['celular', 'Celular'], ['email', 'E-mail'], ['aleatoria', 'Aleatória'], ['cnpj', 'CNPJ']].map(o => '<option value="' + o[0] + '"' + (o[0] === (r.pixTipo || 'cpf') ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' + cp('Chave Pix', 'chave', r.pixChave || (pixErrado(r) ? '' : r.cpf), { w: 'c4', d: pixErrado(r) ? 'Esta chave foi marcada como errada' : '' }) + cp('No nome de quem', 'tit', r.pixTitular || r.nome, { w: 'c6', d: 'Troque se a conta for de outra pessoa' }) + '</div>',
      muda: f => { f.querySelector('[data-pix]').hidden = val(f, 'forma') === 'dinheiro'; },
      fn: async f => {
        if (val(f, 'forma') === 'dinheiro') return salvar(r, { formaReceber: 'dinheiro', pixEm: agora(), pixErrado: false }, 'Vai receber em dinheiro · ' + r.nome);
        const t = val(f, 'tipo'); let c = val(f, 'chave'); if (!c) falha('Informe a chave Pix.', 'chave');
        if (t === 'cpf'){ if (!cpfOk(c)) falha('Este CPF não existe. Confira a chave.', 'chave'); c = mCpf(c); } if (t === 'celular'){ if (foneD(c).length < 10) falha('Celular incompleto. Use DDD e número.', 'chave'); c = '+55 ' + mTel(c); } if (t === 'email' && !/^\S+@\S+\.\S+$/.test(c)) falha('Confira o e-mail.', 'chave'); if (t === 'cnpj' && dig(c).length !== 14) falha('O CNPJ tem 14 números.', 'chave');
        if (pixErrado(r) && c === r.pixChave) falha('Esta é a chave que foi marcada como errada. Informe outra.', 'chave');
        await salvar(r, { formaReceber: 'pix', pixTipo: t, pixChave: c, pixTitular: norm(val(f, 'tit')) === norm(r.nome) ? '' : val(f, 'tit'), pixEm: agora(), pixErrado: false }, 'Pix salvo · ' + r.nome);
      } }),
    pixErrado: r => janela({ t: 'Marcar Pix como errado', s: r.nome + ' · ' + r.pixChave, ok: 'Marcar como errado', c: '<div class="cps">' + cp('O que está errado', 'm', '', { w: 'c6', ph: 'Ex.: chave não existe, outro nome' }) + '</div>', fn: async f => { if (!val(f, 'm')) falha('Escreva o que está errado.', 'm'); await salvar(r, { pixErrado: true, pixErradoMotivo: val(f, 'm'), pixErradoChave: r.pixChave }, 'Pix marcado como errado · ' + r.nome); } }),
    naoQuis: r => janela({ t: 'Não quis renovar', s: r.nome, ok: 'Salvar', c: '<div class="cps">' + cp('Motivo', 'm', r.naoRenovaMotivo, { w: 'c6' }) + '</div>', fn: async f => { if (!val(f, 'm')) falha('Escreva o motivo.', 'm'); await salvar(r, { naoRenova: true, naoRenovaMotivo: val(f, 'm'), naoRenovaEm: hoje() }, 'Não quis renovar · ' + r.nome); } }),
    renovaSim: r => salvar(r, { naoRenova: false, naoRenovaMotivo: '' }, 'Pode renovar · ' + r.nome),
    pagar: async r => {
      const q = await SB.from('clientes').select('data').eq('id', r.id).maybeSingle(), at = q.data && q.data.data;
      if (q.error || !at) return toast('Não consegui conferir se já foi pago. Tente de novo.');
      if (at.repasse && at.repasse.data){ Object.assign(r, at); desenhar(); return toast('ATENÇÃO: ' + r.nome + ' já está como pago em ' + br(at.repasse.data) + '. Não pague de novo.'); }
      Object.assign(r, { pixChave: at.pixChave, pixTitular: at.pixTitular, formaReceber: at.formaReceber, pixErrado: at.pixErrado, pixErradoChave: at.pixErradoChave });
      if (sit(r, 'pagamento').ac !== 'pagar'){ desenhar(); return toast('Os dados mudaram: ' + sit(r, 'pagamento').t + '.'); }
      const lim = iso(new Date(Date.now() - 60 * 864e5)), o = mesmos(r).filter(x => x.id !== r.id && x.repasse && x.repasse.data >= lim)[0];
      if (o && !(await confirmar('Este CPF já recebeu', esc(o.nome) + ' recebeu ' + brl(o.repasse.valor) + ' em ' + br(o.repasse.data) + ' por outra ação (' + esc(proc(o)) + '). Se for a mesma indenização, cancele.', 'Pagar mesmo assim'))) return;
      const din = r.formaReceber === 'dinheiro', t = !din && terceiro(r);
      await salvar(r, { repasse: { data: hoje(), valor: valorCli(r), forma: din ? 'dinheiro' : t ? 'pix_terceiro' : 'pix_cliente', chavePix: din ? '' : r.pixChave, terceiroNome: t ? r.pixTitular : '', por: E.eu }, pagamento: 'pago', arquivado: true, arquivadoEm: hoje() }, 'Pago: ' + r.nome + ' · ' + brl(valorCli(r)));
    },
  };
  Object.assign(A, window.NovoConfig({ E, SB, esc, dig, mCpf, mTel, foneD, cpfOk, br, hoje, agora, plural, chip, janela, falha, cp, val, confirmar, toast, salvar, proc, pago, porNome, WA, COBRA }));
  // grava o número de um ou vários; se um falhar, os anteriores ficam gravados e a mensagem diz quem parou
  async function lancarNumeros(l, d){
    const antes = [];
    try {
      for (const [r, n] of l){
        const a = { processo: r.processo || '', protocolo: r.protocolo || '' }, q = await SB.rpc('protocolo_registrar', { p_cliente: r.id, p_processo: n, p_protocolo: d });
        if (q.error || (q.data && q.data.erro)) falha((l.length > 1 ? r.nome + ': ' : '') + (q.data && q.data.erro || 'Não foi possível salvar. Tente de novo.'), 'proc');
        Object.assign(porId[r.id] || r, { processo: n, protocolo: d }); antes.push([r.id, a]);
      }
    } finally { indexar(); desenhar(); }
    toast(l.length > 1 ? l.length + ' protocolados. Agora estão em Protocolados.' : 'Protocolado · ' + l[0][0].nome, async () => { for (const [id, a] of antes) await gravar(id, a); indexar(); desenhar(); toast('Desfeito.'); });
  }
  // tudo o que precisa estar certo para o robô protocolar
  function problemas(r){
    const p = faltaDado(r).map(x => 'Falta ' + x), d = dig(r.cpf), per = norm(periodo(r));
    if (!conferidos(r)) p.push('Documentos incompletos'); else if (faltaPasta(r).length) p.push('Falta na pasta: ' + faltaPasta(r).map(k => DOC[k]).join(', '));
    if (proc(r)) p.push('Já tem processo');
    if (!p.length && !petPronta(r)) p.push('Petição ainda não foi criada');
    if (robo.estado(r) === 'revisar') p.push('Precisa revisar: o robô parou nele');
    const o = (porCpf[d] || []).filter(x => x.id !== r.id && (!proc(x) || norm(x.periodo) === per))[0];
    if (o) p.push(proc(o) ? 'Mesmo período do processo ' + proc(o) : 'Tem outro cadastro aberto com o mesmo CPF');
    return p;
  }
  if (ROBO) robo.ligar({
    porId: id => porId[id], gravar, problemas, desenhar: () => { indexar(); desenhar(); }, toast, post, hoje, mProc, eu: () => E.eu, anterior,
    jwt: async () => { const s = await SB.auth.getSession(); return s.data.session ? s.data.session.access_token : ''; },
    reler: async id => { const q = await SB.from('clientes').select('data').eq('id', id).maybeSingle(); if (q.error || !q.data) throw new Error('não consegui reler o cadastro'); const { fotoCliente, ...d } = q.data.data; if (fotoCliente) d.temFoto = true; Object.assign(porId[id], d); return porId[id]; },
    dono: n => E.rows.filter(x => !x.descartado && dig(proc(x)) === dig(n))[0],
    registrar: async (r, n) => { const q = await SB.rpc('protocolo_registrar', { p_cliente: r.id, p_processo: n, p_protocolo: hoje() }); if (q.error || (q.data && q.data.erro)) throw new Error(q.data && q.data.erro || 'não gravou no sistema'); Object.assign(porId[r.id], { processo: n, protocolo: hoje() }); }
  });
  const resCampos = v => ({ resultado: v, comparecimento: v === 'ausente' ? 'faltou' : 'compareceu', concluso: v === 'aguardando' });
  function livre(n, r){ if (dig(n).length !== 20) falha('O número do processo tem 20 dígitos. Confira.', 'proc'); const o = E.rows.filter(x => x.id !== r.id && !x.descartado && dig(proc(x)) === dig(n))[0]; if (o) falha('Este número já está em ' + o.nome + '.', 'proc'); }

  /* novo cliente, renovação e nova ação: a mesma janela; o CPF diz qual é */
  function formCliente(r0){
    const arq = {}, envio = novoEnvio(); let ant = null, visto = null;
    const linha = k => { const fo = (arq[k] || []).filter(a => !a.pdf); return '<div>' + (fo.length ? '<img class="mini" alt="" src="' + fo[0].url + '">' : '') + '<div class="nm">' + DOC[k] + '<small>' + (arq[k] ? esc(arq[k].map(a => a.nome).join(', ')) : k === 'cliente' ? 'Opcional' : ant && k !== 'cliente' ? 'Precisa ser atualizado' : '') + '</small></div>' + (arq[k] ? chip('Anexado', 'g') : '') + (fo.length ? '<button type="button" class="btn" data-aj="' + k + '">Ajustar recorte</button>' : '') + '<button type="button" class="btn" data-doc="' + k + '">' + (arq[k] ? 'Trocar' : 'Anexar') + '</button></div>'; };
    const quais = () => ant ? ['procuracao', 'luz'] : ['rg_frente', 'cpf', 'procuracao', 'luz', 'cliente'];
    const f = janela({ t: r0 ? (faltou(r0) ? 'Nova ação' : 'Renovar cliente') : 'Adicionar cliente', s: r0 ? r0.nome : 'Digite o CPF primeiro: se já for cliente, os dados vêm sozinhos', g: 1, ok: 'Salvar',
      c: '<div class="cps">' + cp('CPF', 'cpf', r0 && r0.cpf, { w: 'c2', m: 'cpf' }) + cp('Nome completo', 'nome', r0 && r0.nome, { w: 'c4' }) + cp('Telefone', 'tel', r0 && mTel(r0.contato), { m: 'tel', ph: '(97) 90000-0000' }) + prospSel(r0 && r0.responsavelId) + endHtml(r0 && r0.endereco) + cp('UC (unidade consumidora)', 'uc', r0 && r0.uc, { d: 'Está no talão de luz' }) + '</div><p class="dica" data-tipo></p><div class="lista" data-docs></div>',
      muda: (g, e) => {
        const d = dig(val(g, 'cpf')); if (d === visto) return; visto = d;
        const l = cpfOk(d) ? (porCpf[d] || []) : []; ant = l.filter(proc).sort((a, b) => ref(b).localeCompare(ref(a)))[0] || null;
        if (ant && e){ g.elements.nome.value = ant.nome || ''; g.elements.tel.value = mTel(ant.contato); g.elements.prosp.value = ant.responsavelId || ''; g.elements.uc.value = ant.uc || ''; const x = endArrumado(ant.endereco); ['log', 'num', 'bai'].forEach(k => { g.elements[k].value = x[k]; }); }
        g.querySelector('[data-tipo]').innerHTML = ant ? chip('Já é cliente', 'b') + ' RG e CPF já temos. Só precisa da procuração e do talão de luz atualizados.' : d.length === 11 ? (cpfOk(d) ? chip('Cliente novo', 'g') : chip('CPF não existe', 'r')) : '';
        g.querySelector('[data-docs]').innerHTML = quais().map(linha).join('');
      },
      fn: async (g, passo) => {
        const cpf = mCpf(val(g, 'cpf')), nome = nomeP(val(g, 'nome')), pr = val(g, 'prosp');
        if (!cpfOk(cpf)) falha('Este CPF não existe. Confira os números.', 'cpf'); if (!nome || nome.indexOf(' ') < 0) falha('Informe o nome completo.', 'nome');
        const ab = (porCpf[dig(cpf)] || []).filter(x => !proc(x))[0]; if (ab) falha(ab.nome + ' já está no Cadastro ou no Protocolo com uma ação aberta.', 'cpf');
        const tel = telLer(g), end = endLer(g, true), docs = quais().filter(k => arq[k]), falta = quais().filter(k => k !== 'cliente' && !arq[k]), tk = await token(pr);
        for (const k of docs){ passo('Enviando ' + docTxt(k) + '…'); for (const a of await montar(k, arq[k], !!ant)) await post({ acao: 'arquivo', token: tk, envio, completar: '', cliente: nome.toUpperCase(), nome: a.nome, mime: a.mime, b64: a.b64 }); }
        passo('Salvando…');
        const mini = arq.cliente ? (await reduzir(arq.cliente[0].blob, 360, .72)).d : '', d = await post({ acao: 'fechar', token: tk, envio, atribuirA: '', cliente: nome.toUpperCase(), contato: tel, cpf, rg: '', endereco: end, local: null, docs, faltam: falta, identidade: '', foto: mini }), id = d.id || 'campo-' + envio;
        const c = { nome, contato: tel, cpf, endereco: end, origem: 'sistema', responsavelId: pr, campoDocs: docs, faltaDocs: falta, conferirDados: false, uc: val(g, 'uc'), obs: '' };
        if (mini) Object.assign(c, { fotoCliente: mini, temFoto: true }); if (ant) Object.assign(c, { renovacao: true, acaoAnteriorId: ant.id, rg: ant.rg || '' });
        await gravar(id, c); if (ant && ant.naoRenova) await gravar(ant.id, { naoRenova: false, naoRenovaMotivo: '' });
        await carregarUm(id); desenhar(); toast((ant ? 'Nova ação cadastrada · ' : 'Cliente cadastrado · ') + nome + (falta.length ? ' · falta ' + falta.map(docTxt).join(', ') : ' · já foi para o Protocolo'));
      } });
    f.elements.bai.dataset.exige = '1'; if (r0) f.elements.bai.value = endArrumado(r0.endereco).bai;
    const pintar = () => { f.querySelector('[data-docs]').innerHTML = quais().map(linha).join(''); };
    f.addEventListener('click', async e => {
      const b = e.target.closest('[data-doc]'), a = e.target.closest('[data-aj]');
      if (b){ f.querySelector('.erro').textContent = ''; pegar(b.dataset.doc, l => { arq[b.dataset.doc] = l; pintar(); }); }
      if (a){ for (const it of arq[a.dataset.aj].filter(x => !x.pdf)) await window.NovoRecorte.editar(DOC[a.dataset.aj] + ' · ajustar recorte', a.dataset.aj, it); pintar(); }
    });
  }
  async function carregarUm(id){ const q = await SB.from('clientes_lista').select('*').eq('id', id).maybeSingle(); if (q.data) receber(q.data); }
  function receber(x){ const r = linhaDe(x), i = E.rows.findIndex(y => y.id === r.id); if (i < 0) E.rows.push(r); else E.rows[i] = r; indexar(); }

  /* ===== eventos ===== */
  document.addEventListener('click', e => { const dentro = e.target.closest('.filtro'); document.querySelectorAll('.filtro[open]').forEach(f => { if (f !== dentro) f.open = false; }); });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ac]'), tr = e.target.closest('#tela tr[data-id]');
    if (!b){ if (tr && !e.target.closest('a,button') && !String(getSelection())) abrirCard(tr.dataset.id); return; }
    const f = A[b.dataset.ac]; if (!f) return;
    const id = b.dataset.id || (tr && tr.dataset.id);
    if (tr) E.ctx = V.et === 'todos' ? '' : V.et;
    try { await f(id ? porId[id] : undefined, b); } catch(x){ toast(x.message || 'Algo deu errado. Tente de novo.'); }
  });
  $('veu').addEventListener('click', fecharCard);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.filtro[open]')){ const f = document.querySelector('.filtro[open]'); f.open = false; return f.querySelector('summary').focus(); } if (e.key === 'Escape' && !$('dlg').open && E.card) fecharCard(); });
  document.addEventListener('change', e => { if (e.target.id === 'obs') guardarObs(); if (e.target.id === 'mes-sel'){ E.mes[filDe()] = e.target.value; desenhar(); } if (e.target.id === 'aud-sel'){ E.mes[filDe()] = e.target.value; E.grupo = ''; E.max = 150; desenhar(); $('aud-sel').focus({ preventScroll: true }); } });
  let buscaT = 0;
  $('busca').addEventListener('input', e => { clearTimeout(buscaT); buscaT = setTimeout(() => { E.busca = e.target.value; E.max = 150; desenhar(); }, 120); });
  function rota(){ const h = location.hash.slice(1); E.ver = h.indexOf('ver/') === 0 ? verDe(h) : null; const an = filDe(), fs = { protocolo: ['protocolo', 'fazer'], protocolados: ['protocolo', 'feito'], avisos: ['audiencia', 'avisos'], resultados: ['audiencia', 'resultados'], execucao: ['execucao', 'andamento'], finalizados: ['execucao', 'finalizados'] }[h]; E.fase = fs ? fs[1] : ''; E.etapa = fs ? fs[0] : ET[h] || h === 'todos' ? h : E.ver ? 'ver' : 'dashboard'; E.busca = ''; $('busca').value = ''; E.max = 150; if (filDe() !== an) E.grupo = ''; fecharFiltro(); if (E.card) fecharCard(); desenhar(); scrollTo(0, 0); }
  window.addEventListener('hashchange', rota);
  $('etapas').addEventListener('click', e => { const a = e.target.closest('a'); if (a && PAINEL[filDe()] && !PAINEL[filDe()].direto && a.hash === '#' + E.etapa && E.mes[filDe()]) A.sairAud(); });   // clicar de novo na etapa volta para as audiências
  $('etapas').addEventListener('click', e => { const a = e.target.closest('a'); if (a && a.hash === location.hash && E.busca){ e.preventDefault(); rota(); } });

  (async function(){
    const u = await window.NovoAcesso.entrar(SB); E.eu = u.email; E.nome = u.nome;
    try {
      const [c, p, g] = await Promise.all([lerTudo('clientes_lista'), lerTudo('prospectadores'), SB.from('config').select('*').eq('id', 'novo_sistema').maybeSingle()]);
      E.rows = c.map(linhaDe); E.prosp = p.map(linhaDe); E.cfg = (g.data && g.data.data) || {}; E.pronto = true; indexar(); rota();
      let t = 0;
      SB.channel('novo-clientes').on('postgres_changes', { event: '*', schema: 'public', table: 'clientes' }, m => {
        if (m.eventType === 'DELETE') E.rows = E.rows.filter(r => r.id !== m.old.id); else receber(m.new);
        clearTimeout(t); t = setTimeout(() => { indexar(); desenhar(); }, 250);
      }).on('postgres_changes', { event: '*', schema: 'public', table: 'prospectadores' }, m => {
        const id = (m.eventType === 'DELETE' ? m.old : m.new).id; E.prosp = E.prosp.filter(p => p.id !== id); if (m.eventType !== 'DELETE') E.prosp.push(linhaDe(m.new));
      }).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'equipe' }, m => { if (m.new.email === E.eu && !m.new.ativo) window.NovoAcesso.sair(SB); }).subscribe();
      vigiarPastas(); setInterval(() => { vigN = 0; vigiarPastas(); }, 3600e3);
    } catch(e){ $('tela').innerHTML = '<p class="vazio">Não consegui carregar os clientes. Confira a internet e recarregue a página.</p>'; }
  })();
})();
