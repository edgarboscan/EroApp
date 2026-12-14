# AUREO ERP — Enterprise Resource Planning

Sistema integral de control administrativo, comercial, fiscal, contable y financiero diseñado específicamente para empresas medianas y grandes en el mercado venezolano, con soporte multi-sucursal, multi-depósito, jerarquía de inventario en 3 niveles, ubicación física por pasillo/estante/compartimiento, motor avanzado de cambio masivo de precios con reglas tributarias, contabilidad bimonetaria VEN-NIF, licenciamiento criptográfico, auditoría integral (aplicación + triggers directos en BD) y dashboards dinámicos adaptativos según permisos del usuario.

---

## Tabla de Contenidos
1. [Resumen Ejecutivo de Arquitectura](#resumen-ejecutivo-de-arquitectura)
2. [Estructura del Monorepo](#estructura-del-monorepo)
3. [Cumplimiento Fiscal Venezolano (SENIAT)](#cumplimiento-fiscal-venezolano-seniat)
4. [Diagramas de Arquitectura y Procesos](#diagramas-de-arquitectura-y-procesos)
5. [Guía de Despliegue en Windows (Sin Docker: PM2 + Nginx + MySQL 8)](#guía-de-despliegue-en-windows-sin-docker-pm2--nginx--mysql-8)
6. [Guía de Despliegue con Docker](#guía-de-despliegue-con-docker)
7. [Estado de Módulos Implementados](#estado-de-módulos-implementados)

---

## 🚀 Resumen Ejecutivo de Arquitectura

El sistema está construido bajo un enfoque **modular desacoplado en pnpm workspaces**:
- **Backend**: **Node.js 20 LTS + Hono.js**, proveyendo un runtime ultra-rápido, tipado estricto con **Zod / @hono/zod-validator**, persistencia en **MySQL 8** mediante **Drizzle ORM & mysql2 pool**, colas de background en **BullMQ + Redis**, y autenticación JWT asimétrica (RS256) con RBAC/ABAC granular.
- **Frontend**: **React 18/19 + Vite + TypeScript + Tailwind CSS v3/v4 + shadcn/ui**, aplicando un diseño minimalista, sin componentes redundantes, con escala de espaciado uniforme, `rounded-lg` unificado, estado del servidor gestionado por **TanStack Query** y estado de sesión liviano en **Zustand**.
- **Contratos Compartidos**: `@ero/shared` garantiza sincronización estricta de validaciones DTO y lógica fiscal entre cliente y servidor.

---

## 📂 Estructura del Monorepo

```text
ero-erp-ve/
├── apps/
│   ├── api/                            # Backend Hono.js
│   │   ├── src/
│   │   │   ├── db/
│   │   │   │   ├── ddl/                # 01_schema, 02_triggers, 03_procedures, 04_views, 05_seeds
│   │   │   │   └── index.ts            # MySQL Pool & Transaction runner
│   │   │   ├── middleware/             # auth, rbac, audit, license
│   │   │   ├── modules/
│   │   │   │   ├── accounting/         # Contabilidad VEN-NIF, Cierre Fiscal, INPC, Auto-Posting
│   │   │   │   ├── audit/              # Bitácora de aplicación & Auditoría Directa BD (Triggers)
│   │   │   │   ├── auth/               # Login, refresh, permisos, sucursales
│   │   │   │   ├── chat/               # Chat interno & auditoría
│   │   │   │   ├── config/             # Empresa, usuarios, roles, Cashea, reglas de negocio
│   │   │   │   ├── customers/          # Directorio de clientes
│   │   │   │   ├── dashboards/         # Dashboards dinámicos & live widgets
│   │   │   │   ├── inventory/          # Jerarquía (Dept/Grp/Sub), ubicaciones, Kardex, conteos
│   │   │   │   ├── licenses/           # Licenciamiento HW, presupuestos QR, actualización/renovación
│   │   │   │   ├── notifications/      # Alertas & notificaciones
│   │   │   │   ├── payables/           # Cuentas por Pagar (CxP)
│   │   │   │   ├── pos/                # POS caja, IGTF 3%, Cashea, Delivery/Pickup, arqueo
│   │   │   │   ├── pricing/            # Asistente masivo, reglas de impuestos, histórico
│   │   │   │   ├── production/         # Recetas, compuestos y producción
│   │   │   │   ├── purchases/          # Compras, recepciones, notas de proveedor
│   │   │   │   ├── receivables/        # Cuentas por Cobrar (CxC)
│   │   │   │   ├── reports/            # Exportador PDF, Excel (XLSX), CSV
│   │   │   │   ├── restaurant/         # Mesas, comandas y KDS
│   │   │   │   ├── sales/              # Cotizaciones, facturas, notas de entrega/crédito
│   │   │   │   ├── suppliers/          # Proveedores (productos, servicios, ISLR)
│   │   │   │   ├── taxes/              # Retenciones IVA/ISLR y libros SENIAT
│   │   │   │   └── treasury/           # Bancos, movimientos y conciliación
│   │   │   └── index.ts                # Entrypoint API (/health y /api/*)
│   │   ├── test/                       # Tests unitarios Vitest
│   │   └── Dockerfile
│   └── web/                            # Frontend React + Vite
│       ├── src/
│       │   ├── components/ui/          # Button, Input, Card, Badge, DataTable
│       │   ├── features/
│       │   │   ├── dashboards/         # DynamicDashboard & WidgetRenderer
│       │   │   ├── inventory/          # HierarchyManager, ProductCatalog, PhysicalLocations
│       │   │   ├── pricing/            # BulkPriceUpdateWizard, TaxRatesView
│       │   │   ├── pos/                # POSRegister touch-friendly
│       │   │   └── reports/            # ReportsView (Libro de Ventas, Jerarquía)
│       │   ├── layouts/                # MainLayout (Sidebar colapsable + Topbar)
│       │   ├── routes/                 # AppRouter
│       │   ├── stores/                 # authStore (Zustand)
│       │   ├── index.css               # Tailwind & Design tokens
│       │   └── main.tsx
│       └── Dockerfile
├── packages/
│   └── shared/                         # Zod schemas, constantes, motor fiscal VE
│       └── src/
│           ├── constants/              # Módulos, permisos, roles, tasas, monedas
│           ├── schemas/                # Schemas de validación Zod
│           └── lib/fiscal-ve.ts        # Fórmulas de IVA, IGTF, retenciones y redondeo
├── docker-compose.yml                  # Orquestación MySQL 8, Redis, API, Web, Nginx
├── nginx.conf                          # Reverse proxy
├── pnpm-workspace.yaml
└── .env.example
```

---

## 🧮 Cumplimiento Fiscal Venezolano (SENIAT)

1. **Doble Moneda Operativa (USD / VES)**: Facturación referenciada a la tasa oficial del Banco Central de Venezuela (BCV).
2. **Impuesto al Valor Agregado (IVA)**:
   - Alícuota General (16%), Reducida (8%), Exento y Exonerado.
   - Manejo de modalidades **Inclusiva** (PVP = Base + IVA) y **Exclusiva** (Precio Base + IVA).
3. **IGTF en Divisas (3%)**: Aplicación automática sobre medios de pago en divisas en efectivo, criptomonedas o transferencias internacionales.
4. **Agente de Retención (IVA 75% o 100% / ISLR)**:
   - Generación de comprobante correlativo `YYYYMM` + 8 dígitos exigido por la Providencia SNAT.
   - Descuento de sustraendo en UT/Bs según tipo de persona (PNR, PJ Domiciliada, No Domiciliada).
5. **Libros Legales de Compras y Ventas**: Exportables en Excel, CSV y listos para declaración en portal fiscal.

---

## 📊 Diagramas de Arquitectura y Procesos

### 1. Diagrama Entidad-Relación (Base de Datos MySQL 8)

```mermaid
erDiagram
    COMPANIES ||--o{ BRANCHES : posee
    BRANCHES ||--o{ WAREHOUSES : contiene
    COMPANIES ||--o{ DEPARTMENTS : clasifica
    DEPARTMENTS ||--o{ GROUPS : contiene
    GROUPS ||--o{ SUBGROUPS : contiene
    SUBGROUPS ||--o{ PRODUCTS : categoriza
    PRODUCTS ||--o{ PRODUCT_LOCATIONS : "ubicado en"
    WAREHOUSES ||--o{ PRODUCT_LOCATIONS : "almacena"
    PRODUCTS ||--o{ PRODUCT_STOCKS : "stock en"
    WAREHOUSES ||--o{ PRODUCT_STOCKS : "custodia"
    COMPANIES ||--o{ TAX_RATES : define
    TAX_RATES ||--o{ PRODUCTS : "aplica a"
    PRODUCTS ||--o{ PRICE_HISTORY : audita
    COMPANIES ||--o{ PRICE_CHANGE_BATCHES : ejecuta
    PRICE_CHANGE_BATCHES ||--o{ PRICE_CHANGE_ITEMS : detalla
    USERS ||--o{ DASHBOARDS : personaliza
    DASHBOARDS ||--o{ DASHBOARD_LAYOUT : organiza
    DASHBOARD_WIDGETS ||--o{ DASHBOARD_LAYOUT : compone
    BRANCHES ||--o{ SALES_INVOICES : emite
    SALES_INVOICES ||--o{ SALES_INVOICE_ITEMS : contiene
    SALES_INVOICES ||--o{ SALES_PAYMENTS : liquida
    SALES_INVOICES ||--o{ RECEIVABLES : "genera credito"
```

### 2. Flujo de Cambio Masivo de Precios con Reglas Tributarias

```mermaid
flowchart TD
    A["Inicio: Selección de Criterios"] --> B["Filtro por Dept / Grupo / Subgrupo / Rango"]
    B --> C["Definición de Modo: %, Monto, Margen sobre Costo"]
    C --> D["Regla de Redondeo: 0.05 / 0.10 / 0.50 / 1.00"]
    D --> E{"¿Afecta Precio Final al Público?"}
    E -- "Sí (PVP Aumenta)" --> F["Recalcular Nuevo PVP = Nueva Base * (1 + IVA)"]
    E -- "No (Absorbe en Margen)" --> G["Ajustar Base para mantener PVP fijo al cliente"]
    F --> H["Simulación en Vivo / Preview de Productos"]
    G --> H
    H --> I["Confirmación & Ejecución Stored Procedure"]
    I --> J["Generación de Lote Auditado en price_change_batches"]
    J --> K["Histórico de Precios en price_history & Actualización de Catálogo"]
```

### 3. Flujo del Dashboard Dinámico por Permisos

```mermaid
flowchart LR
    A[Usuario Inicia Sesión] --> B[Token JWT con permisos decodificados]
    B --> C[GET /api/dashboards/me]
    C --> D{¿Posee Layout Personalizado?}
    D -- Sí --> E[Cargar Widgets guardados que cumplan permisos actuales]
    D -- No --> F[Fallback: Ensamblar catálogo default con módulos permitidos]
    E --> G[Renderizar Grid Drag & Drop]
    F --> G
    G --> H[Cada Widget consulta GET /api/widgets/:code/data de forma asíncrona]
```

---

## Guía de Despliegue en Windows (Sin Docker: PM2 + Nginx + MySQL 8)

### 1. Preparar archivos desde la PC de desarrollo
1. Compilar el monorepo:
   ```powershell
   pnpm build
   ```
2. Exportar la base de datos (incluyendo vistas, rutinas y triggers de auditoría):
   ```powershell
   mysqldump -u erp_admin -p --routines --triggers --events ero_erp_db > respaldo_ero_erp.sql
   ```
3. Copiar al servidor destino (ej. `C:\AureoERP\`) sin `node_modules` ni `.git`:
   - `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.env`
   - `packages/shared/`, `apps/api/` (incluyendo `storage/`), `apps/web/` y `respaldo_ero_erp.sql`.

### 2. Prerrequisitos en el servidor destino
- **Node.js 20 LTS+** (`npm install -g pnpm pm2`)
- **MySQL Server 8.0 / 8.4+**
- **Nginx para Windows** (ej. en `C:\nginx`)

### 3. Configurar MySQL e importar respaldo
En MySQL como `root`:
```sql
CREATE DATABASE IF NOT EXISTS ero_erp_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'erp_admin'@'localhost' IDENTIFIED BY 'SecurePassword_2026!';
CREATE USER IF NOT EXISTS 'erp_admin'@'127.0.0.1' IDENTIFIED BY 'SecurePassword_2026!';
GRANT ALL PRIVILEGES ON ero_erp_db.* TO 'erp_admin'@'localhost';
GRANT ALL PRIVILEGES ON ero_erp_db.* TO 'erp_admin'@'127.0.0.1';
SET GLOBAL log_bin_trust_function_creators = 1;
FLUSH PRIVILEGES;
```
Importar respaldo:
```powershell
mysql -u erp_admin -p ero_erp_db < C:\AureoERP\respaldo_ero_erp.sql
```

### 4. Instalar dependencias, compilar e iniciar API con PM2
```powershell
cd C:\AureoERP
pnpm install
pnpm build
pm2 start C:\AureoERP\apps\api\src\index.ts --name aureo-api --cwd C:\AureoERP\apps\api --node-args="--import tsx"
pm2 save
```
Verificar API en `http://localhost:3000/health`.

### 5. Configurar Nginx (`C:\nginx\conf\nginx.conf`)
Configurar `root C:/AureoERP/apps/web/dist;`, `try_files $uri $uri/ /index.html;` para `/` y `proxy_pass http://127.0.0.1:3000/api/;` para `/api/` (en puerto `80` o `443 ssl`), abrir los puertos en el Firewall de Windows y activar la licencia con el nuevo **Hardware Fingerprint** en **Configuración → Licenciamiento**.

---

## 🐳 Guía de Despliegue con Docker

### Prerrequisitos
- Docker Engine 24+ & Docker Compose v2+
- pnpm 8+ y Node.js 20 LTS (para desarrollo local)

### 1. Iniciar con Docker Compose
```bash
# Clonar y copiar variables de entorno
cp .env.example .env

# Levantar todos los servicios (MySQL 8, Redis, API Hono, Web SPA, Nginx)
docker-compose up -d --build

# Verificar estado de contenedores
docker-compose ps
```

### 2. Acceso a las Aplicaciones
- **Frontend SPA**: `http://localhost` (vía Nginx reverse proxy) o `http://localhost:5173` (en modo dev)
- **API REST Hono**: `http://localhost/api` o `http://localhost:3000`
- **Base de Datos MySQL 8**: `localhost:3306` (Usuario: `erp_admin`, Contraseña: `SecurePassword_2026!`)

---

## Estado de Módulos Implementados

| Fase | Alcance y Módulos | Estado |
| :--- | :--- | :---: |
| **Fase 1: Núcleo & Seguridad** | Auth JWT RS256, RBAC filtrado por licencia, Multi-sucursal/depósito, Jerarquía 3 niveles, Ubicaciones físicas, Catálogo y Kardex con filtro por producto. | ✅ Entregado |
| **Fase 2: Motor Comercial & Fiscal** | POS multi-moneda, IGTF 3%, Cashea, Delivery/Pickup, Asistente de cambio masivo de precios, Retenciones IVA/ISLR y Libros SENIAT. | ✅ Entregado |
| **Fase 3: BI & Finanzas** | Dashboards dinámicos drag & drop, CxC Aging, CxP (productos y servicios), Tesorería, Conciliación Bancaria y Restaurante/KDS. | ✅ Entregado |
| **Fase 4: Contabilidad, Auditoría & Licenciamiento** | Contabilidad VEN-NIF + Auto-Posting, Cierre Fiscal & INPC, Licenciamiento con Hardware Fingerprint, Presupuestos PDF con QR, Actualización/Renovación de licencias y Auditoría Directa en BD (Triggers MySQL). | ✅ Entregado |

## 👨 Usuarios

| Usuario|Correo Electrónico|Contraseña|Rol
| --- | --- | --- | ---
|admin|admin@erove.com|Admin123!|Super Administrador
|eboscan|admin@erove.com.ve|Admin123!|Super Administrador
|cajero01|caja1@erove.com.ve|Admin123!|Cajero POS