import { createClient } from "@supabase/supabase-js";

// ==========================================================================
// Tipos e valores padrao da configuracao do site.
// ==========================================================================

export type PhoneEntry = {
  // Numero em formato internacional, so digitos. Ex: 5511999998888
  number: string;
  // Porcentagem do trafego que vai para este numero (0 a 100). A soma dos
  // ativos idealmente da 100; se nao der, a divisao e proporcional mesmo assim.
  percent: number;
  enabled: boolean;
  // Rotulo opcional so pra voce se organizar no painel (ex: "Vendedor 1").
  label?: string;
};

export type SiteConfig = {
  // Ate 4 numeros de WhatsApp para dividir o trafego.
  phones: PhoneEntry[];
  // Mensagem pre-preenchida ao abrir o WhatsApp.
  whatsappMessage: string;
  // ID do Google Ads (ex: "AW-123456789").
  googleAdsId: string;
  // Rotulo da conversao (ex: "AbCdEfGhIj"). Dispara no clique do WhatsApp.
  conversionLabel: string;
  // Nome EXATO da acao de conversao offline no Google Ads. Vai na coluna
  // "Conversion Name" do CSV exportado em /vendas.
  offlineConversionName: string;
  // Formas de pagamento do checkout (extensível — novos métodos entram aqui).
  payments: PaymentMethods;
  // IDs (packageId do Sigma) dos pacotes que NÃO estão à venda neste cliente.
  // Fica aqui no JSONB — não precisa de SQL para ligar/desligar pacotes.
  disabledPackages: string[];
  // IDs dos planos da LANDING (vitrine de preços) que não devem aparecer.
  disabledLandingPlans: string[];
  // Preço (texto livre, ex.: "R$25,00") de cada card da landing, por id.
  // Só os que o cliente editou; os ausentes usam o padrão de LANDING_PLANS.
  landingPrices: Record<string, string>;
  // Preço de VENDA (em centavos) de cada pacote do checkout, por packageId.
  // Só os editados; os ausentes usam o preço padrão de packages.ts.
  packagePrices: Record<string, number>;
};

export type PixProvider = "fastdepix" | "paggone" | "ativopay";

export type PaymentMethods = {
  pix: boolean;
  // Provedor de PIX ativo neste cliente (cada um escolhe no /admin).
  pixProvider: PixProvider;
  // futuros métodos: card?: boolean; boleto?: boolean; ...
};

export const DEFAULT_CONFIG: SiteConfig = {
  phones: [
    { number: "", percent: 100, enabled: false, label: "Número 1" },
    { number: "", percent: 0, enabled: false, label: "Número 2" },
    { number: "", percent: 0, enabled: false, label: "Número 3" },
    { number: "", percent: 0, enabled: false, label: "Número 4" },
  ],
  whatsappMessage: "Olá! Quero testar a PREMIUM TV.",
  googleAdsId: "AW-17909477604",
  conversionLabel: "",
  offlineConversionName: "",
  payments: { pix: false, pixProvider: "fastdepix" },
  disabledPackages: [],
  disabledLandingPlans: [],
  landingPrices: {},
  packagePrices: {},
};

// Converte um preço digitado em reais ("25", "25,90", "R$ 1.299,90") para
// centavos inteiros. Retorna null se vazio/inválido.
export function parseReaisToCents(value: unknown): number | null {
  let t = String(value ?? "")
    .trim()
    .replace(/r\$/gi, "")
    .replace(/\s/g, "");
  if (!t) return null;
  // Se tem vírgula, ela é o decimal e os pontos são milhar.
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

// Extrai o ID do Google Ads (AW-XXXX). Aceita o ID puro OU o snippet inteiro
// colado (ex: <script ... id=AW-123></script>), pegando o primeiro AW-XXXX.
export function sanitizeAdsId(value: unknown): string {
  const s = String(value ?? "").trim();
  const m = s.match(/AW-\d+/i);
  return m ? m[0].toUpperCase() : s;
}

// Normaliza o rotulo da conversao. Aceita "AW-123/AbCdEf" (pega o depois da
// barra) ou apenas "AbCdEf". Remove aspas acidentais.
export function sanitizeConversionLabel(value: unknown): string {
  let s = String(value ?? "").trim().replace(/['"]/g, "");
  if (s.includes("/")) s = s.split("/").pop()!.trim();
  return s;
}

// Mescla o que veio do banco com os defaults, garantindo formato correto.
export function normalizeConfig(raw: Partial<SiteConfig> | null | undefined): SiteConfig {
  const merged = { ...DEFAULT_CONFIG, ...(raw ?? {}) };
  const phones = Array.isArray(raw?.phones) ? raw!.phones : DEFAULT_CONFIG.phones;
  const normalizedPhones: PhoneEntry[] = [];
  for (let i = 0; i < 4; i++) {
    const p = (phones[i] ?? {}) as Partial<PhoneEntry> & { weight?: number };
    // Aceita "percent" (novo) e migra "weight" (antigo). Limita a 0..100.
    const rawPct = p.percent ?? p.weight;
    const pct = Number.isFinite(Number(rawPct)) ? Math.min(100, Math.max(0, Number(rawPct))) : 0;
    normalizedPhones.push({
      number: String(p.number ?? "").replace(/\D/g, ""),
      percent: pct,
      enabled: Boolean(p.enabled),
      label: p.label ?? `Número ${i + 1}`,
    });
  }
  // Formas de pagamento: aceita o objeto novo (payments.pix) e migra o
  // formato antigo (pixEnabled) automaticamente.
  const legacyPix = (raw as { pixEnabled?: unknown } | null | undefined)?.pixEnabled;
  const rawProvider = (merged.payments as { pixProvider?: unknown } | undefined)?.pixProvider;
  const pixProvider: PixProvider =
    rawProvider === "paggone" ? "paggone" : rawProvider === "ativopay" ? "ativopay" : "fastdepix";
  const payments: PaymentMethods = {
    pix: Boolean(merged.payments?.pix ?? legacyPix ?? false),
    pixProvider,
  };

  // Listas de IDs (strings) sem duplicatas nem vazios.
  const toIdList = (v: unknown): string[] =>
    Array.isArray(v)
      ? Array.from(
          new Set(
            v.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0)
          )
        )
      : [];

  const disabledPackages = toIdList(merged.disabledPackages);
  const disabledLandingPlans = toIdList(merged.disabledLandingPlans);

  // Mapa id → texto (preços da landing). Mantém só chaves e valores não vazios.
  const landingPrices: Record<string, string> = {};
  if (merged.landingPrices && typeof merged.landingPrices === "object") {
    for (const [k, v] of Object.entries(merged.landingPrices)) {
      const key = String(k).trim();
      const val = String(v ?? "").trim();
      if (key && val) landingPrices[key] = val.slice(0, 40);
    }
  }

  // Mapa packageId → centavos (> 0). Ignora valores inválidos.
  const packagePrices: Record<string, number> = {};
  if (merged.packagePrices && typeof merged.packagePrices === "object") {
    for (const [k, v] of Object.entries(merged.packagePrices)) {
      const key = String(k).trim();
      const n = Number(v);
      if (key && Number.isFinite(n) && n > 0) packagePrices[key] = Math.round(n);
    }
  }

  return {
    ...merged,
    googleAdsId: sanitizeAdsId(merged.googleAdsId),
    conversionLabel: sanitizeConversionLabel(merged.conversionLabel),
    offlineConversionName: String(merged.offlineConversionName ?? "").trim(),
    payments,
    disabledPackages,
    disabledLandingPlans,
    landingPrices,
    packagePrices,
    phones: normalizedPhones,
  };
}

// ==========================================================================
// Clientes Supabase
// ==========================================================================

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Evita o cache de fetch do Next/Vercel: sempre le o valor mais recente do
// Supabase (senao, ao trocar a config no /admin, o front continua servindo o
// valor antigo ate o cache expirar).
const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: "no-store" });

function readClient() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
    global: { fetch: noStoreFetch },
  });
}

function writeClient() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return null;
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
    global: { fetch: noStoreFetch },
  });
}

// Client de escrita (service_role) para outros módulos do servidor.
export function getServiceClient() {
  return writeClient();
}

// ==========================================================================
// Leitura / gravacao da configuracao
// ==========================================================================

// Le a configuracao. Roda APENAS no servidor (Server Components / rotas), entao
// prefere a chave service_role e cai para a anon como fallback. Assim o front
// nao depende da chave anon estar configurada. Se nada estiver disponivel ou
// der erro, devolve os defaults pra o site nunca quebrar.
export async function getConfig(): Promise<SiteConfig> {
  const client = writeClient() ?? readClient();
  if (!client) return DEFAULT_CONFIG;
  try {
    const { data, error } = await client
      .from("site_config")
      .select("data")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return normalizeConfig((data?.data as Partial<SiteConfig>) ?? null);
  } catch {
    return DEFAULT_CONFIG;
  }
}

// ==========================================================================
// Leads (visitantes que concluiram o fluxo de chat)
// ==========================================================================

export type LeadInput = {
  id: string;
  device?: string;
  path?: string[];
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  fbclid?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  referrer?: string;
  user_agent?: string;
};

function clip(v: unknown, max = 500): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

// Grava um lead usando a chave service_role (apenas no servidor).
export async function insertLead(lead: LeadInput): Promise<{ ok: boolean; error?: string }> {
  const client = writeClient();
  if (!client) return { ok: false, error: "Supabase não configurado." };
  if (!lead?.id) return { ok: false, error: "ID ausente." };

  const row = {
    id: clip(lead.id, 64),
    device: clip(lead.device),
    path: Array.isArray(lead.path) ? lead.path.slice(0, 20) : null,
    gclid: clip(lead.gclid, 2000),
    gbraid: clip(lead.gbraid, 2000),
    wbraid: clip(lead.wbraid, 2000),
    fbclid: clip(lead.fbclid, 2000),
    utm_source: clip(lead.utm_source),
    utm_medium: clip(lead.utm_medium),
    utm_campaign: clip(lead.utm_campaign),
    utm_content: clip(lead.utm_content),
    utm_term: clip(lead.utm_term),
    referrer: clip(lead.referrer, 2000),
    user_agent: clip(lead.user_agent, 1000),
  };

  const { error } = await client.from("leads").upsert(row, { onConflict: "id" });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export type SaveResult = { ok: true } | { ok: false; error: string };

// Grava a configuracao usando a chave service_role (apenas no servidor).
export async function saveConfig(config: SiteConfig): Promise<SaveResult> {
  const client = writeClient();
  if (!client) {
    return {
      ok: false,
      error:
        "Supabase não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
    };
  }
  const clean = normalizeConfig(config);
  const { error } = await client
    .from("site_config")
    .upsert({ id: 1, data: clean, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// ==========================================================================
// Vendas (recuperar um lead pelo codigo e registrar a venda)
// ==========================================================================

export type Lead = {
  id: string;
  device: string | null;
  path: string[] | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  fbclid: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  referrer: string | null;
  user_agent: string | null;
  created_at: string | null;
  sold: boolean | null;
  sale_value: number | null;
  currency: string | null;
  sold_at: string | null;
};

const LEAD_COLUMNS =
  "id, device, path, gclid, gbraid, wbraid, fbclid, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer, user_agent, created_at, sold, sale_value, currency, sold_at";

// Busca um lead pelo codigo (id). Roda apenas no servidor.
export async function getLead(id: string): Promise<Lead | null> {
  const client = writeClient();
  if (!client || !id) return null;
  const code = id.trim();
  const { data, error } = await client
    .from("leads")
    .select(LEAD_COLUMNS)
    .eq("id", code)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as Lead;
}

export type SaleInput = {
  id: string;
  sold: boolean;
  value?: number | null;
  currency?: string;
  soldAt?: string; // ISO
};

// Registra (ou desfaz) a venda de um lead.
export async function updateLeadSale(
  input: SaleInput
): Promise<{ ok: boolean; error?: string }> {
  const client = writeClient();
  if (!client) return { ok: false, error: "Supabase não configurado." };
  const code = String(input.id ?? "").trim();
  if (!code) return { ok: false, error: "Código ausente." };

  const row: Record<string, unknown> = {
    sold: Boolean(input.sold),
    sale_value: input.sold ? (Number.isFinite(Number(input.value)) ? Number(input.value) : null) : null,
    currency: input.sold ? (input.currency || "BRL") : null,
    sold_at: input.sold ? (input.soldAt || new Date().toISOString()) : null,
  };

  const { error } = await client.from("leads").update(row).eq("id", code);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// Lista os leads vendidos (com gclid) para exportar ao Google Ads.
// Filtra por data da venda (sold_at) quando informado.
export async function listSoldLeads(opts: {
  from?: string;
  to?: string;
  onlyWithGclid?: boolean;
}): Promise<Lead[]> {
  const client = writeClient();
  if (!client) return [];
  let query = client
    .from("leads")
    .select(LEAD_COLUMNS)
    .eq("sold", true)
    .order("sold_at", { ascending: true })
    .limit(5000);

  if (opts.from) query = query.gte("sold_at", opts.from);
  if (opts.to) query = query.lte("sold_at", opts.to);

  const { data, error } = await query;
  if (error || !data) return [];
  let rows = data as unknown as Lead[];
  if (opts.onlyWithGclid) rows = rows.filter((r) => r.gclid);
  return rows;
}
