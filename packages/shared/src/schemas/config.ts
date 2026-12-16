import { z } from 'zod';

// ==========================================
// 1. Configuración de Empresa (Company Profile)
// ==========================================
export const updateCompanySchema = z.object({
  legalName: z.string().trim().min(2, 'La razón social debe tener al menos 2 caracteres').max(150),
  tradeName: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  rif: z.string().trim().regex(
    /^[JVEGPCjvegpc]-?[0-9]{6,9}-?[0-9]$/,
    'El formato del RIF debe ser válido (ej. J-12345678-9, J-123456-7 o V-12345678-9)'
  ),
  fiscalAddress: z.string().trim().min(5, 'La dirección fiscal es obligatoria'),
  phone: z.string().trim().max(30).optional().nullable().or(z.literal('')),
  email: z.string().trim().email('Correo electrónico no válido').optional().nullable().or(z.literal('')),
  isSpecialTaxpayer: z.coerce.boolean().default(true),
  ivaRetentionRate: z.coerce.number().min(0).max(100).default(75.0),
  currencyBase: z.enum(['USD', 'VES']).default('USD'),
  currencySecondary: z.enum(['USD', 'VES']).default('VES'),
  reportCurrency: z.enum(['VES', 'USD', 'BOTH']).default('BOTH'),
  showLogoInReports: z.coerce.boolean().default(true),
  reportLogoType: z.enum(['default', 'custom']).default('default'),
  customLogoUrl: z.string().optional().nullable().or(z.literal('')),
  autoSyncBcv: z.coerce.boolean().default(true),
});

export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

// ==========================================
// 1.1 Configuración de Correo Electrónico (SMTP de Empresa)
// ==========================================
export const companySmtpConfigSchema = z.object({
  smtpHost: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  smtpPort: z.coerce.number().int().min(1).max(65535).default(587).optional().nullable(),
  smtpUser: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  smtpPassword: z.string().max(300).optional().nullable().or(z.literal('')),
  smtpFromName: z.string().trim().max(150).optional().nullable().or(z.literal('')),
  smtpSecure: z.enum(['tls', 'ssl', 'none']).default('tls'),
  smtpEnabled: z.coerce.boolean().default(false),
});

export type CompanySmtpConfigInput = z.infer<typeof companySmtpConfigSchema>;

export interface CompanySmtpConfigResponse {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpFromName: string;
  smtpSecure: 'tls' | 'ssl' | 'none';
  smtpEnabled: boolean;
  hasPasswordConfigured: boolean;
  isUsingEnvFallback: boolean;
}

// ==========================================
// 2. Sucursales (Branches)
// ==========================================
export const branchSchema = z.object({
  code: z.string().min(2, 'El código debe tener al menos 2 caracteres').max(20),
  name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  address: z.string().max(255).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  isMain: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type BranchInput = z.infer<typeof branchSchema>;

export const updateBranchSchema = branchSchema.partial();
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

// ==========================================
// 3. Depósitos / Almacenes (Warehouses)
// ==========================================
export const warehouseSchema = z.object({
  branchId: z.string().regex(/^[a-zA-Z0-9]{8}-[a-zA-Z0-9]{4}-[a-zA-Z0-9]{4}-[a-zA-Z0-9]{4}-[a-zA-Z0-9]{12}$/, 'ID de sucursal requerido'),
  code: z.string().min(2, 'El código debe tener al menos 2 caracteres').max(20),
  name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  isDefault: z.boolean().default(false),
  isDefaultSales: z.boolean().default(false),
  isDefaultPurchases: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export type WarehouseInput = z.infer<typeof warehouseSchema>;

export const updateWarehouseSchema = warehouseSchema.partial();
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;

// ==========================================
// 4. Reglas de Negocio (Business Rules)
// ==========================================
export const updateBusinessRulesSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  allowCreditSales: z.boolean().default(true),
  requireApprovalDiscount: z.boolean().default(true),
  maxDiscountAllowed: z.number().min(0).max(100).default(10.0),
  posInvoiceMode: z.enum(['normal_printer', 'fiscal_printer', 'electronic']).default('normal_printer'),
  salesInvoiceMode: z.enum(['fiscal_printer', 'free_form', 'no_fiscal']).default('free_form'),
  taxAffectsFinalPrice: z.boolean().default(true),
  enforceCreditLimit: z.boolean().default(true),
  requireApprovalCreditExceeded: z.boolean().default(true),
  allowNegativeStock: z.boolean().default(true),
  requireApprovalNegativeStock: z.boolean().default(true),
  retentionPeriodYears: z.number().int().min(5, 'El período mínimo de auditoría fiscal es de 5 años').default(5),
  compositeCostSource: z.enum(['COST_PRICE', 'SALE_PRICE']).default('COST_PRICE'),
  showRawMaterialsInPos: z.boolean().default(false),
  salesBookSource: z.enum(['INVOICES', 'FISCAL_Z']).default('INVOICES'),
  requireApprovalDuplicateZ: z.boolean().default(true),
});

export type UpdateBusinessRulesInput = z.infer<typeof updateBusinessRulesSchema>;

// ==========================================
// 5. Licenciamiento & Hardware Fingerprint
// ==========================================
export const licenseActivationSchema = z.object({
  licenseKey: z.string().min(16, 'La clave de activación debe tener al menos 16 caracteres'),
  hardwareFingerprint: z.string().min(8, 'Identificador de hardware requerido'),
});

export type LicenseActivationInput = z.infer<typeof licenseActivationSchema>;

export interface LicenseCostItem {
  concept: string;
  category: 'TYPE' | 'USERS' | 'BRANCHES' | 'MODULES' | 'SUPPORT' | 'CUSTOM' | 'DISCOUNT';
  quantity?: number;
  unitPrice?: number;
  subtotal: number;
}

export interface LicenseCostBreakdown {
  currency: 'USD';
  typeCost: number;
  usersCost: number;
  branchesCost: number;
  modulesCost: number;
  supportCost: number;
  subtotal: number;
  discount: number;
  totalCost: number;
  billingPeriod: string;
  items: LicenseCostItem[];
}

export const generateLicenseSchema = z.object({
  companyName: z.string().min(2, 'El nombre de la empresa es requerido'),
  companyRif: z.string().min(3, 'El RIF o Cédula es requerido'),
  hardwareFingerprint: z.string().min(8, 'Identificador de hardware requerido'),
  type: z.enum(['trial', 'temporal', 'perpetua']),
  durationMonths: z.number().int().min(1).max(120).optional(),
  maxUsers: z.number().int().min(0, 'Cantidad de usuarios no puede ser negativa (0 = Ilimitado)').max(100000),
  maxBranches: z.number().int().min(0, 'Cantidad de sucursales no puede ser negativa (0 = Ilimitado)').max(10000),
  hasSupport: z.boolean().default(true),
  modulesAllowed: z.array(z.string()).min(1, 'Debe incluir al menos un módulo'),
  totalCost: z.number().min(0).optional(),
  discount: z.number().min(0).optional(),
  costBreakdown: z.any().optional(),
  sourceQuoteId: z.string().uuid().optional().nullable(),
});

export type GenerateLicenseInput = z.infer<typeof generateLicenseSchema>;

export const createLicenseQuoteSchema = z.object({
  companyName: z.string().min(2, 'El nombre de la empresa es requerido'),
  companyRif: z.string().max(30).optional().nullable(),
  contactName: z.string().max(120).optional().nullable(),
  contactEmail: z.string().email('Correo inválido').optional().or(z.literal('')).nullable(),
  contactPhone: z.string().max(40).optional().nullable(),
  hardwareFingerprint: z.string().max(120).optional().nullable(),
  type: z.enum(['temporal', 'perpetua']).default('temporal'),
  durationMonths: z.number().int().min(1).max(120).default(12),
  maxUsers: z.number().int().min(0).max(100000).default(0),
  unlimitedUsers: z.boolean().default(false),
  maxBranches: z.number().int().min(0).max(10000).default(0),
  unlimitedBranches: z.boolean().default(false),
  hasSupport: z.boolean().default(false),
  includeBaseCost: z.boolean().default(false),
  modulesAllowed: z.array(z.string()).default([]),
  customModulePrices: z.record(z.string(), z.number().min(0)).optional(),
  discount: z.number().min(0).default(0),
  manualTotalCost: z.number().min(0).optional().nullable(),
  validityDays: z.number().int().min(1).max(365).default(15),
  notes: z.string().max(1000).optional().nullable(),
});

export type CreateLicenseQuoteInput = z.infer<typeof createLicenseQuoteSchema>;

export const upgradeLicenseSchema = z.object({
  currentLicensePackage: z.string().min(10).optional().nullable(),
  companyId: z.string().optional().nullable(),
  companyName: z.string().min(2).optional(),
  companyRif: z.string().max(30).optional().nullable(),
  hardwareFingerprint: z.string().min(5).optional(),
  newType: z.enum(['temporal', 'perpetua']),
  addMonths: z.number().int().min(0).max(120).default(0),
  renewFromToday: z.boolean().default(true),
  newMaxUsers: z.number().int().min(0).max(100000),
  newMaxBranches: z.number().int().min(0).max(10000),
  hasSupport: z.boolean().default(true),
  modulesAllowed: z.array(z.string()).min(1, 'Debe incluir al menos un módulo'),
  customModulePrices: z.record(z.string(), z.number().min(0)).optional(),
  discount: z.number().min(0).default(0),
  manualTotalCost: z.number().min(0).optional().nullable(),
  applyNow: z.boolean().default(false),
});

export type UpgradeLicenseInput = z.infer<typeof upgradeLicenseSchema>;

export interface DecodedLicenseSummary {
  companyName: string;
  companyRif?: string | null;
  hardwareFingerprint: string;
  type: 'trial' | 'temporal' | 'perpetua';
  expiresAt?: string | null;
  isExpired: boolean;
  daysRemaining?: number | null;
  maxUsers: number;
  maxBranches: number;
  hasSupport: boolean;
  modulesAllowed: string[];
  licenseKey: string;
}

export interface LicenseQuote {
  id: string;
  quoteNumber: string;
  companyName: string;
  companyRif?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  hardwareFingerprint?: string | null;
  type: 'temporal' | 'perpetua';
  durationMonths: number;
  maxUsers: number;
  maxBranches: number;
  hasSupport: boolean;
  modulesAllowed: string[];
  discountUsd: number;
  manualTotalUsd?: number | null;
  totalUsd: number;
  costBreakdown: LicenseCostBreakdown;
  validUntil: string;
  notes?: string | null;
  qrPayload: string;
  status: 'PENDING' | 'CONVERTED' | 'EXPIRED';
  convertedLicenseKey?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface LicenseInfo {
  id: string;
  companyId: string;
  companyName?: string;
  companyRif?: string;
  licenseKey: string;
  type: 'trial' | 'temporal' | 'perpetua';
  expiresAt: string | null;
  hardwareFingerprint: string;
  modulesAllowed: string[];
  maxUsers: number;
  maxBranches: number;
  hasSupport?: boolean;
  isActive: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'INVALID_HARDWARE' | 'INVALID_COMPANY';
  daysRemaining: number | null;
  totalCost?: number | null;
  costBreakdown?: LicenseCostBreakdown | null;
}

export interface LicensePricingRates {
  baseAnnualTemporalUSD: number;
  basePerpetuaUSD: number;
  baseTrialUSD: number;
  extraUserTemporalUSD: number;
  extraUserPerpetuaUSD: number;
  unlimitedUsersTemporalUSD: number;
  unlimitedUsersPerpetuaUSD: number;
  extraBranchTemporalUSD: number;
  extraBranchPerpetuaUSD: number;
  unlimitedBranchesTemporalUSD: number;
  unlimitedBranchesPerpetuaUSD: number;
  supportPerpetuaUSD: number;
  modules: Record<string, { label: string; temporalUSD: number; perpetuaUSD: number }>;
}

export const DEFAULT_LICENSE_PRICING_RATES: LicensePricingRates = {
  baseAnnualTemporalUSD: 120,
  basePerpetuaUSD: 500,
  baseTrialUSD: 0,
  extraUserTemporalUSD: 12,
  extraUserPerpetuaUSD: 35,
  unlimitedUsersTemporalUSD: 150,
  unlimitedUsersPerpetuaUSD: 350,
  extraBranchTemporalUSD: 36,
  extraBranchPerpetuaUSD: 80,
  unlimitedBranchesTemporalUSD: 180,
  unlimitedBranchesPerpetuaUSD: 400,
  supportPerpetuaUSD: 80,
  modules: {
    receivables: { label: 'Cuentas por Cobrar & Gestión de Cartera', temporalUSD: 15, perpetuaUSD: 30 },
    payables: { label: 'Cuentas por Pagar & Compromisos', temporalUSD: 15, perpetuaUSD: 30 },
    treasury: { label: 'Tesorería Integral & Conciliación Bancaria', temporalUSD: 20, perpetuaUSD: 45 },
    taxes: { label: 'Tributos SENIAT & Retenciones IVA/ISLR', temporalUSD: 20, perpetuaUSD: 45 },
    reports: { label: 'Reportes Gerenciales & Exportación', temporalUSD: 15, perpetuaUSD: 35 },
    audit: { label: 'Auditoría Integral & Trazabilidad', temporalUSD: 20, perpetuaUSD: 40 },
    restaurant: { label: 'Restaurante & Comandera KDS', temporalUSD: 35, perpetuaUSD: 90 },
    accounting: { label: 'Contabilidad Senior NIIF / VEN-NIF', temporalUSD: 45, perpetuaUSD: 120 },
  },
};

export const updateLicensePricingRatesSchema = z.object({
  baseAnnualTemporalUSD: z.number().min(0),
  basePerpetuaUSD: z.number().min(0),
  baseTrialUSD: z.number().min(0).default(0),
  extraUserTemporalUSD: z.number().min(0),
  extraUserPerpetuaUSD: z.number().min(0),
  unlimitedUsersTemporalUSD: z.number().min(0),
  unlimitedUsersPerpetuaUSD: z.number().min(0),
  extraBranchTemporalUSD: z.number().min(0),
  extraBranchPerpetuaUSD: z.number().min(0),
  unlimitedBranchesTemporalUSD: z.number().min(0),
  unlimitedBranchesPerpetuaUSD: z.number().min(0),
  supportPerpetuaUSD: z.number().min(0),
  modules: z.record(
    z.string(),
    z.object({
      label: z.string(),
      temporalUSD: z.number().min(0),
      perpetuaUSD: z.number().min(0),
    })
  ),
});

export type UpdateLicensePricingRatesInput = z.infer<typeof updateLicensePricingRatesSchema>;

// ==========================================
// 6. Auditoría Integral (Audit Logs)
// ==========================================
export const auditLogFilterSchema = z.object({
  module: z.string().optional(),
  action: z.string().optional(),
  userId: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  search: z.string().optional(),
  page: z.number().int().positive().default(1),
  limit: z.number().int().positive().max(100).default(50),
});

export type AuditLogFilterInput = z.infer<typeof auditLogFilterSchema>;

export interface AuditLogEntry {
  id: string;
  companyId: string;
  branchId?: string | null;
  userId?: string | null;
  userName?: string | null;
  module: string;
  action: string;
  entity: string;
  entityId?: string | null;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

// ==========================================
// 7. Gestión de Usuarios y Permisos
// ==========================================
export const createUserSchema = z.object({
  username: z.string().min(3, 'El nombre de usuario debe tener al menos 3 caracteres').max(50),
  email: z.string().email('Correo electrónico no válido'),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').optional(),
  fullName: z.string().min(2, 'El nombre completo es requerido').max(100),
  roleId: z.string().min(1, 'El rol es requerido'),
  is2faEnabled: z.boolean().default(false),
  isActive: z.boolean().default(true),
  allBranches: z.boolean().default(true),
  canSwitchWarehouses: z.boolean().default(true),
  canUseChat: z.boolean().default(true),
  branchIds: z.array(z.string()).optional(),
  warehouseIds: z.array(z.string()).optional(),
  warehouseByBranch: z.record(z.string(), z.string()).optional(),
});

export const updateUserSchema = createUserSchema.partial().extend({
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').optional().or(z.literal('')),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

// ==========================================
// 8. Integración API de Cashea (BNPL)
// ==========================================
export const casheaConfigSchema = z.object({
  isEnabled: z.boolean().default(false),
  environment: z.enum(['SANDBOX', 'PRODUCTION']).default('SANDBOX'),
  apiBaseUrl: z.string().url('La URL base de la API debe ser válida').default('https://api.cashea.app'),
  apiKey: z.string().max(255).optional().nullable(),
  apiSecret: z.string().max(255).optional().nullable(),
  storeId: z.string().max(100).optional().nullable(),
  branchCode: z.string().max(100).optional().nullable(),
  webhookSecret: z.string().max(255).optional().nullable(),
  minAmountUsd: z.number().min(0).default(10),
  downPaymentPercent: z.number().min(0).max(100).default(60),
  installmentsCount: z.number().int().min(1).max(24).default(3),
  autoConfirmOnPos: z.boolean().default(true),
});

export type CasheaConfigInput = z.infer<typeof casheaConfigSchema>;

export interface CasheaConfigPublic {
  isEnabled: boolean;
  environment: 'SANDBOX' | 'PRODUCTION';
  apiBaseUrl: string;
  apiKey: string | null;
  hasApiSecret: boolean;
  storeId: string | null;
  branchCode: string | null;
  hasWebhookSecret: boolean;
  minAmountUsd: number;
  downPaymentPercent: number;
  installmentsCount: number;
  autoConfirmOnPos: boolean;
}

export const casheaVerifyOrderSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  amountUsd: z.number().positive('El monto en USD debe ser mayor a 0'),
  customerDocument: z.string().min(4, 'La cédula o RIF del cliente es obligatoria').max(30),
  customerPhone: z.string().max(30).optional().nullable(),
  externalOrderCode: z.string().max(120).optional().nullable(),
});

export type CasheaVerifyOrderInput = z.infer<typeof casheaVerifyOrderSchema>;


