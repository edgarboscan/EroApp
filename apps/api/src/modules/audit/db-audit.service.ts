import { pool, query } from '../../db';
import crypto from 'crypto';

export const CRITICAL_AUDIT_TABLES = [
  // Seguridad y Licenciamiento
  'users',
  'roles',
  'role_permissions',
  'licenses',
  'companies',
  'branches',
  // Contabilidad y Tesorería
  'accounting_accounts',
  'accounting_journal_entries',
  'accounting_fiscal_periods',
  'bank_accounts',
  'bank_movements',
  'cash_registers',
  // Facturación, CxC, CxP y Tributos
  'sales_invoices',
  'purchase_invoices',
  'receivables',
  'payables',
  'tax_withholdings_iva',
  'tax_withholdings_islr',
  // Inventario y Precios
  'product_stocks',
  'product_prices',
  'inventory_adjustments',
] as const;

export interface DbAuditLogEntry {
  id: string;
  tableName: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  recordId: string | null;
  origin: 'API' | 'DIRECT_DB';
  dbUser: string;
  apiUserId: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
}

export class DbAuditService {
  /**
   * Crea la tabla db_audit_logs si no existe
   */
  static async ensureTable(): Promise<void> {
    await query(`
      CREATE TABLE IF NOT EXISTS db_audit_logs (
        id CHAR(36) NOT NULL PRIMARY KEY,
        table_name VARCHAR(64) NOT NULL,
        action ENUM('INSERT', 'UPDATE', 'DELETE') NOT NULL,
        record_id VARCHAR(100) NULL,
        origin ENUM('API', 'DIRECT_DB') NOT NULL DEFAULT 'DIRECT_DB',
        db_user VARCHAR(128) NOT NULL,
        api_user_id VARCHAR(64) NULL,
        before_json JSON NULL,
        after_json JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_db_audit_origin_date (origin, created_at),
        INDEX idx_db_audit_table_date (table_name, created_at),
        INDEX idx_db_audit_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  /**
   * Instala o actualiza triggers AFTER INSERT/UPDATE/DELETE para las tablas críticas indicadas
   */
  static async syncTriggers(tables: readonly string[] = CRITICAL_AUDIT_TABLES): Promise<{
    syncedTables: string[];
    skippedTables: string[];
  }> {
    await this.ensureTable();

    const dbName = process.env.DB_NAME || 'ero_erp_db';
    const syncedTables: string[] = [];
    const skippedTables: string[] = [];

    const conn = await pool.getConnection();
    try {
      for (const tableName of tables) {
        const [cols]: any = await conn.query(
          `SELECT COLUMN_NAME, DATA_TYPE
           FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
           ORDER BY ORDINAL_POSITION`,
          [dbName, tableName]
        );

        if (!Array.isArray(cols) || cols.length === 0) {
          skippedTables.push(tableName);
          continue;
        }

        // Excluir columnas binarias/muy grandes para no sobrecargar el JSON de auditoría
        const safeCols = cols.filter(
          (c: any) =>
            !['blob', 'mediumblob', 'longblob', 'varbinary', 'binary'].includes(
              String(c.DATA_TYPE).toLowerCase()
            )
        );

        if (safeCols.length === 0) {
          skippedTables.push(tableName);
          continue;
        }

        const hasIdCol = safeCols.some((c: any) => c.COLUMN_NAME === 'id');
        const recordIdNew = hasIdCol ? 'CAST(NEW.id AS CHAR(100))' : 'NULL';
        const recordIdOld = hasIdCol ? 'CAST(OLD.id AS CHAR(100))' : 'NULL';

        const buildJsonExpr = (alias: 'NEW' | 'OLD') => {
          // Limitar a 40 columnas por JSON_OBJECT (límite de argumentos seguro en MySQL)
          const pairs = safeCols
            .slice(0, 40)
            .map((c: any) => `'${c.COLUMN_NAME}', ${alias}.\`${c.COLUMN_NAME}\``);
          return `JSON_OBJECT(${pairs.join(', ')})`;
        };

        const newJson = buildJsonExpr('NEW');
        const oldJson = buildJsonExpr('OLD');

        const aiTrigger = `trg_audit_ai_${tableName}`;
        const auTrigger = `trg_audit_au_${tableName}`;
        const adTrigger = `trg_audit_ad_${tableName}`;

        await conn.query(`DROP TRIGGER IF EXISTS \`${aiTrigger}\``);
        await conn.query(`DROP TRIGGER IF EXISTS \`${auTrigger}\``);
        await conn.query(`DROP TRIGGER IF EXISTS \`${adTrigger}\``);

        await conn.query(`
          CREATE TRIGGER \`${aiTrigger}\`
          AFTER INSERT ON \`${tableName}\`
          FOR EACH ROW
          INSERT INTO db_audit_logs (
            id, table_name, action, record_id, origin, db_user, api_user_id, before_json, after_json
          ) VALUES (
            UUID(),
            '${tableName}',
            'INSERT',
            ${recordIdNew},
            IF(@ero_audit_source = 'API', 'API', 'DIRECT_DB'),
            CURRENT_USER(),
            @ero_audit_user_id,
            NULL,
            ${newJson}
          )
        `);

        await conn.query(`
          CREATE TRIGGER \`${auTrigger}\`
          AFTER UPDATE ON \`${tableName}\`
          FOR EACH ROW
          INSERT INTO db_audit_logs (
            id, table_name, action, record_id, origin, db_user, api_user_id, before_json, after_json
          ) VALUES (
            UUID(),
            '${tableName}',
            'UPDATE',
            ${recordIdNew},
            IF(@ero_audit_source = 'API', 'API', 'DIRECT_DB'),
            CURRENT_USER(),
            @ero_audit_user_id,
            ${oldJson},
            ${newJson}
          )
        `);

        await conn.query(`
          CREATE TRIGGER \`${adTrigger}\`
          AFTER DELETE ON \`${tableName}\`
          FOR EACH ROW
          INSERT INTO db_audit_logs (
            id, table_name, action, record_id, origin, db_user, api_user_id, before_json, after_json
          ) VALUES (
            UUID(),
            '${tableName}',
            'DELETE',
            ${recordIdOld},
            IF(@ero_audit_source = 'API', 'API', 'DIRECT_DB'),
            CURRENT_USER(),
            @ero_audit_user_id,
            ${oldJson},
            NULL
          )
        `);

        syncedTables.push(tableName);
      }
    } finally {
      conn.release();
    }

    return { syncedTables, skippedTables };
  }

  /**
   * Consulta el estado de protección de triggers sobre las tablas críticas
   */
  static async getProtectedTablesStatus(): Promise<{
    protectedCount: number;
    totalCriticalTables: number;
    tables: Array<{ tableName: string; hasInsert: boolean; hasUpdate: boolean; hasDelete: boolean }>;
  }> {
    const dbName = process.env.DB_NAME || 'ero_erp_db';
    const rows = await query<any>(
      `SELECT TRIGGER_NAME, EVENT_OBJECT_TABLE
       FROM INFORMATION_SCHEMA.TRIGGERS
       WHERE TRIGGER_SCHEMA = ? AND TRIGGER_NAME LIKE 'trg_audit_%'`,
      [dbName]
    );

    const map = new Map<string, { hasInsert: boolean; hasUpdate: boolean; hasDelete: boolean }>();
    for (const t of CRITICAL_AUDIT_TABLES) {
      map.set(t, { hasInsert: false, hasUpdate: false, hasDelete: false });
    }

    for (const r of rows) {
      const tbl = String(r.EVENT_OBJECT_TABLE);
      const name = String(r.TRIGGER_NAME);
      const entry = map.get(tbl);
      if (!entry) continue;
      if (name.startsWith('trg_audit_ai_')) entry.hasInsert = true;
      if (name.startsWith('trg_audit_au_')) entry.hasUpdate = true;
      if (name.startsWith('trg_audit_ad_')) entry.hasDelete = true;
    }

    const tables = Array.from(map.entries()).map(([tableName, flags]) => ({
      tableName,
      ...flags,
    }));
    const protectedCount = tables.filter((t) => t.hasInsert && t.hasUpdate && t.hasDelete).length;

    return {
      protectedCount,
      totalCriticalTables: CRITICAL_AUDIT_TABLES.length,
      tables,
    };
  }

  /**
   * Consulta registros de db_audit_logs con filtros y resumen de alertas DIRECT_DB
   */
  static async getDbAuditLogs(filters: {
    origin?: string;
    tableName?: string;
    action?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    data: DbAuditLogEntry[];
    total: number;
    directDbCount: number;
    apiCount: number;
    page: number;
    limit: number;
  }> {
    await this.ensureTable();

    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const offset = (page - 1) * limit;

    let whereClause = 'WHERE 1=1';
    const params: any[] = [];

    if (filters.origin && (filters.origin === 'API' || filters.origin === 'DIRECT_DB')) {
      whereClause += ' AND origin = ?';
      params.push(filters.origin);
    }
    if (filters.tableName) {
      whereClause += ' AND table_name = ?';
      params.push(filters.tableName);
    }
    if (filters.action && ['INSERT', 'UPDATE', 'DELETE'].includes(filters.action)) {
      whereClause += ' AND action = ?';
      params.push(filters.action);
    }
    if (filters.search) {
      const like = `%${filters.search.trim()}%`;
      whereClause += ' AND (table_name LIKE ? OR record_id LIKE ? OR db_user LIKE ?)';
      params.push(like, like, like);
    }

    const [countRow] = await query<any>(
      `SELECT COUNT(*) AS total FROM db_audit_logs ${whereClause}`,
      params
    );
    const [statsRow] = await query<any>(
      `SELECT
         SUM(CASE WHEN origin = 'DIRECT_DB' THEN 1 ELSE 0 END) AS directDbCount,
         SUM(CASE WHEN origin = 'API' THEN 1 ELSE 0 END) AS apiCount
       FROM db_audit_logs`
    );

    const rows = await query<any>(
      `SELECT id, table_name, action, record_id, origin, db_user, api_user_id, before_json, after_json, created_at
       FROM db_audit_logs
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const parseJson = (val: any) => {
      if (!val) return null;
      if (typeof val === 'object') return val;
      try {
        return JSON.parse(val);
      } catch {
        return null;
      }
    };

    const data: DbAuditLogEntry[] = rows.map((r) => ({
      id: r.id,
      tableName: r.table_name,
      action: r.action,
      recordId: r.record_id || null,
      origin: r.origin,
      dbUser: r.db_user,
      apiUserId: r.api_user_id || null,
      beforeJson: parseJson(r.before_json),
      afterJson: parseJson(r.after_json),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));

    return {
      data,
      total: Number(countRow?.total || 0),
      directDbCount: Number(statsRow?.directDbCount || 0),
      apiCount: Number(statsRow?.apiCount || 0),
      page,
      limit,
    };
  }
}
