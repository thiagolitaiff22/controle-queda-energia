/* Convites de audiência em PDF: mesmo desenho do sistema antigo, com a foto do cliente ao lado do nome (quem não tem foto fica sem ela). */
window.NovoConvites = (function(){
  function fmtDate(s){ var p = String(s || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  /* ---------- PDF: hearing invitations, 8 per A4 page (2 x 4), card design with dashed cut guides ---------- */
  var PDF_DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  var PDF_MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
  function pdfDataLonga(s){ var p = s.split('-'); return p[2] + ' DE ' + PDF_MESES[+p[1] - 1] + ' DE ' + p[0]; }
  function pdfDiaSemana(s){ var p = s.split('-'); return PDF_DIAS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()].toUpperCase(); }
  var CONVITE_ANTECEDENCIA_MIN = 30; // the invitation shows the time 30 min earlier so the client arrives on time
  function horaConvite(hr){ var p = hr.split(':'), m = (+p[0]) * 60 + (+p[1] || 0) - CONVITE_ANTECEDENCIA_MIN; if (m < 0) m += 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function pdfHora(hr){ if (!hr) return 'a confirmar'; var p = horaConvite(hr).split(':'); return (+p[0]) + 'h' + (p[1] !== '00' ? p[1] : ''); }

  function buildConvitesPdf(JsPDF, clientes, cfg, fotos){
    var doc = new JsPDF({ unit: 'mm', format: 'a4' });
    var COLS = 2, ROWS = 4, W = 210 / COLS, H = 297 / ROWS;   // cut grid
    var INSET = 1.8, R = 2.4, PT = 0.3528;
    var C = { ink: [12, 17, 24], sub: [52, 60, 70], teal: [11, 74, 94], tealSoft: [230, 240, 244], line: [200, 208, 216], warnBg: [255, 242, 219], warn: [156, 86, 0] };
    var fill = function(c){ doc.setFillColor(c[0], c[1], c[2]); }, draw = function(c){ doc.setDrawColor(c[0], c[1], c[2]); }, ink = function(c){ doc.setTextColor(c[0], c[1], c[2]); };
    var lista = clientes.slice().sort(function(a, b){ return (a.audData + (a.audHora || '')).localeCompare(b.audData + (b.audHora || '')) || (a.nome || '').localeCompare(b.nome || '', 'pt-BR'); });
    function fit(txt, font, size, width, max){
      doc.setFont('helvetica', font); doc.setFontSize(size);
      var ls = doc.splitTextToSize(String(txt || ''), width);
      if (ls.length > max){ ls = ls.slice(0, max); ls[max - 1] = ls[max - 1].replace(/\s*\S*$/, '') + '…'; }
      return ls;
    }
    function shrink(txt, font, size, width, min){ doc.setFont('helvetica', font); doc.setFontSize(size); var w = doc.getTextWidth(txt); return w > width ? Math.max(min, size * width / w) : size; }
    function label(txt, x, y){ doc.setFont('helvetica', 'bold'); doc.setFontSize(6.6); ink(C.teal); doc.setCharSpace(0.4); doc.text(txt, x, y); doc.setCharSpace(0); }

    // one title per hearing session (date + time) at the top of its first page; the invitations follow
    var TIT = 15, porSessao = {}, sessao = null, slot = 0, topo = 0;
    lista.forEach(function(r){ var c = r.audData + '|' + (r.audHora || ''); porSessao[c] = (porSessao[c] || 0) + 1; });
    function tituloSessao(r){
      var total = porSessao[r.audData + '|' + (r.audHora || '')];
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(0, 0, 0); doc.setCharSpace(0.2);
      doc.text('AUDIÊNCIA · ' + fmtDate(r.audData) + ' · ' + pdfDiaSemana(r.audData) + (r.audHora ? ' · ' + r.audHora.slice(0, 5) : ''), 8, 9.8);
      doc.setCharSpace(0); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(0, 0, 0);
      doc.text(total + (total === 1 ? ' convite' : ' convites'), 202, 9.8, { align: 'right' });
      doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.5); doc.line(8, 12.3, 202, 12.3);
    }
    lista.forEach(function(r, i){
      var chave = r.audData + '|' + (r.audHora || '');
      if (chave !== sessao){ if (i) doc.addPage(); sessao = chave; slot = 0; topo = TIT; tituloSessao(r); }
      else if (slot === COLS * ROWS){ doc.addPage(); slot = 0; topo = 0; }
      var k = slot++, H = (297 - topo) / ROWS;
      var x = (k % COLS) * W, y = topo + Math.floor(k / COLS) * H;
      var ix = x + INSET, iy = y + INSET, iw = W - 2 * INSET, ih = H - 2 * INSET, pad = 6, tx = ix + pad, tw = iw - 2 * pad;

      // cut guide + card
      doc.setLineDashPattern([1.1, 1.5], 0); doc.setLineWidth(0.18); draw([160, 166, 175]); doc.rect(x + 0.4, y + 0.4, W - 0.8, H - 0.8);
      doc.setLineDashPattern([], 0);
      doc.setLineWidth(0.3); draw(C.line); fill([255, 255, 255]); doc.roundedRect(ix, iy, iw, ih, R, R, 'FD');

      // title band
      var bandH = 7.2;
      fill(C.teal); doc.roundedRect(ix, iy, iw, bandH, R, R, 'F'); doc.rect(ix, iy + bandH - R, iw, R, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.9); doc.setCharSpace(0.15);
      doc.text('CONVITE PARA AUDIÊNCIA DA AMBAR ENERGIA', ix + iw / 2, iy + 4.85, { align: 'center' }); doc.setCharSpace(0);

      // measure
      var foto = fotos && fotos[r.id], FT = foto ? 15.5 : 0, nx = tx + (foto ? FT + 3 : 0), nw = tw - (nx - tx);
      var nomeSize = foto ? 11.5 : shrink(r.nome, 'bold', 12.5, tw, 9.5);
      var nome = foto ? fit(r.nome, 'bold', nomeSize, nw, 2) : [r.nome], nomeH = nomeSize * PT * (1 + (nome.length - 1) * 1.15);
      var end = fit(r.endereco || 'Endereço não informado', 'normal', 8.3, nw, 2), textoH = nomeH + 1.8 + end.length * 8.3 * PT * 1.3;
      var data = pdfDataLonga(r.audData), hx = ix + iw - pad - 19;
      var dataSize = shrink(data, 'bold', 12.5, hx - tx - 6, 10);
      var localR = r.online ? 'Audiência online, por videochamada' : cfg.local;
      var locSize = localR ? shrink(localR, 'bold', 10, tw, 8) : 10;
      var ori = cfg.orientacao ? fit(cfg.orientacao, 'bold', 7.6, tw - 9.5, 2) : [];
      var rod = [cfg.escritorio, cfg.telefone].filter(Boolean).join('  ·  ');
      var blocks = [
        { k: 'nome', h: Math.max(FT, textoH) },
        { k: 'data', h: 12.8 },
        { k: 'local', h: 2.3 + 1.4 + locSize * PT },
        { k: 'ori', h: ori.length ? 2.4 + ori.length * 7.6 * PT * 1.3 + 0.6 : 0 }
      ].filter(function(b){ return b.h > 0; });
      var top = iy + bandH, bottom = iy + ih - (rod ? 6.2 : 2.5);
      var used = blocks.reduce(function(s, b){ return s + b.h; }, 0);
      var gap = (bottom - top - used) / (blocks.length + 1);
      var cy = top + gap;

      blocks.forEach(function(b){
        var t = cy;
        if (b.k === 'nome'){
          doc.setFont('helvetica', 'bold'); doc.setFontSize(nomeSize); ink(C.ink);
          var nt = t + (b.h - textoH) / 2; doc.text(nome, nx, nt + nomeSize * PT * 0.82, { lineHeightFactor: 1.15 });
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.3); ink(C.sub);
          doc.text(end, nx, nt + nomeH + 1.8 + 8.3 * PT * 0.82, { lineHeightFactor: 1.3 });
          if (foto){ doc.addImage(foto, 'JPEG', tx, t, FT, FT, undefined, 'FAST'); draw(C.line); doc.setLineWidth(0.3); doc.rect(tx, t, FT, FT); }
        } else if (b.k === 'data'){
          fill(C.tealSoft); doc.roundedRect(ix + pad - 2, t, tw + 4, b.h, 2, 2, 'F');
          draw([190, 208, 216]); doc.setLineWidth(0.3); doc.line(hx - 3.5, t + 2.2, hx - 3.5, t + b.h - 2.2);
          label('DATA DA AUDIÊNCIA', tx + 1, t + 3.6);
          doc.setFont('helvetica', 'bold'); doc.setFontSize(dataSize); ink(C.ink); doc.text(data, tx + 1, t + 8.1);
          doc.setFontSize(8); ink(C.teal); doc.setCharSpace(0.3); doc.text('(' + pdfDiaSemana(r.audData) + ')', tx + 1, t + 11.3); doc.setCharSpace(0);
          label('HORÁRIO', hx, t + 3.6);
          doc.setFont('helvetica', 'bold'); doc.setFontSize(15); ink(C.ink); doc.text(pdfHora(r.audHora), hx, t + 9.4);
        } else if (b.k === 'local'){
          label('LOCAL DA AUDIÊNCIA', tx, t + 2.3);
          if (localR){ doc.setFont('helvetica', 'bold'); doc.setFontSize(locSize); ink(C.ink); doc.text(localR, tx, t + 2.3 + 1.4 + locSize * PT * 0.82); }
          else { draw(C.sub); doc.setLineWidth(0.25); doc.line(tx, t + 7, ix + iw - pad, t + 7); }
        } else if (b.k === 'ori'){
          fill(C.warnBg); doc.roundedRect(ix + pad - 2, t, tw + 4, b.h, 1.6, 1.6, 'F');
          fill(C.warn); doc.circle(tx + 2.6, t + b.h / 2, 2.1, 'F');
          doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text('!', tx + 2.6, t + b.h / 2 + 1.05, { align: 'center' });
          doc.setFontSize(7.6); ink(C.ink); doc.text(ori, tx + 7.2, t + 1.35 + 7.6 * PT * 0.9, { lineHeightFactor: 1.3 });
        }
        cy += b.h + gap;
      });

      if (rod){
        draw(C.line); doc.setLineWidth(0.25); doc.line(tx, iy + ih - 5.7, ix + iw - pad, iy + ih - 5.7);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.6); ink(C.teal);
        doc.text(fit(rod, 'bold', 7.6, tw, 1)[0], ix + iw / 2, iy + ih - 2.2, { align: 'center' });
      }
    });
    return doc;
  }
  return { pdf: buildConvitesPdf, hora: pdfHora };
})();
