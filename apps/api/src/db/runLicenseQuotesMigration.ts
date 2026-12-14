import { query, pool } from './index';

export async function runLicenseQuotesMigration() {
  console.log('Iniciando migración para Presupuestos de Licencias con QR...');

  await query(`
    CREATE TABLE IF NOT EXISTS license_quotes (
      id CHAR(36) PRIMARY KEY,
      quote_number VARCHAR(30) NOT NULL,
      company_name VARCHAR(150) NOT NULL,
      company_rif VARCHAR(30) NULL,
      contact_name VARCHAR(120) NULL,
      contact_email VARCHAR(150) NULL,
      contact_phone VARCHAR(40) NULL,
      hardware_fingerprint VARCHAR(120) NULL,
      license_type ENUM('temporal', 'perpetua') NOT NULL DEFAULT 'temporal',
      duration_months INT NOT NULL DEFAULT 12,
      max_users INT NOT NULL DEFAULT 5,
      max_branches INT NOT NULL DEFAULT 1,
      has_support TINYINT(1) NOT NULL DEFAULT 1,
      modules_allowed JSON NOT NULL,
      discount_usd DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      manual_total_usd DECIMAL(12,2) NULL,
      total_usd DECIMAL(12,2) NOT NULL,
      cost_breakdown JSON NOT NULL,
      valid_until DATE NOT NULL,
      notes TEXT NULL,
      qr_payload TEXT NOT NULL,
      status ENUM('PENDING', 'CONVERTED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
      converted_license_key VARCHAR(255) NULL,
      created_by VARCHAR(100) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_license_quote_number (quote_number),
      KEY idx_license_quote_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  console.log('Tabla license_quotes lista.');
}

runLicenseQuotesMigration()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Error en migración de presupuestos de licencia:', err);
    pool.end();
    process.exit(1);
  });
