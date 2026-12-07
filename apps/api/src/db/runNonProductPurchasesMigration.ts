import { query, pool } from './index';

export async function runNonProductPurchasesMigration() {
  console.log('Iniciando migración para Facturas de Proveedores por Servicios, Mobiliario y Equipos...');

  // 1. Extender purchase_invoices
  const piCols: any = await query(`SHOW COLUMNS FROM purchase_invoices`);
  const piColMap = new Map<string, any>(piCols.map((c: any) => [c.Field, c]));

  const whCol = piColMap.get('warehouse_id');
  if (whCol && whCol.Null === 'NO') {
    await query(`ALTER TABLE purchase_invoices MODIFY COLUMN warehouse_id CHAR(36) NULL`);
    console.log(' - purchase_invoices.warehouse_id ahora permite NULL.');
  }

  if (!piColMap.has('invoice_type')) {
    await query(
      `ALTER TABLE purchase_invoices
       ADD COLUMN invoice_type ENUM('MERCHANDISE','SERVICE','FIXED_ASSET','EXPENSE') NOT NULL DEFAULT 'MERCHANDISE' AFTER user_id`
    );
    console.log(' - Columna invoice_type agregada a purchase_invoices.');
  }

  if (!piColMap.has('expense_account_id')) {
    await query(
      `ALTER TABLE purchase_invoices
       ADD COLUMN expense_account_id CHAR(36) NULL AFTER invoice_type`
    );
    console.log(' - Columna expense_account_id agregada a purchase_invoices.');
  }

  if (!piColMap.has('notes')) {
    await query(
      `ALTER TABLE purchase_invoices
       ADD COLUMN notes TEXT NULL AFTER status`
    );
    console.log(' - Columna notes agregada a purchase_invoices.');
  }

  // 2. Extender purchase_invoice_items
  const piiCols: any = await query(`SHOW COLUMNS FROM purchase_invoice_items`);
  const piiColMap = new Map<string, any>(piiCols.map((c: any) => [c.Field, c]));

  const prodCol = piiColMap.get('product_id');
  if (prodCol && prodCol.Null === 'NO') {
    await query(`ALTER TABLE purchase_invoice_items MODIFY COLUMN product_id CHAR(36) NULL`);
    console.log(' - purchase_invoice_items.product_id ahora permite NULL.');
  }

  if (!piiColMap.has('description')) {
    await query(
      `ALTER TABLE purchase_invoice_items
       ADD COLUMN description VARCHAR(255) NULL AFTER product_id`
    );
    console.log(' - Columna description agregada a purchase_invoice_items.');
  }

  console.log('Migración completada exitosamente.');
}

runNonProductPurchasesMigration()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Error en migración:', err);
    pool.end();
    process.exit(1);
  });
