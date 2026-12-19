import { query, withTransaction } from '../../db';
import {
  POSSaleSubmit,
  OpenCashShiftInput,
  CloseCashShiftInput,
  CashMovementInput,
  GenerateFiscalReportInput,
  CashRegisterInput,
  PaymentMethodInput,
  VerifyCashShiftInput,
  DepositCashShiftInput,
  isSuperAdminRole,
  isSupervisorOrAdminRole,
  canAuthorizeOperations,
} from '@ero/shared';
import crypto from 'crypto';
import net from 'net';
import fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import argon2 from 'argon2';
import { AccountingAutoPostingService } from '../accounting/accounting-auto-posting.service';
import { deductSaleStockWithRecipesAndAddons } from '../inventory/inventoryDeduction.helper';

export class POSService {
  /**
   * Obtiene todos los métodos de pago configurados para la empresa
   */
  static async getPaymentMethods(companyId: string, onlyActive = true) {
    let sql = `SELECT * FROM payment_methods WHERE company_id = ?`;
    const params: any[] = [companyId];
    if (onlyActive) {
      sql += ` AND is_active = 1`;
    }
    sql += ` ORDER BY display_order ASC, name ASC`;
    const rows = await query<any>(sql, params);
    return rows.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      code: r.code,
      name: r.name,
      currency: r.currency,
      type: r.type,
      appliesIGTF: Boolean(r.applies_igtf),
      requiresReference: Boolean(r.requires_reference),
      requiresBankAccount: Boolean(r.requires_bank_account),
      isActive: Boolean(r.is_active),
      displayOrder: Number(r.display_order),
    }));
  }

  /**
   * Crea un nuevo método de pago para la empresa
   */
  static async createPaymentMethod(companyId: string, data: PaymentMethodInput) {
    const id = data.id || crypto.randomUUID();
    const code = (data.code || '').trim().toUpperCase().replace(/\s+/g, '_');
    await query(
      `INSERT INTO payment_methods (
        id, company_id, code, name, currency, type, applies_igtf, requires_reference, requires_bank_account, is_active, display_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        companyId,
        code,
        data.name.trim(),
        data.currency || 'VES',
        data.type || 'OTHER',
        data.appliesIGTF ? 1 : 0,
        data.requiresReference ? 1 : 0,
        data.requiresBankAccount ? 1 : 0,
        data.isActive !== undefined ? (data.isActive ? 1 : 0) : 1,
        data.displayOrder || 0,
      ]
    );
    return { id, companyId, ...data, code };
  }

  /**
   * Actualiza un método de pago
   */
  static async updatePaymentMethod(id: string, companyId: string, data: Partial<PaymentMethodInput>) {
    const fields: string[] = [];
    const values: any[] = [];
    if (data.name !== undefined) { fields.push('name = ?'); values.push(data.name.trim()); }
    if (data.currency !== undefined) { fields.push('currency = ?'); values.push(data.currency); }
    if (data.type !== undefined) { fields.push('type = ?'); values.push(data.type); }
    if (data.appliesIGTF !== undefined) { fields.push('applies_igtf = ?'); values.push(data.appliesIGTF ? 1 : 0); }
    if (data.requiresReference !== undefined) { fields.push('requires_reference = ?'); values.push(data.requiresReference ? 1 : 0); }
    if (data.requiresBankAccount !== undefined) { fields.push('requires_bank_account = ?'); values.push(data.requiresBankAccount ? 1 : 0); }
    if (data.isActive !== undefined) { fields.push('is_active = ?'); values.push(data.isActive ? 1 : 0); }
    if (data.displayOrder !== undefined) { fields.push('display_order = ?'); values.push(data.displayOrder); }
    if (fields.length === 0) return { id, companyId };

    values.push(id, companyId);
    await query(
      `UPDATE payment_methods SET ${fields.join(', ')} WHERE id = ? AND company_id = ?`,
      values
    );
    return { id, companyId, ...data };
  }

  /**
   * Desactiva / elimina un método de pago
   */
  static async deletePaymentMethod(id: string, companyId: string) {
    await query(
      `UPDATE payment_methods SET is_active = 0 WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    return { success: true, id };
  }

  private static fiscalInvoiceColsChecked = false;
  private static async ensureFiscalInvoiceColumns(): Promise<void> {
    if (this.fiscalInvoiceColsChecked) return;
    try {
      const cols = await query<any>(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'sales_invoices' AND COLUMN_NAME IN (
          'fiscal_printed', 'fiscal_printed_at', 'fiscal_print_attempts', 'fiscal_print_error'
        )
      `);
      const existing = cols.map((c: any) => (c.COLUMN_NAME || c.column_name || '').toLowerCase());
      if (!existing.includes('fiscal_printed')) {
        await query(`ALTER TABLE sales_invoices ADD COLUMN fiscal_printed TINYINT(1) NOT NULL DEFAULT 0`).catch(() => {});
      }
      if (!existing.includes('fiscal_printed_at')) {
        await query(`ALTER TABLE sales_invoices ADD COLUMN fiscal_printed_at DATETIME NULL`).catch(() => {});
      }
      if (!existing.includes('fiscal_print_attempts')) {
        await query(`ALTER TABLE sales_invoices ADD COLUMN fiscal_print_attempts INT NOT NULL DEFAULT 0`).catch(() => {});
      }
      if (!existing.includes('fiscal_print_error')) {
        await query(`ALTER TABLE sales_invoices ADD COLUMN fiscal_print_error VARCHAR(255) NULL`).catch(() => {});
      }
      this.fiscalInvoiceColsChecked = true;
    } catch {
      this.fiscalInvoiceColsChecked = true;
    }
  }

  private static cashRegisterColsChecked = false;
  private static async ensureCashRegisterColumns(): Promise<void> {
    if (this.cashRegisterColsChecked) return;
    try {
      const cols = await query<any>(`
        SELECT COLUMN_NAME 
        FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'cash_registers' AND COLUMN_NAME IN (
          'ticket_printer_type', 'ticket_printer_name', 'ticket_print_mode',
          'fiscal_printer_brand', 'fiscal_printer_model', 'fiscal_printer_connection',
          'fiscal_printer_port', 'fiscal_printer_baud_rate', 'fiscal_printer_bridge_url'
        )
      `);
      const existing = cols.map((c: any) => (c.COLUMN_NAME || c.column_name || '').toLowerCase());
      if (!existing.includes('ticket_printer_type')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN ticket_printer_type VARCHAR(50) NOT NULL DEFAULT 'thermal_80mm'`).catch(() => {});
      }
      if (!existing.includes('ticket_printer_name')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN ticket_printer_name VARCHAR(100) DEFAULT NULL`).catch(() => {});
      }
      if (!existing.includes('ticket_print_mode')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN ticket_print_mode VARCHAR(20) NOT NULL DEFAULT 'prompt'`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_brand')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_brand VARCHAR(40) NOT NULL DEFAULT 'BIXOLON_HKA'`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_model')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_model VARCHAR(80) DEFAULT NULL`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_connection')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_connection VARCHAR(40) NOT NULL DEFAULT 'SERIAL_COM'`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_port')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_port VARCHAR(120) DEFAULT NULL`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_baud_rate')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_baud_rate INT NOT NULL DEFAULT 9600`).catch(() => {});
      }
      if (!existing.includes('fiscal_printer_bridge_url')) {
        await query(`ALTER TABLE cash_registers ADD COLUMN fiscal_printer_bridge_url VARCHAR(200) DEFAULT NULL`).catch(() => {});
      }
      this.cashRegisterColsChecked = true;
    } catch {
      this.cashRegisterColsChecked = true;
    }
  }

  /**
   * Obtiene el listado de cajas registradoras de una sucursal o de toda la empresa
   * Opcionalmente filtra solo cajas que aceptan comandas de restaurante.
   */
  static async getCashRegisters(companyId: string, branchId?: string, acceptsOrdersOnly?: boolean) {
    await this.ensureCashRegisterColumns();

    const params: any[] = [companyId];
    let branchFilter = '';
    if (branchId) {
      branchFilter += ' AND cr.branch_id = ?';
      params.push(branchId);
    }
    if (acceptsOrdersOnly) {
      branchFilter += ' AND cr.accepts_orders = 1';
    }

    const rows = await query<any>(
      `SELECT cr.id, cr.branch_id, b.name as branch_name, cr.code, cr.name, cr.fiscal_printer_serial,
              cr.fiscal_printer_brand, cr.fiscal_printer_model, cr.fiscal_printer_connection,
              cr.fiscal_printer_port, cr.fiscal_printer_baud_rate, cr.fiscal_printer_bridge_url,
              cr.invoice_mode, cr.ticket_printer_type, cr.ticket_printer_name, cr.ticket_print_mode,
              cr.accepts_orders, cr.default_bank_account_ves_id, cr.default_bank_account_usd_id, cr.is_active,
              cr.warehouse_id, w.name as warehouse_name,
              (SELECT cs.id FROM cash_shifts cs WHERE cs.cash_register_id = cr.id AND cs.status = 'OPEN' LIMIT 1) as active_shift_id,
              (SELECT u.full_name FROM cash_shifts cs INNER JOIN users u ON cs.user_id = u.id WHERE cs.cash_register_id = cr.id AND cs.status = 'OPEN' LIMIT 1) as active_cashier_name
       FROM cash_registers cr
       INNER JOIN branches b ON cr.branch_id = b.id
       LEFT JOIN warehouses w ON cr.warehouse_id = w.id
       WHERE b.company_id = ? ${branchFilter} AND cr.is_active = 1
       ORDER BY b.name ASC, cr.code ASC`,
      params
    );

    const crdRows = await query<any>(`SELECT cash_register_id, department_id FROM cash_register_departments`);
    const deptMap = new Map<string, string[]>();
    for (const d of crdRows) {
      if (!deptMap.has(d.cash_register_id)) {
        deptMap.set(d.cash_register_id, []);
      }
      deptMap.get(d.cash_register_id)!.push(d.department_id);
    }

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchName: r.branch_name,
      warehouseId: r.warehouse_id || null,
      warehouseName: r.warehouse_name || null,
      code: r.code,
      name: r.name,
      fiscalPrinterSerial: r.fiscal_printer_serial,
      fiscalPrinterBrand: r.fiscal_printer_brand || 'BIXOLON_HKA',
      fiscalPrinterModel: r.fiscal_printer_model || null,
      fiscalPrinterConnection: r.fiscal_printer_connection || 'SERIAL_COM',
      fiscalPrinterPort: r.fiscal_printer_port || null,
      fiscalPrinterBaudRate: Number(r.fiscal_printer_baud_rate || 9600),
      fiscalPrinterBridgeUrl: r.fiscal_printer_bridge_url || null,
      invoiceMode: r.invoice_mode,
      ticketPrinterType: r.ticket_printer_type || 'thermal_80mm',
      ticketPrinterName: r.ticket_printer_name || null,
      ticketPrintMode: r.ticket_print_mode || 'prompt',
      acceptsOrders: Boolean(r.accepts_orders !== 0 && r.accepts_orders !== null),
      defaultBankAccountIdVES: r.default_bank_account_ves_id || null,
      defaultBankAccountIdUSD: r.default_bank_account_usd_id || null,
      allowedDepartmentIds: deptMap.get(r.id) || [],
      isActive: Boolean(r.is_active),
      activeShiftId: r.active_shift_id || null,
      activeCashierName: r.active_cashier_name || null,
      hasActiveShift: Boolean(r.active_shift_id),
    }));
  }

  /**
   * Crea una nueva caja registradora configurando si es fiscal o no y su almacén asociado
   */
  static async createCashRegister(companyId: string, input: CashRegisterInput) {
    await this.ensureCashRegisterColumns();

    // Validar sucursal
    const branchRows = await query<any>(
      `SELECT id FROM branches WHERE id = ? AND company_id = ?`,
      [input.branchId, companyId]
    );
    if (branchRows.length === 0) {
      throw new Error('La sucursal seleccionada no existe o no pertenece a la empresa');
    }

    const code = input.code.trim().toUpperCase();
    const existing = await query<any>(
      `SELECT id FROM cash_registers WHERE branch_id = ? AND code = ?`,
      [input.branchId, code]
    );
    if (existing.length > 0) {
      throw new Error(`Ya existe una caja con el código "${code}" en esta sucursal`);
    }

    const id = crypto.randomUUID();
    const name = input.name.trim();
    const invoiceMode = input.invoiceMode === 'fiscal_printer' ? 'fiscal_printer' : 'normal_printer';
    const fiscalPrinterSerial = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterSerial?.trim() || null)
      : null;
    const fiscalPrinterBrand = input.fiscalPrinterBrand || 'BIXOLON_HKA';
    const fiscalPrinterModel = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterModel?.trim() || null)
      : null;
    const fiscalPrinterConnection = input.fiscalPrinterConnection || 'SERIAL_COM';
    const fiscalPrinterPort = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterPort?.trim() || null)
      : null;
    const fiscalPrinterBaudRate = Number(input.fiscalPrinterBaudRate || 9600);
    const fiscalPrinterBridgeUrl = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterBridgeUrl?.trim() || null)
      : null;
    const ticketPrinterType = invoiceMode === 'normal_printer'
      ? (input.ticketPrinterType || 'thermal_80mm')
      : 'thermal_80mm';
    const ticketPrinterName = invoiceMode === 'normal_printer'
      ? (input.ticketPrinterName?.trim() || null)
      : null;
    const ticketPrintMode = invoiceMode === 'normal_printer'
      ? (input.ticketPrintMode || 'prompt')
      : 'prompt';
    const acceptsOrders = input.acceptsOrders !== false ? 1 : 0;

    await query(
      `INSERT INTO cash_registers (
        id, branch_id, code, name, fiscal_printer_serial,
        fiscal_printer_brand, fiscal_printer_model, fiscal_printer_connection,
        fiscal_printer_port, fiscal_printer_baud_rate, fiscal_printer_bridge_url,
        invoice_mode, ticket_printer_type, ticket_printer_name, ticket_print_mode,
        accepts_orders, default_bank_account_ves_id, default_bank_account_usd_id, warehouse_id, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        input.branchId,
        code,
        name,
        fiscalPrinterSerial,
        fiscalPrinterBrand,
        fiscalPrinterModel,
        fiscalPrinterConnection,
        fiscalPrinterPort,
        fiscalPrinterBaudRate,
        fiscalPrinterBridgeUrl,
        invoiceMode,
        ticketPrinterType,
        ticketPrinterName,
        ticketPrintMode,
        acceptsOrders,
        input.defaultBankAccountIdVES || null,
        input.defaultBankAccountIdUSD || null,
        input.warehouseId || null,
      ]
    );

    if (input.allowedDepartmentIds && input.allowedDepartmentIds.length > 0) {
      for (const deptId of input.allowedDepartmentIds) {
        await query(
          `INSERT IGNORE INTO cash_register_departments (cash_register_id, department_id) VALUES (?, ?)`,
          [id, deptId]
        );
      }
    }

    return {
      id,
      branchId: input.branchId,
      warehouseId: input.warehouseId || null,
      code,
      name,
      fiscalPrinterSerial,
      fiscalPrinterBrand,
      fiscalPrinterModel,
      fiscalPrinterConnection,
      fiscalPrinterPort,
      fiscalPrinterBaudRate,
      fiscalPrinterBridgeUrl,
      invoiceMode,
      ticketPrinterType,
      ticketPrinterName,
      ticketPrintMode,
      acceptsOrders: acceptsOrders === 1,
      defaultBankAccountIdVES: input.defaultBankAccountIdVES || null,
      defaultBankAccountIdUSD: input.defaultBankAccountIdUSD || null,
      allowedDepartmentIds: input.allowedDepartmentIds || [],
      isActive: true,
    };
  }

  /**
   * Actualiza una caja registradora existente (nombre, código, almacén, modo fiscal, serial)
   */
  static async updateCashRegister(companyId: string, id: string, input: Partial<CashRegisterInput>) {
    await this.ensureCashRegisterColumns();

    const rows = await query<any>(
      `SELECT cr.* FROM cash_registers cr
       INNER JOIN branches b ON cr.branch_id = b.id
       WHERE cr.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Caja registradora no encontrada');
    }

    const current = rows[0];
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : current.code;
    const name = input.name !== undefined ? input.name.trim() : current.name;
    const invoiceMode = input.invoiceMode !== undefined
      ? (input.invoiceMode === 'fiscal_printer' ? 'fiscal_printer' : 'normal_printer')
      : current.invoice_mode;
    const fiscalPrinterSerial = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterSerial !== undefined ? input.fiscalPrinterSerial?.trim() || null : current.fiscal_printer_serial)
      : null;
    const fiscalPrinterBrand =
      input.fiscalPrinterBrand !== undefined
        ? input.fiscalPrinterBrand
        : (current.fiscal_printer_brand || 'BIXOLON_HKA');
    const fiscalPrinterModel = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterModel !== undefined ? (input.fiscalPrinterModel?.trim() || null) : (current.fiscal_printer_model || null))
      : null;
    const fiscalPrinterConnection =
      input.fiscalPrinterConnection !== undefined
        ? input.fiscalPrinterConnection
        : (current.fiscal_printer_connection || 'SERIAL_COM');
    const fiscalPrinterPort = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterPort !== undefined ? (input.fiscalPrinterPort?.trim() || null) : (current.fiscal_printer_port || null))
      : null;
    const fiscalPrinterBaudRate =
      input.fiscalPrinterBaudRate !== undefined
        ? Number(input.fiscalPrinterBaudRate || 9600)
        : Number(current.fiscal_printer_baud_rate || 9600);
    const fiscalPrinterBridgeUrl = invoiceMode === 'fiscal_printer'
      ? (input.fiscalPrinterBridgeUrl !== undefined ? (input.fiscalPrinterBridgeUrl?.trim() || null) : (current.fiscal_printer_bridge_url || null))
      : null;
    const ticketPrinterType = invoiceMode === 'normal_printer'
      ? (input.ticketPrinterType !== undefined ? input.ticketPrinterType : (current.ticket_printer_type || 'thermal_80mm'))
      : (current.ticket_printer_type || 'thermal_80mm');
    const ticketPrinterName = invoiceMode === 'normal_printer'
      ? (input.ticketPrinterName !== undefined ? (input.ticketPrinterName?.trim() || null) : (current.ticket_printer_name || null))
      : (current.ticket_printer_name || null);
    const ticketPrintMode = invoiceMode === 'normal_printer'
      ? (input.ticketPrintMode !== undefined ? input.ticketPrintMode : (current.ticket_print_mode || 'prompt'))
      : (current.ticket_print_mode || 'prompt');
    const acceptsOrders = input.acceptsOrders !== undefined
      ? (input.acceptsOrders ? 1 : 0)
      : (current.accepts_orders !== 0 && current.accepts_orders !== null ? 1 : 0);
    const defaultBankAccountIdVES = input.defaultBankAccountIdVES !== undefined
      ? (input.defaultBankAccountIdVES || null)
      : current.default_bank_account_ves_id;
    const defaultBankAccountIdUSD = input.defaultBankAccountIdUSD !== undefined
      ? (input.defaultBankAccountIdUSD || null)
      : current.default_bank_account_usd_id;
    const warehouseId = input.warehouseId !== undefined
      ? (input.warehouseId || null)
      : current.warehouse_id;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : current.is_active;

    await query(
      `UPDATE cash_registers
       SET code = ?, name = ?, fiscal_printer_serial = ?,
           fiscal_printer_brand = ?, fiscal_printer_model = ?, fiscal_printer_connection = ?,
           fiscal_printer_port = ?, fiscal_printer_baud_rate = ?, fiscal_printer_bridge_url = ?,
           invoice_mode = ?, ticket_printer_type = ?, ticket_printer_name = ?, ticket_print_mode = ?,
           accepts_orders = ?, default_bank_account_ves_id = ?, default_bank_account_usd_id = ?,
           warehouse_id = ?, is_active = ?
       WHERE id = ?`,
      [
        code, name, fiscalPrinterSerial,
        fiscalPrinterBrand, fiscalPrinterModel, fiscalPrinterConnection,
        fiscalPrinterPort, fiscalPrinterBaudRate, fiscalPrinterBridgeUrl,
        invoiceMode, ticketPrinterType, ticketPrinterName, ticketPrintMode,
        acceptsOrders, defaultBankAccountIdVES, defaultBankAccountIdUSD,
        warehouseId, isActive, id
      ]
    );

    let allowedDepartmentIds = input.allowedDepartmentIds;
    if (allowedDepartmentIds !== undefined) {
      await query(`DELETE FROM cash_register_departments WHERE cash_register_id = ?`, [id]);
      if (allowedDepartmentIds.length > 0) {
        for (const deptId of allowedDepartmentIds) {
          await query(
            `INSERT IGNORE INTO cash_register_departments (cash_register_id, department_id) VALUES (?, ?)`,
            [id, deptId]
          );
        }
      }
    } else {
      const crdRows = await query<any>(
        `SELECT department_id FROM cash_register_departments WHERE cash_register_id = ?`,
        [id]
      );
      allowedDepartmentIds = crdRows.map((r: any) => r.department_id);
    }

    return {
      id,
      branchId: current.branch_id,
      warehouseId,
      code,
      name,
      fiscalPrinterSerial,
      fiscalPrinterBrand,
      fiscalPrinterModel,
      fiscalPrinterConnection,
      fiscalPrinterPort,
      fiscalPrinterBaudRate,
      fiscalPrinterBridgeUrl,
      invoiceMode,
      ticketPrinterType,
      ticketPrinterName,
      ticketPrintMode,
      acceptsOrders: acceptsOrders === 1,
      defaultBankAccountIdVES,
      defaultBankAccountIdUSD,
      allowedDepartmentIds: allowedDepartmentIds || [],
      isActive: Boolean(isActive),
    };
  }

  /**
   * Extrae el serial fiscal SENIAT (ej. Z1B89201928) de la respuesta S1/S5 de una impresora TFHKA
   */
  private static extractFiscalSerialFromResponse(rawResponse?: string | null): string | null {
    if (!rawResponse) return null;
    const cleaned = rawResponse.replace(/[\x02\x03\x06\x15]/g, '').trim();
    if (!cleaned) return null;

    const parts = cleaned
      .split(/[\r\n;\t]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    // En formato estándar TFHKA S1, el campo 14 suele contener el Registro de Máquina Fiscal
    if (parts[0]?.toUpperCase().startsWith('S1') && parts.length >= 15) {
      const candidate = parts[14].toUpperCase();
      if (/^[A-Z0-9]{6,16}$/.test(candidate) && !/^[JVGEP]-?\d{7,10}$/i.test(candidate)) {
        return candidate;
      }
    }

    // Búsqueda heurística de serial SENIAT típico (ej: Z1B89201928, Z5A8812341, Z7C...)
    for (const part of parts) {
      const token = part.toUpperCase();
      if (/^[A-Z][0-9A-Z]{2}\d{6,10}$/.test(token) && !/^[JVGEP]\d{8,9}$/.test(token)) {
        return token;
      }
    }

    return null;
  }

  /**
   * Consulta el serial fiscal directamente en el equipo conectado (S1 y fallback S5)
   */
  private static async probeFiscalSerialOnPort(config: {
    connection: string;
    port?: string | null;
    baudRate?: number;
    bridgeUrl?: string | null;
  }): Promise<string | null> {
    try {
      const s1 = await this.sendRawFiscalCommand(config, 'S1', true);
      if (s1.ok && s1.rawResponse) {
        const serialFromS1 = this.extractFiscalSerialFromResponse(s1.rawResponse);
        if (serialFromS1) return serialFromS1;
      }
      const s5 = await this.sendRawFiscalCommand(config, 'S5', true);
      if (s5.ok && s5.rawResponse) {
        const serialFromS5 = this.extractFiscalSerialFromResponse(s5.rawResponse);
        if (serialFromS5) return serialFromS5;
      }
    } catch {
      // Puerto ocupado o no responde protocolo fiscal
    }
    return null;
  }

  /**
   * Detecta puertos serie (COM / ttyUSB), impresoras instaladas e intenta leer el serial fiscal en el equipo
   */
  static async detectConnectedFiscalPorts(): Promise<{
    serialPorts: Array<{ port: string; device: string; fiscalSerial?: string | null }>;
    printers: Array<{ name: string; portName: string; driverName: string }>;
    detectedSerial?: string | null;
  }> {
    const execFileAsync = promisify(execFile);
    const serialPorts: Array<{ port: string; device: string; fiscalSerial?: string | null }> = [];
    const printers: Array<{ name: string; portName: string; driverName: string }> = [];

    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(
          'reg',
          ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'],
          { timeout: 3000 }
        );
        for (const line of stdout.split(/\r?\n/)) {
          const match = line.trim().match(/^(\S+)\s+REG_SZ\s+(\S+)$/i);
          if (match) {
            serialPorts.push({ device: match[1], port: match[2] });
          }
        }
      } catch {
        // Sin puertos serie registrados en SERIALCOMM
      }

      try {
        const { stdout } = await execFileAsync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            'Get-Printer | Select-Object Name,PortName,DriverName | ConvertTo-Json -Compress',
          ],
          { timeout: 5000 }
        );
        const trimmed = stdout.trim();
        if (trimmed) {
          const parsed = JSON.parse(trimmed);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          for (const p of list) {
            if (p?.Name) {
              printers.push({
                name: String(p.Name),
                portName: String(p.PortName || ''),
                driverName: String(p.DriverName || ''),
              });
            }
          }
        }
      } catch {
        // Ignorar si Get-Printer no está disponible
      }
    } else {
      try {
        const devFiles = fs.readdirSync('/dev');
        for (const f of devFiles) {
          if (/^(ttyUSB|ttyACM|ttyS)\d+$/.test(f)) {
            serialPorts.push({ device: `/dev/${f}`, port: `/dev/${f}` });
          }
        }
      } catch {
        // Ignorar
      }
    }

    let detectedSerial: string | null = null;
    for (const sp of serialPorts.slice(0, 6)) {
      const serial = await this.probeFiscalSerialOnPort({
        connection: 'SERIAL_COM',
        port: sp.port,
        baudRate: 9600,
      });
      if (serial) {
        sp.fiscalSerial = serial;
        if (!detectedSerial) detectedSerial = serial;
      }
    }

    return { serialPorts, printers, detectedSerial };
  }

  /**
   * Prueba la conectividad hacia la impresora fiscal configurada (Puerto COM, TCP/IP, Spooler o Puente Local)
   */
  static async testFiscalPrinterConnection(input: {
    connection: string;
    port?: string | null;
    baudRate?: number;
    bridgeUrl?: string | null;
  }): Promise<{ ok: boolean; message: string; fiscalSerial?: string | null }> {
    const port = (input.port || '').trim();
    const bridgeUrl = (input.bridgeUrl || '').trim();

    if (bridgeUrl) {
      try {
        const cleanUrl = bridgeUrl.replace(/\/+$/, '');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(`${cleanUrl}/health`, { signal: controller.signal }).catch(() =>
          fetch(cleanUrl, { signal: controller.signal })
        );
        clearTimeout(timer);
        return {
          ok: res.ok,
          message: res.ok
            ? `Puente fiscal local conectado (${cleanUrl}, HTTP ${res.status}).`
            : `El puente fiscal respondió HTTP ${res.status}.`,
        };
      } catch (err: any) {
        return {
          ok: false,
          message: `No se pudo contactar al puente fiscal en ${bridgeUrl}: ${err?.message || 'Timeout'}`,
        };
      }
    }

    if (input.connection === 'TCP_IP') {
      if (!port) {
        return { ok: false, message: 'Debe indicar la IP:Puerto (ej: 192.168.1.150:9100).' };
      }
      const [host, rawPort] = port.split(':');
      const tcpPort = Number(rawPort || 9100);
      if (!host || Number.isNaN(tcpPort) || tcpPort <= 0) {
        return { ok: false, message: 'Formato TCP/IP inválido. Use IP:Puerto (ej: 192.168.1.150:9100).' };
      }
      return await new Promise((resolve) => {
        const socket = net.createConnection({ host, port: tcpPort, timeout: 3000 });
        socket.on('connect', () => {
          socket.destroy();
          resolve({ ok: true, message: `Conexión TCP exitosa con ${host}:${tcpPort}.` });
        });
        socket.on('timeout', () => {
          socket.destroy();
          resolve({ ok: false, message: `Tiempo agotado intentando conectar a ${host}:${tcpPort}.` });
        });
        socket.on('error', (err) => {
          socket.destroy();
          resolve({ ok: false, message: `Error TCP en ${host}:${tcpPort}: ${err.message}` });
        });
      });
    }

    if (input.connection === 'SERIAL_COM' || input.connection === 'USB_VIRTUAL_COM') {
      if (!port) {
        return { ok: false, message: 'Seleccione o escriba el puerto serie (ej: COM3).' };
      }
      const detected = await this.detectConnectedFiscalPorts();
      const found = detected.serialPorts.find(
        (s) => s.port.toUpperCase() === port.toUpperCase()
      );
      if (found) {
        const fiscalSerial =
          found.fiscalSerial ||
          (await this.probeFiscalSerialOnPort({
            connection: input.connection,
            port: found.port,
            baudRate: Number(input.baudRate || 9600),
          }));
        return {
          ok: true,
          fiscalSerial,
          message: fiscalSerial
            ? `Puerto ${found.port} (${found.device}) conectado. Serial fiscal detectado: ${fiscalSerial}.`
            : `Puerto ${found.port} (${found.device}) detectado activo en el equipo (${input.baudRate || 9600} baudios).`,
        };
      }
      return {
        ok: false,
        message: `El puerto ${port} no aparece activo actualmente en el equipo. Verifique cable USB/Serial o drivers.`,
      };
    }

    if (input.connection === 'WINDOWS_SPOOLER') {
      if (!port) {
        return { ok: false, message: 'Indique el nombre de la impresora en Windows.' };
      }
      const detected = await this.detectConnectedFiscalPorts();
      const found = detected.printers.find(
        (p) => p.name.toLowerCase() === port.toLowerCase()
      );
      if (found) {
        return {
          ok: true,
          message: `Impresora "${found.name}" encontrada en Windows (Puerto: ${found.portName}).`,
        };
      }
      return {
        ok: false,
        message: `No se encontró la impresora "${port}" en la cola de Windows.`,
      };
    }

    return {
      ok: true,
      message: 'Modo Web Serial configurado (la conexión se realiza directamente desde Chrome/Edge en la caja).',
    };
  }

  /**
   * Construye tramas TFHKA (STX + CMD + ETX + LRC) para impresoras fiscales VE (Bixolon / The Factory HKA / Emulador Fiscal)
   */
  private static buildTfhkaFrames(invoice: {
    invoiceNumber: string;
    customerRif?: string;
    customerName?: string;
    customerAddress?: string;
    exchangeRate?: number;
    items: Array<{
      name: string;
      quantity: number;
      unitPrice: number;
      taxRate: number;
      discountPercent?: number;
      addons?: Array<{
        addonId?: string;
        name: string;
        priceUsd?: number;
        quantity?: number;
      }>;
      comment?: string | null;
    }>;
    igtfAmount?: number;
    totalVES: number;
    fulfillmentType?: 'IN_STORE' | 'PICKUP' | 'DELIVERY';
    deliveryFeeMode?: 'NONE' | 'INCLUDED_IN_INVOICE' | 'PAY_ON_DELIVERY';
    deliveryFeeUsd?: number;
  }): { commands: string[]; frames: Buffer[] } {
    const cleanText = (s: string, maxLen: number) =>
      (s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .trim()
        .slice(0, maxLen);

    const rate = Number(invoice.exchangeRate || 1);
    const commands: string[] = [];

    if (invoice.customerRif) {
      commands.push(`iR*${cleanText(invoice.customerRif, 20)}`);
    }
    if (invoice.customerName) {
      commands.push(`iS*${cleanText(invoice.customerName, 40)}`);
    }
    if (invoice.customerAddress) {
      commands.push(`i01${cleanText(invoice.customerAddress, 40)}`);
    }
    commands.push(`i02Doc ERP: ${cleanText(invoice.invoiceNumber, 28)}`);

    const pushProductCommand = (
      name: string,
      quantity: number,
      unitPriceUsd: number,
      taxRate: number,
      discountPercent?: number
    ) => {
      const taxFlag =
        taxRate >= 20
          ? '#'
          : taxRate >= 12
            ? '!'
            : taxRate > 0
              ? '"'
              : ' ';
      const unitPriceVes = Math.max(0, Number(unitPriceUsd || 0) * rate);
      const priceCents = Math.round(unitPriceVes * 100)
        .toString()
        .padStart(10, '0');
      const qtyMilli = Math.round(Math.max(0.001, Number(quantity || 1)) * 1000)
        .toString()
        .padStart(8, '0');
      const desc = cleanText(name, 40);
      commands.push(`${taxFlag}${priceCents}${qtyMilli}${desc}`);

      if (discountPercent && discountPercent > 0) {
        const discHundredths = Math.min(9999, Math.round(discountPercent * 100))
          .toString()
          .padStart(4, '0');
        commands.push(`p-${discHundredths}`);
      }
    };

    for (const item of invoice.items) {
      const addons = Array.isArray(item.addons) ? item.addons : [];
      const paidAddons = addons.filter((a) => Number(a.priceUsd || 0) > 0);
      const freeAddons = addons.filter((a) => Number(a.priceUsd || 0) <= 0);
      const paidAddonsUnitCost = paidAddons.reduce(
        (sum, a) => sum + Number(a.priceUsd || 0) * Math.max(1, Number(a.quantity || 1)),
        0
      );
      const baseUnitPrice = Math.max(0, Number(item.unitPrice || 0) - paidAddonsUnitCost);

      // 1. Producto base
      pushProductCommand(
        item.name,
        item.quantity,
        baseUnitPrice,
        item.taxRate,
        item.discountPercent
      );

      // 2. Comentario adicional del ítem y adicionales sin costo (@ en TFHKA)
      if (item.comment && item.comment.trim()) {
        commands.push(`@${cleanText(item.comment, 40)}`);
      }
      for (const freeAddon of freeAddons) {
        const addonQty = Math.max(1, Number(freeAddon.quantity || 1));
        const label = `+ ${addonQty > 1 ? `${addonQty}x ` : ''}${freeAddon.name}`;
        commands.push(`@${cleanText(label, 40)}`);
      }

      // 3. Adicionales con valor se envían como productos fiscales separados
      for (const paidAddon of paidAddons) {
        const addonQty = Math.max(
          0.001,
          Number(item.quantity || 1) * Math.max(1, Number(paidAddon.quantity || 1))
        );
        pushProductCommand(
          `+ ${paidAddon.name}`,
          addonQty,
          Number(paidAddon.priceUsd || 0),
          item.taxRate,
          item.discountPercent
        );
      }
    }

    // Incluir tarifa de delivery en factura fiscal si corresponde
    if (
      invoice.fulfillmentType === 'DELIVERY' &&
      invoice.deliveryFeeMode === 'INCLUDED_IN_INVOICE' &&
      Number(invoice.deliveryFeeUsd || 0) > 0
    ) {
      pushProductCommand('Servicio de Delivery', 1, Number(invoice.deliveryFeeUsd || 0), 0, 0);
    }

    // Subtotal (3) y Pago Total Directo Efectivo (101) para cerrar documento fiscal
    commands.push('3');
    commands.push('101');

    const frames = commands.map((cmd) => {
      const cmdBuf = Buffer.from(cmd, 'ascii');
      const body = Buffer.concat([cmdBuf, Buffer.from([0x03])]); // CMD + ETX
      let lrc = 0;
      for (const b of body) {
        lrc ^= b;
      }
      return Buffer.concat([Buffer.from([0x02]), body, Buffer.from([lrc])]);
    });

    return { commands, frames };
  }

  /**
   * Construye tramas TFHKA para Documento No Fiscal (comandos 800 líneas intermedias, 810 cierre y corte)
   */
  private static buildTfhkaNonFiscalFrames(lines: string[]): { commands: string[]; frames: Buffer[] } {
    const cleanText = (s: string, maxLen: number) =>
      (s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .trimEnd()
        .slice(0, maxLen);

    const safeLines = lines.length > 0 ? lines : ['DOCUMENTO NO FISCAL'];
    const commands = safeLines.map((line, idx) => {
      const prefix = idx === safeLines.length - 1 ? '810' : '800';
      return `${prefix}${cleanText(line, 40)}`;
    });

    const frames = commands.map((cmd) => {
      const cmdBuf = Buffer.from(cmd, 'ascii');
      const body = Buffer.concat([cmdBuf, Buffer.from([0x03])]);
      let lrc = 0;
      for (const b of body) {
        lrc ^= b;
      }
      return Buffer.concat([Buffer.from([0x02]), body, Buffer.from([lrc])]);
    });

    return { commands, frames };
  }

  /**
   * Genera las líneas del Documento No Fiscal separado para Delivery o Pickup
   */
  private static buildFulfillmentNonFiscalLines(invoice: {
    invoiceNumber: string;
    customerRif?: string;
    customerName?: string;
    exchangeRate?: number;
    fulfillmentType?: 'IN_STORE' | 'PICKUP' | 'DELIVERY';
    deliveryAddress?: string | null;
    deliveryPhone?: string | null;
    deliveryDriverName?: string | null;
    deliveryNotes?: string | null;
    deliveryFeeMode?: 'NONE' | 'INCLUDED_IN_INVOICE' | 'PAY_ON_DELIVERY';
    deliveryFeeUsd?: number;
  }): string[] {
    const isDelivery = invoice.fulfillmentType === 'DELIVERY';
    const docTitle = isDelivery ? 'COMPROBANTE DE DELIVERY' : 'COMPROBANTE DE PICKUP';
    const wrapField = (label: string, value: string): string[] => {
      const full = `${label}: ${value}`.trim();
      const out: string[] = [];
      for (let i = 0; i < full.length; i += 40) {
        out.push(full.slice(i, i + 40));
      }
      return out;
    };

    const rate = Number(invoice.exchangeRate || 1);
    const feeUsd = Number(invoice.deliveryFeeUsd || 0);
    const feeVes = Math.round(feeUsd * rate * 100) / 100;

    const lines: string[] = [
      '========================================',
      '          DOCUMENTO NO FISCAL           ',
      `        ${docTitle.padEnd(24, ' ')}`,
      '========================================',
      `Factura Ref: ${invoice.invoiceNumber}`,
      ...wrapField('Cliente', invoice.customerName || 'CONSUMIDOR FINAL'),
      `RIF/CI: ${invoice.customerRif || 'V-00000000'}`,
    ];

    if (invoice.deliveryPhone) {
      lines.push(`Telefono: ${invoice.deliveryPhone}`);
    }

    if (isDelivery) {
      if (invoice.deliveryAddress) {
        lines.push(...wrapField('Direccion', invoice.deliveryAddress));
      }
      if (invoice.deliveryDriverName) {
        lines.push(...wrapField('Repartidor', invoice.deliveryDriverName));
      }
      if (invoice.deliveryFeeMode === 'INCLUDED_IN_INVOICE' && feeUsd > 0) {
        lines.push(`Delivery: Incluido ($${feeUsd.toFixed(2)})`);
      } else if (invoice.deliveryFeeMode === 'PAY_ON_DELIVERY' && feeUsd > 0) {
        lines.push(`COBRAR AL ENTREGAR: $${feeUsd.toFixed(2)}`);
        lines.push(`Equivalente: Bs. ${feeVes.toFixed(2)}`);
      } else {
        lines.push('Delivery: Sin costo adicional');
      }
    } else {
      lines.push('Modalidad: Retiro en Tienda (Pickup)');
    }

    if (invoice.deliveryNotes) {
      lines.push(...wrapField('Notas', invoice.deliveryNotes));
    }

    lines.push(`Fecha: ${new Date().toLocaleString('es-VE')}`);
    lines.push('========================================');
    return lines;
  }

  /**
   * Envía un comando TFHKA directo (ej. I0X, I0Z, U0Z) y opcionalmente lee la respuesta de la memoria fiscal
   */
  private static async sendRawFiscalCommand(
    config: {
      connection: string;
      port?: string | null;
      baudRate?: number;
      bridgeUrl?: string | null;
    },
    command: string,
    readResponse = false
  ): Promise<{ ok: boolean; rawResponse?: string; message: string }> {
    const cmdBuf = Buffer.from(command, 'ascii');
    const body = Buffer.concat([cmdBuf, Buffer.from([0x03])]);
    let lrc = 0;
    for (const b of body) lrc ^= b;
    const frame = Buffer.concat([Buffer.from([0x02]), body, Buffer.from([lrc])]);

    const port = (config.port || '').trim();
    const bridgeUrl = (config.bridgeUrl || '').trim();

    if (bridgeUrl) {
      const cleanUrl = bridgeUrl.replace(/\/+$/, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(`${cleanUrl}/fiscal-command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            port,
            baudRate: config.baudRate || 9600,
            command,
            rawBase64: frame.toString('base64'),
            readResponse,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json().catch(() => ({}));
        return {
          ok: true,
          rawResponse: json?.rawResponse || json?.data || '',
          message: `Comando ${command} enviado al puente fiscal.`,
        };
      } catch (err: any) {
        clearTimeout(timer);
        return { ok: false, message: `Error puente fiscal (${command}): ${err?.message || 'Error'}` };
      }
    }

    if (config.connection === 'TCP_IP' && port) {
      const [host, rawPort] = port.split(':');
      const tcpPort = Number(rawPort || 9100);
      return await new Promise((resolve) => {
        const chunks: Buffer[] = [];
        const socket = net.createConnection({ host, port: tcpPort, timeout: 4000 });
        socket.on('connect', () => {
          socket.write(frame, () => {
            if (!readResponse) {
              socket.end();
              resolve({ ok: true, message: `Comando ${command} enviado a ${host}:${tcpPort}.` });
            } else {
              setTimeout(() => {
                socket.end();
                resolve({
                  ok: true,
                  rawResponse: Buffer.concat(chunks).toString('ascii'),
                  message: `Comando ${command} ejecutado en ${host}:${tcpPort}.`,
                });
              }, 800);
            }
          });
        });
        socket.on('data', (chunk) => chunks.push(chunk));
        socket.on('timeout', () => {
          socket.destroy();
          resolve({ ok: false, message: `Timeout TCP en ${host}:${tcpPort}` });
        });
        socket.on('error', (err) => {
          socket.destroy();
          resolve({ ok: false, message: `Error TCP en ${host}:${tcpPort}: ${err.message}` });
        });
      });
    }

    if ((config.connection === 'SERIAL_COM' || config.connection === 'USB_VIRTUAL_COM') && port) {
      const execFileAsync = promisify(execFile);
      const baud = Number(config.baudRate || 9600);
      const b64 = frame.toString('base64');
      if (process.platform === 'win32') {
        const safePort = port.replace(/[^a-zA-Z0-9_.-]/g, '');
        const psScript = `
          $sp = New-Object System.IO.Ports.SerialPort '${safePort}', ${baud}, 'None', 8, 'One';
          $sp.WriteTimeout = 4000;
          $sp.ReadTimeout = 1500;
          $sp.Open();
          try {
            $bytes = [Convert]::FromBase64String('${b64}');
            $sp.Write($bytes, 0, $bytes.Length);
            ${readResponse ? "Start-Sleep -Milliseconds 600; try { Write-Output $sp.ReadExisting() } catch {}" : ""}
          } finally {
            $sp.Close();
          }
        `;
        try {
          const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', psScript], { timeout: 8000 });
          return {
            ok: true,
            rawResponse: stdout?.trim() || '',
            message: `Comando ${command} enviado a ${safePort}.`,
          };
        } catch (err: any) {
          return { ok: false, message: `Error COM (${safePort}): ${err?.message || 'Error'}` };
        }
      }
    }

    if (config.connection === 'WINDOWS_SPOOLER' && port) {
      const execFileAsync = promisify(execFile);
      const safeName = port.replace(/'/g, "''");
      const b64Text = Buffer.from(command + '\r\n', 'utf8').toString('base64');
      try {
        await execFileAsync(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `$txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Text}')); $txt | Out-Printer -Name '${safeName}';`,
          ],
          { timeout: 6000 }
        );
        return { ok: true, message: `Comando ${command} enviado a cola Windows (${port}).` };
      } catch (err: any) {
        return { ok: false, message: `Error Spooler (${port}): ${err?.message || 'Error'}` };
      }
    }

    return { ok: false, message: 'No hay puerto o puente fiscal configurado en la caja.' };
  }

  /**
   * Envía tramas TFHKA ya construidas al puente fiscal, TCP/IP, COM o cola Windows
   */
  private static async dispatchFiscalFrames(
    config: {
      brand?: string;
      connection: string;
      port?: string | null;
      baudRate?: number;
      bridgeUrl?: string | null;
    },
    commands: string[],
    frames: Buffer[],
    extraPayload?: Record<string, any>
  ): Promise<string> {
    const port = (config.port || '').trim();
    const bridgeUrl = (config.bridgeUrl || '').trim();
    const rawBuffer = Buffer.concat(frames);

    if (bridgeUrl) {
      const cleanUrl = bridgeUrl.replace(/\/+$/, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${cleanUrl}/print-invoice`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brand: config.brand || 'BIXOLON_HKA',
            port,
            baudRate: config.baudRate || 9600,
            commands,
            rawBase64: rawBuffer.toString('base64'),
            ...(extraPayload || {}),
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`El puente fiscal respondió HTTP ${res.status}: ${text || 'Error'}`);
        }
        return `puente fiscal (${cleanUrl})`;
      } catch (err: any) {
        clearTimeout(timer);
        throw new Error(`No se pudo enviar al puente fiscal (${cleanUrl}): ${err?.message || 'Error'}`);
      }
    }

    if (config.connection === 'TCP_IP') {
      if (!port) throw new Error('No hay dirección IP:Puerto configurada para la impresora fiscal.');
      const [host, rawPort] = port.split(':');
      const tcpPort = Number(rawPort || 9100);
      await new Promise<void>((resolve, reject) => {
        const socket = net.createConnection({ host, port: tcpPort, timeout: 5000 });
        socket.on('connect', () => {
          socket.write(rawBuffer, (err) => {
            socket.end();
            if (err) reject(err);
            else resolve();
          });
        });
        socket.on('timeout', () => {
          socket.destroy();
          reject(new Error(`Tiempo agotado al enviar a ${host}:${tcpPort}`));
        });
        socket.on('error', (err) => {
          socket.destroy();
          reject(err);
        });
      });
      return `TCP/IP (${host}:${tcpPort})`;
    }

    if (config.connection === 'SERIAL_COM' || config.connection === 'USB_VIRTUAL_COM') {
      if (!port) throw new Error('No hay puerto COM configurado para la impresora fiscal.');
      const execFileAsync = promisify(execFile);
      const baud = Number(config.baudRate || 9600);
      const b64 = rawBuffer.toString('base64');

      if (process.platform === 'win32') {
        const safePort = port.replace(/[^a-zA-Z0-9_.-]/g, '');
        const psScript = `
          $sp = New-Object System.IO.Ports.SerialPort '${safePort}', ${baud}, 'None', 8, 'One';
          $sp.WriteTimeout = 10000;
          $sp.Open();
          try {
            $bytes = [Convert]::FromBase64String('${b64}');
            $sp.Write($bytes, 0, $bytes.Length);
          } finally {
            $sp.Close();
          }
        `;
        try {
          await execFileAsync('powershell', ['-NoProfile', '-Command', psScript], { timeout: 15000 });
        } catch (psErr: any) {
          throw new Error(this.formatFiscalTransportError(psErr, safePort, null, baud));
        }
        return `${safePort} (${baud} bps)`;
      } else {
        fs.writeFileSync(port, rawBuffer);
        return port;
      }
    }

    if (config.connection === 'WINDOWS_SPOOLER') {
      if (!port) throw new Error('No hay nombre de impresora Windows configurado.');
      const execFileAsync = promisify(execFile);
      const safeName = port.replace(/'/g, "''");
      const textPayload = commands.join('\r\n');
      const b64Text = Buffer.from(textPayload, 'utf8').toString('base64');
      const psScript = `
        $txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Text}'));
        $txt | Out-Printer -Name '${safeName}';
      `;
      await execFileAsync('powershell', ['-NoProfile', '-Command', psScript], { timeout: 8000 });
      return `cola de Windows (${port})`;
    }

    throw new Error('Modo de conexión fiscal no soportado desde el servidor.');
  }

  private static formatFiscalTransportError(
    err: any,
    port?: string | null,
    bridgeUrl?: string | null,
    baudRate?: number
  ): string {
    const rawErr = String(err?.stderr || err?.message || 'Error de impresión');
    if (/UnauthorizedAccessException|denegado el acceso al puerto|Access to the port/i.test(rawErr)) {
      return `Puerto ${port || 'COM'} ocupado por otra aplicación o sin permisos de acceso.`;
    }
    if (/super.*tiempo de espera|timed out|TimeoutException/i.test(rawErr)) {
      return `Tiempo de espera agotado al escribir en ${port || bridgeUrl || 'la impresora'}${baudRate ? ` (${baudRate} bps)` : ''}. Verifique que la impresora fiscal esté lista, con papel y sin atascos.`;
    }
    if (/ECONNREFUSED|ETIMEDOUT|Tiempo agotado/i.test(rawErr)) {
      return `Sin comunicación con la impresora fiscal en ${port || bridgeUrl || 'red'}.`;
    }
    if (/does not exist|no se encontr|ENOENT/i.test(rawErr)) {
      return `Puerto ${port || ''} no encontrado o impresora desconectada del equipo.`;
    }
    // Evitar exponer el comando PowerShell/Base64 completo al usuario
    if (/FromBase64String|powershell/i.test(rawErr)) {
      return `Error de comunicación con el puerto ${port || 'COM'}${baudRate ? ` (${baudRate} bps)` : ''}.`;
    }
    return rawErr;
  }

  /**
   * Envía una factura POS directamente a la impresora fiscal o emulador fiscal conectado
   */
  static async printToFiscalPrinter(
    _companyId: string,
    input: {
      invoiceId?: string | null;
      brand?: string;
      connection: string;
      port?: string | null;
      baudRate?: number;
      bridgeUrl?: string | null;
      invoice: {
        invoiceId?: string | null;
        invoiceNumber: string;
        customerRif?: string;
        customerName?: string;
        customerAddress?: string;
        exchangeRate?: number;
        items: Array<{
          name: string;
          quantity: number;
          unitPrice: number;
          taxRate: number;
          discountPercent?: number;
          addons?: Array<{
            addonId?: string;
            name: string;
            priceUsd?: number;
            quantity?: number;
          }>;
          comment?: string | null;
        }>;
        igtfAmount?: number;
        totalVES: number;
        fulfillmentType?: 'IN_STORE' | 'PICKUP' | 'DELIVERY';
        deliveryAddress?: string | null;
        deliveryPhone?: string | null;
        deliveryDriverName?: string | null;
        deliveryNotes?: string | null;
        deliveryFeeMode?: 'NONE' | 'INCLUDED_IN_INVOICE' | 'PAY_ON_DELIVERY';
        deliveryFeeUsd?: number;
      };
    }
  ): Promise<{
    printed: boolean;
    nonFiscalPrinted: boolean;
    nonFiscalDocumentType: 'DELIVERY' | 'PICKUP' | null;
    nonFiscalError: string | null;
    documentsPrinted: string[];
    message: string;
    commandsSent: number;
  }> {
    await this.ensureFiscalInvoiceColumns();
    const invoiceId = input.invoiceId || input.invoice?.invoiceId || null;
    const markPrinted = async () => {
      if (!invoiceId) return;
      await query(
        `UPDATE sales_invoices
         SET fiscal_printed = 1,
             fiscal_printed_at = NOW(),
             fiscal_print_attempts = COALESCE(fiscal_print_attempts, 0) + 1,
             fiscal_print_error = NULL
         WHERE id = ?`,
        [invoiceId]
      ).catch(() => {});
    };
    const markFailed = async (errMsg: string) => {
      if (!invoiceId) return;
      await query(
        `UPDATE sales_invoices
         SET fiscal_print_attempts = COALESCE(fiscal_print_attempts, 0) + 1,
             fiscal_print_error = ?
         WHERE id = ?`,
        [String(errMsg || 'Error de impresión').slice(0, 250), invoiceId]
      ).catch(() => {});
    };

    const port = (input.port || '').trim();
    const bridgeUrl = (input.bridgeUrl || '').trim();
    const { commands, frames } = this.buildTfhkaFrames(input.invoice);

    try {
      const targetDesc = await this.dispatchFiscalFrames(
        {
          brand: input.brand,
          connection: input.connection,
          port,
          baudRate: input.baudRate,
          bridgeUrl,
        },
        commands,
        frames,
        {
          documentType: 'FISCAL_INVOICE',
          invoice: input.invoice,
        }
      );
      await markPrinted();

      const documentsPrinted = [`Factura Fiscal (${input.invoice.invoiceNumber})`];
      let nonFiscalPrinted = false;
      const fulfillmentType = input.invoice.fulfillmentType || 'IN_STORE';
      const nonFiscalDocumentType: 'DELIVERY' | 'PICKUP' | null =
        fulfillmentType === 'DELIVERY' || fulfillmentType === 'PICKUP'
          ? fulfillmentType
          : null;
      let totalCommandsSent = commands.length;
      let nonFiscalError: string | null = null;

      if (nonFiscalDocumentType) {
        const nonFiscalLines = this.buildFulfillmentNonFiscalLines(input.invoice);
        const nonFiscal = this.buildTfhkaNonFiscalFrames(nonFiscalLines);
        const nonFiscalLabel =
          nonFiscalDocumentType === 'DELIVERY'
            ? 'Documento No Fiscal (Comprobante de Delivery)'
            : 'Documento No Fiscal (Comprobante de Pickup)';
        try {
          // Pausa prudencial para permitir que la impresora cierre y corte la factura fiscal antes del documento no fiscal
          await new Promise((r) => setTimeout(r, 1200));
          await this.dispatchFiscalFrames(
            {
              brand: input.brand,
              connection: input.connection,
              port,
              baudRate: input.baudRate,
              bridgeUrl,
            },
            nonFiscal.commands,
            nonFiscal.frames,
            {
              documentType: `NON_FISCAL_${nonFiscalDocumentType}`,
              invoiceNumber: input.invoice.invoiceNumber,
            }
          );
          nonFiscalPrinted = true;
          totalCommandsSent += nonFiscal.commands.length;
          documentsPrinted.push(nonFiscalLabel);
        } catch (nfErr: any) {
          nonFiscalError = `No se pudo imprimir ${nonFiscalLabel}: ${this.formatFiscalTransportError(nfErr, port, bridgeUrl, input.baudRate)}`;
        }
      }

      return {
        printed: true,
        nonFiscalPrinted,
        nonFiscalDocumentType,
        nonFiscalError,
        documentsPrinted,
        message: `Impreso en ${targetDesc}: ${documentsPrinted.join(' + ')}.`,
        commandsSent: totalCommandsSent,
      };
    } catch (err: any) {
      let reason = this.formatFiscalTransportError(err, port, bridgeUrl, input.baudRate);

      // Intentar consultar estado de la impresora fiscal (S1) para diagnosticar motivo exacto
      if (
        (port || bridgeUrl) &&
        !/ocupado|UnauthorizedAccessException|no encontrado/i.test(reason)
      ) {
        try {
          const statusRes = await this.sendRawFiscalCommand(
            {
              connection: input.connection,
              port,
              baudRate: input.baudRate,
              bridgeUrl,
            },
            'S1',
            true
          );
          if (statusRes.ok && statusRes.rawResponse) {
            const cleanStatus = statusRes.rawResponse.replace(/[\x02\x03\x06]/g, '').trim();
            if (statusRes.rawResponse.includes('\x15') || /NAK/i.test(cleanStatus)) {
              reason = `Impresora fiscal rechazó la trama (NAK) — Verifique papel, tapa abierta o estado fiscal`;
            } else if (cleanStatus) {
              reason = `${reason} | Status Fiscal (S1): ${cleanStatus.slice(0, 90)}`;
            }
          }
        } catch {
          // Mantener motivo diagnosticado
        }
      }

      await markFailed(reason);
      throw new Error(reason);
    }
  }

  /**
   * Consulta el estado en vivo de la impresora fiscal configurada en la caja (comando S1 + conectividad)
   */
  static async getFiscalPrinterStatus(
    companyId: string,
    input: {
      cashRegisterId?: string | null;
      brand?: string | null;
      connection?: string | null;
      port?: string | null;
      baudRate?: number | null;
      bridgeUrl?: string | null;
    }
  ): Promise<{
    online: boolean;
    statusLabel: string;
    message: string;
    brand: string;
    connection: string;
    port: string | null;
    baudRate: number;
    serial: string | null;
    rawStatus: string | null;
    checkedAt: string;
  }> {
    await this.ensureCashRegisterColumns();

    let brand = input.brand || 'BIXOLON_HKA';
    let connection = input.connection || 'SERIAL_COM';
    let port = input.port || null;
    let baudRate = Number(input.baudRate || 9600);
    let bridgeUrl = input.bridgeUrl || null;
    let serial: string | null = null;

    if (input.cashRegisterId) {
      const rows = await query<any>(
        `SELECT cr.fiscal_printer_serial, cr.fiscal_printer_brand, cr.fiscal_printer_connection,
                cr.fiscal_printer_port, cr.fiscal_printer_baud_rate, cr.fiscal_printer_bridge_url,
                cr.invoice_mode
         FROM cash_registers cr
         INNER JOIN branches b ON cr.branch_id = b.id
         WHERE cr.id = ? AND b.company_id = ?
         LIMIT 1`,
        [input.cashRegisterId, companyId]
      );
      if (rows.length > 0) {
        const r = rows[0];
        if (r.invoice_mode !== 'fiscal_printer' && !r.fiscal_printer_serial) {
          throw new Error('La caja seleccionada no está configurada para operar con impresora fiscal.');
        }
        brand = r.fiscal_printer_brand || brand;
        connection = r.fiscal_printer_connection || connection;
        port = r.fiscal_printer_port || port;
        baudRate = Number(r.fiscal_printer_baud_rate || baudRate);
        bridgeUrl = r.fiscal_printer_bridge_url || bridgeUrl;
        serial = r.fiscal_printer_serial || null;
      }
    }

    if (!port && !bridgeUrl && connection !== 'WEB_SERIAL') {
      return {
        online: false,
        statusLabel: 'SIN PUERTO CONFIGURADO',
        message: 'La caja es fiscal pero aún no tiene puerto COM, IP o puente fiscal configurado.',
        brand,
        connection,
        port,
        baudRate,
        serial,
        rawStatus: null,
        checkedAt: new Date().toISOString(),
      };
    }

    if (connection === 'WEB_SERIAL' && !bridgeUrl) {
      return {
        online: true,
        statusLabel: 'WEB SERIAL (NAVEGADOR)',
        message: 'La impresora se conecta directamente desde Chrome/Edge mediante Web Serial API.',
        brand,
        connection,
        port,
        baudRate,
        serial,
        rawStatus: null,
        checkedAt: new Date().toISOString(),
      };
    }

    // 1. Consultar comando de estado fiscal S1
    const s1Res = await this.sendRawFiscalCommand(
      { connection, port, baudRate, bridgeUrl },
      'S1',
      true
    );

    if (s1Res.ok) {
      const cleanRaw = (s1Res.rawResponse || '').replace(/[\x02\x03\x06]/g, '').trim();
      const hasNak = (s1Res.rawResponse || '').includes('\x15') || /\bNAK\b/i.test(cleanRaw);
      if (hasNak) {
        return {
          online: false,
          statusLabel: 'ALERTA / RECHAZO (NAK)',
          message: 'La impresora respondió NAK al consultar estado (S1). Verifique papel, tapa o memoria fiscal.',
          brand,
          connection,
          port,
          baudRate,
          serial,
          rawStatus: cleanRaw || 'NAK',
          checkedAt: new Date().toISOString(),
        };
      }
      return {
        online: true,
        statusLabel: 'CONECTADA / LISTA',
        message: cleanRaw
          ? `Impresora fiscal en línea en ${port || bridgeUrl}. Respuesta S1 recibida.`
          : `Puerto ${port || bridgeUrl} accesible y comando de estado (S1) enviado correctamente.`,
        brand,
        connection,
        port,
        baudRate,
        serial,
        rawStatus: cleanRaw || null,
        checkedAt: new Date().toISOString(),
      };
    }

    // 2. Diagnóstico legible si S1 falló
    let friendlyMsg = s1Res.message;
    if (/ocupado|UnauthorizedAccessException|denegado/i.test(friendlyMsg)) {
      friendlyMsg = `Puerto ${port} ocupado por otra aplicación (cierre el programa que bloquea el puerto o use un par virtual COM↔COM).`;
    } else if (/Timeout|ECONNREFUSED/i.test(friendlyMsg)) {
      friendlyMsg = `No hay respuesta de la impresora fiscal en ${port || bridgeUrl}.`;
    }

    return {
      online: false,
      statusLabel: 'SIN COMUNICACIÓN',
      message: friendlyMsg,
      brand,
      connection,
      port,
      baudRate,
      serial,
      rawStatus: s1Res.rawResponse || null,
      checkedAt: new Date().toISOString(),
    };
  }

  /**
   * Lista las facturas POS con su estado de impresión fiscal (Impresa / No Impresa / Anulada)
   */
  static async getPosInvoices(
    companyId: string,
    filters: {
      branchId?: string;
      shiftId?: string;
      fiscalPrinted?: string;
      status?: string;
      search?: string;
      limit?: number;
    }
  ) {
    await this.ensureFiscalInvoiceColumns();
    await this.ensureCashRegisterColumns();

    let where = 'WHERE b.company_id = ?';
    const params: any[] = [companyId];

    if (filters.branchId) {
      where += ' AND si.branch_id = ?';
      params.push(filters.branchId);
    }
    if (filters.shiftId) {
      where += ' AND si.shift_id = ?';
      params.push(filters.shiftId);
    }
    if (filters.fiscalPrinted === '1' || filters.fiscalPrinted === 'true') {
      where += ' AND COALESCE(si.fiscal_printed, 0) = 1';
    } else if (filters.fiscalPrinted === '0' || filters.fiscalPrinted === 'false') {
      where += ' AND COALESCE(si.fiscal_printed, 0) = 0';
    }
    if (filters.status) {
      where += ' AND si.status = ?';
      params.push(filters.status);
    }
    if (filters.search?.trim()) {
      const like = `%${filters.search.trim()}%`;
      where += ' AND (si.invoice_number LIKE ? OR c.name LIKE ? OR c.doc_number LIKE ?)';
      params.push(like, like, like);
    }

    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const rows = await query<any>(
      `SELECT si.id, si.invoice_number, si.control_number, si.invoice_mode, si.status,
              si.currency, si.exchange_rate, si.total_amount, si.igtf_amount, si.created_at,
              COALESCE(si.fiscal_printed, 0) as fiscal_printed,
              si.fiscal_printed_at,
              COALESCE(si.fiscal_print_attempts, 0) as fiscal_print_attempts,
              si.fiscal_print_error,
              c.name as customer_name, c.doc_type as customer_doc_type, c.doc_number as customer_doc_number,
              u.full_name as cashier_name,
              cr.code as cash_register_code, cr.name as cash_register_name,
              cr.fiscal_printer_brand, cr.fiscal_printer_connection, cr.fiscal_printer_port,
              cr.fiscal_printer_baud_rate, cr.fiscal_printer_bridge_url
       FROM sales_invoices si
       INNER JOIN branches b ON si.branch_id = b.id
       LEFT JOIN customers c ON si.customer_id = c.id
       LEFT JOIN users u ON si.user_id = u.id
       LEFT JOIN cash_shifts cs ON si.shift_id = cs.id
       LEFT JOIN cash_registers cr ON cs.cash_register_id = cr.id
       ${where}
       ORDER BY si.created_at DESC
       LIMIT ?`,
      [...params, limit]
    );

    return rows.map((r) => ({
      id: r.id,
      invoiceNumber: r.invoice_number,
      controlNumber: r.control_number,
      invoiceMode: r.invoice_mode,
      status: r.status,
      currency: r.currency,
      exchangeRate: Number(r.exchange_rate || 1),
      totalAmount: Number(r.total_amount || 0),
      igtfAmount: Number(r.igtf_amount || 0),
      fiscalPrinted: Boolean(r.fiscal_printed),
      fiscalPrintedAt: r.fiscal_printed_at ? new Date(r.fiscal_printed_at).toISOString() : null,
      fiscalPrintAttempts: Number(r.fiscal_print_attempts || 0),
      fiscalPrintError: r.fiscal_print_error || null,
      customerName: r.customer_name || 'CONSUMIDOR FINAL',
      customerDoc: r.customer_doc_number
        ? `${r.customer_doc_type || 'V'}-${r.customer_doc_number}`
        : 'V-00000000',
      cashierName: r.cashier_name || 'Cajero',
      cashRegisterCode: r.cash_register_code || null,
      cashRegisterName: r.cash_register_name || null,
      fiscalPrinterBrand: r.fiscal_printer_brand || 'BIXOLON_HKA',
      fiscalPrinterConnection: r.fiscal_printer_connection || 'SERIAL_COM',
      fiscalPrinterPort: r.fiscal_printer_port || null,
      fiscalPrinterBaudRate: Number(r.fiscal_printer_baud_rate || 9600),
      fiscalPrinterBridgeUrl: r.fiscal_printer_bridge_url || null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  }

  /**
   * Reimprime una factura fiscal que no haya sido impresa aún
   */
  static async reprintFiscalInvoice(companyId: string, invoiceId: string) {
    await this.ensureFiscalInvoiceColumns();
    await this.ensureCashRegisterColumns();

    const rows = await query<any>(
      `SELECT si.*, c.name as customer_name, c.doc_type, c.doc_number, c.address as customer_address,
              cr.fiscal_printer_brand, cr.fiscal_printer_connection, cr.fiscal_printer_port,
              cr.fiscal_printer_baud_rate, cr.fiscal_printer_bridge_url
       FROM sales_invoices si
       INNER JOIN branches b ON si.branch_id = b.id
       LEFT JOIN customers c ON si.customer_id = c.id
       LEFT JOIN cash_shifts cs ON si.shift_id = cs.id
       LEFT JOIN cash_registers cr ON cs.cash_register_id = cr.id
       WHERE si.id = ? AND b.company_id = ?
       LIMIT 1`,
      [invoiceId, companyId]
    );

    if (rows.length === 0) {
      throw new Error('Factura no encontrada');
    }

    const inv = rows[0];
    if (inv.status === 'ANNULLED') {
      throw new Error('No se puede reimprimir una factura anulada');
    }
    if (Number(inv.fiscal_printed || 0) === 1) {
      throw new Error('Esta factura ya fue impresa fiscalmente (para copias adicionales utilice reimpresión no fiscal).');
    }

    const items = await query<any>(
      `SELECT COALESCE(p.name, 'Producto') AS product_name,
              sii.quantity, sii.unit_price, sii.tax_rate, sii.discount_percent, sii.addons_json
       FROM sales_invoice_items sii
       LEFT JOIN products p ON sii.product_id = p.id
       WHERE sii.invoice_id = ?`,
      [invoiceId]
    );

    const rate = Number(inv.exchange_rate || 1);
    const totalVES =
      inv.currency === 'VES'
        ? Number(inv.total_amount || 0)
        : Math.round(Number(inv.total_amount || 0) * rate * 100) / 100;

    return await this.printToFiscalPrinter(companyId, {
      invoiceId,
      brand: inv.fiscal_printer_brand || 'BIXOLON_HKA',
      connection: inv.fiscal_printer_connection || 'SERIAL_COM',
      port: inv.fiscal_printer_port || null,
      baudRate: Number(inv.fiscal_printer_baud_rate || 9600),
      bridgeUrl: inv.fiscal_printer_bridge_url || null,
      invoice: {
        invoiceId,
        invoiceNumber: inv.invoice_number,
        customerRif: inv.doc_number ? `${inv.doc_type || 'V'}-${inv.doc_number}` : 'V-00000000',
        customerName: inv.customer_name || 'CONSUMIDOR FINAL',
        customerAddress: inv.customer_address || 'Venezuela',
        exchangeRate: rate,
        items: items.map((it) => {
          let parsedAddons: any[] = [];
          if (Array.isArray(it.addons_json)) {
            parsedAddons = it.addons_json;
          } else if (typeof it.addons_json === 'string' && it.addons_json.trim()) {
            try {
              const parsed = JSON.parse(it.addons_json);
              if (Array.isArray(parsed)) parsedAddons = parsed;
            } catch {
              parsedAddons = [];
            }
          }
          return {
            name: it.product_name || 'Producto',
            quantity: Number(it.quantity || 1),
            unitPrice: Number(it.unit_price || 0),
            taxRate: Number(it.tax_rate || 0),
            discountPercent: Number(it.discount_percent || 0),
            addons: parsedAddons,
          };
        }),
        igtfAmount: Number(inv.igtf_amount || 0),
        totalVES,
        fulfillmentType: (inv.fulfillment_type as 'IN_STORE' | 'PICKUP' | 'DELIVERY') || 'IN_STORE',
        deliveryAddress: inv.delivery_address || null,
        deliveryPhone: inv.delivery_phone || null,
        deliveryDriverName: inv.delivery_driver_name || null,
        deliveryNotes: inv.delivery_notes || null,
        deliveryFeeMode: (inv.delivery_fee_mode as 'NONE' | 'INCLUDED_IN_INVOICE' | 'PAY_ON_DELIVERY') || 'NONE',
        deliveryFeeUsd: Number(inv.delivery_fee_usd || 0),
      },
    });
  }

  /**
   * Reimprime únicamente el Documento No Fiscal (Comprobante de Delivery o Pickup)
   * sin volver a tocar la factura fiscal ya emitida.
   */
  static async reprintFulfillmentNonFiscal(companyId: string, invoiceId: string) {
    await this.ensureFiscalInvoiceColumns();
    await this.ensureCashRegisterColumns();

    const rows = await query<any>(
      `SELECT si.*, c.name as customer_name, c.doc_type, c.doc_number,
              cr.fiscal_printer_brand, cr.fiscal_printer_connection, cr.fiscal_printer_port,
              cr.fiscal_printer_baud_rate, cr.fiscal_printer_bridge_url
       FROM sales_invoices si
       INNER JOIN branches b ON si.branch_id = b.id
       LEFT JOIN customers c ON si.customer_id = c.id
       LEFT JOIN cash_shifts cs ON si.shift_id = cs.id
       LEFT JOIN cash_registers cr ON cs.cash_register_id = cr.id
       WHERE si.id = ? AND b.company_id = ?
       LIMIT 1`,
      [invoiceId, companyId]
    );

    if (rows.length === 0) {
      throw new Error('Factura no encontrada');
    }

    const inv = rows[0];
    const fulfillmentType = (inv.fulfillment_type as 'IN_STORE' | 'PICKUP' | 'DELIVERY') || 'IN_STORE';
    if (fulfillmentType !== 'DELIVERY' && fulfillmentType !== 'PICKUP') {
      throw new Error('Esta factura no tiene información de Delivery o Pickup asociada.');
    }

    const lines = this.buildFulfillmentNonFiscalLines({
      invoiceNumber: inv.invoice_number,
      customerRif: inv.doc_number ? `${inv.doc_type || 'V'}-${inv.doc_number}` : 'V-00000000',
      customerName: inv.customer_name || 'CONSUMIDOR FINAL',
      exchangeRate: Number(inv.exchange_rate || 1),
      fulfillmentType,
      deliveryAddress: inv.delivery_address || null,
      deliveryPhone: inv.delivery_phone || null,
      deliveryDriverName: inv.delivery_driver_name || null,
      deliveryNotes: inv.delivery_notes || null,
      deliveryFeeMode: (inv.delivery_fee_mode as 'NONE' | 'INCLUDED_IN_INVOICE' | 'PAY_ON_DELIVERY') || 'NONE',
      deliveryFeeUsd: Number(inv.delivery_fee_usd || 0),
    });

    const nonFiscal = this.buildTfhkaNonFiscalFrames(lines);
    const targetDesc = await this.dispatchFiscalFrames(
      {
        brand: inv.fiscal_printer_brand || 'BIXOLON_HKA',
        connection: inv.fiscal_printer_connection || 'SERIAL_COM',
        port: inv.fiscal_printer_port || null,
        baudRate: Number(inv.fiscal_printer_baud_rate || 9600),
        bridgeUrl: inv.fiscal_printer_bridge_url || null,
      },
      nonFiscal.commands,
      nonFiscal.frames,
      {
        documentType: `NON_FISCAL_${fulfillmentType}`,
        invoiceNumber: inv.invoice_number,
      }
    );

    const docLabel =
      fulfillmentType === 'DELIVERY'
        ? 'Documento No Fiscal (Comprobante de Delivery)'
        : 'Documento No Fiscal (Comprobante de Pickup)';

    return {
      printed: true,
      documentType: fulfillmentType,
      commandsSent: nonFiscal.commands.length,
      message: `Impreso en ${targetDesc}: ${docLabel} de ${inv.invoice_number}.`,
    };
  }

  /**
   * Anula una factura fiscal que NO fue impresa, exigiendo autorización de supervisor y revirtiendo stock
   */
  static async annulUnprintedFiscalInvoice(
    companyId: string,
    currentUserId: string,
    input: {
      invoiceId: string;
      reason: string;
      usernameOrEmail?: string;
      password?: string;
      selfAuthorize?: boolean;
    }
  ) {
    await this.ensureFiscalInvoiceColumns();

    if (!input.reason || !input.reason.trim()) {
      throw new Error('Debe indicar el motivo de anulación');
    }

    const authResult = await this.authorizeSupervisor(companyId, currentUserId, {
      usernameOrEmail: input.usernameOrEmail,
      password: input.password,
      reason: input.reason.trim(),
      selfAuthorize: input.selfAuthorize,
    });

    return await withTransaction(async (conn) => {
      const [invRows]: any = await conn.query(
        `SELECT si.*
         FROM sales_invoices si
         INNER JOIN branches b ON si.branch_id = b.id
         WHERE si.id = ? AND b.company_id = ?
         FOR UPDATE`,
        [input.invoiceId, companyId]
      );

      if (!invRows || invRows.length === 0) {
        throw new Error('Factura no encontrada');
      }

      const inv = invRows[0];
      if (inv.status === 'ANNULLED') {
        throw new Error('La factura ya se encuentra anulada');
      }
      if (Number(inv.fiscal_printed || 0) === 1) {
        throw new Error('La factura ya fue impresa fiscalmente; debe emitir una Nota de Crédito fiscal.');
      }

      await conn.query(
        `UPDATE sales_invoices
         SET status = 'ANNULLED',
             fiscal_print_error = ?
         WHERE id = ?`,
        [
          `Anulada sin impresión fiscal por ${authResult.approvedByUserName}: ${input.reason.trim()}`.slice(0, 250),
          input.invoiceId,
        ]
      );

      // Revertir stock de los renglones que controlan inventario
      const [itemRows]: any = await conn.query(
        `SELECT sii.product_id, sii.quantity, p.tracks_inventory, p.cost_price
         FROM sales_invoice_items sii
         INNER JOIN products p ON sii.product_id = p.id
         WHERE sii.invoice_id = ?`,
        [input.invoiceId]
      );

      if (inv.warehouse_id && Array.isArray(itemRows)) {
        for (const item of itemRows) {
          if (!item.tracks_inventory) continue;
          const qty = Number(item.quantity || 0);
          if (qty <= 0) continue;

          const [stockRows]: any = await conn.query(
            `SELECT current_stock FROM product_stocks
             WHERE product_id = ? AND warehouse_id = ?
             FOR UPDATE`,
            [item.product_id, inv.warehouse_id]
          );
          const prevStock = Number(stockRows?.[0]?.current_stock || 0);
          const newStock = prevStock + qty;

          await conn.query(
            `UPDATE product_stocks
             SET current_stock = ?
             WHERE product_id = ? AND warehouse_id = ?`,
            [newStock, item.product_id, inv.warehouse_id]
          );

          await conn.query(
            `INSERT INTO inventory_movements (
               id, branch_id, warehouse_id, product_id, user_id,
               movement_type, quantity, unit_cost, total_cost,
               previous_stock, new_stock, reference_document, reason
             ) VALUES (?, ?, ?, ?, ?, 'IN', ?, ?, ?, ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              inv.branch_id,
              inv.warehouse_id,
              item.product_id,
              authResult.approvedByUserId || currentUserId,
              qty,
              Number(item.cost_price || 0),
              Number(item.cost_price || 0) * qty,
              prevStock,
              newStock,
              inv.invoice_number,
              `Anulación factura fiscal no impresa (${input.reason.trim()})`,
            ]
          );
        }
      }

      await conn.query(
        `UPDATE receivables SET status = 'ANNULLED' WHERE invoice_id = ?`,
        [input.invoiceId]
      ).catch(() => {});

      let accountingReversal = { reversedEntryIds: [] as string[], annulledDraftIds: [] as string[] };
      try {
        accountingReversal = await AccountingAutoPostingService.reverseEntriesForOrigin(
          conn,
          companyId,
          input.invoiceId,
          authResult.approvedByUserId || currentUserId,
          `Anulación factura fiscal no impresa ${inv.invoice_number}: ${input.reason.trim()}`
        );
      } catch (accErr: any) {
        console.warn('[annulUnprintedFiscalInvoice] Error al revertir contabilidad:', accErr?.message);
      }

      try {
        const { AuditService } = await import('../audit/audit.service');
        await AuditService.recordEvent(companyId, {
          branchId: inv.branch_id,
          userId: authResult.approvedByUserId || currentUserId,
          module: 'pos',
          action: 'annul_unprinted_fiscal_invoice',
          entity: 'sales_invoices',
          entityId: input.invoiceId,
          beforeJson: { status: inv.status, fiscalPrinted: false, invoiceNumber: inv.invoice_number },
          afterJson: {
            status: 'ANNULLED',
            approvedBy: authResult.approvedByUserName,
            reason: input.reason.trim(),
          },
        });
      } catch {
        // Ignorar si auditoría no está activa
      }

      return {
        success: true,
        invoiceId: input.invoiceId,
        invoiceNumber: inv.invoice_number,
        approvedBy: authResult.approvedByUserName,
      };
    });
  }

  /**
   * Elimina una caja registradora: físicamente si no tiene historial, o lógicamente si posee turnos/reportes
   */
  static async deleteCashRegister(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT cr.* FROM cash_registers cr
       INNER JOIN branches b ON cr.branch_id = b.id
       WHERE cr.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) {
      throw new Error('Caja registradora no encontrada');
    }

    const openShifts = await query<any>(
      `SELECT id FROM cash_shifts WHERE cash_register_id = ? AND status = 'OPEN'`,
      [id]
    );
    if (openShifts.length > 0) {
      throw new Error('No se puede eliminar ni desactivar la caja porque posee un turno actualmente abierto');
    }

    const [shifts] = await query<any>(
      `SELECT COUNT(*) as cnt FROM cash_shifts WHERE cash_register_id = ?`,
      [id]
    );
    const [reports] = await query<any>(
      `SELECT COUNT(*) as cnt FROM fiscal_reports WHERE cash_register_id = ?`,
      [id]
    );

    const hasHistory = (shifts?.cnt || 0) > 0 || (reports?.cnt || 0) > 0;

    if (hasHistory) {
      await query(`UPDATE cash_registers SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'La caja registradora posee turnos o reportes fiscales históricos. Ha sido desactivada lógicamente para preservar los registros de auditoría fiscal.',
      };
    } else {
      await query(`DELETE FROM cash_registers WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Caja registradora eliminada permanentemente del sistema.',
      };
    }
  }

  /**
   * Obtiene el turno de caja actualmente abierto para el usuario o sucursal
   */
  static async getCurrentShift(companyId: string, userId: string, branchId: string) {
    await this.ensureCashRegisterColumns();
    const rows = await query<any>(
      `SELECT cs.*, cr.code as cash_register_code, cr.name as cash_register_name,
              cr.fiscal_printer_serial, cr.fiscal_printer_brand, cr.fiscal_printer_model,
              cr.fiscal_printer_connection, cr.fiscal_printer_port, cr.fiscal_printer_baud_rate,
              cr.fiscal_printer_bridge_url, cr.invoice_mode,
              cr.ticket_printer_type, cr.ticket_printer_name, cr.ticket_print_mode,
              cr.default_bank_account_ves_id, cr.default_bank_account_usd_id,
              cr.warehouse_id, w.name as warehouse_name,
              u.full_name as cashier_name
       FROM cash_shifts cs
       INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
       LEFT JOIN warehouses w ON cr.warehouse_id = w.id
       INNER JOIN branches b ON cs.branch_id = b.id
       INNER JOIN users u ON cs.user_id = u.id
       WHERE b.company_id = ? AND cs.branch_id = ? AND cs.user_id = ? AND cs.status = 'OPEN'
       ORDER BY cs.opened_at DESC LIMIT 1`,
      [companyId, branchId, userId]
    );

    if (rows.length === 0) {
      return null;
    }

    const shift = rows[0];

    // Calcular ventas realizadas en este turno por método de pago
    const paymentRows = await query<any>(
      `SELECT sp.method, SUM(sp.amount_usd) as total_usd, SUM(sp.amount_ves) as total_ves,
              SUM(sp.igtf_amount_usd) as igtf_usd, COUNT(DISTINCT si.id) as tx_count
       FROM sales_invoices si
       INNER JOIN sales_payments sp ON si.id = sp.invoice_id
       WHERE si.shift_id = ? AND si.status <> 'ANNULLED'
       GROUP BY sp.method`,
      [shift.id]
    );

    // Calcular movimientos manuales de caja (Entradas / Salidas)
    const movementRows = await query<any>(
      `SELECT type, currency, SUM(amount) as total_amount
       FROM cash_movements
       WHERE shift_id = ?
       GROUP BY type, currency`,
      [shift.id]
    );

    let cashSalesUSD = 0;
    let cashSalesVES = 0;
    let pagomovilVES = 0;
    let debitVES = 0;
    let creditVES = 0;
    let zelleUSD = 0;
    let otherVES = 0;
    let otherUSD = 0;
    let totalIGTFUSD = 0;
    let totalInvoices = 0;

    for (const p of paymentRows) {
      const u = Number(p.total_usd);
      const v = Number(p.total_ves);
      totalIGTFUSD += Number(p.igtf_usd);
      totalInvoices += Number(p.tx_count);

      const m = String(p.method || '').toUpperCase().trim();
      if (m === 'CASH_USD') cashSalesUSD += u;
      else if (m === 'CASH_VES') cashSalesVES += v;
      else if (m === 'PAGO_MOVIL') pagomovilVES += v;
      else if (m === 'DEBIT_CARD') debitVES += v;
      else if (m === 'CREDIT_CARD') creditVES += v;
      else if (m === 'ZELLE') zelleUSD += u;
      else {
        if (v > 0) otherVES += v;
        else if (u > 0) otherUSD += u;
      }
    }

    const posBatchVES = Number((debitVES + creditVES).toFixed(2));
    const totalCollectedVES = Number((cashSalesVES + debitVES + creditVES + pagomovilVES + otherVES).toFixed(2));
    const totalCollectedUSD = Number((cashSalesUSD + zelleUSD + otherUSD).toFixed(2));

    let inflowsUSD = 0;
    let outflowsUSD = 0;
    let inflowsVES = 0;
    let outflowsVES = 0;

    for (const m of movementRows) {
      const amt = Number(m.total_amount);
      if (m.currency === 'USD') {
        if (m.type === 'INFLOW') inflowsUSD += amt;
        else outflowsUSD += amt;
      } else {
        if (m.type === 'INFLOW') inflowsVES += amt;
        else outflowsVES += amt;
      }
    }

    const initialCashUSD = Number(shift.initial_cash_usd);
    const initialCashVES = Number(shift.initial_cash_ves);

    const expectedCashUSD = Number((initialCashUSD + cashSalesUSD + inflowsUSD - outflowsUSD).toFixed(2));
    const expectedCashVES = Number((initialCashVES + cashSalesVES + inflowsVES - outflowsVES).toFixed(2));

    const crdRows = await query<any>(
      `SELECT department_id FROM cash_register_departments WHERE cash_register_id = ?`,
      [shift.cash_register_id]
    );
    const allowedDepartmentIds = crdRows.map((r: any) => r.department_id);

    return {
      id: shift.id,
      cashRegisterId: shift.cash_register_id,
      cashRegisterCode: shift.cash_register_code,
      cashRegisterName: shift.cash_register_name,
      fiscalPrinterSerial: shift.fiscal_printer_serial,
      fiscalPrinterBrand: shift.fiscal_printer_brand || 'BIXOLON_HKA',
      fiscalPrinterModel: shift.fiscal_printer_model || null,
      fiscalPrinterConnection: shift.fiscal_printer_connection || 'SERIAL_COM',
      fiscalPrinterPort: shift.fiscal_printer_port || null,
      fiscalPrinterBaudRate: Number(shift.fiscal_printer_baud_rate || 9600),
      fiscalPrinterBridgeUrl: shift.fiscal_printer_bridge_url || null,
      invoiceMode: shift.invoice_mode,
      ticketPrinterType: shift.ticket_printer_type || 'thermal_80mm',
      ticketPrinterName: shift.ticket_printer_name || null,
      ticketPrintMode: shift.ticket_print_mode || 'prompt',
      defaultBankAccountIdVES: shift.default_bank_account_ves_id || null,
      defaultBankAccountIdUSD: shift.default_bank_account_usd_id || null,
      warehouseId: shift.warehouse_id || null,
      warehouseName: shift.warehouse_name || null,
      allowedDepartmentIds,
      branchId: shift.branch_id,
      userId: shift.user_id,
      cashierName: shift.cashier_name,
      openedAt: shift.opened_at,
      initialCashUSD,
      initialCashVES,
      expectedCashUSD,
      expectedCashVES,
      summary: {
        totalInvoices,
        cashSalesUSD: Number(cashSalesUSD.toFixed(2)),
        cashSalesVES: Number(cashSalesVES.toFixed(2)),
        pagomovilVES: Number(pagomovilVES.toFixed(2)),
        debitVES: Number(debitVES.toFixed(2)),
        creditVES: Number(creditVES.toFixed(2)),
        posBatchVES: Number(posBatchVES.toFixed(2)),
        zelleUSD: Number(zelleUSD.toFixed(2)),
        otherVES: Number(otherVES.toFixed(2)),
        otherUSD: Number(otherUSD.toFixed(2)),
        totalCollectedVES: Number(totalCollectedVES.toFixed(2)),
        totalCollectedUSD: Number(totalCollectedUSD.toFixed(2)),
        totalIGTFUSD: Number(totalIGTFUSD.toFixed(2)),
        inflowsUSD: Number(inflowsUSD.toFixed(2)),
        outflowsUSD: Number(outflowsUSD.toFixed(2)),
        inflowsVES: Number(inflowsVES.toFixed(2)),
        outflowsVES: Number(outflowsVES.toFixed(2)),
      },
      status: shift.status,
      notes: shift.notes,
    };
  }

  /**
   * Obtiene los datos detallados de un turno de caja para comprobante / acta de arqueo
   */
  static async getShiftById(companyId: string, shiftId: string) {
    await this.ensureCashRegisterColumns();
    const rows = await query<any>(
      `SELECT cs.*, cr.code as cash_register_code, cr.name as cash_register_name,
              cr.fiscal_printer_serial, cr.fiscal_printer_brand, cr.fiscal_printer_model,
              cr.fiscal_printer_connection, cr.fiscal_printer_port, cr.fiscal_printer_baud_rate,
              cr.fiscal_printer_bridge_url, cr.invoice_mode,
              cr.ticket_printer_type, cr.ticket_printer_name, cr.ticket_print_mode,
              b.name as branch_name,
              u.full_name as cashier_name,
              u_ver.full_name as verified_by_name,
              b_ves.name as deposit_bank_ves_name,
              ba_ves.account_number as deposit_account_ves_number,
              b_usd.name as deposit_bank_usd_name,
              ba_usd.account_number as deposit_account_usd_number
       FROM cash_shifts cs
       INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
       INNER JOIN branches b ON cs.branch_id = b.id
       INNER JOIN users u ON cs.user_id = u.id
       LEFT JOIN users u_ver ON cs.verified_by_user_id = u_ver.id
       LEFT JOIN bank_accounts ba_ves ON cs.deposit_bank_account_ves_id = ba_ves.id
       LEFT JOIN banks b_ves ON ba_ves.bank_id = b_ves.id
       LEFT JOIN bank_accounts ba_usd ON cs.deposit_bank_account_usd_id = ba_usd.id
       LEFT JOIN banks b_usd ON ba_usd.bank_id = b_usd.id
       WHERE b.company_id = ? AND cs.id = ?`,
      [companyId, shiftId]
    );

    if (rows.length === 0) {
      return null;
    }

    const shift = rows[0];

    const paymentRows = await query<any>(
      `SELECT sp.method, SUM(sp.amount_usd) as total_usd, SUM(sp.amount_ves) as total_ves
       FROM sales_invoices si
       INNER JOIN sales_payments sp ON si.id = sp.invoice_id
       WHERE si.shift_id = ? AND si.status <> 'ANNULLED'
       GROUP BY sp.method`,
      [shift.id]
    );

    let cashSalesUSD = 0;
    let cashSalesVES = 0;
    let pagomovilVES = 0;
    let debitVES = 0;
    let creditVES = 0;
    let zelleUSD = 0;
    let otherVES = 0;
    let otherUSD = 0;

    for (const p of paymentRows) {
      const u = Number(p.total_usd || 0);
      const v = Number(p.total_ves || 0);
      const m = String(p.method || '').toUpperCase().trim();

      if (m === 'CASH_USD') cashSalesUSD += u;
      else if (m === 'CASH_VES') cashSalesVES += v;
      else if (m === 'PAGO_MOVIL') pagomovilVES += v;
      else if (m === 'DEBIT_CARD') debitVES += v;
      else if (m === 'CREDIT_CARD') creditVES += v;
      else if (m === 'ZELLE') zelleUSD += u;
      else {
        otherVES += v;
        otherUSD += u;
      }
    }

    const totalCollectedVES = Number((cashSalesVES + pagomovilVES + debitVES + creditVES + otherVES).toFixed(2));
    const totalCollectedUSD = Number((cashSalesUSD + zelleUSD + otherUSD).toFixed(2));

    return {
      id: shift.id,
      cashRegisterCode: shift.cash_register_code,
      cashRegisterName: shift.cash_register_name,
      ticketPrinterType: shift.ticket_printer_type || 'thermal_80mm',
      ticketPrinterName: shift.ticket_printer_name || null,
      ticketPrintMode: shift.ticket_print_mode || 'prompt',
      cashierName: shift.cashier_name,
      branchName: shift.branch_name,
      openedAt: shift.opened_at ? new Date(shift.opened_at).toISOString() : new Date().toISOString(),
      closedAt: shift.closed_at ? new Date(shift.closed_at).toISOString() : undefined,
      initialCashUSD: Number(shift.initial_cash_usd || 0),
      initialCashVES: Number(shift.initial_cash_ves || 0),
      finalCashUSDExpected: Number(shift.final_cash_usd_expected || 0),
      finalCashVESExpected: Number(shift.final_cash_ves_expected || 0),
      finalCashUSDCounted: Number(shift.final_cash_usd_counted || 0),
      finalCashVESCounted: Number(shift.final_cash_ves_counted || 0),
      differenceUSD: Number(shift.difference_usd || 0),
      differenceVES: Number(shift.difference_ves || 0),
      hasDiscrepancy: Boolean(shift.has_discrepancy),
      auditReportText: shift.audit_report_text || null,
      verificationStatus: shift.verification_status || 'PENDING',
      verifiedByUserId: shift.verified_by_user_id || null,
      verifiedByName: shift.verified_by_name || null,
      verifiedAt: shift.verified_at ? new Date(shift.verified_at).toISOString() : null,
      verificationNotes: shift.verification_notes || null,
      notes: shift.notes || undefined,
      depositBankVESName: shift.deposit_bank_ves_name || undefined,
      depositAmountVES: Number(shift.deposit_amount_ves || 0),
      depositReferenceVES: shift.deposit_reference_ves || undefined,
      depositBankUSDName: shift.deposit_bank_usd_name || undefined,
      depositAmountUSD: Number(shift.deposit_amount_usd || 0),
      depositReferenceUSD: shift.deposit_reference_usd || undefined,
      summary: {
        cashSalesUSD,
        cashSalesVES,
        pagomovilVES,
        debitVES,
        creditVES,
        zelleUSD,
        otherVES,
        otherUSD,
        totalCollectedVES,
        totalCollectedUSD,
      },
    };
  }

  /**
   * Abre un turno de caja
   */
  static async openShift(companyId: string, userId: string, data: OpenCashShiftInput) {
    return await withTransaction(async (conn) => {
      // 1. Verificar si ya existe un turno abierto para esta caja
      const [existingRegisterShift]: any = await conn.query(
        `SELECT id FROM cash_shifts WHERE cash_register_id = ? AND status = 'OPEN'`,
        [data.cashRegisterId]
      );
      if (existingRegisterShift && existingRegisterShift.length > 0) {
        throw new Error('Esta caja registradora ya posee un turno abierto');
      }

      // 2. Verificar si el usuario ya tiene un turno abierto
      const [existingUserShift]: any = await conn.query(
        `SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN'`,
        [userId]
      );
      if (existingUserShift && existingUserShift.length > 0) {
        throw new Error('El cajero ya tiene un turno activo en curso');
      }

      const shiftId = crypto.randomUUID();
      await conn.query(
        `INSERT INTO cash_shifts (
          id, cash_register_id, branch_id, user_id, opened_at,
          initial_cash_usd, initial_cash_ves, status, notes
        ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(), ?, ?, 'OPEN', ?)`,
        [
          shiftId,
          data.cashRegisterId,
          data.branchId,
          userId,
          data.initialCashUSD,
          data.initialCashVES,
          data.notes || null,
        ]
      );

      return {
        shiftId,
        cashRegisterId: data.cashRegisterId,
        openedAt: new Date().toISOString(),
        initialCashUSD: data.initialCashUSD,
        initialCashVES: data.initialCashVES,
      };
    });
  }

  /**
   * Cierra un turno de caja con arqueo y cálculo de diferencias
   */
  static async closeShift(companyId: string, userId: string, data: CloseCashShiftInput) {
    return await withTransaction(async (conn) => {
      const [shiftRows]: any = await conn.query(
        `SELECT cs.*, cr.code as cash_register_code, cr.name as cash_register_name,
                cr.fiscal_printer_serial
         FROM cash_shifts cs
         INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
         WHERE cs.id = ? AND cs.status = 'OPEN'`,
        [data.shiftId]
      );

      if (!shiftRows || shiftRows.length === 0) {
        throw new Error('Turno de caja no encontrado o ya se encuentra cerrado');
      }

      const shift = shiftRows[0];

      // Calcular montos recaudados
      const [paymentRows]: any = await conn.query(
        `SELECT sp.method, SUM(sp.amount_usd) as total_usd, SUM(sp.amount_ves) as total_ves
         FROM sales_invoices si
         INNER JOIN sales_payments sp ON si.id = sp.invoice_id
         WHERE si.shift_id = ? AND si.status <> 'ANNULLED'
         GROUP BY sp.method`,
        [shift.id]
      );

      let cashSalesUSD = 0;
      let cashSalesVES = 0;
      let pagomovilVES = 0;
      let debitVES = 0;
      let creditVES = 0;
      let zelleUSD = 0;
      let otherVES = 0;
      let otherUSD = 0;

      for (const p of paymentRows) {
        const u = Number(p.total_usd);
        const v = Number(p.total_ves);
        const m = String(p.method || '').toUpperCase().trim();

        if (m === 'CASH_USD') cashSalesUSD += u;
        else if (m === 'CASH_VES') cashSalesVES += v;
        else if (m === 'PAGO_MOVIL') pagomovilVES += v;
        else if (m === 'DEBIT_CARD') debitVES += v;
        else if (m === 'CREDIT_CARD') creditVES += v;
        else if (m === 'ZELLE') zelleUSD += u;
        else {
          if (v > 0) otherVES += v;
          else if (u > 0) otherUSD += u;
        }
      }

      const posBatchVES = Number((debitVES + creditVES).toFixed(2));
      const totalCollectedVES = Number((cashSalesVES + debitVES + creditVES + pagomovilVES + otherVES).toFixed(2));
      const totalCollectedUSD = Number((cashSalesUSD + zelleUSD + otherUSD).toFixed(2));

      const [movementRows]: any = await conn.query(
        `SELECT type, currency, SUM(amount) as total_amount
         FROM cash_movements WHERE shift_id = ? GROUP BY type, currency`,
        [shift.id]
      );

      let inflowsUSD = 0;
      let outflowsUSD = 0;
      let inflowsVES = 0;
      let outflowsVES = 0;

      for (const m of movementRows) {
        const amt = Number(m.total_amount);
        if (m.currency === 'USD') {
          if (m.type === 'INFLOW') inflowsUSD += amt;
          else outflowsUSD += amt;
        } else {
          if (m.type === 'INFLOW') inflowsVES += amt;
          else outflowsVES += amt;
        }
      }

      const expectedUSD = Number(
        (Number(shift.initial_cash_usd) + cashSalesUSD + inflowsUSD - outflowsUSD).toFixed(2)
      );
      const expectedVES = Number(
        (Number(shift.initial_cash_ves) + cashSalesVES + inflowsVES - outflowsVES).toFixed(2)
      );

      const diffUSD = Number((data.finalCashUSDCounted - expectedUSD).toFixed(2));
      const diffVES = Number((data.finalCashVESCounted - expectedVES).toFixed(2));
      const hasDiscrepancy = Math.abs(diffUSD) > 0.001 || Math.abs(diffVES) > 0.001;

      // Generar reporte de auditoría y notificación si existe diferencia
      let auditReportText: string | null = null;
      let notificationId: string | null = null;

      if (hasDiscrepancy) {
        const details: string[] = [];
        if (Math.abs(diffUSD) > 0.001) {
          details.push(`USD: Esperado $${expectedUSD.toFixed(2)} | Contado $${data.finalCashUSDCounted.toFixed(2)} | Diferencia: ${diffUSD > 0 ? '+' : ''}$${diffUSD.toFixed(2)} (${diffUSD < 0 ? 'FALTANTE' : 'SOBRANTE'})`);
        }
        if (Math.abs(diffVES) > 0.001) {
          details.push(`VES: Esperado Bs. ${expectedVES.toFixed(2)} | Contado Bs. ${data.finalCashVESCounted.toFixed(2)} | Diferencia: ${diffVES > 0 ? '+' : ''}Bs. ${diffVES.toFixed(2)} (${diffVES < 0 ? 'FALTANTE' : 'SOBRANTE'})`);
        }

        auditReportText = `[REPORTE DE AUDITORÍA - DISCREPANCIA EN CIERRE DE CAJA]\n` +
          `Turno #${shift.id.slice(0, 8)} | Caja: ${shift.cash_register_name || shift.cash_register_code} (${shift.cash_register_code})\n` +
          `Fecha/Hora de Cierre: ${new Date().toLocaleString('es-VE')}\n` +
          `Desglose de Diferencias:\n- ${details.join('\n- ')}\n` +
          `Observaciones registradas por cajero: ${data.notes?.trim() || 'Sin observaciones'}\n` +
          `Estado de Auditoría: PENDIENTE DE REVISIÓN Y JUSTIFICACIÓN POR SUPERVISIÓN.`;

        notificationId = crypto.randomUUID();
        await conn.query(
          `INSERT INTO cash_audit_notifications (
            id, company_id, branch_id, shift_id, cash_register_id,
            cashier_user_id, discrepancy_usd, discrepancy_ves,
            title, message, is_resolved
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            notificationId,
            companyId,
            shift.branch_id,
            shift.id,
            shift.cash_register_id,
            userId,
            diffUSD,
            diffVES,
            `Alerta de Auditoría: Discrepancia en Caja ${shift.cash_register_code}`,
            `El turno #${shift.id.slice(0, 8)} cerró con diferencia (USD: ${diffUSD > 0 ? '+' : ''}${diffUSD.toFixed(2)}, VES: ${diffVES > 0 ? '+' : ''}${diffVES.toFixed(2)}). Se requiere verificación.`,
          ]
        );

        try {
          await conn.query(
            `INSERT INTO audit_logs (id, company_id, user_id, action, entity, entity_id, new_values, created_at)
             VALUES (?, ?, ?, 'POS_SHIFT_DISCREPANCY_ALERT', 'cash_shifts', ?, ?, NOW())`,
            [
              crypto.randomUUID(),
              companyId,
              userId,
              shift.id,
              JSON.stringify({
                diffUSD,
                diffVES,
                expectedUSD,
                expectedVES,
                countedUSD: data.finalCashUSDCounted,
                countedVES: data.finalCashVESCounted,
                notificationId,
              }),
            ]
          );
        } catch {
          // Ignorar si audit_logs no está disponible
        }
      }

      // 1. Si se especificó depósito de efectivo VES en cuenta bancaria de tesorería (retrocompatibilidad)
      let depositMovementVESId: string | null = null;
      if (data.depositBankAccountIdVES && data.depositAmountVES && data.depositAmountVES > 0) {
        const [accRows]: any = await conn.query(
          `SELECT id, current_balance, currency FROM bank_accounts WHERE id = ? FOR UPDATE`,
          [data.depositBankAccountIdVES]
        );
        if (accRows && accRows.length > 0) {
          const acc = accRows[0];
          const newBal = Number((Number(acc.current_balance) + data.depositAmountVES).toFixed(2));
          await conn.query(
            `UPDATE bank_accounts SET current_balance = ? WHERE id = ?`,
            [newBal, acc.id]
          );
          depositMovementVESId = crypto.randomUUID();
          await conn.query(
            `INSERT INTO bank_movements (
              id, account_id, user_id, movement_type, amount, balance_after,
              movement_date, reference_number, concept, is_reconciled
            ) VALUES (?, ?, ?, 'DEPOSIT', ?, ?, NOW(), ?, ?, 0)`,
            [
              depositMovementVESId,
              acc.id,
              userId,
              data.depositAmountVES,
              newBal,
              data.depositReferenceVES || null,
              `Depósito Cierre Caja VES (${shift.cash_register_code}) - Turno #${shift.id.slice(0, 8)}`,
            ]
          );

          await conn.query(
            `INSERT INTO cash_shift_deposits (
              id, shift_id, company_id, bank_account_id, user_id,
              deposit_type, amount, currency, deposit_date,
              reference_number, notes, bank_movement_id
            ) VALUES (?, ?, ?, ?, ?, 'CASH_VES', ?, 'VES', NOW(), ?, ?, ?)`,
            [
              crypto.randomUUID(),
              shift.id,
              companyId,
              acc.id,
              userId,
              data.depositAmountVES,
              data.depositReferenceVES || null,
              'Depósito de efectivo VES registrado al cierre',
              depositMovementVESId,
            ]
          );
        }
      }

      // 2. Si se especificó depósito de divisas USD en cuenta bancaria de tesorería (retrocompatibilidad)
      let depositMovementUSDId: string | null = null;
      if (data.depositBankAccountIdUSD && data.depositAmountUSD && data.depositAmountUSD > 0) {
        const [accRows]: any = await conn.query(
          `SELECT id, current_balance, currency FROM bank_accounts WHERE id = ? FOR UPDATE`,
          [data.depositBankAccountIdUSD]
        );
        if (accRows && accRows.length > 0) {
          const acc = accRows[0];
          const newBal = Number((Number(acc.current_balance) + data.depositAmountUSD).toFixed(2));
          await conn.query(
            `UPDATE bank_accounts SET current_balance = ? WHERE id = ?`,
            [newBal, acc.id]
          );
          depositMovementUSDId = crypto.randomUUID();
          await conn.query(
            `INSERT INTO bank_movements (
              id, account_id, user_id, movement_type, amount, balance_after,
              movement_date, reference_number, concept, is_reconciled
            ) VALUES (?, ?, ?, 'DEPOSIT', ?, ?, NOW(), ?, ?, 0)`,
            [
              depositMovementUSDId,
              acc.id,
              userId,
              data.depositAmountUSD,
              newBal,
              data.depositReferenceUSD || null,
              `Depósito Custodia USD Cierre Caja (${shift.cash_register_code}) - Turno #${shift.id.slice(0, 8)}`,
            ]
          );

          await conn.query(
            `INSERT INTO cash_shift_deposits (
              id, shift_id, company_id, bank_account_id, user_id,
              deposit_type, amount, currency, deposit_date,
              reference_number, notes, bank_movement_id
            ) VALUES (?, ?, ?, ?, ?, 'CASH_USD', ?, 'USD', NOW(), ?, ?, ?)`,
            [
              crypto.randomUUID(),
              shift.id,
              companyId,
              acc.id,
              userId,
              data.depositAmountUSD,
              data.depositReferenceUSD || null,
              'Depósito de divisas USD registrado al cierre',
              depositMovementUSDId,
            ]
          );
        }
      }

      const initialVerificationStatus = (data.depositAmountVES || data.depositAmountUSD) ? 'DEPOSITED' : 'PENDING';

      // 3. Actualizar el turno de caja con arqueo, reporte de auditoría y estado de verificación
      await conn.query(
        `UPDATE cash_shifts SET
          closed_at = CURRENT_TIMESTAMP(),
          final_cash_usd_expected = ?,
          final_cash_ves_expected = ?,
          final_cash_usd_counted = ?,
          final_cash_ves_counted = ?,
          difference_usd = ?,
          difference_ves = ?,
          deposit_bank_account_ves_id = ?,
          deposit_amount_ves = ?,
          deposit_reference_ves = ?,
          deposit_bank_account_usd_id = ?,
          deposit_amount_usd = ?,
          deposit_reference_usd = ?,
          status = 'CLOSED',
          verification_status = ?,
          has_discrepancy = ?,
          audit_report_text = ?,
          notes = ?
         WHERE id = ?`,
        [
          expectedUSD,
          expectedVES,
          data.finalCashUSDCounted,
          data.finalCashVESCounted,
          diffUSD,
          diffVES,
          data.depositBankAccountIdVES || null,
          data.depositAmountVES || 0,
          data.depositReferenceVES || null,
          data.depositBankAccountIdUSD || null,
          data.depositAmountUSD || 0,
          data.depositReferenceUSD || null,
          initialVerificationStatus,
          hasDiscrepancy ? 1 : 0,
          auditReportText,
          data.notes || null,
          shift.id,
        ]
      );

      return {
        shiftId: shift.id,
        cashRegisterCode: shift.cash_register_code,
        closedAt: new Date().toISOString(),
        finalCashUSDCounted: data.finalCashUSDCounted,
        finalCashVESCounted: data.finalCashVESCounted,
        finalCashUSDExpected: expectedUSD,
        finalCashVESExpected: expectedVES,
        differenceUSD: diffUSD,
        differenceVES: diffVES,
        hasDiscrepancy,
        auditReportText,
        verificationStatus: initialVerificationStatus,
        notificationId,
        depositMovementVESId,
        depositMovementUSDId,
        depositAmountVES: data.depositAmountVES || 0,
        depositAmountUSD: data.depositAmountUSD || 0,
        summary: {
          cashSalesUSD,
          cashSalesVES,
          pagomovilVES,
          debitVES,
          creditVES,
          posBatchVES,
          zelleUSD,
          otherVES,
          otherUSD,
          totalCollectedVES,
          totalCollectedUSD,
        },
      };
    });
  }

  /**
   * Registra un movimiento manual de caja (Entrada o Salida de efectivo)
   */
  static async registerCashMovement(companyId: string, userId: string, data: CashMovementInput) {
    const [shiftRows]: any = await query(
      `SELECT id FROM cash_shifts WHERE id = ? AND status = 'OPEN'`,
      [data.shiftId]
    );

    if (!shiftRows || shiftRows.length === 0) {
      throw new Error('No se puede registrar movimiento en un turno cerrado');
    }

    const movementId = crypto.randomUUID();
    await query(
      `INSERT INTO cash_movements (id, shift_id, user_id, type, currency, amount, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [movementId, data.shiftId, userId, data.type, data.currency, data.amount, data.reason]
    );

    return {
      movementId,
      shiftId: data.shiftId,
      type: data.type,
      currency: data.currency,
      amount: data.amount,
      reason: data.reason,
    };
  }

  /**
   * Valida credenciales de supervisor o auto-autorización para operaciones especiales en POS (ej. stock en negativo)
   */
  static async authorizeSupervisor(
    companyId: string,
    currentUserId: string,
    input: {
      usernameOrEmail?: string;
      password?: string;
      reason?: string;
      selfAuthorize?: boolean;
    }
  ) {
    if (input.selfAuthorize) {
      const currentUserRows = await query<any>(
        `SELECT u.id, u.full_name, r.name as role_name
         FROM users u
         INNER JOIN roles r ON u.role_id = r.id
         WHERE u.id = ? AND u.company_id = ? AND u.is_active = 1`,
        [currentUserId, companyId]
      );
      if (currentUserRows.length === 0) {
        throw new Error('Usuario actual no encontrado o inactivo');
      }
      const currentUser = currentUserRows[0];
      if (isSupervisorOrAdminRole(currentUser.role_name)) {
        return {
          authorized: true,
          approvedByUserId: currentUser.id,
          approvedByUserName: currentUser.full_name,
          roleName: currentUser.role_name,
        };
      }
      const permRows = await query<any>(
        `SELECT p.module, p.action FROM role_permissions rp
         INNER JOIN permissions p ON rp.permission_id = p.id
         WHERE rp.role_id = (SELECT role_id FROM users WHERE id = ?)
           AND (
             (p.module = 'pos' AND p.action = 'authorize') OR
             (p.module = 'sales' AND p.action IN ('approve', 'approve_discount')) OR
             (p.module = 'inventory' AND p.action = 'approve')
           )`,
        [currentUserId]
      );
      if (permRows.length > 0) {
        return {
          authorized: true,
          approvedByUserId: currentUser.id,
          approvedByUserName: currentUser.full_name,
          roleName: currentUser.role_name,
        };
      }
      throw new Error('El usuario actual no posee rango de administrador ni permisos de supervisor para autorizar operaciones');
    }

    if (!input.usernameOrEmail?.trim() || !input.password) {
      throw new Error('Debe ingresar usuario o correo y contraseña del supervisor');
    }

    const usernameOrEmail = input.usernameOrEmail.trim();
    const supervisorRows = await query<any>(
      `SELECT u.id, u.full_name, u.password_hash, u.is_active, r.name as role_name
       FROM users u
       INNER JOIN roles r ON u.role_id = r.id
       WHERE (u.username = ? OR u.email = ?) AND u.company_id = ? AND u.is_active = 1`,
      [usernameOrEmail, usernameOrEmail, companyId]
    );

    if (supervisorRows.length === 0) {
      throw new Error('Credenciales de supervisor inválidas o usuario inactivo');
    }

    const supervisor = supervisorRows[0];
    let isPasswordValid = false;
    try {
      if (supervisor.password_hash.startsWith('$argon2')) {
        isPasswordValid = await argon2.verify(supervisor.password_hash, input.password);
      } else {
        isPasswordValid = supervisor.password_hash === input.password;
      }
    } catch {
      isPasswordValid = false;
    }

    if (!isPasswordValid) {
      throw new Error('Contraseña del supervisor incorrecta');
    }

    if (!isSupervisorOrAdminRole(supervisor.role_name)) {
      const permRows = await query<any>(
        `SELECT p.module, p.action FROM role_permissions rp
         INNER JOIN permissions p ON rp.permission_id = p.id
         WHERE rp.role_id = (SELECT role_id FROM users WHERE id = ?)
           AND (
             (p.module = 'pos' AND p.action = 'authorize') OR
             (p.module = 'sales' AND p.action IN ('approve', 'approve_discount')) OR
             (p.module = 'inventory' AND p.action = 'approve')
           )`,
        [supervisor.id]
      );
      if (permRows.length === 0) {
        throw new Error('El usuario indicado no cuenta con rango de administrador o supervisor con nivel suficiente para autorizar operaciones');
      }
    }

    return {
      authorized: true,
      approvedByUserId: supervisor.id,
      approvedByUserName: supervisor.full_name,
      roleName: supervisor.role_name,
    };
  }

  /**
   * Obtiene o crea el producto de sistema de tipo servicio para Propinas voluntarias
   */
  private static async getOrCreateTipProduct(conn: any, companyId: string): Promise<string> {
    const [existing]: any = await conn.query(
      `SELECT id FROM products WHERE company_id = ? AND sku = 'PROPINA' LIMIT 1`,
      [companyId]
    );
    if (existing && existing.length > 0) {
      return existing[0].id;
    }

    const tipId = crypto.randomUUID();
    await conn.query(
      `INSERT INTO products (
        id, company_id, sku, barcode, name, description, product_type, tracks_inventory,
        unit_of_measure, cost_price, base_price, currency, default_tax_rate_id, tax_inclusive, min_stock, max_stock, is_active
      ) VALUES (?, ?, 'PROPINA', 'PROPINA-SERV', 'Propina del Servicio', 'Servicio de propina voluntaria de restaurante y atención',
        'service', 0, 'UND', 0.0000, 0.0000, 'USD', NULL, 0, 0, 0, 1)
      ON DUPLICATE KEY UPDATE id = id`,
      [tipId, companyId]
    );

    const [afterRows]: any = await conn.query(
      `SELECT id FROM products WHERE company_id = ? AND sku = 'PROPINA' LIMIT 1`,
      [companyId]
    );
    return afterRows?.[0]?.id || tipId;
  }

  /**
   * Procesa una venta en POS, actualiza inventario y genera el ticket fiscal homologado
   */
  static async processSale(companyId: string, userId: string, payload: POSSaleSubmit) {
    return await withTransaction(async (conn) => {
      // 1. Resolver turno activo y depósito estrictamente asociado a la caja POS
      let activeShiftId: string | null = null;
      let effectiveWarehouseId: string | null = null;

      const [shiftRows]: any = await conn.query(
        `SELECT cs.id, cr.warehouse_id
         FROM cash_shifts cs
         INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
         WHERE cs.branch_id = ? AND cs.user_id = ? AND cs.status = 'OPEN' 
         ORDER BY opened_at DESC LIMIT 1`,
        [payload.branchId, userId]
      );
      if (shiftRows && shiftRows.length > 0) {
        activeShiftId = shiftRows[0].id;
        if (shiftRows[0].warehouse_id) {
          effectiveWarehouseId = shiftRows[0].warehouse_id;
        }
      }

      if (!effectiveWarehouseId && (payload as any).cashRegisterId) {
        const [crRows]: any = await conn.query(
          `SELECT warehouse_id FROM cash_registers WHERE id = ? LIMIT 1`,
          [(payload as any).cashRegisterId]
        );
        if (crRows && crRows.length > 0 && crRows[0].warehouse_id) {
          effectiveWarehouseId = crRows[0].warehouse_id;
        }
      }

      // Fallback solo si la caja no tiene depósito asignado: usar almacén establecido para ventas o el enviado
      if (!effectiveWarehouseId) {
        const [defaultWh]: any = await conn.query(
          `SELECT id FROM warehouses WHERE branch_id = ? AND is_active = 1 ORDER BY is_default_sales DESC, is_default DESC LIMIT 1`,
          [payload.branchId]
        );
        if (defaultWh && defaultWh.length > 0) {
          effectiveWarehouseId = defaultWh[0].id;
        } else {
          effectiveWarehouseId = payload.warehouseId || null;
        }
      }

      // Si la venta incluye propina (restaurante o servicio voluntario), asegurar o resolver el producto de servicio correspondiente
      let tipProductId: string | null = null;
      const hasTipItem = payload.items.some(
        (it) => it.sku === 'PROPINA' || it.productId?.startsWith('rest-tip-')
      );
      if (hasTipItem) {
        tipProductId = await this.getOrCreateTipProduct(conn, companyId);
      }

      // Validar si algún renglón utiliza una presentación que requiere autorización de venta
      for (const item of payload.items) {
        if (item.presentationId) {
          const [presRows]: any = await conn.query(
            `SELECT pp.requires_authorization, pp.name as pres_custom_name, p.name as pres_template_name
             FROM product_presentations pp
             LEFT JOIN presentations p ON pp.presentation_id = p.id
             WHERE pp.id = ? OR pp.presentation_id = ? LIMIT 1`,
            [item.presentationId, item.presentationId]
          );
          if (presRows && presRows.length > 0 && Boolean(presRows[0].requires_authorization)) {
            const presName = presRows[0].pres_custom_name || presRows[0].pres_template_name || item.name;
            let isAuthorized = false;

            if (item.supervisorApprovedBy) {
              const [approverRows]: any = await conn.query(
                `SELECT u.id, u.full_name, r.name as role_name
                 FROM users u
                 INNER JOIN roles r ON u.role_id = r.id
                 WHERE (u.full_name = ? OR u.username = ? OR u.id = ?) AND u.company_id = ? AND u.is_active = 1`,
                [item.supervisorApprovedBy, item.supervisorApprovedBy, item.supervisorApprovedBy, companyId]
              );
              if (approverRows && approverRows.length > 0) {
                const approver = approverRows[0];
                if (isSupervisorOrAdminRole(approver.role_name)) {
                  isAuthorized = true;
                } else {
                  const [authPerms]: any = await conn.query(
                    `SELECT p.id FROM role_permissions rp
                     INNER JOIN permissions p ON rp.permission_id = p.id
                     WHERE rp.role_id = (SELECT role_id FROM users WHERE id = ?)
                       AND ((p.module = 'pos' AND p.action = 'authorize') OR (p.module = 'sales' AND p.action = 'approve'))`,
                    [approver.id]
                  );
                  if (authPerms && authPerms.length > 0) {
                    isAuthorized = true;
                  }
                }
              }
              if (!isAuthorized) {
                throw new Error(
                  `La autorización de venta de la presentación "${presName}" debe ser otorgada por un administrador o supervisor con nivel autorizado.`
                );
              }
            } else if (item.isPresentationAuthorized) {
              const [userRoleRows]: any = await conn.query(
                `SELECT r.name as role_name FROM users u 
                 INNER JOIN roles r ON u.role_id = r.id 
                 WHERE u.id = ?`,
                [userId]
              );
              const userRole = userRoleRows?.[0]?.role_name || '';
              if (isSupervisorOrAdminRole(userRole)) {
                isAuthorized = true;
              } else {
                const [cashierAuthPerms]: any = await conn.query(
                  `SELECT p.id FROM role_permissions rp
                   INNER JOIN permissions p ON rp.permission_id = p.id
                   WHERE rp.role_id = (SELECT role_id FROM users WHERE id = ?)
                     AND ((p.module = 'pos' AND p.action = 'authorize') OR (p.module = 'sales' AND p.action = 'approve'))`,
                  [userId]
                );
                if (cashierAuthPerms && cashierAuthPerms.length > 0) {
                  isAuthorized = true;
                }
              }
              if (!isAuthorized) {
                throw new Error(
                  `La presentación "${presName}" requiere autorización de un usuario administrador o supervisor con nivel suficiente.`
                );
              }
            } else {
              const [userRoleRows]: any = await conn.query(
                `SELECT r.name as role_name FROM users u 
                 INNER JOIN roles r ON u.role_id = r.id 
                 WHERE u.id = ?`,
                [userId]
              );
              const userRole = userRoleRows?.[0]?.role_name || '';
              if (!isSupervisorOrAdminRole(userRole)) {
                throw new Error(
                  `La presentación "${presName}" requiere autorización de un usuario administrador o supervisor para ser vendida.`
                );
              }
            }
          }
        }
      }

      // Validar reglas de negocio para stock negativo
      const [rulesRows]: any = await conn.query(
        `SELECT allow_negative_stock, require_approval_negative_stock FROM business_rules WHERE company_id = ? LIMIT 1`,
        [companyId]
      );
      const allowNegativeStock = rulesRows && rulesRows.length > 0 ? Boolean(rulesRows[0].allow_negative_stock) : true;
      const requireApprovalNegative = rulesRows && rulesRows.length > 0 ? Boolean(rulesRows[0].require_approval_negative_stock) : false;

      if ((!allowNegativeStock || requireApprovalNegative) && effectiveWarehouseId) {
        for (const item of payload.items) {
          const isTipItem = item.sku === 'PROPINA' || item.productId?.startsWith('rest-tip-');
          // Las propinas y servicios voluntarios no descuentan inventario ni tienen stock físico
          if (isTipItem) {
            continue;
          }

          // Consultar si el producto maneja inventario o es un producto compuesto (receta)
          const [productRows]: any = await conn.query(
            `SELECT tracks_inventory, product_type FROM products WHERE id = ?`,
            [item.productId]
          );
          const tracksInventory = productRows && productRows.length > 0
            ? Boolean(productRows[0].tracks_inventory !== 0 && productRows[0].tracks_inventory !== false)
            : false;
          const isKitProduct = productRows && productRows.length > 0 && productRows[0].product_type === 'kit';

          const [recipeCheck]: any = await conn.query(
            `SELECT COUNT(*) as cnt FROM product_recipes WHERE parent_product_id = ? AND company_id = ?`,
            [item.productId, companyId]
          );
          const hasRecipe = Number(recipeCheck?.[0]?.cnt || 0) > 0;

          // Si el producto no maneja inventario, es un servicio o es producto compuesto con receta, omitir validación directa
          if (!tracksInventory || isKitProduct || hasRecipe) {
            continue;
          }

          const unitsRequested = Number(item.quantity) * Number(item.multiplier || 1);
          const [stockRow]: any = await conn.query(
            `SELECT current_stock FROM product_stocks WHERE product_id = ? AND warehouse_id = ?`,
            [item.productId, effectiveWarehouseId]
          );
          const available = Number(stockRow?.[0]?.current_stock || 0);
          if (available < unitsRequested) {
            let isStockAuthorized = false;
            if (item.supervisorApprovedBy) {
              const [approverRows]: any = await conn.query(
                `SELECT u.id, u.full_name, r.name as role_name
                 FROM users u
                 INNER JOIN roles r ON u.role_id = r.id
                 WHERE (u.full_name = ? OR u.username = ? OR u.id = ?) AND u.company_id = ? AND u.is_active = 1`,
                [item.supervisorApprovedBy, item.supervisorApprovedBy, item.supervisorApprovedBy, companyId]
              );
              if (approverRows && approverRows.length > 0) {
                const approver = approverRows[0];
                if (isSupervisorOrAdminRole(approver.role_name)) {
                  isStockAuthorized = true;
                } else {
                  const [authPerms]: any = await conn.query(
                    `SELECT p.id FROM role_permissions rp
                     INNER JOIN permissions p ON rp.permission_id = p.id
                     WHERE rp.role_id = (SELECT role_id FROM users WHERE id = ?)
                       AND ((p.module = 'pos' AND p.action = 'authorize') OR (p.module = 'sales' AND p.action = 'approve'))`,
                    [approver.id]
                  );
                  if (authPerms && authPerms.length > 0) isStockAuthorized = true;
                }
              }
            } else if (item.isNegativeStockAuthorized) {
              const [userRoleRows]: any = await conn.query(
                `SELECT r.name as role_name FROM users u 
                 INNER JOIN roles r ON u.role_id = r.id 
                 WHERE u.id = ?`,
                [userId]
              );
              const userRole = userRoleRows?.[0]?.role_name || '';
              if (isSupervisorOrAdminRole(userRole)) isStockAuthorized = true;
            }

            if (!isStockAuthorized) {
              throw new Error(`Stock insuficiente en el almacén para "${item.name}". Disponible: ${available}, Solicitado: ${unitsRequested} unidades base. La venta con existencia en negativo requiere autorización de un usuario administrador o supervisor.`);
            }
          }
        }
      }

      // 2. Resolver cliente y validar estado de bloqueo
      let customerId = payload.customerId;
      if (!customerId) {
        const [existing]: any = await conn.query(
          `SELECT id, is_blocked, block_reason FROM customers WHERE company_id = ? AND doc_type = ? AND doc_number = ? LIMIT 1`,
          [companyId, payload.customerDocType, payload.customerDocNumber]
        );

        if (existing && existing.length > 0) {
          if (existing[0].is_blocked) {
            throw new Error(
              `El cliente se encuentra BLOQUEADO: ${existing[0].block_reason || 'Consulte con administración'}`
            );
          }
          customerId = existing[0].id;
        } else {
          customerId = crypto.randomUUID();
          await conn.query(
            `INSERT INTO customers (id, company_id, doc_type, doc_number, name, address)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              customerId,
              companyId,
              payload.customerDocType,
              payload.customerDocNumber,
              payload.customerName,
              payload.customerAddress || null,
            ]
          );
        }
      } else {
        const [custCheck]: any = await conn.query(
          `SELECT is_blocked, block_reason FROM customers WHERE id = ? AND company_id = ? LIMIT 1`,
          [customerId, companyId]
        );
        if (custCheck && custCheck.length > 0 && custCheck[0].is_blocked) {
          throw new Error(
            `El cliente se encuentra BLOQUEADO: ${custCheck[0].block_reason || 'Consulte con administración'}`
          );
        }
      }

      // 3. Generar número de factura y de control fiscal
      const invoiceId = crypto.randomUUID();
      const invoiceNumber = `FAC-${Date.now().toString().slice(-8)}`;
      const controlNumber = `00-${Date.now().toString().slice(-6)}`;

      // 4. Insertar encabezado de factura con shift_id y warehouse_id efectivo
      await conn.query(
        `INSERT INTO sales_invoices (
          id, branch_id, warehouse_id, customer_id, user_id, shift_id,
          invoice_number, control_number, invoice_mode, currency, exchange_rate,
          base_exempt_amount, base_taxable_amount, tax_amount, igtf_amount,
          discount_amount, total_amount, is_credit,
          fulfillment_type, delivery_address, delivery_phone, delivery_driver_name, delivery_notes,
          delivery_fee_mode, delivery_fee_usd,
          status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAID')`,
        [
          invoiceId,
          payload.branchId,
          effectiveWarehouseId,
          customerId,
          userId,
          activeShiftId,
          invoiceNumber,
          controlNumber,
          payload.invoiceMode,
          payload.currency,
          payload.exchangeRate,
          payload.baseExemptAmount,
          payload.baseTaxableAmount,
          payload.taxAmount,
          payload.igtfTotalAmount,
          payload.discountTotalAmount,
          payload.finalTotalAmount,
          payload.isCredit ? 1 : 0,
          payload.fulfillmentType || 'IN_STORE',
          payload.deliveryAddress?.trim() || null,
          payload.deliveryPhone?.trim() || null,
          payload.deliveryDriverName?.trim() || null,
          payload.deliveryNotes?.trim() || null,
          payload.fulfillmentType === 'DELIVERY' ? (payload.deliveryFeeMode || 'NONE') : 'NONE',
          payload.fulfillmentType === 'DELIVERY' ? Number(payload.deliveryFeeUsd || 0) : 0,
        ]
      );

      // 5. Insertar renglones, descontar stock en el almacén de la caja y asentar en Kardex
      for (const item of payload.items) {
        const isTipItem = item.sku === 'PROPINA' || item.productId?.startsWith('rest-tip-');
        const effectiveProductId = (isTipItem && tipProductId) ? tipProductId : item.productId;

        // Consultar atributos de inventario y costo actual del producto
        let tracksInventory = false;
        let baseUnitCost = 0.00;

        if (!isTipItem) {
          const [productRows]: any = await conn.query(
            `SELECT tracks_inventory, cost_price FROM products WHERE id = ?`,
            [effectiveProductId]
          );
          if (productRows && productRows.length > 0) {
            tracksInventory = Boolean(productRows[0].tracks_inventory !== 0 && productRows[0].tracks_inventory !== false);
            baseUnitCost = Number(productRows[0].cost_price || 0.00);
          }
        }

        const itemUnitCost = Number((baseUnitCost * Number(item.multiplier || 1)).toFixed(4));

        await conn.query(
          `INSERT INTO sales_invoice_items (
            id, invoice_id, product_id, quantity, unit_price, unit_cost,
            tax_rate, discount_percent, tax_amount, subtotal, total, addons_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            invoiceId,
            effectiveProductId,
            item.quantity,
            item.unitPrice,
            itemUnitCost,
            item.taxRatePercent,
            item.discountPercent,
            item.taxAmount,
            item.subtotal,
            item.total,
            item.addons && item.addons.length > 0 ? JSON.stringify(item.addons) : null,
          ]
        );

        // Si es propina de restaurante o servicio voluntario, omitir descuento de inventario y Kardex
        if (isTipItem) {
          continue;
        }

        if (effectiveWarehouseId) {
          await deductSaleStockWithRecipesAndAddons(conn, {
            companyId,
            branchId: payload.branchId,
            warehouseId: effectiveWarehouseId,
            userId,
            productId: effectiveProductId,
            quantity: Number(item.quantity),
            multiplier: Number(item.multiplier || 1),
            soldUnitOfMeasure: item.unitOfMeasure || null,
            addons: item.addons || [],
            referenceDocument: invoiceNumber,
            reasonPrefix: 'Venta POS Factura',
            movementType: 'SALE',
          });
        }
      }

      // 6. Insertar métodos de pago
      for (const payment of payload.payments) {
        await conn.query(
          `INSERT INTO sales_payments (
            id, invoice_id, method, amount_ves, amount_usd, exchange_rate,
            applies_igtf, igtf_amount_ves, igtf_amount_usd, reference_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            invoiceId,
            payment.method,
            payment.amountVES,
            payment.amountUSD,
            payment.exchangeRate,
            payment.appliesIGTF ? 1 : 0,
            payment.igtfAmountVES || 0.0,
            payment.igtfAmountUSD || 0.0,
            payment.referenceNumber || null,
          ]
        );
      }

      // 6.1 Si proviene de una comanda de restaurante, marcarla atómicamente como facturada
      if (payload.restaurantOrderId) {
        await conn.query(
          `UPDATE restaurant_orders 
           SET is_invoiced = 1, pos_invoice_id = ? 
           WHERE id = ?`,
          [invoiceId, payload.restaurantOrderId]
        );
      }

      // 6.2 Motor de Contabilización Automática de Ventas y Costo de Mercancía Vendida
      try {
        await AccountingAutoPostingService.postSaleInvoice(conn, invoiceId, userId);
      } catch (accErr: any) {
        console.error('[AutoPosting] Error contabilizando venta POS:', accErr.message);
      }

      // 7. Retornar datos de venta y ticket fiscal emulado
      return {
        invoiceId,
        invoiceNumber,
        controlNumber,
        shiftId: activeShiftId,
        warehouseId: effectiveWarehouseId,
        customerDoc: `${payload.customerDocType}-${payload.customerDocNumber}`,
        customerName: payload.customerName,
        totalAmountUSD: payload.finalTotalAmount,
        totalAmountVES: Number((payload.finalTotalAmount * payload.exchangeRate).toFixed(2)),
        exchangeRate: payload.exchangeRate,
        issuedAt: new Date().toISOString(),
        fulfillmentType: payload.fulfillmentType || 'IN_STORE',
        deliveryAddress: payload.deliveryAddress?.trim() || undefined,
        deliveryPhone: payload.deliveryPhone?.trim() || undefined,
        deliveryDriverName: payload.deliveryDriverName?.trim() || undefined,
        deliveryNotes: payload.deliveryNotes?.trim() || undefined,
        deliveryFeeMode: payload.fulfillmentType === 'DELIVERY' ? (payload.deliveryFeeMode || 'NONE') : 'NONE',
        deliveryFeeUsd: payload.fulfillmentType === 'DELIVERY' ? Number(payload.deliveryFeeUsd || 0) : 0,
        items: payload.items,
        payments: payload.payments,
      };
    });
  }

  /**
   * Emite Reporte X (Corte Parcial) o Reporte Z (Cierre Fiscal Diario SENIAT)
   */
  static async generateFiscalReport(companyId: string, userId: string, data: GenerateFiscalReportInput) {
    return await withTransaction(async (conn) => {
      // 1. Obtener datos de la caja registradora
      const [regRows]: any = await conn.query(
        `SELECT cr.*, b.name as branch_name, c.rif as company_rif, c.legal_name as company_name
         FROM cash_registers cr
         INNER JOIN branches b ON cr.branch_id = b.id
         INNER JOIN companies c ON b.company_id = c.id
         WHERE cr.id = ? AND b.company_id = ?`,
        [data.cashRegisterId, companyId]
      );

      if (!regRows || regRows.length === 0) {
        throw new Error('Caja registradora no encontrada');
      }

      const register = regRows[0];

      if (register.invoice_mode !== 'fiscal_printer' && !register.fiscal_printer_serial) {
        throw new Error('La caja seleccionada no está configurada como fiscal y no admite la emisión de reportes fiscales X o Z');
      }

      // 1.5 Verificar si ya se emitió un Reporte Z hoy para esta caja registradora
      if (data.reportType === 'Z') {
        const [existingTodayZ]: any = await conn.query(
          `SELECT id, z_number, report_date
           FROM fiscal_reports
           WHERE cash_register_id = ?
             AND report_type = 'Z'
             AND DATE(report_date) = CURRENT_DATE()
           ORDER BY z_number DESC
           LIMIT 1`,
          [data.cashRegisterId]
        );

        if (Array.isArray(existingTodayZ) && existingTodayZ.length > 0) {
          let requireSupervisorApproval = true;
          try {
            const { ConfigService } = await import('../config/config.service');
            const rules = await ConfigService.getBusinessRules(companyId, data.branchId);
            requireSupervisorApproval = Boolean(rules?.requireApprovalDuplicateZ !== false);
          } catch {
            requireSupervisorApproval = true;
          }

          const existingZ = existingTodayZ[0];
          const zLabel = existingZ.z_number ? `Z-${String(existingZ.z_number).padStart(4, '0')}` : 'del día';

          if (requireSupervisorApproval) {
            const hasCreds =
              Boolean(data.selfAuthorize) ||
              (Boolean(data.supervisorUsernameOrEmail?.trim()) && Boolean(data.supervisorPassword));
            if (!data.forceDuplicateZ || !hasCreds) {
              const err: any = new Error(
                `Ya se emitió el Reporte ${zLabel} hoy para esta caja. Requiere aprobación de supervisor para emitirlo nuevamente.`
              );
              err.code = 'DUPLICATE_Z_SUPERVISOR_REQUIRED';
              err.meta = {
                requireSupervisorApproval: true,
                existingZNumber: existingZ.z_number || null,
                existingReportDate: existingZ.report_date,
              };
              throw err;
            }
            await this.authorizeSupervisor(companyId, userId, {
              usernameOrEmail: data.supervisorUsernameOrEmail,
              password: data.supervisorPassword,
              selfAuthorize: Boolean(data.selfAuthorize),
              reason: data.duplicateReason || `Re-emisión de Reporte ${zLabel} del día`,
            });
          } else if (!data.forceDuplicateZ) {
            const err: any = new Error(
              `Ya se emitió el Reporte ${zLabel} hoy para esta caja. ¿Desea sacarlo de nuevo?`
            );
            err.code = 'DUPLICATE_Z_CONFIRMATION_REQUIRED';
            err.meta = {
              requireSupervisorApproval: false,
              existingZNumber: existingZ.z_number || null,
              existingReportDate: existingZ.report_date,
            };
            throw err;
          }
        }
      }

      // 2. Determinar rango de facturas para este reporte
      let sqlInvoices = `
        SELECT 
          si.id, si.invoice_number, si.total_amount, si.base_exempt_amount,
          si.base_taxable_amount, si.tax_amount, si.igtf_amount, si.created_at
        FROM sales_invoices si
        WHERE si.branch_id = ? AND si.status <> 'ANNULLED'
      `;
      const params: any[] = [data.branchId];

      if (data.shiftId) {
        sqlInvoices += ` AND si.shift_id = ?`;
        params.push(data.shiftId);
      } else {
        // Todas las ventas del día actual
        sqlInvoices += ` AND DATE(si.created_at) = CURRENT_DATE()`;
      }
      sqlInvoices += ` ORDER BY si.invoice_number ASC`;

      const [invoices]: any = await conn.query(sqlInvoices, params);

      let invoicesCount = invoices.length;
      let firstInvoiceNumber = invoices.length > 0 ? invoices[0].invoice_number : 'N/A';
      let lastInvoiceNumber = invoices.length > 0 ? invoices[invoices.length - 1].invoice_number : 'N/A';

      let totalSales = 0;
      let baseExempt = 0;
      let baseTaxableGeneral = 0;
      let taxGeneral = 0;
      let igtfAmount = 0;

      for (const inv of invoices) {
        totalSales += Number(inv.total_amount);
        baseExempt += Number(inv.base_exempt_amount);
        baseTaxableGeneral += Number(inv.base_taxable_amount);
        taxGeneral += Number(inv.tax_amount);
        igtfAmount += Number(inv.igtf_amount);
      }

      let zNumber: number | null = null;
      if (data.reportType === 'Z') {
        const [maxZ]: any = await conn.query(
          `SELECT COALESCE(MAX(z_number), 0) + 1 as next_z 
           FROM fiscal_reports 
           WHERE cash_register_id = ? AND report_type = 'Z'`,
          [data.cashRegisterId]
        );
        zNumber = Number(maxZ[0].next_z);
      }

      // 2.5 Imprimir en impresora/emulador fiscal y consultar Memoria Fiscal si es Reporte Z
      let printerPrinted = false;
      let printerMessage = 'Generado en pantalla (sin puerto físico configurado).';
      let memoryRead = false;
      let rawMemoryDump = '';

      const hasHardware = Boolean(register.fiscal_printer_port || register.fiscal_printer_bridge_url);
      if (hasHardware) {
        const printerCfg = {
          connection: register.fiscal_printer_connection || 'SERIAL_COM',
          port: register.fiscal_printer_port || null,
          baudRate: Number(register.fiscal_printer_baud_rate || 9600),
          bridgeUrl: register.fiscal_printer_bridge_url || null,
        };
        const printCmd = data.reportType === 'Z' ? 'I0Z' : 'I0X';
        const printRes = await this.sendRawFiscalCommand(printerCfg, printCmd, false);
        printerPrinted = printRes.ok;
        printerMessage = printRes.message;

        if (data.reportType === 'Z' && printRes.ok) {
          // Consultar memoria fiscal (U0Z) para obtener el último Z Fiscal y guardarlo en BD
          const memRes = await this.sendRawFiscalCommand(printerCfg, 'U0Z', true);
          if (memRes.ok && memRes.rawResponse) {
            rawMemoryDump = memRes.rawResponse;
            memoryRead = true;
            // Parseo estándar TFHKA U0Z (campos separados por \n o \r o ;) si la impresora responde
            const cleanMem = memRes.rawResponse.replace(/[\x02\x03\x06\x15]/g, '').trim();
            const nums = cleanMem.match(/\d+(?:[.,]\d{2})?/g);
            if (nums && nums.length >= 6) {
              const parsedZ = parseInt(nums[0], 10);
              if (!Number.isNaN(parsedZ) && parsedZ > 0) zNumber = parsedZ;
            }
          }
        }
      }

      // 3. Generar cuerpo formateado del Ticket Fiscal
      const reportDate = new Date();
      const reportId = crypto.randomUUID();

      let formattedText = `========================================\n`;
      formattedText += `       ${register.company_name}\n`;
      formattedText += `           RIF: ${register.company_rif}\n`;
      formattedText += `    ${register.branch_name}\n`;
      formattedText += `========================================\n`;
      formattedText += `REPORTE FISCAL ${data.reportType === 'Z' ? 'Z (CIERRE DIARIO)' : 'X (CORTE PARCIAL)'}\n`;
      if (data.reportType === 'Z') {
        formattedText += `NUMERO REPORTE Z: Z-${zNumber?.toString().padStart(4, '0')}\n`;
      }
      formattedText += `CAJA REGISTRADORA: ${register.code} (${register.name})\n`;
      formattedText += `SERIAL IMPRESORA : ${register.fiscal_printer_serial || 'VIRTUAL-FISCAL-VE'}\n`;
      formattedText += `FECHA Y HORA     : ${reportDate.toLocaleDateString('es-VE')} ${reportDate.toLocaleTimeString('es-VE')}\n`;
      formattedText += `----------------------------------------\n`;
      formattedText += `PRIMERA FACTURA  : ${firstInvoiceNumber}\n`;
      formattedText += `ULTIMA FACTURA   : ${lastInvoiceNumber}\n`;
      formattedText += `CANT. DOCUMENTOS : ${invoicesCount}\n`;
      formattedText += `----------------------------------------\n`;
      formattedText += `VENTAS EXENTAS (E): $ ${baseExempt.toFixed(2)}\n`;
      formattedText += `BASE IMPONIBLE (G): $ ${baseTaxableGeneral.toFixed(2)}\n`;
      formattedText += `IMPUESTO IVA (16%): $ ${taxGeneral.toFixed(2)}\n`;
      formattedText += `IMPUESTO IGTF (3%): $ ${igtfAmount.toFixed(2)}\n`;
      formattedText += `----------------------------------------\n`;
      formattedText += `TOTAL VENTAS BRUTAS: $ ${totalSales.toFixed(2)}\n`;
      formattedText += `========================================\n`;
      formattedText += `       MEMORIA FISCAL AUDITADA\n`;
      formattedText += `========================================\n`;

      if (rawMemoryDump) {
        formattedText += `\n[MEMORIA FISCAL U0Z]\n${rawMemoryDump}\n`;
      }

      // 4. Guardar en base de datos si es Reporte Z (o registrar X para auditoría)
      await conn.query(
        `INSERT INTO fiscal_reports (
          id, cash_register_id, branch_id, shift_id, user_id,
          report_type, z_number, report_date, first_invoice_number,
          last_invoice_number, invoices_count, base_exempt_amount,
          base_taxable_general, tax_general_amount, base_taxable_reduced,
          tax_reduced_amount, igtf_amount, total_sales_amount, raw_content
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, 0.00, ?, ?, ?)`,
        [
          reportId,
          data.cashRegisterId,
          data.branchId,
          data.shiftId || null,
          userId,
          data.reportType,
          zNumber,
          reportDate,
          firstInvoiceNumber,
          lastInvoiceNumber,
          invoicesCount,
          baseExempt,
          baseTaxableGeneral,
          taxGeneral,
          igtfAmount,
          totalSales,
          formattedText,
        ]
      );

      return {
        id: reportId,
        reportType: data.reportType,
        zNumber,
        cashRegisterCode: register.code,
        fiscalPrinterSerial: register.fiscal_printer_serial || 'VIRTUAL-FISCAL-VE',
        reportDate: reportDate.toISOString(),
        invoicesCount,
        firstInvoiceNumber,
        lastInvoiceNumber,
        baseExempt: Number(baseExempt.toFixed(2)),
        baseTaxableGeneral: Number(baseTaxableGeneral.toFixed(2)),
        taxGeneral: Number(taxGeneral.toFixed(2)),
        igtfAmount: Number(igtfAmount.toFixed(2)),
        totalSales: Number(totalSales.toFixed(2)),
        formattedText,
        printerPrinted,
        printerMessage,
        memoryRead,
      };
    });
  }

  /**
   * Obtiene el historial de Reportes Z diarios emitidos
   */
  static async getFiscalReportsHistory(companyId: string, branchId: string) {
    const rows = await query<any>(
      `SELECT fr.*, cr.code as cash_register_code, cr.name as cash_register_name,
              u.full_name as cashier_name
       FROM fiscal_reports fr
       INNER JOIN cash_registers cr ON fr.cash_register_id = cr.id
       INNER JOIN branches b ON fr.branch_id = b.id
       INNER JOIN users u ON fr.user_id = u.id
       WHERE b.company_id = ? AND fr.branch_id = ?
       ORDER BY fr.report_date DESC LIMIT 50`,
      [companyId, branchId]
    );

    return rows.map((r) => ({
      id: r.id,
      reportType: r.report_type,
      zNumber: r.z_number,
      cashRegisterCode: r.cash_register_code,
      cashRegisterName: r.cash_register_name,
      cashierName: r.cashier_name,
      reportDate: r.report_date,
      invoicesCount: r.invoices_count,
      firstInvoiceNumber: r.first_invoice_number,
      lastInvoiceNumber: r.last_invoice_number,
      baseExempt: Number(r.base_exempt_amount),
      baseTaxableGeneral: Number(r.base_taxable_general),
      taxGeneral: Number(r.tax_general_amount),
      igtfAmount: Number(r.igtf_amount),
      totalSales: Number(r.total_sales_amount),
      rawContent: r.raw_content,
    }));
  }

  /**
   * Obtiene un reporte fiscal X/Z específico por ID para generar su comprobante PDF
   */
  static async getFiscalReportById(companyId: string, reportId: string) {
    const rows = await query<any>(
      `SELECT fr.*, cr.code as cash_register_code, cr.name as cash_register_name,
              cr.fiscal_printer_serial, u.full_name as cashier_name
       FROM fiscal_reports fr
       INNER JOIN cash_registers cr ON fr.cash_register_id = cr.id
       INNER JOIN branches b ON fr.branch_id = b.id
       INNER JOIN users u ON fr.user_id = u.id
       WHERE fr.id = ? AND b.company_id = ?
       LIMIT 1`,
      [reportId, companyId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      reportType: r.report_type,
      zNumber: r.z_number,
      cashRegisterCode: r.cash_register_code,
      cashRegisterName: r.cash_register_name,
      fiscalPrinterSerial: r.fiscal_printer_serial,
      cashierName: r.cashier_name,
      reportDate: r.report_date,
      invoicesCount: r.invoices_count,
      firstInvoiceNumber: r.first_invoice_number,
      lastInvoiceNumber: r.last_invoice_number,
      baseExempt: Number(r.base_exempt_amount || 0),
      baseTaxableGeneral: Number(r.base_taxable_general || 0),
      taxGeneral: Number(r.tax_general_amount || 0),
      igtfAmount: Number(r.igtf_amount || 0),
      totalSales: Number(r.total_sales_amount || 0),
      rawContent: r.raw_content,
    };
  }

  /**
   * Obtiene la lista de turnos cerrados para auditoría y verificación por supervisores / tesorería
   */
  static async getShiftsForAudit(companyId: string, filters: {
    branchId?: string;
    verificationStatus?: string;
    hasDiscrepancy?: boolean | string;
    startDate?: string;
    endDate?: string;
  }) {
    let sql = `
      SELECT cs.*,
             cr.code as cash_register_code, cr.name as cash_register_name,
             b.name as branch_name,
             u.full_name as cashier_name,
             u_ver.full_name as verified_by_name,
             (SELECT COUNT(*) FROM sales_invoices si WHERE si.shift_id = cs.id) as sales_count,
             (SELECT COALESCE(SUM(CASE WHEN si.currency = 'VES' THEN ROUND(si.total_amount / NULLIF(si.exchange_rate, 0), 2) ELSE si.total_amount END), 0) FROM sales_invoices si WHERE si.shift_id = cs.id AND si.status <> 'ANNULLED') as total_sales_usd,
             (SELECT COALESCE(SUM(CASE WHEN si.currency = 'USD' THEN ROUND(si.total_amount * si.exchange_rate, 2) ELSE si.total_amount END), 0) FROM sales_invoices si WHERE si.shift_id = cs.id AND si.status <> 'ANNULLED') as total_sales_ves,
             (SELECT COUNT(*) FROM cash_shift_deposits csd WHERE csd.shift_id = cs.id) as deposits_count,
             (SELECT COALESCE(SUM(csd.amount), 0) FROM cash_shift_deposits csd WHERE csd.shift_id = cs.id AND csd.currency = 'USD') as total_deposited_usd,
             (SELECT COALESCE(SUM(csd.amount), 0) FROM cash_shift_deposits csd WHERE csd.shift_id = cs.id AND csd.currency = 'VES') as total_deposited_ves
      FROM cash_shifts cs
      INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
      INNER JOIN branches b ON cs.branch_id = b.id
      INNER JOIN users u ON cs.user_id = u.id
      LEFT JOIN users u_ver ON cs.verified_by_user_id = u_ver.id
      WHERE b.company_id = ? AND cs.status = 'CLOSED'
    `;
    const params: any[] = [companyId];

    if (filters.branchId) {
      sql += ` AND cs.branch_id = ?`;
      params.push(filters.branchId);
    }
    if (filters.verificationStatus && filters.verificationStatus !== 'ALL') {
      sql += ` AND cs.verification_status = ?`;
      params.push(filters.verificationStatus);
    }
    if (filters.hasDiscrepancy !== undefined && filters.hasDiscrepancy !== '') {
      const hasD = String(filters.hasDiscrepancy) === 'true' || filters.hasDiscrepancy === true;
      sql += ` AND cs.has_discrepancy = ?`;
      params.push(hasD ? 1 : 0);
    }
    if (filters.startDate) {
      sql += ` AND cs.closed_at >= ?`;
      params.push(`${filters.startDate} 00:00:00`);
    }
    if (filters.endDate) {
      sql += ` AND cs.closed_at <= ?`;
      params.push(`${filters.endDate} 23:59:59`);
    }

    sql += ` ORDER BY cs.closed_at DESC LIMIT 100`;
    const rows = await query<any>(sql, params);

    return rows.map((r) => ({
      id: r.id,
      cashRegisterId: r.cash_register_id,
      cashRegisterCode: r.cash_register_code,
      cashRegisterName: r.cash_register_name,
      branchId: r.branch_id,
      branchName: r.branch_name,
      cashierId: r.user_id,
      cashierName: r.cashier_name,
      openedAt: r.opened_at,
      closedAt: r.closed_at,
      initialCashUSD: Number(r.initial_cash_usd || 0),
      initialCashVES: Number(r.initial_cash_ves || 0),
      finalCashUSDExpected: Number(r.final_cash_usd_expected || 0),
      finalCashVESExpected: Number(r.final_cash_ves_expected || 0),
      finalCashUSDCounted: Number(r.final_cash_usd_counted || 0),
      finalCashVESCounted: Number(r.final_cash_ves_counted || 0),
      differenceUSD: Number(r.difference_usd || 0),
      differenceVES: Number(r.difference_ves || 0),
      hasDiscrepancy: Boolean(r.has_discrepancy),
      auditReportText: r.audit_report_text || null,
      verificationStatus: r.verification_status || 'PENDING',
      verifiedByUserId: r.verified_by_user_id || null,
      verifiedByName: r.verified_by_name || null,
      verifiedAt: r.verified_at || null,
      verificationNotes: r.verification_notes || null,
      notes: r.notes || null,
      salesCount: Number(r.sales_count || 0),
      totalSalesUSD: Number(r.total_sales_usd || 0),
      totalSalesVES: Number(r.total_sales_ves || 0),
      depositsCount: Number(r.deposits_count || 0),
      totalDepositedUSD: Number(r.total_deposited_usd || 0),
      totalDepositedVES: Number(r.total_deposited_ves || 0),
    }));
  }

  /**
   * Obtiene la auditoría completa de un turno de caja: arqueo, ventas por método, movimientos, facturas y depósitos
   */
  static async getShiftAuditDetails(shiftId: string, companyId: string) {
    const shift = await this.getShiftById(companyId, shiftId);
    if (!shift) {
      throw new Error('Turno de caja no encontrado');
    }

    // Métodos de pago agrupados
    const paymentRows = await query<any>(
      `SELECT sp.method, COUNT(sp.id) as tx_count,
              SUM(sp.amount_usd) as total_usd,
              SUM(sp.amount_ves) as total_ves
       FROM sales_invoices si
       INNER JOIN sales_payments sp ON si.id = sp.invoice_id
       WHERE si.shift_id = ? AND si.status <> 'ANNULLED'
       GROUP BY sp.method
       ORDER BY sp.method ASC`,
      [shiftId]
    );

    // Movimientos de caja manuales
    const movements = await query<any>(
      `SELECT cm.*, u.full_name as user_name
       FROM cash_movements cm
       INNER JOIN users u ON cm.user_id = u.id
       WHERE cm.shift_id = ?
       ORDER BY cm.created_at ASC`,
      [shiftId]
    );

    // Depósitos bancarios vinculados
    const deposits = await query<any>(
      `SELECT csd.*, ba.account_number, ba.currency as account_currency,
              b.name as bank_name, u.full_name as user_name
       FROM cash_shift_deposits csd
       INNER JOIN bank_accounts ba ON csd.bank_account_id = ba.id
       INNER JOIN banks b ON ba.bank_id = b.id
       INNER JOIN users u ON csd.user_id = u.id
       WHERE csd.shift_id = ?
       ORDER BY csd.created_at ASC`,
      [shiftId]
    );

    // Notificaciones de discrepancia
    const notifications = await query<any>(
      `SELECT can.*, u_cashier.full_name as cashier_name, u_res.full_name as resolved_by_name
       FROM cash_audit_notifications can
       INNER JOIN users u_cashier ON can.cashier_user_id = u_cashier.id
       LEFT JOIN users u_res ON can.resolved_by_user_id = u_res.id
       WHERE can.shift_id = ?
       ORDER BY can.created_at DESC`,
      [shiftId]
    );

    // Facturas del turno
    const invoices = await query<any>(
      `SELECT si.id, si.invoice_number,
              CASE WHEN si.currency = 'VES' THEN ROUND(si.total_amount / NULLIF(si.exchange_rate, 0), 2) ELSE si.total_amount END as total_usd,
              CASE WHEN si.currency = 'VES' THEN si.total_amount ELSE ROUND(si.total_amount * si.exchange_rate, 2) END as total_ves,
              si.status,
              si.created_at, c.name as client_name, CONCAT(c.doc_type, '-', c.doc_number) as client_tax_id
       FROM sales_invoices si
       LEFT JOIN customers c ON si.customer_id = c.id
       WHERE si.shift_id = ?
       ORDER BY si.created_at ASC`,
      [shiftId]
    );

    return {
      shift,
      paymentsBreakdown: paymentRows.map((p) => ({
        method: p.method,
        txCount: Number(p.tx_count || 0),
        totalUSD: Number(p.total_usd || 0),
        totalVES: Number(p.total_ves || 0),
      })),
      movements: movements.map((m) => ({
        id: m.id,
        type: m.type,
        currency: m.currency,
        amount: Number(m.amount),
        reason: m.reason,
        userName: m.user_name,
        createdAt: m.created_at,
      })),
      deposits: deposits.map((d) => ({
        id: d.id,
        bankAccountId: d.bank_account_id,
        bankName: d.bank_name,
        accountNumber: d.account_number,
        accountCurrency: d.account_currency,
        depositType: d.deposit_type,
        amount: Number(d.amount),
        currency: d.currency,
        depositDate: d.deposit_date,
        referenceNumber: d.reference_number,
        notes: d.notes,
        userName: d.user_name,
        createdAt: d.created_at,
      })),
      notifications: notifications.map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        discrepancyUSD: Number(n.discrepancy_usd || 0),
        discrepancyVES: Number(n.discrepancy_ves || 0),
        isResolved: Boolean(n.is_resolved),
        cashierName: n.cashier_name,
        resolvedByName: n.resolved_by_name || null,
        resolvedAt: n.resolved_at || null,
        createdAt: n.created_at,
      })),
      invoices: invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        totalUSD: Number(inv.total_usd),
        totalVES: Number(inv.total_ves),
        status: inv.status,
        createdAt: inv.created_at,
        clientName: inv.client_name || 'Cliente Ocasional',
        clientTaxId: inv.client_tax_id || '',
      })),
    };
  }

  /**
   * Dictamina y verifica el arqueo de un turno de caja
   */
  static async verifyShift(shiftId: string, companyId: string, userId: string, data: VerifyCashShiftInput) {
    const shift = await this.getShiftById(companyId, shiftId);
    if (!shift) {
      throw new Error('Turno de caja no encontrado');
    }

    if (shift.verificationStatus === 'DEPOSITED') {
      throw new Error('El turno ya fue depositado en cuentas bancarias y su estado es definitivo.');
    }

    await query(
      `UPDATE cash_shifts SET
        verification_status = ?,
        verified_by_user_id = ?,
        verified_at = CURRENT_TIMESTAMP(),
        verification_notes = ?
       WHERE id = ?`,
      [data.status, userId, data.notes || null, shiftId]
    );

    if (data.resolveNotification) {
      await query(
        `UPDATE cash_audit_notifications SET
          is_resolved = 1,
          resolved_by_user_id = ?,
          resolved_at = CURRENT_TIMESTAMP()
         WHERE shift_id = ?`,
        [userId, shiftId]
      );
    }

    return {
      shiftId,
      verificationStatus: data.status,
      verifiedByUserId: userId,
      verifiedAt: new Date().toISOString(),
      notes: data.notes || null,
    };
  }

  /**
   * Registra los depósitos bancarios de un turno (efectivo y transacciones electrónicas)
   * Creando movimientos bancarios conciliables y actualizando el saldo de las cuentas
   */
  static async registerShiftDeposits(shiftId: string, companyId: string, userId: string, data: DepositCashShiftInput) {
    return await withTransaction(async (conn) => {
      const [shiftRows]: any = await conn.query(
        `SELECT cs.*, cr.code as cash_register_code FROM cash_shifts cs
         INNER JOIN cash_registers cr ON cs.cash_register_id = cr.id
         INNER JOIN branches b ON cs.branch_id = b.id
         WHERE cs.id = ? AND b.company_id = ?`,
        [shiftId, companyId]
      );

      if (!shiftRows || shiftRows.length === 0) {
        throw new Error('Turno de caja no encontrado');
      }

      const shift = shiftRows[0];

      if (shift.verification_status === 'DEPOSITED') {
        throw new Error('Este turno de caja ya tiene sus depósitos bancarios registrados en su totalidad y no permite nuevos depósitos.');
      }

      const createdDeposits: any[] = [];

      for (const item of data.deposits) {
        if (!item.amount || item.amount <= 0) continue;

        // 1. Obtener y bloquear cuenta bancaria
        const [accRows]: any = await conn.query(
          `SELECT id, current_balance, currency FROM bank_accounts WHERE id = ? AND company_id = ? FOR UPDATE`,
          [item.bankAccountId, companyId]
        );

        if (!accRows || accRows.length === 0) {
          throw new Error(`Cuenta bancaria no encontrada o no pertenece a la empresa`);
        }

        const acc = accRows[0];
        const newBalance = Number((Number(acc.current_balance) + item.amount).toFixed(2));

        // 2. Actualizar saldo en cuenta bancaria
        await conn.query(
          `UPDATE bank_accounts SET current_balance = ? WHERE id = ?`,
          [newBalance, acc.id]
        );

        // 3. Crear movimiento bancario para conciliación
        const movementId = crypto.randomUUID();
        const concept = `Depósito Turno POS #${shift.id.slice(0, 8)} (${item.depositType}): ${item.notes || 'Arqueo de caja'}`;
        await conn.query(
          `INSERT INTO bank_movements (
            id, account_id, user_id, movement_type, amount, balance_after,
            movement_date, reference_number, concept, is_reconciled
          ) VALUES (?, ?, ?, 'DEPOSIT', ?, ?, ?, ?, ?, 0)`,
          [
            movementId,
            acc.id,
            userId,
            item.amount,
            newBalance,
            item.depositDate || new Date().toISOString().slice(0, 10),
            item.referenceNumber || null,
            concept,
          ]
        );

        // 4. Registrar en cash_shift_deposits
        const depositId = crypto.randomUUID();
        await conn.query(
          `INSERT INTO cash_shift_deposits (
            id, shift_id, company_id, bank_account_id, user_id,
            deposit_type, amount, currency, deposit_date,
            reference_number, notes, bank_movement_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            depositId,
            shift.id,
            companyId,
            acc.id,
            userId,
            item.depositType,
            item.amount,
            item.currency,
            item.depositDate || new Date().toISOString().slice(0, 10),
            item.referenceNumber || null,
            item.notes || null,
            movementId,
          ]
        );

        createdDeposits.push({
          id: depositId,
          bankMovementId: movementId,
          bankAccountId: acc.id,
          amount: item.amount,
          currency: item.currency,
          newBalance,
        });

        // Contabilización automática del depósito bancario de cierre de caja
        try {
          await AccountingAutoPostingService.postCashShiftDeposit(conn, depositId, userId);
        } catch (accErr: any) {
          console.error('[AutoPosting] Error contabilizando depósito de caja:', accErr.message);
        }
      }

      // Actualizar status del turno a 'DEPOSITED' permanentemente
      await conn.query(
        `UPDATE cash_shifts 
         SET verification_status = 'DEPOSITED',
             verified_by_user_id = COALESCE(verified_by_user_id, ?),
             verified_at = COALESCE(verified_at, CURRENT_TIMESTAMP())
         WHERE id = ?`,
        [userId, shift.id]
      );

      return {
        shiftId: shift.id,
        deposits: createdDeposits,
      };
    });
  }

  /**
   * Obtiene alertas / notificaciones de auditoría de arqueos para personal autorizado
   */
  static async getCashAuditNotifications(companyId: string, onlyUnresolved = true) {
    let sql = `
      SELECT can.*,
             cr.code as cash_register_code, cr.name as cash_register_name,
             b.name as branch_name,
             u_cashier.full_name as cashier_name,
             u_res.full_name as resolved_by_name
      FROM cash_audit_notifications can
      INNER JOIN branches b ON can.branch_id = b.id
      INNER JOIN cash_registers cr ON can.cash_register_id = cr.id
      INNER JOIN users u_cashier ON can.cashier_user_id = u_cashier.id
      LEFT JOIN users u_res ON can.resolved_by_user_id = u_res.id
      WHERE can.company_id = ?
    `;
    const params: any[] = [companyId];
    if (onlyUnresolved) {
      sql += ` AND can.is_resolved = 0`;
    }
    sql += ` ORDER BY can.created_at DESC LIMIT 50`;
    const rows = await query<any>(sql, params);

    return rows.map((r) => ({
      id: r.id,
      shiftId: r.shift_id,
      cashRegisterId: r.cash_register_id,
      cashRegisterCode: r.cash_register_code,
      cashRegisterName: r.cash_register_name,
      branchId: r.branch_id,
      branchName: r.branch_name,
      cashierId: r.cashier_user_id,
      cashierName: r.cashier_name,
      discrepancyUSD: Number(r.discrepancy_usd || 0),
      discrepancyVES: Number(r.discrepancy_ves || 0),
      title: r.title,
      message: r.message,
      isResolved: Boolean(r.is_resolved),
      resolvedByUserId: r.resolved_by_user_id || null,
      resolvedByName: r.resolved_by_name || null,
      resolvedAt: r.resolved_at || null,
      createdAt: r.created_at,
    }));
  }

  /**
   * Resuelve una notificación de discrepancia de auditoría
   */
  static async resolveDiscrepancyNotification(notificationId: string, companyId: string, userId: string, resolutionNotes?: string) {
    const [notifRows]: any = await query(
      `SELECT * FROM cash_audit_notifications WHERE id = ? AND company_id = ?`,
      [notificationId, companyId]
    );
    if (!notifRows || notifRows.length === 0) {
      throw new Error('Notificación de discrepancia no encontrada');
    }

    await query(
      `UPDATE cash_audit_notifications SET
        is_resolved = 1,
        resolved_by_user_id = ?,
        resolved_at = CURRENT_TIMESTAMP()
       WHERE id = ?`,
      [userId, notificationId]
    );

    const notif = notifRows[0];
    if (notif.shift_id && resolutionNotes) {
      await query(
        `UPDATE cash_shifts SET
          verification_notes = CONCAT(COALESCE(verification_notes, ''), '\n[Resolución Notificación]: ', ?)
         WHERE id = ?`,
        [resolutionNotes, notif.shift_id]
      );
    }

    return { id: notificationId, isResolved: true, resolvedAt: new Date().toISOString() };
  }

  /**
   * Elimina un turno de caja que no registró ventas ni depósitos bancarios
   */
  static async deleteShiftWithoutSales(companyId: string, shiftId: string) {
    const shift = await this.getShiftById(companyId, shiftId);
    if (!shift) {
      throw new Error('Turno de caja no encontrado');
    }

    // 1. Verificar si existen facturas / ventas registradas en el turno
    const invoiceRows: any = await query(
      `SELECT COUNT(*) as count FROM sales_invoices WHERE shift_id = ?`,
      [shiftId]
    );
    const invoiceCount = Number(invoiceRows[0]?.count || 0);
    if (invoiceCount > 0) {
      throw new Error(`No se puede eliminar el turno porque posee ${invoiceCount} venta(s) registrada(s).`);
    }

    // 2. Verificar si existen depósitos bancarios asociados
    const depositRows: any = await query(
      `SELECT COUNT(*) as count FROM cash_shift_deposits WHERE shift_id = ?`,
      [shiftId]
    );
    const depositCount = Number(depositRows[0]?.count || 0);
    if (depositCount > 0) {
      throw new Error('No se puede eliminar el turno porque posee depósitos bancarios registrados.');
    }

    // 3. Eliminar notificaciones de auditoría y movimientos de efectivo del turno
    await query(`DELETE FROM cash_audit_notifications WHERE shift_id = ?`, [shiftId]);
    await query(`DELETE FROM cash_movements WHERE shift_id = ?`, [shiftId]);

    // 4. Eliminar el registro del turno de caja
    await query(`DELETE FROM cash_shifts WHERE id = ?`, [shiftId]);

    return { success: true };
  }
}

