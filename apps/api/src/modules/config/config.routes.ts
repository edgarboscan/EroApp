import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  updateCompanySchema,
  companySmtpConfigSchema,
  branchSchema,
  updateBranchSchema,
  warehouseSchema,
  updateWarehouseSchema,
  updateBusinessRulesSchema,
  paymentMethodSchema,
  casheaConfigSchema,
  isSuperAdminRole,
} from '@ero/shared';
import { ConfigService } from './config.service';
import { CasheaService } from './cashea.service';
import { BcvService } from './bcv.service';
import { POSService } from '../pos/pos.service';
import { authenticate, AppEnv } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';

export const configRouter = new Hono<AppEnv>();

// ==========================================
// 1. Perfil de Empresa
// ==========================================
configRouter.get('/company', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const company = await ConfigService.getCompany(user.companyId);
    return c.json({ success: true, data: company });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'COMPANY_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.put(
  '/company',
  authenticate,
  authorize('config', 'update'),
  zValidator('json', updateCompanySchema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const message = firstIssue ? `${firstIssue.path.join('.')}: ${firstIssue.message}` : 'Error de validación en datos de empresa';
      return c.json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message,
          issues: result.error.issues,
        },
      }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    try {
      const updated = await ConfigService.updateCompany(user.companyId, input);
      return c.json({ success: true, data: updated });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'COMPANY_UPDATE_ERROR', message: error.message } }, 500);
    }
  }
);

// ==========================================
// 1.1 Configuración de Correo Electrónico (SMTP de Empresa)
// ==========================================

// GET /api/config/smtp - Obtener configuración SMTP de la empresa
configRouter.get('/smtp', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const smtpConfig = await ConfigService.getCompanySmtp(user.companyId);
    return c.json({ success: true, data: smtpConfig });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'SMTP_CONFIG_FETCH_ERROR', message: error.message } }, 500);
  }
});

// PUT /api/config/smtp - Actualizar configuración SMTP de la empresa
configRouter.put(
  '/smtp',
  authenticate,
  authorize('config', 'update'),
  zValidator('json', companySmtpConfigSchema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const message = firstIssue ? `${firstIssue.path.join('.')}: ${firstIssue.message}` : 'Error de validación en parámetros SMTP';
      return c.json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message,
          issues: result.error.issues,
        },
      }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    try {
      const updated = await ConfigService.updateCompanySmtp(user.companyId, input);
      return c.json({ success: true, data: updated });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'SMTP_CONFIG_UPDATE_ERROR', message: error.message } }, 500);
    }
  }
);

// POST /api/config/smtp/test - Probar conexión SMTP de la empresa (en vivo o parámetros provisionales)
configRouter.post('/smtp/test', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    let customParams: any = undefined;
    try {
      customParams = await c.req.json();
    } catch {}

    const result = await ConfigService.testCompanySmtp(user.companyId, customParams);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'SMTP_TEST_ERROR', message: error.message } }, 500);
  }
});

// ==========================================
// 2. Sucursales
// ==========================================
configRouter.get('/branches', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const branches = await ConfigService.getBranches(user.companyId);
    return c.json({ success: true, data: branches });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'BRANCHES_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.post(
  '/branches',
  authenticate,
  authorize('config', 'create'),
  zValidator('json', branchSchema),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    try {
      const branch = await ConfigService.createBranch(user.companyId, input);
      return c.json({ success: true, data: branch }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'BRANCH_CREATE_ERROR', message: error.message } }, 500);
    }
  }
);

configRouter.put(
  '/branches/:id',
  authenticate,
  authorize('config', 'update'),
  zValidator('json', updateBranchSchema),
  async (c) => {
    const user = c.get('user');
    const id = c.req.param('id')!;
    const input = c.req.valid('json');
    try {
      const branch = await ConfigService.updateBranch(user.companyId, id, input);
      return c.json({ success: true, data: branch });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'BRANCH_UPDATE_ERROR', message: error.message } }, 500);
    }
  }
);

configRouter.delete(
  '/branches/:id',
  authenticate,
  authorize('config', 'delete'),
  async (c) => {
    const user = c.get('user');
    const id = c.req.param('id')!;
    try {
      const result = await ConfigService.deleteBranch(user.companyId, id);
      return c.json(result);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'BRANCH_DELETE_ERROR', message: error.message } }, 500);
    }
  }
);

// ==========================================
// 3. Depósitos / Almacenes
// ==========================================
configRouter.get('/warehouses', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId');
  try {
    const warehouses = await ConfigService.getWarehouses(user.companyId, branchId);
    return c.json({ success: true, data: warehouses });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'WAREHOUSES_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.post(
  '/warehouses',
  authenticate,
  authorize('config', 'create'),
  zValidator('json', warehouseSchema, (result, c) => {
    if (!result.success) {
      const messages = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ');
      return c.json({ success: false, error: { code: 'VALIDATION_ERROR', message: messages } }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    try {
      const warehouse = await ConfigService.createWarehouse(user.companyId, input);
      return c.json({ success: true, data: warehouse }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'WAREHOUSE_CREATE_ERROR', message: error.message } }, 500);
    }
  }
);

configRouter.put(
  '/warehouses/:id',
  authenticate,
  authorize('config', 'update'),
  zValidator('json', updateWarehouseSchema, (result, c) => {
    if (!result.success) {
      const messages = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ');
      return c.json({ success: false, error: { code: 'VALIDATION_ERROR', message: messages } }, 400);
    }
  }),
  async (c) => {
    const user = c.get('user');
    const id = c.req.param('id')!;
    const input = c.req.valid('json');
    try {
      const warehouse = await ConfigService.updateWarehouse(user.companyId, id, input);
      return c.json({ success: true, data: warehouse });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'WAREHOUSE_UPDATE_ERROR', message: error.message } }, 500);
    }
  }
);

configRouter.delete(
  '/warehouses/:id',
  authenticate,
  authorize('config', 'delete'),
  async (c) => {
    const user = c.get('user');
    const id = c.req.param('id')!;
    try {
      const result = await ConfigService.deleteWarehouse(user.companyId, id);
      return c.json(result);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'WAREHOUSE_DELETE_ERROR', message: error.message } }, 500);
    }
  }
);

// ==========================================
// 4. Reglas de Negocio
// ==========================================
configRouter.get('/business-rules', authenticate, async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId');
  try {
    const rules = await ConfigService.getBusinessRules(user.companyId, branchId);
    return c.json({ success: true, data: rules });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'BUSINESS_RULES_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.put(
  '/business-rules',
  authenticate,
  authorize('config', 'update'),
  zValidator('json', updateBusinessRulesSchema),
  async (c) => {
    const user = c.get('user');
    const input = c.req.valid('json');
    try {
      const rules = await ConfigService.updateBusinessRules(user.companyId, input);
      return c.json({ success: true, data: rules });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'BUSINESS_RULES_UPDATE_ERROR', message: error.message } }, 500);
    }
  }
);

// ==========================================
// 5. Usuarios y Roles
// ==========================================
configRouter.get('/users', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const users = await ConfigService.getUsers(user.companyId);
    return c.json({ success: true, data: users });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'USERS_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.post('/users', authenticate, authorize('config', 'write'), async (c) => {
  const user = c.get('user');
  try {
    const body = await c.req.json();
    const newUser = await ConfigService.createUser(user.companyId, body);
    return c.json({ success: true, data: newUser }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'USER_CREATE_ERROR', message: error.message } }, 400);
  }
});

configRouter.put('/users/:id', authenticate, authorize('config', 'write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const body = await c.req.json();
    const updated = await ConfigService.updateUser(id, user.companyId, body);
    return c.json({ success: true, data: updated });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'USER_UPDATE_ERROR', message: error.message } }, 400);
  }
});

configRouter.patch('/users/:id/status', authenticate, authorize('config', 'write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const body = await c.req.json();
    const result = await ConfigService.toggleUserStatus(id, user.companyId, body.isActive);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'USER_STATUS_ERROR', message: error.message } }, 400);
  }
});

configRouter.get('/roles', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const roles = await ConfigService.getRoles(user.companyId);
    return c.json({ success: true, data: roles });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ROLES_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.get('/permissions', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const permissions = await ConfigService.getPermissions(user.companyId);
    return c.json({ success: true, data: permissions });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PERMISSIONS_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.post('/roles', authenticate, authorize('config', 'write'), async (c) => {
  const user = c.get('user');
  try {
    const body = await c.req.json();
    const newRole = await ConfigService.createRole(user.companyId, body);
    return c.json({ success: true, data: newRole }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ROLE_CREATE_ERROR', message: error.message } }, 400);
  }
});

configRouter.put('/roles/:id', authenticate, authorize('config', 'write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const body = await c.req.json();
    const updated = await ConfigService.updateRole(id, user.companyId, body);
    return c.json({ success: true, data: updated });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ROLE_UPDATE_ERROR', message: error.message } }, 400);
  }
});

// ==========================================
// 6. Tasa de Cambio Oficial (BCV / Sistema)
// ==========================================
configRouter.get('/exchange-rate', authenticate, async (c) => {
  const user = c.get('user');
  try {
    const rateData = await ConfigService.getExchangeRate(user.companyId);
    return c.json({ success: true, data: rateData });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'RATE_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.get('/exchange-rate/history', authenticate, async (c) => {
  const user = c.get('user');
  try {
    const limit = Number(c.req.query('limit')) || 50;
    const history = await ConfigService.getExchangeRateHistory(user.companyId, limit);
    return c.json({ success: true, data: history });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'RATE_HISTORY_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.get('/exchange-rate/by-date', authenticate, async (c) => {
  const user = c.get('user');
  const targetDate = c.req.query('date') || new Date().toISOString().split('T')[0];
  try {
    const rate = await ConfigService.getExchangeRateForDate(user.companyId, targetDate);
    return c.json({ success: true, data: { rate, targetDate } });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'RATE_BY_DATE_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.put('/exchange-rate', authenticate, async (c) => {
  const user = c.get('user');
  // Validar permisos: solo usuarios autorizados pueden modificar la tasa oficial
  const isSuperAdmin = isSuperAdminRole(user.role);
  const hasRatePerm = user.permissions.includes('pricing.exchange_rate') ||
                      user.permissions.includes('pricing.bulk_update') ||
                      user.permissions.includes('config.write');

  if (!isSuperAdmin && !hasRatePerm) {
    return c.json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'No cuenta con permisos autorizados para modificar la tasa de cambio oficial' }
    }, 403);
  }

  try {
    const body = await c.req.json();
    const result = await ConfigService.updateExchangeRate(
      user.companyId,
      body,
      user.sub,
      user.username
    );
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'RATE_UPDATE_ERROR', message: error.message } }, 400);
  }
});

// ==========================================
// 6.1 Consulta y Sincronización en Vivo del BCV
// ==========================================
configRouter.get('/exchange-rate/auto-sync', authenticate, async (c) => {
  const user = c.get('user');
  try {
    const enabled = await ConfigService.getAutoSyncBcv(user.companyId);
    return c.json({ success: true, autoSyncBcv: enabled });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'AUTO_SYNC_FETCH_ERROR', message: error.message } }, 500);
  }
});

configRouter.put('/exchange-rate/auto-sync', authenticate, async (c) => {
  const user = c.get('user');
  const isSuperAdmin = isSuperAdminRole(user.role);
  const hasRatePerm =
    user.permissions.includes('pricing.exchange_rate') ||
    user.permissions.includes('pricing.bulk_update') ||
    user.permissions.includes('config.write');

  if (!isSuperAdmin && !hasRatePerm) {
    return c.json(
      {
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'No cuenta con permisos autorizados para modificar la configuración de sincronización de tasa',
        },
      },
      403
    );
  }

  try {
    const body = await c.req.json();
    const enabled = Boolean(body.enabled !== false);
    await ConfigService.setAutoSyncBcv(user.companyId, enabled);
    return c.json({ success: true, autoSyncBcv: enabled });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'AUTO_SYNC_UPDATE_ERROR', message: error.message } }, 400);
  }
});

configRouter.get('/exchange-rate/bcv-live', authenticate, async (c) => {
  const user = c.get('user');
  const force = c.req.query('force') === 'true';
  const isAutoCheck = c.req.query('auto') === 'true';

  try {
    const autoSyncEnabled = await ConfigService.getAutoSyncBcv(user.companyId);

    if (isAutoCheck && !autoSyncEnabled) {
      return c.json({
        success: false,
        autoSyncDisabled: true,
        message: 'La sincronización automática de la tasa BCV está desactivada en la empresa',
      });
    }

    const bcvData = await BcvService.getOfficialRate(force);
    const currentRateData = await ConfigService.getExchangeRate(user.companyId);

    const difference = Number((bcvData.rate - currentRateData.rate).toFixed(4));
    const needsUpdate = Math.abs(difference) > 0.0001;

    return c.json({
      success: true,
      data: {
        bcvRate: bcvData.rate,
        bcvEffectiveDate: bcvData.effectiveDate,
        bcvFormattedDate: bcvData.formattedDate,
        currentSystemRate: currentRateData.rate,
        difference,
        needsUpdate,
        source: bcvData.source,
        fetchedAt: bcvData.fetchedAt,
      },
    });
  } catch (error: any) {
    const autoSyncEnabled = await ConfigService.getAutoSyncBcv(user.companyId).catch(() => true);
    
    // Si la actualización automática está activada, registrar formalmente la notificación con el motivo del fallo
    if (autoSyncEnabled) {
      await ConfigService.recordBcvSyncFailure(user.companyId, error.message).catch(() => {});
    }

    return c.json(
      {
        success: false,
        error: {
          code: 'BCV_FETCH_ERROR',
          message: error.message,
          reason: error.message,
          autoSyncEnabled,
        },
      },
      502
    );
  }
});

configRouter.post('/exchange-rate/sync-bcv', authenticate, async (c) => {
  const user = c.get('user');
  const isSuperAdmin = isSuperAdminRole(user.role);
  const hasRatePerm =
    user.permissions.includes('pricing.exchange_rate') ||
    user.permissions.includes('pricing.bulk_update') ||
    user.permissions.includes('config.write');

  if (!isSuperAdmin && !hasRatePerm) {
    return c.json(
      {
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'No cuenta con permisos autorizados para sincronizar la tasa de cambio oficial',
        },
      },
      403
    );
  }

  try {
    const bcvData = await BcvService.getOfficialRate();
    const notes = 'Sincronización automática desde la página oficial del Banco Central de Venezuela (BCV)';

    const result = await ConfigService.updateExchangeRate(
      user.companyId,
      {
        rate: bcvData.rate,
        source: bcvData.source,
        effectiveDate: bcvData.effectiveDate,
        notes,
      },
      user.sub,
      user.username
    );

    return c.json({
      success: true,
      data: {
        ...result,
        bcvFormattedDate: bcvData.formattedDate,
        notes,
      },
    });
  } catch (error: any) {
    return c.json(
      { success: false, error: { code: 'BCV_SYNC_ERROR', message: error.message } },
      500
    );
  }
});

// ==========================================
// 7. Medios de Pago (Configuración)
// ==========================================
configRouter.get('/payment-methods', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  const all = c.req.query('all') !== 'false';
  try {
    const methods = await POSService.getPaymentMethods(user.companyId, !all);
    return c.json({ success: true, data: methods });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYMENT_METHODS_FETCH_FAILED', message: error.message } }, 500);
  }
});

configRouter.post('/payment-methods', authenticate, authorize('config', 'create'), async (c) => {
  const user = c.get('user');
  try {
    const body = await c.req.json();
    const parsed = paymentMethodSchema.parse(body);
    const method = await POSService.createPaymentMethod(user.companyId, parsed);
    return c.json({ success: true, data: method }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYMENT_METHOD_CREATE_FAILED', message: error.message } }, 400);
  }
});

configRouter.put('/payment-methods/:id', authenticate, authorize('config', 'update'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const body = await c.req.json();
    const method = await POSService.updatePaymentMethod(id, user.companyId, body);
    return c.json({ success: true, data: method });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYMENT_METHOD_UPDATE_FAILED', message: error.message } }, 400);
  }
});

configRouter.delete('/payment-methods/:id', authenticate, authorize('config', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    await POSService.deletePaymentMethod(id, user.companyId);
    return c.json({ success: true, message: 'Método de pago desactivado' });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYMENT_METHOD_DELETE_FAILED', message: error.message } }, 400);
  }
});

// ==========================================
// MANTENIMIENTO Y BASE DE DATOS (Super Admin)
// ==========================================

// GET /api/config/database/backup - Generar y descargar respaldo completo SQL
configRouter.get('/database/backup', authenticate, async (c) => {
  const user = c.get('user');
  if (!isSuperAdminRole(user.role)) {
    return c.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Acceso restringido: Solo el Super Administrador puede descargar respaldos de la base de datos.' } },
      403
    );
  }

  try {
    const sqlDump = await ConfigService.generateDatabaseBackup();
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `ero_erp_backup_${timestamp}.sql`;

    return new Response(sqlDump, {
      status: 200,
      headers: {
        'Content-Type': 'application/sql; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'BACKUP_FAILED', message: error.message } }, 500);
  }
});

// POST /api/config/database/initialize-company - Aprovisionar nueva empresa limpia
configRouter.post('/database/initialize-company', authenticate, async (c) => {
  const user = c.get('user');
  if (!isSuperAdminRole(user.role)) {
    return c.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Acceso restringido: Solo el Super Administrador puede inicializar nuevas empresas.' } },
      403
    );
  }

  try {
    const body = await c.req.json();
    if (body.securityConfirmation !== 'INICIALIZAR_EMPRESA') {
      return c.json(
        {
          success: false,
          error: {
            code: 'SECURITY_CONFIRMATION_INVALID',
            message: 'Palabra de seguridad incorrecta. Debe escribir exactamente "INICIALIZAR_EMPRESA" para proceder.',
          },
        },
        400
      );
    }

    const result = await ConfigService.initializeNewCompany(
      user.sub,
      body.companyData,
      Boolean(body.purgePreviousCompanies)
    );
    return c.json({
      success: true,
      message: 'Nueva empresa inicializada y aprovisionada correctamente.',
      data: result,
    }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'COMPANY_INIT_FAILED', message: error.message } }, 400);
  }
});

// ==========================================
// Integración API Cashea
// ==========================================
configRouter.get('/cashea', authenticate, authorize('config', 'read'), async (c) => {
  const user = c.get('user');
  try {
    const data = await CasheaService.getConfig(user.companyId);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'CASHEA_CONFIG_FETCH_FAILED', message: error.message } }, 500);
  }
});

configRouter.put(
  '/cashea',
  authenticate,
  authorize(['config.update', 'config.write']),
  zValidator('json', casheaConfigSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    try {
      const data = await CasheaService.upsertConfig(user.companyId, body);
      return c.json({ success: true, data });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'CASHEA_CONFIG_UPDATE_FAILED', message: error.message } }, 400);
    }
  }
);

configRouter.post('/cashea/test', authenticate, authorize(['config.update', 'config.write', 'config.read']), async (c) => {
  const user = c.get('user');
  try {
    const data = await CasheaService.testConnection(user.companyId);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'CASHEA_TEST_FAILED', message: error.message } }, 400);
  }
});

