# DFD 06 — Compras y Cuentas por Pagar (CxP)

Módulos cubiertos: `purchases`, `payables`.

## 1. Órdenes de Compra y Recepción de Mercancía (`purchases`)

```mermaid
flowchart LR
    COM["Analista de Compras"]
    PRV["Proveedor"]
    P1(["Crear Orden de Compra"])
    P2(["Registrar Recepcion de Mercancia"])
    P3(["Convertir Recepcion a Factura de Compra"])
    D_PO[("purchase_orders / purchase_order_items")]
    D_GR[("goods_receipts / goods_receipt_items")]
    D_PI[("purchase_invoices / purchase_invoice_items")]
    D_STK[("inventory_stock / inventory_movements")]
    D_PAY[("payables")]

    COM -->|"Proveedor, items, costos y tasa BCV"| P1
    P1 -->|"Guardar OC"| D_PO
    P1 -->|"Enviar OC"| PRV
    PRV -->|"Entrega con nota o factura"| P2
    D_PO -->|"Cargar items pendientes"| P2
    P2 -->|"Guardar recepcion"| D_GR
    P2 -->|"Sumar stock y registrar Kardex"| D_STK
    COM -->|"Cargar factura y control SENIAT"| P3
    P3 -->|"Guardar factura"| D_PI
    P3 -->|"Si es a credito, crear deuda"| D_PAY
```

## 2. Notas de Crédito y Débito de Proveedores (`purchases`)

```mermaid
flowchart LR
    COM["Analista de Compras / CxP"]
    PRV["Proveedor"]
    P1(["Crear Nota de Credito (CREDIT) o Debito (DEBIT)"])
    P2(["Aplicar Saldo a Favor a CxP"])
    P3(["Anular Nota con Reversion"])
    D_SN[("supplier_notes / supplier_note_items / supplier_note_applications")]
    D_PI[("purchase_invoices")]
    D_PAY[("payables")]
    D_STK[("inventory_stock / inventory_movements")]

    PRV -->|"Documento NC/ND o ajuste por retencion"| COM
    D_PI -->|"Buscar y vincular factura afectada"| P1
    COM -->|"Motivo (RETURN/DISCOUNT/PRICE_CORRECTION/OTHER) + IVA (0%/8%/16%/31%)"| P1
    P1 -->|"Persistir nota (DATETIME MySQL)"| D_SN
    P1 -->|"Si es RETURN con descargo de inventario"| D_STK
    P1 -->|"Si aplica automatico a CxP con saldo"| D_PAY
    COM -->|"Descontar saldo a favor en nueva factura"| P2
    D_SN <-->|"Actualizar available_balance"| P2
    P2 -->|"Amortizar deuda"| D_PAY
    COM -->|"Anular con motivo"| P3
    P3 -->|"Revertir aplicacion y stock"| D_PAY
    P3 -->|"Reponer inventario si aplica"| D_STK
```

## 3. Cuentas por Pagar (CxP), Facturas de Gastos/Servicios y Pagos (`payables`)

```mermaid
flowchart LR
    CXP["Analista CxP"]
    TES["Tesoreria"]
    P1(["Cargar Factura sin Inventario (Servicio / Mobiliario / Gasto)"])
    P2(["Verificar Factura en CxP"])
    P3(["Consultar Antiguedad y Ver Pagos por Factura"])
    P4(["Validar Retenciones y Registrar Pago a Proveedor"])
    P5(["Anular / Revertir Pago de CxP"])
    D_PI[("purchase_invoices")]
    D_PAY[("payables")]
    D_PP[("purchase_payments")]
    D_BNK[("bank_accounts / bank_movements")]
    D_RET[("tax_withholdings_iva / business_rules")]
    D_AUD[("audit_logs")]
    PDF["Comprobante de Egreso PDF"]

    CXP -->|"Tipo, cuenta contable, IVA y condicion credito/contado"| P1
    P1 -->|"Crear factura sin almacen"| D_PI
    P1 -->|"Crear deuda si es a credito"| D_PAY
    CXP -->|"Revisar soportes y aprobar"| P2
    P2 -->|"Marcar is_verified = 1"| D_PAY
    CXP -->|"GET /api/payables/:id/payments"| P3
    D_PP -->|"Listado de abonos y recibos"| P3
    TES -->|"Seleccionar factura verificada y banco"| P4
    D_RET -->|"Verificar require_withholding_before_payment"| P4
    P4 -->|"Registrar pago"| D_PP
    P4 -->|"Descontar saldo CxP"| D_PAY
    P4 -->|"Debitar cuenta bancaria"| D_BNK
    P4 -->|"GET /api/payables/payments/:id/pdf"| PDF
    CXP -->|"POST /api/payables/payments/:id/annul"| P5
    P5 -->|"Restaurar saldo CxP y factura PENDING"| D_PAY
    P5 -->|"Reintegrar monto al banco (DEPOSIT)"| D_BNK
    P5 -->|"Registrar traza ANNUL_PAYMENT"| D_AUD
```
