/* Trabalhador do novo-rosto.js: acha o rosto fora da tela, para a lista não travar.
   vendor/pico.js e vendor/rosto.bin: localizador de rostos de código aberto (pico, licença MIT). */
'use strict';
importScripts('vendor/pico.js');
const modelo = fetch('vendor/rosto.bin').then(r => { if (!r.ok) throw new Error('modelo'); return r.arrayBuffer(); }).then(b => pico.unpack_cascade(new Int8Array(b)));
// q = quartos de volta (foto deitada ou de cabeça para baixo)
function cinza(img, q, lado){
  const k = Math.min(1, lado / Math.max(img.width, img.height)), a = Math.round(img.width * k), b = Math.round(img.height * k), w = q % 2 ? b : a, h = q % 2 ? a : b;
  const x = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  x.translate(w / 2, h / 2); x.rotate(q * Math.PI / 2); x.drawImage(img, -a / 2, -b / 2, a, b);
  const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = (2 * d[4 * i] + 7 * d[4 * i + 1] + d[4 * i + 2]) / 10;
  return { pixels: g, nrows: h, ncols: w, ldim: w };
}
// fino = segunda passada, para foto contra a luz, com óculos escuros ou boné
function achar(f, img, q, fino){
  const p = cinza(img, q, fino ? 320 : 240), m = Math.min(p.nrows, p.ncols);
  const l = pico.cluster_detections(pico.run_cascade(p, f, { shiftfactor: fino ? .05 : .1, minsize: m * .15, maxsize: m, scalefactor: fino ? 1.07 : 1.12 }), .2);
  const v = fino ? a => a[3] : a => a[3] * a[2], r = l.sort((a, b) => v(b) - v(a))[0];   // o rosto do cliente é o mais certo; entre parecidos, o maior
  return r ? { q, y: r[0] / p.nrows, x: r[1] / p.ncols, l: r[2] / m, n: r[3] } : null;
}
onmessage = async e => {
  const { n, url } = e.data;
  try {
    const f = await modelo, img = await createImageBitmap(await (await fetch(url)).blob());
    let r = achar(f, img, 0);
    if (!(r && r.n >= 15)){
      r = achar(f, img, 0, 1);
      if (!(r && r.n >= 15)) for (const q of [1, 3, 2]){ const g = achar(f, img, q); if (g && g.n > 60){ r = g; break; } }
    }
    postMessage({ n, r: r || { q: 0, l: 0, n: 0 } });
  } catch(x){ postMessage({ n, r: null }); }
};
