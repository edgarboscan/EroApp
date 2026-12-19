# DER 06 — Tributos, Contabilidad, Auditoría y Soporte

```mermaid
erDiagram
    companies ||--o{ tax_withholdings_iva : "retenciones_iva"
    suppliers ||--o{ tax_withholdings_iva : "proveedor"
    purchase_invoices ||--o{ tax_withholdings_iva : "factura"

    companies ||--o{ tax_withholdings_islr : "retenciones_islr"
    suppliers ||--o{ tax_withholdings_islr : "proveedor"
    purchase_invoices ||--o{ tax_withholdings_islr : "factura"

    companies ||--o{ accounting_accounts : "plan_cuentas"
    accounting_accounts ||--o{ accounting_accounts : "padre_hijo"
    companies ||--o{ accounting_account_mappings : "mapeos"
    accounting_accounts ||--o{ accounting_account_mappings : "cuenta"
    companies ||--o{ accounting_settings : "config"

    companies ||--o{ accounting_fiscal_years : "ejercicios"
    accounting_fiscal_years ||--o{ accounting_fiscal_periods : "periodos"
    accounting_fiscal_periods ||--o{ accounting_journal_entries : "asientos"
    accounting_journal_entries ||--o{ accounting_journal_lines : "lineas"
    accounting_accounts ||--o{ accounting_journal_lines : "imputa"
    accounting_journal_entries ||--o{ accounting_revaluation_logs : "reexpresion"
    accounting_inflation_indices ||--o{ accounting_revaluation_logs : "inpc"

    users ||--o{ audit_logs : "acciones_app"
    companies ||--o{ db_audit_logs : "triggers_bd"
    users ||--o{ notifications : "alertas"
    users ||--o{ user_notification_preferences : "preferencias"

    chat_conversations ||--o{ chat_conversation_participants : "participantes"
    users ||--o{ chat_conversation_participants : "usuario"
    chat_conversations ||--o{ chat_messages : "mensajes"
    users ||--o{ user_chat_statuses : "estado"

    dashboards ||--o{ dashboard_widgets : "widgets"
    users ||--o{ dashboard_layout : "layout"
    companies ||--o{ email_logs : "correos"
```
