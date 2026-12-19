# DFD 01 — Autenticación, Licenciamiento y Configuración

Módulos cubiertos: `auth`, `licenses`, `config`.

## 1. Flujo de Autenticación, Sesiones y RBAC (`auth`)

```mermaid
flowchart LR
    U["Usuario (Navegador)"]
    P1(["POST /api/auth/login"])
    P2(["Middleware authenticate + authorize"])
    P3(["Renovacion / Cierre de Sesion"])
    D_USR[("users / roles / role_permissions")]
    D_LIC[("licenses / license_modules")]
    D_AUD[("audit_logs")]

    U -->|"Credenciales (usuario/correo y clave)"| P1
    P1 -->|"Validar hash y estado activo"| D_USR
    P1 -->|"Verificar modulos contratados"| D_LIC
    P1 -->|"Registrar acceso"| D_AUD
    P1 -->|"JWT Access Token + Refresh Token"| U
    U -->|"Peticion con Bearer Token"| P2
    P2 -->|"Validar permisos RBAC y licencia"| D_USR
    P2 -->|"Validar acceso al modulo"| D_LIC
    U -->|"Refresh / Logout"| P3
    P3 -->|"Actualizar o invalidar sesion"| D_USR
```

## 2. Flujo de Licenciamiento y Presupuestos con QR (`licenses`)

```mermaid
flowchart LR
    ADM["Super-Administrador / Proveedor"]
    P1(["Generar Presupuesto de Licencia"])
    P2(["Emitir / Importar Licencia desde Presupuesto"])
    P3(["Actualizar / Renovar Licencia Emitida"])
    D_QUO[("license_quotes")]
    D_LIC[("licenses")]
    PDF["PDF Presupuesto / Certificado con QR"]

    ADM -->|"Modulos, precios, usuarios, sucursales y modalidad"| P1
    P1 -->|"Guardar cotizacion"| D_QUO
    P1 -->|"Generar documento"| PDF
    ADM -->|"Importar codigo/QR de presupuesto"| P2
    D_QUO -->|"Datos de modulos y vigencia"| P2
    P2 -->|"Crear o activar licencia"| D_LIC
    ADM -->|"Anadir usuario/localidad/renovar"| P3
    D_LIC <-->|"Recalcular precio y actualizar vigencia"| P3
```

## 3. Flujo de Configuración de Empresa, Tasa BCV y Cashea (`config`)

```mermaid
flowchart LR
    ADM["Administrador"]
    BCV["Servicio Oficial BCV"]
    CAS["API Cashea"]
    P1(["Guardar Empresa, Sucursales y Almacenes"])
    P2(["Sincronizar / Actualizar Tasa BCV"])
    P3(["Configurar Medios de Pago y Cashea"])
    D_CMP[("companies / branches / warehouses")]
    D_EXR[("exchange_rates")]
    D_PAY[("payment_methods / cashea_config")]
    UI["Store Global React (useExchangeRateStore)"]

    ADM -->|"RIF, regimen fiscal, retencion IVA (75%/100%)"| P1
    P1 -->|"Persistir datos maestros"| D_CMP
    BCV -->|"Tasa USD/VES vigente"| P2
    ADM -->|"Actualizacion manual o automatica"| P2
    P2 -->|"Guardar historico"| D_EXR
    D_EXR -->|"Tasa activa"| UI
    ADM -->|"Credenciales API Cashea y metodos"| P3
    P3 -->|"Guardar configuracion"| D_PAY
    P3 -.->|"Prueba de conectividad"| CAS
```
