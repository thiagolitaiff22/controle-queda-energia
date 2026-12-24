/* Recorte automático dos documentos (estilo scanner), igual ao do sistema atual e do app:
   acha o papel na foto, endireita e clareia; quem anexa confere e ajusta os 4 cantos.
   As funções até girarQuad são cópia do index.html. */
window.NovoRecorte = (function(){
  function fundoPapel(c, w, h){
    var bw = Math.max(16, Math.round(w / 12)), bh = Math.max(16, Math.round(h / 12));
    var pc = document.createElement('canvas'); pc.width = bw; pc.height = bh;
    var px2 = pc.getContext('2d'); px2.imageSmoothingQuality = 'high'; px2.drawImage(c, 0, 0, bw, bh);
    var im2 = px2.getImageData(0, 0, bw, bh), a = im2.data, tmp = new Uint8ClampedArray(a.length), R = 3, x, y, k, ch, m;
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) for (ch = 0; ch < 3; ch++){
      m = 0; for (k = -R; k <= R; k++){ var xx = x + k; if (xx < 0 || xx >= bw) continue; var vv = a[(y * bw + xx) * 4 + ch]; if (vv > m) m = vv; }
      tmp[(y * bw + x) * 4 + ch] = m;
    }
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++){ for (ch = 0; ch < 3; ch++){
      m = 0; for (k = -R; k <= R; k++){ var yy = y + k; if (yy < 0 || yy >= bh) continue; var v2 = tmp[(yy * bw + x) * 4 + ch]; if (v2 > m) m = v2; }
      a[(y * bw + x) * 4 + ch] = m;
    } a[(y * bw + x) * 4 + 3] = 255; }
    px2.putImageData(im2, 0, 0);
    var sc = document.createElement('canvas'); sc.width = bw; sc.height = bh;
    var sx = sc.getContext('2d'); sx.filter = 'blur(2px)'; sx.drawImage(pc, 0, 0);
    var g = document.createElement('canvas'); g.width = w; g.height = h;
    var gx = g.getContext('2d'); gx.imageSmoothingQuality = 'high'; gx.drawImage(sc, 0, 0, w, h);
    return gx.getImageData(0, 0, w, h).data;
  }
  function tratar(im, escanear){
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    var max = escanear === 'folha' || escanear === 'original' ? 2000 : escanear ? 1600 : 1200, k = Math.min(1, max / Math.max(iw, ih));
    var w = Math.round(iw * k), h = Math.round(ih * k);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h);
    if (escanear && escanear !== 'original'){
      var px = x.getImageData(0, 0, w, h), d = px.data, i, j, v;
      if (escanear === 'folha'){
        // papel: estima o fundo (versão bem pequena e borrada) e divide por ele -> some a sombra, papel fica branco
        var fd = fundoPapel(c, w, h);
        // curva suave: o que é papel vira branco; a letra escurece sem perder o traço (nada de cortar os tons do meio)
        var curva = new Uint8ClampedArray(256 * 2);
        for (i = 0; i < curva.length; i++){ var t = Math.min(1, i / 238); curva[i] = Math.round(255 * Math.pow(t, 1.7)); }
        for (i = 0; i < d.length; i += 4){
          for (j = 0; j < 3; j++){ v = Math.round(d[i + j] / Math.max(60, fd[i + j]) * 255); d[i + j] = curva[v > 511 ? 511 : v]; }
        }
      } else {
        // cartão (RG/CPF): mantém a foto e as cores; só um pouco mais de contraste
        for (i = 0; i < d.length; i += 4){ for (j = 0; j < 3; j++){ v = (d[i + j] - 14) * 1.1; d[i + j] = v < 0 ? 0 : v > 255 ? 255 : v; } }
      }
      // nitidez leve (não cria serrilhado nem "quebra" o traço)
      var o = new Uint8ClampedArray(d), L = w * 4, f = escanear === 'folha' ? 0.25 : 0.2;
      for (var yy = 1; yy < h - 1; yy++){
        for (var xx = 1; xx < w - 1; xx++){
          var p = yy * L + xx * 4;
          for (var cc = 0; cc < 3; cc++){ var q = p + cc; d[q] = o[q] + f * (4 * o[q] - o[q - 4] - o[q + 4] - o[q - L] - o[q + L]); }
        }
      }
      x.putImageData(px, 0, 0);
    }
    return new Promise(function(ok){ c.toBlob(function(bl){ ok({ blob: bl, w: w, h: h }); }, 'image/jpeg', escanear ? 0.78 : 0.8); });
  }
  // acha o papel na foto: a maior região clara que não é o fundo inteiro; devolve os 4 cantos (ou null)
  function acharBordas(c){
    var S = 240, k = S / Math.max(c.width, c.height), w = Math.max(8, Math.round(c.width * k)), h = Math.max(8, Math.round(c.height * k));
    var t = document.createElement('canvas'); t.width = w; t.height = h;
    var x = t.getContext('2d'); x.drawImage(c, 0, 0, w, h);
    var px = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h), hist = new Array(256).fill(0);
    for (var i = 0; i < w * h; i++){ var v = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) | 0; g[i] = v; hist[v]++; }
    // limiar de Otsu
    var tot = w * h, soma = 0, sB = 0, wB = 0, melhor = 0, lim = 128;
    for (i = 0; i < 256; i++) soma += i * hist[i];
    for (i = 0; i < 256; i++){ wB += hist[i]; if (!wB) continue; var wF = tot - wB; if (!wF) break; sB += i * hist[i];
      var mB = sB / wB, mF = (soma - sB) / wF, entre = wB * wF * (mB - mF) * (mB - mF); if (entre > melhor){ melhor = entre; lim = i; } }
    var rot = new Int32Array(w * h), pilha = new Int32Array(w * h), achado = null, maior = 0;
    for (var p0 = 0; p0 < w * h; p0++){
      if (rot[p0] || g[p0] <= lim) continue;
      var n = 0, topo = 0, bordas = 0, a = { tl: [0, 0, 1e9], tr: [0, 0, -1e9], bl: [0, 0, 1e9], br: [0, 0, -1e9] };
      pilha[topo++] = p0; rot[p0] = 1;
      while (topo){
        var p = pilha[--topo], px0 = p % w, py0 = (p / w) | 0; n++;
        if (px0 === 0) bordas |= 1; if (px0 === w - 1) bordas |= 2; if (py0 === 0) bordas |= 4; if (py0 === h - 1) bordas |= 8;
        var sm = px0 + py0, df = px0 - py0;
        if (sm < a.tl[2]) a.tl = [px0, py0, sm]; if (sm > a.br[2]) a.br = [px0, py0, sm];
        if (df > a.tr[2]) a.tr = [px0, py0, df]; if (df < a.bl[2]) a.bl = [px0, py0, df];
        var viz = [px0 > 0 ? p - 1 : -1, px0 < w - 1 ? p + 1 : -1, py0 > 0 ? p - w : -1, py0 < h - 1 ? p + w : -1];
        for (var j = 0; j < 4; j++){ var q = viz[j]; if (q >= 0 && !rot[q] && g[q] > lim){ rot[q] = 1; pilha[topo++] = q; } }
      }
      if (bordas === 15) continue;                 // encosta nos 4 lados: é o fundo, não o papel
      if (n > maior){ maior = n; achado = a; }
    }
    if (!achado || maior < w * h * 0.12) return null;
    var e = 1 / k;
    return [achado.tl, achado.tr, achado.br, achado.bl].map(function(c2){ return [c2[0] * e, c2[1] * e]; });
  }
  // acha as 4 bordas do documento: para cada faixa, a primeira mudança forte de cor vindo da beirada da foto;
  // depois passa uma reta pelos pontos (ignorando os pontos fora da reta). Devolve { q: cantos, conf: certeza }
  function bordasPorLinhas(src){
    var S = 420, k = S / Math.max(src.width, src.height), w = Math.max(40, Math.round(src.width * k)), h = Math.max(40, Math.round(src.height * k));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.filter = 'blur(1.2px)'; x.drawImage(src, 0, 0, w, h);
    var p = x.getImageData(0, 0, w, h).data, N = 18;
    function dif(a, b){ a *= 4; b *= 4; return Math.abs(p[a] - p[b]) + Math.abs(p[a + 1] - p[b + 1]) + Math.abs(p[a + 2] - p[b + 2]); }
    function varrer(lado){
      var horiz = lado === 'topo' || lado === 'baixo', len = horiz ? w : h, outro = horiz ? h : w, desce = lado === 'topo' || lado === 'esq';
      var pts = [], lim = Math.round(outro * 0.45), meia = Math.max(2, Math.round(len / N / 3));
      for (var n = 0; n < N; n++){
        var a0 = Math.round((n + 0.5) * len / N), perfil = [], mx = 0;
        for (var t = 2; t < lim; t++){
          var pos = desce ? t : outro - 1 - t, s2 = 0, cnt = 0;
          if (pos - 4 < 0 || pos + 4 >= outro) { perfil.push(0); continue; }
          for (var o = -meia; o <= meia; o++){
            var aa = a0 + o; if (aa < 0 || aa >= len) continue;
            s2 += horiz ? dif((pos - 4) * w + aa, (pos + 4) * w + aa) : dif(aa * w + pos - 4, aa * w + pos + 4); cnt++;   // borda suave também conta
          }
          var vv = cnt ? s2 / cnt : 0; perfil.push(vv); if (vv > mx) mx = vv;
        }
        if (mx < 14) continue;
        // ruído do fundo: mediana do começo da faixa (perto da beirada, onde normalmente é só fundo)
        var ini = perfil.slice(0, Math.max(6, Math.round(perfil.length * 0.12))).slice().sort(function(a1, b1){ return a1 - b1; });
        var ruido = ini[Math.floor(ini.length / 2)] || 0, lim2 = Math.max(12, ruido * 2.5 + 6, mx * 0.2);
        for (var t2 = 0; t2 < perfil.length; t2++){
          if (perfil[t2] >= lim2){
            while (t2 + 1 < perfil.length && perfil[t2 + 1] > perfil[t2]) t2++;
            var pp = desce ? t2 + 2 : outro - 1 - (t2 + 2);
            pts.push([a0, pp]); break;
          }
        }
      }
      return pts;
    }
    function ajustar(pts, tol){
      if (pts.length < 4) return null;
      var melhor = null, nm = 0;
      for (var i = 0; i < pts.length; i++) for (var j = i + 1; j < pts.length; j++){
        var du = pts[j][0] - pts[i][0]; if (!du) continue;
        var m = (pts[j][1] - pts[i][1]) / du; if (Math.abs(m) > 0.22) continue;
        var b = pts[i][1] - m * pts[i][0], ins = pts.filter(function(q){ return Math.abs(q[1] - (m * q[0] + b)) <= tol; });
        if (ins.length > nm){ nm = ins.length; melhor = ins; }
      }
      if (!melhor || nm < 4) return null;
      var su = 0, sv = 0, suu = 0, suv = 0; melhor.forEach(function(q){ su += q[0]; sv += q[1]; suu += q[0] * q[0]; suv += q[0] * q[1]; });
      var den = nm * suu - su * su, m2 = den ? (nm * suv - su * sv) / den : 0;
      return { m: m2, b: (sv - m2 * su) / nm, n: nm };
    }
    var T = ajustar(varrer('topo'), h * 0.02), B = ajustar(varrer('baixo'), h * 0.02), E = ajustar(varrer('esq'), w * 0.02), Dd = ajustar(varrer('dir'), w * 0.02);
    if (!T || !B || !E || !Dd) return null;
    // horizontal: y = m x + b ; vertical: x = m y + b
    function cruza(H2, V){ var xx = (V.m * H2.b + V.b) / (1 - V.m * H2.m); return [xx, H2.m * xx + H2.b]; }
    var q = [cruza(T, E), cruza(T, Dd), cruza(B, Dd), cruza(B, E)];
    var dentro = q.every(function(c2){ return c2[0] > -w * 0.04 && c2[0] < w * 1.04 && c2[1] > -h * 0.04 && c2[1] < h * 1.04; });
    var area = Math.abs((q[0][0] * q[1][1] - q[1][0] * q[0][1]) + (q[1][0] * q[2][1] - q[2][0] * q[1][1]) + (q[2][0] * q[3][1] - q[3][0] * q[2][1]) + (q[3][0] * q[0][1] - q[0][0] * q[3][1])) / 2;
    var ok = dentro && area > w * h * 0.12 && q[1][0] > q[0][0] && q[2][0] > q[3][0] && q[3][1] > q[0][1] && q[2][1] > q[1][1];
    if (!ok) return null;
    // certeza: bastante pontos em cada lado e lados opostos quase paralelos
    var conf = Math.min(T.n, B.n, E.n, Dd.n) >= 6 && Math.abs(T.m - B.m) < 0.09 && Math.abs(E.m - Dd.m) < 0.09;
    return { q: q.map(function(c2){ return [Math.max(0, Math.min(src.width, c2[0] / k)), Math.max(0, Math.min(src.height, c2[1] / k))]; }), conf: conf };
  }
  function detectar(src){
    var r = null; try { r = bordasPorLinhas(src); } catch(e){}
    if (r) return r;
    var q = null; try { q = acharBordas(src); } catch(e){}
    return { q: q, conf: false };
  }
  // endireita o quadrilátero (cantos tl, tr, br, bl) num retângulo
  function endireitar(src, q){
    var dist = function(a, b){ return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    var W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    var k = Math.min(1, 2000 / Math.max(W, H)); W = Math.max(20, Math.round(W * k)); H = Math.max(20, Math.round(H * k));
    var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    var den = dx1 * dy2 - dx2 * dy1 || 1e-9, G = (dx3 * dy2 - dx2 * dy3) / den, Hh = (dx1 * dy3 - dx3 * dy1) / den;
    var A = x1 - x0 + G * x1, B = x3 - x0 + Hh * x3, C = x0, Dd = y1 - y0 + G * y1, E = y3 - y0 + Hh * y3, F = y0;
    var sw = src.width, sh = src.height, sd = src.getContext('2d').getImageData(0, 0, sw, sh).data;
    var out = document.createElement('canvas'); out.width = W; out.height = H;
    var ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
    for (var v = 0; v < H; v++){
      var vv = (v + 0.5) / H;
      for (var u = 0; u < W; u++){
        var uu = (u + 0.5) / W, z = G * uu + Hh * vv + 1, sx = (A * uu + B * vv + C) / z - 0.5, sy = (Dd * uu + E * vv + F) / z - 0.5;
        if (sx < 0) sx = 0; if (sy < 0) sy = 0; if (sx > sw - 1.001) sx = sw - 1.001; if (sy > sh - 1.001) sy = sh - 1.001;
        var ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i00 = (iy * sw + ix) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4, oi = (v * W + u) * 4;
        for (var c = 0; c < 3; c++) o[oi + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
        o[oi + 3] = 255;
      }
    }
    ox.putImageData(od, 0, 0);
    return out;
  }
  // 90° no sentido do relógio: (x, y) vai para (altura - y, x)
  function girar90(c){
    var w = c.naturalWidth || c.width, h = c.naturalHeight || c.height, o = document.createElement('canvas');
    o.width = h; o.height = w;
    var x = o.getContext('2d'); x.translate(h, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
    return o;
  }
  // gira a foto e os cantos do recorte juntos (o canto de cima à esquerda continua sendo o primeiro)
  function girarQuad(src, q){
    var h = src.height, p = q.map(function(c){ return [h - c[1], c[0]]; });
    return { src: girar90(src), q: [p[3], p[0], p[1], p[2]] };
  }
  // 'folha' clareia o papel; 'cartao' mantém as cores (RG e CPF); a foto do cliente não leva filtro
  var FILTRO = { procuracao: 'folha', rg_frente: 'cartao', cpf: 'cartao', luz: 'folha', cliente: false };
  function area(q){ return Math.abs((q[0][0] * q[1][1] - q[1][0] * q[0][1]) + (q[1][0] * q[2][1] - q[2][0] * q[1][1]) + (q[2][0] * q[3][1] - q[3][0] * q[2][1]) + (q[3][0] * q[0][1] - q[0][0] * q[3][1])) / 2; }
  function carregar(arq){
    return new Promise(function(ok, erro){
      var u = URL.createObjectURL(arq), im = new Image();
      im.onload = function(){ URL.revokeObjectURL(u); ok(im); };
      im.onerror = function(){ URL.revokeObjectURL(u); erro(new Error('Não deu para abrir a imagem ' + arq.name + '. Use JPG, PNG ou PDF.')); };
      im.src = u;
    });
  }
  // abre a foto e já marca os 4 cantos do documento (sem achar, fica a foto inteira)
  async function nova(k, arq){
    var im = await carregar(arq), iw = im.naturalWidth, ih = im.naturalHeight, r = Math.min(1, 2000 / Math.max(iw, ih));
    var src = document.createElement('canvas'); src.width = Math.round(iw * r); src.height = Math.round(ih * r);
    src.getContext('2d').drawImage(im, 0, 0, src.width, src.height);
    var W = src.width, H = src.height, q = null;
    if (k !== 'cliente'){ var d = detectar(src); q = d.q; if (q && !d.conf && area(q) < W * H * 0.2) q = null; }
    return { nome: arq.name, src: src, q: q || [[0, 0], [W, 0], [W, H], [0, H]], inteira: !q, semFiltro: false };
  }
  async function finalizar(k, it){
    var reto = it.inteira ? it.src : endireitar(it.src, it.q);
    var r = await tratar(reto, FILTRO[k] ? (it.semFiltro ? 'original' : FILTRO[k]) : false);
    if (it.url) URL.revokeObjectURL(it.url);
    it.blob = r.blob; it.w = r.w; it.h = r.h; it.url = URL.createObjectURL(r.blob); return it;
  }

  /* janela de conferência: devolve true (usou) ou false (cancelou) */
  var dl = null;
  function editar(titulo, k, it){
    if (!dl){
      dl = document.createElement('dialog'); dl.className = 'dlg rec'; dl.setAttribute('aria-labelledby', 'rec-t');
      dl.innerHTML = '<header><div><h2 id="rec-t"></h2><p></p></div><button type="button" class="x" data-r="cancelar" aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button></header>' +
        '<div class="rec-area"><canvas></canvas><svg aria-hidden="true"><polygon></polygon><circle r="10"></circle><circle r="10"></circle><circle r="10"></circle><circle r="10"></circle></svg></div>' +
        '<footer><button type="button" class="btn" data-r="girar">Girar</button><button type="button" class="btn" data-r="inteira">Foto inteira</button><label class="ck"><input type="checkbox">Sem filtro</label><p class="erro" role="alert"></p><button type="button" class="btn rec-fim" data-r="cancelar">Cancelar</button><button type="button" class="btn pri" data-r="ok">Usar recorte</button></footer>';
      document.body.appendChild(dl);
    }
    return new Promise(function(fim){
      var cx = dl.querySelector('.rec-area'), cv = dl.querySelector('canvas'), svg = cx.querySelector('svg'), pol = dl.querySelector('polygon'), bol = dl.querySelectorAll('circle'), sf = dl.querySelector('.ck input'), er = dl.querySelector('.erro'), bt = dl.querySelector('[data-r=ok]');
      var src = it.src, W = src.width, H = src.height, cantos = it.q.map(function(c){ return c.slice(); }), esc = 1, ox = 0, oy = 0, pega = -1, inteira = it.inteira, ocupado = false;
      dl.querySelector('h2').textContent = titulo; er.textContent = ''; bt.textContent = 'Usar recorte';
      dl.querySelector('header p').textContent = k === 'cliente' ? 'Se quiser, arraste os cantos para cortar a foto.' : inteira ? 'Não achei as bordas sozinho. Arraste os cantos verdes até as pontas do documento.' : 'Recorte automático. Se precisar, arraste os cantos verdes.';
      sf.checked = !!it.semFiltro; sf.parentNode.hidden = !FILTRO[k];
      function marcar(){
        var p = cantos.map(function(c){ return [ox + c[0] * esc, oy + c[1] * esc]; });
        pol.setAttribute('points', p.map(function(q){ return q.join(','); }).join(' '));
        p.forEach(function(q, i){ bol[i].setAttribute('cx', q[0]); bol[i].setAttribute('cy', q[1]); });
      }
      function desenhar(){
        var aw = cx.clientWidth - 24, ah = cx.clientHeight - 24, r = window.devicePixelRatio || 1; esc = Math.min(aw / W, ah / H);
        var w = W * esc, h = H * esc; ox = 12 + (aw - w) / 2; oy = 12 + (ah - h) / 2;   // folga de 12 px: dá para pegar o canto na beirada
        cv.width = Math.round(w * r); cv.height = Math.round(h * r); cv.style.cssText = 'left:' + ox + 'px;top:' + oy + 'px;width:' + w + 'px;height:' + h + 'px';
        cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height); marcar();
      }
      svg.onpointerdown = function(e){
        var r = cx.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, perto = 45; pega = -1;
        cantos.forEach(function(c, i){ var d = Math.hypot(ox + c[0] * esc - x, oy + c[1] * esc - y); if (d < perto){ perto = d; pega = i; } });
        if (pega >= 0){ svg.setPointerCapture(e.pointerId); e.preventDefault(); }
      };
      svg.onpointermove = function(e){
        if (pega < 0) return; var r = cx.getBoundingClientRect(); inteira = false;
        cantos[pega] = [Math.max(0, Math.min(W, (e.clientX - r.left - ox) / esc)), Math.max(0, Math.min(H, (e.clientY - r.top - oy) / esc))]; marcar();
      };
      svg.onpointerup = svg.onpointercancel = function(){ pega = -1; };
      function sair(v){ window.removeEventListener('resize', desenhar); dl.close(); fim(v); }
      async function usar(){
        ocupado = true; bt.disabled = true; bt.textContent = 'Recortando…'; er.textContent = '';
        await new Promise(function(r){ setTimeout(r, 30); });
        try { await finalizar(k, Object.assign(it, { src: src, q: cantos, inteira: inteira, semFiltro: sf.checked })); sair(true); }
        catch(x){ er.textContent = 'Não consegui recortar. Ajuste os cantos ou use a foto inteira.'; }
        ocupado = false; bt.disabled = false; bt.textContent = 'Usar recorte';
      }
      dl.onclick = function(e){
        var b = e.target.closest('[data-r]'); if (!b || ocupado) return; var r = b.dataset.r;
        if (r === 'girar'){ var g = girarQuad(src, cantos); src = g.src; cantos = g.q; W = src.width; H = src.height; desenhar(); }
        else if (r === 'inteira'){ cantos = [[0, 0], [W, 0], [W, H], [0, H]]; inteira = true; marcar(); }
        else if (r === 'ok') usar(); else sair(false);
      };
      dl.oncancel = function(e){ e.preventDefault(); if (!ocupado) sair(false); };
      window.addEventListener('resize', desenhar);
      dl.showModal(); desenhar(); bt.focus();
    });
  }
  return { nova: nova, editar: editar };
})();
