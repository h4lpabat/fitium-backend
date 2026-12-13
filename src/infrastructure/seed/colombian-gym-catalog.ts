/**
 * Fictitious reference data for a neighborhood gym in Colombia.
 * Every person is invented; emails use the reserved `example.com` domain so
 * they can never reach a real mailbox. Prices are whole Colombian pesos (COP).
 */

export interface CatalogPlan {
  key: PlanKey;
  name: string;
  durationDays: number | null;
  durationMonths: number | null;
  price: number;
}

export type PlanKey =
  | 'DAY_PASS'
  | 'WEEK'
  | 'FORTNIGHT'
  | 'MONTHLY'
  | 'STUDENT_MONTHLY'
  | 'QUARTERLY';

export const CATALOG_PLANS: readonly CatalogPlan[] = [
  {
    key: 'DAY_PASS',
    name: 'Día',
    durationDays: 1,
    durationMonths: null,
    price: 10_000,
  },
  {
    key: 'WEEK',
    name: 'Semana',
    durationDays: 7,
    durationMonths: null,
    price: 30_000,
  },
  {
    key: 'FORTNIGHT',
    name: 'Quincena',
    durationDays: 15,
    durationMonths: null,
    price: 50_000,
  },
  {
    key: 'MONTHLY',
    name: 'Mensual',
    durationDays: null,
    durationMonths: 1,
    price: 85_000,
  },
  {
    key: 'STUDENT_MONTHLY',
    name: 'Mensual estudiante',
    durationDays: null,
    durationMonths: 1,
    price: 70_000,
  },
  {
    key: 'QUARTERLY',
    name: 'Trimestral',
    durationDays: null,
    durationMonths: 3,
    price: 230_000,
  },
];

export type CategoryKey = 'SUPPLEMENTS' | 'DRINKS' | 'SNACKS' | 'ACCESSORIES';

export const CATALOG_CATEGORIES: readonly { key: CategoryKey; name: string }[] =
  [
    { key: 'SUPPLEMENTS', name: 'Suplementos' },
    { key: 'DRINKS', name: 'Bebidas' },
    { key: 'SNACKS', name: 'Snacks' },
    { key: 'ACCESSORIES', name: 'Accesorios' },
  ];

export interface CatalogProduct {
  name: string;
  categoryKey: CategoryKey;
  price: number;
  /** Units received on the first day of the history. */
  initialStock: number;
  /** Restocked back to `initialStock` every 30 days. */
  isRestocked: boolean;
  /** Relative chance of being picked in a counter sale. */
  weight: number;
  maxQuantityPerSale: number;
  isActive: boolean;
}

export const CATALOG_PRODUCTS: readonly CatalogProduct[] = [
  {
    name: 'Proteína whey 2 lb',
    categoryKey: 'SUPPLEMENTS',
    price: 160_000,
    initialStock: 12,
    isRestocked: true,
    weight: 2,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    name: 'Creatina monohidratada 300 g',
    categoryKey: 'SUPPLEMENTS',
    price: 110_000,
    initialStock: 10,
    isRestocked: true,
    weight: 2,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    // Never restocked and with few units: shows up in the low-stock alert.
    name: 'Pre-entreno 30 servicios',
    categoryKey: 'SUPPLEMENTS',
    price: 95_000,
    initialStock: 5,
    isRestocked: false,
    weight: 1,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    name: 'Agua sin gas 600 ml',
    categoryKey: 'DRINKS',
    price: 2_500,
    initialStock: 120,
    isRestocked: true,
    weight: 24,
    maxQuantityPerSale: 3,
    isActive: true,
  },
  {
    name: 'Bebida hidratante 500 ml',
    categoryKey: 'DRINKS',
    price: 4_500,
    initialStock: 80,
    isRestocked: true,
    weight: 16,
    maxQuantityPerSale: 2,
    isActive: true,
  },
  {
    name: 'Bebida energizante 250 ml',
    categoryKey: 'DRINKS',
    price: 5_000,
    initialStock: 48,
    isRestocked: true,
    weight: 8,
    maxQuantityPerSale: 2,
    isActive: true,
  },
  {
    name: 'Batido de proteína 330 ml',
    categoryKey: 'DRINKS',
    price: 9_000,
    initialStock: 30,
    isRestocked: true,
    weight: 8,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    name: 'Barra de proteína',
    categoryKey: 'SNACKS',
    price: 7_000,
    initialStock: 60,
    isRestocked: true,
    weight: 10,
    maxQuantityPerSale: 2,
    isActive: true,
  },
  {
    name: 'Maní con pasas 100 g',
    categoryKey: 'SNACKS',
    price: 4_000,
    initialStock: 40,
    isRestocked: true,
    weight: 6,
    maxQuantityPerSale: 2,
    isActive: true,
  },
  {
    name: 'Bocadillo veleño',
    categoryKey: 'SNACKS',
    price: 1_500,
    initialStock: 50,
    isRestocked: true,
    weight: 6,
    maxQuantityPerSale: 3,
    isActive: true,
  },
  {
    // Never restocked and with few units: shows up in the low-stock alert.
    name: 'Guantes de entrenamiento',
    categoryKey: 'ACCESSORIES',
    price: 45_000,
    initialStock: 4,
    isRestocked: false,
    weight: 1,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    name: 'Shaker 600 ml',
    categoryKey: 'ACCESSORIES',
    price: 18_000,
    initialStock: 15,
    isRestocked: true,
    weight: 2,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    name: 'Toalla deportiva',
    categoryKey: 'ACCESSORIES',
    price: 25_000,
    initialStock: 10,
    isRestocked: true,
    weight: 1,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    // Never restocked and with few units: shows up in the low-stock alert.
    name: 'Candado para locker',
    categoryKey: 'ACCESSORIES',
    price: 20_000,
    initialStock: 3,
    isRestocked: false,
    weight: 1,
    maxQuantityPerSale: 1,
    isActive: true,
  },
  {
    // Discontinued product: kept in the catalog, no stock, not for sale.
    name: 'Termo metálico 1 L',
    categoryKey: 'ACCESSORIES',
    price: 38_000,
    initialStock: 0,
    isRestocked: false,
    weight: 0,
    maxQuantityPerSale: 1,
    isActive: false,
  },
];

/** What happened to each customer, which drives their membership history. */
export type CustomerProfile =
  /** Current member. `renewals` = previous back-to-back monthly memberships. */
  | {
      kind: 'ACTIVE';
      planKey: PlanKey;
      renewals: number;
      payment: 'FULL' | 'INSTALLMENTS_SETTLED' | 'INSTALLMENTS_PENDING';
    }
  /** Former member whose last membership already ended. */
  | { kind: 'EXPIRED'; planKey: PlanKey; leftTheGym: boolean }
  /** Bought a plan and cancelled it the same day. */
  | { kind: 'CANCELLED'; planKey: PlanKey }
  /** Visitor who bought a one-day pass yesterday. */
  | { kind: 'DAY_PASS' };

export interface CatalogCustomer {
  firstName: string;
  lastName: string;
  hasEmail: boolean;
  hasPhone: boolean;
  profile: CustomerProfile;
}

export const CATALOG_CUSTOMERS: readonly CatalogCustomer[] = [
  {
    firstName: 'Andrés Felipe',
    lastName: 'Restrepo Gómez',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 2,
      payment: 'FULL',
    },
  },
  {
    firstName: 'María Camila',
    lastName: 'Rodríguez Ospina',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 2,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Juan Sebastián',
    lastName: 'Martínez Cárdenas',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'QUARTERLY',
      renewals: 0,
      payment: 'INSTALLMENTS_SETTLED',
    },
  },
  {
    firstName: 'Valentina',
    lastName: 'Herrera Londoño',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 1,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Carlos Andrés',
    lastName: 'Gutiérrez Mejía',
    hasEmail: false,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 1,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Daniela',
    lastName: 'Moreno Castaño',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'STUDENT_MONTHLY',
      renewals: 2,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Santiago',
    lastName: 'Ramírez Quintero',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'STUDENT_MONTHLY',
      renewals: 1,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Laura Sofía',
    lastName: 'Jaramillo Ríos',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'QUARTERLY',
      renewals: 0,
      payment: 'INSTALLMENTS_PENDING',
    },
  },
  {
    firstName: 'Jhon Fredy',
    lastName: 'Valencia Arango',
    hasEmail: false,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 0,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Natalia',
    lastName: 'Ortiz Salazar',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'QUARTERLY',
      renewals: 0,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Julián David',
    lastName: 'Muñoz Patiño',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 0,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Paula Andrea',
    lastName: 'Zapata Bedoya',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'FORTNIGHT',
      renewals: 0,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Cristian Camilo',
    lastName: 'Rojas Vargas',
    hasEmail: false,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'FORTNIGHT',
      renewals: 0,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Luisa Fernanda',
    lastName: 'Cárdenas Pineda',
    hasEmail: true,
    hasPhone: false,
    profile: { kind: 'ACTIVE', planKey: 'WEEK', renewals: 0, payment: 'FULL' },
  },
  {
    firstName: 'Diego Alejandro',
    lastName: 'Torres Hurtado',
    hasEmail: true,
    hasPhone: true,
    profile: {
      kind: 'ACTIVE',
      planKey: 'MONTHLY',
      renewals: 1,
      payment: 'FULL',
    },
  },
  {
    firstName: 'Manuela',
    lastName: 'Giraldo Arias',
    hasEmail: true,
    hasPhone: true,
    profile: { kind: 'EXPIRED', planKey: 'MONTHLY', leftTheGym: false },
  },
  {
    firstName: 'Óscar Iván',
    lastName: 'Henao Duque',
    hasEmail: true,
    hasPhone: true,
    profile: { kind: 'EXPIRED', planKey: 'MONTHLY', leftTheGym: true },
  },
  {
    firstName: 'Yesica Paola',
    lastName: 'Montoya Rendón',
    hasEmail: true,
    hasPhone: true,
    profile: { kind: 'EXPIRED', planKey: 'FORTNIGHT', leftTheGym: false },
  },
  {
    firstName: 'Brayan Steven',
    lastName: 'Agudelo Marín',
    hasEmail: false,
    hasPhone: true,
    profile: {
      kind: 'EXPIRED',
      planKey: 'STUDENT_MONTHLY',
      leftTheGym: false,
    },
  },
  {
    firstName: 'Sara Lucía',
    lastName: 'Osorio Franco',
    hasEmail: true,
    hasPhone: true,
    profile: { kind: 'CANCELLED', planKey: 'MONTHLY' },
  },
  {
    firstName: 'Kevin Alexis',
    lastName: 'Cifuentes Lozano',
    hasEmail: false,
    hasPhone: true,
    profile: { kind: 'DAY_PASS' },
  },
];

/** Prefixes of Colombian mobile operators (numbers are invented). */
export const COLOMBIAN_MOBILE_PREFIXES: readonly string[] = [
  '300',
  '301',
  '302',
  '304',
  '305',
  '310',
  '311',
  '312',
  '313',
  '314',
  '315',
  '316',
  '317',
  '318',
  '319',
  '320',
  '321',
  '322',
  '323',
  '350',
  '351',
];

export const CANCELLATION_REASONS = {
  membership: 'La clienta desistió del plan el mismo día de la compra',
  product: 'Producto devuelto por el cliente: estaba vencido',
} as const;
