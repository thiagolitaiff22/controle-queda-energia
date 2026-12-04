// Avisos de audiência pelo LiderHub (workspace Thiago Litaiff - AMAZONAS ENERGIA).
// - Régua automática: o agendador do banco chama esta função a cada 10 minutos em horário comercial;
//   ela envia poucos avisos por vez (3 dias antes e véspera).
// - Cada aviso põe o contato com a IA de atendimento (regua › agente) na coluna do aviso (regua › statusAviso)
//   e grava a FICHA DO CLIENTE como nota interna; lh-sincronizar mantém ficha e coluna em dia depois da audiência.
// - Ações do site (só administradores): conexões, prévia da régua, teste, preparar o agendador.
// A chave do LiderHub fica guardada no banco (tabela segredos) e só é lida aqui.
import { createClient } from 'npm:@supabase/supabase-js@2';

const LH = 'https://api.liderhub.com.br';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-regua-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const URL_SB = Deno.env.get('SUPABASE_URL')!;
const adm = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

// LiderHub aceita 3 requisições por segundo por workspace
let ultima = 0;
async function lh(key: string, method: string, path: string, body?: unknown) {
  const falta = 380 - (Date.now() - ultima);
  if (falta > 0) await espera(falta);
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    ultima = Date.now();
    const r = await fetch(LH + path, {
      method,
      headers: { 'x-company-key': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 429) { await espera(1000 * (tentativa + 1)); continue; }
    const txt = await r.text();
    let dados: any = null; try { dados = JSON.parse(txt); } catch { dados = { message: txt }; }
    return { ok: r.ok, status: r.status, dados };
  }
  return { ok: false, status: 429, dados: { message: 'Limite de requisições do LiderHub' } };
}

// Números do cadastro vêm como "(97) 8105-3097"; o WhatsApp pode ter a conta com ou sem o 9
function variantes(numero: string): string[] {
  let d = String(numero || '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) return ['55' + d, '55' + d.slice(0, 2) + '9' + d.slice(2)];
  if (d.length === 11 && d[2] === '9') return ['55' + d, '55' + d.slice(0, 2) + d.slice(3)];
  return [];
}
function numeroBase(numero: string): string {
  let d = String(numero || '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 11 && d[2] === '9') d = d.slice(0, 2) + d.slice(3);
  return d.length === 10 ? d : '';
}

/* ---------------- tribunal (DataJud / CNJ) ---------------- */
const DATAJUD_TJAM = 'https://api-publica.datajud.cnj.jus.br/api_publica_tjam/_search';
const semAcento = (t: string) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// what matters for this product, read from the movement names (TPU/CNJ)
function tipoMovimento(m: any): string {
  const t = semAcento((m?.nome || '') + ' ' + (m?.complementosTabelados || []).map((c: any) => (c?.nome || '') + ' ' + (c?.descricao || '')).join(' '));
  if (t.includes('transito em julgado')) return 'transito';
  if (t.includes('alvara')) return 'alvara';
  if (t.includes('embargos')) return 'embargos';
  if (t.includes('sentenca') || t.includes('julgad') || t.includes('procedente') || t.includes('extincao') || t.includes('extinto')) return 'sentenca';
  if (t.includes('audiencia') && (t.includes('designad') || t.includes('redesignad') || t.includes('marcad'))) return 'audiencia_designada';
  if (t.includes('audiencia') && (t.includes('realizad') || t.includes('nao realizad'))) return 'audiencia_realizada';
  if (t.includes('conclus')) return 'concluso';
  return '';
}
async function sincronizarTribunal(): Promise<any> {
  const { data: seg } = await adm.from('segredos').select('valor').eq('nome', 'datajud').maybeSingle();
  if (!seg?.valor) return { rodou: false, motivo: 'chave do DataJud não cadastrada' };
  const clientes = await carregarClientes();
  const porNumero = new Map<string, any[]>();
  for (const c of clientes as any[]) {
    const n = String(c.processo || '').replace(/\D/g, '');
    if (n.length === 20) porNumero.set(n, [...(porNumero.get(n) || []), c]);
  }
  const numeros = [...porNumero.keys()];
  let achados = 0, novidades = 0;
  for (let i = 0; i < numeros.length; i += 100) {
    const lote = numeros.slice(i, i + 100);
    const r = await fetch(DATAJUD_TJAM, {
      method: 'POST',
      headers: { 'Authorization': 'APIKey ' + seg.valor, 'Content-Type': 'application/json' },
      body: JSON.stringify({ size: 100, query: { terms: { numeroProcesso: lote } } }),
    });
    if (!r.ok) return { rodou: false, motivo: 'DataJud recusou (' + r.status + ')', achados, novidades };
    const j = await r.json();
    for (const h of j?.hits?.hits || []) {
      const src = h._source || {}, n = String(src.numeroProcesso || '').replace(/\D/g, '');
      const movs = (src.movimentos || []).slice().sort((a: any, b: any) => String(b.dataHora).localeCompare(String(a.dataHora)));
      const ultimo = movs[0];
      const marcos: Record<string, string> = {};
      for (const m of movs) { const t = tipoMovimento(m); if (t && !marcos[t]) marcos[t] = String(m.dataHora || '').slice(0, 10); }
      const resumo = { atualizadoEm: new Date().toISOString(), ultimo: ultimo ? { nome: ultimo.nome, data: String(ultimo.dataHora || '').slice(0, 10) } : null, marcos, fonte: src.dataHoraUltimaAtualizacao || null };
      achados++;
      for (const c of porNumero.get(n) || []) {
        const antes = c.tribunal || {};
        const mudou = JSON.stringify(antes.ultimo || null) !== JSON.stringify(resumo.ultimo) || JSON.stringify(antes.marcos || {}) !== JSON.stringify(marcos);
        if (!mudou) continue;
        const novo: any = { tribunal: resumo };
        // something new in court since the last check: flag it for the team to review
        if (antes.ultimo && mudou) { novo.tribunalNovidade = { em: new Date().toISOString(), movimento: resumo.ultimo?.nome || '', data: resumo.ultimo?.data || '' }; novidades++; }
        await adm.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: c.id, p_campos: novo });
      }
    }
  }
  await adm.rpc('atualizar_doc', { p_tabela: 'config', p_id: 'regua', p_campos: { tribunalConsultaEm: new Date().toISOString(), tribunalAchados: achados } });
  return { rodou: true, processos: numeros.length, achados, novidades };
}

async function chaveLiderHub(): Promise<string> {
  const env = Deno.env.get('LIDERHUB_KEY'); if (env) return env;
  const { data } = await adm.from('segredos').select('valor').eq('nome', 'liderhub').maybeSingle();
  return data?.valor || '';
}

// cria (ou reaproveita) o contato no LiderHub e envia o texto.
// extra.agente / extra.status: o contato já fica com a IA de atendimento e na coluna do aviso (config regua › agente, statusAviso).
// extra.nota: ficha do cliente como nota interna. ATENÇÃO: no teste de 05/11/2026 a "nota" (note: true) CHEGOU ao WhatsApp do cliente;
// por isso só é enviada com config regua › fichaNota = true (desligado).
type Extra = { agente?: string; status?: string; nota?: string };
async function enviarTexto(key: string, conexao: string, numero: string, nome: string, texto: string, extra: Extra = {}) {
  let contato = '', usado = '', erro = 'Número não tem WhatsApp', semWhats = true;
  for (const n of variantes(numero)) {
    const c = await lh(key, 'POST', '/v1/contacts', {
      connection: conexao, number: n,
      ...(String(nome || '').trim() ? { name: String(nome).trim().slice(0, 80) } : {}),
      ...(extra.agente ? { agent: extra.agente } : {}), ...(extra.status ? { status: extra.status } : {}),
    });
    if (!c.ok) { erro = 'Cadastro no LiderHub falhou (' + c.status + '): ' + (c.dados?.message || ''); semWhats = false; continue; }
    if (c.dados?.exist && c.dados?.id) { contato = c.dados.id; usado = n; break; }
  }
  if (!contato) return { ok: false, semWhats, erro };
  // a ficha vai antes da mensagem: quando o cliente responder, a IA já tem os dados dele
  if (extra.nota) await lh(key, 'POST', '/v1/send/message', { contact: contato, content: extra.nota, messageType: 'conversation', note: true });
  const m = await lh(key, 'POST', '/v1/send/message', { contact: contato, content: texto, messageType: 'conversation' });
  return m.ok ? { ok: true, numero: usado, contato, mensagem: m.dados?.id || m.dados?.messageId || null, resposta: m.dados } : { ok: false, semWhats: false, numero: usado, contato, erro: 'Envio recusado (' + m.status + '): ' + (m.dados?.message || '') };
}

/* ---------------- ficha do cliente para a IA (nota interna) ---------------- */
const RESULTADO: Record<string, string> = { parcial: 'ganhou (parcialmente procedente)', improcedente: 'perdeu (improcedente)', extinto: 'processo encerrado sem julgamento (extinto)', ausente: 'faltou à audiência (processo encerrado)', aguardando: 'aguardando a sentença do juiz (conclusos)' };
const PAGAMENTO: Record<string, string> = { aguardando: 'aguardando o pagamento da Âmbar', alvara_expedido: 'alvará expedido (o dinheiro está saindo)', alvara_enviado: 'alvará enviado ao banco', pago: 'já pago ao cliente' };
const brl = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
function linhaFicha(c: any): string {
  const l = ['• ' + String(c.nome || 'Cliente').trim()];
  if (c.processo) l.push('  Processo: ' + c.processo);
  if (c.audData) l.push('  Audiência: ' + dataBr(c.audData) + (c.audHora ? ' às ' + c.audHora : '') + (c.online ? ' (online, por videochamada)' : ' (presencial, Novo Fórum de Alvarães)'));
  const res = c.resultado && RESULTADO[c.resultado];
  if (res) l.push('  Resultado: ' + res);
  else if (c.audData && c.audData < hojeMao()) l.push('  Resultado: audiência realizada, aguardando a sentença');
  if (c.resultado === 'parcial') {
    const cond = Number(c.valorCondenacao) > 0 ? Number(c.valorCondenacao) : 2000;
    l.push('  Valor a receber pelo cliente: ' + brl(cond / 2) + ' (50% da condenação de ' + brl(cond) + ')');
    if (c.embargos === 'opostos') l.push('  A Âmbar recorreu (embargos): o pagamento espera a decisão');
    l.push('  Pagamento: ' + (PAGAMENTO[c.pagamento] || 'aguardando o fim do processo'));
    if (c.previsao && c.pagamento !== 'pago') l.push('  Previsão de pagamento: ' + dataBr(c.previsao));
    if (c.pagamento === 'alvara_expedido' || c.pagamento === 'alvara_enviado') l.push('  Pode pedir a chave Pix para o repasse');
  }
  return l.join('\n');
}
function ficha(cs: any[]): string {
  return 'FICHA DO CLIENTE (nota interna do escritório, atualizada em ' + dataBr(hojeMao()) + ')\n' + cs.map(linhaFicha).join('\n');
}
// coluna do LiderHub para a etapa do processo depois da audiência (config regua › statusEtapa)
function etapaLH(c: any): string {
  if (c.pagamento === 'pago') return 'pago';
  if (c.resultado === 'parcial') return 'ganhou';
  if (c.resultado === 'improcedente') return 'perdeu';
  if (c.resultado === 'ausente' || c.resultado === 'extinto' || c.comparecimento === 'faltou') return 'faltou';
  if (c.resultado === 'aguardando' || (c.audData && c.audData < hojeMao())) return 'sentenca';
  return '';
}

/* ---------------- datas (Manaus, UTC-4 o ano todo) ---------------- */
const MAO = -4 * 3600000;
const hojeMao = (t = Date.now()) => new Date(t + MAO).toISOString().slice(0, 10);
const horaMao = (t = Date.now()) => new Date(t + MAO).getUTCHours() + new Date(t + MAO).getUTCMinutes() / 60;
function somaDias(iso: string, n: number) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const diaSemana = (iso: string) => new Date(iso + 'T12:00:00Z').getUTCDay();
const diasEntre = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00Z').getTime() - new Date(a + 'T12:00:00Z').getTime()) / 86400000);

/* ---------------- textos ---------------- */
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const LOCAL = '📍 *Novo Fórum de Justiça da Comarca de Alvarães*';
export const MODELOS: Record<string, string> = {
  h3: 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nLembrete da sua audiência contra a Âmbar Energia:\n{audiencia}\n' + LOCAL + '\n\nÉ obrigatório levar documento com foto (RG ou CNH). Se faltar, o processo pode ser encerrado.\n\nPor favor, responda *OK* para confirmar que vai comparecer.',
  designacao: 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nSua audiência contra a Âmbar Energia foi marcada:\n{audiencia}\n' + LOCAL + '\n\nÉ obrigatório levar documento com foto (RG ou CNH). Vamos lembrar você de novo perto da data.\n\nPor favor, responda *OK* para confirmar que recebeu.',
  d10: 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nPassando para lembrar da sua audiência contra a Âmbar Energia:\n{audiencia}\n' + LOCAL + '\n\nÉ obrigatório levar documento com foto (RG ou CNH). Qualquer dúvida, é só responder esta mensagem.',
  h10: 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nFaltam {dias} dias para a sua audiência contra a Âmbar Energia:\n{audiencia}\n' + LOCAL + '\n\nÉ obrigatório levar documento com foto (RG ou CNH). Se faltar, o processo pode ser encerrado.\n\nPor favor, responda *OK* para confirmar que recebeu.',
  h5: 'Olá, {nome}! Aqui é do escritório do Dr. Thiago Litaiff.\n\nFaltam só {dias} dias para a sua audiência contra a Âmbar Energia:\n{audiencia}\n' + LOCAL + '\n\nNão esqueça o documento com foto (RG ou CNH). Se faltar, o processo pode ser encerrado.\n\nPor favor, responda *OK* para confirmar.',
  h1: 'Olá, {nome}! Sua audiência contra a Âmbar Energia é *{quando}*:\n{audiencia}\n' + LOCAL + '\n\nChegue no horário e não esqueça o documento com foto (RG ou CNH). Qualquer dúvida, é só responder esta mensagem.',
};
// convite (vai logo abaixo do áudio do Dr. Thiago na marcação e 5 dias antes): o modelo do Thiago, com negrito e
// caixa alta, o cliente logo abaixo do título e uma linha em branco entre os itens (parentes no mesmo número: um por linha)
function conviteTexto(g: Grupo): string {
  const p = g.aud.split('-');
  const dia = DIAS[diaSemana(g.aud)].split('-').map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('-');
  const data = p[2] + ' de ' + MESES[+p[1] - 1].toUpperCase() + ' de ' + p[0] + ' (' + dia + ')';
  let hora = 'a confirmar';
  if (g.hora) {
    const [a, b] = g.hora.split(':').map(Number);
    let m = a * 60 + (b || 0) - 30; if (m < 0) m += 1440;
    const hh = Math.floor(m / 60), mm = m % 60;
    hora = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + 'h ' + (hh < 12 ? 'da MANHÃ' : hh < 18 ? 'da TARDE' : 'da NOITE');
  }
  const local = g.clientes.some((c) => c.online) ? '💻 Local: *AUDIÊNCIA ONLINE, por videochamada*' : '📍 Local: *Novo Fórum de Justiça da Comarca de Alvarães*';
  const clientes = g.clientes.map((c) => '👤 Cliente: *' + String(c.nome || '').trim() + '*').join(String.fromCharCode(10));
  return ['🚨 *AUDIÊNCIA - AMBAR ENERGIA* 🚨', clientes, '📅 Data: *' + data + '*', '⏰ Horário: *' + hora + '*', local,
    '⚠️ *AVISO OBRIGATÓRIO:* É indispensável levar o seu RG original ou documento com foto no dia da audiência.', '✅ Por favor, responda *OK* para confirmar sua presença.'].join(String.fromCharCode(10, 10));
}
// cadência (05/11/2026): audiência marcada (áudio + convite) → 2 dias depois, só para quem não confirmou (áudio)
// → 5 dias antes (áudio + convite) → véspera (áudio). Áudios = templates do LiderHub em config regua › audios.
export const ETAPAS = ['designacao', 'd2', 'h5', 'h1'];
const COM_CONVITE = ['designacao', 'h5'];
const URGENCIA: Record<string, number> = { h1: 0, h5: 1, d2: 2, designacao: 3 };
function dataLonga(iso: string) { const p = iso.split('-'); return p[2] + ' de ' + MESES[+p[1] - 1] + ' de ' + p[0] + ' (' + DIAS[diaSemana(iso)] + ')'; }
function horaConvite(h: string) { if (!h) return 'horário a confirmar'; const [a, b] = h.split(':').map(Number); let m = a * 60 + (b || 0) - 30; if (m < 0) m += 1440; const hh = Math.floor(m / 60), mm = m % 60; return hh + 'h' + (mm ? String(mm).padStart(2, '0') : ''); }
const primeiro = (n: string) => String(n || '').trim().split(/\s+/)[0] || '';
const nomes = (a: string[]) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];
function texto(modelo: string, g: Grupo, envio: string) {
  modelo = modelo.split('{local}').join(LOCAL);
  const dias = diasEntre(envio, g.aud);
  const quando = dias <= 1 ? 'amanhã' : 'na ' + DIAS[diaSemana(g.aud)] + ', ' + g.aud.slice(8, 10) + '/' + g.aud.slice(5, 7);
  const aud = '📅 *' + dataLonga(g.aud) + '*\n🕑 *' + horaConvite(g.hora) + '*';
  // audiência online: no lugar do endereço do Fórum
  if (g.clientes.some((c) => c.online)) modelo = modelo.split(LOCAL).join('💻 *Audiência online, por videochamada.* O escritório vai orientar você sobre como entrar.');
  return modelo.split('{nomes}').join(nomes(g.clientes.map((c) => String(c.nome || '').trim()))).split('{nome}').join(nomes(g.clientes.map((c) => primeiro(c.nome)))).split('{audiencia}').join(aud)
    .split('{dias}').join(String(dias)).split('{quando}').join(quando);
}

/* ---------------- régua ---------------- */
type Cli = { id: string; nome: string; contato: string; audData: string; audHora: string; audMarcadaEm?: string; online?: boolean; foraDaRegua?: boolean; contatoVia?: string };
type Grupo = { numero: string; aud: string; hora: string; marcada: string; clientes: Cli[]; prospectora?: string };
type Passo = { etapa: string; data: string; ate: string };

async function carregarClientes(): Promise<Cli[]> {
  const out: Cli[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await adm.from('clientes').select('id,data').order('id').range(de, de + 999);
    if (error) throw error;
    for (const r of data || []) out.push({ id: r.id, ...(r.data || {}) });
    if (!data || data.length < 1000) break;
  }
  return out;
}
// prospectadores com telefone: avisam os clientes que não têm telefone próprio (lista por audiência)
async function carregarProspectadores(): Promise<Map<string, { nome: string; numero: string }>> {
  const m = new Map<string, { nome: string; numero: string }>();
  const { data } = await adm.from('prospectadores').select('id,data');
  for (const r of data || []) {
    const d: any = r.data || {}, n = numeroBase(d.telefone || d.contato || '');
    if (n) m.set(r.id, { nome: String(d.nome || '').trim(), numero: n });
  }
  return m;
}
// nome do contato no LiderHub: nome completo de quem é dono do número (os parentes avisados por ele não entram)
function nomeDoNumero(clientes: Cli[], numero: string, reserva = ''): string {
  const n = numeroBase(numero);
  const donos = [...new Set(clientes.filter((c) => n && numeroBase(c.contato) === n).map((c) => String(c.nome || '').trim()).filter(Boolean))];
  return (donos.length ? donos.join(' / ') : reserva).slice(0, 80);
}

// um aviso por número e por data de audiência (parentes com o mesmo telefone recebem uma mensagem só)
function grupos(clientes: Cli[], hoje: string, prosp: Map<string, { nome: string; numero: string }> = new Map()): Grupo[] {
  const m = new Map<string, Grupo>();
  const porId = new Map(clientes.map((c) => [c.id, c]));
  for (const c of clientes) {
    if (c.foraDaRegua) continue; // telefone preenchido agora: só entra quando liberado no cadastro
    // sem telefone próprio: usa o telefone do cliente pelo qual é avisado (irmão, mãe…)
    const via = !numeroBase(c.contato) && c.contatoVia ? porId.get(c.contatoVia) : undefined;
    let n = numeroBase(c.contato) || (via ? numeroBase(via.contato) : ''), k = n + '|' + c.audData, prospectora = '';
    if (!n) {
      // sem telefone: vai na lista do prospectador responsável pelo aviso (avisoRespId; vazio = quem indicou)
      const p = prosp.get((c as any).avisoRespId || (c as any).responsavelId || '');
      if (p) { n = p.numero; k = 'P' + n + '|' + c.audData; prospectora = p.nome || 'Prospectador'; }
    }
    if (!n || !c.audData || c.audData <= hoje) continue;
    const g = m.get(k) || { numero: n, aud: c.audData, hora: c.audHora || '', marcada: '', clientes: [], ...(prospectora ? { prospectora } : {}) };
    g.clientes.push(c);
    if (c.audMarcadaEm) g.marcada = g.marcada ? (c.audMarcadaEm < g.marcada ? c.audMarcadaEm : g.marcada) : c.audMarcadaEm;
    m.set(k, g);
  }
  return [...m.values()];
}
// datas de cada etapa; cada uma vale do seu dia até o dia seguinte (folga para o limite diário), sem passar da próxima etapa
function passos(g: Grupo, inicio: string): Passo[] {
  const minimo = g.marcada ? g.marcada.slice(0, 10) : '';
  // aviso de marcação: no dia em que a audiência entrou no BI (ou na ativação da régua, para as já marcadas)
  const marcacao = minimo && minimo > inicio ? minimo : inicio;
  const h5 = somaDias(g.aud, -5);
  const lista = [{ etapa: 'designacao', data: marcacao }, { etapa: 'd2', data: somaDias(marcacao, 2) }, { etapa: 'h5', data: h5 }, { etapa: 'h1', data: somaDias(g.aud, -1) }]
    .filter((p) => p.etapa !== 'd2' || p.data < h5)
    .filter((p) => !g.prospectora || p.etapa === 'designacao' || p.etapa === 'h1'); // prospectador: lista na marcação e na véspera
  let ok = lista.filter((p) => p.data >= inicio && p.data < g.aud && (!minimo || p.data >= minimo));
  // mesma data para duas etapas: fica a mais próxima da audiência
  ok = ok.filter((p, i) => !ok.some((q, j) => j > i && q.data === p.data));
  return ok.map((p, i) => {
    const prox = ok[i + 1];
    let ate = somaDias(p.data, 1);
    if (prox && ate >= prox.data) ate = somaDias(prox.data, -1);
    if (ate >= g.aud) ate = somaDias(g.aud, -1);
    return { etapa: p.etapa, data: p.data, ate };
  });
}
// avisos que não devem ser mandados de novo: os enviados (inteiros ou em parte), os em envio (reservados),
// os sem WhatsApp, os confirmados e os que já deram erro 3 vezes
const FEITO = ['enviando', 'enviado', 'parcial', 'sem_whatsapp', 'confirmado'];
async function jaFeitos(): Promise<Set<string>> {
  const s = new Set<string>(), erros = new Map<string, number>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await adm.from('avisos_log').select('numero,etapa,aud_data,status').in('status', [...FEITO, 'erro']).range(de, de + 999);
    if (error) throw new Error('Não consegui ler o registro de avisos: ' + error.message);
    for (const r of data || []) {
      const k = r.numero + '|' + r.etapa + '|' + r.aud_data;
      if (r.status === 'erro') { const n = (erros.get(k) || 0) + 1; erros.set(k, n); if (n >= 3) s.add(k); }
      else s.add(k);
    }
    if (!data || data.length < 1000) break;
  }
  return s;
}
// reserva o aviso antes de enviar (o índice único do banco impede duas reservas iguais); devolve o id ou null se já reservado
async function reservarAviso(linha: Record<string, unknown>): Promise<number | null> {
  const { data, error } = await adm.from('avisos_log').insert({ ...linha, status: 'enviando' }).select('id').single();
  if (error) { if (/duplicate|unique/i.test(error.message)) return null; throw new Error('Não consegui reservar o aviso: ' + error.message); }
  return data.id;
}
async function fecharAviso(id: number, status: string, erro: string | null) {
  const { error } = await adm.from('avisos_log').update({ status, erro }).eq('id', id);
  // se falhar, o aviso fica "enviando" e não é repetido (melhor do que mandar duas vezes)
  if (error) console.error('avisos_log ' + id + ': ' + error.message);
}
async function gravarCampos(id: string, campos: Record<string, unknown>, falhas?: string[]) {
  const { error } = await adm.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: id, p_campos: campos });
  if (error) { const m = id + ': ' + error.message; console.error(m); falhas?.push(m); }
}
async function comTrava<T>(nome: string, segundos: number, fn: () => Promise<T>): Promise<T | { rodou: false; motivo: string }> {
  const { data: ok, error } = await adm.rpc('pegar_trava', { p_nome: nome, p_segundos: segundos });
  if (error) throw new Error('Trava ' + nome + ': ' + error.message);
  if (!ok) return { rodou: false, motivo: 'outra rodada ainda está em andamento' };
  try { return await fn(); } finally { await adm.rpc('soltar_trava', { p_nome: nome }); }
}
async function lerConfig() {
  const { data } = await adm.from('config').select('data').eq('id', 'regua').maybeSingle();
  return { ativo: false, porDia: 70, ...(data?.data || {}) } as any;
}
function pendentesNoDia(gs: Grupo[], feitos: Set<string>, dia: string, inicio: string) {
  const out: { g: Grupo; p: Passo }[] = [];
  for (const g of gs) {
    const devidos = passos(g, inicio).filter((p) => p.data <= dia && dia <= p.ate && !feitos.has(g.numero + '|' + p.etapa + '|' + g.aud));
    if (devidos.length) out.push({ g, p: devidos[devidos.length - 1] }); // só a etapa mais recente; as anteriores já passaram
  }
  return out.sort((a, b) => URGENCIA[a.p.etapa] - URGENCIA[b.p.etapa] || a.p.data.localeCompare(b.p.data) || a.g.aud.localeCompare(b.g.aud));
}

// um aviso da régua: áudio do Dr. Thiago (template) e, na marcação e 5 dias antes, o convite escrito logo abaixo.
// Sem áudio configurado para a etapa, manda o texto antigo (MODELOS). A coluna AE 1 só é posta na marcação,
// para não desfazer a "presença confirmada" (AE 2). Na etapa d2, quem já está em AE 2 é pulado.
// lista para o prospectador avisar pessoalmente os clientes sem telefone (sem o áudio, que fala com o cliente)
function listaProspectora(g: Grupo, etapa: string): string {
  // título, data, horário e local do convite (sem as linhas de cliente, aviso e pedido de OK, que vêm do jeito da lista)
  const conv = conviteTexto(g).split(String.fromCharCode(10, 10)).filter((x) => x && !x.startsWith('👤') && !x.startsWith('⚠️') && !x.startsWith('✅'));
  const nomes = g.clientes.map((c) => '👤 *' + String(c.nome || '').trim() + '*' + (c.audHora && c.audHora !== g.hora ? ' (' + c.audHora + ')' : '')).join(String.fromCharCode(10));
  const pal = String(g.prospectora || '').trim().split(/\s+/);
  const chamado = /^(dona|seu|sr\.?|sra\.?|dr\.?|dra\.?)$/i.test(pal[0] || '') ? pal.slice(0, 2).join(' ') : (pal[0] || '');
  const abre = 'Olá, ' + chamado + '! Aqui é a Ana, da Rodrigues Litaiff Advogados. 😊' + String.fromCharCode(10, 10) +
    (etapa === 'h1' ? 'Lembrete: a audiência destes clientes é *amanhã*. Por favor, confirme com cada um:' : 'Estes clientes têm audiência e precisam ser avisados por você:');
  return [abre, nomes, ...conv, '⚠️ *AVISO OBRIGATÓRIO:* todos precisam levar RG original ou documento com foto.', 'Me responda *OK* quando tiver avisado todos, por favor. 💙'].join(String.fromCharCode(10, 10));
}

async function enviarAviso(key: string, cfg: any, g: Grupo, etapa: string, hoje: string, todos: Cli[]): Promise<any> {
  if (g.prospectora) return await enviarTexto(key, cfg.conexao, g.numero, g.prospectora, listaProspectora(g, etapa), { agente: cfg.agente });
  const nome = nomeDoNumero(todos, g.numero, g.clientes.map((c) => c.nome).join(' / '));
  const audio = cfg.audios ? cfg.audios[etapa] : '';
  if (!audio) {
    const modelo = (cfg.modelos && cfg.modelos[etapa]) || MODELOS[etapa] || MODELOS.h1;
    return await enviarTexto(key, cfg.conexao, g.numero, nome, texto(modelo, g, hoje), { agente: cfg.agente, status: etapa === 'designacao' ? cfg.statusAviso : undefined });
  }
  let contato = '', usado = '', erro = 'Número não tem WhatsApp', semWhats = true;
  for (const n of variantes(g.numero)) {
    const c = await lh(key, 'POST', '/v1/contacts', {
      connection: cfg.conexao, number: n, ...(nome ? { name: nome } : {}),
      ...(cfg.agente ? { agent: cfg.agente } : {}), ...(etapa === 'designacao' && cfg.statusAviso ? { status: cfg.statusAviso } : {}),
    });
    if (!c.ok) { erro = 'Cadastro no LiderHub falhou (' + c.status + '): ' + (c.dados?.message || ''); semWhats = false; continue; }
    if (c.dados?.exist && c.dados?.id) { contato = c.dados.id; usado = n; break; }
  }
  if (!contato) return { ok: false, semWhats, erro };
  if (etapa === 'd2' && cfg.statusConfirmado) {
    // o LiderHub guarda o número como o WhatsApp registrou (com ou sem o 9): procura pelas duas formas
    for (const n of variantes(g.numero)) {
      const q = await lh(key, 'GET', '/v1/contacts?limit=1&number=' + n);
      const ct = (q.dados?.contacts || [])[0];
      if (ct && ct.id === contato) { if (ct.status === cfg.statusConfirmado) return { ok: true, confirmado: true, numero: usado, contato }; break; }
    }
  }
  const a = await lh(key, 'POST', '/v1/send/template', { contact: contato, templateId: audio });
  if (!a.ok) return { ok: false, semWhats: false, numero: usado, contato, erro: 'Áudio recusado (' + a.status + '): ' + (a.dados?.message || '') };
  if (COM_CONVITE.includes(etapa)) {
    await espera(4000);
    const m = await lh(key, 'POST', '/v1/send/message', { contact: contato, content: cfg.convite ? texto(cfg.convite, g, hoje) : conviteTexto(g), messageType: 'conversation' });
    // o áudio já saiu: fica "parcial" (não é reenviado; o convite que faltou aparece no registro para a equipe mandar)
    if (!m.ok) return { ok: true, parcial: true, numero: usado, contato, erro: 'Áudio enviado, convite recusado (' + m.status + '): ' + (m.dados?.message || '') };
  }
  return { ok: true, numero: usado, contato };
}

async function rodarRegua(): Promise<any> {
  const cfg = await lerConfig();
  if (!cfg.ativo) return { rodou: false, motivo: 'régua desligada' };
  const agora = Date.now(), hoje = hojeMao(agora), h = horaMao(agora);
  if (h < 8 || h >= 18) return { rodou: false, motivo: 'fora do horário (8h às 18h)' };
  const key = await chaveLiderHub(); if (!key || !cfg.conexao) return { rodou: false, motivo: 'falta chave ou número do LiderHub' };
  const inicioDia = new Date(hoje + 'T00:00:00-04:00').toISOString();
  const { count } = await adm.from('avisos_log').select('id', { count: 'exact', head: true }).in('status', ['enviado', 'parcial', 'enviando', 'erro']).neq('etapa', 'teste').gte('criado_em', inicioDia);
  const restantes = Math.max(0, (+cfg.porDia || 70) - (count || 0));
  // espalha o limite pelas rodadas que ainda restam no dia (uma a cada 10 minutos até 17h50)
  const rodadas = Math.max(1, Math.ceil((18 - h) * 6));
  const cota = Math.min(restantes, Math.max(1, Math.round(restantes / rodadas + Math.random() * 0.8)), 4);
  const feitos = await jaFeitos();
  const todos = await carregarClientes();
  const fila = pendentesNoDia(grupos(todos, hoje, await carregarProspectadores()), feitos, hoje, cfg.inicio || hoje);
  const enviados = [], falhas: string[] = [];
  for (const { g, p } of fila.slice(0, cota)) {
    // reserva antes de enviar: se outra rodada já reservou, pula; se a função cair no meio, o aviso fica "enviando" e não se repete
    const idAviso = await reservarAviso({ numero: g.numero, clientes: g.clientes.map((c) => c.id), etapa: p.etapa, aud_data: g.aud });
    if (idAviso === null) continue;
    let r: any;
    try { r = await enviarAviso(key, cfg, g, p.etapa, hoje, todos); }
    catch (e) { r = { ok: false, semWhats: false, erro: 'Falha no envio: ' + ((e as Error)?.message || e) }; }
    const status = r.confirmado ? 'confirmado' : r.parcial ? 'parcial' : r.ok ? 'enviado' : r.semWhats ? 'sem_whatsapp' : 'erro';
    await fecharAviso(idAviso, status, r.erro || null);
    const marca = { reguaUltimo: { etapa: p.etapa, em: new Date().toISOString(), status } } as any;
    if (r.semWhats) marca.semWhatsApp = true;
    if (r.contato && !g.prospectora) { marca.lhContato = r.contato; marca.lhNumero = r.numero; }
    for (const c of g.clientes) await gravarCampos(c.id, marca, falhas);
    enviados.push({ numero: g.numero, etapa: p.etapa, status });
    await espera(8000 + Math.random() * 14000);
  }
  const { error: eCfg } = await adm.rpc('atualizar_doc', { p_tabela: 'config', p_id: 'regua', p_campos: { ultimaRodada: new Date().toISOString(), ultimaFila: fila.length, ultimasFalhas: falhas.slice(0, 20) } });
  if (eCfg) falhas.push('config: ' + eCfg.message);
  return { rodou: true, fila: fila.length, cota, enviados, falhas };
}

// Depois do aviso, mantém o LiderHub em dia com o processo de quem já tem conversa (lhContato):
// - nova FICHA DO CLIENTE (nota interna) quando os dados mudam (resultado, valor, pagamento, previsão);
// - coluna do Kanban pela etapa (aguardando sentença, ganhou, perdeu, faltou, pago).
// Não manda mensagem ao cliente. Roda pelo agendador (lh-sincronizar) ou pelo site.
async function sincronizarLH(limite = 40): Promise<any> {
  const cfg = await lerConfig();
  if (!cfg.agente) return { rodou: false, motivo: 'IA de atendimento não configurada (regua › agente)' };
  const key = await chaveLiderHub(); if (!key) return { rodou: false, motivo: 'falta a chave do LiderHub' };
  const todos = await carregarClientes();
  // A IA só atende números do BI: o número do LiderHub fica sem responsável padrão e cada cliente com telefone
  // é cadastrado aqui já com a IA (poucos por rodada). Quem não é cliente não recebe resposta automática.
  let cadastrados = 0;
  // com o WhatsApp desconectado o LiderHub não confere os números: não cadastra nada nem marca "sem WhatsApp"
  const cx = cfg.conexao ? await lh(key, 'GET', '/v1/connections/' + cfg.conexao) : null;
  const conectado = !!cx?.ok && String(cx.dados?.connectionStatus || cx.dados?.connection?.connectionStatus || '') === 'open';
  if (conectado) {
    const porId = new Map(todos.map((c) => [c.id, c]));
    const porNumero = new Map<string, any[]>();
    for (const c of todos as any[]) {
      if (c.lhContato || c.lhSemWhats || c.descartado) continue;
      const via = !numeroBase(c.contato) && c.contatoVia ? porId.get(c.contatoVia) : undefined;
      const n = numeroBase(c.contato) || (via ? numeroBase(via.contato) : '');
      if (n) porNumero.set(n, [...(porNumero.get(n) || []), c]);
    }
    for (const [n, cs] of [...porNumero].slice(0, 25)) {
      let contato = '', usado = '';
      for (const v of variantes(n)) {
        const r = await lh(key, 'POST', '/v1/contacts', { connection: cfg.conexao, number: v, agent: cfg.agente, name: nomeDoNumero(todos, n, cs.map((c) => c.nome).join(' / ')) });
        if (r.ok && r.dados?.exist && r.dados?.id) { contato = r.dados.id; usado = v; break; }
        if (!r.ok) break;
      }
      const campos = contato ? { lhContato: contato, lhNumero: usado } : { lhSemWhats: true };
      for (const c of cs) { await adm.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: c.id, p_campos: campos }); Object.assign(c, campos); }
      cadastrados++;
    }
  }
  const porContato = new Map<string, any[]>();
  for (const c of todos as any[]) if (c.lhContato) porContato.set(c.lhContato, [...(porContato.get(c.lhContato) || []), c]);
  const feitos: any[] = [];
  for (const [contato, cs] of porContato) {
    if (feitos.length >= limite) break;
    const nota = ficha(cs), corpo = nota.split('\n').slice(1).join('\n');
    const maisNovo = cs.slice().sort((a, b) => String(b.audData || '').localeCompare(String(a.audData || '')))[0];
    const etapa = etapaLH(maisNovo), statusId = etapa && cfg.statusEtapa ? cfg.statusEtapa[etapa] : '';
    // a nota interna da API chega ao cliente pelo WhatsApp (teste de 05/11): ficha só com regua › fichaNota = true
    const mudouFicha = cfg.fichaNota === true && cs.some((c) => c.lhFicha !== corpo), mudouEtapa = !!statusId && cs.some((c) => c.lhEtapa !== etapa);
    if (!mudouFicha && !mudouEtapa) continue;
    const item: any = { contato, clientes: cs.map((c) => c.id) };
    if (mudouEtapa) {
      const r = await lh(key, 'PATCH', '/v1/settings/status', { contact: contato, status: statusId });
      item.etapa = r.ok ? etapa : 'erro ' + r.status;
    }
    if (mudouFicha) {
      const r = await lh(key, 'POST', '/v1/send/message', { contact: contato, content: nota, messageType: 'conversation', note: true });
      item.ficha = r.ok ? 'ok' : 'erro ' + r.status;
    }
    const campos: any = {};
    if (mudouFicha && item.ficha === 'ok') campos.lhFicha = corpo;
    if (mudouEtapa && item.etapa === etapa) campos.lhEtapa = etapa;
    if (Object.keys(campos).length) for (const c of cs) await adm.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: c.id, p_campos: campos });
    feitos.push(item);
  }
  return { rodou: true, cadastrados, conversas: porContato.size, atualizadas: feitos.length, feitos };
}

/* ---------------- identificação: quem escreve no WhatsApp é cliente do BI? ---------------- */
// A Ana (IA do LiderHub) não consulta sistemas de fora: ela só sabe o que está na conversa. Este passo lê as conversas que
// mexeram nos últimos minutos e, quando o NÚMERO ou o CPF digitado (com o primeiro nome) bate com um cliente do BI,
// escreve na conversa "Encontrei seu cadastro" com a audiência ou a situação do processo. A Ana lê e segue o fluxo.
// Uma vez por conversa (tabela lh_identificacao). Liga em config regua › identificar = true.
const cpfOk = (d: string) => {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +d[i] * (t + 1 - i); if ((s * 10) % 11 % 10 !== +d[t]) return false; }
  return true;
};
const cpfsDoTexto = (t: string) => [...String(t || '').matchAll(/\d{3}[.\s]?\d{3}[.\s]?\d{3}[\s-]?\d{2}/g)].map((m) => m[0].replace(/\D/g, '')).filter(cpfOk);
const textoMsg = (x: any) => (typeof x?.content === 'string' ? x.content : '') + (typeof x?.audioText === 'string' ? ' ' + x.audioText : '');

function situacao(c: any, hoje: string): string {
  if (c.pagamento === 'pago') return '✅ Situação: *pagamento já feito*';
  if (c.resultado === 'parcial') return '✅ Situação: *você ganhou a ação*. Agora é aguardar o pagamento da Âmbar; o escritório avisa assim que sair.';
  if (c.resultado === 'ausente' || c.comparecimento === 'faltou') return 'ℹ️ Situação: a sua falta na audiência foi justificada, não precisa se preocupar. 💙 Para colocarmos você na próxima audiência, mande aqui uma foto do seu *talão de luz atualizado*.';
  if (['improcedente', 'extinto'].includes(c.resultado)) return 'ℹ️ Situação: a equipe do escritório vai falar com você sobre o seu processo.';
  if (c.resultado === 'aguardando' || (c.audData && c.audData < hoje)) return '⏳ Situação: *audiência realizada, aguardando a decisão do juiz*';
  if (c.processo) return '⏳ Situação: *processo em andamento, aguardando a data da audiência*';
  return '📝 Situação: *cadastro recebido, a sua ação está sendo preparada*';
}
function textoCadastro(cs: any[], hoje: string): string {
  const quebra = String.fromCharCode(10, 10);
  const blocos = cs.map((c) => (c.audData && c.audData > hoje)
    ? conviteTexto({ numero: '', aud: c.audData, hora: c.audHora || '', marcada: '', clientes: [c] })
    : ['⚖️ *AÇÃO CONTRA A ÂMBAR ENERGIA*', '👤 Cliente: *' + String(c.nome || '').trim() + '*', situacao(c, hoje)].join(quebra));
  return ['Encontrei seu cadastro, ' + primeiro(cs[0].nome) + '! 😊', ...blocos].join(quebra);
}

async function identificarLH(teste = false): Promise<any> {
  const cfg = await lerConfig();
  if (!teste && cfg.identificar !== true) return { rodou: false, motivo: 'identificação desligada (regua › identificar)' };
  const key = await chaveLiderHub(); if (!key || !cfg.conexao) return { rodou: false, motivo: 'falta a chave ou a conexão do LiderHub' };
  const desde = new Date(Date.now() - (teste ? 24 * 60 : 10) * 60000).toISOString();
  const r = await lh(key, 'GET', '/v1/contacts?limit=100&connection=' + cfg.conexao + '&modifiedAfter=' + encodeURIComponent(desde));
  if (!r.ok) return { rodou: false, motivo: 'LiderHub ' + r.status + ': ' + (r.dados?.message || '') };
  const contatos: any[] = r.dados?.contacts || r.dados?.data || [];
  if (!contatos.length) return { rodou: true, vistos: 0 };
  const { data: log } = await adm.from('lh_identificacao').select('contato,estado,tentativas').in('contato', contatos.map((c) => c.id));
  const jaVisto = new Map<string, any>((log || []).map((l: any) => [l.contato, l]));
  const marca = async (contato: string, estado: string, extra: any = {}) => {
    if (teste) return;
    await adm.from('lh_identificacao').upsert({ contato, estado, tentativas: (jaVisto.get(contato)?.tentativas || 0) + 1, atualizado: new Date().toISOString(), ...extra });
  };
  let todos: any[] | null = null, porId = new Map<string, any>();
  const hoje = hojeMao(), out: any[] = [];
  for (const ct of contatos) {
    const l = jaVisto.get(ct.id);
    // "enviando": a mensagem pode ter saído numa rodada que caiu no meio; não manda de novo
    if (l && (['identificado', 'ja_avisado', 'enviando'].includes(l.estado) || l.tentativas >= 40)) continue;
    const m = await lh(key, 'GET', '/v1/message?limit=50&contact=' + ct.id);
    const msgs: any[] = m.dados?.messages || m.dados?.data || [];
    const entrada = msgs.filter((x) => x.outbound === false);
    if (!entrada.length) continue; // só quando a pessoa escreveu
    if (msgs.some((x) => x.outbound && /AUDIÊNCIA - AMBAR ENERGIA|Encontrei seu cadastro/.test(textoMsg(x)))) { await marca(ct.id, 'ja_avisado'); continue; }
    if (!todos) { todos = (await carregarClientes()).filter((c: any) => !c.descartado); porId = new Map(todos.map((c) => [c.id, c])); }
    // 1) pelo número do WhatsApp (o próprio ou o do parente pelo qual é avisado)
    const n = numeroBase(ct.contactNumber || '');
    let cs = n ? todos.filter((c: any) => numeroBase(c.contato) === n || (!numeroBase(c.contato) && c.contatoVia && numeroBase(porId.get(c.contatoVia)?.contato) === n)) : [];
    let metodo = 'numero';
    if (!cs.length) {
      // 2) pelo CPF digitado (ou falado no áudio). Segurança: o primeiro nome do cliente tem de aparecer na conversa
      const textos = entrada.map(textoMsg).join(' \n ');
      const cpfs = cpfsDoTexto(textos);
      if (!cpfs.length) { await marca(ct.id, 'aguardando'); continue; }
      const achados = todos.filter((c: any) => cpfs.includes(String(c.cpf || '').replace(/\D/g, '')));
      const base = ' ' + semAcento(textos + ' ' + (ct.contactName || '')).replace(/[^a-z0-9]+/g, ' ') + ' ';
      cs = achados.filter((c: any) => { const p = semAcento(primeiro(c.nome)).replace(/[^a-z]/g, ''); return p.length >= 3 && base.includes(' ' + p + ' '); });
      metodo = 'cpf';
      if (!cs.length) { await marca(ct.id, achados.length ? 'cpf_sem_nome' : 'cpf_sem_cadastro'); out.push({ contato: ct.id, estado: achados.length ? 'cpf_sem_nome' : 'cpf_sem_cadastro' }); continue; }
    }
    cs.sort((a: any, b: any) => String(b.audData || '').localeCompare(String(a.audData || '')));
    const texto = textoCadastro(cs, hoje);
    const futura = cs.find((c: any) => c.audData && c.audData > hoje);
    const etapa = futura ? '' : etapaLH(cs[0]);
    const statusId = futura ? cfg.statusAviso : (etapa && cfg.statusEtapa ? cfg.statusEtapa[etapa] : '');
    const item: any = { contato: ct.id, metodo, clientes: cs.map((c: any) => c.nome), texto };
    if (!teste) {
      await marca(ct.id, 'enviando', { metodo, clientes: cs.map((c: any) => c.id) });   // reserva antes de enviar
      const e = await lh(key, 'POST', '/v1/send/message', { contact: ct.id, content: texto, messageType: 'conversation' });
      item.enviado = e.ok ? 'ok' : 'erro ' + e.status;
      if (!e.ok) await marca(ct.id, 'aguardando');
      if (e.ok && statusId) await lh(key, 'PATCH', '/v1/settings/status', { contact: ct.id, status: statusId });
      if (e.ok) {
        await marca(ct.id, 'identificado', { metodo, clientes: cs.map((c: any) => c.id) });
        if (metodo === 'numero') for (const c of cs) if (!c.lhContato) await adm.rpc('atualizar_doc', { p_tabela: 'clientes', p_id: c.id, p_campos: { lhContato: ct.id } });
      }
    }
    out.push(item);
  }
  return { rodou: true, teste, vistos: contatos.length, feitos: out };
}

// prévia dos próximos dias, simulando o limite diário
async function previa() {
  const cfg = await lerConfig(), hoje = hojeMao(), inicio = cfg.inicio || hoje;
  const gs = grupos(await carregarClientes(), hoje, await carregarProspectadores()), feitos = await jaFeitos(), dias = [];
  let dia = hoje;
  for (let i = 0; i < 14; i++, dia = somaDias(dia, 1)) {
    const fila = pendentesNoDia(gs, feitos, dia, inicio), vai = fila.slice(0, +cfg.porDia || 70);
    const porEtapa: Record<string, number> = {};
    vai.forEach((x) => { porEtapa[x.p.etapa] = (porEtapa[x.p.etapa] || 0) + 1; feitos.add(x.g.numero + '|' + x.p.etapa + '|' + x.g.aud); });
    if (fila.length) dias.push({ dia, total: vai.length, sobra: fila.length - vai.length, porEtapa });
  }
  return { ativo: !!cfg.ativo, inicio, porDia: +cfg.porDia || 70, dias, numeros: gs.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));

    // chamada do agendador do banco (sem usuário): confere a chave interna
    if (body.acao === 'regua' || body.acao === 'tribunal-cron' || body.acao === 'lh-sincronizar' || body.acao === 'lh-identificar') {
      const { data } = await adm.from('segredos').select('valor').eq('nome', 'regua_token').maybeSingle();
      if (!data?.valor || req.headers.get('x-regua-token') !== data.valor) return json({ erro: 'não autorizado' }, 401);
      // uma rodada de cada vez (o agendador pode chamar de novo antes de a anterior terminar)
      if (body.acao === 'lh-sincronizar') return json(await comTrava('lh-sincronizar', 600, () => sincronizarLH()));
      if (body.acao === 'lh-identificar') return json(await comTrava('lh-identificar', 120, () => identificarLH(body.teste === true)));
      if (body.acao === 'regua') return json(await comTrava('regua', 300, () => rodarRegua()));
      return json(await comTrava('tribunal', 900, () => sincronizarTribunal()));
    }

    // demais ações: só administradores logados no site
    const publica = Deno.env.get('SUPABASE_ANON_KEY') || 'sb_publishable_0tH0slL5lOQ06uZadSb28A__DYpJs0r';
    const sb = createClient(URL_SB, publica, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: funcao } = await sb.rpc('minha_funcao');
    if (funcao !== 'admin') return json({ erro: 'Só administradores podem usar os avisos por WhatsApp.' }, 403);

    if (body.acao === 'regua-previa') return json(await previa());
    if (body.acao === 'lh-sincronizar') return json(await sincronizarLH());
    if (body.acao === 'lh-identificar') return json(await identificarLH(body.teste !== false));
    if (body.acao === 'tribunal') return json(await sincronizarTribunal());
    if (body.acao === 'regua-modelos') return json({ modelos: MODELOS, etapas: ETAPAS });

    // guarda no cofre a chave pública que o agendador usa para chamar esta função
    if (body.acao === 'regua-preparar') {
      const anon = Deno.env.get('SUPABASE_ANON_KEY') || '';
      if (!anon.startsWith('eyJ')) return json({ erro: 'Não encontrei a chave pública antiga do projeto nesta função.' }, 500);
      const { error } = await adm.from('segredos').upsert({ nome: 'regua_anon', valor: anon, atualizado_por: 'sistema', atualizado_em: new Date().toISOString() });
      if (error) return json({ erro: error.message }, 500);
      return json({ ok: true });
    }

    const key = await chaveLiderHub();
    if (!key) return json({ erro: 'A chave do LiderHub ainda não foi cadastrada. Cadastre em Configurações, na parte Integrações.' }, 400);

    if (body.acao === 'conexoes') {
      const r = await lh(key, 'GET', '/v1/connections');
      if (!r.ok) return json({ erro: 'LiderHub recusou (' + r.status + '): ' + (r.dados?.message || '') }, 502);
      const conexoes = (r.dados?.connections || []).map((c: any) => ({ id: c.id, numero: c.number, status: c.connectionStatus, tipo: c.integration }));
      return json({ conexoes });
    }

    // lista de contatos do workspace (nome e número), para completar telefones que faltam no cadastro
    if (body.acao === 'contatos') {
      const out: { nome: string; numero: string }[] = [];
      for (let page = 1; page <= 200; page++) {
        const r = await lh(key, 'GET', '/v1/contacts?limit=100&page=' + page);
        if (!r.ok) return json({ erro: 'LiderHub recusou (' + r.status + '): ' + (r.dados?.message || ''), parcial: out }, 502);
        for (const c of r.dados?.contacts || []) if (c.contactNumber) out.push({ nome: c.contactName || '', numero: c.contactNumber });
        if (!r.dados?.pagination?.hasNextPage) break;
      }
      return json({ contatos: out });
    }

    // diagnóstico: últimas mensagens da conversa com o número, com o status de entrega no LiderHub
    if (body.acao === 'mensagens') {
      const conexao = String(body.conexao || (await lerConfig()).conexao || '');
      const out: any[] = [], nome = nomeDoNumero(await carregarClientes(), String(body.numero || ''));
      for (const n of variantes(String(body.numero || ''))) {
        const c = await lh(key, 'POST', '/v1/contacts', { connection: conexao, number: n, ...(nome ? { name: nome } : {}) });
        const item: any = { numero: n, existe: !!c.dados?.exist, contato: c.dados?.id || null };
        if (c.dados?.id) {
          const m = await lh(key, 'GET', '/v1/message?limit=5&contact=' + c.dados.id);
          item.mensagens = (m.dados?.messages || []).map((x: any) => ({ id: x.id, texto: String(x.content || '').slice(0, 40), saida: x.outbound, status: x.deliveryStatus, em: x.sentAt || x.createdAt, erro: x.errorDetails || null }));
          if (!m.ok) item.erro = m.status + ' ' + (m.dados?.message || '');
        }
        out.push(item);
      }
      return json({ conexao, nome, resultado: out });
    }

    // lembrete avulso: um número por chamada (o site espaça as chamadas); não repete para o mesmo número e audiência
    if (body.acao === 'avulso') {
      const cfg = await lerConfig(), hoje = hojeMao();
      if (!cfg.conexao) return json({ erro: 'Escolha o número que envia na régua.' }, 400);
      const modelo = String(body.texto || '');
      if (modelo.trim().length < 10) return json({ erro: 'Mensagem vazia.' }, 400);
      const todos = await carregarClientes(), porId = new Map(todos.map((c) => [c.id, c]));
      const cs = (Array.isArray(body.ids) ? body.ids : []).map((i: unknown) => porId.get(String(i))).filter(Boolean) as Cli[];
      if (!cs.length) return json({ erro: 'Cliente não encontrado.' }, 400);
      const c0 = cs[0], via = !numeroBase(c0.contato) && c0.contatoVia ? porId.get(c0.contatoVia) : undefined;
      const numero = numeroBase(c0.contato) || (via ? numeroBase(via.contato) : '');
      if (!numero) return json({ erro: 'Cliente sem telefone.' }, 400);
      if (!c0.audData || c0.audData <= hoje) return json({ erro: 'Audiência já passou.' }, 400);
      // reserva antes de enviar: duas abas ou dois cliques não mandam o mesmo lembrete duas vezes
      const idAviso = await reservarAviso({ numero, clientes: cs.map((c) => c.id), etapa: 'avulso', aud_data: c0.audData });
      if (idAviso === null) return json({ ok: true, pulado: true, numero });
      const g: Grupo = { numero, aud: c0.audData, hora: c0.audHora || '', marcada: '', clientes: cs };
      let r: any;
      try {
        r = await enviarTexto(key, cfg.conexao, numero, nomeDoNumero(todos, numero, cs.map((c) => c.nome).join(' / ')), texto(modelo, g, hoje),
          { agente: cfg.agente, status: cfg.statusAviso, nota: cfg.fichaNota === true ? ficha(cs) : '' });
      } catch (e) { r = { ok: false, semWhats: false, erro: 'Falha no envio: ' + ((e as Error)?.message || e) }; }
      await fecharAviso(idAviso, r.ok ? 'enviado' : r.semWhats ? 'sem_whatsapp' : 'erro', r.ok ? null : r.erro);
      if (r.contato) for (const c of cs) await gravarCampos(c.id, { lhContato: r.contato, lhNumero: r.numero });
      return json({ ok: r.ok, semWhats: r.semWhats, erro: r.ok ? null : r.erro, numero });
    }

    // teste: manda a etapa escolhida, com os dados do primeiro cliente da régua, para o número informado
    if (body.acao === 'regua-teste') {
      const cfg = await lerConfig(), hoje = hojeMao();
      const etapa = ETAPAS.includes(body.etapa) ? body.etapa : 'designacao';
      const todos = await carregarClientes();
      const gs = grupos(todos, hoje).sort((a, b) => a.aud.localeCompare(b.aud));
      if (!gs.length) return json({ erro: 'Nenhum cliente com audiência futura e telefone.' }, 400);
      const conexao = String(body.conexao || cfg.conexao || '');
      if (!conexao) return json({ erro: 'Escolha o número que envia.' }, 400);
      const r = await enviarAviso(key, { ...cfg, conexao, statusAviso: undefined, agente: undefined }, { ...gs[0], numero: numeroBase(body.numero) || String(body.numero || '') }, etapa, hoje, todos);
      await adm.from('avisos_log').insert({ numero: numeroBase(body.numero) || String(body.numero || ''), etapa: 'teste', aud_data: null, status: r.ok ? 'enviado' : 'erro', erro: r.ok ? null : r.erro });
      return json(r);
    }

    return json({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) {
    return json({ erro: 'Erro no servidor: ' + ((e as Error)?.message || e) }, 500);
  }
});
