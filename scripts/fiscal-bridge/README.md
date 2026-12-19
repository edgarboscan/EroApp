# Puente Fiscal Local — AUREO ERP

Servicio ligero en Node.js con **cola secuencial FIFO por puerto COM** para evitar bloqueos y timeouts al imprimir facturas fiscales y comprobantes no fiscales (Delivery / Pickup) desde una o varias cajas en red LAN.

## Ejecución
```powershell
node scripts/fiscal-bridge/server.mjs
```

## Variables de entorno opcionales
- `BRIDGE_PORT` (por defecto `8085`)
- `DEFAULT_COM_PORT` (por defecto `COM4`)
- `DEFAULT_BAUD_RATE` (por defecto `9600`)
- `WRITE_TIMEOUT_MS` (por defecto `10000`)

## Configuración en AUREO ERP
En **Configuración → Empresa & Reglas → Cajas Registradoras**, en **URL Puente Fiscal Local** coloque:
```
http://127.0.0.1:8085
```
(o la IP LAN de la PC donde está conectada la impresora fiscal).
