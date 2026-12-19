# Diagramas de Flujo de Datos (DFD) — AUREO ERP

Esta carpeta documenta los **Diagramas de Flujo de Datos (DFD)** de todos los módulos y procesos de **AUREO ERP** (API Hono + Frontend React + Base de Datos MySQL).

## Convenciones de Notación (Mermaid)

| Elemento | Sintaxis Mermaid | Significado |
| --- | --- | --- |
| **Entidad Externa** | `E["Entidad"]` | Usuario, rol, servicio externo o hardware (Cliente, Proveedor, SENIAT, BCV, Impresora Fiscal, Cashea) |
| **Proceso** | `P(["Proceso"])` | Operación de negocio, endpoint o servicio de backend |
| **Almacén de Datos** | `D[("tabla_mysql")]` | Tabla o conjunto de tablas en MySQL |
| **Flujo de Datos** | `A -->\|"Dato / Evento"\| B` | Información que viaja entre entidades, procesos y almacenes |

## Diagrama de Contexto General (Nivel 0)

```mermaid
flowchart LR
    USR["Usuarios / Cajeros / Contadores"]
    CLI["Clientes"]
    PRV["Proveedores"]
    BCV["API / Portal BCV"]
    SEN["Portal SENIAT"]
    FIS["Impresora Fiscal TFHKA"]
    CAS["API Cashea"]

    ERP(["AUREO ERP (Frontend React + API Hono)"])
    DB[("Base de Datos MySQL (ero_erp_db)")]

    USR -->|"Operaciones, consultas y aprobaciones"| ERP
    ERP -->|"Vistas, KPIs, PDFs y notificaciones SSE"| USR
    CLI -->|"Pedidos, datos fiscales y pagos"| ERP
    ERP -->|"Facturas, cotizaciones y recibos"| CLI
    PRV -->|"Facturas, notas y entregas"| ERP
    ERP -->|"Ordenes de compra, pagos y retenciones"| PRV
    BCV -->|"Tasa oficial USD/VES"| ERP
    ERP -->|"XML IVA/ISLR y consulta RIF"| SEN
    ERP -->|"Tramas fiscales y no fiscales (COM/TCP/Bridge)"| FIS
    FIS -->|"Estado S1/S5, serial fiscal y lectura Z"| ERP
    ERP <-->|"Verificacion de orden de cobro"| CAS
    ERP <-->|"Lectura y escritura transaccional"| DB
```

## Índice de Diagramas por Módulo y Proceso

1. [01 — Autenticación, Licenciamiento y Configuración](./01-autenticacion-licencias-y-configuracion.md)
   - `auth`, `licenses`, `config`
2. [02 — Maestros: Clientes y Proveedores](./02-maestros-clientes-proveedores.md)
   - `customers`, `suppliers`
3. [03 — Inventario, Precios y Producción](./03-inventario-precios-y-produccion.md)
   - `inventory`, `pricing`, `production`
4. [04 — Punto de Venta (POS) y Restaurante](./04-pos-y-restaurante.md)
   - `pos`, `restaurant`
5. [05 — Ventas Comerciales y Cuentas por Cobrar (CxC)](./05-ventas-y-cxc.md)
   - `sales`, `receivables`
6. [06 — Compras y Cuentas por Pagar (CxP)](./06-compras-y-cxp.md)
   - `purchases`, `payables`
7. [07 — Tesorería y Bancos](./07-tesoreria-y-bancos.md)
   - `treasury`
8. [08 — Tributos SENIAT](./08-tributos-seniat.md)
   - `taxes`
9. [09 — Contabilidad VEN-NIF y Motor de Contabilización Automática](./09-contabilidad-y-autoposting.md)
   - `accounting`
10. [10 — Reportes, Dashboards y Auditoría](./10-reportes-dashboards-y-auditoria.md)
    - `reports`, `dashboards`, `audit`
11. [11 — Notificaciones, Chat Interno y Tiempo Real (SSE)](./11-notificaciones-chat-y-realtime.md)
    - `notifications`, `chat`, `realtime`
