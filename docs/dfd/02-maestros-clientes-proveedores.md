# DFD 02 — Maestros: Clientes y Proveedores

Módulos cubiertos: `customers`, `suppliers`.

## 1. Gestión de Clientes y Consulta RIF (`customers`)

```mermaid
flowchart LR
    USR["Usuario (Ventas / POS)"]
    SEN["Portal SENIAT (consultas/rif)"]
    API_EXT["API Externa RIF (Opcional)"]
    P1(["Validar RIF (Modulo 11) y Buscar Cruces"])
    P2(["Crear / Actualizar Cliente"])
    P3(["Consultar Historial Comercial"])
    D_CLI[("customers")]
    D_SUP[("suppliers")]
    D_INV[("sales_invoices / receivables")]

    USR -->|"RIF/Cedula"| P1
    P1 -->|"Buscar coincidencia previa"| D_CLI
    P1 -->|"Cruce fiscal"| D_SUP
    P1 -.->|"Consulta si esta configurada"| API_EXT
    P1 -->|"Diagnostico + URL oficial SENIAT"| USR
    USR -.->|"Verificacion manual"| SEN
    USR -->|"Datos fiscales, contacto y limite de credito"| P2
    P2 -->|"Persistir cliente"| D_CLI
    USR -->|"Solicitar historial"| P3
    D_INV -->|"Facturas, saldos y abonos"| P3
    P3 -->|"Resumen comercial"| USR
```

## 2. Directorio de Proveedores y Catálogo Vinculado (`suppliers`)

```mermaid
flowchart LR
    USR["Usuario (Compras / CxP)"]
    P1(["Crear / Actualizar Proveedor"])
    P2(["Vincular Productos al Proveedor"])
    P3(["Consultar Historico y Estado de Cuenta"])
    D_SUP[("suppliers / supplier_products")]
    D_PRD[("products")]
    D_MOV[("purchase_orders / goods_receipts / purchase_invoices / purchase_payments / supplier_notes")]

    USR -->|"RIF, razon social, concepto ISLR y terminos"| P1
    P1 -->|"Guardar ficha"| D_SUP
    USR -->|"Asignar SKU/producto y costo"| P2
    D_PRD -->|"Catalogo de productos"| P2
    P2 -->|"Relacion proveedor-producto (N:M)"| D_SUP
    USR -->|"Abrir historico / estado de cuenta"| P3
    D_MOV -->|"Ordenes, recepciones, facturas, pagos, NC y ND"| P3
    P3 -->|"Movimientos consolidados y saldo"| USR
```
