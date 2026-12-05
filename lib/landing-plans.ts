// Planos exibidos na seção de preços da landing (apenas vitrine — os botões
// levam ao fluxo de WhatsApp, não ao checkout). Ids estáveis para permitir
// ligar/desligar cada card pelo /admin (guardado no site_config, sem SQL).
export type LandingPlan = {
  id: string;
  title: string;
  price: string;
};

export const LANDING_PLANS: LandingPlan[] = [
  { id: "mensal", title: "Plano Mensal", price: "R$25,00" },
  { id: "semestral", title: "Plano Semestral", price: "R$100,00" },
  { id: "anual", title: "Plano Anual", price: "R$150,00" },
];

// Preço exibido no card: usa o override do cliente (config) se houver, senão
// o preço padrão.
export function effectiveLandingPrice(
  plan: LandingPlan,
  overrides?: Record<string, string> | null
): string {
  const o = overrides?.[plan.id];
  return o && o.trim() ? o : plan.price;
}
