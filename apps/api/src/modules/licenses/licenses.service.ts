import os from 'os';
import crypto from 'crypto';
import { query } from '../../db';
import {
  LicenseActivationInput,
  LicenseInfo,
  LicenseCostBreakdown,
  LicenseCostItem,
  LicensePricingRates,
  DEFAULT_LICENSE_PRICING_RATES,
  CreateLicenseQuoteInput,
  LicenseQuote,
  UpgradeLicenseInput,
  DecodedLicenseSummary,
} from '@ero/shared';
import { LicensesPdfEngine } from './licenses-pdf';

export class LicensesService {
  private static licenseColumnsEnsured = false;
  private static licenseCache = new Map<string, { data: LicenseInfo; cachedAt: number }>();
  private static readonly CACHE_TTL_MS = 10000; // 10 segundos de caché de lectura

  /**
   * Garantiza que la tabla licenses cuente con las columnas de cifrado AES-256-GCM y costos
   */
  private static async ensureLicenseColumns() {
    if (this.licenseColumnsEnsured) return;
    this.licenseColumnsEnsured = true;
    try {
      const cols = await query<any>(`SHOW COLUMNS FROM licenses`);
      const existing = new Set(cols.map((r: any) => r.Field));
      const toAdd: string[] = [];
      if (!existing.has('encrypted_payload')) toAdd.push('ADD COLUMN encrypted_payload LONGTEXT DEFAULT NULL');
      if (!existing.has('auth_tag')) toAdd.push('ADD COLUMN auth_tag VARCHAR(64) DEFAULT NULL');
      if (!existing.has('iv')) toAdd.push('ADD COLUMN iv VARCHAR(64) DEFAULT NULL');
      if (!existing.has('integrity_hash')) toAdd.push('ADD COLUMN integrity_hash VARCHAR(128) DEFAULT NULL');
      if (!existing.has('cost_usd')) toAdd.push('ADD COLUMN cost_usd DECIMAL(12,2) DEFAULT NULL');
      if (!existing.has('cost_details')) toAdd.push('ADD COLUMN cost_details JSON DEFAULT NULL');
      if (toAdd.length > 0) {
        await query(`ALTER TABLE licenses ${toAdd.join(', ')}`);
      }
    } catch {}
  }

  private static pricingTableEnsured = false;

  /**
   * Garantiza la existencia de la tabla para tarifas configurables de licenciamiento
   */
  private static async ensurePricingTable() {
    if (this.pricingTableEnsured) return;
    this.pricingTableEnsured = true;
    try {
      await query(`
        CREATE TABLE IF NOT EXISTS \`license_pricing_settings\` (
          \`id\` VARCHAR(50) NOT NULL PRIMARY KEY DEFAULT 'default',
          \`pricing_json\` JSON NOT NULL,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          \`updated_by\` VARCHAR(100) DEFAULT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    } catch {}
  }

  /**
   * Obtiene la estructura tarifaria de licencias guardada en base de datos (con fallback a valores base)
   */
  static async getPricingRates(): Promise<LicensePricingRates> {
    await this.ensurePricingTable();
    try {
      const rows = await query<any>(`SELECT pricing_json FROM license_pricing_settings WHERE id = 'default' LIMIT 1`);
      if (rows && rows.length > 0 && rows[0].pricing_json) {
        const stored = typeof rows[0].pricing_json === 'string'
          ? JSON.parse(rows[0].pricing_json)
          : rows[0].pricing_json;

        return {
          ...DEFAULT_LICENSE_PRICING_RATES,
          ...stored,
          modules: {
            ...DEFAULT_LICENSE_PRICING_RATES.modules,
            ...(stored.modules || {}),
          },
        };
      }
    } catch {}
    return DEFAULT_LICENSE_PRICING_RATES;
  }

  /**
   * Guarda o actualiza la estructura tarifaria de licencias en base de datos
   */
  static async savePricingRates(rates: LicensePricingRates, updatedBy?: string): Promise<LicensePricingRates> {
    await this.ensurePricingTable();
    await query(`
      INSERT INTO license_pricing_settings (id, pricing_json, updated_by)
      VALUES ('default', ?, ?)
      ON DUPLICATE KEY UPDATE pricing_json = VALUES(pricing_json), updated_by = VALUES(updated_by)
    `, [JSON.stringify(rates), updatedBy || null]);
    return rates;
  }

  /**
   * Obtiene la clave maestra simétrica de 256 bits atada criptográficamente al hardware
   */
  private static getHardwareMasterKey(fingerprint: string): Buffer {
    const masterSecret =
      process.env.LICENSE_MASTER_SECRET ||
      process.env.JWT_SECRET ||
      'ero_erp_enterprise_license_master_secret_2026_aes_gcm';
    const cleanFp = (fingerprint || '').trim().toUpperCase();
    return crypto.scryptSync(masterSecret, cleanFp, 32);
  }

  /**
   * Encripta un payload de licencia usando AES-256-GCM con autenticación criptográfica
   */
  static encryptLicenseData(payload: Record<string, any>, fingerprint: string): {
    ciphertext: string;
    iv: string;
    authTag: string;
    integrityHash: string;
  } {
    const key = this.getHardwareMasterKey(fingerprint);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

    const plaintext = JSON.stringify(payload);
    let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    const ivHex = iv.toString('hex');

    const integritySecret = process.env.JWT_SECRET || 'ero_erp_integrity_secret_2026';
    const integrityHash = crypto
      .createHmac('sha256', integritySecret)
      .update(`${ciphertext}:${authTag}:${ivHex}:${fingerprint}`)
      .digest('hex');

    return {
      ciphertext,
      iv: ivHex,
      authTag,
      integrityHash,
    };
  }

  /**
   * Desencripta un payload de licencia cifrado con AES-256-GCM y valida el AuthTag y el HMAC
   */
  static decryptLicenseData(
    ciphertext: string,
    iv: string,
    authTag: string,
    integrityHash: string,
    fingerprint: string
  ): Record<string, any> | null {
    try {
      const integritySecret = process.env.JWT_SECRET || 'ero_erp_integrity_secret_2026';
      const expectedHash = crypto
        .createHmac('sha256', integritySecret)
        .update(`${ciphertext}:${authTag}:${iv}:${fingerprint}`)
        .digest('hex');

      if (integrityHash !== expectedHash) {
        return null; // El registro fue alterado externamente
      }

      const key = this.getHardwareMasterKey(fingerprint);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
      decipher.setAuthTag(Buffer.from(authTag, 'hex'));

      let decrypted = decipher.update(ciphertext, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return JSON.parse(decrypted);
    } catch {
      return null;
    }
  }

  /**
   * Genera el Hardware Fingerprint de la máquina anfitriona
   */
  static getHardwareFingerprint(): string {
    const cpus = os.cpus();
    const cpuModel = cpus.length > 0 ? cpus[0].model : 'GENERIC_CPU';
    const totalMem = Math.round(os.totalmem() / (1024 * 1024 * 1024));
    const hostname = os.hostname();
    const platform = os.platform();

    const raw = `${cpuModel}|${totalMem}GB|${hostname}|${platform}`;
    return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 32).toUpperCase();
  }

  /**
   * Normaliza una Razón Social para comparación segura (sin tildes, signos de puntuación ni espacios extra)
   */
  static normalizeCompanyName(name?: string): string {
    if (!name) return '';
    return name
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // Quitar acentos
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, '') // Quitar puntuación: C.A. vs CA
      .replace(/\s+/g, ' '); // Unificar espacios
  }

  /**
   * Genera una Clave de Licencia corporativa firmada para un Hardware Fingerprint
   */
  static generateLicenseKey(
    fingerprint: string,
    type: 'trial' | 'temporal' | 'perpetua' = 'trial'
  ): string {
    const prefix = type === 'temporal' ? 'ERO-PRO' : 'ERO-ENTERPRISE';
    const year = new Date().getFullYear();
    const cleanFp = (fingerprint || '').trim().toUpperCase();
    const secret = process.env.JWT_SECRET || 'ero_erp_enterprise_secret_key_2026_very_long_and_secure';
    const hmac = crypto
      .createHmac('sha256', secret)
      .update(`${cleanFp}:${type}:${year}`)
      .digest('hex')
      .toUpperCase();

    const block1 = hmac.substring(0, 4);
    const block2 = hmac.substring(4, 8);
    const block3 = hmac.substring(8, 12);
    const check = hmac.substring(12, 14);

    return `${prefix}-${year}-${block1}-${block2}-${block3}-${check}`;
  }

  /**
   * Empaqueta y firma criptográficamente un conjunto de especificaciones de licencia
   */
  static signLicensePackage(payload: Record<string, any>): string {
    const secret = process.env.JWT_SECRET || 'ero_erp_enterprise_secret_key_2026_very_long_and_secure';
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(data).digest('base64url');
    return `ERO-PKG.${data}.${signature}`;
  }

  /**
   * Verifica la autenticidad y firma criptográfica de un paquete de licencia
   */
  static verifyLicensePackage(raw: string): Record<string, any> | null {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('ERO-PKG.')) return null;
    const parts = trimmed.split('.');
    if (parts.length !== 3) return null;
    const [, data, signature] = parts;
    const secret = process.env.JWT_SECRET || 'ero_erp_enterprise_secret_key_2026_very_long_and_secure';
    const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
    if (signature !== expectedSig) return null;
    try {
      const jsonStr = Buffer.from(data, 'base64url').toString('utf-8');
      return JSON.parse(jsonStr);
    } catch {
      return null;
    }
  }

  /**
   * Calcula el desglose detallado de costos de una licencia según tipo, capacidad y módulos
   */
  static calculateCostBreakdown(input: {
    type: 'trial' | 'temporal' | 'perpetua';
    durationMonths?: number;
    maxUsers: number;
    maxBranches: number;
    hasSupport: boolean;
    modulesAllowed: string[];
    manualTotalCost?: number;
    discount?: number;
    rates?: LicensePricingRates;
    customModulePrices?: Record<string, number>;
    includeBaseCost?: boolean;
    unlimitedUsers?: boolean;
    unlimitedBranches?: boolean;
  }): LicenseCostBreakdown {
    const rates = input.rates || DEFAULT_LICENSE_PRICING_RATES;
    const isTrial = input.type === 'trial';
    const isPerpetual = input.type === 'perpetua';
    const isTemporal = input.type === 'temporal';
    const includeBase = input.includeBaseCost !== false;
    const factor = isPerpetual ? 1 : (input.durationMonths || 12) / 12;

    const items: LicenseCostItem[] = [];

    // 1. Costo Base según tipo de licencia
    let typeCost = 0;
    let typeConcept = '';
    let billingPeriod = 'Gratuito (Trial 30 Días)';

    if (isTrial) {
      typeCost = rates.baseTrialUSD || 0;
      typeConcept = 'Licencia de Demostración & Evaluación (30 Días)';
      billingPeriod = 'Gratuito (30 Días)';
    } else if (isTemporal) {
      const months = input.durationMonths || 12;
      const annualBase = rates.baseAnnualTemporalUSD || 120;
      typeCost = includeBase ? Math.round(annualBase * (months / 12) * 100) / 100 : 0;
      typeConcept = `Licencia Suscripción Temporal (${months} meses - Base 5 usuarios / 1 sede)`;
      billingPeriod = `${months} Meses`;
    } else {
      typeCost = includeBase ? (rates.basePerpetuaUSD || 500) : 0;
      typeConcept = 'Licencia Perpetua Enterprise (Base 5 usuarios / 1 sede)';
      billingPeriod = 'Pago Único (Perpetua)';
    }

    if (includeBase || isTrial) {
      items.push({
        concept: typeConcept,
        category: 'TYPE',
        quantity: 1,
        unitPrice: typeCost,
        subtotal: typeCost,
      });
    }

    // 2. Costo por Usuarios
    let usersCost = 0;
    if (!isTrial) {
      const isUnlimUsers = input.unlimitedUsers === true || (includeBase && input.maxUsers <= 0);
      if (isUnlimUsers) {
        usersCost = isPerpetual
          ? (rates.unlimitedUsersPerpetuaUSD ?? 350)
          : Math.round((rates.unlimitedUsersTemporalUSD ?? 150) * factor * 100) / 100;
        items.push({
          concept: 'Paquete de Usuarios Concurrentes Ilimitados',
          category: 'USERS',
          quantity: 1,
          unitPrice: usersCost,
          subtotal: usersCost,
        });
      } else if (!includeBase && input.maxUsers > 0) {
        const unitUserPrice = isPerpetual
          ? (rates.extraUserPerpetuaUSD ?? 35)
          : Math.round((rates.extraUserTemporalUSD ?? 12) * factor * 100) / 100;
        usersCost = Math.round(input.maxUsers * unitUserPrice * 100) / 100;
        items.push({
          concept: `Usuarios Seleccionados (${input.maxUsers})`,
          category: 'USERS',
          quantity: input.maxUsers,
          unitPrice: unitUserPrice,
          subtotal: usersCost,
        });
      } else if (includeBase && input.maxUsers > 5) {
        const extraUsers = input.maxUsers - 5;
        const unitUserPrice = isPerpetual ? (rates.extraUserPerpetuaUSD ?? 35) : (rates.extraUserTemporalUSD ?? 12);
        usersCost = extraUsers * unitUserPrice;
        items.push({
          concept: `Usuarios Adicionales (+${extraUsers} sobre los 5 base)`,
          category: 'USERS',
          quantity: extraUsers,
          unitPrice: unitUserPrice,
          subtotal: usersCost,
        });
      }
    }

    // 3. Costo por Sucursales
    let branchesCost = 0;
    if (!isTrial) {
      const isUnlimBranches = input.unlimitedBranches === true || (includeBase && input.maxBranches <= 0);
      if (isUnlimBranches) {
        branchesCost = isPerpetual
          ? (rates.unlimitedBranchesPerpetuaUSD ?? 400)
          : Math.round((rates.unlimitedBranchesTemporalUSD ?? 180) * factor * 100) / 100;
        items.push({
          concept: 'Paquete Multi-Sucursal Ilimitado (Sedes sin límite)',
          category: 'BRANCHES',
          quantity: 1,
          unitPrice: branchesCost,
          subtotal: branchesCost,
        });
      } else if (!includeBase && input.maxBranches > 0) {
        const unitBranchPrice = isPerpetual
          ? (rates.extraBranchPerpetuaUSD ?? 80)
          : Math.round((rates.extraBranchTemporalUSD ?? 36) * factor * 100) / 100;
        branchesCost = Math.round(input.maxBranches * unitBranchPrice * 100) / 100;
        items.push({
          concept: `Localidades / Sucursales Seleccionadas (${input.maxBranches})`,
          category: 'BRANCHES',
          quantity: input.maxBranches,
          unitPrice: unitBranchPrice,
          subtotal: branchesCost,
        });
      } else if (includeBase && input.maxBranches > 1) {
        const extraBranches = input.maxBranches - 1;
        const unitBranchPrice = isPerpetual ? (rates.extraBranchPerpetuaUSD ?? 80) : (rates.extraBranchTemporalUSD ?? 36);
        branchesCost = extraBranches * unitBranchPrice;
        items.push({
          concept: `Sucursales Adicionales (+${extraBranches} sobre la sede principal)`,
          category: 'BRANCHES',
          quantity: extraBranches,
          unitPrice: unitBranchPrice,
          subtotal: branchesCost,
        });
      }
    }

    // 4. Costo por Módulos Avanzados y Especializados
    let modulesCost = 0;
    if (!isTrial) {
      const advancedModulesPricing = rates.modules || DEFAULT_LICENSE_PRICING_RATES.modules;

      const selectedModules = input.modulesAllowed.includes('*')
        ? Object.keys(advancedModulesPricing)
        : input.modulesAllowed;

      for (const modKey of selectedModules) {
        const p = advancedModulesPricing[modKey];
        if (p) {
          const customPrice = input.customModulePrices?.[modKey];
          const defaultModPrice = isPerpetual
            ? p.perpetuaUSD
            : Math.round(p.temporalUSD * factor * 100) / 100;
          const modPrice =
            typeof customPrice === 'number' && !Number.isNaN(customPrice) && customPrice >= 0
              ? Math.round(customPrice * 100) / 100
              : defaultModPrice;
          modulesCost = Math.round((modulesCost + modPrice) * 100) / 100;
          items.push({
            concept: `Módulo Especializado: ${p.label}`,
            category: 'MODULES',
            quantity: 1,
            unitPrice: modPrice,
            subtotal: modPrice,
          });
        }
      }
    }

    // 5. Soporte Técnico
    let supportCost = 0;
    if (!isTrial && input.hasSupport) {
      if (isPerpetual) {
        supportCost = rates.supportPerpetuaUSD ?? 80;
        items.push({
          concept: 'Póliza de Soporte Técnico Prioritario & Actualizaciones (1er Año)',
          category: 'SUPPORT',
          quantity: 1,
          unitPrice: supportCost,
          subtotal: supportCost,
        });
      } else {
        // En suscripción temporal el soporte está incluido
        items.push({
          concept: 'Soporte Técnico Continuo & Actualizaciones (Incluido)',
          category: 'SUPPORT',
          quantity: 1,
          unitPrice: 0,
          subtotal: 0,
        });
      }
    }

    const calculatedSubtotal = typeCost + usersCost + branchesCost + modulesCost + supportCost;
    const discount = Math.max(0, Number(input.discount) || 0);

    let finalTotal = Math.max(0, calculatedSubtotal - discount);

    // Si el Super Administrador introdujo un precio final manual específico
    if (typeof input.manualTotalCost === 'number' && input.manualTotalCost >= 0) {
      finalTotal = input.manualTotalCost;
      const difference = calculatedSubtotal - finalTotal;
      if (difference !== 0) {
        items.push({
          concept: difference > 0 ? 'Ajuste / Descuento Comercial Acordado' : 'Ajuste Comercial Especial',
          category: difference > 0 ? 'DISCOUNT' : 'CUSTOM',
          quantity: 1,
          unitPrice: -difference,
          subtotal: -difference,
        });
      }
    }

    return {
      currency: 'USD',
      typeCost,
      usersCost,
      branchesCost,
      modulesCost,
      supportCost,
      subtotal: calculatedSubtotal,
      discount,
      totalCost: finalTotal,
      billingPeriod,
      items,
    };
  }

  /**
   * Emite una nueva licencia empresarial (Exclusivo Super Administrador)
   */
  static async issueLicense(
    input: {
      companyName: string;
      companyRif: string;
      hardwareFingerprint: string;
      type: 'trial' | 'temporal' | 'perpetua';
      durationMonths?: number;
      maxUsers: number;
      maxBranches: number;
      hasSupport: boolean;
      modulesAllowed: string[];
      totalCost?: number;
      discount?: number;
      costBreakdown?: LicenseCostBreakdown;
      sourceQuoteId?: string | null;
    },
    applyToCompanyId?: string
  ): Promise<{
    licenseKey: string;
    licensePackage: string;
    licenseInfo: LicenseInfo;
    certificatePdfBase64?: string;
  }> {
    const cleanFp = input.hardwareFingerprint.trim().toUpperCase();
    const cleanRif = input.companyRif.trim().toUpperCase();
    const cleanName = input.companyName.trim().toUpperCase();
    const readableKey = this.generateLicenseKey(cleanFp, input.type);

    let expiresAt: Date | null = null;
    if (input.type === 'temporal') {
      const months = input.durationMonths || 12;
      expiresAt = new Date();
      expiresAt.setMonth(expiresAt.getMonth() + months);
    } else if (input.type === 'trial') {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);
    }

    // Calcular estructura de costos asociada a la licencia
    const currentRates = await this.getPricingRates();
    const costBreakdown =
      input.costBreakdown ||
      this.calculateCostBreakdown({
        type: input.type,
        durationMonths: input.durationMonths,
        maxUsers: input.maxUsers,
        maxBranches: input.maxBranches,
        hasSupport: Boolean(input.hasSupport),
        modulesAllowed: input.modulesAllowed,
        manualTotalCost: input.totalCost,
        discount: input.discount,
        rates: currentRates,
      });

    const payload = {
      v: 2,
      fp: cleanFp,
      companyName: cleanName,
      companyRif: cleanRif,
      type: input.type,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      maxUsers: input.maxUsers,
      maxBranches: input.maxBranches,
      hasSupport: Boolean(input.hasSupport),
      modules: input.modulesAllowed,
      issuedAt: new Date().toISOString(),
      licenseKey: readableKey,
      totalCost: costBreakdown.totalCost,
      costBreakdown,
    };

    const licensePackage = this.signLicensePackage(payload);
    const licenseId = crypto.randomUUID();

    if (applyToCompanyId) {
      this.licenseCache.delete(applyToCompanyId);
      await this.ensureLicenseColumns();
      const enc = this.encryptLicenseData(payload, cleanFp);

      try {
        await query(
          `INSERT INTO licenses (
             id, company_id, company_name, company_rif, license_key, type, expires_at,
             hardware_fingerprint, modules_allowed, max_users, max_branches, has_support, is_active,
             encrypted_payload, auth_tag, iv, integrity_hash, cost_usd, cost_details
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             company_name = VALUES(company_name),
             company_rif = VALUES(company_rif),
             license_key = VALUES(license_key),
             type = VALUES(type),
             expires_at = VALUES(expires_at),
             hardware_fingerprint = VALUES(hardware_fingerprint),
             modules_allowed = VALUES(modules_allowed),
             max_users = VALUES(max_users),
             max_branches = VALUES(max_branches),
             has_support = VALUES(has_support),
             encrypted_payload = VALUES(encrypted_payload),
             auth_tag = VALUES(auth_tag),
             iv = VALUES(iv),
             integrity_hash = VALUES(integrity_hash),
             cost_usd = VALUES(cost_usd),
             cost_details = VALUES(cost_details),
             is_active = 1`,
          [
            licenseId,
            applyToCompanyId,
            cleanName,
            cleanRif,
            licensePackage,
            input.type,
            expiresAt,
            cleanFp,
            JSON.stringify(input.modulesAllowed),
            input.maxUsers,
            input.maxBranches,
            input.hasSupport ? 1 : 0,
            enc.ciphertext,
            enc.authTag,
            enc.iv,
            enc.integrityHash,
            costBreakdown.totalCost,
            JSON.stringify(costBreakdown),
          ]
        );

        // Sincronizar datos legales en companies si es la misma empresa
        await query(
          `UPDATE companies SET legal_name = ?, rif = ? WHERE id = ?`,
          [cleanName, cleanRif, applyToCompanyId]
        );
      } catch {
        // Fallback silencioso si no se pudo persistir
      }
    }

    const now = new Date();
    const daysRemaining = expiresAt
      ? Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
      : null;

    const licenseInfo: LicenseInfo = {
      id: licenseId,
      companyId: applyToCompanyId || 'external-company',
      companyName: cleanName,
      companyRif: cleanRif,
      licenseKey: readableKey,
      type: input.type,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      hardwareFingerprint: cleanFp,
      modulesAllowed: input.modulesAllowed,
      maxUsers: input.maxUsers,
      maxBranches: input.maxBranches,
      hasSupport: input.hasSupport,
      isActive: true,
      status: 'ACTIVE',
      daysRemaining,
      totalCost: costBreakdown.totalCost,
      costBreakdown,
    };

    let certificatePdfBase64: string | undefined;
    try {
      const pdfBuffer = LicensesPdfEngine.generateLicenseCertificatePDF(licenseInfo, costBreakdown, licensePackage);
      certificatePdfBase64 = pdfBuffer.toString('base64');
    } catch (pdfErr: any) {
      console.warn('[LicensesService.issueLicense] Nota sobre generación de PDF:', pdfErr.message);
    }

    return {
      licenseKey: readableKey,
      licensePackage,
      licenseInfo,
      certificatePdfBase64,
    };
  }

  /**
   * Obtiene la información del estado de la licencia activa con descifrado autenticado
   */
  static async getLicense(companyId: string): Promise<LicenseInfo> {
    const nowTimestamp = Date.now();
    const cached = this.licenseCache.get(companyId);
    if (cached && nowTimestamp - cached.cachedAt < this.CACHE_TTL_MS) {
      return cached.data;
    }

    await this.ensureLicenseColumns();
    const currentFingerprint = this.getHardwareFingerprint();

    try {
      const rows = await query<any>(
        `SELECT id, company_id, company_name, company_rif, license_key, type, expires_at, hardware_fingerprint,
                modules_allowed, max_users, max_branches, has_support, is_active,
                encrypted_payload, auth_tag, iv, integrity_hash, cost_usd, cost_details
         FROM licenses
         WHERE company_id = ?
         LIMIT 1`,
        [companyId]
      );

      if (rows.length > 0) {
        const lic = rows[0];
        let status: 'ACTIVE' | 'EXPIRED' | 'INVALID_HARDWARE' | 'INVALID_COMPANY' = 'ACTIVE';

        let maxUsers = Number(lic.max_users) || 5;
        let maxBranches = Number(lic.max_branches) || 1;
        let modulesAllowed: string[] = [];
        let licenseType: 'trial' | 'temporal' | 'perpetua' = lic.type || 'trial';
        let expiresAt = lic.expires_at ? new Date(lic.expires_at) : null;
        let companyName = lic.company_name || undefined;
        let companyRif = lic.company_rif || undefined;
        let totalCost: number | null = lic.cost_usd !== null && lic.cost_usd !== undefined ? Number(lic.cost_usd) : null;
        let costBreakdown: LicenseCostBreakdown | null = lic.cost_details
          ? (typeof lic.cost_details === 'string' ? JSON.parse(lic.cost_details) : lic.cost_details)
          : null;

        if (lic.encrypted_payload && lic.auth_tag && lic.iv && lic.integrity_hash) {
          // Desencriptar usando clave AES-256-GCM derivada del Hardware Fingerprint actual
          const decrypted = this.decryptLicenseData(
            lic.encrypted_payload,
            lic.iv,
            lic.auth_tag,
            lic.integrity_hash,
            currentFingerprint
          );

          if (!decrypted) {
            // El paquete cifrado no coincide con el hardware del servidor actual
            // O bien las columnas de la BD fueron manipuladas externamente
            status = 'INVALID_HARDWARE';
          } else {
            // Si alguien alteró directamente las columnas en MySQL para elevar usuarios/sucursales
            // Solo se compara si el límite descifrado es finito (> 0)
            const isFiniteUsers = typeof decrypted.maxUsers === 'number' && decrypted.maxUsers > 0;
            const isFiniteBranches = typeof decrypted.maxBranches === 'number' && decrypted.maxBranches > 0;

            if ((isFiniteUsers && Number(lic.max_users) > decrypted.maxUsers) ||
                (isFiniteBranches && Number(lic.max_branches) > decrypted.maxBranches)) {
              status = 'INVALID_HARDWARE';
            }

            // Adoptar los valores inviolables del payload descifrado (0 = ilimitado)
            maxUsers = typeof decrypted.maxUsers === 'number' ? decrypted.maxUsers : 50;
            maxBranches = typeof decrypted.maxBranches === 'number' ? decrypted.maxBranches : 10;
            modulesAllowed = Array.isArray(decrypted.modules)
              ? decrypted.modules
              : (Array.isArray(decrypted.modulesAllowed) ? decrypted.modulesAllowed : []);
            licenseType = decrypted.type;
            expiresAt = decrypted.expiresAt ? new Date(decrypted.expiresAt) : null;
            companyName = decrypted.companyName || companyName;
            companyRif = decrypted.companyRif || companyRif;
            if (decrypted.costBreakdown) {
              costBreakdown = decrypted.costBreakdown;
            }
            if (typeof decrypted.totalCost === 'number') {
              totalCost = decrypted.totalCost;
            }
          }
        } else {
          // Licencia previa sin payload encriptado: validar fingerprint
          const isHardwareValid = lic.hardware_fingerprint === currentFingerprint;
          if (!isHardwareValid) {
            status = 'INVALID_HARDWARE';
          }
          modulesAllowed = typeof lic.modules_allowed === 'string'
            ? JSON.parse(lic.modules_allowed)
            : (lic.modules_allowed || []);

          // Auto-migrar a payload cifrado en segundo plano si el hardware es válido
          if (isHardwareValid) {
            const payload = {
              v: 2,
              fp: currentFingerprint,
              companyName: lic.company_name,
              companyRif: lic.company_rif,
              type: lic.type,
              expiresAt: expiresAt ? expiresAt.toISOString() : null,
              maxUsers,
              maxBranches,
              hasSupport: Boolean(lic.has_support),
              modules: modulesAllowed,
              issuedAt: new Date().toISOString(),
              licenseKey: lic.license_key,
            };
            const enc = this.encryptLicenseData(payload, currentFingerprint);
            query(
              `UPDATE licenses
               SET encrypted_payload = ?, auth_tag = ?, iv = ?, integrity_hash = ?
               WHERE id = ?`,
              [enc.ciphertext, enc.authTag, enc.iv, enc.integrityHash, lic.id]
            ).catch(() => {});
          }
        }

        const now = new Date();
        const daysRemaining = expiresAt
          ? Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
          : null;

        const isExpired = expiresAt ? expiresAt.getTime() < now.getTime() : false;
        if (isExpired && status === 'ACTIVE') {
          status = 'EXPIRED';
        }

        // Validar coincidencia de Razón Social entre la licencia y la empresa
        if (status === 'ACTIVE' && companyName && licenseType !== 'trial') {
          try {
            const compRows = await query<any>(`SELECT legal_name FROM companies WHERE id = ? LIMIT 1`, [companyId]);
            if (compRows.length > 0 && compRows[0].legal_name) {
              const normLicName = this.normalizeCompanyName(companyName);
              const normCompName = this.normalizeCompanyName(compRows[0].legal_name);
              if (normLicName && normCompName && normLicName !== normCompName) {
                status = 'INVALID_COMPANY';
              }
            }
          } catch {
            // Silencioso
          }
        }

        let displayKey = lic.license_key;
        if (displayKey.startsWith('ERO-PKG.')) {
          const pkg = this.verifyLicensePackage(displayKey);
          if (pkg?.licenseKey) {
            displayKey = pkg.licenseKey;
          }
          if (!costBreakdown && pkg?.costBreakdown) {
            costBreakdown = pkg.costBreakdown;
            if (typeof pkg.totalCost === 'number') totalCost = pkg.totalCost;
          }
        }

        if (!costBreakdown && licenseType) {
          costBreakdown = this.calculateCostBreakdown({
            type: licenseType,
            maxUsers,
            maxBranches,
            hasSupport: lic.has_support !== undefined ? Boolean(lic.has_support) : true,
            modulesAllowed,
          });
          if (totalCost === null) totalCost = costBreakdown.totalCost;
        }

        const result: LicenseInfo = {
          id: lic.id,
          companyId: lic.company_id,
          companyName,
          companyRif,
          licenseKey: displayKey,
          type: licenseType,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
          hardwareFingerprint: currentFingerprint,
          modulesAllowed,
          maxUsers,
          maxBranches,
          hasSupport: lic.has_support !== undefined ? Boolean(lic.has_support) : true,
          isActive: Boolean(lic.is_active) && status === 'ACTIVE',
          status,
          daysRemaining,
          totalCost,
          costBreakdown,
        };
        this.licenseCache.set(companyId, { data: result, cachedAt: Date.now() });
        return result;
      }
    } catch {
      // Fallback si no está inicializada en MySQL
    }

    // Consulta datos de la empresa por defecto
    let companyName = 'DISTRIBUIDORA Y COMERCIALIZADORA VENEZOLANA C.A.';
    let companyRif = 'J-40123456-7';
    try {
      const compRows = await query<any>('SELECT legal_name, rif FROM companies WHERE id = ? LIMIT 1', [companyId]);
      if (compRows.length > 0) {
        companyName = compRows[0].legal_name || companyName;
        companyRif = compRows[0].rif || companyRif;
      }
    } catch {
      // Ignorar
    }

    // Licencia Enterprise Activa por defecto para despliegue
    const expiryDate = new Date();
    expiryDate.setFullYear(expiryDate.getFullYear() + 1);

    const defaultResult: LicenseInfo = {
      id: 'lic-11111111-1111-1111-1111-111111111111',
      companyId,
      companyName,
      companyRif,
      licenseKey: 'ERO-ENTERPRISE-2026-X992-K821-V44',
      type: 'perpetua',
      expiresAt: expiryDate.toISOString(),
      hardwareFingerprint: currentFingerprint,
      modulesAllowed: [
        'dashboards',
        'pos',
        'inventory',
        'pricing',
        'purchases',
        'sales',
        'customers',
        'receivables',
        'suppliers',
        'payables',
        'treasury',
        'taxes',
        'reports',
        'config',
        'audit',
        'restaurant',
        'accounting',
      ],
      maxUsers: 50,
      maxBranches: 10,
      hasSupport: true,
      isActive: true,
      status: 'ACTIVE',
      daysRemaining: 365,
    };
    this.licenseCache.set(companyId, { data: defaultResult, cachedAt: Date.now() });
    return defaultResult;
  }

  /**
   * Activa una licencia mediante clave criptográfica o paquete firmado
   */
  static async activateLicense(companyId: string, input: LicenseActivationInput): Promise<LicenseInfo> {
    this.licenseCache.delete(companyId);
    await this.ensureLicenseColumns();
    const currentFingerprint = this.getHardwareFingerprint();
    const licenseId = crypto.randomUUID();
    const rawKey = input.licenseKey.trim();

    // Obtener datos actuales de la empresa para contrastar Razón Social y RIF
    const compRows = await query<any>(`SELECT legal_name, rif FROM companies WHERE id = ? LIMIT 1`, [companyId]);
    const currentCompany = compRows[0];
    const companyLegalName = currentCompany?.legal_name || '';
    const companyRif = currentCompany?.rif || '';

    // 1. Caso A: Activación mediante paquete criptográfico firmado ERO-PKG
    const pkg = this.verifyLicensePackage(rawKey);
    if (pkg) {
      if (pkg.fp !== currentFingerprint) {
        throw new Error(`El paquete de licencia está vinculado a otro hardware (${pkg.fp}) y no coincide con este equipo (${currentFingerprint})`);
      }

      // Validar coincidencia estricta de Razón Social
      if (pkg.companyName && companyLegalName) {
        const normPkgName = this.normalizeCompanyName(pkg.companyName);
        const normCompName = this.normalizeCompanyName(companyLegalName);
        if (normPkgName !== normCompName) {
          throw new Error(
            `La Razón Social de la licencia ("${pkg.companyName}") no coincide con la Razón Social de la empresa ("${companyLegalName}"). La licencia solo es válida para la empresa titular asignada.`
          );
        }
      }

      // Validar coincidencia de RIF si está especificado en el paquete
      if (pkg.companyRif && companyRif) {
        const cleanPkgRif = (pkg.companyRif || '').trim().toUpperCase();
        const cleanCompRif = (companyRif || '').trim().toUpperCase();
        if (cleanPkgRif !== cleanCompRif) {
          throw new Error(
            `El RIF de la licencia ("${pkg.companyRif}") no coincide con el RIF de la empresa ("${companyRif}").`
          );
        }
      }

      const expiryDate = pkg.expiresAt ? new Date(pkg.expiresAt) : null;
      const modules = Array.isArray(pkg.modules) ? pkg.modules : [];

      const securePayload = {
        v: 2,
        fp: currentFingerprint,
        companyName: pkg.companyName,
        companyRif: pkg.companyRif,
        type: pkg.type || 'temporal',
        expiresAt: expiryDate ? expiryDate.toISOString() : null,
        maxUsers: typeof pkg.maxUsers === 'number' ? pkg.maxUsers : 50,
        maxBranches: typeof pkg.maxBranches === 'number' ? pkg.maxBranches : 10,
        hasSupport: Boolean(pkg.hasSupport),
        modules,
        issuedAt: new Date().toISOString(),
        licenseKey: pkg.licenseKey || rawKey,
      };

      const enc = this.encryptLicenseData(securePayload, currentFingerprint);

      await query(
        `INSERT INTO licenses (
           id, company_id, company_name, company_rif, license_key, type, expires_at,
           hardware_fingerprint, modules_allowed, max_users, max_branches, has_support, is_active,
           encrypted_payload, auth_tag, iv, integrity_hash
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           company_name = VALUES(company_name),
           company_rif = VALUES(company_rif),
           license_key = VALUES(license_key),
           type = VALUES(type),
           expires_at = VALUES(expires_at),
           hardware_fingerprint = VALUES(hardware_fingerprint),
           modules_allowed = VALUES(modules_allowed),
           max_users = VALUES(max_users),
           max_branches = VALUES(max_branches),
           has_support = VALUES(has_support),
           encrypted_payload = VALUES(encrypted_payload),
           auth_tag = VALUES(auth_tag),
           iv = VALUES(iv),
           integrity_hash = VALUES(integrity_hash),
           is_active = 1`,
        [
          licenseId,
          companyId,
          pkg.companyName || null,
          pkg.companyRif || null,
          rawKey,
          pkg.type || 'temporal',
          expiryDate,
          currentFingerprint,
          JSON.stringify(modules),
          typeof pkg.maxUsers === 'number' ? pkg.maxUsers : 50,
          typeof pkg.maxBranches === 'number' ? pkg.maxBranches : 10,
          pkg.hasSupport ? 1 : 0,
          enc.ciphertext,
          enc.authTag,
          enc.iv,
          enc.integrityHash,
        ]
      );

      if (pkg.companyName && pkg.companyRif) {
        await query(
          `UPDATE companies SET legal_name = ?, rif = ? WHERE id = ?`,
          [pkg.companyName, pkg.companyRif, companyId]
        ).catch(() => {});
      }

      const now = new Date();
      const daysRemaining = expiryDate
        ? Math.max(0, Math.ceil((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
        : null;

      return {
        id: licenseId,
        companyId,
        companyName: pkg.companyName,
        companyRif: pkg.companyRif,
        licenseKey: pkg.licenseKey || rawKey,
        type: pkg.type || 'temporal',
        expiresAt: expiryDate ? expiryDate.toISOString() : null,
        hardwareFingerprint: currentFingerprint,
        modulesAllowed: modules,
        maxUsers: typeof pkg.maxUsers === 'number' ? pkg.maxUsers : 50,
        maxBranches: typeof pkg.maxBranches === 'number' ? pkg.maxBranches : 10,
        hasSupport: Boolean(pkg.hasSupport),
        isActive: true,
        status: 'ACTIVE',
        daysRemaining,
      };
    }

    // 2. Caso B: Activación mediante clave estructurada estándar
    const expiryDate = new Date();
    let type: 'trial' | 'temporal' | 'perpetua' = 'temporal';

    if (rawKey.includes('PERPETUA') || rawKey.includes('ENTERPRISE')) {
      type = 'perpetua';
      expiryDate.setFullYear(expiryDate.getFullYear() + 10);
    } else {
      expiryDate.setMonth(expiryDate.getMonth() + 12);
    }

    const modules = [
      'dashboards',
      'pos',
      'inventory',
      'pricing',
      'purchases',
      'sales',
      'customers',
      'receivables',
      'suppliers',
      'payables',
      'treasury',
      'taxes',
      'reports',
      'config',
      'audit',
      'restaurant',
      'accounting',
    ];

    const securePayload = {
      v: 2,
      fp: currentFingerprint,
      companyName: companyLegalName || undefined,
      companyRif: companyRif || undefined,
      type,
      expiresAt: expiryDate.toISOString(),
      maxUsers: 50,
      maxBranches: 10,
      hasSupport: true,
      modules,
      issuedAt: new Date().toISOString(),
      licenseKey: rawKey.toUpperCase(),
    };

    const enc = this.encryptLicenseData(securePayload, currentFingerprint);

    try {
      await query(
        `INSERT INTO licenses (
           id, company_id, company_name, company_rif, license_key, type, expires_at, hardware_fingerprint,
           modules_allowed, max_users, max_branches, has_support, is_active,
           encrypted_payload, auth_tag, iv, integrity_hash
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           company_name = VALUES(company_name),
           company_rif = VALUES(company_rif),
           license_key = VALUES(license_key),
           type = VALUES(type),
           expires_at = VALUES(expires_at),
           hardware_fingerprint = VALUES(hardware_fingerprint),
           modules_allowed = VALUES(modules_allowed),
           encrypted_payload = VALUES(encrypted_payload),
           auth_tag = VALUES(auth_tag),
           iv = VALUES(iv),
           integrity_hash = VALUES(integrity_hash),
           is_active = 1`,
        [
          licenseId,
          companyId,
          companyLegalName || null,
          companyRif || null,
          rawKey.toUpperCase(),
          type,
          expiryDate,
          currentFingerprint,
          JSON.stringify(modules),
          50,
          10,
          enc.ciphertext,
          enc.authTag,
          enc.iv,
          enc.integrityHash,
        ]
      );
    } catch {
      // Fallback
    }

    return {
      id: licenseId,
      companyId,
      companyName: companyLegalName,
      companyRif: companyRif,
      licenseKey: rawKey.toUpperCase(),
      type,
      expiresAt: expiryDate.toISOString(),
      hardwareFingerprint: currentFingerprint,
      modulesAllowed: modules,
      maxUsers: 50,
      maxBranches: 10,
      hasSupport: true,
      isActive: true,
      status: 'ACTIVE',
      daysRemaining: type === 'perpetua' ? 3650 : 365,
    };
  }

  /**
   * Valida si la empresa puede crear una nueva sucursal activa según su licencia
   */
  static async checkBranchLimit(companyId: string): Promise<void> {
    const lic = await this.getLicense(companyId);
    if (!lic.isActive) {
      throw new Error('La licencia del sistema no se encuentra activa o ha expirado.');
    }
    // Si maxBranches es menor o igual a 0, significa sucursales ilimitadas
    if (lic.maxBranches <= 0) {
      return;
    }
    const rows = await query<any>(
      `SELECT COUNT(*) as count FROM branches WHERE company_id = ? AND is_active = 1`,
      [companyId]
    );
    const activeCount = Number(rows[0]?.count || 0);
    if (activeCount >= lic.maxBranches) {
      throw new Error(
        `Ha alcanzado el límite de ${lic.maxBranches} sucursal(es) permitidas por su licencia. Contacte a su proveedor para ampliar su capacidad.`
      );
    }
  }

  /**
   * Valida si la empresa puede registrar un nuevo usuario activo según su licencia
   */
  static async checkUserLimit(companyId: string): Promise<void> {
    const lic = await this.getLicense(companyId);
    if (!lic.isActive) {
      throw new Error('La licencia del sistema no se encuentra activa o ha expirado.');
    }
    // Si maxUsers es menor o igual a 0, significa usuarios ilimitados
    if (lic.maxUsers <= 0) {
      return;
    }
    const rows = await query<any>(
      `SELECT COUNT(*) as count FROM users WHERE company_id = ? AND is_active = 1`,
      [companyId]
    );
    const activeCount = Number(rows[0]?.count || 0);
    if (activeCount >= lic.maxUsers) {
      throw new Error(
        `Ha alcanzado el límite de ${lic.maxUsers} usuario(s) permitidos por su licencia. Contacte a su proveedor para ampliar su capacidad.`
      );
    }
  }

  /**
   * Verifica si un módulo específico está autorizado por la licencia activa
   */
  static async isModuleAllowed(companyId: string, moduleName: string): Promise<boolean> {
    try {
      // El módulo de licencias siempre debe ser accesible para consultar y reactivar
      if (moduleName === 'licenses') return true;

      const lic = await this.getLicense(companyId);
      if (!lic.isActive) return false;
      if (lic.modulesAllowed.includes('*') || lic.modulesAllowed.includes(moduleName)) {
        return true;
      }
      return false;
    } catch {
      return true;
    }
  }

  /**
   * Genera el Certificado Oficial de Licencia en PDF para una empresa
   */
  static async getCertificatePDF(companyId: string): Promise<Buffer> {
    const license = await this.getLicense(companyId);
    return LicensesPdfEngine.generateLicenseCertificatePDF(license, license.costBreakdown);
  }

  /**
   * Genera el Certificado Oficial de Licencia en PDF directamente desde datos
   */
  static generateCertificatePDFFromData(
    license: LicenseInfo,
    costBreakdown?: LicenseCostBreakdown | null,
    licensePackage?: string
  ): Buffer {
    return LicensesPdfEngine.generateLicenseCertificatePDF(license, costBreakdown, licensePackage);
  }

  // ==========================================================================
  // PRESUPUESTOS DE LICENCIAS CON CÓDIGO QR
  // ==========================================================================

  private static mapQuoteRow(r: any): LicenseQuote {
    let modulesAllowed: string[] = [];
    try {
      modulesAllowed = typeof r.modules_allowed === 'string' ? JSON.parse(r.modules_allowed) : (r.modules_allowed || []);
    } catch {
      modulesAllowed = [];
    }

    let costBreakdown: LicenseCostBreakdown = {
      currency: 'USD',
      typeCost: 0,
      usersCost: 0,
      branchesCost: 0,
      modulesCost: 0,
      supportCost: 0,
      subtotal: Number(r.total_usd || 0),
      discount: Number(r.discount_usd || 0),
      totalCost: Number(r.total_usd || 0),
      billingPeriod: '',
      items: [],
    };
    try {
      costBreakdown = typeof r.cost_breakdown === 'string' ? JSON.parse(r.cost_breakdown) : (r.cost_breakdown || costBreakdown);
    } catch {
      // ignore
    }

    const validUntilStr = r.valid_until ? new Date(r.valid_until).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const isExpired = r.status === 'PENDING' && new Date(`${validUntilStr}T23:59:59`).getTime() < Date.now();

    return {
      id: r.id,
      quoteNumber: r.quote_number,
      companyName: r.company_name,
      companyRif: r.company_rif || null,
      contactName: r.contact_name || null,
      contactEmail: r.contact_email || null,
      contactPhone: r.contact_phone || null,
      hardwareFingerprint: r.hardware_fingerprint || null,
      type: r.license_type,
      durationMonths: Number(r.duration_months || 12),
      maxUsers: Number(r.max_users ?? 5),
      maxBranches: Number(r.max_branches ?? 1),
      hasSupport: Boolean(r.has_support),
      modulesAllowed,
      discountUsd: Number(r.discount_usd || 0),
      manualTotalUsd: r.manual_total_usd !== null && r.manual_total_usd !== undefined ? Number(r.manual_total_usd) : null,
      totalUsd: Number(r.total_usd || 0),
      costBreakdown,
      validUntil: validUntilStr,
      notes: r.notes || null,
      qrPayload: r.qr_payload,
      status: isExpired ? 'EXPIRED' : (r.status || 'PENDING'),
      convertedLicenseKey: r.converted_license_key || null,
      createdBy: r.created_by || null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  }

  static async createQuote(
    input: CreateLicenseQuoteInput,
    createdBy?: string
  ): Promise<{ quote: LicenseQuote; pdfBase64: string }> {
    const id = crypto.randomUUID();
    const year = new Date().getFullYear();
    const countRows = await query<any>(
      `SELECT COUNT(*) as total FROM license_quotes WHERE quote_number LIKE ?`,
      [`PRE-LIC-${year}-%`]
    );
    const seq = Number(countRows[0]?.total || 0) + 1;
    const quoteNumber = `PRE-LIC-${year}-${String(seq).padStart(4, '0')}`;

    const rates = await this.getPricingRates();
    const costBreakdown = this.calculateCostBreakdown({
      type: input.type,
      durationMonths: input.durationMonths,
      maxUsers: input.maxUsers,
      maxBranches: input.maxBranches,
      hasSupport: Boolean(input.hasSupport),
      modulesAllowed: input.modulesAllowed,
      manualTotalCost: input.manualTotalCost ?? undefined,
      discount: input.discount || 0,
      rates,
      customModulePrices: input.customModulePrices,
      includeBaseCost: input.includeBaseCost ?? false,
      unlimitedUsers: input.unlimitedUsers ?? false,
      unlimitedBranches: input.unlimitedBranches ?? false,
    });

    const validUntilDate = new Date();
    validUntilDate.setDate(validUntilDate.getDate() + (input.validityDays || 15));
    const validUntil = validUntilDate.toISOString().slice(0, 10);

    const qrData = {
      v: 1,
      kind: 'AUREO_LICENSE_QUOTE',
      quoteId: id,
      quoteNumber,
      companyName: input.companyName.trim().toUpperCase(),
      companyRif: input.companyRif?.trim().toUpperCase() || '',
      hardwareFingerprint: input.hardwareFingerprint?.trim().toUpperCase() || '',
      type: input.type,
      durationMonths: input.durationMonths,
      maxUsers: input.maxUsers,
      maxBranches: input.maxBranches,
      hasSupport: Boolean(input.hasSupport),
      modulesAllowed: input.modulesAllowed,
      discountUsd: Number(input.discount || 0),
      manualTotalUsd: input.manualTotalCost ?? null,
      totalUsd: costBreakdown.totalCost,
      validUntil,
    };
    const qrPayload = JSON.stringify(qrData);

    await query(
      `INSERT INTO license_quotes (
        id, quote_number, company_name, company_rif, contact_name, contact_email, contact_phone,
        hardware_fingerprint, license_type, duration_months, max_users, max_branches, has_support,
        modules_allowed, discount_usd, manual_total_usd, total_usd, cost_breakdown,
        valid_until, notes, qr_payload, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
      [
        id,
        quoteNumber,
        input.companyName.trim().toUpperCase(),
        input.companyRif?.trim().toUpperCase() || null,
        input.contactName?.trim() || null,
        input.contactEmail?.trim() || null,
        input.contactPhone?.trim() || null,
        input.hardwareFingerprint?.trim().toUpperCase() || null,
        input.type,
        input.durationMonths,
        input.maxUsers,
        input.maxBranches,
        input.hasSupport ? 1 : 0,
        JSON.stringify(input.modulesAllowed),
        Number(input.discount || 0),
        input.manualTotalCost ?? null,
        costBreakdown.totalCost,
        JSON.stringify(costBreakdown),
        validUntil,
        input.notes?.trim() || null,
        qrPayload,
        createdBy || null,
      ]
    );

    const quote = await this.getQuoteByIdOrNumber(id);
    const pdfBuffer = await LicensesPdfEngine.generateLicenseQuotePDF(quote);

    return {
      quote,
      pdfBase64: pdfBuffer.toString('base64'),
    };
  }

  static async getQuotes(): Promise<LicenseQuote[]> {
    const rows = await query<any>(
      `SELECT * FROM license_quotes ORDER BY created_at DESC LIMIT 100`
    );
    return rows.map((r) => this.mapQuoteRow(r));
  }

  static async getQuoteByIdOrNumber(idOrNumber: string): Promise<LicenseQuote> {
    const clean = idOrNumber.trim();
    const rows = await query<any>(
      `SELECT * FROM license_quotes WHERE id = ? OR quote_number = ? LIMIT 1`,
      [clean, clean.toUpperCase()]
    );
    if (!rows || rows.length === 0) {
      throw new Error(`Presupuesto de licencia "${idOrNumber}" no encontrado.`);
    }
    return this.mapQuoteRow(rows[0]);
  }

  static async getQuotePDF(quoteId: string): Promise<{ quote: LicenseQuote; pdfBuffer: Buffer }> {
    const quote = await this.getQuoteByIdOrNumber(quoteId);
    const pdfBuffer = await LicensesPdfEngine.generateLicenseQuotePDF(quote);
    return { quote, pdfBuffer };
  }

  static async importQuoteFromQrOrCode(rawInput: string): Promise<LicenseQuote> {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      throw new Error('Ingrese el código de presupuesto (PRE-LIC-...) o el contenido escaneado del QR.');
    }

    if (trimmed.startsWith('{')) {
      let parsed: any;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new Error('El contenido QR JSON no tiene un formato válido.');
      }
      if (parsed?.kind !== 'AUREO_LICENSE_QUOTE') {
        throw new Error('El código QR no corresponde a un Presupuesto de Licencia AUREO ERP.');
      }

      if (parsed.quoteId || parsed.quoteNumber) {
        try {
          return await this.getQuoteByIdOrNumber(parsed.quoteId || parsed.quoteNumber);
        } catch {
          // Reconstruir desde el QR si proviene de otro servidor
        }
      }

      const rates = await this.getPricingRates();
      const costBreakdown = this.calculateCostBreakdown({
        type: parsed.type || 'temporal',
        durationMonths: Number(parsed.durationMonths || 12),
        maxUsers: Number(parsed.maxUsers ?? 5),
        maxBranches: Number(parsed.maxBranches ?? 1),
        hasSupport: Boolean(parsed.hasSupport ?? true),
        modulesAllowed: Array.isArray(parsed.modulesAllowed) ? parsed.modulesAllowed : ['dashboards', 'pos'],
        manualTotalCost: parsed.manualTotalUsd ?? undefined,
        discount: Number(parsed.discountUsd || 0),
        rates,
      });

      return {
        id: parsed.quoteId || crypto.randomUUID(),
        quoteNumber: parsed.quoteNumber || 'QR-IMPORT',
        companyName: String(parsed.companyName || ''),
        companyRif: parsed.companyRif || null,
        contactName: null,
        contactEmail: null,
        contactPhone: null,
        hardwareFingerprint: parsed.hardwareFingerprint || null,
        type: parsed.type === 'perpetua' ? 'perpetua' : 'temporal',
        durationMonths: Number(parsed.durationMonths || 12),
        maxUsers: Number(parsed.maxUsers ?? 5),
        maxBranches: Number(parsed.maxBranches ?? 1),
        hasSupport: Boolean(parsed.hasSupport ?? true),
        modulesAllowed: Array.isArray(parsed.modulesAllowed) ? parsed.modulesAllowed : [],
        discountUsd: Number(parsed.discountUsd || 0),
        manualTotalUsd: parsed.manualTotalUsd ?? null,
        totalUsd: Number(parsed.totalUsd ?? costBreakdown.totalCost),
        costBreakdown,
        validUntil: String(parsed.validUntil || new Date().toISOString().slice(0, 10)),
        notes: null,
        qrPayload: trimmed,
        status: 'PENDING',
        convertedLicenseKey: null,
        createdBy: null,
        createdAt: new Date().toISOString(),
      };
    }

    return await this.getQuoteByIdOrNumber(trimmed);
  }

  static async markQuoteConverted(quoteId: string, licenseKey: string): Promise<void> {
    await query(
      `UPDATE license_quotes
       SET status = 'CONVERTED', converted_license_key = ?
       WHERE id = ?`,
      [licenseKey, quoteId]
    );
  }

  /**
   * Decodifica un paquete de licencia firmado (ERO-PKG) o lee la licencia activa de una empresa
   */
  static async decodeExistingLicense(params: {
    licensePackage?: string | null;
    companyId?: string | null;
  }): Promise<DecodedLicenseSummary> {
    const raw = params.licensePackage?.trim();
    if (raw) {
      const pkg = this.verifyLicensePackage(raw);
      if (!pkg) {
        throw new Error('El paquete de licencia (ERO-PKG) no es válido o su firma criptográfica fue alterada.');
      }
      const expiresAtStr = pkg.expiresAt ? String(pkg.expiresAt) : null;
      const expiryMs = expiresAtStr ? new Date(expiresAtStr).getTime() : null;
      const nowMs = Date.now();
      const isExpired = expiryMs !== null ? expiryMs < nowMs : false;
      const daysRemaining =
        expiryMs !== null ? Math.ceil((expiryMs - nowMs) / (1000 * 60 * 60 * 24)) : null;

      return {
        companyName: String(pkg.companyName || ''),
        companyRif: pkg.companyRif ? String(pkg.companyRif) : null,
        hardwareFingerprint: String(pkg.fp || this.getHardwareFingerprint()),
        type: (pkg.type || 'temporal') as 'trial' | 'temporal' | 'perpetua',
        expiresAt: expiresAtStr,
        isExpired,
        daysRemaining,
        maxUsers: typeof pkg.maxUsers === 'number' ? pkg.maxUsers : 5,
        maxBranches: typeof pkg.maxBranches === 'number' ? pkg.maxBranches : 1,
        hasSupport: Boolean(pkg.hasSupport),
        modulesAllowed: Array.isArray(pkg.modules) ? pkg.modules : [],
        licenseKey: String(pkg.licenseKey || raw),
      };
    }

    if (params.companyId) {
      const current = await this.getLicense(params.companyId);
      const compRows = await query<any>(
        `SELECT legal_name, rif FROM companies WHERE id = ? LIMIT 1`,
        [params.companyId]
      );
      const comp = compRows[0];
      const expiresAtStr = current.expiresAt || null;
      const expiryMs = expiresAtStr ? new Date(expiresAtStr).getTime() : null;
      const nowMs = Date.now();
      const isExpired =
        current.status === 'EXPIRED' || (expiryMs !== null ? expiryMs < nowMs : false);
      const daysRemaining =
        expiryMs !== null ? Math.ceil((expiryMs - nowMs) / (1000 * 60 * 60 * 24)) : null;

      return {
        companyName: current.companyName || comp?.legal_name || '',
        companyRif: current.companyRif || comp?.rif || null,
        hardwareFingerprint: current.hardwareFingerprint || this.getHardwareFingerprint(),
        type: current.type,
        expiresAt: expiresAtStr,
        isExpired,
        daysRemaining,
        maxUsers: current.maxUsers,
        maxBranches: current.maxBranches,
        hasSupport: Boolean(current.hasSupport),
        modulesAllowed: Array.isArray(current.modulesAllowed) ? current.modulesAllowed : [],
        licenseKey: current.licenseKey,
      };
    }

    throw new Error('Debe proporcionar un paquete de licencia (ERO-PKG) o seleccionar la licencia activa.');
  }

  /**
   * Calcula el costo diferencial de actualización o renovación de una licencia ya emitida
   */
  static calculateUpgradeOrRenewalCost(
    current: DecodedLicenseSummary,
    input: UpgradeLicenseInput,
    ratesInput?: LicensePricingRates
  ): LicenseCostBreakdown {
    const rates = ratesInput || DEFAULT_LICENSE_PRICING_RATES;
    const isPerpetual = input.newType === 'perpetua';
    const months = input.addMonths > 0 ? input.addMonths : 12;
    const factor = isPerpetual ? 1 : months / 12;
    const items: LicenseCostItem[] = [];

    let typeCost = 0;
    if (current.type !== 'perpetua' && isPerpetual) {
      typeCost = rates.basePerpetuaUSD || 500;
      items.push({
        concept: 'Actualización de Modalidad a Licencia Perpetua Enterprise',
        category: 'TYPE',
        quantity: 1,
        unitPrice: typeCost,
        subtotal: typeCost,
      });
    } else if (!isPerpetual && input.addMonths > 0) {
      typeCost = Math.round((rates.baseAnnualTemporalUSD || 120) * (input.addMonths / 12) * 100) / 100;
      items.push({
        concept: current.isExpired
          ? `Renovación de Licencia Vencida (+${input.addMonths} meses)`
          : `Extensión de Vigencia Temporal (+${input.addMonths} meses)`,
        category: 'TYPE',
        quantity: 1,
        unitPrice: typeCost,
        subtotal: typeCost,
      });
    }

    let usersCost = 0;
    if (input.newMaxUsers === 0 && current.maxUsers !== 0) {
      usersCost = isPerpetual
        ? (rates.unlimitedUsersPerpetuaUSD ?? 350)
        : Math.round((rates.unlimitedUsersTemporalUSD ?? 150) * factor * 100) / 100;
      items.push({
        concept: 'Ampliación a Usuarios Concurrentes Ilimitados',
        category: 'USERS',
        quantity: 1,
        unitPrice: usersCost,
        subtotal: usersCost,
      });
    } else if (input.newMaxUsers > current.maxUsers && current.maxUsers > 0) {
      const deltaUsers = input.newMaxUsers - current.maxUsers;
      const unitUserPrice = isPerpetual
        ? (rates.extraUserPerpetuaUSD ?? 35)
        : Math.round((rates.extraUserTemporalUSD ?? 12) * factor * 100) / 100;
      usersCost = Math.round(deltaUsers * unitUserPrice * 100) / 100;
      items.push({
        concept: `Usuarios Adicionales (+${deltaUsers}, de ${current.maxUsers} a ${input.newMaxUsers})`,
        category: 'USERS',
        quantity: deltaUsers,
        unitPrice: unitUserPrice,
        subtotal: usersCost,
      });
    }

    let branchesCost = 0;
    if (input.newMaxBranches === 0 && current.maxBranches !== 0) {
      branchesCost = isPerpetual
        ? (rates.unlimitedBranchesPerpetuaUSD ?? 400)
        : Math.round((rates.unlimitedBranchesTemporalUSD ?? 180) * factor * 100) / 100;
      items.push({
        concept: 'Ampliación a Localidades / Sucursales Ilimitadas',
        category: 'BRANCHES',
        quantity: 1,
        unitPrice: branchesCost,
        subtotal: branchesCost,
      });
    } else if (input.newMaxBranches > current.maxBranches && current.maxBranches > 0) {
      const deltaBranches = input.newMaxBranches - current.maxBranches;
      const unitBranchPrice = isPerpetual
        ? (rates.extraBranchPerpetuaUSD ?? 80)
        : Math.round((rates.extraBranchTemporalUSD ?? 36) * factor * 100) / 100;
      branchesCost = Math.round(deltaBranches * unitBranchPrice * 100) / 100;
      items.push({
        concept: `Localidades / Sucursales Adicionales (+${deltaBranches}, de ${current.maxBranches} a ${input.newMaxBranches})`,
        category: 'BRANCHES',
        quantity: deltaBranches,
        unitPrice: unitBranchPrice,
        subtotal: branchesCost,
      });
    }

    let modulesCost = 0;
    const advancedModulesPricing = rates.modules || DEFAULT_LICENSE_PRICING_RATES.modules;
    const currentSet = new Set(current.modulesAllowed || []);
    const expandedRequested = input.modulesAllowed.includes('*')
      ? Object.keys(advancedModulesPricing)
      : input.modulesAllowed;

    for (const modKey of expandedRequested) {
      if (currentSet.has('*') || currentSet.has(modKey)) continue;
      const p = advancedModulesPricing[modKey];
      if (p) {
        const customPrice = input.customModulePrices?.[modKey];
        const defaultPrice = isPerpetual
          ? p.perpetuaUSD
          : Math.round(p.temporalUSD * factor * 100) / 100;
        const modPrice =
          typeof customPrice === 'number' && !Number.isNaN(customPrice) && customPrice >= 0
            ? Math.round(customPrice * 100) / 100
            : defaultPrice;
        modulesCost = Math.round((modulesCost + modPrice) * 100) / 100;
        items.push({
          concept: `Módulo Nuevo Agregado: ${p.label}`,
          category: 'MODULES',
          quantity: 1,
          unitPrice: modPrice,
          subtotal: modPrice,
        });
      }
    }

    let supportCost = 0;
    if (!current.hasSupport && input.hasSupport && isPerpetual) {
      supportCost = rates.supportPerpetuaUSD ?? 80;
      items.push({
        concept: 'Activación de Póliza de Soporte Técnico Prioritario',
        category: 'SUPPORT',
        quantity: 1,
        unitPrice: supportCost,
        subtotal: supportCost,
      });
    }

    const subtotal = Math.round((typeCost + usersCost + branchesCost + modulesCost + supportCost) * 100) / 100;
    const discount = Math.max(0, Number(input.discount) || 0);
    let totalCost = Math.max(0, Math.round((subtotal - discount) * 100) / 100);

    if (typeof input.manualTotalCost === 'number' && input.manualTotalCost >= 0) {
      totalCost = input.manualTotalCost;
      const diff = subtotal - totalCost;
      if (diff !== 0) {
        items.push({
          concept: diff > 0 ? 'Ajuste / Descuento Comercial Acordado' : 'Ajuste Comercial Especial',
          category: diff > 0 ? 'DISCOUNT' : 'CUSTOM',
          quantity: 1,
          unitPrice: -diff,
          subtotal: -diff,
        });
      }
    }

    return {
      currency: 'USD',
      typeCost,
      usersCost,
      branchesCost,
      modulesCost,
      supportCost,
      subtotal,
      discount,
      totalCost,
      billingPeriod: isPerpetual
        ? 'Actualización a Perpetua'
        : input.addMonths > 0
          ? `Renovación / Ampliación (${input.addMonths} Meses)`
          : 'Ampliación de Capacidad',
      items,
    };
  }

  /**
   * Emite una licencia actualizada o renovada a partir de una licencia existente
   */
  static async upgradeOrRenewLicense(
    input: UpgradeLicenseInput,
    activeCompanyId?: string
  ): Promise<{
    licenseKey: string;
    licensePackage: string;
    pdfBase64: string;
    costBreakdown: LicenseCostBreakdown;
    expiresAt: string | null;
    previousSummary: DecodedLicenseSummary;
  }> {
    const current = await this.decodeExistingLicense({
      licensePackage: input.currentLicensePackage,
      companyId: input.companyId || activeCompanyId,
    });

    const rates = await this.getPricingRates();
    const costBreakdown = this.calculateUpgradeOrRenewalCost(current, input, rates);

    const companyName = (input.companyName || current.companyName || '').trim().toUpperCase();
    const companyRif = (input.companyRif ?? current.companyRif ?? '').toString().trim().toUpperCase();
    const hardwareFingerprint = (input.hardwareFingerprint || current.hardwareFingerprint).trim().toUpperCase();

    let newExpiresAt: Date | null = null;
    let durationMonthsForPdf = 12;
    if (input.newType === 'temporal') {
      const baseDate =
        input.renewFromToday || current.isExpired || !current.expiresAt
          ? new Date()
          : new Date(current.expiresAt);
      if (input.addMonths > 0) {
        baseDate.setMonth(baseDate.getMonth() + input.addMonths);
        durationMonthsForPdf = input.addMonths;
      } else if (current.expiresAt && !current.isExpired) {
        const diffMonths = Math.max(
          1,
          Math.round((baseDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30))
        );
        durationMonthsForPdf = diffMonths;
      } else {
        baseDate.setMonth(baseDate.getMonth() + 12);
        durationMonthsForPdf = 12;
      }
      newExpiresAt = baseDate;
    }

    const readableKey = this.generateLicenseKey(hardwareFingerprint, input.newType);
    const payload = {
      v: 2,
      fp: hardwareFingerprint,
      companyName,
      companyRif,
      type: input.newType,
      expiresAt: newExpiresAt ? newExpiresAt.toISOString() : null,
      maxUsers: input.newMaxUsers,
      maxBranches: input.newMaxBranches,
      hasSupport: Boolean(input.hasSupport),
      modules: input.modulesAllowed,
      issuedAt: new Date().toISOString(),
      licenseKey: readableKey,
      totalCost: costBreakdown.totalCost,
      costBreakdown,
      upgradedFromKey: current.licenseKey,
    };

    const licensePackage = this.signLicensePackage(payload);
    const applyToCompanyId = input.applyNow ? activeCompanyId : undefined;

    if (applyToCompanyId) {
      await this.activateLicense(applyToCompanyId, {
        licenseKey: licensePackage,
        hardwareFingerprint,
      });
    }

    const now = new Date();
    const daysRemaining = newExpiresAt
      ? Math.max(0, Math.ceil((newExpiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
      : null;

    const licenseInfo: LicenseInfo = {
      id: crypto.randomUUID(),
      companyId: applyToCompanyId || 'external-company',
      companyName,
      companyRif,
      licenseKey: readableKey,
      type: input.newType,
      expiresAt: newExpiresAt ? newExpiresAt.toISOString() : null,
      hardwareFingerprint,
      modulesAllowed: input.modulesAllowed,
      maxUsers: input.newMaxUsers,
      maxBranches: input.newMaxBranches,
      hasSupport: Boolean(input.hasSupport),
      isActive: true,
      status: 'ACTIVE',
      daysRemaining,
      totalCost: costBreakdown.totalCost,
      costBreakdown,
    };

    const pdfBuffer = LicensesPdfEngine.generateLicenseCertificatePDF(
      licenseInfo,
      costBreakdown,
      licensePackage
    );

    return {
      licenseKey: readableKey,
      licensePackage,
      pdfBase64: pdfBuffer.toString('base64'),
      costBreakdown,
      expiresAt: newExpiresAt ? newExpiresAt.toISOString() : null,
      previousSummary: current,
    };
  }
}
