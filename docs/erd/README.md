# Diagrama Entidad-Relación (DER / ERD) — AUREO ERP

Esta carpeta contiene el **Diagrama Entidad-Relación** real de la base de datos MySQL (`ero_erp_db`), construido a partir de `INFORMATION_SCHEMA.TABLES` y las **236 llaves foráneas** existentes.

## Resumen del Esquema
- **Tablas principales:** 121 tablas base + 12 vistas SQL (`v_book_purchases`, `v_book_sales`, `v_cxc_aging`, `v_cxp_aging`, `v_inventory_kardex`, `v_pos_active_shifts`, `v_products_by_hierarchy`, `v_products_without_location`, `v_sales_daily`, `v_stock_critical`, `v_treasury_balances`).
- **Relaciones declaradas (FK):** 236 llaves foráneas.

## ERD Global (Núcleo del Sistema)

```mermaid
erDiagram
    companies ||--o{ branches : "tiene"
    branches ||--o{ warehouses : "contiene"
    companies ||--o{ users : "agrupa"
    roles ||--o{ users : "asigna"
    companies ||--o{ customers : "registra"
    companies ||--o{ suppliers : "registra"
    companies ||--o{ products : "catalogo"
    companies ||--o{ accounting_accounts : "plan_cuentas"
    companies ||--o{ licenses : "licencia"

    branches ||--o{ cash_registers : "opera"
    cash_registers ||--o{ cash_shifts : "abre"
    cash_shifts ||--o{ sales_invoices : "emite"
    customers ||--o{ sales_invoices : "compra"
    sales_invoices ||--o{ sales_invoice_items : "detalle"
    sales_invoices ||--o{ sales_payments : "cobra"
    sales_invoices ||--o{ receivables : "genera_cxc"

    suppliers ||--o{ purchase_orders : "recibe_oc"
    suppliers ||--o{ goods_receipts : "entrega"
    suppliers ||--o{ purchase_invoices : "factura"
    purchase_invoices ||--o{ purchase_invoice_items : "detalle"
    purchase_invoices ||--o{ payables : "genera_cxp"
    payables ||--o{ purchase_payments : "paga"
    suppliers ||--o{ supplier_notes : "emite_nc_nd"

    purchase_invoices ||--o{ tax_withholdings_iva : "ret_iva"
    purchase_invoices ||--o{ tax_withholdings_islr : "ret_islr"

    warehouses ||--o{ product_stocks : "existencia"
    products ||--o{ product_stocks : "stock"
    products ||--o{ inventory_movements : "kardex"

    bank_accounts ||--o{ bank_movements : "movimientos"
    bank_accounts ||--o{ purchase_payments : "egresos"

    accounting_journal_entries ||--o{ accounting_journal_lines : "partidas"
    accounting_accounts ||--o{ accounting_journal_lines : "imputa"
```

## Índice por Dominio

1. [01 — Seguridad, Configuración y Licencias](./01-seguridad-configuracion-y-licencias.md)
2. [02 — Clientes, Proveedores y Catálogo de Productos](./02-clientes-proveedores-y-catalogo.md)
3. [03 — Inventario y Producción](./03-inventario-y-produccion.md)
4. [04 — POS, Restaurante, Ventas y CxC](./04-pos-restaurante-ventas-y-cxc.md)
5. [05 — Compras, CxP y Tesorería](./05-compras-cxp-y-tesoreria.md)
6. [06 — Tributos, Contabilidad, Auditoría y Soporte](./06-tributos-contabilidad-y-soporte.md)
