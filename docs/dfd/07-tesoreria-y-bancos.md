# DFD 07 — Tesorería y Bancos

Módulo cubierto: `treasury`.

## 1. Gestión Bancaria, Ejecución de Pagos y Conciliación

```mermaid
flowchart LR
    TES["Tesorero / Administrador"]
    BCO["Banco (Extracto / Movimiento)"]
    P1(["Administrar Cuentas Bancarias (VES / USD)"])
    P2(["Procesar Cola de Pagos Verificados CxP"])
    P3(["Registrar Movimientos Bancarios Directos"])
    P4(["Conciliacion Bancaria Mensual"])
    D_BA[("bank_accounts")]
    D_BM[("bank_movements")]
    D_PAY[("payables (is_verified = 1)")]
    D_PP[("purchase_payments")]
    D_EXR[("exchange_rates")]
    PDF["Comprobante Oficial de Egreso PDF"]

    TES -->|"Banco, numero, moneda (VES/USD) y cuenta contable"| P1
    P1 -->|"Guardar cuenta (1.1.01.04 VES / 1.1.01.06 USD)"| D_BA
    D_PAY -->|"Facturas listas para pago"| P2
    D_EXR -->|"Conversion USD/VES automatica"| P2
    TES -->|"Confirmar salida y referencia"| P2
    P2 -->|"Crear egreso"| D_PP
    P2 -->|"Descontar saldo"| D_BA
    P2 -->|"Registrar movimiento"| D_BM
    P2 -->|"Amortizar deuda"| D_PAY
    P2 -->|"Emitir soporte"| PDF
    TES -->|"Depositos, comisiones, transferencias"| P3
    P3 -->|"Actualizar saldo y libro bancario"| D_BM
    BCO -->|"Extracto bancario"| P4
    D_BM -->|"Movimientos internos"| P4
    P4 -->|"Cruzar y marcar conciliados"| D_BM
```
