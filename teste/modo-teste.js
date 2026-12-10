/* MODO TESTE do app de campo (campo-teste.html): nada sai do celular.
   Gerado por teste/montar-teste.py a partir do campo.html. Responde no lugar do servidor (Supabase, Google, ZapSign),
   guarda tudo separado do app de verdade (prefixo "teste:") e mostra os arquivos que iriam para o Drive. */
(function(){
  // aberto no computador: mostra dentro de uma moldura de celular
  if (window.top === window.self && window.innerWidth > 700 && !/moldura=1/.test(location.search)){ location.replace('teste-celular.html?v=' + Date.now()); }   // segue montando o modo teste até sair da página (nada chega ao servidor)
  var P = 'teste:';
  // armazenamento separado do app de verdade (mesmo site)
  var sg = Storage.prototype.getItem, ss = Storage.prototype.setItem, sr = Storage.prototype.removeItem;
  Storage.prototype.getItem = function(k){ return sg.call(this, P + k); };
  Storage.prototype.setItem = function(k, v){ return ss.call(this, P + k, v); };
  Storage.prototype.removeItem = function(k){ return sr.call(this, P + k); };
  var io = IDBFactory.prototype.open; IDBFactory.prototype.open = function(n, v){ return v == null ? io.call(this, 'teste-' + n) : io.call(this, 'teste-' + n, v); };
  if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.resolve(); };
  // localização: tenta a de verdade; se o navegador bloquear ou não achar, o teste segue com uma localização simulada (Alvarães)
  if (navigator.geolocation){
    var gReal = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = function(ok, erro, op){
      gReal(ok, function(e){
        var t = document.createElement('div'); t.textContent = 'Teste: o navegador não liberou a localização. Usando uma localização simulada em Alvarães.';
        t.style.cssText = 'position:fixed;left:12px;right:12px;bottom:96px;z-index:99999;padding:12px 14px;border-radius:12px;background:#111;color:#fff;font:500 14px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)';
        document.body.appendChild(t); setTimeout(function(){ t.remove(); }, 5000);
        ok({ coords: { latitude: -3.218600, longitude: -64.804800, accuracy: 25 }, timestamp: Date.now() });
      }, Object.assign({}, op || {}, { timeout: Math.min((op && op.timeout) || 8000, 8000) }));
    };
  }
  // já entra logado como prospectador de teste
  if (!localStorage.getItem('campo_token')) localStorage.setItem('campo_token', 'teste-teste-teste-teste-teste-0001');
  function hoje(d){ var x = new Date(Date.now() + (d || 0) * 864e5); return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); }
  var CLIENTES = [
    { id: 't1', nome: 'MARIA DAS GRAÇAS SOUZA', contato: '+55 (97) 99111-2233', cadastro: hoje(-3), protocolado: false, faltaDocs: ['luz'], temPasta: true, origem: 'campo', renovacao: false },
    { id: 't2', nome: 'ANTÔNIO CARLOS MENDES', contato: '+55 (97) 99222-3344', cadastro: hoje(-40), protocolo: hoje(-35), protocolado: true, temPasta: true, origem: 'campo', renovacao: false },
    { id: 't3', nome: 'FRANCISCA LIMA DE OLIVEIRA', contato: '+55 (97) 99333-4455', cadastro: hoje(-80), protocolo: hoje(-70), protocolado: true, audData: hoje(9), audHora: '09:30', temPasta: true, origem: 'campo', renovacao: false },
    { id: 't4', nome: 'JOÃO PEREIRA LIMA', contato: '+55 (97) 99123-4567', cadastro: hoje(-200), protocolo: hoje(-190), protocolado: true, audData: hoje(-60), audHora: '10:00', resultado: 'procedente', temPasta: true, origem: 'campo', renovacao: false },
    { id: 't5', nome: 'RAIMUNDO NONATO SILVA', contato: '+55 (97) 99444-5566', cadastro: hoje(-150), protocolo: hoje(-140), protocolado: true, audData: hoje(-30), audHora: '11:00', resultado: 'improcedente', temPasta: true, origem: 'campo', renovacao: false },
    { id: 't6', nome: 'ROSA MARIA DOS SANTOS', contato: '+55 (97) 99555-6677', cadastro: hoje(-2), protocolado: false, temPasta: true, origem: 'campo', renovacao: true, renovDocs: { procuracao: false, luz: true } }
  ];
  var CPF_RENOV = { '11144477735': { nome: 'João Pereira Lima', telefone: '+55 (97) 99123-4567', endereco: 'Rua São João, 123, Centro, Alvarães/AM, CEP 69475-000', uc: '607722002-38', processo: '0601234-56.2025.8.04.2200', valorReceber: 1000 } };
  var CPF_EM_CADASTRO = '52998224725';
  var enviados = [], zsAssinado = false, nEnvio = 0;
  function resp(obj, ms){ return new Promise(function(ok){ setTimeout(function(){ ok(new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } })); }, ms == null ? 250 : ms); }); }
  function pdfTeste(titulo){
    var J = window.jspdf && window.jspdf.jsPDF; if (!J) return '';
    var d = new J({ unit: 'mm', format: 'a4' }); d.setFontSize(18); d.text(titulo, 20, 30); d.setFontSize(11); d.text('Documento de TESTE gerado pelo modo teste do app. Sem valor.', 20, 42);
    return d.output('datauristring').split(',')[1];
  }
  var f0 = window.fetch;
  window.fetch = function(url, op){
    var u = String(url && url.url || url), corpo = {};
    try { corpo = JSON.parse((op && op.body) || '{}'); } catch(e){}
    if (/\/rest\/v1\/rpc\//.test(u)){
      var nome = u.split('/rpc/')[1].split('?')[0];
      if (nome === 'campo_quem') return resp({ prospId: 'teste', nome: 'Prospectador Teste', gestor: false, envioUrl: 'https://teste.invalid/envio', cadastros: enviados.map(function(e){ return { nome: e.cliente, em: e.em, etapa: 'sem_protocolo' }; }) });
      if (nome === 'campo_painel') return resp({ atualizado: new Date().toISOString(), gestor: false, clientes: CLIENTES.concat(enviados.map(function(e){ return { id: 'campo-' + e.envio, nome: e.cliente, contato: e.contato, cadastro: hoje(), protocolado: false, temPasta: true, origem: 'campo', renovacao: !!e.renovacao, renovDocs: e.renovacao ? { procuracao: true, luz: true } : null }; })) });
      if (nome === 'campo_cpf_cadastrado'){
        var d = String(corpo.p_cpf || '').replace(/\D/g, '');
        if (d === CPF_EM_CADASTRO) return resp({ bloqueado: true, renovacao: false, emCadastro: true });
        if (CPF_RENOV[d]) return resp(Object.assign({ bloqueado: false, renovacao: true, jaPago: false }, CPF_RENOV[d]));
        return resp({ bloqueado: false, renovacao: false });
      }
      if (nome === 'campo_pix_renovacao' || nome === 'campo_pix_recibo') return resp({ ok: true, id: 't4', pago: corpo.p_forma === 'dinheiro' });
      if (nome === 'campo_dados_extra'){ var ex = enviados.filter(function(x){ return x.envio === corpo.p_envio; })[0]; if (ex){ ex.uc = corpo.p_uc; ex.mudou = corpo.p_mudou; } return resp({ ok: true, id: 'campo-' + corpo.p_envio }); }
      if (nome === 'campo_entrar_cpf') return resp({ token: 'teste-teste-teste-teste-teste-0001' });
      return resp({ ok: true });
    }
    if (/\/functions\/v1\/zapsign/.test(u)){
      if (corpo.acao === 'criar'){ zsAssinado = false; localStorage.setItem('zs_teste', ''); return resp({ doc: 'teste-doc', url: new URL('teste-assinatura.html?nome=' + encodeURIComponent(corpo.nome || ''), location.href).href }, 900); }
      if (corpo.acao === 'status'){
        if (localStorage.getItem('zs_teste') === '1') return resp({ status: 'assinado', pdf: pdfTeste('PROCURAÇÃO ASSINADA (TESTE)'), nome: 'PROCURAÇÃO ASSINADA ZAPSIGN.pdf' }, 600);
        return resp({ status: 'pendente' });
      }
    }
    if (/teste\.invalid\/envio/.test(u)){
      if (corpo.acao === 'arquivo'){ var e = enviados.filter(function(x){ return x.envio === corpo.envio; })[0]; if (!e){ e = { envio: corpo.envio, cliente: corpo.cliente, em: new Date().toISOString(), arquivos: [] }; enviados.push(e); }
        e.arquivos.push({ nome: corpo.nome, mime: corpo.mime, b64: corpo.b64 }); atualizarPainelTeste(); return resp({ ok: true }, 400); }
      if (corpo.acao === 'fechar'){ var e2 = enviados.filter(function(x){ return x.envio === corpo.envio; })[0]; if (!e2){ e2 = { envio: corpo.envio, arquivos: [] }; enviados.push(e2); }
        e2.cliente = corpo.cliente; e2.contato = corpo.contato; e2.endereco = corpo.endereco; e2.renovacao = !!corpo.renovacao; e2.em = new Date().toISOString(); e2.fechado = true; atualizarPainelTeste(); return resp({ ok: true, id: 'campo-' + corpo.envio }, 500); }
      return resp({ ok: true });
    }
    if (/supabase\.co|script\.google|zapsign/.test(u)) return resp({ ok: true });
    return f0.apply(this, arguments);
  };
  // assinatura de teste (mesmo site): a página avisa por aqui
  window.addEventListener('storage', function(){});
  // faixa "Modo teste" + arquivos que iriam para o Drive
  function atualizarPainelTeste(){
    var n = enviados.reduce(function(a, e){ return a + e.arquivos.length; }, 0), b = document.getElementById('mt-arq');
    if (b){ b.textContent = n ? 'Arquivos (' + n + ')' : 'Arquivos'; }
  }
  function abrirArquivos(){
    var t = document.createElement('div'); t.className = 'mt-folha';
    t.innerHTML = '<div><b>Iriam para o Drive</b><button type="button" class="mt-x" aria-label="Fechar">×</button></div>' +
      (enviados.length ? enviados.slice().reverse().map(function(e){ return '<section><small>' + (e.cliente || 'Cadastro') + (e.fechado ? ' · cadastro concluído' : ' · enviando') + '</small>' + (e.endereco ? '<small>Endereço: ' + e.endereco + (e.mudou === 'sim' ? ' (mudou)' : e.mudou === 'nao' ? ' (o mesmo)' : '') + '</small>' : '') + '<small>UC: ' + (e.uc || 'pegar no talão') + '</small>' +
        e.arquivos.map(function(a, i){ return '<a href="#" data-e="' + e.envio + '" data-i="' + i + '">' + (/^RECIBO EM DINHEIRO/i.test(a.nome) ? 'Pasta RECIBOS › ' + (e.cliente || 'CLIENTE') + ' - ' + a.nome : a.nome) + '</a>'; }).join('') + '</section>'; }).join('') : '<p>Nenhum cadastro enviado ainda. Faça um cadastro e envie: os arquivos aparecem aqui para abrir.</p>');
    document.body.appendChild(t);
    t.querySelector('.mt-x').onclick = function(){ t.remove(); };
    Array.prototype.forEach.call(t.querySelectorAll('a[data-e]'), function(a){ a.onclick = function(ev){
      ev.preventDefault(); var e = enviados.filter(function(x){ return x.envio === a.dataset.e; })[0], arq = e.arquivos[+a.dataset.i];
      var bin = atob(arq.b64), u8 = new Uint8Array(bin.length); for (var k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
      var url = URL.createObjectURL(new Blob([u8], { type: arq.mime })), l = document.createElement('a'); l.href = url; l.target = '_blank'; l.rel = 'noopener';
      if (/pdf/.test(arq.mime) && /iPhone|iPad/.test(navigator.userAgent)) l.download = arq.nome; document.body.appendChild(l); l.click(); l.remove();
    }; });
  }
  document.addEventListener('DOMContentLoaded', function(){
    var s = document.createElement('style');
    s.textContent = '#mt-faixa{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(6px + env(safe-area-inset-top)) 12px 6px;background:#facc15;color:#111;font:600 13px/1.2 system-ui,sans-serif}' +
      '#mt-faixa span{flex:1}#mt-faixa button{border:0;border-radius:999px;background:#111;color:#fff;font:600 12.5px/1 system-ui,sans-serif;padding:7px 11px}' +
      '.mt-folha{position:fixed;inset:auto 0 0 0;max-height:75vh;overflow:auto;z-index:90;background:#fff;color:#111;border-radius:20px 20px 0 0;padding:16px 16px calc(20px + env(safe-area-inset-bottom));font:15px/1.4 system-ui,sans-serif;box-shadow:0 -10px 30px rgba(0,0,0,.4)}' +
      '.mt-folha > div{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.mt-folha b{font-size:17px}.mt-x{width:36px;height:36px;border:0;border-radius:999px;background:#eee;font-size:22px}' +
      '.mt-folha section{padding:10px 0;border-top:1px solid #eee}.mt-folha small{display:block;color:#666;margin-bottom:4px}.mt-folha a{display:block;padding:8px 0;color:#1d4ed8;text-decoration:none}' +
      '.mt-ajuda{position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.55);display:grid;place-items:end center}.mt-ajuda > div{width:100%;max-width:520px;background:#fff;color:#111;border-radius:20px 20px 0 0;padding:20px 20px calc(24px + env(safe-area-inset-bottom));font:15px/1.5 system-ui,sans-serif}' +
      '#mt-nova{position:relative;z-index:1;display:flex;align-items:center;gap:10px;padding:10px 12px;background:#111;color:#fff;font:13px/1.3 system-ui,sans-serif}#mt-nova span{flex:1}#mt-nova b{display:block;font-size:14px;font-weight:600}#mt-nova button{border:0;border-radius:999px;background:#facc15;color:#111;font:600 14px/1 system-ui,sans-serif;padding:10px 16px}' +
      '.mt-ajuda b{font-size:18px}.mt-ajuda li{margin:6px 0}.mt-ajuda code{font:600 15px ui-monospace,monospace;background:#f4f4f5;padding:1px 5px;border-radius:6px}.mt-ajuda button{width:100%;height:50px;margin-top:12px;border:0;border-radius:14px;background:#111;color:#fff;font:600 16px system-ui,sans-serif}';
    document.head.appendChild(s);
    var f = document.createElement('div'); f.id = 'mt-faixa';
    f.innerHTML = '<span>Modo teste</span><button type="button" id="mt-arq">Arquivos</button><button type="button" id="mt-help">Ajuda</button>';
    document.body.insertBefore(f, document.body.firstChild);
    document.getElementById('mt-arq').onclick = abrirArquivos;
    var ajuda = function(){
      var a = document.createElement('div'); a.className = 'mt-ajuda';
      a.innerHTML = '<div><b>Modo teste</b><p>É o aplicativo completo, mas nada vai para o sistema, o Drive ou o ZapSign. Pode cadastrar à vontade.</p><ul>' +
        '<li>Renovação (com recibo do dinheiro): CPF <code>111.444.777-35</code></li>' +
        '<li>Cliente com cadastro em andamento: CPF <code>529.982.247-25</code></li>' +
        '<li>Cliente novo: qualquer outro CPF válido</li>' +
        '<li>Depois de enviar, toque em <b style="font-size:inherit">Arquivos</b> para abrir os PDFs que iriam para o Drive (inclusive o recibo)</li></ul>' +
        '<button type="button">Entendi</button></div>';
      document.body.appendChild(a); a.querySelector('button').onclick = function(){ a.remove(); localStorage.setItem('mt_ajuda', '1'); };
    };
    document.getElementById('mt-help').onclick = ajuda;
    if (!localStorage.getItem('mt_ajuda')) ajuda();
    // aviso de versão nova do teste (cada mudança publicada gera outra versão em teste/versao.json)
    var mv = document.querySelector('meta[name="teste-versao"]'), minha = mv ? mv.content : '';
    var quando = function(v){ var m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/.exec(v || ''); if (!m) return ''; var d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
    f.querySelector('span').textContent = 'Modo teste' + (minha ? ' · ' + quando(minha) : '');
    var avisado = '';
    var conferir = function(){
      if (!minha || document.hidden) return;
      f0('teste/versao.json?t=' + Date.now(), { cache: 'no-store' }).then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
        if (!j || !j.versao || j.versao <= minha || j.versao === avisado) return;
        avisado = j.versao;
        var a = document.getElementById('mt-nova') || document.createElement('div'); a.id = 'mt-nova';
        a.innerHTML = '<span><b>Nova versão do teste</b>Publicada em ' + quando(j.versao) + '. Toque em Atualizar para ver.</span><button type="button">Atualizar</button>';
        document.body.insertBefore(a, f.nextSibling);
        a.querySelector('button').onclick = function(){
          var u = new URL(location.href); u.searchParams.set('v', j.versao); location.replace(u.toString());
        };
      }).catch(function(){});
    };
    conferir(); setInterval(conferir, 30000);
    document.addEventListener('visibilitychange', conferir); window.addEventListener('focus', conferir);
  });
})();
