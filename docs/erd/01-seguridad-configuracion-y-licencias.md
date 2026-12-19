# DER 01 — Seguridad, Configuración y Licencias

```mermaid
erDiagram
    companies {
        varchar id PK
        varchar rif
        varchar name
        tinyint is_special_taxpayer
        decimal iva_retention_rate
    }
    branches {
        varchar id PK
        varchar company_id FK
        varchar code
        varchar name
    }
    warehouses {
        varchar id PK
        varchar branch_id FK
        varchar code
        varchar name
    }
    roles {
        varchar id PK
        varchar name
    }
    permissions {
        varchar id PK
        varchar module
        varchar action
    }
    role_permissions {
        varchar role_id FK
        varchar permission_id FK
    }
    users {
        varchar id PK
        varchar company_id FK
        varchar role_id FK
        varchar full_name
        varchar email
    }
    user_branches {
        varchar user_id FK
        varchar branch_id FK
    }
    user_warehouses {
        varchar user_id FK
        varchar warehouse_id FK
    }
    licenses {
        varchar id PK
        varchar company_id FK
        varchar status
        date expires_at
    }
    license_quotes {
        varchar id PK
        varchar company_id FK
        decimal total_amount
    }
    license_pricing_settings {
        varchar id PK
    }
    business_rules {
        varchar id PK
        varchar company_id FK
        varchar rule_key
    }
    exchange_rates {
        varchar id PK
        varchar company_id FK
        decimal rate
        date effective_date
    }
    payment_methods {
        varchar id PK
        varchar company_id FK
        varchar code
        tinyint applies_igtf
    }
    cashea_configs {
        varchar id PK
        varchar company_id FK
    }
    cashea_transactions {
        varchar id PK
        varchar company_id FK
        varchar order_id
    }

    companies ||--o{ branches : "sucursales"
    branches ||--o{ warehouses : "almacenes"
    companies ||--o{ users : "usuarios"
    roles ||--o{ users : "rol"
    roles ||--o{ role_permissions : "permisos"
    permissions ||--o{ role_permissions : "asignado"
    users ||--o{ user_branches : "acceso_sucursal"
    branches ||--o{ user_branches : "permitida"
    users ||--o{ user_warehouses : "acceso_almacen"
    warehouses ||--o{ user_warehouses : "permitido"
    companies ||--o{ licenses : "licencias"
    companies ||--o{ license_quotes : "presupuestos"
    companies ||--o{ business_rules : "reglas"
    companies ||--o{ exchange_rates : "tasas_bcv"
    companies ||--o{ payment_methods : "metodos_pago"
    companies ||--o{ cashea_configs : "config_cashea"
    companies ||--o{ cashea_transactions : "transacciones_cashea"
```
