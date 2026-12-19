# DFD 09 — Contabilidad VEN-NIF y Motor de Contabilización Automática

Módulo cubierto: `accounting`.

## 1. Plan de Cuentas, Libro Diario, Mayor y Estados Financieros

```mermaid
flowchart LR
    CON["Contador"]
    P1(["Administrar Plan de Cuentas"])
    P2(["Registrar Asiento Manual (Partida Doble)"])
    P3(["Generar Libro Mayor y Balance de Comprobacion"])
    P4(["Emitir Estados Financieros VEN-NIF y Cierre Fiscal"])
    D_ACC[("chart_of_accounts")]
    D_JE[("journal_entries / journal_entry_lines")]
    D_INPC[("inpc_values / fiscal_closings")]
    PDF["Reportes Contables PDF / Excel / CSV"]

    CON -->|"Codigos, naturaleza y jerarquia"| P1
    P1 -->|"Persistir cuentas"| D_ACC
    CON -->|"Fecha, glosa, tasa BCV y lineas (Debito = Credito)"| P2
    D_ACC -->|"Validar cuentas imputables"| P2
    P2 -->|"Guardar en borrador o asentado"| D_JE
    CON -->|"Filtrar por periodo/cuenta"| P3
    D_JE -->|"Movimientos asentados"| P3
    P3 -->|"Saldos por cuenta"| PDF
    CON -->|"Ejecutar reexpresion INPC / cierre"| P4
    D_INPC -->|"Indices oficiales INPC"| P4
    D_JE -->|"Saldos acumulados"| P4
    P4 -->|"Balance General y Estado de Resultados"| PDF
```

## 2. Motor de Contabilización Automática (Auto-Posting)

```mermaid
flowchart LR
    CON["Contador / Supervisor"]
    P1(["Detectar Documentos Pendientes de Contabilizar"])
    P2(["Ejecutar Contabilizacion en Lote (Borrador o Asentado)"])
    P3(["Validar Cuadre (Debito == Credito) y Registrar Log"])
    D_MAP[("accounting_account_mappings")]
    D_SRC[("sales_invoices / purchase_invoices / payables / purchase_payments / supplier_notes")]
    D_JE[("journal_entries / journal_entry_lines")]
    D_LOG[("auto_posting_logs")]

    CON -->|"Consultar pendientes y actualizar"| P1
    D_SRC -->|"Documentos sin asiento asociado"| P1
    P1 -->|"Resumen de ventas, compras y CxP pendientes"| CON
    CON -->|"Disparar lote (POSTED o DRAFT)"| P2
    D_MAP -->|"Mapeo de cuentas por evento"| P2
    D_SRC -->|"Montos, IVA, IGTF y retenciones"| P2
    P2 -->|"Generar partidas"| P3
    P3 -->|"Si cuadra, insertar comprobante"| D_JE
    P3 -->|"Registrar exito o error de descuadre"| D_LOG
```
