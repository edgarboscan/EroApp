import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { auditLogFilterSchema } from '@ero/shared';
import { AuditService } from './audit.service';
import { DbAuditService } from './db-audit.service';
import { authenticate, AppEnv } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { isSuperAdminRole } from '@ero/shared';

export const auditRouter = new Hono<AppEnv>();

auditRouter.get(
  '/logs',
  authenticate,
  authorize(['audit.read', 'audit', 'config.read', 'security.read']),
  zValidator('query', auditLogFilterSchema),
  async (c) => {
    const user = c.get('user');
    const filters = c.req.valid('query');

    try {
      const result = await AuditService.getLogs(user.companyId, filters);
      return c.json({ success: true, data: result.data, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'AUDIT_FETCH_ERROR', message: error.message } }, 500);
    }
  }
);

auditRouter.get(
  '/db-logs',
  authenticate,
  authorize(['audit.read', 'audit', 'config.read', 'security.read']),
  async (c) => {
    try {
      const origin = c.req.query('origin');
      const tableName = c.req.query('tableName');
      const action = c.req.query('action');
      const search = c.req.query('search');
      const page = Number(c.req.query('page') || 1);
      const limit = Number(c.req.query('limit') || 50);
      const result = await DbAuditService.getDbAuditLogs({
        origin,
        tableName,
        action,
        search,
        page,
        limit,
      });
      return c.json({ success: true, data: result });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'DB_AUDIT_FETCH_ERROR', message: error.message } }, 500);
    }
  }
);

auditRouter.get(
  '/db-triggers',
  authenticate,
  authorize(['audit.read', 'audit', 'config.read', 'security.read']),
  async (c) => {
    try {
      const status = await DbAuditService.getProtectedTablesStatus();
      return c.json({ success: true, data: status });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'DB_TRIGGERS_ERROR', message: error.message } }, 500);
    }
  }
);

auditRouter.post(
  '/db-triggers/sync',
  authenticate,
  async (c) => {
    const user = c.get('user');
    if (!isSuperAdminRole(user.role)) {
      return c.json({ success: false, error: { code: 'FORBIDDEN', message: 'Solo Super Administrador' } }, 403);
    }
    try {
      const result = await DbAuditService.syncTriggers();
      return c.json({ success: true, data: result });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'DB_TRIGGERS_SYNC_ERROR', message: error.message } }, 500);
    }
  }
);
