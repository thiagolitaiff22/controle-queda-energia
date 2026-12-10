// Procuração assinada no ZapSign pelo app de campo (Luz de Volta).
// O token da API fica no Vault (função zapsign_token, só service_role); nunca vai para o app.
// Ações (POST JSON): { acao: 'criar', token, cpf, nome, endereco, fone }  → { doc, url }
//                    { acao: 'status', token, doc }                       → { status, pdf? (base64), nome? }
import { createClient } from "jsr:@supabase/supabase-js@2";

const ZS = "https://api.zapsign.com.br/api/v1";
const MODELO_NOME = ["PROCURACAO", "AMBAR"]; // modelo "PROCURAÇÃO AMBAR" cadastrado no ZapSign
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

let tokenZS = "";
let modelo: { token: string; nome: string; vars: { variable: string; label: string }[] } | null = null;

async function zs(path: string, init: RequestInit = {}) {
  if (!tokenZS) {
    const { data, error } = await sb.rpc("zapsign_token");
    if (error || !data) throw new Error("token do ZapSign não configurado");
    tokenZS = String(data).trim();
  }
  const r = await fetch(ZS + path, { ...init, headers: { Authorization: "Bearer " + tokenZS, "Content-Type": "application/json" } });
  const t = await r.text();
  let j: any = t; try { j = JSON.parse(t); } catch { /* texto */ }
  if (!r.ok) throw new Error(`ZapSign ${r.status}: ${t.slice(0, 300)}`);
  return j;
}
const norm = (s: string) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

async function acharModelo() {
  if (modelo) return modelo;
  let achado: any = null;
  for (let page = 1; page <= 10 && !achado; page++) {
    const d = await zs(`/templates/?page=${page}`);
    const lista: any[] = Array.isArray(d) ? d : (d.results || []);
    achado = lista.find((t) => MODELO_NOME.every((p) => norm(t.name).includes(p))) || null;
    if (Array.isArray(d) || !d.next) break;
  }
  if (!achado) throw new Error('modelo "PROCURAÇÃO AMBAR" não encontrado no ZapSign');
  const det = await zs(`/templates/${achado.token}/`);
  const vars = (det.inputs || []).map((i: any) => ({ variable: String(i.variable || ""), label: String(i.label || "") }));
  modelo = { token: achado.token, nome: achado.name, vars };
  return modelo;
}

function cpfFmt(c: string) { const d = String(c).replace(/\D/g, ""); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : c; }
function hoje() { return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date()); }
function hojeExtenso() { return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "numeric", month: "long", year: "numeric" }).format(new Date()); }

// endereço gravado pelo app: "Logradouro, Número, Bairro, Alvarães/AM, CEP 69475-000"
function partesEnd(e: string) {
  const p = String(e || "").split(",").map((x) => x.trim());
  return { log: p[0] || "", num: p[1] || "", bai: p[2] || "" };
}
function valor(v: { variable: string; label: string }, c: Record<string, string>) {
  const n = norm(v.variable + " " + v.label), e = partesEnd(c.endereco);
  if (/CPF/.test(n)) return cpfFmt(c.cpf);
  if (/\bRG\b|IDENTIDADE/.test(n)) return "";
  if (/NOME/.test(n) && !/MAE|PAI|CONJUGE|TESTEMUNHA|ROGO/.test(n)) return c.nome;
  if (/BAIRRO/.test(n)) return e.bai;
  if (/NUMERO|\bN[O°º]?\b/.test(n) && !/TELEFONE|CPF|RG|CELULAR/.test(n)) return e.num;
  if (/CEP/.test(n)) return "69475-000";
  if (/CIDADE|MUNICIPIO/.test(n)) return "Alvarães";
  if (/\bUF\b|ESTADO\b(?! CIVIL)/.test(n)) return "AM";
  if (/RUA|LOGRADOURO/.test(n)) return e.log;
  if (/ENDERE/.test(n)) return c.endereco;
  if (/TELEFONE|CELULAR|WHATS|FONE/.test(n)) return c.fone;
  if (/EXTENSO/.test(n)) return hojeExtenso();
  if (/DATA|\bDIA\b/.test(n)) return hoje();
  if (/NACIONALIDADE/.test(n)) return "brasileiro(a)";
  return "";
}

async function prospDoToken(token: string) {
  if (!token || token.length < 20) return null;
  const { data } = await sb.from("campo_acessos").select("prosp_id").eq("token", token).eq("ativo", true).limit(1).maybeSingle();
  return data?.prosp_id || null;
}

function base64(buf: ArrayBuffer) {
  const b = new Uint8Array(buf); let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  let b: any = {}; try { b = await req.json(); } catch { return json({ erro: "corpo inválido" }, 400); }
  try {
    const prosp = await prospDoToken(String(b.token || ""));
    if (!prosp) return json({ erro: "acesso inválido" }, 401);

    if (b.acao === "criar") {
      const cpf = String(b.cpf || "").replace(/\D/g, ""), nome = String(b.nome || "").replace(/\s+/g, " ").trim();
      if (cpf.length !== 11 || nome.split(" ").length < 2) return json({ erro: "CPF e nome completo são obrigatórios" }, 400);
      // reaproveita o mesmo documento pendente (evita cobrar de novo) se o cliente ainda não assinou
      const { data: ja } = await sb.from("campo_zapsign").select("doc_token, sign_url, nome").eq("cpf", cpf).eq("prosp_id", prosp).eq("status", "pending")
        .gte("criado_em", new Date(Date.now() - 3 * 864e5).toISOString()).order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (ja && ja.nome === nome) return json({ doc: ja.doc_token, url: ja.sign_url, reaproveitado: true });
      const m = await acharModelo();
      const dados = { cpf, nome, endereco: String(b.endereco || ""), fone: String(b.fone || "").replace(/^\+55\s*/, "") };
      const data = m.vars.filter((v) => v.variable).map((v) => ({ de: v.variable, para: valor(v, dados) }));
      const fone = dados.fone.replace(/\D/g, "");
      const doc = await zs("/models/create-doc/", {
        method: "POST",
        body: JSON.stringify({
          template_id: m.token, signer_name: nome, lang: "pt-br", data,
          signer_phone_country: fone ? "55" : undefined, signer_phone_number: fone || undefined,
          disable_signer_emails: true, send_automatic_email: false, send_automatic_whatsapp: false,
          external_id: "campo-" + cpf, folder_path: "/app-campo/",
          Metadata: [{ key: "cpf", value: cpf }, { key: "prospectador", value: prosp }],
        }),
      });
      const sg = (doc.signers || [])[0] || {};
      // selfie e foto do documento do cliente na hora de assinar; nome travado
      if (sg.token) await zs(`/signers/${sg.token}/`, { method: "POST", body: JSON.stringify({ require_selfie_photo: true, require_document_photo: true, lock_name: true }) }).catch((e) => console.log("signer", String(e)));
      const url = sg.sign_url || (sg.token ? `https://app.zapsign.com.br/verificar/${sg.token}` : "");
      await sb.from("campo_zapsign").insert({ doc_token: doc.token, signer_token: sg.token || null, sign_url: url, prosp_id: prosp, cpf, nome });
      console.log("criado", doc.token, "modelo", m.nome, JSON.stringify(data.map((d) => d.de + "=" + (d.para ? "ok" : "vazio"))));
      return json({ doc: doc.token, url });
    }

    if (b.acao === "status") {
      const docTok = String(b.doc || "");
      const { data: reg } = await sb.from("campo_zapsign").select("doc_token, nome, cpf").eq("doc_token", docTok).eq("prosp_id", prosp).maybeSingle();
      if (!reg) return json({ erro: "documento não encontrado" }, 404);
      const d = await zs(`/docs/${docTok}/`);
      const sg = (d.signers || [])[0] || {};
      const assinado = d.status === "signed" || sg.status === "signed";
      if (!assinado) return json({ status: d.status === "refused" || sg.status === "refused" ? "recusado" : "pendente" });
      if (!d.signed_file) return json({ status: "processando" });
      const r = await fetch(d.signed_file);
      if (!r.ok) return json({ status: "processando" });
      const pdf = base64(await r.arrayBuffer());
      await sb.from("campo_zapsign").update({ status: "signed", assinado_em: sg.signed_at || new Date().toISOString() }).eq("doc_token", docTok);
      return json({ status: "assinado", pdf, nome: "PROCURAÇÃO ASSINADA ZAPSIGN.pdf" });
    }
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    console.log("erro", String(e));
    return json({ erro: String((e as Error).message || e) }, 500);
  }
});
