import { Context, Next } from 'hono';
import { query } from '../db';
import crypto from 'crypto';

export interface AuditOptions {
  module: string;
  action: string;
  entity: string;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'pin',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'privateKey',
  'smtpPass',
]);

function sanitizePayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[truncated]';
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.length > 256) {
      return `[base64_image:${value.length}_chars]`;
    }
    return value.length > 1000 ? `${value.slice(0, 1000)}...` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizePayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizePayload(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

const MODULE_MAP: Record<string, string> = {
  auth: 'auth',
  inventory: 'inventory',
  'inventory-counts': 'inventory',
  production: 'production',
  pricing: 'pricing',
  pos: 'pos',
  restaurant: 'restaurant',
  customers: 'customers',
  receivables: 'receivables',
  'customer-notes': 'sales',
  suppliers: 'suppliers',
  payables: 'payables',
  purchases: 'purchases',
  'supplier-notes': 'purchases',
  sales: 'sales',
  treasury: 'treasury',
  taxes: 'taxes',
  accounting: 'accounting',
  config: 'config',
  licenses: 'licenses',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveAuditMeta(method: string, path: string) {
  // /api/<segment>/<rest...>
  const parts = path.replace(/^\/api\//, '').split('/').filter(Boolean);
  const rawModule = parts[0] || 'system';
  const mod = (MODULE_MAP[rawModule] || rawModule).slice(0, 50);

  const nonUuidParts = parts.slice(1).filter((p) => !UUID_REGEX.test(p));
  const entity = (nonUuidParts[0] || rawModule).replace(/-/g, '_').slice(0, 50);

  const methodVerb =
    method === 'POST'
      ? 'create'
      : method === 'PUT' || method === 'PATCH'
        ? 'update'
        : method === 'DELETE'
          ? 'delete'
          : method.toLowerCase();

  const lastSegment = nonUuidParts[nonUuidParts.length - 1];
  const action = (
    nonUuidParts.length >= 2 && lastSegment
      ? `${methodVerb}_${lastSegment.replace(/-/g, '_')}`
      : nonUuidParts.length === 1 && method === 'POST' && ['login', 'logout', 'refresh', 'verify', 'switch-company', 'post-batch'].includes(nonUuidParts[0])
        ? nonUuidParts[0].replace(/-/g, '_')
        : methodVerb
  ).slice(0, 50);

  const urlUuid = parts.find((p) => UUID_REGEX.test(p)) || null;
  return { module: mod, action, entity, urlUuid };
}

/**
 * Registra cambios en la bitácora `audit_logs`
 */
export async function logAudit(
  companyId: string,
  userId: string | null,
  branchId: string | null,
  module: string,
  action: string,
  entity: string,
  entityId: string | null,
  beforeJson: any = null,
  afterJson: any = null,
  ip: string = '',
  userAgent: string = ''
) {
  try {
    await query(
      `INSERT INTO audit_logs (
        id, company_id, branch_id, user_id, module, action, entity, entity_id, 
        before_json, after_json, ip_address, user_agent, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        crypto.randomUUID(),
        companyId,
        branchId,
        userId,
        module.slice(0, 50),
        action.slice(0, 50),
        entity.slice(0, 50),
        entityId ? entityId.slice(0, 50) : null,
        beforeJson ? JSON.stringify(beforeJson) : null,
        afterJson ? JSON.stringify(afterJson) : null,
        ip.slice(0, 45),
        userAgent.slice(0, 500),
      ]
    );
  } catch (err) {
    // Evitar romper la transacción si falla el log secundario, pero registrar en consola
    console.error('Error al registrar auditoría en BD:', err);
  }
}

const IGNORED_PREFIXES = ['/api/chat', '/api/notifications', '/api/realtime', '/api/audit'];

/**
 * Middleware global de auditoría automática para todas las operaciones mutantes (POST/PUT/PATCH/DELETE)
 */
export async function auditMiddleware(c: Context, next: Next) {
  const method = c.req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return next();
  }

  const path = c.req.path;
  if (IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return next();
  }

  let requestBody: unknown = null;
  const contentType = c.req.header('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      requestBody = sanitizePayload(await c.req.raw.clone().json());
    } catch {
      requestBody = null;
    }
  }

  await next();

  // Solo auditar operaciones exitosas (2xx)
  const status = c.res?.status ?? 200;
  if (status < 200 || status >= 300) {
    return;
  }

  let responseData: any = null;
  const resContentType = c.res?.headers.get('content-type') || '';
  if (resContentType.includes('application/json')) {
    try {
      const json: any = await c.res.clone().json();
      responseData = json?.data ?? null;
    } catch {
      responseData = null;
    }
  }

  const authUser = c.get('user') as
    | { sub?: string; companyId?: string; branchId?: string | null }
    | undefined;

  const companyId =
    authUser?.companyId ||
    responseData?.user?.companyId ||
    null;
  if (!companyId) return;

  const userId = authUser?.sub || responseData?.user?.id || null;
  const branchId =
    (c.get('activeBranchId') as string | undefined) ||
    authUser?.branchId ||
    responseData?.user?.branchId ||
    null;

  const { module, action, entity, urlUuid } = resolveAuditMeta(method, path);

  const rawEntityId =
    urlUuid ||
    responseData?.id ||
    responseData?.invoiceId ||
    responseData?.payableId ||
    responseData?.entryId ||
    responseData?.paymentId ||
    responseData?.user?.id ||
    null;
  const entityId = rawEntityId ? String(rawEntityId) : null;

  const afterJson =
    requestBody !== null
      ? { path, method, payload: requestBody }
      : { path, method };

  const ip =
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    '';
  const userAgent = c.req.header('user-agent') || '';

  void logAudit(
    companyId,
    userId,
    branchId,
    module,
    action,
    entity,
    entityId,
    null,
    afterJson,
    ip,
    userAgent
  );
}
