# DER 02 — Clientes, Proveedores y Catálogo de Productos

```mermaid
erDiagram
    companies ||--o{ customers : "clientes"
    companies ||--o{ suppliers : "proveedores"
    suppliers ||--o{ supplier_bank_accounts : "cuentas_bancarias"
    suppliers ||--o{ supplier_products : "ofrece"
    products ||--o{ supplier_products : "provisto_por"

    companies ||--o{ departments : "departamentos"
    departments ||--o{ groups : "grupos"
    groups ||--o{ subgroups : "subgrupos"
    companies ||--o{ brands : "marcas"
    companies ||--o{ units_of_measure : "unidades"
    companies ||--o{ tax_rates : "alicuotas"
    tax_rates ||--o{ tax_rate_changes : "historial"

    companies ||--o{ products : "productos"
    departments ||--o{ products : "clasifica"
    groups ||--o{ products : "agrupa"
    subgroups ||--o{ products : "subagrupa"
    brands ||--o{ products : "marca"
    tax_rates ||--o{ products : "iva"

    products ||--o{ product_skus : "codigos"
    products ||--o{ product_presentations : "presentaciones"
    presentations ||--o{ product_presentations : "tipo"
    products ||--o{ product_addon_assignments : "adicionales"
    product_addons ||--o{ product_addon_assignments : "asignado"
    products ||--o{ product_recipes : "receta_padre"
    products ||--o{ product_recipes : "ingrediente"
    products ||--o{ product_locations : "ubicacion"
    products ||--o{ product_lots : "lotes"
    products ||--o{ product_stocks : "existencia"
    warehouses ||--o{ product_stocks : "almacen"

    price_lists ||--o{ product_prices : "precios"
    products ||--o{ product_prices : "pvp"
    price_change_batches ||--o{ price_change_items : "items"
    products ||--o{ price_change_items : "cambia"
    products ||--o{ price_history : "historico"
```
