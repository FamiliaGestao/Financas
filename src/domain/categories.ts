import type { CategoryKind, ManagementClass } from "./types";

export interface DefaultCategorySeed {
  key: string;
  name: string;
  kind: CategoryKind;
  managementClass: ManagementClass;
  isProtected: boolean;
}

/**
 * Categorias iniciais especificadas na Seção 17.
 */
export const DEFAULT_EXPENSE_CATEGORIES: readonly DefaultCategorySeed[] = [
  { key: "moradia", name: "Moradia", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "utilidades", name: "Água, energia e internet", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "alimentacao", name: "Alimentação", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "supermercado", name: "Supermercado", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "transporte", name: "Transporte", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "combustivel", name: "Combustível", kind: "expense", managementClass: "adjustable", isProtected: false },
  { key: "saude", name: "Saúde", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "educacao", name: "Educação", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "lazer", name: "Lazer", kind: "expense", managementClass: "flexible", isProtected: false },
  { key: "restaurantes", name: "Restaurantes e delivery", kind: "expense", managementClass: "flexible", isProtected: false },
  { key: "compras_pessoais", name: "Compras pessoais", kind: "expense", managementClass: "flexible", isProtected: false },
  { key: "assinaturas", name: "Assinaturas", kind: "expense", managementClass: "adjustable", isProtected: false },
  { key: "pets", name: "Pets", kind: "expense", managementClass: "adjustable", isProtected: false },
  { key: "manutencao", name: "Manutenção", kind: "expense", managementClass: "adjustable", isProtected: false },
  { key: "impostos", name: "Impostos", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "dividas", name: "Dívidas", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "financiamentos", name: "Financiamentos", kind: "expense", managementClass: "essential", isProtected: true },
  { key: "projetos", name: "Projetos", kind: "expense", managementClass: "flexible", isProtected: false },
  { key: "outros", name: "Outros", kind: "expense", managementClass: "flexible", isProtected: false },
];

export const DEFAULT_INCOME_CATEGORIES: readonly DefaultCategorySeed[] = [
  { key: "salario", name: "Salário", kind: "income", managementClass: "essential", isProtected: false },
  { key: "pro_labore", name: "Pró-labore", kind: "income", managementClass: "essential", isProtected: false },
  { key: "comissao", name: "Comissão", kind: "income", managementClass: "adjustable", isProtected: false },
  { key: "renda_extra", name: "Trabalhos adicionais", kind: "income", managementClass: "flexible", isProtected: false },
  { key: "rendimentos", name: "Rendimentos", kind: "income", managementClass: "extraordinary", isProtected: false },
  { key: "outras_receitas", name: "Outras receitas", kind: "income", managementClass: "extraordinary", isProtected: false },
];
