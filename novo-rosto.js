/* Enquadra o rosto na foto do cliente (listas e card). Tudo no navegador: a foto não sai daqui.
   O cálculo (novo-rosto-calculo.js) roda uma vez por foto; o lugar do rosto fica guardado neste navegador, sem a foto. */
(function(){
  'use strict';
  const LADO = 160, GUARDA = 'am-rosto-1', espera = {}; let w = null, seq = 0, guardaT = 0, lugar = {};
  try { lugar = JSON.parse(localStorage.getItem(GUARDA)) || {}; } catch(e){}
  function calcular(url){
    return new Promise(ok => {
      try {
        if (!w){
          w = new Worker('novo-rosto-calculo.js?v=1');
          w.onmessage = e => { espera[e.data.n](e.data.r); delete espera[e.data.n]; };
          w.onerror = () => { Object.keys(espera).forEach(n => { espera[n](null); delete espera[n]; }); };
        }
        espera[++seq] = ok; w.postMessage({ n: seq, url });
      } catch(e){ ok(null); }
    });
  }
  async function recortar(url, r){
    const img = new Image(); img.src = url; await img.decode();
    const q = r && r.q || 0, a = img.naturalWidth, b = img.naturalHeight, cw = q % 2 ? b : a, ch = q % 2 ? a : b, m = Math.min(cw, ch), dentro = (v, max) => Math.max(0, Math.min(max, v));
    const l = r && r.l ? Math.min(m, m * Math.max(r.n < 30 ? .65 : .45, r.l * 1.55)) : m;   // na dúvida, corte mais aberto; sem rosto achado, um quadrado um pouco acima do meio
    const x = dentro(r && r.l ? r.x * cw - l / 2 : (cw - l) / 2, cw - l), y = dentro(r && r.l ? r.y * ch - l * .52 : (ch - l) * .4, ch - l);
    const o = document.createElement('canvas'); o.width = o.height = LADO; const z = o.getContext('2d'), k = LADO / l;
    z.imageSmoothingQuality = 'high'; z.scale(k, k); z.translate(cw / 2 - x, ch / 2 - y); z.rotate(q * Math.PI / 2); z.drawImage(img, -a / 2, -b / 2);
    return o.toDataURL('image/jpeg', .85);
  }
  // mostrar(foto) é chamado na hora e, na primeira vez de cada foto, de novo quando o rosto é achado
  window.NovoRosto = async function(id, url, mostrar){
    const ch = id + ':' + url.length, g = lugar[ch];
    if (g) return mostrar(await recortar(url, { q: g[0], x: g[1], y: g[2], l: g[3], n: g[4] }));
    mostrar(await recortar(url, null));
    const r = await calcular(url); if (!r) return;
    lugar[ch] = [r.q, r.x || 0, r.y || 0, r.l, r.n].map(v => Math.round(v * 1000) / 1000);
    clearTimeout(guardaT); guardaT = setTimeout(() => { try { localStorage.setItem(GUARDA, JSON.stringify(lugar)); } catch(e){} }, 500);
    if (r.l) mostrar(await recortar(url, r));
  };
})();
