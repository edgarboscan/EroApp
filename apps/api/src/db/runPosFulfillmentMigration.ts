import { query, pool } from './index';

export async function runPosFulfillmentMigration() {
  console.log('Iniciando migración para Delivery y Pickup en Facturas POS...');

  const cols: any = await query(`SHOW COLUMNS FROM sales_invoices`);
  const existing = new Set(cols.map((c: any) => c.Field));

  if (!existing.has('fulfillment_type')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN fulfillment_type ENUM('IN_STORE', 'PICKUP', 'DELIVERY') NOT NULL DEFAULT 'IN_STORE' AFTER is_credit`
    );
    console.log(' - Columna fulfillment_type agregada.');
  }
  if (!existing.has('delivery_address')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_address VARCHAR(255) NULL AFTER fulfillment_type`
    );
    console.log(' - Columna delivery_address agregada.');
  }
  if (!existing.has('delivery_phone')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_phone VARCHAR(40) NULL AFTER delivery_address`
    );
    console.log(' - Columna delivery_phone agregada.');
  }
  if (!existing.has('delivery_driver_name')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_driver_name VARCHAR(120) NULL AFTER delivery_phone`
    );
    console.log(' - Columna delivery_driver_name agregada.');
  }
  if (!existing.has('delivery_notes')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_notes VARCHAR(255) NULL AFTER delivery_driver_name`
    );
    console.log(' - Columna delivery_notes agregada.');
  }
  if (!existing.has('delivery_fee_mode')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_fee_mode ENUM('NONE', 'INCLUDED_IN_INVOICE', 'PAY_ON_DELIVERY') NOT NULL DEFAULT 'NONE' AFTER delivery_notes`
    );
    console.log(' - Columna delivery_fee_mode agregada.');
  }
  if (!existing.has('delivery_fee_usd')) {
    await query(
      `ALTER TABLE sales_invoices
       ADD COLUMN delivery_fee_usd DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER delivery_fee_mode`
    );
    console.log(' - Columna delivery_fee_usd agregada.');
  }

  console.log('Migración de Delivery y Pickup completada.');
}

runPosFulfillmentMigration()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Error en migración:', err);
    pool.end();
    process.exit(1);
  });
