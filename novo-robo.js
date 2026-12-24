/* ROBÔ DE PROTOCOLO do sistema novo.
   Só começa com o clique de uma pessoa em "Protocolar". Abre o PROJUDI em outra aba e manda um cliente por vez;
   quem preenche lá é a extensão do escritório (extensao-projudi/protocolo.js), pelas mensagens "qe-prot-*".
   No site de teste a aba é uma simulação (teste/projudi-simulado.html): nada vai ao tribunal.
   Travas: relê o cadastro antes de cada um; marca "rodando" no banco antes de enviar (outro computador não repete);
   qualquer dúvida para no cliente como "Revisar" e nunca tenta de novo sozinho. */
window.NovoRobo = (function(){
  'use strict';
  const TESTE = !!window.QE_TESTE, PROJUDI = 'https://projudi.tjam.jus.br', ORIGEM = TESTE ? location.origin : PROJUDI;
  const VERSAO = 2, PARADO = 4 * 60e3, VELHO = 15 * 60e3;   // sem resposta em 4 min: para; "rodando" de outro computador há 15 min: revisar
  const PADRAO = { comarca: 'Alvarães', area: '', classe: '', assunto: '', valorCausa: '', rito: '' };   // completar depois do ensaio no PROJUDI
  let S = null, win = null, fila = [], atual = null, enviado = false, passo = '', sinal = 0, pausado = false, total = 0, feitos = 0, revisar = 0, vigia = 0, passando = false, pediu = false, cadeia = Promise.resolve();

  const ligado = () => !!atual || fila.length > 0;
  const aberta = () => !!win && !win.closed;
  function estado(r){
    if (atual === r.id) return 'rodando'; if (fila.indexOf(r.id) >= 0) return 'fila';
    const x = r.robo || {}; if (x.st === 'revisar' || (x.st === 'feito' && !String(r.processo || '').trim())) return 'revisar';
    if (x.st === 'rodando') return Date.now() - Date.parse(x.em || 0) < VELHO ? 'outro' : 'revisar';
    return '';
  }
  const ocupado = r => ['rodando', 'fila', 'outro'].indexOf(estado(r)) >= 0;
  const motivo = r => r.robo && r.robo.st === 'rodando' ? 'O protocolo começou e não terminou (computador ou navegador fechado). Confira no PROJUDI se a ação foi protocolada.' : r.robo && r.robo.st === 'feito' ? 'O robô já protocolou este cliente, mas ele está sem o número do processo.' : r.robo && r.robo.msg || '';
  function falar(m){ if (aberta()) win.postMessage(m, ORIGEM); }
  // um registro por vez: os passos chegam rápido e um não pode apagar o outro
  function anotar(id, msg, st){ const p = cadeia.then(() => escrever(id, msg, st)); cadeia = p.catch(() => {}); return p; }
  async function escrever(id, msg, st){
    const a = S.porId(id).robo || {}, em = new Date().toISOString();
    await S.gravar(id, { robo: { st: st == null ? a.st || '' : st, msg: st == null ? a.msg || '' : msg, em, por: S.eu(), log: (a.log || []).concat({ em, msg }).slice(-40) } });
  }

  function comecar(l){   // chamado direto no clique
    if (!TESTE && !(parseFloat(document.documentElement.getAttribute('data-qe-projudi')) >= VERSAO)) throw new Error('Este computador ainda não tem a extensão do PROJUDI.');
    if (!aberta()){
      win = window.open((TESTE ? 'teste/projudi-simulado.html' : PROJUDI + '/projudi/') + '#qe-protocolo&bi=' + encodeURIComponent(location.origin), 'qe_projudi_robo');
      if (!win) throw new Error('O navegador bloqueou a aba do PROJUDI. Permita pop-ups deste site e clique de novo.');
    } else if (!atual) falar({ tipo: 'qe-prot-continua' });
    if (!ligado()) total = feitos = revisar = 0;
    const novos = l.map(r => r.id).filter(id => id !== atual && fila.indexOf(id) < 0);
    fila = fila.concat(novos); total += novos.length; pausado = false; sinal = Date.now();
    clearInterval(vigia); vigia = setInterval(vigiar, 1000); S.desenhar();
  }
  // aba fechada ou PROJUDI sem responder: para tudo; se já tinha enviado, alguém confere
  async function vigiar(){
    if (!ligado()){ clearInterval(vigia); return; }
    if (!aberta()){
      const id = atual, foi = enviado; clearInterval(vigia); atual = null; fila = []; pausado = false;
      if (id && foi){ revisar++; await guardar(id, 'A aba do PROJUDI foi fechada antes de terminar. Confira no PROJUDI se a ação foi protocolada.', 'revisar'); }
      else if (id) await guardar(id, 'A aba do PROJUDI foi fechada antes de começar.', '');
      S.toast('A aba do PROJUDI foi fechada. O robô parou.'); S.desenhar(); return;
    }
    if (atual && enviado && !pausado && Date.now() - sinal > PARADO) parar1(atual, 'O PROJUDI parou de responder. Confira lá se a ação foi protocolada.', true);
  }
  async function guardar(id, msg, st){ try { await anotar(id, msg, st); } catch(e){ S.toast('Não consegui salvar o andamento de ' + S.porId(id).nome + '. Confira no PROJUDI.'); } }
  async function parar1(id, msg, pausa){   // este cliente fica em "Revisar"
    if (atual !== id) return; atual = null; revisar++; if (pausa){ pausado = true; falar({ tipo: 'qe-prot-pausa' }); }
    await guardar(id, msg, 'revisar'); S.desenhar(); fim();
  }
  function fim(){ if (ligado()) return false; if (!total) return true; clearInterval(vigia); falar({ tipo: 'qe-prot-fim' }); S.toast('Robô terminou: ' + feitos + (feitos === 1 ? ' protocolado' : ' protocolados') + (revisar ? ' · ' + revisar + ' para revisar' : '') + '.'); total = 0; S.desenhar(); return true; }

  async function proximo(){
    if (atual || pausado || passando || !aberta() || !fila.length) return;
    passando = true; pediu = false; const id = fila.shift(); atual = id; enviado = false; passo = 'Conferindo o cadastro'; sinal = Date.now();
    try {
      const r = await S.reler(id), st = (r.robo || {}).st;   // outra pessoa pode ter protocolado enquanto ele estava na fila
      const p = S.problemas(r); if (st === 'rodando') p.push('Já está sendo protocolado em outro computador'); if (st === 'feito') p.push('O robô já protocolou');
      if (p.length){ atual = null; S.toast(r.nome + ' ficou de fora: ' + p.join(', ') + '.'); }
      else {
        await anotar(id, 'Juntando os documentos da pasta', 'rodando'); passo = 'Juntando os documentos'; S.desenhar();
        const an = S.anterior(r), d = await S.post({ acao: 'pacote', jwt: await S.jwt(), pastaId: r.pastaId, renovacao: !!an, pastaAnteriorId: an && an.pastaId || '' });
        if (!(d.arquivos || []).length) throw new Error('A pasta do Drive está vazia.');
        if (atual !== id) return;
        const dados = {}; ['nome', 'cpf', 'rg', 'nascimento', 'endereco', 'uc', 'periodo', 'contato', 'profissao', 'estadoCivil', 'nacionalidade'].forEach(k => { if (r[k]) dados[k] = String(r[k]).trim(); });
        await anotar(id, 'Enviado ao PROJUDI: ' + d.arquivos.map(a => a.nome).join(', '));
        if (atual !== id || !aberta()) return;   // a vigia cuida de aba fechada
        enviado = true; sinal = Date.now(); falar({ tipo: 'qe-prot-job', job: { id, dados, padrao: PADRAO, arquivos: d.arquivos } });
      }
    } catch(e){ await parar1(id, 'Não foi enviado ao PROJUDI: ' + (e.message || e)); }
    finally { passando = false; S.desenhar(); }
    if (!atual && !fim()) proximo();
  }

  window.addEventListener('message', async e => {
    const m = e.data; if (!S || e.origin !== ORIGEM || !win || e.source !== win || !m || !/^qe-prot-/.test(m.tipo || '')) return;
    sinal = Date.now();
    if (m.tipo === 'qe-prot-pronto'){
      // a aba recarregou no meio de um protocolo: ninguém sabe se terminou
      if (atual && enviado) return parar1(atual, 'O PROJUDI recarregou no meio do protocolo. Confira lá se a ação foi protocolada.', true);
      if (!ligado()) return falar({ tipo: 'qe-prot-fim' });
      if (atual){ pediu = true; return; }   // ainda gravando o anterior
      return pausado ? falar({ tipo: 'qe-prot-pausa' }) : proximo();
    }
    const id = atual; if (!id || m.id !== id) return;
    if (m.tipo === 'qe-prot-passo'){ passo = m.msg; barra(); await guardar(id, m.msg); return; }
    if (m.tipo === 'qe-prot-revisar') return parar1(id, m.msg);
    if (m.tipo === 'qe-prot-feito'){
      enviado = false;   // terminou no PROJUDI; falta só gravar aqui
      const n = S.mProc(m.processo || ''), r = S.porId(id), o = S.dono(n);
      if (n.replace(/\D/g, '').length !== 20) return parar1(id, 'Protocolou, mas não consegui ler o número do processo. Pegue o número no PROJUDI e lance aqui.', true);
      if (o && o.id !== id) return parar1(id, 'O PROJUDI devolveu o número ' + n + ', que já está em ' + o.nome + '. Confira lá.', true);
      try { await S.registrar(r, n); } catch(x){ return parar1(id, 'Protocolou com o número ' + n + ', mas ' + x.message + '. Lance o número aqui.', true); }
      await guardar(id, 'Protocolado: processo ' + n, 'feito'); if (atual === id) atual = null; feitos++; S.desenhar(); if (!fim() && pediu) proximo();
    }
  });
  window.addEventListener('beforeunload', e => { if (ligado()){ e.preventDefault(); e.returnValue = ''; } });

  function pausar(){ pausado = !pausado; falar({ tipo: pausado ? 'qe-prot-pausa' : 'qe-prot-continua' }); sinal = Date.now(); barra(); }
  function parar(){ total -= fila.length; fila = []; S.toast(atual ? 'O robô termina ' + S.porId(atual).nome + ' e para.' : 'Robô parado.'); if (pausado && atual) pausar(); if (!atual) fim(); S.desenhar(); }
  function barra(){
    const b = document.getElementById('robo'); if (!b || !S) return; b.hidden = !ligado(); if (b.hidden){ b.innerHTML = ''; return; }
    const r = atual && S.porId(atual), n = feitos + revisar;
    // só os textos mudam: refazer os botões a cada passo faria o clique se perder
    if (!b.firstChild) b.innerHTML = '<div><b></b><span></span></div><progress aria-label="Protocolados"></progress><button type="button" class="btn" data-ac="roboAba">Ver PROJUDI</button><button type="button" class="btn" data-ac="roboPausar"></button><button type="button" class="btn" data-ac="roboParar">Parar</button>';
    b.querySelector('b').textContent = (pausado ? 'Robô pausado' : 'Protocolando') + ' · ' + n + ' de ' + total;
    b.querySelector('span').textContent = (r ? r.nome + ': ' + passo : 'Entrando no PROJUDI') + (revisar ? ' · ' + revisar + ' para revisar' : '');
    Object.assign(b.querySelector('progress'), { max: total, value: n });
    b.querySelector('[data-ac=roboPausar]').textContent = pausado ? 'Continuar' : 'Pausar';
  }
  return { ligar: s => { S = s; }, estado, ocupado, motivo, comecar, pausar, parar, barra, verAba: () => { if (aberta()) win.focus(); } };
})();
