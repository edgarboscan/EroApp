import { query, pool } from './index';
import { fileURLToPath } from 'url';

export async function runTransferRequestsMigration() {
  console.log('Iniciando migración de Solicitudes de Traslado y Transferencia...');

  await query(`
    CREATE TABLE IF NOT EXISTS inventory_transfer_requests (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      request_number VARCHAR(30) NOT NULL,
      request_type ENUM('INTERNAL_WAREHOUSE', 'BRANCH_TRANSFER') NOT NULL DEFAULT 'INTERNAL_WAREHOUSE',
      origin_branch_id CHAR(36) NOT NULL,
      origin_warehouse_id CHAR(36) NOT NULL,
      destination_branch_id CHAR(36) NOT NULL,
      destination_warehouse_id CHAR(36) NOT NULL,
      requested_by_user_id CHAR(36) NOT NULL,
      priority ENUM('NORMAL', 'HIGH', 'URGENT') NOT NULL DEFAULT 'NORMAL',
      status ENUM('PENDING', 'APPROVED', 'CONVERTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
      converted_transfer_id CHAR(36) NULL,
      notes TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_transfer_req_number (company_id, request_number),
      INDEX idx_transfer_req_company_status (company_id, status),
      INDEX idx_transfer_req_origin (origin_warehouse_id),
      INDEX idx_transfer_req_dest (destination_warehouse_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS inventory_transfer_request_items (
      id CHAR(36) PRIMARY KEY,
      request_id CHAR(36) NOT NULL,
      product_id CHAR(36) NOT NULL,
      quantity_requested DECIMAL(12,2) NOT NULL,
      notes VARCHAR(255) NULL,
      INDEX idx_tri_req_id (request_id),
      INDEX idx_tri_prod_id (product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  console.log('Migración de Solicitudes de Traslado completada.');
}

const isDirectExecution = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  runTransferRequestsMigration()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('Error en migración de solicitudes de traslado:', err);
      await pool.end();
      process.exit(1);
    });
}
