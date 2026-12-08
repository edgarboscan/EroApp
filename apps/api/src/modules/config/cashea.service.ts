import crypto from 'crypto';
import { query } from '../../db';
import {
  CasheaConfigInput,
  CasheaConfigPublic,
  CasheaVerifyOrderInput,
} from '@ero/shared';

const MASKED_SECRET = '••••••••';

interface CasheaConfigRow {
  id: string;
  company_id: string;
  is_enabled: number;
  environment: 'SANDBOX' | 'PRODUCTION';
  api_base_url: string;
  api_key: string | null;
  api_secret: string | null;
  store_id: string | null;
  branch_code: string | null;
  webhook_secret: string | null;
  min_amount_usd: string | number;
  down_payment_percent: string | number;
  installments_count: number;
  auto_confirm_on_pos: number;
}

export class CasheaService {
  private static async getRawConfig(companyId: string): Promise<CasheaConfigRow | null> {
    const rows = await query<CasheaConfigRow>(
      `SELECT * FROM cashea_configs WHERE company_id = ? LIMIT 1`,
      [companyId]
    );
    return rows && rows.length > 0 ? rows[0] : null;
  }

  static async getConfig(companyId: string): Promise<CasheaConfigPublic> {
    const row = await this.getRawConfig(companyId);
    if (!row) {
      return {
        isEnabled: false,
        environment: 'SANDBOX',
        apiBaseUrl: 'https://api.cashea.app',
        apiKey: null,
        hasApiSecret: false,
        storeId: null,
        branchCode: null,
        hasWebhookSecret: false,
        minAmountUsd: 10,
        downPaymentPercent: 60,
        installmentsCount: 3,
        autoConfirmOnPos: true,
      };
    }

    return {
      isEnabled: Boolean(row.is_enabled),
      environment: row.environment || 'SANDBOX',
      apiBaseUrl: row.api_base_url || 'https://api.cashea.app',
      apiKey: row.api_key || null,
      hasApiSecret: Boolean(row.api_secret && row.api_secret.length > 0),
      storeId: row.store_id || null,
      branchCode: row.branch_code || null,
      hasWebhookSecret: Boolean(row.webhook_secret && row.webhook_secret.length > 0),
      minAmountUsd: Number(row.min_amount_usd ?? 10),
      downPaymentPercent: Number(row.down_payment_percent ?? 60),
      installmentsCount: Number(row.installments_count ?? 3),
      autoConfirmOnPos: Boolean(row.auto_confirm_on_pos),
    };
  }

  static async upsertConfig(companyId: string, input: CasheaConfigInput): Promise<CasheaConfigPublic> {
    const existing = await this.getRawConfig(companyId);
    const id = existing?.id || crypto.randomUUID();

    const nextApiSecret =
      input.apiSecret && input.apiSecret.trim() && input.apiSecret.trim() !== MASKED_SECRET
        ? input.apiSecret.trim()
        : existing?.api_secret || null;

    const nextWebhookSecret =
      input.webhookSecret && input.webhookSecret.trim() && input.webhookSecret.trim() !== MASKED_SECRET
        ? input.webhookSecret.trim()
        : existing?.webhook_secret || null;

    await query(
      `INSERT INTO cashea_configs (
        id, company_id, is_enabled, environment, api_base_url, api_key, api_secret,
        store_id, branch_code, webhook_secret, min_amount_usd, down_payment_percent,
        installments_count, auto_confirm_on_pos
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        is_enabled = VALUES(is_enabled),
        environment = VALUES(environment),
        api_base_url = VALUES(api_base_url),
        api_key = VALUES(api_key),
        api_secret = VALUES(api_secret),
        store_id = VALUES(store_id),
        branch_code = VALUES(branch_code),
        webhook_secret = VALUES(webhook_secret),
        min_amount_usd = VALUES(min_amount_usd),
        down_payment_percent = VALUES(down_payment_percent),
        installments_count = VALUES(installments_count),
        auto_confirm_on_pos = VALUES(auto_confirm_on_pos)`,
      [
        id,
        companyId,
        input.isEnabled ? 1 : 0,
        input.environment,
        input.apiBaseUrl.replace(/\/+$/, ''),
        input.apiKey?.trim() || null,
        nextApiSecret,
        input.storeId?.trim() || null,
        input.branchCode?.trim() || null,
        nextWebhookSecret,
        input.minAmountUsd,
        input.downPaymentPercent,
        input.installmentsCount,
        input.autoConfirmOnPos ? 1 : 0,
      ]
    );

    return this.getConfig(companyId);
  }

  static async testConnection(companyId: string) {
    const cfg = await this.getRawConfig(companyId);
    if (!cfg) {
      throw new Error('Guarde la configuración de Cashea antes de probar la conexión.');
    }

    if (cfg.environment === 'PRODUCTION' && (!cfg.api_key || !cfg.api_secret || !cfg.store_id)) {
      throw new Error('En ambiente Producción debe configurar API Key, API Secret y Store ID de Cashea.');
    }

    const baseUrl = (cfg.api_base_url || 'https://api.cashea.app').replace(/\/+$/, '');

    try {
      const res = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        headers: {
          ...(cfg.api_key ? { 'x-api-key': cfg.api_key, Authorization: `Bearer ${cfg.api_key}` } : {}),
          ...(cfg.store_id ? { 'x-store-id': cfg.store_id } : {}),
        },
        signal: AbortSignal.timeout(5000),
      });

      if (res.ok) {
        return {
          connected: true,
          environment: cfg.environment,
          status: res.status,
          message: `Conexión exitosa con Cashea (${cfg.environment}) - HTTP ${res.status}.`,
        };
      }

      if (cfg.environment === 'SANDBOX') {
        return {
          connected: true,
          environment: cfg.environment,
          status: res.status,
          message: `Modo Sandbox listo para pruebas POS (el endpoint remoto respondió HTTP ${res.status}; las validaciones en caja operarán en simulación Sandbox).`,
        };
      }

      throw new Error(`El servidor de Cashea respondió HTTP ${res.status}. Verifique credenciales y URL.`);
    } catch (err: any) {
      if (cfg.environment === 'SANDBOX') {
        return {
          connected: true,
          environment: cfg.environment,
          status: 0,
          message: `Modo Sandbox activo: listo para validar órdenes simuladas en el POS (${err.message || 'sin alcance externo'}).`,
        };
      }
      throw new Error(`No se pudo conectar con la API de Cashea (${baseUrl}): ${err.message}`);
    }
  }

  static async getPosStatus(companyId: string) {
    const cfg = await this.getConfig(companyId);
    return {
      isEnabled: cfg.isEnabled,
      environment: cfg.environment,
      minAmountUsd: cfg.minAmountUsd,
      downPaymentPercent: cfg.downPaymentPercent,
      installmentsCount: cfg.installmentsCount,
      autoConfirmOnPos: cfg.autoConfirmOnPos,
    };
  }

  static async verifyOrder(companyId: string, input: CasheaVerifyOrderInput) {
    const cfg = await this.getRawConfig(companyId);
    if (!cfg || !cfg.is_enabled) {
      throw new Error('La integración API de Cashea no está habilitada en Configuración > Medios de Pago.');
    }

    const minAmount = Number(cfg.min_amount_usd ?? 10);
    if (input.amountUsd < minAmount) {
      throw new Error(`El monto mínimo configurado para financiar con Cashea es $${minAmount.toFixed(2)} USD.`);
    }

    const downPct = Number(cfg.down_payment_percent ?? 60);
    const downPaymentUsd = Number(((input.amountUsd * downPct) / 100).toFixed(2));
    const financedAmountUsd = Number((input.amountUsd - downPaymentUsd).toFixed(2));
    const txId = crypto.randomUUID();

    if (cfg.environment === 'PRODUCTION') {
      if (!cfg.api_key || !cfg.api_secret || !cfg.store_id) {
        throw new Error('Faltan credenciales de Producción (API Key, API Secret o Store ID) en la configuración de Cashea.');
      }

      const baseUrl = (cfg.api_base_url || 'https://api.cashea.app').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/orders/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.api_key}`,
          'x-api-key': cfg.api_key,
          'x-api-secret': cfg.api_secret,
          'x-store-id': cfg.store_id,
        },
        body: JSON.stringify({
          storeId: cfg.store_id,
          branchCode: cfg.branch_code || undefined,
          orderCode: input.externalOrderCode?.trim() || undefined,
          customerDocument: input.customerDocument.trim().toUpperCase(),
          customerPhone: input.customerPhone?.trim() || undefined,
          amountUsd: input.amountUsd,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const raw = await res.json().catch(() => ({}));
      if (!res.ok) {
        await query(
          `INSERT INTO cashea_transactions (
            id, company_id, branch_id, external_order_id, customer_document, customer_phone,
            amount_usd, down_payment_usd, financed_amount_usd, status, environment, raw_response
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REJECTED', 'PRODUCTION', ?)`,
          [
            txId,
            companyId,
            input.branchId || null,
            input.externalOrderCode || null,
            input.customerDocument.trim().toUpperCase(),
            input.customerPhone || null,
            input.amountUsd,
            downPaymentUsd,
            financedAmountUsd,
            JSON.stringify(raw),
          ]
        );
        throw new Error(raw?.message || raw?.error || `Cashea rechazó la verificación (HTTP ${res.status}).`);
      }

      const externalOrderId = String(
        raw?.orderId || raw?.id || input.externalOrderCode || `CSH-${txId.slice(0, 8).toUpperCase()}`
      );

      await query(
        `INSERT INTO cashea_transactions (
          id, company_id, branch_id, external_order_id, customer_document, customer_phone,
          amount_usd, down_payment_usd, financed_amount_usd, status, environment, raw_response
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 'PRODUCTION', ?)`,
        [
          txId,
          companyId,
          input.branchId || null,
          externalOrderId,
          input.customerDocument.trim().toUpperCase(),
          input.customerPhone || null,
          input.amountUsd,
          downPaymentUsd,
          financedAmountUsd,
          JSON.stringify(raw),
        ]
      );

      return {
        verified: true,
        transactionId: txId,
        orderId: externalOrderId,
        referenceNumber: externalOrderId,
        downPaymentUsd,
        financedAmountUsd,
        installmentsCount: Number(cfg.installments_count ?? 3),
        environment: 'PRODUCTION' as const,
        message: `Orden Cashea ${externalOrderId} verificada en Producción.`,
      };
    }

    // Modo SANDBOX
    const sandboxOrderId =
      input.externalOrderCode?.trim() || `CASHEA-SBX-${txId.slice(0, 8).toUpperCase()}`;

    await query(
      `INSERT INTO cashea_transactions (
        id, company_id, branch_id, external_order_id, customer_document, customer_phone,
        amount_usd, down_payment_usd, financed_amount_usd, status, environment, raw_response
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 'SANDBOX', ?)`,
      [
        txId,
        companyId,
        input.branchId || null,
        sandboxOrderId,
        input.customerDocument.trim().toUpperCase(),
        input.customerPhone || null,
        input.amountUsd,
        downPaymentUsd,
        financedAmountUsd,
        JSON.stringify({ simulated: true, orderId: sandboxOrderId }),
      ]
    );

    return {
      verified: true,
      transactionId: txId,
      orderId: sandboxOrderId,
      referenceNumber: sandboxOrderId,
      downPaymentUsd,
      financedAmountUsd,
      installmentsCount: Number(cfg.installments_count ?? 3),
      environment: 'SANDBOX' as const,
      message: `Orden Cashea ${sandboxOrderId} aprobada en modo Sandbox.`,
    };
  }
}
