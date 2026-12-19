# DFD 05 — Ventas Comerciales y Cuentas por Cobrar (CxC)

Módulos cubiertos: `sales`, `receivables`.

## 1. Cotizaciones, Notas de Entrega y Facturación Comercial (`sales`)

```mermaid
flowchart LR
    VEN["Vendedor / Asesor"]
    CLI["Cliente"]
    P1(["Crear Cotizacion / Presupuesto"])
    P2(["Emitir Nota de Entrega (Despacho)"])
    P3(["Convertir a Factura de Venta"])
    D_QUO[("quotations / quotation_items")]
    D_DN[("delivery_notes / delivery_note_items")]
    D_INV[("sales_invoices / sales_invoice_items")]
    D_STK[("inventory_stock / inventory_movements")]
    D_REC[("receivables")]
    PDF["PDF Cotizacion / Nota de Entrega / Factura"]

    VEN -->|"Cliente, productos, tasa BCV y vigencia"| P1
    P1 -->|"Guardar presupuesto"| D_QUO
    P1 -->|"Enviar al cliente"| PDF
    PDF --> CLI
    CLI -->|"Aprobacion"| P2
    D_QUO -->|"Importar items"| P2
    P2 -->|"Guardar despacho"| D_DN
    P2 -->|"Descontar stock"| D_STK
    VEN -->|"Facturar cotizacion o nota"| P3
    D_DN -->|"Renglones despachados"| P3
    P3 -->|"Guardar factura"| D_INV
    P3 -->|"Si es a credito, crear deuda"| D_REC
```

## 2. Cuentas por Cobrar (CxC) y Cobranza (`receivables`)

```mermaid
flowchart LR
    COB["Analista de Cobranza"]
    CLI["Cliente"]
    P1(["Consultar Antiguedad de Saldos CxC"])
    P2(["Registrar Cobro / Abono"])
    P3(["Generar Recibo PDF"])
    D_REC[("receivables")]
    D_PAY[("customer_payments")]
    D_BNK[("bank_accounts / bank_movements")]
    PDF["Comprobante de Cobro PDF"]

    COB -->|"Filtrar por cliente y vencimiento"| P1
    D_REC -->|"Tramos corriente, 1-30, 31-60, 61-90, 90+"| P1
    CLI -->|"Pago USD/VES y referencia"| COB
    COB -->|"Aplicar abono"| P2
    P2 -->|"Registrar pago"| D_PAY
    P2 -->|"Amortizar saldo"| D_REC
    P2 -->|"Acreditar banco / caja"| D_BNK
    P2 -->|"Emitir soporte"| P3
    P3 --> PDF
```
