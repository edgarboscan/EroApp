# DER 04 — POS, Restaurante, Ventas y CxC

```mermaid
erDiagram
    branches ||--o{ cash_registers : "cajas"
    cash_registers ||--o{ cash_register_departments : "deptos"
    cash_registers ||--o{ cash_shifts : "turnos"
    cash_registers ||--o{ fiscal_reports : "reportes_xz"
    users ||--o{ cash_shifts : "cajero"
    cash_shifts ||--o{ cash_movements : "movimientos"
    cash_shifts ||--o{ cash_shift_deposits : "depositos"
    cash_shifts ||--o{ cash_audit_notifications : "auditoria"

    branches ||--o{ restaurant_tables : "mesas"
    restaurant_tables ||--o{ restaurant_orders : "comandas"
    restaurant_orders ||--o{ restaurant_order_items : "items"
    restaurant_orders ||--o{ restaurant_order_customers : "comensales"
    restaurant_orders ||--o{ restaurant_order_payments : "pagos"
    restaurant_tables ||--o{ restaurant_table_closures : "cierres"

    customers ||--o{ sales_quotations : "cotizaciones"
    sales_quotations ||--o{ sales_quotation_items : "items"
    customers ||--o{ delivery_notes : "notas_entrega"
    delivery_notes ||--o{ delivery_note_items : "items"

    cash_shifts ||--o{ sales_invoices : "facturas_pos"
    customers ||--o{ sales_invoices : "cliente"
    branches ||--o{ sales_invoices : "sucursal"
    sales_invoices ||--o{ sales_invoice_items : "items"
    products ||--o{ sales_invoice_items : "producto"
    sales_invoices ||--o{ sales_payments : "pagos"
    sales_invoices ||--o{ receivables : "cxc"
    customers ||--o{ receivables : "deuda"

    customers ||--o{ customer_notes : "nc_nd"
    customer_notes ||--o{ customer_note_items : "items"
    customer_notes ||--o{ customer_note_applications : "aplica"
    receivables ||--o{ customer_note_applications : "amortiza"
```
