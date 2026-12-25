/* Bairros e comunidades de Alvarães: a mesma lista para o sistema (index.html) e o aplicativo (campo.html).
   Para incluir um lugar novo, acrescente uma linha em LISTA: nome que fica gravado e, se precisar, como ele costuma ser escrito errado. */
(function(){
  'use strict';
  var LISTA = [
    ['Centro'], ['Santa Luzia', /^santa lu(zia|iza)$/], ['São Lázaro', /lazaro$/], ['Orcine Litaiff', /or[ci]*ne?i? .*l[ia]*t|^orcine/], ['São Francisco'], ['Nossa Senhora de Fátima', /fati(m)?a$|^nsf$/],
    ['Comunidade Marajaí', /^mara[jz]a( ?[ij1])?( trapi[xc][eh]e?)?$|^muranaja/], ['Comunidade São Sebastião do Curumitá', /sebastiao d[oe] curumit/], ['Comunidade Porto Nazaré', /^porto (de )?nazare/], ['Comunidade São Sebastião do Baú', /sebastiao d[oe] [bj]au/],
    ['Comunidade Laranjal'], ['Comunidade Nogueira'], ['Comunidade Castanheirinha'], ['Comunidade Perseverança', /perseveranca$/], ['Comunidade Ponta da Castanha'], ['Estrada Alvarães-Nogueira', /^(estrada|et) .*nogueira/],
    ['Comunidade Conceição do Furo'], ['Comunidade Coqui'], ['Comunidade Indígena Meria', /^(indigena )?meria$/], ['Comunidade Morada Nova'], ['Comunidade Nova Canaã'], ['Comunidade Santa Terezinha', /^santa terez(inh)?a$/], ['Comunidade Santo Amaro'], ['Comunidade São Francisco do Arraia', /^sao franci?s?co do ar?raia$/], ['Comunidade São Jorge']
  ];
  function norm(s){ return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  var LOCAL = /^(cm|com|comunidade|conjunto|aldeia|al|bairro|b|et)( (de|da|do))? /;
  function nu(s){ return norm(s).replace(/ zonas? rural$| z?zona rural$/, '').replace(LOCAL, '').trim(); }   // só o nome do lugar
  var ITENS = LISTA.map(function(x){ return { n: x[0], k: nu(x[0]), re: x[1] }; });
  // nome certo do lugar, mesmo escrito de outro jeito; '' quando não dá para ter certeza
  function achar(v){
    var a = norm(v).replace(/ z?zonas? rural$/, ''), k = nu(v), i; if (!k) return '';
    for (i = 0; i < ITENS.length; i++) if (ITENS[i].k === k || norm(ITENS[i].n) === a) return ITENS[i].n;
    for (i = 0; i < ITENS.length; i++) if (ITENS[i].re && (ITENS[i].re.test(k) || ITENS[i].re.test(a))) return ITENS[i].n;
    return '';
  }
  // bairro de um endereço antigo: às vezes a comunidade foi escrita no lugar da rua
  function doEndereco(log, bai){
    var b = achar(bai); if (b) return b;
    var ps = String(bai || '').split(/\s*,\s*|\s+[–-]\s+/); for (var i = 0; i < ps.length; i++) if ((b = achar(ps[i]))) return b;
    return (!nu(bai) || /rural$/.test(norm(bai))) && /^(cm|com|comunidade|conjunto|aldeia|estrada|et) /.test(norm(log)) ? achar(String(log).split(/\s+[–-]\s+/)[0]) : '';
  }
  function dist(a, b){
    var p = [], i, j, c; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++){ var d = p[0]; p[0] = i; for (j = 1; j <= b.length; j++){ c = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1)); d = c; } }
    return p[b.length];
  }
  // sugestões: começa com > palavra começa com > contém > parecido (erro de digitação)
  function buscar(v){
    var q = nu(v), certo = achar(v); if (!q) q = norm(v).replace(/^(cm|com(unidade)?|bairro)$/, '');
    if (!q || /^com(u(n(i(d(a(de?)?)?)?)?)?)?$/.test(q)) return ITENS.filter(function(x){ return !q || /^Com/.test(x.n); }).map(function(x){ return x.n; });
    var l = ITENS.map(function(x, i){
      var p = x.k.split(' '), nota = x.n === certo ? 0 : x.k.indexOf(q) === 0 ? 1 : (' ' + x.k).indexOf(' ' + q) >= 0 ? 2 : x.k.indexOf(q) >= 0 ? 3 : 9;
      if (nota === 9 && q.length > 3){ var d = Math.min.apply(null, [x.k.slice(0, q.length + 1), x.k.slice(0, q.length), x.k].concat(p, p.map(function(w){ return w.slice(0, q.length); })).map(function(w){ return dist(q, w); })); if (d <= Math.max(1, Math.round(q.length / 3))) nota = 4 + d; }
      return { n: x.n, t: nota, i: i };
    }).filter(function(x){ return x.t < 9; }).sort(function(a, b){ return a.t - b.t || a.i - b.i; });
    if (l[0] && l[0].t < 4) l = l.filter(function(x){ return x.t < 4; });   // os parecidos só entram quando nada bate
    return l.slice(0, 7).map(function(x){ return x.n; });
  }
  // liga a lista a um campo. depois() roda quando a pessoa escolhe. O que não está na lista só entra com o toque em "Usar"
  function ligar(el, depois){
    if (!el || el.dataset.bairros) return; el.dataset.bairros = '1';
    var c = document.createElement('div'), id = 'lb' + Math.random().toString(36).slice(2, 8), sel = -1, mexeu = false, eu = false;
    c.className = 'bairros'; c.id = id; c.hidden = true; c.setAttribute('role', 'listbox'); c.setAttribute('aria-label', 'Bairros e comunidades');
    (el.closest('label') || el).insertAdjacentElement('afterend', c);
    el.setAttribute('role', 'combobox'); el.setAttribute('aria-autocomplete', 'list'); el.setAttribute('aria-controls', id); el.setAttribute('aria-expanded', 'false');
    function por(v){ el.value = v; eu = true; el.dispatchEvent(new Event('input', { bubbles: true })); eu = false; }
    function fechar(){ c.hidden = true; sel = -1; el.setAttribute('aria-expanded', 'false'); el.removeAttribute('aria-activedescendant'); }
    function abrir(tudo){
      var v = el.value.trim(), certo = achar(v), l = buscar(tudo ? '' : v); c.textContent = ''; sel = -1;
      l.forEach(function(n){ item(n, n, n === certo ? 'certo' : ''); });
      // "Usar" só aparece quando o que foi escrito não é o começo de nenhum lugar da lista
      if (!tudo && v.length > 2 && !certo && !ITENS.some(function(x){ return x.k.indexOf(nu(v)) >= 0; })){ if (!l.length){ var p = document.createElement('p'); p.textContent = 'Este nome não está na lista.'; c.appendChild(p); } item('Usar “' + v + '” (fora da lista)', v, 'livre'); }
      c.hidden = false; el.setAttribute('aria-expanded', 'true');
    }
    function item(t, v, cl){ var b = document.createElement('div'); b.setAttribute('role', 'option'); b.id = id + '-' + c.children.length; b.className = cl; b.dataset.v = v; b.textContent = t; b.setAttribute('aria-selected', String(cl === 'certo')); c.appendChild(b); }
    function escolher(b){ el.dataset.livre = b.className === 'livre' ? b.dataset.v : ''; mexeu = false; por(b.dataset.v); fechar(); if (depois) depois(b.dataset.v, b.className === 'livre'); }
    function marcar(i){ var l = c.querySelectorAll('[role=option]'); if (!l.length) return; if (l[sel]) l[sel].removeAttribute('data-on'); sel = (i + l.length) % l.length; l[sel].setAttribute('data-on', ''); l[sel].scrollIntoView({ block: 'nearest' }); el.setAttribute('aria-activedescendant', l[sel].id); }
    el.addEventListener('focus', function(){ abrir(!el.value.trim() || !!achar(el.value)); setTimeout(function(){ if (!c.hidden) c.scrollIntoView({ block: 'nearest' }); }, 250); });
    el.addEventListener('click', function(){ if (c.hidden) abrir(!!achar(el.value)); });
    el.addEventListener('input', function(){ if (eu) return; mexeu = true; abrir(false); });
    c.addEventListener('mousedown', function(e){ e.preventDefault(); });   // não tira o foco do campo antes do toque valer
    c.addEventListener('click', function(e){ var b = e.target.closest('[role=option]'); e.preventDefault(); if (b) escolher(b); });
    el.addEventListener('keydown', function(e){
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); if (c.hidden) abrir(true); marcar(e.key === 'ArrowDown' ? sel + 1 : sel < 0 ? -1 : sel - 1); }
      else if (e.key === 'Escape' && !c.hidden){ e.preventDefault(); e.stopPropagation(); fechar(); }
      else if (e.key === 'Enter' && !c.hidden){
        var l = c.querySelectorAll('[role=option]'), b = l[sel] || (mexeu && l[0] && l[0].className !== 'livre' ? l[0] : null);
        if (b){ e.preventDefault(); e.stopImmediatePropagation(); escolher(b); }
      }
    });
    el.addEventListener('blur', function(){ if (mexeu){ var n = achar(el.value); if (n && n !== el.value) por(n); mexeu = false; } fechar(); });
  }
  function valido(v, livre){ v = String(v || '').trim(); return !!v && (ITENS.some(function(x){ return x.n === v; }) || (!!livre && v === livre)); }
  window.Bairros = { achar: achar, doEndereco: doEndereco, buscar: buscar, ligar: ligar, valido: valido };
})();
