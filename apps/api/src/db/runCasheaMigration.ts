import { query, pool } from './index';

export async function runCasheaMigration() {
  console.log('Iniciando migración para Integración API de Cashea...');

  await query(`
    CREATE TABLE IF NOT EXISTS cashea_configs (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      is_enabled TINYINT(1) NOT NULL DEFAULT 0,
      environment ENUM('SANDBOX', 'PRODUCTION') NOT NULL DEFAULT 'SANDBOX',
      api_base_url VARCHAR(255) NOT NULL DEFAULT 'https://api.cashea.app',
      api_key VARCHAR(255) NULL,
      api_secret VARCHAR(255) NULL,
      store_id VARCHAR(100) NULL,
      branch_code VARCHAR(100) NULL,
      webhook_secret VARCHAR(255) NULL,
      min_amount_usd DECIMAL(12,2) NOT NULL DEFAULT 10.00,
      down_payment_percent DECIMAL(5,2) NOT NULL DEFAULT 60.00,
      installments_count INT NOT NULL DEFAULT 3,
      auto_confirm_on_pos TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_cashea_company (company_id),
      CONSTRAINT fk_cashea_cfg_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS cashea_transactions (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      branch_id CHAR(36) NULL,
      sales_invoice_id CHAR(36) NULL,
      external_order_id VARCHAR(120) NULL,
      customer_document VARCHAR(30) NOT NULL,
      customer_phone VARCHAR(30) NULL,
      amount_usd DECIMAL(14,2) NOT NULL,
      down_payment_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      financed_amount_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      status ENUM('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
      environment ENUM('SANDBOX', 'PRODUCTION') NOT NULL DEFAULT 'SANDBOX',
      raw_response JSON NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_cashea_tx_company (company_id),
      KEY idx_cashea_tx_order (external_order_id),
      CONSTRAINT fk_cashea_tx_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  console.log('Tablas cashea_configs y cashea_transactions listas.');
}

runCasheaMigration()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Error en migración Cashea:', err);
    pool.end();
    process.exit(1);
  });
