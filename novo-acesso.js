/* Entrada do sistema: e-mail e senha, primeiro acesso, esqueci a senha e senha nova.
   NovoAcesso.entrar(SB) só devolve { email, nome } de quem está ativo na tabela equipe. */
window.NovoAcesso = (function(){
  'use strict';
  const TXT = {
    entrar: ['Entre com o e-mail e a senha cadastrados.', 'Entrar'],
    primeiro: ['Use o e-mail que o escritório cadastrou para você e crie sua senha, com pelo menos 8 caracteres.', 'Criar senha'],
    esqueci: ['Informe seu e-mail. O link para criar uma senha nova chega nele.', 'Enviar link'],
    nova: ['Crie sua senha nova, com pelo menos 8 caracteres.', 'Salvar senha'],
    bloqueado: ['', '']
  };
  function erro(e){
    const m = (e && e.message) || '';
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
    if (/already (been )?registered/i.test(m)) return 'Este e-mail já tem senha. Use Entrar ou Esqueci a senha.';
    if (/password should be|weak/i.test(m)) return 'A senha é fraca. Misture letras e números.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Aguarde alguns minutos.';
    return 'Não consegui concluir agora. Confira a internet e tente de novo.';
  }
  function sair(SB){ return SB.auth.signOut().finally(() => location.replace(location.pathname)); }
  function entrar(SB){
    return new Promise(pronto => {
      const cx = document.createElement('div'); cx.className = 'acesso'; cx.hidden = true;
      cx.innerHTML = '<form novalidate><div class="logo" role="img" aria-label="Rodrigues Litaiff Advogados"></div><h1>AM Energia</h1><p class="intro"></p>' +
        '<label class="cp c6" data-c="email"><span>E-mail</span><input name="email" type="email" autocomplete="username" inputmode="email"></label>' +
        '<label class="cp c6" data-c="senha"><span>Senha</span><input name="senha" type="password"></label>' +
        '<label class="cp c6" data-c="senha2"><span>Repita a senha</span><input name="senha2" type="password" autocomplete="new-password"></label>' +
        '<label class="ck" data-c="ver"><input type="checkbox" name="ver">Mostrar senha</label>' +
        '<p class="recado" role="alert"></p><button class="btn pri" type="submit"></button>' +
        '<div class="lks"><button type="button" class="lk" data-m="entrar">Voltar para entrar</button><button type="button" class="lk" data-m="primeiro">Primeiro acesso</button><button type="button" class="lk" data-m="esqueci">Esqueci a senha</button><button type="button" class="lk" data-sair>Sair</button></div></form>';
      document.body.appendChild(cx);
      const f = cx.querySelector('form'), el = f.elements, go = f.querySelector('[type=submit]'), rec = f.querySelector('.recado');
      let modo = 'entrar', recuperando = false, dentro = false, vendo = false;
      const recado = (t, ok) => { rec.textContent = t || ''; rec.classList.toggle('ok', !!ok); };
      function mostrar(m, txt){
        modo = m; cx.hidden = false; document.body.classList.add('fora'); recado('');
        f.querySelector('.intro').textContent = txt || TXT[m][0]; go.textContent = TXT[m][1]; go.hidden = m === 'bloqueado'; go.disabled = false;
        const tem = { email: m !== 'nova', senha: m !== 'esqueci', senha2: m === 'primeiro' || m === 'nova', ver: m !== 'esqueci' };
        f.querySelectorAll('[data-c]').forEach(x => { x.hidden = m === 'bloqueado' || !tem[x.dataset.c]; });
        el.senha.autocomplete = m === 'entrar' ? 'current-password' : 'new-password';
        f.querySelectorAll('[data-m]').forEach(b => { b.hidden = m === 'bloqueado' || m === 'nova' || b.dataset.m === m; });
        f.querySelector('[data-sair]').hidden = m !== 'bloqueado';
      }
      async function verificar(s){
        if (dentro || vendo) return; vendo = true;
        try {
          const email = (s.user.email || '').toLowerCase(), [fn, eq] = await Promise.all([SB.rpc('minha_funcao'), SB.from('equipe').select('*').eq('email', email).maybeSingle()]);
          if (fn.error){ mostrar('entrar'); return recado('Não consegui verificar seu acesso agora. Tente de novo.'); }
          if (!fn.data) return mostrar('bloqueado', 'O e-mail ' + email + ' ainda não tem acesso. Peça a alguém do escritório para cadastrar você em Configurações, Equipe.');
          dentro = true; cx.remove(); document.body.classList.remove('fora'); pronto({ email, nome: (eq.data && eq.data.nome) || email });
        } finally { vendo = false; }
      }
      f.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) mostrar(b.dataset.m); if (e.target.closest('[data-sair]')) sair(SB); });
      el.ver.addEventListener('change', () => { el.senha.type = el.senha2.type = el.ver.checked ? 'text' : 'password'; });
      f.addEventListener('submit', async e => {
        e.preventDefault(); if (go.disabled) return;
        const email = el.email.value.trim().toLowerCase(), senha = el.senha.value, cria = modo === 'primeiro' || modo === 'nova';
        const ruim = (m, c) => { recado(m); el[c].focus(); };
        if (modo !== 'nova' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ruim('Informe um e-mail válido.', 'email');
        if (cria && senha.length < 8) return ruim('A senha precisa ter pelo menos 8 caracteres.', 'senha');
        if (cria && senha !== el.senha2.value) return ruim('As duas senhas não são iguais.', 'senha2');
        if (modo === 'entrar' && !senha) return ruim('Informe a senha.', 'senha');
        go.disabled = true; recado('Aguarde…', true);
        const volta = location.origin + location.pathname;
        try {
          if (modo === 'entrar'){
            const q = await SB.auth.signInWithPassword({ email, password: senha }); if (q.error) throw q.error;
            await verificar(q.data.session);
          } else if (modo === 'primeiro'){
            const q = await SB.auth.signUp({ email, password: senha, options: { emailRedirectTo: volta } }); if (q.error) throw q.error;
            if (q.data.session) await verificar(q.data.session); else { mostrar('entrar'); recado('Enviamos um link para ' + email + '. Clique nele e depois entre com a sua senha.', true); }
          } else if (modo === 'esqueci'){
            const q = await SB.auth.resetPasswordForEmail(email, { redirectTo: volta }); if (q.error) throw q.error;
            recado('Se este e-mail estiver cadastrado, o link chega em alguns minutos. Confira também o spam.', true);
          } else {
            const q = await SB.auth.updateUser({ password: senha }); if (q.error) throw q.error;
            recuperando = false; history.replaceState(null, '', location.pathname);
            const s = await SB.auth.getSession(); if (s.data.session) await verificar(s.data.session);
          }
        } catch(x){ recado(erro(x)); }
        go.disabled = false;
      });
      // setTimeout: o supabase-js trava se outra chamada for feita dentro do próprio aviso
      SB.auth.onAuthStateChange((ev, s) => {
        if (dentro && ev === 'SIGNED_OUT') return location.replace(location.pathname);
        if (ev === 'PASSWORD_RECOVERY'){ recuperando = true; return setTimeout(() => mostrar('nova'), 0); }
        if (s && (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN')) setTimeout(() => { if (!recuperando) verificar(s); }, 0);
        else if (!s && ev === 'INITIAL_SESSION') mostrar('entrar');
      });
    });
  }
  return { entrar, sair };
})();
