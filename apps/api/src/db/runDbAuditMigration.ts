import { pool } from './index';
import { DbAuditService } from '../modules/audit/db-audit.service';

async function run() {
  console.log('Iniciando migración de Auditoría Directa en Base de Datos (Triggers)...');
  const result = await DbAuditService.syncTriggers();
  console.log(`Tablas protegidas (${result.syncedTables.length}):`, result.syncedTables.join(', '));
  if (result.skippedTables.length > 0) {
    console.log(`Tablas omitidas (${result.skippedTables.length}):`, result.skippedTables.join(', '));
  }
  await pool.end();
}

run().catch((err) => {
  console.error('Error en migración de auditoría BD:', err);
  process.exit(1);
});
