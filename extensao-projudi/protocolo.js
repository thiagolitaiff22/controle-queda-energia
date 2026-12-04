// Robô de protocolo: roda só quando o BI abre o PROJUDI pelo botão "Robô" do Cadastro (#qe-protocolo).
// Entra com a senha que o próprio Chrome salvou (só clica em Entrar), pede ao BI um cliente por vez,
// preenche a ação e anexa os PDFs que o BI mandou. Cada passo vai para o log do cliente no BI.
// Travas: um cliente por vez; qualquer campo que não bata para e devolve "Revisar"; o BI pode pausar a qualquer hora.
// Não guarda nem lê senha.
(function(){
  'use strict';
  if (window.top !== window) return;
  var CHAVE = 'qe-protocolo-pedido';
  if (/qe-protocolo/.test(location.hash)){
    sessionStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), bi: (location.hash.split('bi=')[1] || '') }));
    history.replaceState(null, '', location.pathname + location.search);
  }
  var pedido = null; try { pedido = JSON.parse(sessionStorage.getItem(CHAVE) || 'null'); } catch(e){}
  if (!pedido || Date.now() - pedido.em > 8 * 60 * 60 * 1000) return;
  // só conversa com o BI do escritório: qualquer outro endereço no link é ignorado
  var BI_OK = ['https://thiagolitaiff22.github.io', 'http://localhost:5173'];
  var BI = decodeURIComponent(pedido.bi || '');
  if (BI_OK.indexOf(BI) < 0 || !window.opener){ sessionStorage.removeItem(CHAVE); return; }

  /* Passos do PROJUDI já conferidos no ensaio. Enquanto um passo não estiver aqui como conferido,
     o robô preenche o que sabe, guarda a tela e para com "Revisar" (não avança nem protocola). */
  var CONFERIDO = { inicial: false, processuais: false, partes: false, representantes: false, advogados: false, adicionais: false, juntada: false, caracteristicas: false, concluir: false };

  var espera = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
  var pausado = false, job = null;
  var aviso = (function(){
    var el = null;
    return function(txt, cor){
      if (!el){ el = document.createElement('div'); el.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:380px;padding:14px 16px;border-radius:12px;font:600 14px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.35);white-space:pre-line'; document.body.appendChild(el); }
      el.style.background = cor || '#111827'; el.textContent = 'Robô de protocolo\n' + txt;
    };
  })();
  function bi(msg){ try { window.opener.postMessage(msg, BI); } catch(e){} }
  function docs(){
    var out = [document];
    for (var i = 0; i < window.frames.length; i++){ try { out.push(window.frames[i].document); for (var j = 0; j < window.frames[i].frames.length; j++) out.push(window.frames[i].frames[j].document); } catch(e){} }
    return out;
  }
  function telaDeLogin(){ return docs().some(function(d){ return d && d.querySelector('input[type=password]'); }); }
  function main(){ try { return window.frames['mainFrame']; } catch(e){ return null; } }
  function area(){ var m = main(); try { return m && m.frames['userMainFrame']; } catch(e){ return null; } }
  // a tela atual (só o texto e os campos, sem scripts) para o log
  function retrato(){
    var w = area(); if (!w) return '';
    try {
      var d = w.document.documentElement.cloneNode(true);
      [].slice.call(d.querySelectorAll('script,iframe,object,embed,link')).forEach(function(x){ x.remove(); });
      [].slice.call(w.document.querySelectorAll('input,select,textarea')).forEach(function(src, i){
        var dst = d.querySelectorAll('input,select,textarea')[i]; if (!dst) return;
        if (src.type === 'password' || src.type === 'hidden') { dst.remove(); return; }
        if (src.tagName === 'SELECT'){ var op = src.options[src.selectedIndex]; dst.outerHTML = '<b>[' + (op ? op.text : '') + ']</b>'; }
        else if (src.type === 'checkbox' || src.type === 'radio') dst.setAttribute('checked', src.checked ? 'checked' : '');
        else if (src.type === 'file') dst.outerHTML = '<b>[' + [].slice.call(src.files || []).map(function(f){ return f.name; }).join(', ') + ']</b>';
        else dst.setAttribute('value', src.value);
      });
      return '<!doctype html><meta charset="utf-8"><title>PROJUDI</title>' + d.outerHTML;
    } catch(e){ return ''; }
  }
  function passo(nome, msg){ bi({ tipo: 'qe-prot-passo', id: job.id, passo: nome, msg: msg, html: retrato() }); aviso(msg); }
  function revisar(nome, msg){ bi({ tipo: 'qe-prot-revisar', id: job.id, passo: nome, msg: msg, html: retrato() }); aviso('Parei: ' + msg + '\nO cliente ficou como "Revisar" no BI.', '#b45309'); job = null; }
  async function semPausa(){ while (pausado){ aviso('Pausado pelo BI. Continua quando clicarem em Continuar.', '#374151'); await espera(1000); } }

  // espera a área de trabalho do PROJUDI terminar de carregar (e mudar de página, se "antes" for dado)
  async function carregou(antes, ms){
    for (var i = 0; i < (ms || 30000) / 400; i++){
      await espera(400);
      var w = area(); try { if (w && w.document.readyState === 'complete' && w.document.body && w.document !== antes) return w; } catch(e){}
    }
    return null;
  }
  function escolher(sel, texto){
    if (!sel) return false;
    var alvo = String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    var op = [].slice.call(sel.options).filter(function(o){ return o.text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim() === alvo; })[0];
    if (!op) return false;
    sel.value = op.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }
  function anexar(input, arquivos){
    var dt = new DataTransfer();
    arquivos.forEach(function(a){
      var bin = atob(a.base64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      dt.items.add(new File([u], a.nome, { type: 'application/pdf' }));
    });
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.files.length === arquivos.length;
  }
  // número do processo na tela final (padrão do CNJ)
  function numeroNaTela(){ var w = area(); try { return ((w.document.body.innerText || '').match(/\d{7}-\d{2}\.\d{4}\.8\.04\.\d{4}/) || [])[0] || ''; } catch(e){ return ''; } }

  /* ---------- os passos da autuação ---------- */
  async function abrirNovaAcao(){
    var m = main(); if (!m) return null;
    var antes = area() && area().document;
    var l = [].slice.call(m.document.querySelectorAll('a')).filter(function(a){ return /Cadastrar Nova A[cç][aã]o/i.test(a.textContent); })[0];
    if (!l) return null;
    l.click();
    var w = await carregou(antes);
    return w && w.document.querySelector('select[name=codComarca]') ? w : null;
  }
  async function passoInicial(w){
    var d = w.document, f = d.querySelector('select[name=codComarca]').form;
    var dep = f.querySelector('[name=flagProcessoDependente][value=false],[name=flagProcessoDependente][value=N],[name=flagProcessoDependente][value="0"]'); if (dep) dep.click();
    if (!escolher(f.elements['codComarca'], job.padrao.comarca)) return 'não achei a comarca ' + job.padrao.comarca;
    await espera(1500);   // a lista de áreas/varas recarrega depois da comarca
    if (job.padrao.area && !escolher(w.document.querySelector('select[name=codAreaDeVaras]'), job.padrao.area)) return 'não achei a área ' + job.padrao.area;
    return '';
  }
  async function proximo(w){
    var b = w.document.querySelector('[name=nextButton],input[value^="Próximo"],button[name=nextButton]');
    if (!b) return null;
    var antes = w.document; b.click();
    return carregou(antes);
  }

  async function protocolar(){
    await semPausa();
    aviso('Abrindo "Cadastrar Nova Ação" para ' + job.dados.nome + '…');
    var w = await abrirNovaAcao();
    if (!w) return revisar('inicio', 'não consegui abrir "Cadastrar Nova Ação" no PROJUDI');
    // passo 1: informações iniciais
    var erro = await passoInicial(w);
    if (erro) return revisar('passo 1', erro);
    passo('passo 1', 'Passo 1 (Informações iniciais) preenchido: comarca ' + job.padrao.comarca);
    if (!CONFERIDO.inicial) return revisar('passo 1', 'ensaio: os passos seguintes ainda não foram conferidos. Parei no passo 1 sem avançar; nada foi enviado ao tribunal.');
    await semPausa();
    w = await proximo(w);
    if (!w) return revisar('passo 2', 'o PROJUDI não avançou para o passo 2');
    // passos 2 a 8: entram aqui depois do ensaio (Informações processuais, Partes, Representantes,
    // Advogados, Informações adicionais, Juntada de documentos com anexar(), Características e Concluir).
    return revisar('passo 2', 'passo 2 ainda não conferido no ensaio');
  }

  window.addEventListener('message', function(e){
    if (e.origin !== BI || e.source !== window.opener || !e.data) return;
    var m = e.data;
    if (m.tipo === 'qe-prot-pausa'){ pausado = true; return; }
    if (m.tipo === 'qe-prot-continua'){ pausado = false; if (!job) bi({ tipo: 'qe-prot-pronto' }); return; }
    if (m.tipo === 'qe-prot-fim'){ sessionStorage.removeItem(CHAVE); aviso('Fila terminada. Pode fechar esta aba.', '#15803d'); return; }
    if (m.tipo === 'qe-prot-job' && m.job && !job){
      job = m.job;
      protocolar().catch(function(err){ if (job) revisar('erro', String(err && err.message || err)); })
        .then(function(){ job = null; setTimeout(function(){ if (!pausado) bi({ tipo: 'qe-prot-pronto' }); }, 1500); });
    }
  });

  (async function(){
    await espera(800);
    if (telaDeLogin()){
      aviso('Entrando no PROJUDI…');
      var d = docs().filter(function(x){ return x && x.querySelector('input[type=password]'); })[0];
      await espera(1500);
      var senha = d.querySelector('input[type=password]');
      if (!senha.value){ aviso('A senha não está salva neste Chrome. Entre uma vez à mão e marque "Salvar senha"; o robô continua sozinho depois.', '#b45309'); return; }
      var bt = [].slice.call(d.querySelectorAll('input[type=submit],input[type=button],button')).filter(function(b){ return /entrar/i.test(b.value || b.textContent || ''); })[0];
      if (bt) bt.click();
      return; // a página recarrega depois do login e este script roda de novo
    }
    for (var i = 0; i < 30 && !(main() && main().document.querySelector('a')); i++) await espera(500);
    aviso('Pronto. Pedindo o próximo cliente ao BI…');
    bi({ tipo: 'qe-prot-pronto' });
  })();
})();
