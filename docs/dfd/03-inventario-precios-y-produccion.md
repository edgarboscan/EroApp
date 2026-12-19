# DFD 03 — Inventario, Precios y Producción

Módulos cubiertos: `inventory`, `pricing`, `production`.

## 1. Catálogo, Recetas, Adicionales y Kardex (`inventory`)

```mermaid
flowchart LR
    USR["Almacenista / Supervisor"]
    P1(["Gestionar Productos, Presentaciones y Adicionales"])
    P2(["Registrar Ajuste / Traslado / Conteo Fisico"])
    P3(["Consultar Kardex (por Almacen / Producto)"])
    D_PRD[("products / product_presentations / product_addons / product_recipes")]
    D_STK[("inventory_stock")]
    D_KDX[("inventory_movements")]

    USR -->|"SKU, costos, alicuota IVA, receta y adicionales"| P1
    P1 -->|"Guardar catalogo y costo compuesto"| D_PRD
    USR -->|"Conteo fisico o movimiento manual"| P2
    P2 -->|"Recalcular existencias"| D_STK
    P2 -->|"Asentar entrada/salida/ajuste"| D_KDX
    USR -->|"Filtrar por fecha, almacen y producto"| P3
    D_KDX -->|"Trazabilidad de movimientos y saldos"| P3
    P3 -->|"Reporte Kardex"| USR
```

## 2. Gestión y Cambio Masivo de Precios (`pricing`)

```mermaid
flowchart LR
    USR["Gerente / Administrador"]
    P1(["Definir Reglas / Listas de Precios"])
    P2(["Simular Cambio Masivo con Reglas Tributarias"])
    P3(["Aplicar Precios a Catalogo"])
    D_PRD[("products / product_presentations")]
    D_EXR[("exchange_rates")]
    D_PRC[("price_lists / price_history")]

    USR -->|"Margen, factor o porcentaje de ajuste"| P1
    D_PRD -->|"Costo actual y alicuota IVA"| P2
    D_EXR -->|"Tasa oficial BCV"| P2
    P1 -->|"Reglas de calculo"| P2
    P2 -->|"Vista previa: Base + IVA = PVP"| USR
    USR -->|"Confirmar actualizacion"| P3
    P3 -->|"Actualizar PVP base"| D_PRD
    P3 -->|"Registrar auditoria de precios"| D_PRC
```

## 3. Órdenes de Producción y Transformación (`production`)

```mermaid
flowchart LR
    USR["Operador de Produccion"]
    P1(["Crear Orden de Produccion"])
    P2(["Ejecutar Consumo de Materia Prima"])
    P3(["Ingresar Producto Terminado"])
    D_REC[("product_recipes")]
    D_PRO[("production_orders")]
    D_STK[("inventory_stock")]
    D_KDX[("inventory_movements")]

    USR -->|"Producto compuesto y cantidad a producir"| P1
    D_REC -->|"Insumos requeridos por receta"| P1
    P1 -->|"Guardar orden"| D_PRO
    USR -->|"Confirmar ejecucion"| P2
    P2 -->|"Descontar insumos"| D_STK
    P2 -->|"Registrar salida por produccion"| D_KDX
    P2 -->|"Calcular costo real"| P3
    P3 -->|"Sumar stock terminado"| D_STK
    P3 -->|"Registrar entrada por produccion"| D_KDX
    P3 -->|"Cerrar orden"| D_PRO
```
