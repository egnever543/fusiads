"use client";

import { useFormState, useFormStatus } from "react-dom";
import { saveConfigAction, type SaveState } from "./actions";
import type { SiteConfig } from "@/lib/config";
import { packages, formatPrice, effectivePriceCents, type Package } from "@/lib/packages";
import { LANDING_PLANS, effectiveLandingPrice } from "@/lib/landing-plans";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-green-600 px-6 py-2.5 font-semibold text-white transition hover:bg-green-700 disabled:opacity-60"
    >
      {pending ? "Salvando..." : "Salvar configuração"}
    </button>
  );
}

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-slate-500";

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

// Uma combinação de plano (telas + adulto) com suas durações. Cada linha tem
// o checkbox "à venda" e o preço editável (R$) daquele pacote.
function PackageGroup({
  title,
  items,
  disabled,
  prices,
}: {
  title: string;
  items: Package[];
  disabled: string[];
  prices: Record<string, number>;
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="text-sm font-medium text-slate-700">{title}</p>
      <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {items
          .slice()
          .sort((a, b) => a.months - b.months)
          .map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  name={`pkg_${p.id}`}
                  defaultChecked={!disabled.includes(p.id)}
                  className="h-4 w-4"
                />
                <span>{p.durationLabel}</span>
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-slate-400">R$</span>
                <input
                  name={`pkg_price_${p.id}`}
                  defaultValue={formatPrice(effectivePriceCents(p, prices))}
                  inputMode="decimal"
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm text-slate-900 outline-none focus:border-slate-500"
                />
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}

export default function AdminForm({
  initial,
  secrets,
}: {
  initial: SiteConfig;
  secrets: { fastdepix: boolean; paggone: boolean; ativopay: boolean };
}) {
  const [state, formAction] = useFormState<SaveState, FormData>(saveConfigAction, {});
  const disabled = initial.disabledPackages;
  const disabledLanding = initial.disabledLandingPlans;
  const prices = initial.packagePrices;
  const group = (telas: 1 | 2, adult: boolean) =>
    packages.filter((p) => p.telas === telas && p.adult === adult);

  return (
    <form action={formAction} className="space-y-6">
      {/* --- Numeros de WhatsApp --- */}
      <Card
        title="Números de WhatsApp (divisão de tráfego)"
        hint="Até 4 números. A % define quanto do tráfego vai para cada um (ex: 70 e 30 = 70% e 30%). A soma dos ativos deve dar 100%. Use o formato internacional só com dígitos: 55 + DDD + número."
      >
        {initial.phones.map((phone, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Número {i + 1}</span>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  name={`phone_${i}_enabled`}
                  defaultChecked={phone.enabled}
                  className="h-4 w-4"
                />
                Ativo
              </label>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-500">Apelido</label>
                <input name={`phone_${i}_label`} defaultValue={phone.label} className={inputClass} />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs text-slate-500">Número (ex: 5511999998888)</label>
                <input
                  name={`phone_${i}_number`}
                  defaultValue={phone.number}
                  inputMode="numeric"
                  placeholder="5511999998888"
                  className={inputClass}
                  onInput={(e) => {
                    // Marca "Ativo" automaticamente ao digitar um número.
                    const form = e.currentTarget.form;
                    const cb = form?.elements.namedItem(
                      `phone_${i}_enabled`
                    ) as HTMLInputElement | null;
                    if (cb && e.currentTarget.value.replace(/\D/g, "")) {
                      cb.checked = true;
                    }
                  }}
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-xs text-slate-500">% do tráfego</label>
                <input
                  name={`phone_${i}_percent`}
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={phone.percent}
                  className={inputClass}
                />
              </div>
            </div>
          </div>
        ))}
        <div>
          <label className="block text-sm font-medium text-slate-700">Mensagem pré-preenchida</label>
          <input name="whatsappMessage" defaultValue={initial.whatsappMessage} className={inputClass} />
        </div>
      </Card>

      {/* --- Google Ads --- */}
      <Card
        title="Google Ads"
        hint="A conversão é disparada quando o visitante conclui o fluxo de chat (WhatsApp)."
      >
        <div>
          <label className="block text-sm font-medium text-slate-700">ID do Google Ads (ex: AW-123456789)</label>
          <input name="googleAdsId" defaultValue={initial.googleAdsId} placeholder="AW-123456789" className={inputClass} />
          <p className="mt-1 text-xs text-slate-500">
            Pode colar só o ID ou o snippet inteiro do Google — o sistema extrai o AW- sozinho.
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Rótulo da conversão (opcional)</label>
          <input name="conversionLabel" defaultValue={initial.conversionLabel} placeholder="AbCdEfGhIjKl" className={inputClass} />
          <p className="mt-1 text-xs text-slate-500">
            Só necessário para registrar a conversão no clique. Fica em Google Ads → Conversões → sua ação (o código depois da barra em “AW-123/AbCd…”).
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Nome da conversão offline</label>
          <input
            name="offlineConversionName"
            defaultValue={initial.offlineConversionName}
            placeholder="Ex: Venda WhatsApp"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-slate-500">
            Usado no CSV da página <strong>/vendas</strong>. Precisa ser <strong>idêntico</strong> ao nome da ação de conversão offline (por importação) que você cria no Google Ads.
          </p>
        </div>
      </Card>

      {/* --- Formas de pagamento (checkout de renovação) --- */}
      <Card
        title="Formas de pagamento (checkout)"
        hint="Usadas na página /checkout/[usuario]. As chaves ficam guardadas de forma segura no Supabase, lidas só no servidor."
      >
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="payment_pix" defaultChecked={initial.payments.pix} className="h-4 w-4" />
          PIX ativo no checkout
        </label>

        <div>
          <label className="block text-sm font-medium text-slate-700">Provedor de PIX</label>
          <select name="payment_provider" defaultValue={initial.payments.pixProvider} className={inputClass}>
            <option value="fastdepix">FastDePix</option>
            <option value="paggone">paggOne</option>
            <option value="ativopay">AtivoPay</option>
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Escolha qual gateway gera o PIX neste cliente. Preencha abaixo o token do provedor escolhido.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Token da FastDePix{" "}
            <span className={secrets.fastdepix ? "text-green-600" : "text-slate-400"}>
              ({secrets.fastdepix ? "configurado" : "não configurado"})
            </span>
          </label>
          <input
            type="password"
            name="fastdepix_token"
            autoComplete="off"
            placeholder={secrets.fastdepix ? "•••••••• (deixe em branco para manter)" : "cole o token aqui"}
            className={inputClass}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Token da paggOne{" "}
            <span className={secrets.paggone ? "text-green-600" : "text-slate-400"}>
              ({secrets.paggone ? "configurado" : "não configurado"})
            </span>
          </label>
          <input
            type="password"
            name="paggone_token"
            autoComplete="off"
            placeholder={secrets.paggone ? "•••••••• (deixe em branco para manter)" : "cole o token aqui"}
            className={inputClass}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Token da AtivoPay{" "}
            <span className={secrets.ativopay ? "text-green-600" : "text-slate-400"}>
              ({secrets.ativopay ? "configurado" : "não configurado"})
            </span>
          </label>
          <input
            type="password"
            name="ativopay_token"
            autoComplete="off"
            placeholder={secrets.ativopay ? "•••••••• (deixe em branco para manter)" : "cole o token aqui"}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-slate-500">
            Chaves guardadas no Supabase (tabela protegida), lidas só no servidor. Deixe em branco para não alterar.
          </p>
        </div>
      </Card>

      {/* --- Planos exibidos na landing (vitrine de preços) --- */}
      <Card
        title="Planos exibidos no site (landing)"
        hint="Marque os cards de preço que quer mostrar na página inicial e ajuste o preço de cada um. Os desmarcados somem da seção 'Escolha Seu Plano'."
      >
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          {LANDING_PLANS.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  name={`landing_${p.id}`}
                  defaultChecked={!disabledLanding.includes(p.id)}
                  className="h-4 w-4"
                />
                <span>{p.title}</span>
              </label>
              <input
                name={`landing_price_${p.id}`}
                defaultValue={effectiveLandingPrice(p, initial.landingPrices)}
                placeholder={p.price}
                className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm text-slate-900 outline-none focus:border-slate-500"
              />
            </div>
          ))}
          <p className="text-xs text-slate-500">
            O preço do card é texto livre (ex.: <strong>R$25,00</strong>). Isso é só
            vitrine — não cobra nada, os botões levam ao WhatsApp.
          </p>
        </div>
      </Card>

      {/* --- Pacotes à venda --- */}
      <Card
        title="Pacotes à venda"
        hint="Marque os pacotes que quer vender e defina o preço (R$) de cada um — esse é o valor REAL cobrado no PIX. Os desmarcados somem do checkout. Não precisa rodar SQL."
      >
        <PackageGroup title="1 tela · sem +18" items={group(1, false)} disabled={disabled} prices={prices} />
        <PackageGroup title="2 telas · sem +18" items={group(2, false)} disabled={disabled} prices={prices} />
        <PackageGroup title="1 tela · com +18" items={group(1, true)} disabled={disabled} prices={prices} />
        <PackageGroup title="2 telas · com +18" items={group(2, true)} disabled={disabled} prices={prices} />
      </Card>

      <div className="flex items-center gap-4">
        <SubmitButton />
        {state.ok && <span className="text-sm text-green-700">Salvo com sucesso!</span>}
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
