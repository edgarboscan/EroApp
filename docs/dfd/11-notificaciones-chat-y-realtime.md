# DFD 11 — Notificaciones, Chat Interno y Tiempo Real (SSE)

Módulos cubiertos: `notifications`, `chat`, `realtime`.

## 1. Notificaciones, Chat Interno y Canal SSE

```mermaid
flowchart LR
    USR1["Usuario Emisor"]
    USR2["Usuario Receptor"]
    EVT["Eventos del Sistema (CxP, POS, Stock, Auditoria)"]
    P1(["Crear y Listar Notificaciones"])
    P2(["Gestionar Preferencias de Alerta"])
    P3(["Enviar / Leer Mensajes de Chat"])
    P4(["Stream SSE (/api/realtime)"])
    D_NOT[("notifications / notification_preferences")]
    D_CHT[("chat_channels / chat_messages")]

    EVT -->|"Generar alerta"| P1
    P1 -->|"Guardar notificacion"| D_NOT
    USR2 -->|"Configurar canales"| P2
    P2 -->|"Actualizar preferencias"| D_NOT
    USR1 -->|"Mensaje de texto"| P3
    P3 -->|"Persistir mensaje"| D_CHT
    P3 -->|"Emitir evento"| P4
    P1 -->|"Emitir evento"| P4
    P4 -->|"Actualizacion en vivo (sin recargar)"| USR2
    USR2 -->|"Consultar historial / no leidos"| P3
    D_CHT -->|"Mensajes y contador"| USR2
```
