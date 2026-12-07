import { query, pool } from './index';
import { fileURLToPath } from 'url';

async function ensureColumn(tableName: string, columnName: string, definition: string) {
  const rows = await query<any>(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  if (rows.length === 0) {
    await query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
  }
}

export async function runCompositeAddonsMigration() {
  console.log('Iniciando migración de Productos Compuestos (Recetas) y Adicionales...');

  await query(`
    CREATE TABLE IF NOT EXISTS product_recipes (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      parent_product_id CHAR(36) NOT NULL,
      ingredient_product_id CHAR(36) NOT NULL,
      quantity DECIMAL(14,4) NOT NULL,
      unit_of_measure VARCHAR(20) NOT NULL DEFAULT 'UND',
      notes VARCHAR(255) NULL,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_recipe_parent_ingredient (parent_product_id, ingredient_product_id),
      INDEX idx_recipe_company_parent (company_id, parent_product_id),
      INDEX idx_recipe_ingredient (ingredient_product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS product_addons (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(255) NULL,
      price_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      currency ENUM('USD', 'VES') NOT NULL DEFAULT 'USD',
      ingredient_product_id CHAR(36) NULL,
      ingredient_quantity DECIMAL(14,4) NULL,
      ingredient_unit_of_measure VARCHAR(20) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_addons_company_active (company_id, is_active),
      INDEX idx_addons_ingredient (ingredient_product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS product_addon_assignments (
      id CHAR(36) PRIMARY KEY,
      company_id CHAR(36) NOT NULL,
      product_id CHAR(36) NOT NULL,
      addon_id CHAR(36) NOT NULL,
      override_price_usd DECIMAL(14,4) NULL,
      is_required TINYINT(1) NOT NULL DEFAULT 0,
      max_quantity INT NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_product_addon (product_id, addon_id),
      INDEX idx_paa_company_product (company_id, product_id),
      INDEX idx_paa_addon (addon_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);

  await ensureColumn('restaurant_order_items', 'addons_json', 'JSON NULL AFTER notes');
  await ensureColumn('restaurant_order_items', 'addons_total_usd', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER subtotal_ves');
  await ensureColumn('sales_invoice_items', 'addons_json', 'JSON NULL AFTER total');
  await ensureColumn(
    'business_rules',
    'composite_cost_source',
    "ENUM('COST_PRICE', 'SALE_PRICE') NOT NULL DEFAULT 'COST_PRICE' AFTER retention_period_years"
  );

  console.log('Migración de Productos Compuestos y Adicionales completada.');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  runCompositeAddonsMigration()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error en migración:', err);
      await pool.end();
      process.exit(1);
    });
}
