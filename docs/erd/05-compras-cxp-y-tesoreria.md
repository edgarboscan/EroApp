# DER 05 — Compras, CxP y Tesorería

```mermaid
erDiagram
    suppliers ||--o{ purchase_orders : "ordenes"
    purchase_orders ||--o{ purchase_order_items : "items"
    products ||--o{ purchase_order_items : "producto"

    suppliers ||--o{ goods_receipts : "recepciones"
    goods_receipts ||--o{ goods_receipt_items : "items"
    products ||--o{ goods_receipt_items : "producto"
    warehouses ||--o{ goods_receipts : "almacen"

    suppliers ||--o{ purchase_invoices : "facturas"
    branches ||--o{ purchase_invoices : "sucursal"
    purchase_invoices ||--o{ purchase_invoice_items : "items"
    products ||--o{ purchase_invoice_items : "producto"

    purchase_invoices ||--o{ payables : "genera_cxp"
    suppliers ||--o{ payables : "acreedor"
    payables ||--o{ purchase_payments : "pagos"
    purchase_invoices ||--o{ purchase_payments : "factura"
    users ||--o{ purchase_payments : "registra"

    suppliers ||--o{ supplier_notes : "nc_nd"
    branches ||--o{ supplier_notes : "sucursal"
    users ||--o{ supplier_notes : "crea"
    supplier_notes ||--o{ supplier_note_items : "items"
    products ||--o{ supplier_note_items : "producto"
    supplier_notes ||--o{ supplier_note_applications : "aplica"
    payables ||--o{ supplier_note_applications : "amortiza"

    banks ||--o{ bank_accounts : "cuentas"
    companies ||--o{ bank_accounts : "empresa"
    bank_accounts ||--o{ bank_movements : "movimientos"
    bank_accounts ||--o{ bank_reconciliations : "conciliaciones"
    bank_accounts ||--o{ purchase_payments : "origen_pago"
```
