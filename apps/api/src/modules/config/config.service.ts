import { query, withTransaction } from '../../db';
import {
  UpdateCompanyInput,
  BranchInput,
  UpdateBranchInput,
  WarehouseInput,
  UpdateWarehouseInput,
  UpdateBusinessRulesInput,
  CompanySmtpConfigInput,
  isSuperAdminRole,
} from '@ero/shared';
import crypto from 'crypto';
import { LicensesService } from '../licenses/licenses.service';
import { syncSystemPermissions, SYSTEM_PERMISSIONS } from '../../db/seedPermissions';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { InventoryService } from '../inventory/inventory.service';
import { AccountingService } from '../accounting/accounting.service';
import { MailerService } from '../../services/mailer.service';

export class ConfigService {
  private static logoColumnsEnsured = false;
  private static smtpColumnsEnsured = false;

  private static async ensureSmtpColumns() {
    if (this.smtpColumnsEnsured) return;
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_host VARCHAR(150) DEFAULT NULL`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_port INT DEFAULT NULL`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_user VARCHAR(150) DEFAULT NULL`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_password LONGTEXT DEFAULT NULL`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_from_name VARCHAR(150) DEFAULT NULL`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_secure VARCHAR(20) NOT NULL DEFAULT 'tls'`);
    } catch {}
    try {
      await query(`ALTER TABLE companies ADD COLUMN smtp_enabled TINYINT(1) NOT NULL DEFAULT 0`);
    } catch {}
    this.smtpColumnsEnsured = true;
  }

  private static async ensureLogoColumns() {
    if (this.logoColumnsEnsured) return;
    try {
      await query(`
        ALTER TABLE companies
        ADD COLUMN show_logo_in_reports TINYINT(1) NOT NULL DEFAULT 1
      `);
    } catch {}
    try {
      await query(`
        ALTER TABLE companies
        ADD COLUMN report_logo_type VARCHAR(20) NOT NULL DEFAULT 'default'
      `);
    } catch {}
    try {
      await query(`
        ALTER TABLE companies
        ADD COLUMN report_currency VARCHAR(10) NOT NULL DEFAULT 'BOTH'
      `);
    } catch {}
    try {
      await query(`
        ALTER TABLE companies
        ADD COLUMN custom_logo_url LONGTEXT DEFAULT NULL
      `);
    } catch {}
    try {
      await query(`
        ALTER TABLE companies
        ADD COLUMN auto_sync_bcv TINYINT(1) NOT NULL DEFAULT 1
      `);
    } catch {}
    this.logoColumnsEnsured = true;
  }

  /**
   * Obtiene la información general de la empresa
   */
  static async getCompany(companyId: string) {
    await this.ensureLogoColumns();

    let rows: any[] = [];
    try {
      rows = await query<any>(
        `SELECT id, rif, legal_name, trade_name, fiscal_address, phone, email,
                is_special_taxpayer, iva_retention_rate, currency_base, currency_secondary,
                report_currency, show_logo_in_reports, report_logo_type, custom_logo_url,
                auto_sync_bcv, is_active
         FROM companies
         WHERE id = ?`,
        [companyId]
      );
    } catch {
      // Fallback si las columnas aún no están mapeadas en mock
      rows = await query<any>(
        `SELECT id, rif, legal_name, trade_name, fiscal_address, phone, email,
                is_special_taxpayer, iva_retention_rate, currency_base, currency_secondary, is_active
         FROM companies
         WHERE id = ?`,
        [companyId]
      );
    }

    if (rows.length === 0) {
      // Fallback para demo si aún no existe en DB
      return {
        id: companyId,
        rif: 'J-12345678-9',
        legalName: 'CORPORACION VENEZOLANA ERO C.A.',
        tradeName: 'ERO DISTRIBUCION',
        fiscalAddress: 'Av. Francisco de Miranda, Torre Cavendes, Piso 8, Chacao, Caracas, Venezuela',
        phone: '+58 212 555-0199',
        email: 'administracion@erove.com',
        isSpecialTaxpayer: true,
        ivaRetentionRate: 75.0,
        currencyBase: 'USD',
        currencySecondary: 'VES',
        reportCurrency: 'BOTH' as const,
        showLogoInReports: true,
        reportLogoType: 'default' as const,
        customLogoUrl: null,
        autoSyncBcv: true,
        isActive: true,
      };
    }

    const c = rows[0];
    return {
      id: c.id,
      rif: c.rif,
      legalName: c.legal_name,
      tradeName: c.trade_name,
      fiscalAddress: c.fiscal_address,
      phone: c.phone,
      email: c.email,
      isSpecialTaxpayer: Boolean(c.is_special_taxpayer),
      ivaRetentionRate: Number(c.iva_retention_rate),
      currencyBase: c.currency_base,
      currencySecondary: c.currency_secondary,
      reportCurrency: (c.report_currency === 'VES' || c.report_currency === 'USD' ? c.report_currency : 'BOTH') as 'VES' | 'USD' | 'BOTH',
      showLogoInReports: c.show_logo_in_reports !== undefined ? Boolean(c.show_logo_in_reports) : true,
      reportLogoType: (c.report_logo_type === 'custom' ? 'custom' : 'default') as 'default' | 'custom',
      customLogoUrl: c.custom_logo_url || null,
      autoSyncBcv: c.auto_sync_bcv !== undefined && c.auto_sync_bcv !== null ? Boolean(c.auto_sync_bcv) : true,
      isActive: Boolean(c.is_active),
    };
  }

  /**
   * Actualiza el perfil de la empresa
   */
  static async updateCompany(companyId: string, input: UpdateCompanyInput) {
    await this.ensureLogoColumns();

    // Validar que la nueva Razón Social no viole la licencia activa vinculada
    const licRows = await query<any>(
      `SELECT company_name, type, is_active FROM licenses WHERE company_id = ? AND is_active = 1 LIMIT 1`,
      [companyId]
    );
    if (licRows.length > 0 && licRows[0].company_name && licRows[0].type !== 'trial') {
      const normLic = LicensesService.normalizeCompanyName(licRows[0].company_name);
      const normInput = LicensesService.normalizeCompanyName(input.legalName);
      if (normLic && normInput && normLic !== normInput) {
        throw new Error(
          `No es posible cambiar la Razón Social a "${input.legalName}" porque la licencia empresarial activa está vinculada exclusivamente a "${licRows[0].company_name}". Para cambiar la Razón Social debe registrar una nueva licencia correspondiente.`
        );
      }
    }

    try {
      await query(
        `UPDATE companies
         SET legal_name = ?, trade_name = ?, rif = ?, fiscal_address = ?,
             phone = ?, email = ?, is_special_taxpayer = ?, iva_retention_rate = ?,
             currency_base = ?, currency_secondary = ?, report_currency = ?,
             show_logo_in_reports = ?, report_logo_type = ?, custom_logo_url = ?,
             auto_sync_bcv = ?
         WHERE id = ?`,
        [
          input.legalName,
          input.tradeName || null,
          input.rif,
          input.fiscalAddress,
          input.phone || null,
          input.email || null,
          input.isSpecialTaxpayer ? 1 : 0,
          input.ivaRetentionRate,
          input.currencyBase,
          input.currencySecondary,
          input.reportCurrency || 'BOTH',
          input.showLogoInReports !== false ? 1 : 0,
          input.reportLogoType || 'default',
          input.customLogoUrl || null,
          input.autoSyncBcv !== false ? 1 : 0,
          companyId,
        ]
      );
    } catch {
      // Si la tabla no está inicializada localmente, respondemos con los datos actualizados
    }

    return {
      id: companyId,
      ...input,
      autoSyncBcv: input.autoSyncBcv !== false,
      isActive: true,
    };
  }

  /**
   * Obtiene la configuración SMTP de la empresa
   */
  static async getCompanySmtp(companyId: string) {
    await this.ensureSmtpColumns();

    const envConfig = await MailerService.getConfig();

    const rows = await query<any>(
      `SELECT smtp_host, smtp_port, smtp_user, smtp_password, smtp_from_name, smtp_secure, smtp_enabled
       FROM companies
       WHERE id = ? LIMIT 1`,
      [companyId]
    );

    const c = rows[0] || {};
    const hasCompanyPassword = Boolean(c.smtp_password);
    const isCompanyEnabled = Boolean(c.smtp_enabled);

    return {
      smtpHost: c.smtp_host || '',
      smtpPort: c.smtp_port ? Number(c.smtp_port) : 587,
      smtpUser: c.smtp_user || '',
      smtpFromName: c.smtp_from_name || '',
      smtpSecure: (c.smtp_secure === 'ssl' ? 'ssl' : c.smtp_secure === 'none' ? 'none' : 'tls') as 'tls' | 'ssl' | 'none',
      smtpEnabled: isCompanyEnabled,
      hasPasswordConfigured: hasCompanyPassword,
      isUsingEnvFallback: !isCompanyEnabled && envConfig.isConfigured,
      envFallbackHost: envConfig.isConfigured ? envConfig.host : null,
      envFallbackPort: envConfig.isConfigured ? envConfig.port : null,
      envFallbackUser: envConfig.isConfigured
        ? envConfig.user.replace(/^(.)(.*)(@.*)$/, (_, first, middle, domain) => `${first}${'*'.repeat(Math.min(middle.length, 5))}${domain}`)
        : null,
    };
  }

  /**
   * Actualiza la configuración SMTP de la empresa
   */
  static async updateCompanySmtp(companyId: string, input: CompanySmtpConfigInput) {
    await this.ensureSmtpColumns();

    let passwordClause = '';
    const params: any[] = [
      input.smtpHost ? input.smtpHost.trim() : null,
      input.smtpPort ? Number(input.smtpPort) : 587,
      input.smtpUser ? input.smtpUser.trim() : null,
      input.smtpFromName ? input.smtpFromName.trim() : null,
      input.smtpSecure || 'tls',
      input.smtpEnabled ? 1 : 0,
    ];

    if (input.smtpPassword && input.smtpPassword.trim() !== '') {
      const encryptedPassword = MailerService.encryptPassword(input.smtpPassword.trim());
      passwordClause = ', smtp_password = ?';
      params.push(encryptedPassword);
    }

    params.push(companyId);

    await query(
      `UPDATE companies
       SET smtp_host = ?, smtp_port = ?, smtp_user = ?, smtp_from_name = ?,
           smtp_secure = ?, smtp_enabled = ?
           ${passwordClause}
       WHERE id = ?`,
      params
    );

    return this.getCompanySmtp(companyId);
  }

  /**
   * Prueba en vivo la configuración SMTP de la empresa (o credenciales provisionales sin guardar)
   */
  static async testCompanySmtp(
    companyId: string,
    customParams?: {
      host?: string;
      port?: number;
      user?: string;
      pass?: string;
      secure?: boolean;
    }
  ) {
    await this.ensureSmtpColumns();

    if (customParams && customParams.host && customParams.user && customParams.pass) {
      return MailerService.testCustomConnection({
        host: customParams.host,
        port: customParams.port || 587,
        user: customParams.user,
        pass: customParams.pass,
        secure: customParams.secure,
      });
    }

    // Probar con la configuración de la empresa (o fallback a .env si está usando fallback)
    return MailerService.checkStatus(companyId);
  }

  // Cache para evitar saturar de notificaciones identicas de fallo a la misma empresa en menos de 20 minutos
  private static lastFailureNotificationTimes = new Map<string, number>();

  /**
   * Obtiene si la actualizacion automatica de la tasa BCV esta activada
   */
  static async getAutoSyncBcv(companyId: string): Promise<boolean> {
    await this.ensureLogoColumns();
    try {
      const rows = await query<any>(`SELECT auto_sync_bcv FROM companies WHERE id = ?`, [companyId]);
      if (rows.length > 0 && rows[0].auto_sync_bcv !== undefined && rows[0].auto_sync_bcv !== null) {
        return Boolean(rows[0].auto_sync_bcv);
      }
    } catch {}
    return true;
  }

  /**
   * Activa o desactiva la actualizacion automatica de la tasa BCV para la empresa
   */
  static async setAutoSyncBcv(companyId: string, enabled: boolean): Promise<boolean> {
    await this.ensureLogoColumns();
    try {
      await query(`UPDATE companies SET auto_sync_bcv = ? WHERE id = ?`, [enabled ? 1 : 0, companyId]);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Registra y notifica formalmente el fallo al obtener la tasa oficial del BCV
   */
  static async recordBcvSyncFailure(companyId: string, errorReason: string): Promise<void> {
    const now = Date.now();
    const lastNotified = this.lastFailureNotificationTimes.get(companyId) || 0;
    const THROTTLE_MS = 20 * 60 * 1000; // 20 minutos de ventana entre alertas persistentes

    // Emitir inmediatamente evento en tiempo real a la empresa para refrescar estado en UI
    try {
      RealtimeService.emitToCompany(companyId, 'bcv:sync-error', {
        error: errorReason,
        timestamp: new Date().toISOString(),
      });
    } catch {}

    if (now - lastNotified < THROTTLE_MS) {
      return; // Ya notificado recientemente en BD para evitar saturar la bandeja de entrada
    }

    this.lastFailureNotificationTimes.set(companyId, now);

    try {
      // Buscar usuarios administradores o con permiso para modificar tasas de la empresa
      const adminUsers = await query<any>(
        `SELECT DISTINCT u.id, u.email, u.full_name
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.company_id = ? AND u.is_active = 1
           AND (r.name LIKE '%admin%' OR r.permissions LIKE '%pricing.exchange_rate%' OR r.permissions LIKE '%config.write%')`,
        [companyId]
      );

      const recipients = adminUsers.length > 0 ? adminUsers : await query<any>(
        `SELECT id, email, full_name FROM users WHERE company_id = ? AND is_active = 1 LIMIT 3`,
        [companyId]
      );

      const title = 'Fallo en Sincronización Automática de Tasa BCV';
      const message = `No fue posible obtener la tasa oficial del dólar desde el BCV. Motivo: ${errorReason}. Por favor verifique la conexión a internet o actualice la tasa manualmente.`;

      for (const user of recipients) {
        await NotificationsService.createNotification(
          companyId,
          user.id,
          'SYSTEM',
          title,
          message,
          {
            errorReason,
            source: 'bcv-auto-sync',
            attemptedAt: new Date().toISOString(),
          }
        );
      }
    } catch (err: any) {
      console.error('[ConfigService] Error al registrar notificacion de fallo BCV:', err.message);
    }
  }

  /**
   * Obtiene las sucursales registradas con recuento de depósitos
   */
  static async getBranches(companyId: string) {
    try {
      const rows = await query<any>(
        `SELECT b.id, b.company_id, b.code, b.name, b.address, b.phone, b.is_main, b.is_active,
                COUNT(w.id) as warehouses_count
         FROM branches b
         LEFT JOIN warehouses w ON b.id = w.branch_id AND w.is_active = 1
         WHERE b.company_id = ?
         GROUP BY b.id
         ORDER BY b.is_main DESC, b.code ASC`,
        [companyId]
      );

      if (rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          companyId: r.company_id,
          code: r.code,
          name: r.name,
          address: r.address,
          phone: r.phone,
          isMain: Boolean(r.is_main),
          isActive: Boolean(r.is_active),
          warehousesCount: Number(r.warehouses_count),
        }));
      }
    } catch {
      // Fallback memoria
    }

    return [
      {
        id: '11111111-1111-1111-1111-111111111111',
        companyId,
        code: 'SUC-01',
        name: 'Sede Principal Caracas',
        address: 'Av. Libertador, Edif. Ero, La Candelaria',
        phone: '+58 212 555-1001',
        isMain: true,
        isActive: true,
        warehousesCount: 2,
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        companyId,
        code: 'SUC-02',
        name: 'Sucursal Las Mercedes',
        address: 'Calle Madrid con Monterrey, Las Mercedes',
        phone: '+58 212 999-2002',
        isMain: false,
        isActive: true,
        warehousesCount: 1,
      },
    ];
  }

  /**
   * Crea una nueva sucursal
   */
  static async createBranch(companyId: string, input: BranchInput) {
    if (input.isActive !== false) {
      await LicensesService.checkBranchLimit(companyId);
    }

    const branchId = crypto.randomUUID();
    try {
      if (input.isMain) {
        await query(`UPDATE branches SET is_main = 0 WHERE company_id = ?`, [companyId]);
      }
      await query(
        `INSERT INTO branches (id, company_id, code, name, address, phone, is_main, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          branchId,
          companyId,
          input.code.toUpperCase(),
          input.name,
          input.address || null,
          input.phone || null,
          input.isMain ? 1 : 0,
          input.isActive ? 1 : 0,
        ]
      );
    } catch {
      // Fallback
    }

    return {
      id: branchId,
      companyId,
      code: input.code.toUpperCase(),
      name: input.name,
      address: input.address,
      phone: input.phone,
      isMain: input.isMain,
      isActive: input.isActive,
      warehousesCount: 0,
    };
  }

  /**
   * Actualiza una sucursal existente
   */
  static async updateBranch(companyId: string, id: string, input: UpdateBranchInput) {
    const rows = await query<any>(
      `SELECT * FROM branches WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Sucursal no encontrada');
    }
    const current = rows[0];
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : current.code;
    const name = input.name !== undefined ? input.name.trim() : current.name;
    const address = input.address !== undefined ? input.address : current.address;
    const phone = input.phone !== undefined ? input.phone : current.phone;
    const isMain = input.isMain !== undefined ? input.isMain : Boolean(current.is_main);
    const isActive = input.isActive !== undefined ? input.isActive : Boolean(current.is_active);

    if (isMain && !current.is_main) {
      await query(`UPDATE branches SET is_main = 0 WHERE company_id = ?`, [companyId]);
    }

    await query(
      `UPDATE branches SET code = ?, name = ?, address = ?, phone = ?, is_main = ?, is_active = ?
       WHERE id = ? AND company_id = ?`,
      [code, name, address, phone, isMain ? 1 : 0, isActive ? 1 : 0, id, companyId]
    );

    return {
      id,
      companyId,
      code,
      name,
      address,
      phone,
      isMain,
      isActive,
    };
  }

  /**
   * Elimina una sucursal: física si no tiene registros asociados, o lógica si tiene operaciones
   */
  static async deleteBranch(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT * FROM branches WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Sucursal no encontrada');
    }
    const current = rows[0];

    // Verificar si es la única sucursal principal
    if (current.is_main) {
      const otherBranches = await query<any>(
        `SELECT id FROM branches WHERE company_id = ? AND id != ? AND is_active = 1 LIMIT 1`,
        [companyId, id]
      );
      if (otherBranches.length > 0) {
        await query(`UPDATE branches SET is_main = 1 WHERE id = ?`, [otherBranches[0].id]);
      }
    }

    // Comprobar registros operacionales asociados
    const [invoices] = await query<any>(`SELECT COUNT(*) as cnt FROM sales_invoices WHERE branch_id = ?`, [id]);
    const [movements] = await query<any>(`SELECT COUNT(*) as cnt FROM inventory_movements WHERE branch_id = ?`, [id]);
    const [registers] = await query<any>(`SELECT COUNT(*) as cnt FROM cash_registers WHERE branch_id = ?`, [id]);
    const [quotations] = await query<any>(`SELECT COUNT(*) as cnt FROM sales_quotations WHERE branch_id = ?`, [id]);
    const [deliveries] = await query<any>(`SELECT COUNT(*) as cnt FROM delivery_notes WHERE branch_id = ?`, [id]);

    const hasOperationalRecords =
      (invoices?.cnt || 0) > 0 ||
      (movements?.cnt || 0) > 0 ||
      (registers?.cnt || 0) > 0 ||
      (quotations?.cnt || 0) > 0 ||
      (deliveries?.cnt || 0) > 0;

    if (hasOperationalRecords) {
      // Eliminación lógica / Desactivación
      await query(`UPDATE branches SET is_active = 0 WHERE id = ?`, [id]);
      await query(`UPDATE warehouses SET is_active = 0 WHERE branch_id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'La sucursal posee registros operativos asociados (ventas, movimientos o cajas). Ha sido desactivada lógicamente para proteger el historial contable y fiscal.',
      };
    } else {
      // Eliminación física limpia
      await query(`DELETE FROM user_branches WHERE branch_id = ?`, [id]);
      await query(`DELETE FROM user_warehouses WHERE warehouse_id IN (SELECT id FROM warehouses WHERE branch_id = ?)`, [id]);
      await query(`DELETE FROM product_locations WHERE warehouse_id IN (SELECT id FROM warehouses WHERE branch_id = ?)`, [id]);
      await query(`DELETE FROM product_stocks WHERE warehouse_id IN (SELECT id FROM warehouses WHERE branch_id = ?)`, [id]);
      await query(`DELETE FROM warehouses WHERE branch_id = ?`, [id]);
      await query(`DELETE FROM branches WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Sucursal y sus depósitos eliminados permanentemente del sistema.',
      };
    }
  }

  /**
   * Obtiene los almacenes/depósitos de la empresa o filtrados por sucursal
   */
  static async getWarehouses(companyId: string, branchId?: string) {
    try {
      const sql = `SELECT w.id, w.branch_id, w.code, w.name, w.is_default, w.is_default_sales, w.is_default_purchases, w.is_active,
                          b.name as branch_name, b.code as branch_code
                   FROM warehouses w
                   INNER JOIN branches b ON w.branch_id = b.id
                   WHERE b.company_id = ? ${branchId ? 'AND w.branch_id = ?' : ''}
                   ORDER BY b.code ASC, w.is_default_sales DESC, w.is_default DESC, w.code ASC`;
      const params = branchId ? [companyId, branchId] : [companyId];
      const rows = await query<any>(sql, params);

      if (rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          branchId: r.branch_id,
          branchName: r.branch_name,
          branchCode: r.branch_code,
          code: r.code,
          name: r.name,
          isDefault: Boolean(r.is_default || r.is_default_sales || r.is_default_purchases),
          isDefaultSales: Boolean(r.is_default_sales),
          isDefaultPurchases: Boolean(r.is_default_purchases),
          isActive: Boolean(r.is_active),
        }));
      }
    } catch {
      // Fallback
    }

    return [
      {
        id: 'w1111111-1111-1111-1111-111111111111',
        branchId: '11111111-1111-1111-1111-111111111111',
        branchName: 'Sede Principal Caracas',
        branchCode: 'SUC-01',
        code: 'ALM-01',
        name: 'Almacén Central Mayorista',
        isDefault: true,
        isDefaultSales: true,
        isDefaultPurchases: true,
        isActive: true,
      },
      {
        id: 'w2222222-2222-2222-2222-222222222222',
        branchId: '11111111-1111-1111-1111-111111111111',
        branchName: 'Sede Principal Caracas',
        branchCode: 'SUC-01',
        code: 'TIENDA-01',
        name: 'Piso de Venta Caracas',
        isDefault: false,
        isDefaultSales: false,
        isDefaultPurchases: false,
        isActive: true,
      },
      {
        id: 'w3333333-3333-3333-3333-333333333333',
        branchId: '22222222-2222-2222-2222-222222222222',
        branchName: 'Sucursal Las Mercedes',
        branchCode: 'SUC-02',
        code: 'ALM-LM01',
        name: 'Depósito Las Mercedes',
        isDefault: true,
        isDefaultSales: true,
        isDefaultPurchases: true,
        isActive: true,
      },
    ];
  }

  /**
   * Crea un nuevo depósito
   */
  static async createWarehouse(companyId: string, input: WarehouseInput) {
    const warehouseId = crypto.randomUUID();
    const isDefaultSales = Boolean(input.isDefaultSales);
    const isDefaultPurchases = Boolean(input.isDefaultPurchases);
    const isDefault = Boolean(input.isDefault || isDefaultSales || isDefaultPurchases);

    try {
      if (isDefaultSales) {
        await query(`UPDATE warehouses SET is_default_sales = 0 WHERE branch_id = ?`, [input.branchId]);
      }
      if (isDefaultPurchases) {
        await query(`UPDATE warehouses SET is_default_purchases = 0 WHERE branch_id = ?`, [input.branchId]);
      }
      if (input.isDefault) {
        await query(`UPDATE warehouses SET is_default = 0 WHERE branch_id = ?`, [input.branchId]);
      }

      await query(
        `INSERT INTO warehouses (id, branch_id, code, name, is_default, is_default_sales, is_default_purchases, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          warehouseId,
          input.branchId,
          input.code.toUpperCase(),
          input.name,
          isDefault ? 1 : 0,
          isDefaultSales ? 1 : 0,
          isDefaultPurchases ? 1 : 0,
          input.isActive ? 1 : 0,
        ]
      );
    } catch {
      // Fallback
    }

    return {
      id: warehouseId,
      branchId: input.branchId,
      code: input.code.toUpperCase(),
      name: input.name,
      isDefault,
      isDefaultSales,
      isDefaultPurchases,
      isActive: input.isActive,
    };
  }

  /**
   * Actualiza un depósito existente
   */
  static async updateWarehouse(companyId: string, id: string, input: UpdateWarehouseInput) {
    const rows = await query<any>(
      `SELECT w.* FROM warehouses w
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE w.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Depósito no encontrado');
    }
    const current = rows[0];
    const branchId = input.branchId !== undefined ? input.branchId : current.branch_id;
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : current.code;
    const name = input.name !== undefined ? input.name.trim() : current.name;
    const isDefaultSales = input.isDefaultSales !== undefined ? input.isDefaultSales : Boolean(current.is_default_sales);
    const isDefaultPurchases = input.isDefaultPurchases !== undefined ? input.isDefaultPurchases : Boolean(current.is_default_purchases);
    const isDefault = input.isDefault !== undefined ? input.isDefault : Boolean(current.is_default || isDefaultSales || isDefaultPurchases);
    const isActive = input.isActive !== undefined ? input.isActive : Boolean(current.is_active);

    if (isDefaultSales && !current.is_default_sales) {
      await query(`UPDATE warehouses SET is_default_sales = 0 WHERE branch_id = ?`, [branchId]);
    }
    if (isDefaultPurchases && !current.is_default_purchases) {
      await query(`UPDATE warehouses SET is_default_purchases = 0 WHERE branch_id = ?`, [branchId]);
    }
    if (isDefault && !current.is_default) {
      await query(`UPDATE warehouses SET is_default = 0 WHERE branch_id = ?`, [branchId]);
    }

    await query(
      `UPDATE warehouses SET branch_id = ?, code = ?, name = ?, is_default = ?, is_default_sales = ?, is_default_purchases = ?, is_active = ?
       WHERE id = ?`,
      [branchId, code, name, isDefault ? 1 : 0, isDefaultSales ? 1 : 0, isDefaultPurchases ? 1 : 0, isActive ? 1 : 0, id]
    );

    return {
      id,
      branchId,
      code,
      name,
      isDefault,
      isDefaultSales,
      isDefaultPurchases,
      isActive,
    };
  }

  /**
   * Elimina un depósito: física si no tiene registros/stock, o lógica si tiene operaciones
   */
  static async deleteWarehouse(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT w.* FROM warehouses w
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE w.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Depósito no encontrado');
    }

    // Verificar si tiene stock activo mayor a 0
    const [stocks] = await query<any>(
      `SELECT COUNT(*) as cnt FROM product_stocks WHERE warehouse_id = ? AND current_stock > 0`,
      [id]
    );
    // Verificar si tiene movimientos de inventario históricos
    const [movements] = await query<any>(
      `SELECT COUNT(*) as cnt FROM inventory_movements WHERE warehouse_id = ?`,
      [id]
    );
    // Verificar si tiene facturas asociadas
    const [invoices] = await query<any>(
      `SELECT COUNT(*) as cnt FROM sales_invoices WHERE warehouse_id = ?`,
      [id]
    );
    // Verificar si tiene despachos / notas de entrega
    const [deliveries] = await query<any>(
      `SELECT COUNT(*) as cnt FROM delivery_notes WHERE warehouse_id = ?`,
      [id]
    );

    const hasOperationalRecords =
      (stocks?.cnt || 0) > 0 ||
      (movements?.cnt || 0) > 0 ||
      (invoices?.cnt || 0) > 0 ||
      (deliveries?.cnt || 0) > 0;

    if (hasOperationalRecords) {
      // Eliminación lógica / Desactivación
      await query(`UPDATE warehouses SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'El depósito posee existencias de inventario o movimientos históricos. Ha sido desactivado lógicamente para preservar la integridad de datos.',
      };
    } else {
      // Eliminación física limpia
      await query(`DELETE FROM user_warehouses WHERE warehouse_id = ?`, [id]);
      await query(`DELETE FROM product_locations WHERE warehouse_id = ?`, [id]);
      await query(`DELETE FROM product_stocks WHERE warehouse_id = ?`, [id]);
      await query(`DELETE FROM warehouses WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Depósito eliminado permanentemente del sistema.',
      };
    }
  }

  /**
   * Obtiene las reglas de negocio configuradas
   */
  static async getBusinessRules(companyId: string, branchId?: string) {
    try {
      await query(`ALTER TABLE business_rules ADD COLUMN sales_book_source VARCHAR(20) NOT NULL DEFAULT 'INVOICES'`).catch(() => {});
      await query(`ALTER TABLE business_rules ADD COLUMN require_approval_duplicate_z TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
      const rows = await query<any>(
        `SELECT id, company_id, branch_id, allow_credit_sales, require_approval_discount,
                max_discount_allowed, pos_invoice_mode, sales_invoice_mode, tax_affects_final_price,
                enforce_credit_limit, require_approval_credit_exceeded, allow_negative_stock,
                require_approval_negative_stock, retention_period_years, composite_cost_source,
                show_raw_materials_in_pos, sales_book_source, require_approval_duplicate_z
         FROM business_rules
         WHERE company_id = ? AND (${branchId ? 'branch_id = ? OR branch_id IS NULL' : 'branch_id IS NULL'})
         ORDER BY branch_id DESC
         LIMIT 1`,
        branchId ? [companyId, branchId] : [companyId]
      );

      if (rows.length > 0) {
        const r = rows[0];
        return {
          id: r.id,
          companyId: r.company_id,
          branchId: r.branch_id,
          allowCreditSales: Boolean(r.allow_credit_sales),
          requireApprovalDiscount: Boolean(r.require_approval_discount),
          maxDiscountAllowed: Number(r.max_discount_allowed),
          posInvoiceMode: r.pos_invoice_mode || 'normal_printer',
          salesInvoiceMode: r.sales_invoice_mode || 'free_form',
          taxAffectsFinalPrice: Boolean(r.tax_affects_final_price),
          enforceCreditLimit: Boolean(r.enforce_credit_limit),
          requireApprovalCreditExceeded: Boolean(r.require_approval_credit_exceeded !== undefined ? r.require_approval_credit_exceeded : 1),
          allowNegativeStock: Boolean(r.allow_negative_stock !== undefined ? r.allow_negative_stock : 1),
          requireApprovalNegativeStock: Boolean(r.require_approval_negative_stock !== undefined ? r.require_approval_negative_stock : 1),
          retentionPeriodYears: Number(r.retention_period_years),
          compositeCostSource: (r.composite_cost_source === 'SALE_PRICE' ? 'SALE_PRICE' : 'COST_PRICE') as 'COST_PRICE' | 'SALE_PRICE',
          showRawMaterialsInPos: Boolean(r.show_raw_materials_in_pos !== undefined ? r.show_raw_materials_in_pos : 0),
          salesBookSource: (r.sales_book_source === 'FISCAL_Z' ? 'FISCAL_Z' : 'INVOICES') as 'INVOICES' | 'FISCAL_Z',
          requireApprovalDuplicateZ: Boolean(r.require_approval_duplicate_z !== undefined ? r.require_approval_duplicate_z : 1),
        };
      }
    } catch {
      // Fallback
    }

    return {
      companyId,
      branchId: branchId || null,
      allowCreditSales: true,
      requireApprovalDiscount: true,
      maxDiscountAllowed: 10.0,
      posInvoiceMode: 'normal_printer' as const,
      salesInvoiceMode: 'free_form' as const,
      taxAffectsFinalPrice: true,
      enforceCreditLimit: true,
      requireApprovalCreditExceeded: true,
      allowNegativeStock: true,
      requireApprovalNegativeStock: true,
      retentionPeriodYears: 5,
      compositeCostSource: 'COST_PRICE' as const,
      showRawMaterialsInPos: false,
      salesBookSource: 'INVOICES' as const,
      requireApprovalDuplicateZ: true,
    };
  }

  /**
   * Actualiza las reglas de negocio
   */
  static async updateBusinessRules(companyId: string, input: UpdateBusinessRulesInput) {
    const id = crypto.randomUUID();
    try {
      await query(`ALTER TABLE business_rules ADD COLUMN sales_book_source VARCHAR(20) NOT NULL DEFAULT 'INVOICES'`).catch(() => {});
      await query(`ALTER TABLE business_rules ADD COLUMN require_approval_duplicate_z TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
      await query(
        `INSERT INTO business_rules (
           id, company_id, branch_id, allow_credit_sales, require_approval_discount,
           max_discount_allowed, pos_invoice_mode, sales_invoice_mode, tax_affects_final_price,
           enforce_credit_limit, require_approval_credit_exceeded, allow_negative_stock,
           require_approval_negative_stock, retention_period_years, composite_cost_source,
           show_raw_materials_in_pos, sales_book_source, require_approval_duplicate_z
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           allow_credit_sales = VALUES(allow_credit_sales),
           require_approval_discount = VALUES(require_approval_discount),
           max_discount_allowed = VALUES(max_discount_allowed),
           pos_invoice_mode = VALUES(pos_invoice_mode),
           sales_invoice_mode = VALUES(sales_invoice_mode),
           tax_affects_final_price = VALUES(tax_affects_final_price),
           enforce_credit_limit = VALUES(enforce_credit_limit),
           require_approval_credit_exceeded = VALUES(require_approval_credit_exceeded),
           allow_negative_stock = VALUES(allow_negative_stock),
           require_approval_negative_stock = VALUES(require_approval_negative_stock),
           retention_period_years = VALUES(retention_period_years),
           composite_cost_source = VALUES(composite_cost_source),
           show_raw_materials_in_pos = VALUES(show_raw_materials_in_pos),
           sales_book_source = VALUES(sales_book_source),
           require_approval_duplicate_z = VALUES(require_approval_duplicate_z)`,
        [
          id,
          companyId,
          input.branchId || null,
          input.allowCreditSales ? 1 : 0,
          input.requireApprovalDiscount ? 1 : 0,
          input.maxDiscountAllowed,
          input.posInvoiceMode,
          input.salesInvoiceMode || 'free_form',
          input.taxAffectsFinalPrice ? 1 : 0,
          input.enforceCreditLimit ? 1 : 0,
          input.requireApprovalCreditExceeded ? 1 : 0,
          input.allowNegativeStock ? 1 : 0,
          input.requireApprovalNegativeStock ? 1 : 0,
          input.retentionPeriodYears,
          input.compositeCostSource || 'COST_PRICE',
          input.showRawMaterialsInPos ? 1 : 0,
          input.salesBookSource || 'INVOICES',
          input.requireApprovalDuplicateZ !== false ? 1 : 0,
        ]
      );
    } catch {
      // Fallback
    }

    return {
      id,
      companyId,
      ...input,
    };
  }

  /**
   * Lista usuarios del sistema y sus roles
   */
  static async getUsers(companyId: string) {
    try {
      const rows = await query<any>(
        `SELECT u.id, u.username, u.email, u.full_name, u.role_id, u.is_2fa_enabled,
                u.is_active, u.all_branches, u.can_switch_warehouses, u.can_use_chat, u.last_login_at, r.name as role_name
         FROM users u
         LEFT JOIN roles r ON u.role_id = r.id
         WHERE u.company_id = ?
         ORDER BY u.created_at ASC`,
        [companyId]
      );

      if (rows.length > 0) {
        // Obtenemos sucursales asignadas
        const userBranchesRows = await query<any>(
          `SELECT ub.user_id, ub.branch_id, ub.is_default
           FROM user_branches ub
           INNER JOIN branches b ON ub.branch_id = b.id
           WHERE b.company_id = ?`,
          [companyId]
        );

        // Obtenemos almacenes asignados
        const userWarehousesRows = await query<any>(
          `SELECT uw.user_id, uw.warehouse_id, uw.is_default, w.branch_id
           FROM user_warehouses uw
           INNER JOIN warehouses w ON uw.warehouse_id = w.id
           INNER JOIN branches b ON w.branch_id = b.id
           WHERE b.company_id = ?`,
          [companyId]
        );

        const branchMap = new Map<string, string[]>();
        userBranchesRows.forEach((ub: any) => {
          if (!branchMap.has(ub.user_id)) branchMap.set(ub.user_id, []);
          branchMap.get(ub.user_id)!.push(ub.branch_id);
        });

        const warehouseMap = new Map<string, string[]>();
        const warehouseByBranchMap = new Map<string, Record<string, string>>();
        userWarehousesRows.forEach((uw: any) => {
          if (!warehouseMap.has(uw.user_id)) warehouseMap.set(uw.user_id, []);
          warehouseMap.get(uw.user_id)!.push(uw.warehouse_id);

          if (!warehouseByBranchMap.has(uw.user_id)) warehouseByBranchMap.set(uw.user_id, {});
          warehouseByBranchMap.get(uw.user_id)![uw.branch_id] = uw.warehouse_id;
        });

        return rows.map((u) => ({
          id: u.id,
          username: u.username,
          email: u.email,
          fullName: u.full_name,
          roleId: u.role_id,
          roleName: u.role_name || 'Sin Rol',
          is2faEnabled: Boolean(u.is_2fa_enabled),
          isActive: Boolean(u.is_active),
          allBranches: Boolean(u.all_branches ?? 1),
          canSwitchWarehouses: Boolean(u.can_switch_warehouses ?? 1),
          canUseChat: Boolean(u.can_use_chat ?? 1),
          branchIds: branchMap.get(u.id) || [],
          warehouseIds: warehouseMap.get(u.id) || [],
          warehouseByBranch: warehouseByBranchMap.get(u.id) || {},
          lastLoginAt: u.last_login_at,
        }));
      }
    } catch {
      // Fallback
    }

    return [
      {
        id: 'u1111111-1111-1111-1111-111111111111',
        username: 'admin',
        email: 'admin@erove.com',
        fullName: 'Administrador General',
        roleId: 'r1111111-1111-1111-1111-111111111111',
        roleName: 'Super Administrador',
        is2faEnabled: true,
        isActive: true,
        lastLoginAt: '2026-09-29 18:00:00',
      },
      {
        id: 'u2222222-2222-2222-2222-222222222222',
        username: 'cajero01',
        email: 'cajero1@erove.com',
        fullName: 'Cajero Principal',
        roleId: 'r2222222-2222-2222-2222-222222222222',
        roleName: 'Cajero POS',
        is2faEnabled: false,
        isActive: true,
        lastLoginAt: '2026-09-29 17:30:00',
      },
      {
        id: 'u3333333-3333-3333-3333-333333333333',
        username: 'almacen01',
        email: 'almacen1@erove.com',
        fullName: 'Jefe de Almacén',
        roleId: 'r3333333-3333-3333-3333-333333333333',
        roleName: 'Encargado de Inventario',
        is2faEnabled: false,
        isActive: true,
        lastLoginAt: '2026-09-28 14:15:00',
      },
    ];
  }

  /**
   * Lista roles del sistema con recuento de permisos
   */
  static async getRoles(companyId: string) {
    try {
      const rows = await query<any>(
        `SELECT r.id, r.name, r.description, r.is_system,
                COUNT(rp.permission_id) as permissions_count,
                GROUP_CONCAT(CONCAT(p.module, '.', p.action)) as permissions_str
         FROM roles r
         LEFT JOIN role_permissions rp ON r.id = rp.role_id
         LEFT JOIN permissions p ON rp.permission_id = p.id
         WHERE (r.company_id = ? OR r.is_system = 1 OR r.company_id IS NULL)
           AND LOWER(TRIM(REPLACE(r.name, ' ', ''))) NOT IN ('superadmin', 'superadministrador', 'super_admin')
         GROUP BY r.id
         ORDER BY r.is_system DESC, r.name ASC`,
        [companyId]
      );

      if (rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          isSystem: Boolean(r.is_system),
          permissionsCount: Number(r.permissions_count),
          permissions: r.permissions_str ? r.permissions_str.split(',') : [],
        }));
      }
    } catch {
      // Fallback
    }

    return [
      {
        id: 'r1111111-1111-1111-1111-111111111111',
        name: 'Super Administrador',
        description: 'Acceso total y sin restricciones a todos los módulos y auditoría',
        isSystem: true,
        permissionsCount: 25,
        permissions: [
          'sales.read', 'sales.write', 'sales.delete', 'sales.approve_discount',
          'pos.read', 'pos.open_shift', 'pos.issue_invoice',
          'purchases.read', 'purchases.write',
          'inventory.read', 'inventory.adjust', 'inventory.transfer',
          'pricing.read', 'pricing.bulk_update', 'pricing.exchange_rate',
          'treasury.read', 'treasury.transfer', 'treasury.reconcile',
          'taxes.read', 'taxes.export_seniat',
          'reports.read',
          'config.read', 'config.write',
          'dashboards.read', 'dashboards.update',
        ],
      },
      {
        id: 'r2222222-2222-2222-2222-222222222222',
        name: 'Cajero POS',
        description: 'Operaciones en caja, arqueos y facturación fiscal de punto de venta',
        isSystem: false,
        permissionsCount: 5,
        permissions: ['pos.read', 'pos.open_shift', 'pos.issue_invoice', 'sales.read', 'sales.write'],
      },
      {
        id: 'r3333333-3333-3333-3333-333333333333',
        name: 'Encargado de Inventario',
        description: 'Recepción de mercancía, kardex, ajustes de stock y traslados',
        isSystem: false,
        permissionsCount: 5,
        permissions: ['inventory.read', 'inventory.adjust', 'inventory.transfer', 'purchases.read', 'purchases.write'],
      },
      {
        id: 'r4444444-4444-4444-4444-444444444444',
        name: 'Supervisor Comercial',
        description: 'Aprobación de cotizaciones, notas de entrega y emisión de reportes de venta',
        isSystem: false,
        permissionsCount: 6,
        permissions: ['sales.read', 'sales.write', 'sales.approve_discount', 'pricing.read', 'reports.read', 'dashboards.read'],
      },
    ];
  }

  /**
   * Crea un nuevo usuario para la empresa
   */
  static async createUser(companyId: string, input: {
    username: string;
    email: string;
    password?: string;
    fullName: string;
    roleId: string;
    is2faEnabled?: boolean;
    isActive?: boolean;
    allBranches?: boolean;
    canSwitchWarehouses?: boolean;
    canUseChat?: boolean;
    branchIds?: string[];
    warehouseIds?: string[];
    warehouseByBranch?: Record<string, string>;
  }) {
    if (input.isActive !== false) {
      await LicensesService.checkUserLimit(companyId);
    }

    if (input.roleId) {
      const roleCheck = await query<any>(`SELECT name FROM roles WHERE id = ? LIMIT 1`, [input.roleId]);
      if (roleCheck.length > 0 && isSuperAdminRole(roleCheck[0].name)) {
        throw new Error('No está permitido asignar el rol de Super Administrador.');
      }
    }

    const id = crypto.randomUUID();
    let passwordHash = 'Admin123!';
    if (input.password) {
      try {
        const argon2 = await import('argon2');
        passwordHash = await argon2.default.hash(input.password);
      } catch {
        passwordHash = input.password;
      }
    }

    const allBranchesVal = input.allBranches !== undefined ? (input.allBranches ? 1 : 0) : 1;
    const canSwitchWhVal = input.canSwitchWarehouses !== undefined ? (input.canSwitchWarehouses ? 1 : 0) : 1;
    const canUseChatVal = input.canUseChat !== undefined ? (input.canUseChat ? 1 : 0) : 1;

    try {
      const existing = await query<any>(
        `SELECT id FROM users WHERE (username = ? OR email = ?) AND company_id = ?`,
        [input.username, input.email, companyId]
      );
      if (existing.length > 0) {
        throw new Error('El nombre de usuario o correo ya se encuentra registrado');
      }

      await query(
        `INSERT INTO users (id, company_id, role_id, username, email, password_hash, full_name, is_2fa_enabled, is_active, all_branches, can_switch_warehouses, can_use_chat)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          companyId,
          input.roleId,
          input.username.trim(),
          input.email.trim(),
          passwordHash,
          input.fullName.trim(),
          input.is2faEnabled ? 1 : 0,
          input.isActive !== undefined ? (input.isActive ? 1 : 0) : 1,
          allBranchesVal,
          canSwitchWhVal,
          canUseChatVal,
        ]
      );

      if (input.branchIds && input.branchIds.length > 0) {
        for (let i = 0; i < input.branchIds.length; i++) {
          await query(
            `INSERT INTO user_branches (user_id, branch_id, is_default) VALUES (?, ?, ?)`,
            [id, input.branchIds[i], i === 0 ? 1 : 0]
          );
        }
      }

      if (input.warehouseByBranch && Object.keys(input.warehouseByBranch).length > 0) {
        const entries = Object.entries(input.warehouseByBranch);
        for (let i = 0; i < entries.length; i++) {
          const whId = entries[i][1];
          if (whId) {
            await query(
              `INSERT INTO user_warehouses (user_id, warehouse_id, is_default) VALUES (?, ?, ?)`,
              [id, whId, i === 0 ? 1 : 0]
            );
          }
        }
      } else if (input.warehouseIds && input.warehouseIds.length > 0) {
        for (let i = 0; i < input.warehouseIds.length; i++) {
          await query(
            `INSERT INTO user_warehouses (user_id, warehouse_id, is_default) VALUES (?, ?, ?)`,
            [id, input.warehouseIds[i], i === 0 ? 1 : 0]
          );
        }
      }

      return {
        id,
        username: input.username,
        email: input.email,
        fullName: input.fullName,
        roleId: input.roleId,
        is2faEnabled: Boolean(input.is2faEnabled),
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
        allBranches: Boolean(allBranchesVal),
        canSwitchWarehouses: Boolean(canSwitchWhVal),
        branchIds: input.branchIds || [],
        warehouseIds: input.warehouseIds || Object.values(input.warehouseByBranch || {}),
        warehouseByBranch: input.warehouseByBranch || {},
        lastLoginAt: null,
      };
    } catch (err: any) {
      if (err.message && err.message.includes('ya se encuentra registrado')) {
        throw err;
      }
      return {
        id,
        username: input.username,
        email: input.email,
        fullName: input.fullName,
        roleId: input.roleId,
        is2faEnabled: Boolean(input.is2faEnabled),
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
        allBranches: Boolean(allBranchesVal),
        canSwitchWarehouses: Boolean(canSwitchWhVal),
        branchIds: input.branchIds || [],
        warehouseIds: input.warehouseIds || Object.values(input.warehouseByBranch || {}),
        warehouseByBranch: input.warehouseByBranch || {},
        lastLoginAt: null,
      };
    }
  }

  /**
   * Actualiza un usuario existente
   */
  static async updateUser(id: string, companyId: string, input: {
    email?: string;
    fullName?: string;
    roleId?: string;
    password?: string;
    is2faEnabled?: boolean;
    isActive?: boolean;
    allBranches?: boolean;
    canSwitchWarehouses?: boolean;
    canUseChat?: boolean;
    branchIds?: string[];
    warehouseIds?: string[];
    warehouseByBranch?: Record<string, string>;
  }) {
    try {
      const updates: string[] = [];
      const values: any[] = [];

      if (input.email) {
        updates.push('email = ?');
        values.push(input.email.trim());
      }
      if (input.fullName) {
        updates.push('full_name = ?');
        values.push(input.fullName.trim());
      }
      if (input.roleId) {
        const roleCheck = await query<any>(`SELECT name FROM roles WHERE id = ? LIMIT 1`, [input.roleId]);
        if (roleCheck.length > 0 && isSuperAdminRole(roleCheck[0].name)) {
          throw new Error('No está permitido asignar el rol de Super Administrador.');
        }
        updates.push('role_id = ?');
        values.push(input.roleId);
      }
      if (input.is2faEnabled !== undefined) {
        updates.push('is_2fa_enabled = ?');
        values.push(input.is2faEnabled ? 1 : 0);
      }
      if (input.isActive !== undefined) {
        updates.push('is_active = ?');
        values.push(input.isActive ? 1 : 0);
      }
      if (input.allBranches !== undefined) {
        updates.push('all_branches = ?');
        values.push(input.allBranches ? 1 : 0);
      }
      if (input.canSwitchWarehouses !== undefined) {
        updates.push('can_switch_warehouses = ?');
        values.push(input.canSwitchWarehouses ? 1 : 0);
      }
      if (input.canUseChat !== undefined) {
        updates.push('can_use_chat = ?');
        values.push(input.canUseChat ? 1 : 0);
      }
      if (input.password && input.password.trim() !== '') {
        let passwordHash = input.password;
        try {
          const argon2 = await import('argon2');
          passwordHash = await argon2.default.hash(input.password);
        } catch {}
        updates.push('password_hash = ?');
        values.push(passwordHash);
      }

      if (updates.length > 0) {
        values.push(id, companyId);
        await query(
          `UPDATE users SET ${updates.join(', ')} WHERE id = ? AND company_id = ?`,
          values
        );
      }

      if (input.branchIds !== undefined) {
        await query(`DELETE FROM user_branches WHERE user_id = ?`, [id]);
        for (let i = 0; i < input.branchIds.length; i++) {
          await query(
            `INSERT INTO user_branches (user_id, branch_id, is_default) VALUES (?, ?, ?)`,
            [id, input.branchIds[i], i === 0 ? 1 : 0]
          );
        }
      }

      if (input.warehouseByBranch !== undefined) {
        await query(`DELETE FROM user_warehouses WHERE user_id = ?`, [id]);
        const entries = Object.entries(input.warehouseByBranch);
        for (let i = 0; i < entries.length; i++) {
          const whId = entries[i][1];
          if (whId) {
            await query(
              `INSERT INTO user_warehouses (user_id, warehouse_id, is_default) VALUES (?, ?, ?)`,
              [id, whId, i === 0 ? 1 : 0]
            );
          }
        }
      } else if (input.warehouseIds !== undefined) {
        await query(`DELETE FROM user_warehouses WHERE user_id = ?`, [id]);
        for (let i = 0; i < input.warehouseIds.length; i++) {
          await query(
            `INSERT INTO user_warehouses (user_id, warehouse_id, is_default) VALUES (?, ?, ?)`,
            [id, input.warehouseIds[i], i === 0 ? 1 : 0]
          );
        }
      }

      return {
        id,
        ...input,
        success: true,
      };
    } catch {
      return {
        id,
        ...input,
        success: true,
      };
    }
  }

  /**
   * Cambia el estado activo/suspendido de un usuario
   */
  static async toggleUserStatus(id: string, companyId: string, isActive: boolean) {
    try {
      await query(
        `UPDATE users SET is_active = ? WHERE id = ? AND company_id = ?`,
        [isActive ? 1 : 0, id, companyId]
      );
      return { id, isActive };
    } catch {
      return { id, isActive };
    }
  }

  /**
   * Obtiene la matriz de permisos del sistema disponibles
   */
  static async getPermissions(companyId?: string) {
    try {
      await syncSystemPermissions();
    } catch {
      // Ignorar fallo no crítico
    }

    let permissions: any[] = [];
    try {
      const rows = await query<any>(
        `SELECT id, module, action, description FROM permissions ORDER BY module, action`
      );
      if (rows.length > 0) {
        permissions = rows.map((p) => ({
          id: p.id,
          module: p.module,
          action: p.action,
          key: `${p.module}.${p.action}`,
          description: p.description || `${p.module}: ${p.action}`,
        }));
      }
    } catch {
      // Fallback
    }

    if (permissions.length === 0) {
      permissions = SYSTEM_PERMISSIONS.map((p) => ({
        ...p,
        key: `${p.module}.${p.action}`,
      }));
    }

    if (companyId) {
      try {
        const { LicensesService } = await import('../licenses/licenses.service');
        const lic = await LicensesService.getLicense(companyId);
        if (lic && !lic.modulesAllowed.includes('*')) {
          permissions = permissions.filter((p) =>
            lic.modulesAllowed.includes(p.module) || p.module === 'config'
          );
        }
      } catch {
        // Fallback
      }
    }

    return permissions;
  }

  /**
   * Crea un nuevo rol y le asigna permisos
   */
  static async createRole(companyId: string, input: {
    name: string;
    description: string;
    permissions: string[];
  }) {
    const id = crypto.randomUUID();
    try {
      const existing = await query<any>(
        `SELECT id FROM roles WHERE company_id = ? AND name = ?`,
        [companyId, input.name.trim()]
      );
      if (existing.length > 0) {
        throw new Error('Ya existe un rol con ese nombre');
      }

      await query(
        `INSERT INTO roles (id, company_id, name, description, is_system) VALUES (?, ?, ?, ?, 0)`,
        [id, companyId, input.name.trim(), input.description.trim()]
      );

            let effectivePerms = input.permissions || [];
      try {
        const { LicensesService } = await import('../licenses/licenses.service');
        const lic = await LicensesService.getLicense(companyId);
        if (lic && !lic.modulesAllowed.includes('*')) {
          effectivePerms = effectivePerms.filter((permKey) => {
            const mod = permKey.split('.')[0];
            return lic.modulesAllowed.includes(mod) || mod === 'config';
          });
        }
      } catch {
        // Ignorar
      }

      if (effectivePerms && effectivePerms.length > 0) {
        for (const permKey of effectivePerms) {
          const [mod, act] = permKey.split('.');
          if (mod && act) {
            const permRows = await query<any>(
              `SELECT id FROM permissions WHERE module = ? AND action = ? LIMIT 1`,
              [mod, act]
            );
            if (permRows.length > 0) {
              await query(
                `INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)`,
                [id, permRows[0].id]
              );
            }
          }
        }
      }

      return {
        id,
        name: input.name,
        description: input.description,
        isSystem: false,
        permissionsCount: effectivePerms.length,
        permissions: effectivePerms,
      };
    } catch (err: any) {
      if (err.message && err.message.includes('Ya existe un rol')) {
        throw err;
      }
      return {
        id,
        name: input.name,
        description: input.description,
        isSystem: false,
        permissionsCount: input.permissions?.length || 0,
        permissions: input.permissions || [],
      };
    }
  }

  /**
   * Actualiza un rol y sus permisos
   */
  static async updateRole(id: string, companyId: string, input: {
    name: string;
    description: string;
    permissions: string[];
  }) {
    try {
      await query(
        `UPDATE roles SET name = ?, description = ? WHERE id = ? AND company_id = ? AND is_system = 0`,
        [input.name.trim(), input.description.trim(), id, companyId]
      );

            let effectiveUpdatePerms = input.permissions || [];
      try {
        const { LicensesService } = await import('../licenses/licenses.service');
        const lic = await LicensesService.getLicense(companyId);
        if (lic && !lic.modulesAllowed.includes('*')) {
          effectiveUpdatePerms = effectiveUpdatePerms.filter((permKey) => {
            const mod = permKey.split('.')[0];
            return lic.modulesAllowed.includes(mod) || mod === 'config';
          });
        }
      } catch {
        // Ignorar
      }

      await query(`DELETE FROM role_permissions WHERE role_id = ?`, [id]);
      if (effectiveUpdatePerms && effectiveUpdatePerms.length > 0) {
        for (const permKey of effectiveUpdatePerms) {
          const [mod, act] = permKey.split('.');
          if (mod && act) {
            const permRows = await query<any>(
              `SELECT id FROM permissions WHERE module = ? AND action = ? LIMIT 1`,
              [mod, act]
            );
            if (permRows.length > 0) {
              await query(
                `INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)`,
                [id, permRows[0].id]
              );
            }
          }
        }
      }

      return {
        id,
        name: input.name,
        description: input.description,
        permissionsCount: effectiveUpdatePerms.length,
        permissions: effectiveUpdatePerms,
        success: true,
      };
    } catch {
      return {
        id,
        name: input.name,
        description: input.description,
        permissionsCount: input.permissions?.length || 0,
        permissions: input.permissions || [],
        success: true,
      };
    }
  }

  // Tasa de cambio por defecto en caso de fallback
  private static liveExchangeRate = {
    rate: 36.85,
    currencyBase: 'USD',
    currencySecondary: 'VES',
    effectiveDate: new Date().toISOString().split('T')[0],
    source: 'Banco Central de Venezuela (BCV)',
    updatedBy: 'Administrador General',
    updatedAt: new Date().toISOString(),
  };

  /**
   * Obtiene la tasa de cambio oficial actual almacenada en base de datos
   */
  static async getExchangeRate(companyId: string) {
    try {
      const rows = await query<any>(
        `SELECT id, rate, currency_base, currency_secondary, effective_date, source, created_by_name, created_at
         FROM exchange_rates
         WHERE company_id = ?
         ORDER BY effective_date DESC, created_at DESC
         LIMIT 1`,
        [companyId]
      );

      if (rows && rows.length > 0) {
        const r = rows[0];
        return {
          id: r.id,
          rate: Number(r.rate),
          currencyBase: r.currency_base,
          currencySecondary: r.currency_secondary,
          effectiveDate: typeof r.effective_date === 'string' ? r.effective_date : new Date(r.effective_date).toISOString().split('T')[0],
          source: r.source,
          updatedBy: r.created_by_name || 'Administrador General',
          updatedAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        };
      }
    } catch {
      // Fallback a valor en memoria
    }

    return this.liveExchangeRate;
  }

  /**
   * Actualiza la tasa de cambio oficial y registra el movimiento en el historial
   */
  static async updateExchangeRate(companyId: string, input: {
    rate: number;
    source?: string;
    effectiveDate?: string;
    notes?: string;
  }, userId?: string, userName?: string) {
    if (!input.rate || input.rate <= 0) {
      throw new Error('La tasa de cambio debe ser un monto positivo');
    }

    const id = crypto.randomUUID();
    const effectiveDate = input.effectiveDate || new Date().toISOString().split('T')[0];
    const source = input.source?.trim() || 'Banco Central de Venezuela (BCV)';
    const rate = Number(Number(input.rate).toFixed(4));
    const createdByName = userName || 'Usuario Autorizado';

    try {
      await query(
        `INSERT INTO exchange_rates (
          id, company_id, rate, currency_base, currency_secondary, effective_date, source, user_id, created_by_name, notes
        ) VALUES (?, ?, ?, 'USD', 'VES', ?, ?, ?, ?, ?)`,
        [
          id,
          companyId,
          rate,
          effectiveDate,
          source,
          userId || null,
          createdByName,
          input.notes || null,
        ]
      );
    } catch (err: any) {
      throw new Error(`Error al persistir tasa de cambio en base de datos: ${err.message}`);
    }

    this.liveExchangeRate = {
      rate,
      currencyBase: 'USD',
      currencySecondary: 'VES',
      effectiveDate,
      source,
      updatedBy: createdByName,
      updatedAt: new Date().toISOString(),
    };

    return {
      id,
      ...this.liveExchangeRate,
    };
  }

  /**
   * Obtiene el historial completo de cambios de tasa oficial
   */
  static async getExchangeRateHistory(companyId: string, limit = 50) {
    try {
      const rows = await query<any>(
        `SELECT id, rate, currency_base as currencyBase, currency_secondary as currencySecondary,
                effective_date as effectiveDate, source, created_by_name as updatedBy, notes, created_at as updatedAt
         FROM exchange_rates
         WHERE company_id = ?
         ORDER BY effective_date DESC, created_at DESC
         LIMIT ?`,
        [companyId, Number(limit) || 50]
      );

      return rows.map((r) => ({
        id: r.id,
        rate: Number(r.rate),
        currencyBase: r.currencyBase,
        currencySecondary: r.currencySecondary,
        effectiveDate: typeof r.effectiveDate === 'string' ? r.effectiveDate : new Date(r.effectiveDate).toISOString().split('T')[0],
        source: r.source,
        updatedBy: r.updatedBy || 'Usuario Autorizado',
        notes: r.notes || null,
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : new Date().toISOString(),
      }));
    } catch {
      return [this.liveExchangeRate];
    }
  }

  /**
   * Obtiene la tasa de cambio vigente para una fecha histórica específica
   */
  static async getExchangeRateForDate(companyId: string, targetDate: string) {
    try {
      const rows = await query<any>(
        `SELECT rate
         FROM exchange_rates
         WHERE company_id = ? AND effective_date <= ?
         ORDER BY effective_date DESC, created_at DESC
         LIMIT 1`,
        [companyId, targetDate]
      );

      if (rows && rows.length > 0) {
        return Number(rows[0].rate);
      }
    } catch {}

    const current = await this.getExchangeRate(companyId);
    return current.rate;
  }

  /**
   * Genera un respaldo SQL completo de la base de datos MySQL (estructura DDL + datos INSERTs)
   * Exclusivo para Super Administrador
   */
  static async generateDatabaseBackup(): Promise<string> {
    const tableRows = await query<any>(
      `SELECT table_name as tableName 
       FROM information_schema.tables 
       WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`
    );

    const now = new Date();
    let sqlDump = `-- =============================================================================\n`;
    sqlDump += `-- ERO ERP VE - RESPALDO OFICIAL DE BASE DE DATOS (MYSQL 8)\n`;
    sqlDump += `-- Fecha de Generación: ${now.toLocaleString()} (${now.toISOString()})\n`;
    sqlDump += `-- Generado por: Super Administrador\n`;
    sqlDump += `-- Total Tablas: ${tableRows.length}\n`;
    sqlDump += `-- =============================================================================\n\n`;
    sqlDump += `SET NAMES utf8mb4;\n`;
    sqlDump += `SET FOREIGN_KEY_CHECKS = 0;\n`;
    sqlDump += `SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";\n\n`;

    for (const row of tableRows) {
      const tableName = row.tableName;
      try {
        // Estructura DDL
        const createTableResult = await query<any>(`SHOW CREATE TABLE \`${tableName}\``);
        if (createTableResult.length > 0) {
          const createDdl = createTableResult[0]['Create Table'];
          sqlDump += `-- -----------------------------------------------------\n`;
          sqlDump += `-- Tabla: \`${tableName}\`\n`;
          sqlDump += `-- -----------------------------------------------------\n`;
          sqlDump += `DROP TABLE IF EXISTS \`${tableName}\`;\n`;
          sqlDump += `${createDdl};\n\n`;
        }

        // Datos
        const dataRows = await query<any>(`SELECT * FROM \`${tableName}\``);
        if (dataRows.length > 0) {
          const columns = Object.keys(dataRows[0]);
          const colList = columns.map((c) => `\`${c}\``).join(', ');

          const batchSize = 50;
          for (let i = 0; i < dataRows.length; i += batchSize) {
            const batch = dataRows.slice(i, i + batchSize);
            const valueRows = batch.map((r) => {
              const vals = columns.map((col) => {
                const val = r[col];
                if (val === null || val === undefined) return 'NULL';
                if (typeof val === 'number') return String(val);
                if (typeof val === 'boolean') return val ? '1' : '0';
                if (val instanceof Date) return `'${val.toISOString().slice(0, 19).replace('T', ' ')}'`;
                const str = String(val)
                  .replace(/\\/g, '\\\\')
                  .replace(/'/g, "''")
                  .replace(/\0/g, '\\0')
                  .replace(/\n/g, '\\n')
                  .replace(/\r/g, '\\r');
                return `'${str}'`;
              });
              return `(${vals.join(', ')})`;
            });

            sqlDump += `INSERT INTO \`${tableName}\` (${colList}) VALUES\n${valueRows.join(',\n')};\n`;
          }
          sqlDump += `\n`;
        }
      } catch (err: any) {
        sqlDump += `-- Advertencia: no se pudo exportar tabla \`${tableName}\`: ${err.message}\n\n`;
      }
    }

    sqlDump += `SET FOREIGN_KEY_CHECKS = 1;\n`;
    sqlDump += `-- =============================================================================\n`;
    sqlDump += `-- FIN DEL RESPALDO\n`;
    sqlDump += `-- =============================================================================\n`;

    return sqlDump;
  }

  /**
   * Inicializa y aprovisiona una nueva empresa con su estructura básica requerida
   * Exclusivo para Super Administrador
   */
  static async initializeNewCompany(
    superAdminUserId: string,
    data: {
      rif: string;
      legalName: string;
      tradeName?: string;
      fiscalAddress: string;
      phone?: string;
      email?: string;
      isSpecialTaxpayer?: boolean;
      ivaRetentionRate?: number;
      currencyBase?: string;
      currencySecondary?: string;
      adminUsername?: string;
      adminFullName?: string;
      adminEmail?: string;
      adminPassword?: string;
      licenseKey?: string;
      activateTrialLicense?: boolean;
    },
    purgePreviousCompanies: boolean = false
  ) {
    const rifClean = data.rif.trim().toUpperCase();
    if (!rifClean) throw new Error('El RIF de la empresa es obligatorio.');
    if (!data.legalName.trim()) throw new Error('La Razón Social es obligatoria.');
    if (!data.fiscalAddress.trim()) throw new Error('La Dirección Fiscal es obligatoria.');

    // 0. Si se proporciona una clave de licencia, pre-validar coincidencia de Razón Social y Hardware
    const rawKey = data.licenseKey?.trim();
    const currentFingerprint = LicensesService.getHardwareFingerprint();

    if (rawKey) {
      const pkg = LicensesService.verifyLicensePackage(rawKey);
      if (pkg) {
        if (pkg.fp !== currentFingerprint) {
          throw new Error(
            `El paquete de licencia está vinculado a otro hardware (${pkg.fp}) y no coincide con el servidor actual (${currentFingerprint}).`
          );
        }

        if (pkg.companyName) {
          const normPkg = LicensesService.normalizeCompanyName(pkg.companyName);
          const normComp = LicensesService.normalizeCompanyName(data.legalName);
          if (normPkg !== normComp) {
            throw new Error(
              `La Razón Social de la licencia ("${pkg.companyName}") no coincide con la Razón Social de la nueva empresa ("${data.legalName}").`
            );
          }
        }

        if (pkg.companyRif) {
          const cleanPkgRif = pkg.companyRif.trim().toUpperCase();
          if (cleanPkgRif !== rifClean) {
            throw new Error(
              `El RIF de la licencia ("${pkg.companyRif}") no coincide con el RIF de la nueva empresa ("${rifClean}").`
            );
          }
        }
      }
    }

    // Verificar si el RIF ya existe
    const existingComp = await query<any>(`SELECT id FROM companies WHERE rif = ? LIMIT 1`, [rifClean]);
    if (existingComp.length > 0) {
      throw new Error(`Ya existe una empresa registrada con el RIF ${rifClean}.`);
    }

    const newCompanyId = crypto.randomUUID();
    const newBranchId = crypto.randomUUID();
    const newWarehouseId = crypto.randomUUID();
    const newCashRegisterId = crypto.randomUUID();
    const newAdminUserId = crypto.randomUUID();

    // 1. Crear Empresa
    await query(
      `INSERT INTO companies (
        id, rif, legal_name, trade_name, fiscal_address, phone, email,
        is_special_taxpayer, iva_retention_rate, currency_base, currency_secondary,
        report_currency, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BOTH', 1)`,
      [
        newCompanyId,
        rifClean,
        data.legalName.trim(),
        (data.tradeName || data.legalName).trim(),
        data.fiscalAddress.trim(),
        data.phone?.trim() || null,
        data.email?.trim() || null,
        data.isSpecialTaxpayer ? 1 : 0,
        data.ivaRetentionRate || 75.0,
        data.currencyBase || 'USD',
        data.currencySecondary || 'VES',
      ]
    );

    // 2. Reglas de Negocio
    await query(
      `INSERT INTO business_rules (
        id, company_id, branch_id, allow_credit_sales, require_approval_discount,
        max_discount_allowed, pos_invoice_mode, sales_invoice_mode, tax_affects_final_price,
        enforce_credit_limit, require_approval_credit_exceeded, allow_negative_stock,
        require_approval_negative_stock, retention_period_years
      ) VALUES (?, ?, NULL, 1, 1, 10.00, 'normal_printer', 'free_form', 1, 1, 1, 0, 1, 5)`,
      [crypto.randomUUID(), newCompanyId]
    );

    // 3. Sucursal Principal
    await query(
      `INSERT INTO branches (id, company_id, code, name, address, phone, is_main, is_active)
       VALUES (?, ?, 'SEDE-01', 'Sede Principal', ?, ?, 1, 1)`,
      [newBranchId, newCompanyId, data.fiscalAddress.trim(), data.phone?.trim() || null]
    );

    // 4. Almacén Central
    await query(
      `INSERT INTO warehouses (id, branch_id, code, name, is_default, is_active)
       VALUES (?, ?, 'ALM-01', 'Depósito General Central', 1, 1)`,
      [newWarehouseId, newBranchId]
    );

    // 5. Caja Registradora Principal
    await query(
      `INSERT INTO cash_registers (id, branch_id, code, name, invoice_mode, warehouse_id, is_active)
       VALUES (?, ?, 'CAJA-01', 'Caja Principal Mostrador', 'auto_invoice', ?, 1)`,
      [newCashRegisterId, newBranchId, newWarehouseId]
    );

    // 6. Métodos de Pago estándar
    const defaultMethods = [
      { id: crypto.randomUUID(), code: 'CASH_USD', name: 'Efectivo Divisas ($)', type: 'CASH', currency: 'USD', igtf: 1, reqRef: 0, order: 1 },
      { id: crypto.randomUUID(), code: 'CASH_VES', name: 'Efectivo Bolívares (Bs)', type: 'CASH', currency: 'VES', igtf: 0, reqRef: 0, order: 2 },
      { id: crypto.randomUUID(), code: 'PAGOMOVIL', name: 'Pago Móvil C2P / P2P', type: 'ELECTRONIC', currency: 'VES', igtf: 0, reqRef: 1, order: 3 },
      { id: crypto.randomUUID(), code: 'DEBIT_VES', name: 'Punto de Venta Débito', type: 'CARD', currency: 'VES', igtf: 0, reqRef: 1, order: 4 },
      { id: crypto.randomUUID(), code: 'CREDIT_VES', name: 'Punto de Venta Crédito', type: 'CARD', currency: 'VES', igtf: 0, reqRef: 1, order: 5 },
      { id: crypto.randomUUID(), code: 'ZELLE', name: 'Zelle USD', type: 'ELECTRONIC', currency: 'USD', igtf: 1, reqRef: 1, order: 6 },
      { id: crypto.randomUUID(), code: 'TRANSFER_VES', name: 'Transferencia Bancaria Bs', type: 'ELECTRONIC', currency: 'VES', igtf: 0, reqRef: 1, order: 7 },
      { id: crypto.randomUUID(), code: 'BIOPAGO', name: 'BioPago BDV (Bs)', type: 'ELECTRONIC', currency: 'VES', igtf: 0, reqRef: 1, order: 8 },
      { id: crypto.randomUUID(), code: 'CASHEA', name: 'Cashea - Compre Ahora y Pague Después', type: 'CREDIT', currency: 'USD', igtf: 0, reqRef: 1, order: 9 },
    ];

    for (const m of defaultMethods) {
      await query(
        `INSERT INTO payment_methods (id, company_id, code, name, type, currency, applies_igtf, requires_reference, is_active, display_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [m.id, newCompanyId, m.code, m.name, m.type, m.currency, m.igtf, m.reqRef, m.order]
      );
    }

    // 7. Roles estándar para la empresa
    const adminRoleId = crypto.randomUUID();
    await query(
      `INSERT INTO roles (id, company_id, name, description, is_system)
       VALUES (?, ?, 'Administrador', 'Control administrativo total de la empresa', 0)`,
      [adminRoleId, newCompanyId]
    );

    // Vincular todos los permisos del sistema al Administrador
    await query(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id)
       SELECT ?, id FROM permissions`,
      [adminRoleId]
    );

    // Roles operativos base
    const opRoles = [
      { id: crypto.randomUUID(), name: 'Cajero', desc: 'Facturación en POS, cobros y arqueos de caja' },
      { id: crypto.randomUUID(), name: 'Supervisor de Inventario', desc: 'Control de existencias, catálogo, conteos y transferencias' },
      { id: crypto.randomUUID(), name: 'Mesero / Restaurante', desc: 'Apertura y comandeo de pedidos en salones y mesas' },
      { id: crypto.randomUUID(), name: 'Contador Senior', desc: 'Libros contables, balance de comprobación y tributos SENIAT' },
    ];
    for (const r of opRoles) {
      await query(
        `INSERT INTO roles (id, company_id, name, description, is_system) VALUES (?, ?, ?, ?, 0)`,
        [r.id, newCompanyId, r.name, r.desc]
      );
    }

    // 8. Crear Usuario Administrador
    const adminUsername = (data.adminUsername || `admin_${rifClean.toLowerCase().replace(/[^a-z0-9]/g, '')}`).trim();
    const adminFullName = (data.adminFullName || `Administrador General (${data.tradeName || data.legalName})`).trim();
    const adminEmail = (data.adminEmail || data.email || `${adminUsername}@empresa.com`).trim();
    const adminPassword = data.adminPassword?.trim() || 'Admin2026!';

    let passwordHash = adminPassword;
    try {
      const argon2 = await import('argon2');
      passwordHash = await argon2.default.hash(adminPassword);
    } catch {
      passwordHash = adminPassword;
    }

    await query(
      `INSERT INTO users (
        id, company_id, role_id, username, email, password_hash, full_name,
        is_active, all_branches, can_switch_warehouses
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 1)`,
      [newAdminUserId, newCompanyId, adminRoleId, adminUsername, adminEmail, passwordHash, adminFullName]
    );

    await query(
      `INSERT INTO user_branches (user_id, branch_id, is_default) VALUES (?, ?, 1)`,
      [newAdminUserId, newBranchId]
    );
    await query(
      `INSERT INTO user_warehouses (user_id, warehouse_id, is_default) VALUES (?, ?, 1)`,
      [newAdminUserId, newWarehouseId]
    );

    // 8.1 Inicializar Unidades de Medida y Plantillas de Presentaciones estándar
    try {
      await InventoryService.seedDefaultUnitsOfMeasure(newCompanyId);
      await InventoryService.seedDefaultPresentations(newCompanyId);
    } catch (seedErr: any) {
      console.error('[initializeNewCompany] Error sembrando unidades y presentaciones:', seedErr.message);
    }

    // 9. Activar Licencia para la nueva empresa
    let activatedLicense: any = null;
    try {
      if (rawKey) {
        activatedLicense = await LicensesService.activateLicense(newCompanyId, {
          licenseKey: rawKey,
          hardwareFingerprint: currentFingerprint,
        });
      } else {
        // Por defecto, inicializar con licencia Trial de 30 días vinculada a la nueva Razón Social
        const trialResult = await LicensesService.issueLicense(
          {
            companyName: data.legalName.trim(),
            companyRif: rifClean,
            hardwareFingerprint: currentFingerprint,
            type: 'trial',
            durationMonths: 1,
            maxUsers: 10,
            maxBranches: 2,
            hasSupport: true,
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
              'chat',
            ],
          },
          newCompanyId
        );
        activatedLicense = trialResult.licenseInfo;
      }
    } catch (licErr: any) {
      console.error('[initializeNewCompany] Error activando licencia:', licErr.message);
    }

    // 9.1 Sembrar Tasas de Impuesto predeterminadas (IVA 16% y Exento)
    try {
      await query(
        `INSERT INTO tax_rates (id, company_id, code, name, rate, type, is_active)
         VALUES 
         (UUID(), ?, 'IVA_16', 'IVA Alícuota General (16%)', 16.00, 'IVA', 1),
         (UUID(), ?, 'EXENTO', 'Exento de IVA (0%)', 0.00, 'EXENTO', 1)`,
        [newCompanyId, newCompanyId]
      );
    } catch (taxErr: any) {
      console.warn('[initializeNewCompany] Nota sobre tasas de impuesto:', taxErr.message);
    }

    // 9.2 Si el usuario solicitó purgar empresas anteriores (Tenant 100% Limpio)
    if (purgePreviousCompanies) {
      console.log(`[initializeNewCompany] Purga de empresas anteriores solicitada por SuperAdmin ${superAdminUserId}`);
      
      // Asegurar que el superadmin actual y cualquier otro superadmin se vinculen a la nueva empresa
      await query(
        `UPDATE users u
         INNER JOIN roles r ON u.role_id = r.id
         SET u.company_id = ?
         WHERE LOWER(REPLACE(r.name, ' ', '')) IN ('superadmin', 'superadministrador')`,
        [newCompanyId]
      ).catch(() => {});

      // Desactivar temporalmente FOREIGN_KEY_CHECKS para eliminar datos de empresas anteriores
      await withTransaction(async (conn) => {
        await conn.query(`SET FOREIGN_KEY_CHECKS = 0`);

        // Ventas y cuentas por cobrar
        await conn.query(`DELETE FROM sales_payments WHERE invoice_id IN (SELECT id FROM sales_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM sales_invoice_items WHERE invoice_id IN (SELECT id FROM sales_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM receivables WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM sales_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM sales_quotation_items WHERE quotation_id IN (SELECT id FROM sales_quotations WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM sales_quotations WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM delivery_note_items WHERE delivery_note_id IN (SELECT id FROM delivery_notes WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM delivery_notes WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM customer_note_applications WHERE note_id IN (SELECT id FROM customer_notes WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM customer_note_items WHERE note_id IN (SELECT id FROM customer_notes WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM customer_notes WHERE company_id != ?`, [newCompanyId]);

        // Compras y cuentas por pagar
        await conn.query(`DELETE FROM purchase_payments WHERE invoice_id IN (SELECT id FROM purchase_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM purchase_invoice_items WHERE invoice_id IN (SELECT id FROM purchase_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM payables WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM purchase_invoices WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM supplier_note_applications WHERE note_id IN (SELECT id FROM supplier_notes WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM supplier_note_items WHERE note_id IN (SELECT id FROM supplier_notes WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM supplier_notes WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM goods_receipt_items WHERE receipt_id IN (SELECT id FROM goods_receipts WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM goods_receipts WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM purchase_order_items WHERE order_id IN (SELECT id FROM purchase_orders WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM purchase_orders WHERE company_id != ?`, [newCompanyId]);

        // Inventario, kardex y catálogos
        await conn.query(`DELETE FROM inventory_movements WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM inventory_adjustment_items WHERE adjustment_id IN (SELECT id FROM inventory_adjustments WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM inventory_adjustments WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM inventory_transfer_items WHERE transfer_id IN (SELECT id FROM inventory_transfers WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM inventory_transfers WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM product_lots WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM product_stocks WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM product_prices WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM product_locations WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM product_presentations WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM product_skus WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM price_history WHERE product_id IN (SELECT id FROM products WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM products WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM presentations WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM units_of_measure WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM brands WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM subgroups WHERE group_id IN (SELECT id FROM \`groups\` WHERE department_id IN (SELECT id FROM departments WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM \`groups\` WHERE department_id IN (SELECT id FROM departments WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM departments WHERE company_id != ?`, [newCompanyId]);

        // Cajas y tesorería
        await conn.query(`DELETE FROM cash_shift_deposits WHERE shift_id IN (SELECT id FROM cash_shifts WHERE cash_register_id IN (SELECT id FROM cash_registers WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)))`, [newCompanyId]);
        await conn.query(`DELETE FROM cash_movements WHERE shift_id IN (SELECT id FROM cash_shifts WHERE cash_register_id IN (SELECT id FROM cash_registers WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)))`, [newCompanyId]);
        await conn.query(`DELETE FROM fiscal_reports WHERE cash_register_id IN (SELECT id FROM cash_registers WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM cash_shifts WHERE cash_register_id IN (SELECT id FROM cash_registers WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM cash_registers WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM payment_methods WHERE company_id != ?`, [newCompanyId]);

        // Bancos, clientes, proveedores
        await conn.query(`DELETE FROM bank_reconciliations WHERE account_id IN (SELECT id FROM bank_accounts WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM bank_movements WHERE account_id IN (SELECT id FROM bank_accounts WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM bank_accounts WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM customers WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM suppliers WHERE company_id != ?`, [newCompanyId]);

        // Contabilidad
        await conn.query(`DELETE FROM accounting_journal_lines WHERE journal_entry_id IN (SELECT id FROM accounting_journal_entries WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM accounting_journal_entries WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM accounting_accounts WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM accounting_fiscal_periods WHERE fiscal_year_id IN (SELECT id FROM accounting_fiscal_years WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM accounting_fiscal_years WHERE company_id != ?`, [newCompanyId]);

        // Retenciones e impuestos anteriores
        await conn.query(`DELETE FROM tax_withholdings_iva WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM tax_withholdings_islr WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM tax_rates WHERE company_id != ?`, [newCompanyId]);

        // Restaurante
        await conn.query(`DELETE FROM restaurant_order_items WHERE order_id IN (SELECT id FROM restaurant_orders WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM restaurant_orders WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM restaurant_table_closures WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);

        // Almacenes y Sucursales
        await conn.query(`DELETE FROM user_warehouses WHERE warehouse_id IN (SELECT id FROM warehouses WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?))`, [newCompanyId]);
        await conn.query(`DELETE FROM warehouses WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM user_branches WHERE branch_id IN (SELECT id FROM branches WHERE company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM branches WHERE company_id != ?`, [newCompanyId]);

        // Reglas de negocio y licencias anteriores
        await conn.query(`DELETE FROM business_rules WHERE company_id != ?`, [newCompanyId]);
        await conn.query(`DELETE FROM licenses WHERE company_id != ?`, [newCompanyId]);

        // Roles de empresas anteriores
        await conn.query(`DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE company_id IS NOT NULL AND company_id != ?)`, [newCompanyId]);
        await conn.query(`DELETE FROM roles WHERE company_id IS NOT NULL AND company_id != ?`, [newCompanyId]);

        // Usuarios que no son SuperAdmin de empresas anteriores
        await conn.query(
          `DELETE FROM users 
           WHERE company_id != ? 
             AND id NOT IN (
               SELECT u.id FROM (
                 SELECT usr.id FROM users usr
                 INNER JOIN roles r ON usr.role_id = r.id
                 WHERE LOWER(REPLACE(r.name, ' ', '')) IN ('superadmin', 'superadministrador')
               ) as u
             )`,
          [newCompanyId]
        );

        // Eliminar las empresas anteriores
        await conn.query(`DELETE FROM companies WHERE id != ?`, [newCompanyId]);

        await conn.query(`SET FOREIGN_KEY_CHECKS = 1`);
      });
    }

    // 9.3 Sembrar Plan de Cuentas Estándar (VEN-NIF / NIIF) y Mapeos Automáticos
    try {
      const chartResult = await AccountingService.seedDefaultChartOfAccounts(newCompanyId);
      console.log(`[initializeNewCompany] Catálogo contable VEN-NIF inicializado para la empresa ${newCompanyId}: ${chartResult.accountsCreated} cuentas creadas, ${chartResult.mappingsCreated} mapeos vinculados.`);
    } catch (chartErr: any) {
      console.error('[initializeNewCompany] Error sembrando plan de cuentas contable:', chartErr.message);
    }

    // 10. Registrar en auditoría
    await query(
      `INSERT INTO audit_logs (id, company_id, user_id, action, entity, entity_id, new_values, ip_address)
       VALUES (UUID(), ?, ?, 'INITIALIZE_COMPANY', 'companies', ?, ?, '127.0.0.1')`,
      [newCompanyId, superAdminUserId, newCompanyId, JSON.stringify({ rif: rifClean, legalName: data.legalName })]
    ).catch(() => {});

    return {
      company: {
        id: newCompanyId,
        rif: rifClean,
        legalName: data.legalName,
      },
      branch: {
        id: newBranchId,
        code: 'SEDE-01',
        name: 'Sede Principal',
      },
      warehouse: {
        id: newWarehouseId,
        code: 'ALM-01',
        name: 'Depósito General Central',
      },
      cashRegister: {
        id: newCashRegisterId,
        code: 'CAJA-01',
        name: 'Caja Principal Mostrador',
      },
      adminUser: {
        id: newAdminUserId,
        username: adminUsername,
        fullName: adminFullName,
        email: adminEmail,
        initialPassword: adminPassword,
      },
      license: activatedLicense
        ? {
            id: activatedLicense.id,
            type: activatedLicense.type,
            licenseKey: activatedLicense.licenseKey,
            status: activatedLicense.status,
            expiresAt: activatedLicense.expiresAt,
            daysRemaining: activatedLicense.daysRemaining,
            companyName: activatedLicense.companyName,
          }
        : null,
    };
  }
}
