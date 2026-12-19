# DER 03 — Inventario y Producción

```mermaid
erDiagram
    warehouses ||--o{ inventory_movements : "almacen"
    products ||--o{ inventory_movements : "kardex"
    users ||--o{ inventory_movements : "usuario"

    inventory_adjustments ||--o{ inventory_adjustment_items : "detalle"
    products ||--o{ inventory_adjustment_items : "producto"
    warehouses ||--o{ inventory_adjustments : "almacen"

    inventory_counts ||--o{ inventory_count_items : "conteo"
    products ||--o{ inventory_count_items : "producto"
    warehouses ||--o{ inventory_counts : "almacen"

    inventory_transfers ||--o{ inventory_transfer_items : "detalle"
    products ||--o{ inventory_transfer_items : "producto"
    warehouses ||--o{ inventory_transfers : "origen_destino"

    inventory_transfer_requests ||--o{ inventory_transfer_request_items : "solicitud"
    products ||--o{ inventory_transfer_request_items : "producto"

    production_orders ||--o{ production_order_outputs : "salidas"
    products ||--o{ production_order_outputs : "terminado"
    production_orders ||--o{ production_waste_logs : "mermas"
    waste_reasons ||--o{ production_waste_logs : "motivo"
    products ||--o{ production_waste_logs : "insumo"
```
