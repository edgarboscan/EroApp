# DFD 04 — Punto de Venta (POS) y Restaurante

Módulos cubiertos: `pos`, `restaurant`.

## 1. Venta Multi-Moneda, Adicionales, Delivery/Pickup e Impresora Fiscal (`pos`)

```mermaid
flowchart LR
    CAJ["Cajero"]
    CLI["Cliente"]
    CAS["API Cashea"]
    FIS["Impresora Fiscal TFHKA (COM/TCP/Bridge)"]
    P1(["Armar Carrito (Productos, Peso/Presentacion, Adicionales)"])
    P2(["Cobro Multi-Moneda (USD/VES/IGTF/Cashea) y Entrega"])
    P3(["Registrar Venta y Descontar Inventario"])
    P4(["Construir Tramas TFHKA y Enviar Impresion"])
    P5(["Reimprimir / Anular Factura No Impresa (con Autorizacion)"])
    P6(["Reimprimir Solo Doc No Fiscal (Delivery / Pickup)"])
    BRG(["Puente Fiscal Local FIFO (scripts/fiscal-bridge)"])
    D_INV[("sales_invoices / sales_invoice_items / sales_payments")]
    D_STK[("inventory_stock / inventory_movements")]
    D_SHIFT[("cash_shifts / cash_registers")]

    CLI -->|"Pedido y forma de entrega (Tienda/Pickup/Delivery)"| CAJ
    CAJ -->|"Agregar items y adicionales"| P1
    P1 -->|"Totales, IVA e IGTF"| P2
    P2 -.->|"Validar orden Cashea"| CAS
    P2 -->|"Confirmar venta"| P3
    P3 -->|"Guardar factura y pagos"| D_INV
    P3 -->|"Descontar stock/receta/adicionales"| D_STK
    P3 -->|"Acumular en turno"| D_SHIFT
    P3 -->|"Factura + Adicionales con valor como producto + Comentarios (@)"| P4
    P4 -->|"1) Factura Fiscal (directo o via cola FIFO)"| BRG
    P4 -->|"2) Doc No Fiscal (Comprobante Delivery o Pickup)"| BRG
    BRG -->|"COM/Serial"| FIS
    FIS -->|"Estado S1 y confirmacion / error"| D_INV
    CAJ -->|"Si no se imprimio la factura"| P5
    P5 -->|"Actualizar estado / revertir stock y contabilidad"| D_INV
    P5 -->|"Reponer stock"| D_STK
    CAJ -->|"Si solo fallo el ticket Delivery/Pickup"| P6
    P6 -->|"Tramas 800/810 independientes"| BRG
```

## 2. Control de Turnos, Arqueo y Reportes Fiscales X/Z (`pos`)

```mermaid
flowchart LR
    CAJ["Cajero / Supervisor"]
    FIS["Impresora Fiscal TFHKA"]
    P1(["Apertura de Turno y Fondo Inicial"])
    P2(["Movimientos de Caja (Entradas / Salidas)"])
    P3(["Emitir Reporte X o Cierre Z"])
    P4(["Cierre, Arqueo y PDF Oficial"])
    P5(["Detectar Equipo / Leer Serial Fiscal (S1/S5)"])
    D_REG[("cash_registers")]
    D_SHF[("cash_shifts / cash_movements")]
    D_REP[("fiscal_reports")]
    PDF["Visor / Descarga PDF (X/Z y Acta de Caja)"]

    CAJ -->|"Abrir caja"| P1
    P1 -->|"Crear turno OPEN"| D_SHF
    CAJ -->|"Registrar ingreso/egreso"| P2
    P2 -->|"Persistir movimiento"| D_SHF
    CAJ -->|"Solicitar X o Z (valida Z previo del dia)"| P3
    P3 <-->|"Imprimir I0X/I0Z y consultar memoria U0Z"| FIS
    P3 -->|"Guardar snapshot fiscal"| D_REP
    D_REP -->|"GET /api/pos/fiscal-reports/:id/pdf"| PDF
    CAJ -->|"Conteo fisico USD/VES"| P4
    P4 -->|"Cerrar turno y calcular diferencia"| D_SHF
    D_SHF -->|"GET /api/pos/shifts/:id/pdf"| PDF
    CAJ -->|"Configurar caja en equipo"| P5
    P5 <-->|"Detectar COM y leer serial SENIAT"| FIS
    P5 -->|"Guardar serial y puerto"| D_REG
```

## 3. Operación de Restaurante y Comandas (`restaurant`)

```mermaid
flowchart LR
    MES["Mesonero / Cajero"]
    COC["Cocina / Barra"]
    P1(["Abrir Mesa y Crear Comanda"])
    P2(["Agregar Platos y Adicionales"])
    P3(["Enviar a Cocina / Actualizar Estado"])
    P4(["Importar Comanda al POS y Facturar"])
    D_ORD[("restaurant_tables / restaurant_orders / restaurant_order_items")]
    POS(["POST /api/pos/sales"])

    MES -->|"Asignar mesa"| P1
    P1 -->|"Guardar orden"| D_ORD
    MES -->|"Items y modificadores"| P2
    P2 -->|"Actualizar comanda"| D_ORD
    P2 -->|"Ticket de preparacion"| COC
    COC -->|"Listo para servir"| P3
    P3 -->|"Actualizar estado"| D_ORD
    MES -->|"Cerrar cuenta"| P4
    D_ORD -->|"Cargar renglones al carrito"| POS
    POS -->|"Marcar comanda como facturada"| D_ORD
```
