/* Enquadra o rosto na foto do cliente (listas e card). Tudo no navegador: a foto não sai daqui.
   vendor/pico.js e vendor/rosto.bin: localizador de rostos de código aberto (pico, licença MIT). */
(function(){
  'use strict';
  const LADO = 160; let modelo = null;
  const carregar = () => modelo || (modelo = Promise.all([
    new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/pico.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }),
    fetch('vendor/rosto.bin').then(r => { if (!r.ok) throw new Error('modelo'); return r.arrayBuffer(); })
  ]).then(x => window.pico.unpack_cascade(new Int8Array(x[1]))).catch(() => { modelo = null; return null; }));
  const imagem = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  const tela = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // foto deitada ou de cabeça para baixo: gira em quartos de volta
  function girar(img, q){
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, c = q % 2 ? tela(h, w) : tela(w, h), x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2); x.rotate(q * Math.PI / 2); x.drawImage(img, -w / 2, -h / 2); return c;
  }
  function achar(c, classifica){
    const k = Math.min(1, 320 / Math.max(c.width, c.height)), w = Math.round(c.width * k), h = Math.round(c.height * k), p = tela(w, h), x = p.getContext('2d', { willReadFrequently: true });
    x.drawImage(c, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = (2 * d[4 * i] + 7 * d[4 * i + 1] + d[4 * i + 2]) / 10;
    const m = Math.min(w, h), l = window.pico.cluster_detections(window.pico.run_cascade({ pixels: g, nrows: h, ncols: w, ldim: w }, classifica, { shiftfactor: .08, minsize: Math.max(24, m * .12), maxsize: m, scalefactor: 1.1 }), .2);
    // o rosto do cliente é o mais certo; entre parecidos, o maior
    const r = l.sort((a, b) => b[3] * b[2] - a[3] * a[2])[0];
    return r ? { y: r[0] / k, x: r[1] / k, l: r[2] / k, n: r[3] } : null;
  }
  // devolve a foto quadrada com o rosto no centro; sem rosto achado, a parte de cima da foto
  window.NovoRosto = async function(url){
    const img = await imagem(url), f = await carregar(); let c = girar(img, 0), r = f && achar(c, f);
    if (f && !(r && r.n > 50)) for (const q of [1, 3, 2]){ const c2 = girar(img, q), r2 = achar(c2, f); if (r2 && r2.n > 100 && r2.n > 2 * (r ? r.n : 0)){ c = c2; r = r2; } }
    if (r && r.n < 15) r = null;
    const m = Math.min(c.width, c.height), l = r ? Math.min(m, r.l * 1.55) : m, dentro = (v, max) => Math.max(0, Math.min(max, v));
    const x = dentro(r ? r.x - l / 2 : (c.width - l) / 2, c.width - l), y = dentro(r ? r.y - l * .52 : (c.height - l) * .15, c.height - l), o = tela(LADO, LADO), z = o.getContext('2d');
    z.imageSmoothingQuality = 'high'; z.drawImage(c, x, y, l, l, 0, 0, LADO, LADO);
    return { u: o.toDataURL('image/jpeg', .85), n: r ? Math.round(r.n) : 0 };
  };
})();
