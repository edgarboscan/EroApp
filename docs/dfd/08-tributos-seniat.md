# DFD 08 — Tributos SENIAT

Módulo cubierto: `taxes`.

## 1. Libros Fiscales (Ventas / Compras) y Retenciones IVA / ISLR

```mermaid
flowchart LR
    CON["Contador / Analista Tributario"]
    SEN["Portal SENIAT"]
    PRV["Proveedor"]
    P1(["Generar Libro de Ventas (Facturas o Reportes Z)"])
    P2(["Generar Libro de Compras"])
    P3(["Emitir Retencion de IVA (75% / 100%)"])
    P4(["Emitir Retencion de ISLR (Decreto 1808)"])
    P5(["Exportar TXT/XML Quincenal o Mensual"])
    D_SI[("sales_invoices / fiscal_reports")]
    D_PI[("purchase_invoices")]
    D_WIVA[("tax_withholdings_iva")]
    D_WISLR[("tax_withholdings_islr")]
    D_PAY[("payables")]
    D_CMP[("companies (is_special_taxpayer)")]

    CON -->|"Rango fiscal y origen"| P1
    D_SI -->|"Bases exentas, gravadas, IVA e IGTF"| P1
    CON -->|"Periodo"| P2
    D_PI -->|"Facturas y notas de compra"| P2
    CON -->|"Seleccionar factura de compra y porcentaje"| P3
    D_CMP -->|"Validar Sujeto Pasivo Especial"| P3
    D_PI -->|"IVA de factura"| P3
    P3 -->|"Emitir comprobante"| D_WIVA
    P3 -->|"Descontar monto retenido del saldo"| D_PAY
    P3 -->|"Comprobante PDF"| PRV
    CON -->|"Concepto ISLR, PJD/PNR y sustraendo"| P4
    D_PI -->|"Base imponible"| P4
    P4 -->|"Emitir comprobante"| D_WISLR
    P4 -->|"Descontar monto retenido del saldo"| D_PAY
    P4 -->|"Comprobante PDF"| PRV
    CON -->|"Solicitar archivo fiscal"| P5
    D_WIVA -->|"Datos de quincena"| P5
    D_WISLR -->|"Datos del mes"| P5
    P5 -->|"TXT IVA / XML ISLR"| SEN
```
