import { isAuthenticated } from "@/lib/auth";
import { getConfig, listSoldLeads } from "@/lib/config";
import { listPaidRenewals } from "@/lib/renewals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ==========================================================================
// Feed de conversões offline do Google Ads (importação agendada por HTTPS).
// A cada chamada devolve, na janela pedida (padrão: últimas 24h), DUAS fontes
// unidas num CSV só:
//   1) renovações PAGAS pelo checkout PIX (tabela renewals);
//   2) vendas marcadas manualmente no painel /vendas (tabela leads, sold=true).
// O Google Ads baixa este .csv periodicamente (HTTP Basic Auth) e credita a
// conversão pelo clique (gclid/gbraid/wbraid). A deduplicação é por Order ID.
// ==========================================================================

// Formata um instante (UTC) no fuso do Brasil, com o offset no próprio texto
// (ex: "2026-08-22 11:00:00-03:00"). O Google aceita o fuso na coluna.
function fmtTimeBR(iso: string | null): string {
  if (!iso) return "";
  const utc = new Date(iso);
  const br = new Date(utc.getTime() - 3 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${br.getUTCFullYear()}-${p(br.getUTCMonth() + 1)}-${p(br.getUTCDate())} ` +
    `${p(br.getUTCHours())}:${p(br.getUTCMinutes())}:${p(br.getUTCSeconds())}-03:00`
  );
}

function csvEscape(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// Confere a senha vinda por HTTP Basic (usuario:senha). O Google Ads envia
// usuario/senha; aqui a SENHA precisa ser igual ao EXPORT_TOKEN (o usuario
// pode ser qualquer coisa).
function basicPasswordOk(request: Request, expected?: string): boolean {
  if (!expected) return false;
  const h = request.headers.get("authorization") || "";
  if (!h.toLowerCase().startsWith("basic ")) return false;
  try {
    const decoded = Buffer.from(h.slice(6), "base64").toString("utf8");
    const pass = decoded.slice(decoded.indexOf(":") + 1);
    return pass === expected;
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);

  // Autoriza de 3 formas: login (download manual), token na URL, ou
  // usuario/senha HTTP Basic (usado pelo agendamento do Google Ads).
  const envToken = process.env.EXPORT_TOKEN;
  const token = url.searchParams.get("token");
  const authorized =
    isAuthenticated() ||
    (Boolean(envToken) && token === envToken) ||
    basicPasswordOk(request, envToken);
  if (!authorized) {
    return new Response("Não autenticado", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="conversions"' },
    });
  }

  // Janela de tempo. Prioridade: datas explícitas (from/to) > ?days= > ?hours=.
  // Sem nenhum parâmetro, usa as últimas 24h (recomendado pelo Google para o
  // agendamento — a deduplicação por Order ID evita contar duas vezes).
  const fromRaw = url.searchParams.get("from") || undefined;
  const toRaw = url.searchParams.get("to") || undefined;
  const daysRaw = url.searchParams.get("days");
  const hoursRaw = url.searchParams.get("hours");

  let from = fromRaw ? `${fromRaw}T00:00:00.000Z` : undefined;
  const to = toRaw ? `${toRaw}T23:59:59.999Z` : undefined;
  if (!from) {
    const days = Number(daysRaw);
    const hours = Number(hoursRaw);
    if (daysRaw && Number.isFinite(days) && days > 0) {
      from = new Date(Date.now() - days * 86400000).toISOString();
    } else if (hoursRaw && Number.isFinite(hours) && hours > 0) {
      from = new Date(Date.now() - hours * 3600000).toISOString();
    } else {
      // Padrão: últimas 24h.
      from = new Date(Date.now() - 24 * 3600000).toISOString();
    }
  }

  const config = await getConfig();
  const conversionName = config.offlineConversionName || "Conversão Offline";

  // Busca as duas fontes em paralelo, na mesma janela.
  const [paid, soldLeads] = await Promise.all([
    listPaidRenewals({ from, to, onlyWithClickId: true }),
    listSoldLeads({ from, to, onlyWithGclid: false }),
  ]);

  // Normaliza tudo numa lista só.
  type Entry = {
    gclid: string;
    gbraid: string;
    wbraid: string;
    time: string | null;
    value: string;
    orderId: string;
  };
  const entries: Entry[] = [];

  for (const r of paid) {
    entries.push({
      gclid: r.gclid ?? "",
      gbraid: r.gbraid ?? "",
      wbraid: r.wbraid ?? "",
      time: r.renewed_at,
      value: Number.isFinite(Number(r.amount)) ? Number(r.amount).toFixed(2) : "",
      orderId: String(r.transaction_id),
    });
  }

  for (const l of soldLeads) {
    // Só conta a venda manual se o lead tiver algum identificador de clique.
    if (!(l.gclid || l.gbraid || l.wbraid)) continue;
    entries.push({
      gclid: l.gclid ?? "",
      gbraid: l.gbraid ?? "",
      wbraid: l.wbraid ?? "",
      time: l.sold_at,
      value: Number.isFinite(Number(l.sale_value)) ? Number(l.sale_value).toFixed(2) : "",
      orderId: String(l.id),
    });
  }

  // Cabeçalho como PRIMEIRA linha. As colunas seguem o guia; o Google deixa
  // mapear na importação, então os nomes não precisam bater exatamente.
  const header = [
    "Google Click ID",
    "GBRAID",
    "WBRAID",
    "Conversion Name",
    "Conversion Time",
    "Conversion Value",
    "Conversion Currency",
    "Email",
    "Phone Number",
    "Order ID",
  ];
  const lines: string[] = [header.join(",")];

  // Deduplica por Order ID (o Google também deduplica por ele). As duas fontes
  // usam IDs de espaços diferentes (transaction_id vs código PT-XXXX do lead),
  // então não colidem — mas o Set garante que nada entre duas vezes.
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.orderId && seen.has(e.orderId)) continue;
    if (e.orderId) seen.add(e.orderId);
    lines.push(
      [
        csvEscape(e.gclid),
        csvEscape(e.gbraid),
        csvEscape(e.wbraid),
        csvEscape(conversionName),
        csvEscape(fmtTimeBR(e.time)),
        csvEscape(e.value),
        csvEscape("BRL"),
        "", // Email (hash SHA-256) — não coletado neste funil.
        "", // Phone Number (hash SHA-256) — não coletado neste funil.
        csvEscape(e.orderId), // Order ID (deduplicação do Google).
      ].join(",")
    );
  }

  // Sem vendas na janela: inclui UMA linha de exemplo para o Google Ads
  // conseguir detectar o esquema ao conectar. O gclid falso não casa com
  // nenhum clique, então não credita conversão. Some quando houver vendas.
  if (lines.length === 1) {
    lines.push(
      [
        csvEscape("EXEMPLO_SEM_VENDAS"),
        "",
        "",
        csvEscape(conversionName),
        csvEscape(fmtTimeBR(new Date().toISOString())),
        csvEscape("1.00"),
        csvEscape("BRL"),
        "",
        "",
        csvEscape("EXEMPLO-0001"),
      ].join(",")
    );
  }

  // CRLF é o mais compatível com o Google.
  const csv = lines.join("\r\n") + "\r\n";
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="conversoes-google-ads-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
