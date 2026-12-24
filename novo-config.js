/* CONFIGURAÇÕES em abas: logins da equipe, prospectadores (com acesso ao aplicativo e indicações) e mensagens.
   Recebe do novo.js as peças da tela (janela, cp, val…) e devolve os botões (data-ac) desta parte. */
window.NovoConfig = function(K){
  'use strict';
  const { E, SB, esc, dig, mCpf, mTel, foneD, cpfOk, br, hoje, agora, plural, chip, janela, falha, cp, val, confirmar, toast, salvar, proc, pago, porNome } = K;
  const base = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const ABAS = [['equipe', 'Logins da equipe'], ['prosp', 'Prospectadores'], ['msg', 'Mensagens']];
  const abas = k => '<div class="meses abas" role="group" aria-label="Partes das configurações">' + ABAS.map(a => '<button type="button" data-ac="' + (a[0] === 'msg' ? 'cfgMsg' : a[0] === 'prosp' ? 'cfgProsp' : 'cfgEquipe') + '" aria-pressed="' + (a[0] === k) + '">' + a[1] + '</button>').join('') + '</div>';
  const quem = '<span class="quem" data-quem></span><button type="button" class="btn" data-ac="sair">Sair</button>';
  const tela = o => { const f = janela(Object.assign({ t: 'Configurações', g: 1, extra: quem }, o)); f.querySelector('[data-quem]').textContent = 'Você entrou como ' + (E.nome || E.eu); return f; };
  const wa = (tel, t) => { if (window.QE_TESTE) return toast('No site de teste o WhatsApp não abre.'); window.open('https://wa.me/' + (foneD(tel).length >= 10 ? '55' + foneD(tel) : '') + '?text=' + encodeURIComponent(t), '_blank', 'noopener'); };
  const copiar = async (t, m) => { try { await navigator.clipboard.writeText(t); toast(m); } catch(e){ toast('Não consegui copiar.'); } };
  const lista = (l, vazio) => l.length ? '<div class="lista alta">' + l.join('') + '</div>' : '<p style="margin:0">' + vazio + '</p>';
  const pr = id => E.prosp.filter(p => p.id === id)[0];

  /* ===== logins da equipe ===== */
  async function equipe(){
    const q = await SB.from('equipe').select('*').order('nome'); if (q.error) throw new Error('Não consegui carregar a equipe. Tente de novo.');
    E.equipe = q.data;
    tela({ c: abas('equipe') + '<div class="cks"><p class="dica" style="flex:1 1 20rem">Só quem está ativo nesta lista entra no sistema. Todos têm acesso total.</p><button type="button" class="btn pri" data-ac="eqNovo">+ Novo login</button></div>' +
      lista(q.data.slice().sort(porNome).map(u => '<div><div class="nm">' + esc(u.nome) + (u.email === E.eu ? ' ' + chip('Você') : '') + '<small>' + esc(u.email) + '</small></div>' + chip(u.ativo ? 'Ativo' : 'Bloqueado', u.ativo ? 'g' : 'r') +
        '<button type="button" class="btn" data-ac="eqConvite" data-v="' + esc(u.email) + '">Como entrar</button><button type="button" class="btn" data-ac="eqEditar" data-v="' + esc(u.email) + '">Editar</button></div>'), 'Ninguém cadastrado.') });
  }
  function login(u){
    const eu = u && u.email === E.eu;
    janela({ t: u ? 'Editar login' : 'Novo login', s: u ? u.email : 'A própria pessoa cria a senha dela no primeiro acesso', ok: 'Salvar', extra: u && !eu ? '<button type="button" class="lk r" data-ac="eqExcluir" data-v="' + esc(u.email) + '">Excluir</button>' : '',
      c: '<div class="cps">' + cp('Nome', 'nome', u && u.nome, { w: 'c6' }) + (u ? '' : cp('E-mail', 'email', '', { w: 'c6', tipo: 'email', d: 'É com este e-mail que a pessoa entra no sistema.' })) + '</div>' + (u && !eu ? '<label class="ck"><input type="checkbox" name="ativo"' + (u.ativo ? ' checked' : '') + '>Pode entrar no sistema</label>' : ''),
      fn: async f => {
        const nome = val(f, 'nome'); if (!nome) falha('Informe o nome.', 'nome');
        if (u){
          const q = await SB.from('equipe').update({ nome, ativo: eu ? true : f.elements.ativo.checked }).eq('email', u.email).select(); if (q.error || !q.data.length) falha('Não foi possível salvar. Tente de novo.');
          if (eu) E.nome = nome; toast('Login salvo · ' + nome); await equipe(); return false;
        }
        const email = val(f, 'email').toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) falha('Informe um e-mail válido.', 'email');
        if ((E.equipe || []).some(x => x.email === email)) falha('Este e-mail já está na equipe.', 'email');
        const q = await SB.from('equipe').insert({ email, nome, funcao: 'admin', ativo: true }); if (q.error) falha(q.error.code === '23505' ? 'Este e-mail já está na equipe.' : 'Não foi possível salvar. Tente de novo.', 'email');
        E.equipe.push({ email, nome, ativo: true }); convite(email); return false;
      } });
  }
  const textoEntrar = u => 'Olá, ' + String(u.nome).split(' ')[0] + '! Seu acesso ao sistema AM Energia está liberado.\n\n1. Abra ' + base() + '\n2. Clique em "Primeiro acesso"\n3. Use o e-mail ' + u.email + ' e crie a sua senha\n\nSe já criou a senha, é só entrar. Se esqueceu, clique em "Esqueci a senha".';
  function convite(email){
    const u = E.equipe.filter(x => x.email === email)[0];
    janela({ t: 'Como entrar', s: u.nome + ' · ' + u.email, c: '<p class="dica">Envie esta mensagem para a pessoa.</p><p class="msg">' + esc(textoEntrar(u)) + '</p>', extra: '<button type="button" class="btn" data-ac="cfgEquipe">Voltar</button><button type="button" class="btn" data-ac="eqCopiar" data-v="' + esc(email) + '">Copiar</button><button type="button" class="btn pri" data-ac="eqWa" data-v="' + esc(email) + '">Abrir WhatsApp</button>' });
  }

  /* ===== prospectadores e aplicativo ===== */
  const inds = p => E.rows.filter(r => !r.descartado && r.responsavelId === p.id && proc(r));
  const aberto = r => (r.indicacaoPagaEm ? 0 : 1) + (pago(r) && !r.indicacao2PagaEm ? 1 : 0);
  const abertas = p => inds(p).reduce((s, r) => s + aberto(r), 0);
  function prosps(){
    tela({ c: abas('prosp') + '<div class="cks"><p class="dica" style="flex:1 1 20rem">Quem traz os clientes. Cada um entra no aplicativo com o CPF.</p><button type="button" class="btn pri" data-ac="prNovo">+ Novo prospectador</button></div>' +
      lista(E.prosp.slice().sort(porNome).map(p => { const n = E.rows.filter(r => !r.descartado && r.responsavelId === p.id).length, a = abertas(p), v = '" data-v="' + esc(p.id) + '">';
        return '<div><div class="nm">' + esc(p.nome) + (p.gestor ? ' ' + chip('Gestor', 'b') : '') + '<small>' + esc([p.telefone, p.regiao, plural(n, 'cliente', 'clientes')].filter(Boolean).join(' · ')) + '</small></div>' + (p.cpf ? '' : chip('Sem CPF', 'a')) +
          '<button type="button" class="btn" data-ac="prApp' + v + 'Aplicativo</button><button type="button" class="btn" data-ac="prInd' + v + 'Indicações' + (a ? ' (' + a + ')' : '') + '</button><button type="button" class="btn" data-ac="prEditar' + v + 'Editar</button></div>'; }), 'Nenhum prospectador.') });
  }
  function prosp(p){
    janela({ t: p ? 'Editar prospectador' : 'Novo prospectador', s: p && p.nome, ok: 'Salvar', extra: p ? '<button type="button" class="lk r" data-ac="prExcluir" data-v="' + esc(p.id) + '">Excluir</button>' : '',
      c: '<div class="cps">' + cp('Nome', 'nome', p && p.nome, { w: 'c6' }) + cp('CPF', 'cpf', p && p.cpf, { m: 'cpf', d: 'É o usuário dele no aplicativo.' }) + cp('Telefone', 'tel', p && mTel(p.telefone), { m: 'tel', ph: '(97) 90000-0000' }) + cp('Região', 'reg', p && p.regiao, { w: 'c6' }) + '</div><label class="ck"><input type="checkbox" name="gestor"' + (p && p.gestor ? ' checked' : '') + '>É gestor (no aplicativo, vê e cadastra pelos outros)</label>',
      fn: async f => {
        const c = { nome: val(f, 'nome'), cpf: mCpf(val(f, 'cpf')), telefone: val(f, 'tel') ? '+55 ' + mTel(val(f, 'tel')) : '', regiao: val(f, 'reg'), gestor: f.elements.gestor.checked, atualizadoEm: agora() };
        if (!c.nome) falha('Informe o nome.', 'nome'); if (c.cpf && !cpfOk(c.cpf)) falha('Este CPF não existe. Confira os números.', 'cpf'); if (c.telefone && foneD(c.telefone).length < 10) falha('O telefone está incompleto. Use DDD e número.', 'tel');
        if (c.cpf && E.prosp.some(x => (!p || x.id !== p.id) && dig(x.cpf) === dig(c.cpf))) falha('Este CPF já é de outro prospectador.', 'cpf');
        let q, id = p && p.id;
        if (p) q = await SB.rpc('atualizar_doc', { p_tabela: 'prospectadores', p_id: id, p_campos: c });
        else { id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); Object.assign(c, { ativo: true, criadoEm: agora(), palavrasEndereco: [] }); q = await SB.from('prospectadores').insert({ id, data: c }); }
        if (q.error) falha('Não foi possível salvar. Tente de novo.');
        if (p) Object.assign(p, c); else E.prosp.push(Object.assign({ id }, c));
        toast('Prospectador salvo · ' + c.nome); prosps(); return false;
      } });
  }
  // aplicativo: código de primeiro acesso (vale 7 dias) enquanto a pessoa não cria a senha
  const APK = () => base() + 'app/download/rl-advogados.apk';
  const msgApp = (p, c) => 'Olá, ' + String(p.nome).split(' ')[0] + '! Este é o aplicativo para cadastrar os clientes. Funciona mesmo sem internet.\n\n1. Baixe e instale: ' + APK() + '\n2. Abra o aplicativo RL Advogados e entre com o seu CPF' + (c ? ' e, no lugar da senha, o código ' + c + '\n3. Crie a sua senha de 6 números' : ' e a sua senha');
  async function app(p){
    const q = await SB.rpc('campo_login_status', { p_prosp: p.id }); if (q.error) throw new Error('Não consegui ver o acesso agora. Tente de novo.');
    const d = q.data || {}, cod = d.senhaPropria ? '' : d.codigo || '', v = ' data-v="' + esc(p.id) + '"';
    const sit = !p.cpf ? 'Cadastre o CPF em Editar para esta pessoa poder entrar no aplicativo.' : d.senhaPropria ? (d.bloqueado ? 'Bloqueado por 15 minutos porque errou a senha.' : 'A senha já foi criada.') : cod ? 'Código do primeiro acesso' + (d.codigoExpira ? ', vale até ' + br(d.codigoExpira) : '') : 'Ainda sem código de primeiro acesso.';
    const f = janela({ t: 'Acesso ao aplicativo', s: p.nome, c: '<p style="margin:0">' + esc(sit) + '</p>' + (cod ? '<div class="codigo">' + esc(cod) + '</div>' : '') + (p.cpf && (cod || d.senhaPropria) ? '<p class="msg">' + esc(msgApp(p, cod)) + '</p>' : ''),
      extra: '<button type="button" class="btn" data-ac="cfgProsp">Voltar</button>' + (p.cpf ? '<button type="button" class="btn" data-ac="prCodigo"' + v + ' data-tem="' + (d.senhaPropria ? 1 : '') + '">' + (d.senhaPropria ? 'Zerar senha' : 'Gerar código') + '</button>' + (cod || d.senhaPropria ? '<button type="button" class="btn pri" data-wa>Enviar no WhatsApp</button>' : '') : '') });
    const b = f.querySelector('[data-wa]'); if (b) b.addEventListener('click', () => wa(p.telefone, msgApp(p, cod)));
  }

  /* indicações: 1ª parte no protocolo, 2ª quando o cliente recebe */
  function indicacoes(p, ver){
    const l = inds(p).filter(r => ver === 'pagas' ? !aberto(r) : aberto(r)).sort((a, b) => String(b.protocolo || '').localeCompare(String(a.protocolo || ''))), n = abertas(p);
    const ck = (r, k, t, em, ok) => '<label class="pg"><input type="checkbox" data-k="' + k + '" data-r="' + esc(r.id) + '"' + (em ? ' checked' : '') + (ok || em ? '' : ' disabled') + '>' + t + (em ? ' ' + esc(br(em)) : '') + '</label>';
    const f = janela({ g: 1, t: 'Indicações de ' + p.nome, s: n ? plural(n, 'parte a pagar', 'partes a pagar') : 'Nada a pagar', extra: '<button type="button" class="btn" data-ac="cfgProsp">Voltar</button>' + (n ? '<button type="button" class="btn" data-ac="indTodas" data-v="' + esc(p.id) + '">Marcar todas como pagas</button>' : ''),
      c: '<div class="meses abas">' + [['', 'A pagar'], ['pagas', 'Pagas']].map(a => '<button type="button" data-ac="prInd" data-v="' + esc(p.id) + '" data-ver="' + a[0] + '" aria-pressed="' + ((ver || '') === a[0]) + '">' + a[1] + '</button>').join('') + '</div>' +
        lista(l.map(r => '<div><div class="nm">' + esc(r.nome) + '<small>' + esc(proc(r)) + (r.protocolo ? ' · protocolado em ' + br(r.protocolo) : '') + '</small></div>' + ck(r, 'indicacaoPagaEm', 'No protocolo', r.indicacaoPagaEm, true) + ck(r, 'indicacao2PagaEm', 'Quando recebeu', r.indicacao2PagaEm, pago(r)) + '</div>'), ver === 'pagas' ? 'Nenhuma indicação paga por completo.' : 'Nada a pagar.') });
    f.addEventListener('change', async e => { const c = e.target.closest('[data-k]'); if (!c) return; c.disabled = true; try { await salvar(E.rows.filter(r => r.id === c.dataset.r)[0], { [c.dataset.k]: c.checked ? hoje() : '' }, 'Indicação ' + (c.checked ? 'paga' : 'desmarcada') + '.'); } catch(x){ c.checked = !c.checked; f.querySelector('.erro').textContent = x.message; } c.disabled = false; });
  }

  /* ===== mensagens ===== */
  function mensagens(){
    tela({ ok: 'Salvar mensagens', extra: '<button type="button" class="btn" data-ac="descartados">Cadastros descartados</button>' + quem, c: abas('msg') + '<div class="cps"><label class="cp"><span>Aviso da audiência</span><textarea name="wa" style="min-height:14rem">' + esc(E.cfg.waAviso || K.WA) + '</textarea><small>{nome} é o primeiro nome. {audiencia} é o dia e a hora, 30 minutos antes.</small></label><label class="cp"><span>Cobrança de documento</span><textarea name="cobra" style="min-height:14rem">' + esc(E.cfg.waCobra || K.COBRA) + '</textarea><small>{nome} é o primeiro nome. {documentos} é a lista do que falta.</small></label></div>',
      fn: async f => {
        const t = val(f, 'wa'), k = val(f, 'cobra');
        if (t.indexOf('{audiencia}') < 0) falha('A mensagem precisa ter {audiencia}, senão o cliente não recebe o dia e a hora.', 'wa'); if (k.indexOf('{documentos}') < 0) falha('A mensagem precisa ter {documentos}, senão o cliente não sabe o que falta.', 'cobra');
        const d = Object.assign({}, E.cfg, { waAviso: t, waCobra: k }), q = await SB.from('config').upsert({ id: 'novo_sistema', data: d }); if (q.error) falha('Não foi possível salvar.'); E.cfg = d; toast('Mensagens salvas.');
      } });
  }

  const usr = b => (E.equipe || []).filter(u => u.email === b.dataset.v)[0];
  return {
    config: equipe, cfgEquipe: equipe, cfgProsp: prosps, cfgMsg: mensagens, sair: () => window.NovoAcesso.sair(SB),
    eqNovo: () => login(null), eqEditar: (r, b) => login(usr(b)), eqConvite: (r, b) => convite(b.dataset.v), eqCopiar: (r, b) => copiar(textoEntrar(usr(b)), 'Mensagem copiada.'), eqWa: (r, b) => wa('', textoEntrar(usr(b))),
    eqExcluir: async (r, b) => {
      const u = usr(b); if (await confirmar('Excluir login', '<b>' + esc(u.nome) + '</b> (' + esc(u.email) + ') deixa de entrar no sistema. O que a pessoa já fez continua gravado.', 'Excluir')){ const q = await SB.from('equipe').delete().eq('email', u.email).select(); toast(q.error || !q.data.length ? 'Não foi possível excluir.' : 'Login excluído · ' + u.nome); }
      await equipe();
    },
    prNovo: () => prosp(null), prEditar: (r, b) => prosp(pr(b.dataset.v)), prApp: (r, b) => app(pr(b.dataset.v)), prInd: (r, b) => indicacoes(pr(b.dataset.v), b.dataset.ver),
    prCodigo: async (r, b) => {
      const p = pr(b.dataset.v); if (b.dataset.tem && !(await confirmar('Zerar senha', 'A senha atual de <b>' + esc(p.nome) + '</b> deixa de valer e o aplicativo dessa pessoa é desconectado. Ela entra de novo com o código.', 'Zerar senha'))) return app(p);
      const q = await SB.rpc('campo_zerar_senha', { p_prosp: p.id }); if (q.error) throw new Error('Não consegui gerar o código. Tente de novo.'); toast('Código novo gerado.'); await app(p);
    },
    prExcluir: async (r, b) => {
      const p = pr(b.dataset.v), n = E.rows.filter(x => x.responsavelId === p.id && !x.descartado).length;
      if (await confirmar('Excluir prospectador', '<b>' + esc(p.nome) + '</b> sai da lista e perde o acesso ao aplicativo.' + (n ? ' Os ' + n + ' clientes ficam sem prospectador.' : ''), 'Excluir')){ const q = await SB.from('prospectadores').delete().eq('id', p.id).select(); if (q.error || !q.data.length) toast('Não foi possível excluir.'); else { E.prosp = E.prosp.filter(x => x.id !== p.id); toast('Prospectador excluído · ' + p.nome); } }
      prosps();
    },
    indTodas: async (r, b) => {
      const p = pr(b.dataset.v), l = inds(p).filter(aberto), n = abertas(p);
      if (await confirmar('Marcar todas como pagas', 'Marca hoje como pagas as <b>' + n + '</b> partes em aberto de ' + esc(p.nome) + '.', 'Marcar ' + n)) await salvar(l, x => Object.assign({}, x.indicacaoPagaEm ? {} : { indicacaoPagaEm: hoje() }, pago(x) && !x.indicacao2PagaEm ? { indicacao2PagaEm: hoje() } : {}), plural(n, 'parte paga', 'partes pagas') + ' · ' + p.nome);
      indicacoes(p);
    }
  };
};
