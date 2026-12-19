# DFD 10 — Reportes, Dashboards y Auditoría

Módulos cubiertos: `reports`, `dashboards`, `audit`.

## 1. Motor de Reportes y Dashboards Ejecutivos (`reports`, `dashboards`)

```mermaid
flowchart LR
    USR["Gerencia / Contador / Supervisor"]
    P1(["Consultar KPIs y Dashboards"])
    P2(["Generar PDF Oficial (AUREO ERP)"])
    P3(["Exportar Excel / CSV"])
    P4(["Compartir / Enviar Reporte por Correo"])
    D_ALL[("sales_invoices / purchase_invoices / inventory_stock / receivables / payables / journal_entries")]
    D_CMP[("companies (logo, RIF, direccion)")]
    MAIL["Servidor SMTP / Correo"]

    USR -->|"Rango de fechas y sucursal"| P1
    D_ALL -->|"Agregaciones e indicadores"| P1
    P1 -->|"Graficos y tarjetas KPI"| USR
    USR -->|"Solicitar reporte PDF"| P2
    D_CMP -->|"Encabezado institucional"| P2
    D_ALL -->|"Datos del reporte"| P2
    P2 -->|"Visor PDF inline / descarga"| USR
    USR -->|"Solicitar exportacion tabular"| P3
    D_ALL -->|"Registros filtrados"| P3
    P3 -->|"Archivo .xlsx / .csv"| USR
    USR -->|"Destinatario y asunto"| P4
    P2 -->|"Adjunto PDF"| P4
    P4 -->|"Envio"| MAIL
```

## 2. Bitácora de Auditoría de Aplicación y Base de Datos (`audit`)

```mermaid
flowchart LR
    API["Endpoints de la API Hono"]
    SQL["Cambios Directos en MySQL"]
    AUD_USR["Auditor / Super-Administrador"]
    P1(["Middleware / Servicio de Auditoria (App)"])
    P2(["Triggers de Auditoria en BD (MySQL)"])
    P3(["Consultar y Filtrar Bitacora"])
    D_AUD[("audit_logs")]

    API -->|"CREATE / UPDATE / DELETE / LOGIN / ANNUL"| P1
    P1 -->|"Usuario, IP, modulo, antes/despues JSON"| D_AUD
    SQL -->|"INSERT / UPDATE / DELETE directo en tabla"| P2
    P2 -->|"Captura automatica BEFORE/AFTER"| D_AUD
    AUD_USR -->|"Filtrar por modulo, usuario, accion y fecha"| P3
    D_AUD -->|"Eventos historicos"| P3
    P3 -->|"Trazabilidad forense"| AUD_USR
```
