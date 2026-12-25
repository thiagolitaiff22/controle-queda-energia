/* SITE DE TESTE do BI (am-energia-teste.vercel.app).
   Só age fora do endereço oficial (*.vercel.app ou localhost). Lá, o site NÃO fala com o banco de verdade:
   entra direto (sem login), com clientes FICTÍCIOS (teste/dados-ficticios.json), e o que for salvo fica só
   neste navegador ("Recomeçar teste" volta ao início). Google Drive, WhatsApp e Asaas também são simulados. */
(function(){
  var h = location.hostname;
  if (!/vercel\.app$/.test(h) && !/^(localhost|127\.0\.0\.1)$/.test(h)) return;
  window.QE_TESTE = true;
  var CHAVE = 'bi-teste:db:v4';
  var EU = { email: 'teste@teste.local' };
  var SESSAO = { access_token: 'teste', token_type: 'bearer', user: { id: 'teste', email: EU.email } };

  /* ---------- dados ---------- */
  function carregarBase(){
    var x = new XMLHttpRequest(); x.open('GET', 'teste/dados-ficticios.json?v=' + Date.now(), false); x.send();
    return JSON.parse(x.responseText);
  }
  var db;
  try { db = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch(e){ db = null; }
  if (!db || !db.clientes) db = carregarBase();
  ['clientes', 'prospectadores', 'config', 'equipe', 'conta_saldo'].forEach(function(t){ db[t] = db[t] || []; });
  var salvarT = 0;
  var pendente = false;
  function gravarJa(){ if (!pendente) return; pendente = false; clearTimeout(salvarT); try { localStorage.setItem(CHAVE, JSON.stringify(db)); } catch(e){} }
  function salvar(){ pendente = true; clearTimeout(salvarT); salvarT = setTimeout(gravarJa, 300); }
  window.addEventListener('pagehide', gravarJa); window.addEventListener('beforeunload', gravarJa);
  var CHAVE_T = { equipe: 'email' };
  var VIEW = { clientes_lista: 'clientes' };
  function tabela(t){ t = VIEW[t] || t; return db[t] || null; }
  function agora(){ return new Date().toISOString(); }
  function copia(o){ return o == null ? o : JSON.parse(JSON.stringify(o)); }

  /* ---------- tempo real (avisa a tela depois de salvar) ---------- */
  var ouvintes = {};
  function avisar(t, tipo, novo, velho){
    (ouvintes[t] || []).forEach(function(cb){ try { cb({ eventType: tipo, new: copia(novo), old: copia(velho) }); } catch(e){ console.error(e); } });
  }

  /* ---------- colunas ---------- */
  function valor(row, col){
    col = String(col).trim();
    var m = col.match(/^data->>?(\w+)$/); if (m) return row.data ? row.data[m[1]] : undefined;
    return row[col];
  }
  function projetar(row, sel){
    if (!sel || sel === '*' || !/:|->/.test(sel)) return copia(row);
    var o = {};
    sel.split(',').forEach(function(p){
      p = p.trim(); var a = p.split(':'), nomeC = a.length > 1 ? a[0] : p.replace(/^data->>?/, ''), col = a.length > 1 ? a[1] : p;
      o[nomeC] = copia(valor(row, col));
    });
    return o;
  }

  /* ---------- consultas (imita o supabase-js) ---------- */
  function Consulta(t){ this.t = t; this.filtros = []; this.op = 'select'; this.sel = '*'; this.ord = []; this.ini = 0; this.fim = null; this.um = null; this.carga = null; this.devolve = false; }
  var P = Consulta.prototype;
  P.select = function(s){ if (this.op === 'select') this.sel = s || '*'; else this.devolve = true; return this; };
  P.eq = function(c, v){ this.filtros.push(function(r){ return valor(r, c) == v; }); return this; };
  P.neq = function(c, v){ this.filtros.push(function(r){ return valor(r, c) != v; }); return this; };
  P.gt = function(c, v){ this.filtros.push(function(r){ return valor(r, c) > v; }); return this; };
  P.gte = function(c, v){ this.filtros.push(function(r){ return valor(r, c) >= v; }); return this; };
  P.lt = function(c, v){ this.filtros.push(function(r){ return valor(r, c) < v; }); return this; };
  P.lte = function(c, v){ this.filtros.push(function(r){ return valor(r, c) <= v; }); return this; };
  P.in = function(c, l){ l = l || []; this.filtros.push(function(r){ return l.indexOf(valor(r, c)) >= 0; }); return this; };
  P.is = function(c, v){ this.filtros.push(function(r){ return valor(r, c) == v; }); return this; };
  P.ilike = P.like = function(c, p){ var re = new RegExp('^' + String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i'); this.filtros.push(function(r){ return re.test(String(valor(r, c) || '')); }); return this; };
  P.not = P.or = P.filter = P.match = P.contains = P.textSearch = P.abortSignal = function(){ return this; };
  P.order = function(c, o){ this.ord.push([c, !(o && o.ascending === false)]); return this; };
  P.range = function(a, b){ this.ini = a; this.fim = b; return this; };
  P.limit = function(n){ this.fim = this.ini + n - 1; return this; };
  P.maybeSingle = function(){ this.um = 'talvez'; return this; };
  P.single = function(){ this.um = 'um'; return this; };
  P.insert = function(o){ this.op = 'insert'; this.carga = o; return this; };
  P.upsert = function(o){ this.op = 'upsert'; this.carga = o; return this; };
  P.update = function(o){ this.op = 'update'; this.carga = o; return this; };
  P.delete = function(){ this.op = 'delete'; return this; };
  P.then = function(ok, erro){ var self = this; return new Promise(function(res){ setTimeout(function(){ res(self.rodar()); }, 40); }).then(ok, erro); };
  P.catch = function(f){ return this.then(null, f); };
  P.finally = function(f){ return this.then(function(v){ f(); return v; }, function(e){ f(); throw e; }); };
  P.rodar = function(){
    var t = VIEW[this.t] || this.t, lista = tabela(this.t), k = CHAVE_T[t] || 'id', self = this;
    if (!lista) return { data: this.um ? null : [], error: null };
    var achados = lista.filter(function(r){ return self.filtros.every(function(f){ return f(r); }); });
    if (this.op === 'select'){
      this.ord.forEach(function(o){ achados.sort(function(a, b){ var x = valor(a, o[0]), y = valor(b, o[0]); return (x > y ? 1 : x < y ? -1 : 0) * (o[1] ? 1 : -1); }); });
      if (this.fim != null) achados = achados.slice(this.ini, this.fim + 1);
      var dados = achados.map(function(r){ return projetar(r, self.sel); });
      if (this.um) return { data: dados[0] || null, error: null };
      return { data: dados, error: null };
    }
    var mexidos = [];
    if (this.op === 'insert' || this.op === 'upsert'){
      [].concat(this.carga || []).forEach(function(o){
        var atual = lista.filter(function(r){ return r[k] === o[k]; })[0];
        if (atual){ Object.assign(atual, copia(o), { atualizado_em: agora() }); mexidos.push(atual); avisar(t, 'UPDATE', atual); }
        else { var n = Object.assign({ criado_em: agora(), atualizado_em: agora() }, copia(o)); if (n[k] == null) n[k] = 'w' + Date.now().toString(36); lista.push(n); mexidos.push(n); avisar(t, 'INSERT', n); }
      });
    } else if (this.op === 'update'){
      achados.forEach(function(r){ Object.assign(r, copia(self.carga), { atualizado_em: agora() }); mexidos.push(r); avisar(t, 'UPDATE', r); });
    } else if (this.op === 'delete'){
      achados.forEach(function(r){ lista.splice(lista.indexOf(r), 1); mexidos.push(r); avisar(t, 'DELETE', null, { id: r.id, email: r.email }); });
    }
    salvar();
    var volta = mexidos.map(function(r){ return copia(r); });
    return { data: this.um ? (volta[0] || null) : volta, error: null };
  };

  /* ---------- funções do banco (rpc) ---------- */
  function rpc(nome, a){
    a = a || {};
    if (nome === 'minha_funcao') return 'admin';
    if (nome === 'atualizar_doc'){
      var lista = tabela(a.p_tabela) || [], r = lista.filter(function(x){ return x.id === a.p_id; })[0];
      if (!r) throw { message: 'registro não encontrado' };
      r.data = Object.assign({}, r.data, copia(a.p_campos)); r.atualizado_em = agora(); salvar(); avisar(a.p_tabela, 'UPDATE', r); return null;
    }
    if (nome === 'protocolo_registrar'){
      var d = String(a.p_processo || '').replace(/\D/g, '');
      if (d.length !== 20) return { erro: 'Número do processo precisa ter 20 dígitos (padrão CNJ).' };
      var fmt = d.slice(0, 7) + '-' + d.slice(7, 9) + '.' + d.slice(9, 13) + '.' + d.slice(13, 14) + '.' + d.slice(14, 16) + '.' + d.slice(16);
      var c = db.clientes.filter(function(x){ return x.id === a.p_cliente; })[0]; if (!c) return { erro: 'Cliente não encontrado.' };
      c.data = Object.assign({}, c.data, { processo: fmt, protocolo: a.p_protocolo || agora().slice(0, 10) }); c.atualizado_em = agora(); salvar(); avisar('clientes', 'UPDATE', c);
      return { ok: true, processo: fmt };
    }
    if (nome === 'cliente_reservar'){
      var rc = db.clientes.filter(function(x){ return x.id === a.p_id; })[0], em = rc && rc.data[a.p_campo];
      if (!rc || (em && Date.now() - Date.parse(em) < a.p_minutos * 60e3)) return false;
      rc.data[a.p_campo] = agora(); salvar(); return true;
    }
    if (nome === 'campo_login_status') return (db.logins || {})[a.p_prosp] || null;
    if (nome === 'campo_zerar_senha'){
      var cod = String(100000 + Math.floor(Math.random() * 900000)); db.logins = db.logins || {};
      db.logins[a.p_prosp] = { senhaPropria: false, codigo: cod, codigoExpira: new Date(Date.now() + 7 * 864e5).toISOString() }; salvar(); return cod;
    }
    if (nome === 'painel_token_envio') return 'teste-token';
    if (nome === 'campo_url_equipe') return 'https://teste.invalid/script';
    if (nome === 'campo_url_status') return true;
    if (nome === 'status_segredo') return [];
    if (nome === 'campo_link') return 'https://teste.invalid/campo';
    return null;
  }

  /* ---------- cliente falso ---------- */
  function cliente(){
    var authCbs = [];
    return {
      from: function(t){ return new Consulta(t); },
      rpc: function(nome, a){ return new Promise(function(res){ setTimeout(function(){ try { res({ data: rpc(nome, a), error: null }); } catch(e){ res({ data: null, error: { message: e.message || 'erro' } }); } }, 60); }); },
      channel: function(){
        var ch = { t: null, on: function(ev, f, cb){ ch.t = f && f.table; if (ch.t){ (ouvintes[ch.t] = ouvintes[ch.t] || []).push(cb); } return ch; },
          subscribe: function(cb){ setTimeout(function(){ cb && cb('SUBSCRIBED'); }, 50); return ch; }, unsubscribe: function(){ return Promise.resolve('ok'); } };
        return ch;
      },
      removeChannel: function(){ return Promise.resolve('ok'); },
      functions: { invoke: function(){ return Promise.resolve({ data: { ok: true, teste: true, conexoes: [] }, error: null }); } },
      storage: { from: function(){ return { upload: function(){ return Promise.resolve({ data: {}, error: null }); }, getPublicUrl: function(){ return { data: { publicUrl: '' } }; } }; } },
      auth: {
        getSession: function(){ return Promise.resolve({ data: { session: SESSAO }, error: null }); },
        getUser: function(){ return Promise.resolve({ data: { user: SESSAO.user }, error: null }); },
        onAuthStateChange: function(cb){ authCbs.push(cb); setTimeout(function(){ cb('INITIAL_SESSION', /[?&]login=1/.test(location.search) ? null : SESSAO); }, 0); return { data: { subscription: { unsubscribe: function(){} } } }; },
        signOut: function(){ return Promise.resolve({ error: null }); },
        signInWithPassword: function(){ return Promise.resolve({ data: { session: SESSAO }, error: null }); },
        signUp: function(){ return Promise.resolve({ data: { session: SESSAO }, error: null }); },
        resetPasswordForEmail: function(){ return Promise.resolve({ data: {}, error: null }); },
        updateUser: function(){ return Promise.resolve({ data: {}, error: null }); }
      }
    };
  }
  function instalar(){ if (window.supabase) window.supabase.createClient = function(){ return cliente(); }; }
  instalar();
  window.QE_CONFIG = window.QE_CONFIG || { url: 'https://teste.invalid', key: 'teste' };

  /* ---------- Google Drive, script do escritório e outros serviços: simulados ---------- */
  var f0 = window.fetch;
  // PDF mínimo de uma página para o pacote de documentos simulado
  function pdfTeste(nome){
    var txt = 'BT /F1 18 Tf 60 760 Td (DOCUMENTO DE TESTE) Tj 0 -30 Td (' + nome.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '') + ') Tj ET', pdf = '%PDF-1.4\n', pos = [];
    ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', '<</Length ' + txt.length + '>>\nstream\n' + txt + '\nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'].forEach(function(o, i){ pos.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var x = pdf.length; pdf += 'xref\n0 6\n0000000000 65535 f \n' + pos.map(function(p){ return ('0000000000' + p).slice(-10) + ' 00000 n \n'; }).join('') + 'trailer<</Size 6/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF';
    return btoa(pdf);
  }
  var trouxe = {};   // simula a pasta que recebeu o RG e o CPF
  db.clientes.forEach(function(x){ if (x.data && x.data.pastaId === 'teste-pasta') x.data.pastaId = 'teste-pasta-' + x.id; });
  window.fetch = function(url, op){
    var u = String(url && url.url || url), mesmo = u.charAt(0) === '/' || u.indexOf(location.origin) === 0 || !/^https?:/i.test(u);
    if (mesmo) return f0.apply(this, arguments);
    var corpo = {}; try { corpo = JSON.parse((op && op.body) || '{}'); } catch(e){}
    var resp = { ok: true, teste: true, id: 'teste-pasta', url: 'https://drive.google.com/', achou: true, dados: {}, arquivos: [], docs: [], pastaDocs: [], faltaDocs: [] };
    if (corpo.acao === 'peticao') resp.url = 'https://drive.google.com/';
    if (corpo.acao === 'pacote') resp.arquivos = ['PETIÇÃO INICIAL.pdf', 'PROCURAÇÃO.pdf', 'DOCUMENTOS PESSOAIS.pdf'].map(function(n){ return { nome: n, tipo: /^DOC/.test(n) ? 'documentos' : /^PROC/.test(n) ? 'procuracao' : 'peticao', base64: pdfTeste(n) }; });
    if (corpo.acao === 'arquivo' && /^RG E CPF/.test(corpo.nome || '')) trouxe[corpo.completar] = 1;
    // metade das pastas tem RG e CPF; a outra metade não (para ver os dois casos)
    if (corpo.acao === 'conferirDocs' && corpo.pastaId){ var nova = db.clientes.filter(function(x){ return (x.data || {}).pastaId === corpo.pastaId; })[0], ok = !nova || trouxe[nova.id] || String(nova.id).split('').reduce(function(a, c){ return a + c.charCodeAt(0); }, 0) % 2 === 0; if (ok && nova && (nova.data.campoDocs || []).concat(nova.data.pastaDocs || []).indexOf('luz') < 0 && !nova.data.docsCompletos) ok = false; resp.tem = Object.assign({}, resp.tem, { rg: ok, cpf: ok }); }
    // "fechar" (novo cliente ou renovação): cria o cliente no banco falso, como faz o campo_cadastrar do banco de verdade
    if (corpo.acao === 'fechar' && corpo.envio){
      var cid = 'campo-' + corpo.envio, ja = db.clientes.filter(function(x){ return x.id === cid; })[0];
      if (!ja){
        var dg = String(corpo.cpf || '').replace(/\D/g, ''), ant = dg.length === 11 ? db.clientes.filter(function(x){ return String((x.data || {}).cpf || '').replace(/\D/g, '') === dg && String((x.data || {}).processo || '').trim() && !(x.data || {}).descartado; })
          .sort(function(a, b){ return String(b.data.protocolo || '').localeCompare(String(a.data.protocolo || '')); })[0] : null;
        var nomeP = String(corpo.cliente || '').toLowerCase().replace(/(^|\s)(\S)/g, function(m, a, b){ return a + b.toUpperCase(); }).replace(/ (Da|De|Do|Das|Dos|E) /g, function(m){ return m.toLowerCase(); });
        var falta = (corpo.faltam || []).filter(function(k){ return !ant || k === 'luz'; });
        var novo = { id: cid, data: { nome: nomeP, cpf: corpo.cpf || '', contato: corpo.contato || '', endereco: corpo.endereco || '', pastaId: 'teste-pasta', pastaUrl: 'https://drive.google.com/',
          campoDocs: corpo.docs || [], faltaDocs: falta.length ? falta : undefined, responsavelId: '', origem: 'campo', conferirDados: true, renovacao: ant ? true : undefined, acaoAnteriorId: ant ? ant.id : undefined,
          criadoEm: agora(), atualizadoEm: agora() }, atualizado_em: agora() };
        db.clientes.push(novo); salvar(); avisar('clientes', 'INSERT', novo);
      }
      resp.id = cid;
    }
    return new Promise(function(res){ setTimeout(function(){ res(new Response(JSON.stringify(resp), { status: 200, headers: { 'Content-Type': 'application/json' } })); }, 400); });
  };

  /* ---------- faixa "SITE DE TESTE" ---------- */
  function faixa(){
    document.title = 'TESTE · ' + document.title.replace(/^TESTE · /, '');
    var f = document.createElement('div'); f.id = 'faixa-teste';
    f.innerHTML = '<span>' + (innerWidth < 700 ? 'TESTE' : 'SITE DE TESTE · clientes fictícios · nada daqui vai para o sistema oficial') + '</span>';
    f.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:10px;padding:5px 6px 5px 14px;border-radius:999px;background:#d97706;color:#fff;font:600 12px/1.3 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:94vw;width:max-content;box-sizing:border-box';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Recomeçar teste';
    b.style.cssText = 'border:0;border-radius:999px;padding:4px 10px;background:rgba(255,255,255,.22);color:#fff;font:600 12px system-ui,sans-serif;white-space:nowrap;cursor:pointer';
    b.title = 'Apaga o que foi feito no teste e volta aos clientes fictícios do início';
    b.onclick = function(){ try { localStorage.removeItem(CHAVE); } catch(e){} location.reload(); };
    f.appendChild(b); document.body.appendChild(f);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', faixa); else faixa();
})();
