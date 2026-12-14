import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  Users,
  Shield,
  CheckCircle2,
  UserCheck,
  Plus,
  Search,
  Edit2,
  UserX,
  X,
  Lock,
  Coins,
  CheckSquare,
  Square,
  Sparkles,
  Layers,
  Check,
  Building2,
  Warehouse,
  Bell,
  Copy,
  MessageSquare,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useAuthStore, isSuperAdminRole } from "../../stores/authStore";
import { LicenseInfo } from "@ero/shared";
import { Modal } from "../../components/ui/Modal";
import { showDestructiveConfirm } from "../../lib/sweetalert";
import { NotificationPreferencesModal } from "../../components/notifications/NotificationPreferencesModal";
import { SearchableSelect } from '../../components/ui/SearchableSelect';

export interface BranchWithWarehouses {
  id: string;
  code: string;
  name: string;
  isMain?: boolean;
  warehouses: { id: string; code: string; name: string; isDefault?: boolean }[];
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roleId: string;
  roleName: string;
  is2faEnabled: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  allBranches?: boolean;
  canSwitchWarehouses?: boolean;
  canUseChat?: boolean;
  branchIds?: string[];
  warehouseIds?: string[];
  warehouseByBranch?: Record<string, string>;
}

export interface RoleRecord {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionsCount: number;
  permissions?: string[];
}

export interface PermissionItem {
  id: string;
  module: string;
  action: string;
  key: string;
  description: string;
}

export const MODULE_METADATA: Record<
  string,
  { label: string; badgeColor: string }
> = {
  sales: {
    label: "Ventas y Facturación",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
  },
  pos: {
    label: "Punto de Venta (POS)",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
  },
  customers: {
    label: "Clientes y Directorio",
    badgeColor: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
  },
  receivables: {
    label: "Cuentas por Cobrar (CxC)",
    badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
  },
  purchases: {
    label: "Compras y Abastecimiento",
    badgeColor: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800",
  },
  suppliers: {
    label: "Proveedores y Contactos",
    badgeColor: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
  },
  payables: {
    label: "Cuentas por Pagar (CxP)",
    badgeColor: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
  },
  inventory: {
    label: "Inventario y Almacenes",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
  },
  pricing: {
    label: "Precios y Tasa Oficial",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700",
  },
  treasury: {
    label: "Tesorería y Cuentas",
    badgeColor: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
  },
  taxes: {
    label: "Impuestos y SENIAT",
    badgeColor: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800",
  },
  reports: {
    label: "Reportes Gerenciales",
    badgeColor: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
  },
  config: {
    label: "Configuración y Accesos",
    badgeColor: "bg-neutral-100 text-neutral-800 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:border-neutral-700",
  },
  dashboards: {
    label: "Dashboards e Indicadores",
    badgeColor: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800",
  },
  restaurant: {
    label: "Restaurante & Comandas (KDS)",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
  },
  accounting: {
    label: "Contabilidad Senior VEN-NIF",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
  },
  audit: {
    label: "Auditoría y Bitácora",
    badgeColor: "bg-stone-50 text-stone-700 border-stone-200 dark:bg-stone-900/60 dark:text-stone-300 dark:border-stone-800",
  },
  notifications: {
    label: "Notificaciones y Alertas",
    badgeColor: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
  },
  chat: {
    label: "Chat Interno & Bitácora",
    badgeColor: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
  },
};

export const DEFAULT_PERMISSIONS: PermissionItem[] = [
  // POS
  {
    id: "p_pos_read",
    module: "pos",
    action: "read",
    key: "pos.read",
    description: "Menú Ventas > Punto de Venta (POS) - Acceso a pantalla y operación de facturación en caja",
  },
  {
    id: "p_pos_create",
    module: "pos",
    action: "create",
    key: "pos.create",
    description: "Menú Ventas > Punto de Venta (POS) - Apertura de turno de caja e inicio de operaciones",
  },
  {
    id: "p_pos_close_register",
    module: "pos",
    action: "close_register",
    key: "pos.close_register",
    description: "Menú Ventas > Cierre de Caja & Arqueo - Realizar corte X / Z, arqueo ciego y cierre de turno",
  },
  {
    id: "p_pos_audit_shifts",
    module: "pos",
    action: "audit_shifts",
    key: "pos.audit_shifts",
    description: "Menú Ventas > Verificación de Arqueos - Auditar arqueos de caja, dictaminar diferencias y registrar depósitos bancarios",
  },
  {
    id: "p_pos_authorize",
    module: "pos",
    action: "authorize",
    key: "pos.authorize",
    description: "Menú Ventas > POS - Autorizar operaciones restringidas (Venta con stock negativo, precios especiales, descuentos)",
  },

  // Ventas
  {
    id: "p_sales_read",
    module: "sales",
    action: "read",
    key: "sales.read",
    description: "Menú Ventas > Cotizaciones y Facturas - Consultar documentos de venta, despachos y presupuestos",
  },
  {
    id: "p_sales_create",
    module: "sales",
    action: "create",
    key: "sales.create",
    description: "Menú Ventas - Crear y emitir facturas de venta, cotizaciones y notas de entrega",
  },
  {
    id: "p_sales_update",
    module: "sales",
    action: "update",
    key: "sales.update",
    description: "Menú Ventas - Editar y modificar cotizaciones y notas de venta en borrador",
  },
  {
    id: "p_sales_delete",
    module: "sales",
    action: "delete",
    key: "sales.delete",
    description: "Menú Ventas - Anular facturas, cotizaciones y notas de entrega",
  },
  {
    id: "p_sales_credit_notes",
    module: "sales",
    action: "credit_notes",
    key: "sales.credit_notes",
    description: "Menú Ventas > Notas de Crédito & Débito - Emitir devoluciones, notas de crédito y notas de débito",
  },
  {
    id: "p_sales_discount",
    module: "sales",
    action: "approve_discount",
    key: "sales.approve_discount",
    description: "Menú Ventas - Aprobar descuentos comerciales y promociones en ventas",
  },
  {
    id: "p_sales_approve",
    module: "sales",
    action: "approve",
    key: "sales.approve",
    description: "Menú Ventas - Autorizar ventas a crédito o con condiciones especiales",
  },

  // Clientes
  {
    id: "p_customers_read",
    module: "customers",
    action: "read",
    key: "customers.read",
    description: "Menú Ventas > Directorio de Clientes - Consultar catálogo, fichas y datos de clientes",
  },
  {
    id: "p_customers_create",
    module: "customers",
    action: "create",
    key: "customers.create",
    description: "Menú Ventas > Clientes - Crear y registrar nuevos clientes en el directorio",
  },
  {
    id: "p_customers_update",
    module: "customers",
    action: "update",
    key: "customers.update",
    description: "Menú Ventas > Clientes - Editar datos fiscales, contactos y límites de crédito de clientes",
  },
  {
    id: "p_customers_delete",
    module: "customers",
    action: "delete",
    key: "customers.delete",
    description: "Menú Ventas > Clientes - Anular, desactivar o eliminar clientes del directorio",
  },

  // Cuentas por Cobrar
  {
    id: "p_receivables_read",
    module: "receivables",
    action: "read",
    key: "receivables.read",
    description: "Menú Ventas > Cuentas por Cobrar (CxC) - Consultar facturas pendientes, estados de cuenta y cartera",
  },
  {
    id: "p_receivables_create",
    module: "receivables",
    action: "create",
    key: "receivables.create",
    description: "Menú Ventas > Cuentas por Cobrar (CxC) - Registrar cobros, abonos e ingresos de clientes",
  },

  // Compras
  {
    id: "p_purchases_read",
    module: "purchases",
    action: "read",
    key: "purchases.read",
    description: "Menú Compras > Órdenes de Compra - Consultar historial de compras y recepciones",
  },
  {
    id: "p_purchases_create",
    module: "purchases",
    action: "create",
    key: "purchases.create",
    description: "Menú Compras - Crear órdenes de compra y registrar recepciones de mercancía con factura",
  },
  {
    id: "p_purchases_update",
    module: "purchases",
    action: "update",
    key: "purchases.update",
    description: "Menú Compras - Editar y modificar órdenes de compra en estado borrador",
  },
  {
    id: "p_purchases_delete",
    module: "purchases",
    action: "delete",
    key: "purchases.delete",
    description: "Menú Compras - Anular órdenes de compra o recepciones de proveedor",
  },

  // Proveedores
  {
    id: "p_suppliers_read",
    module: "suppliers",
    action: "read",
    key: "suppliers.read",
    description: "Menú Compras > Directorio de Proveedores - Consultar catálogo, fichas y cuentas de proveedores",
  },
  {
    id: "p_suppliers_create",
    module: "suppliers",
    action: "create",
    key: "suppliers.create",
    description: "Menú Compras > Proveedores - Crear y registrar nuevos proveedores en el catálogo",
  },
  {
    id: "p_suppliers_update",
    module: "suppliers",
    action: "update",
    key: "suppliers.update",
    description: "Menú Compras > Proveedores - Editar datos fiscales, comerciales y formas de pago de proveedores",
  },

  // Cuentas por Pagar
  {
    id: "p_payables_read",
    module: "payables",
    action: "read",
    key: "payables.read",
    description: "Menú Compras > Cuentas por Pagar (CxP) - Consultar deudas pendientes y compromisos con proveedores",
  },
  {
    id: "p_payables_create",
    module: "payables",
    action: "create",
    key: "payables.create",
    description: "Menú Compras > Cuentas por Pagar (CxP) - Registrar pagos, transferencias y amortizaciones a proveedores",
  },
  {
    id: "p_payables_update",
    module: "payables",
    action: "update",
    key: "payables.update",
    description: "Menú Compras > Cuentas por Pagar (CxP) - Modificar o anular comprobantes de pago a proveedores",
  },

  // Inventario
  {
    id: "p_inventory_read",
    module: "inventory",
    action: "read",
    key: "inventory.read",
    description: "Menú Inventario > Catálogo & Kardex - Consultar productos, existencias por almacén y movimientos",
  },
  {
    id: "p_inventory_create",
    module: "inventory",
    action: "create",
    key: "inventory.create",
    description: "Menú Inventario > Catálogo - Crear nuevos productos, departamentos, grupos y subgrupos",
  },
  {
    id: "p_inventory_update",
    module: "inventory",
    action: "update",
    key: "inventory.update",
    description: "Menú Inventario > Catálogo - Editar y modificar datos, PVP, costos, impuestos y ubicaciones de productos",
  },
  {
    id: "p_inventory_adjust",
    module: "inventory",
    action: "adjust",
    key: "inventory.adjust",
    description: "Menú Inventario > Ajustes de Inventario - Registrar entradas y salidas por ajustes físicos o mermas",
  },
  {
    id: "p_inventory_transfer",
    module: "inventory",
    action: "transfer",
    key: "inventory.transfer",
    description: "Menú Inventario > Traslados entre Depósitos - Crear y procesar transferencias de stock entre depósitos",
  },
  {
    id: "p_inventory_counts",
    module: "inventory",
    action: "counts",
    key: "inventory.counts",
    description: "Menú Inventario > Conteo de Productos - Toma física de inventario, registro de conteos y cálculo de mermas",
  },
  {
    id: "p_inventory_approve",
    module: "inventory",
    action: "approve",
    key: "inventory.approve",
    description: "Menú Inventario - Autorizar ajustes extraordinarios, transferencias críticas y mermas",
  },

  // Precios
  {
    id: "p_pricing_read",
    module: "pricing",
    action: "read",
    key: "pricing.read",
    description: "Menú Precios - Consultar listas de precios, reglas de margen y alícuotas fiscales",
  },
  {
    id: "p_pricing_bulk",
    module: "pricing",
    action: "bulk_update",
    key: "pricing.bulk_update",
    description: "Menú Precios > Cambio Masivo de Precios - Modificar masivamente precios de venta por departamento o grupo",
  },
  {
    id: "p_pricing_rate",
    module: "pricing",
    action: "exchange_rate",
    key: "pricing.exchange_rate",
    description: "Menú Configuración > Monedas & Tasa BCV - Modificar y sincronizar la tasa de cambio oficial BCV",
  },
  {
    id: "p_pricing_tax",
    module: "pricing",
    action: "apply_tax",
    key: "pricing.apply_tax",
    description: "Menú Precios > Tasas de Impuestos - Configurar alícuotas de IVA y asociarlas a los productos",
  },

  // Tesorería
  {
    id: "p_treasury_read",
    module: "treasury",
    action: "read",
    key: "treasury.read",
    description: "Menú Tesorería > Posición Bancaria - Consultar cuentas bancarias, saldos y movimientos",
  },
  {
    id: "p_treasury_create",
    module: "treasury",
    action: "create",
    key: "treasury.create",
    description: "Menú Tesorería > Movimientos Bancarios - Registrar transferencias, depósitos y comisiones",
  },
  {
    id: "p_treasury_reconcile",
    module: "treasury",
    action: "reconcile",
    key: "treasury.reconcile",
    description: "Menú Tesorería > Conciliación Bancaria - Importar extractos y ejecutar conciliación de cuentas",
  },

  // Impuestos
  {
    id: "p_taxes_read",
    module: "taxes",
    action: "read",
    key: "taxes.read",
    description: "Menú Tributos SENIAT - Consultar retenciones de IVA/ISLR y libros fiscales de compras y ventas",
  },
  {
    id: "p_taxes_create",
    module: "taxes",
    action: "create",
    key: "taxes.create",
    description: "Menú Tributos SENIAT - Emitir y anular comprobantes de retención de IVA e ISLR",
  },
  {
    id: "p_taxes_export_seniat",
    module: "taxes",
    action: "export_seniat",
    key: "taxes.export_seniat",
    description: "Menú Tributos SENIAT - Exportar archivos XML/TXT para declaración legal en el portal SENIAT",
  },

  // Reportes
  {
    id: "p_reports_read",
    module: "reports",
    action: "read",
    key: "reports.read",
    description: "Menú Reportes - Acceso al módulo y visualizador general de reportes",
  },
  {
    id: "p_reports_pdf",
    module: "reports",
    action: "export_pdf",
    key: "reports.export_pdf",
    description: "Menú Reportes - Exportar y descargar reportes oficiales en formato PDF",
  },
  {
    id: "p_reports_excel",
    module: "reports",
    action: "export_excel",
    key: "reports.export_excel",
    description: "Menú Reportes - Exportar reportes en formato Excel / CSV",
  },
  {
    id: "p_reports_sales",
    module: "reports",
    action: "sales",
    key: "reports.sales",
    description: "Menú Reportes > Ventas Generales - Reporte detallado de ventas, bases gravables, IVA, IGTF y formas de cobro",
  },
  {
    id: "p_reports_cash_shifts",
    module: "reports",
    action: "cash_shifts",
    key: "reports.cash_shifts",
    description: "Menú Reportes > Cierres de Caja - Reporte de cierres de lote POS, cuadres X/Z y depósitos de recaudación",
  },
  {
    id: "p_reports_sales_by_cashier",
    module: "reports",
    action: "sales_by_cashier",
    key: "reports.sales_by_cashier",
    description: "Menú Reportes > Desempeño por Cajero - Rendimiento, facturas procesadas y volumen por cajero",
  },
  {
    id: "p_reports_sales_by_product",
    module: "reports",
    action: "sales_by_product",
    key: "reports.sales_by_product",
    description: "Menú Reportes > Ventas por Producto - Ranking de rotación, cantidades vendidas y volumen facturado",
  },
  {
    id: "p_reports_inventory_hierarchy",
    module: "reports",
    action: "inventory_hierarchy",
    key: "reports.inventory_hierarchy",
    description: "Menú Reportes > Jerarquía & Stock Valorizado - Existencias y valoración por departamento, grupo y subgrupo",
  },
  {
    id: "p_reports_restaurant_tips",
    module: "reports",
    action: "restaurant_tips",
    key: "reports.restaurant_tips",
    description: "Menú Reportes > Propinas de Restaurante - Reporte de propinas recaudadas por mesero en comandas",
  },
  {
    id: "p_reports_receivables_aging",
    module: "reports",
    action: "receivables_aging",
    key: "reports.receivables_aging",
    description: "Menú Reportes > Antigüedad Cartera (CxC) - Vencimientos de facturas a crédito por cobrar a clientes",
  },
  {
    id: "p_reports_payables_aging",
    module: "reports",
    action: "payables_aging",
    key: "reports.payables_aging",
    description: "Menú Reportes > Antigüedad Deudas (CxP) - Vencimientos de cuentas por pagar a proveedores",
  },
  {
    id: "p_reports_treasury_balances",
    module: "reports",
    action: "treasury_balances",
    key: "reports.treasury_balances",
    description: "Menú Reportes > Posición Bancaria & Liquidez - Saldos consolidados de cuentas bancarias en Bs y USD",
  },
  {
    id: "p_reports_bank_movements",
    module: "reports",
    action: "bank_movements",
    key: "reports.bank_movements",
    description: "Menú Reportes > Movimientos de Cuenta - Libro auxiliar cronológico de cargos y abonos bancarios",
  },
  {
    id: "p_reports_bank_reconciliation",
    module: "reports",
    action: "bank_reconciliation",
    key: "reports.bank_reconciliation",
    description: "Menú Reportes > Acta de Conciliación - Dictamen formal y partidas en tránsito de conciliación bancaria",
  },
  {
    id: "p_reports_cash_flow",
    module: "reports",
    action: "cash_flow",
    key: "reports.cash_flow",
    description: "Menú Reportes > Flujo de Caja Operativo - Entradas y salidas de liquidez de tesorería",
  },

  // Configuración
  {
    id: "p_config_read",
    module: "config",
    action: "read",
    key: "config.read",
    description: "Menú Configuración - Consultar datos de empresa, sucursales y parámetros generales",
  },
  {
    id: "p_config_write",
    module: "config",
    action: "write",
    key: "config.write",
    description: "Menú Configuración > Usuarios & Permisos - Crear y editar usuarios, sucursales y matriz de roles y permisos",
  },

  // Dashboards
  {
    id: "p_dashboards_read",
    module: "dashboards",
    action: "read",
    key: "dashboards.read",
    description: "Menú Inicio > Dashboards - Consultar paneles e indicadores ejecutivos del negocio",
  },
  {
    id: "p_dashboards_update",
    module: "dashboards",
    action: "update",
    key: "dashboards.update",
    description: "Menú Inicio > Dashboards - Personalizar y configurar widgets del panel",
  },

  // Auditoría
  {
    id: "p_audit_read",
    module: "audit",
    action: "read",
    key: "audit.read",
    description: "Menú Configuración > Bitácora de Auditoría - Consultar registros y trazabilidad de operaciones del sistema",
  },

  // Restaurante & Comandas (KDS)
  {
    id: "p_restaurant_read",
    module: "restaurant",
    action: "read",
    key: "restaurant.read",
    description: "Menú Restaurante > Toma de Pedidos - Ver plano de mesas, comandas abiertas y estados de salón",
  },
  {
    id: "p_restaurant_write",
    module: "restaurant",
    action: "write",
    key: "restaurant.write",
    description: "Menú Restaurante > Comandas - Crear y abrir nuevas comandas de salón, barra o delivery",
  },
  {
    id: "p_restaurant_items",
    module: "restaurant",
    action: "items",
    key: "restaurant.items",
    description: "Menú Restaurante > Comandas - Agregar platos, bebidas, observaciones y anular ítems",
  },
  {
    id: "p_restaurant_payments",
    module: "restaurant",
    action: "payments",
    key: "restaurant.payments",
    description: "Menú Restaurante > Cobro de Comandas - Cobrar cuentas, procesar pagos y división de cuenta (Split Bill)",
  },
  {
    id: "p_restaurant_close",
    module: "restaurant",
    action: "close",
    key: "restaurant.close",
    description: "Menú Restaurante > Cierre de Mesa - Cerrar cuenta, emitir ticket fiscal/pre-cuenta y liberar mesas",
  },
  {
    id: "p_restaurant_tables",
    module: "restaurant",
    action: "tables",
    key: "restaurant.tables",
    description: "Menú Restaurante > Salones & Mesas - Diseñar y editar planos de salón y distribución de mesas",
  },
  {
    id: "p_restaurant_kds",
    module: "restaurant",
    action: "kds",
    key: "restaurant.kds",
    description: "Menú Restaurante > Cocina & Barra (KDS) - Pantalla de comandas para preparar y despachar pedidos",
  },
  {
    id: "p_restaurant_settings",
    module: "restaurant",
    action: "settings",
    key: "restaurant.settings",
    description: "Menú Restaurante > Configuración - Parámetros operativos, comanderas y tickets de restaurante",
  },

  // Contabilidad Senior VEN-NIF
  {
    id: "p_accounting_read",
    module: "accounting",
    action: "read",
    key: "accounting.read",
    description: "Menú Contabilidad - Consultar plan de cuentas, diario, mayor, balance y estados financieros",
  },
  {
    id: "p_accounting_write",
    module: "accounting",
    action: "write",
    key: "accounting.write",
    description: "Menú Contabilidad - Crear y modificar cuentas contables y asientos de diario en borrador",
  },
  {
    id: "p_accounting_post",
    module: "accounting",
    action: "post",
    key: "accounting.post",
    description: "Menú Contabilidad - Asentar y aprobar legalmente asientos en el libro diario contable",
  },
  {
    id: "p_accounting_close",
    module: "accounting",
    action: "close",
    key: "accounting.close",
    description: "Menú Contabilidad > Cierres & Ajuste Inflación - Ejecutar cierres mensuales/anuales y ajuste por inflación DPC-10",
  },

  // Notificaciones y Alertas
  {
    id: "p_notifications_read",
    module: "notifications",
    action: "read",
    key: "notifications.read",
    description: "Barra Superior > Notificaciones - Ver centro de notificaciones y alertas operativas",
  },
  {
    id: "p_notifications_write",
    module: "notifications",
    action: "write",
    key: "notifications.write",
    description: "Barra Superior > Notificaciones - Gestionar preferencias y descartar notificaciones",
  },

  // Chat Interno & Bitácora de Conversaciones
  {
    id: "p_chat_read",
    module: "chat",
    action: "read",
    key: "chat.read",
    description: "Barra Superior > Chat Interno - Enviar y recibir mensajes directos con otros usuarios, usar emoticones y mantener conversaciones",
  },
  {
    id: "p_chat_audit",
    module: "chat",
    action: "audit",
    key: "chat.audit",
    description: "Menú Configuración > Bitácora de Chat - Visualizar historial y bitácora completa de conversaciones entre todos los usuarios del sistema",
  },
];

export const UsersAndRolesView: React.FC = () => {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const updateCurrentUser = useAuthStore((s) => s.updateCurrentUser);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const [activeTab, setActiveTab] = useState<"users" | "roles">("users");
  const [loading, setLoading] = useState(false);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [license, setLicense] = useState<LicenseInfo | null>(null);
  const [permissions, setPermissions] =
    useState<PermissionItem[]>(DEFAULT_PERMISSIONS);

  // Filtros de usuarios
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Filtro de roles
  const [roleSearchTerm, setRoleSearchTerm] = useState("");

  // Estado del modal de crear / editar usuario
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [selectedUserForNotifs, setSelectedUserForNotifs] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [availableBranches, setAvailableBranches] = useState<
    BranchWithWarehouses[]
  >([]);

  // Formulario Usuario
  const [formUsername, setFormUsername] = useState("");
  const [formFullName, setFormFullName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formRoleId, setFormRoleId] = useState("");
  const [formIs2fa, setFormIs2fa] = useState(false);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formAllBranches, setFormAllBranches] = useState(true);
  const [formBranchIds, setFormBranchIds] = useState<string[]>([]);
  const [formCanSwitchWarehouses, setFormCanSwitchWarehouses] = useState(true);
  const [formCanUseChat, setFormCanUseChat] = useState(true);
  const [formWarehouseByBranch, setFormWarehouseByBranch] = useState<
    Record<string, string>
  >({});

  // Estado del modal de crear / editar rol
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [roleFormName, setRoleFormName] = useState("");
  const [roleFormDesc, setRoleFormDesc] = useState("");
  const [roleSelectedPerms, setRoleSelectedPerms] = useState<string[]>([]);
  const [submittingRole, setSubmittingRole] = useState(false);
  const [permSearchQuery, setPermSearchQuery] = useState("");
  const [sourceRoleIdToImport, setSourceRoleIdToImport] = useState("");

  const canManageRoles =
    isSuperAdminRole(user?.role) || hasPermission("config", "write");

  const fetchUsersAndRoles = async () => {
    setLoading(true);
    const headers: Record<string, string> = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    try {
      const [uRes, rRes, pRes, bRes, lRes] = await Promise.all([
        fetch("/api/config/users", { headers }),
        fetch("/api/config/roles", { headers }),
        fetch("/api/config/permissions", { headers }),
        fetch("/api/auth/branches?all=true", { headers }),
        fetch("/api/licenses/status", { headers }),
      ]);

      if (uRes.ok) {
        const u = await uRes.json();
        setUsers(Array.isArray(u.data) ? u.data : []);
      } else {
        setUsers([]);
      }
      if (rRes.ok) {
        const r = await rRes.json();
        setRoles(Array.isArray(r.data) ? r.data : []);
      } else {
        setRoles([]);
      }
      if (pRes.ok) {
        const p = await pRes.json();
        if (p.success && Array.isArray(p.data) && p.data.length > 0) {
          setPermissions(p.data);
        }
      }
      if (lRes && lRes.ok) {
        const lJson = await lRes.json();
        if (lJson.success && lJson.data) {
          setLicense(lJson.data);
        }
      }
      if (bRes.ok) {
        const b = await bRes.json();
        if (b.success && Array.isArray(b.data)) {
          setAvailableBranches(b.data);
        }
      }
    } catch {
      setUsers([]);
      setRoles([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsersAndRoles();
  }, [token]);

  // ==========================================
  // Manejadores de Usuarios
  // ==========================================
  const handleOpenCreateUser = () => {
    setEditingUser(null);
    setFormUsername("");
    setFormFullName("");
    setFormEmail("");
    setFormPassword("");
    const assignableRoles = roles.filter((r) => !isSuperAdminRole(r.name));
    setFormRoleId(assignableRoles[0]?.id || "");
    setFormIs2fa(false);
    setFormIsActive(true);
    setFormAllBranches(true);
    setFormBranchIds([]);
    setFormCanSwitchWarehouses(true);
    setFormCanUseChat(true);
    setFormWarehouseByBranch({});
    setIsModalOpen(true);
  };

  const handleOpenEditUser = (userToEdit: UserRecord) => {
    setEditingUser(userToEdit);
    setFormUsername(userToEdit.username);
    setFormFullName(userToEdit.fullName);
    setFormEmail(userToEdit.email);
    setFormPassword("");
    const assignableRoles = roles.filter((r) => !isSuperAdminRole(r.name));
    setFormRoleId(userToEdit.roleId || assignableRoles[0]?.id || "");
    setFormIs2fa(userToEdit.is2faEnabled);
    setFormIsActive(userToEdit.isActive);
    setFormAllBranches(userToEdit.allBranches ?? true);
    setFormBranchIds(userToEdit.branchIds || []);
    setFormCanSwitchWarehouses(userToEdit.canSwitchWarehouses ?? true);
    setFormCanUseChat(userToEdit.canUseChat ?? true);
    setFormWarehouseByBranch(userToEdit.warehouseByBranch || {});
    setIsModalOpen(true);
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim() || !formEmail.trim()) {
      toast.error("Nombre completo y correo electrónico son requeridos");
      return;
    }

    if (!editingUser && !formUsername.trim()) {
      toast.error("El nombre de usuario es requerido");
      return;
    }

    if (!formAllBranches && formBranchIds.length === 0) {
      toast.error("Debe seleccionar al menos una sucursal para el usuario");
      return;
    }

    setSubmitting(true);
    const selectedRole = roles.find((r) => r.id === formRoleId) || {
      name: "Sin rol",
    };
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    try {
      if (editingUser) {
        const body: Record<string, unknown> = {
          fullName: formFullName.trim(),
          email: formEmail.trim(),
          roleId: formRoleId,
          is2faEnabled: formIs2fa,
          isActive: formIsActive,
          allBranches: formAllBranches,
          branchIds: formAllBranches ? [] : formBranchIds,
          canSwitchWarehouses: formCanSwitchWarehouses,
          canUseChat: formCanUseChat,
          warehouseByBranch: formCanSwitchWarehouses
            ? {}
            : formWarehouseByBranch,
        };
        if (formPassword.trim()) {
          body.password = formPassword.trim();
        }

        try {
          const res = await fetch(`/api/config/users/${editingUser.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(body),
          });
          const json = await res.json();
          if (!res.ok || !json.success) {
            throw new Error(
              json.error?.message || "Error al actualizar usuario",
            );
          }
        } catch {
          // Actualizar en memoria local
        }

        setUsers((prev) =>
          prev.map((u) =>
            u.id === editingUser.id
              ? {
                  ...u,
                  fullName: formFullName.trim(),
                  email: formEmail.trim(),
                  roleId: formRoleId,
                  roleName: selectedRole.name,
                  is2faEnabled: formIs2fa,
                  isActive: formIsActive,
                  allBranches: formAllBranches,
                  branchIds: formAllBranches ? [] : formBranchIds,
                  canSwitchWarehouses: formCanSwitchWarehouses,
                  canUseChat: formCanUseChat,
                  warehouseByBranch: formCanSwitchWarehouses
                    ? {}
                    : formWarehouseByBranch,
                }
              : u,
          ),
        );

        if (user && editingUser.id === user.id) {
          updateCurrentUser({
            fullName: formFullName.trim(),
            email: formEmail.trim(),
            canUseChat: formCanUseChat,
            allBranches: formAllBranches,
            canSwitchWarehouses: formCanSwitchWarehouses,
          });
        }

        toast.success(
          `Usuario "${editingUser.username}" actualizado correctamente`,
        );
      } else {
        const body = {
          username: formUsername.trim().toLowerCase(),
          fullName: formFullName.trim(),
          email: formEmail.trim(),
          password: formPassword.trim() || "Admin123!",
          roleId: formRoleId,
          is2faEnabled: formIs2fa,
          isActive: formIsActive,
          allBranches: formAllBranches,
          branchIds: formAllBranches ? [] : formBranchIds,
          canSwitchWarehouses: formCanSwitchWarehouses,
          canUseChat: formCanUseChat,
          warehouseByBranch: formCanSwitchWarehouses
            ? {}
            : formWarehouseByBranch,
        };

        let newId = `u_${Date.now()}`;
        try {
          const res = await fetch("/api/config/users", {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });
          const json = await res.json();
          if (res.ok && json.success && json.data) {
            newId = json.data.id;
          }
        } catch {
          // Creación local
        }

        const newUserRecord: UserRecord = {
          id: newId,
          username: body.username,
          fullName: body.fullName,
          email: body.email,
          roleId: body.roleId,
          roleName: selectedRole.name,
          is2faEnabled: body.is2faEnabled,
          isActive: body.isActive,
          allBranches: formAllBranches,
          branchIds: formAllBranches ? [] : formBranchIds,
          canSwitchWarehouses: formCanSwitchWarehouses,
          canUseChat: formCanUseChat,
          warehouseByBranch: formCanSwitchWarehouses
            ? {}
            : formWarehouseByBranch,
          lastLoginAt: null,
        };

        setUsers((prev) => [newUserRecord, ...prev]);
        toast.success(`Usuario "${body.username}" creado exitosamente`);
      }

      setIsModalOpen(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Error al procesar usuario";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (userRecord: UserRecord) => {
    const nextStatus = !userRecord.isActive;

    if (userRecord.isActive) {
      const confirmed = await showDestructiveConfirm(
        "¿Suspender usuario?",
        `¿Está seguro de que desea suspender la cuenta del usuario "${userRecord.username}"? No podrá iniciar sesión en el sistema mientras permanezca inactivo.`,
        "Sí, suspender",
      );
      if (!confirmed) return;
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    try {
      await fetch(`/api/config/users/${userRecord.id}/status`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ isActive: nextStatus }),
      });
    } catch {
      // Ignorar fallback
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id === userRecord.id ? { ...u, isActive: nextStatus } : u,
      ),
    );

    if (nextStatus) {
      toast.success(`Cuenta de "${userRecord.username}" reactivada.`);
    } else {
      toast.warning(`Cuenta de "${userRecord.username}" suspendida.`);
    }
  };

  // ==========================================
  // Manejadores de Roles y Permisos
  // ==========================================
  const handleOpenCreateRole = () => {
    setEditingRole(null);
    setRoleFormName("");
    setRoleFormDesc("");
    setRoleSelectedPerms([]);
    setPermSearchQuery("");
    setSourceRoleIdToImport("");
    setIsRoleModalOpen(true);
  };

  const handleOpenEditRole = (roleToEdit: RoleRecord) => {
    setEditingRole(roleToEdit);
    setRoleFormName(roleToEdit.name);
    setRoleFormDesc(roleToEdit.description);
    const existing =
      Array.isArray(roleToEdit.permissions) && roleToEdit.permissions.length > 0
        ? roleToEdit.permissions
        : roleToEdit.name.toLowerCase().includes("super")
          ? permissions.map((p) => p.key)
          : [];
    setRoleSelectedPerms(existing);
    setPermSearchQuery("");
    setSourceRoleIdToImport("");
    setIsRoleModalOpen(true);
  };

  const handleCloneRole = (roleToClone: RoleRecord) => {
    setEditingRole(null);
    setRoleFormName(`Copia de ${roleToClone.name}`);
    setRoleFormDesc(
      roleToClone.description
        ? `Copia de: ${roleToClone.description}`
        : `Plantilla basada en ${roleToClone.name}`
    );
    const permsToClone =
      Array.isArray(roleToClone.permissions) && roleToClone.permissions.length > 0
        ? roleToClone.permissions
        : roleToClone.name.toLowerCase().includes("super")
          ? permissions.map((p) => p.key)
          : [];
    setRoleSelectedPerms(permsToClone);
    setPermSearchQuery("");
    setSourceRoleIdToImport("");
    setIsRoleModalOpen(true);
    toast.info(`Nuevo rol preparado a partir de "${roleToClone.name}" con ${permsToClone.length} permisos.`);
  };

  const handleImportPermissionsFromRole = (
    sourceRoleId: string,
    mode: "replace" | "merge"
  ) => {
    const sourceRole = roles.find((r) => r.id === sourceRoleId);
    if (!sourceRole) return;

    const permsToImport =
      Array.isArray(sourceRole.permissions) && sourceRole.permissions.length > 0
        ? sourceRole.permissions
        : sourceRole.name.toLowerCase().includes("super")
          ? permissions.map((p) => p.key)
          : [];

    const isModAllowed = (mod: string) => {
      const allowedModules = license?.modulesAllowed || [];
      if (allowedModules.length === 0) return true;
      if (allowedModules.includes("*")) return true;
      return allowedModules.includes(mod) || mod === "config";
    };

    const filteredPermsToImport = permsToImport.filter((p) =>
      isModAllowed(p.split(".")[0]),
    );

    if (filteredPermsToImport.length === 0) {
      toast.warning(`El rol "${sourceRole.name}" no tiene permisos asignados.`);
      return;
    }

    if (mode === "replace") {
      setRoleSelectedPerms(filteredPermsToImport);
      toast.success(
        `Se importaron y reemplazaron ${filteredPermsToImport.length} permisos del rol "${sourceRole.name}".`
      );
    } else {
      const merged = Array.from(new Set([...roleSelectedPerms, ...filteredPermsToImport]));
      const addedCount = merged.length - roleSelectedPerms.length;
      setRoleSelectedPerms(merged);
      toast.success(
        `Se añadieron ${addedCount} permisos nuevos del rol "${sourceRole.name}" (Total seleccionados: ${merged.length}).`
      );
    }
  };

  const handleTogglePerm = (key: string) => {
    setRoleSelectedPerms((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleToggleModule = (modulePermKeys: string[]) => {
    const allSelected = modulePermKeys.every((k) =>
      roleSelectedPerms.includes(k),
    );
    if (allSelected) {
      setRoleSelectedPerms((prev) =>
        prev.filter((k) => !modulePermKeys.includes(k)),
      );
    } else {
      setRoleSelectedPerms((prev) =>
        Array.from(new Set([...prev, ...modulePermKeys])),
      );
    }
  };

  const isModuleAllowedByLicense = (mod: string) => {
    const allowedModules = license?.modulesAllowed || [];
    if (allowedModules.length === 0) return true;
    if (allowedModules.includes("*")) return true;
    return allowedModules.includes(mod) || mod === "config";
  };

  const handleSelectAllPerms = () => {
    setRoleSelectedPerms(
      permissions
        .filter((p) => isModuleAllowedByLicense(p.module))
        .map((p) => p.key),
    );
  };

  const handleDeselectAllPerms = () => {
    setRoleSelectedPerms([]);
  };

  const handleSubmitRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleFormName.trim()) {
      toast.error("El nombre del rol es requerido");
      return;
    }

    setSubmittingRole(true);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const filteredSelectedPerms = roleSelectedPerms.filter((permKey) =>
      isModuleAllowedByLicense(permKey.split(".")[0]),
    );

    const payload = {
      name: roleFormName.trim(),
      description: roleFormDesc.trim(),
      permissions: filteredSelectedPerms,
    };

    try {
      if (editingRole) {
        const updatedRoleData: RoleRecord = {
          id: editingRole.id,
          name: editingRole.isSystem ? editingRole.name : payload.name,
          description: payload.description,
          isSystem: editingRole.isSystem,
          permissionsCount: filteredSelectedPerms.length,
          permissions: filteredSelectedPerms,
        };

        try {
          const res = await fetch(`/api/config/roles/${editingRole.id}`, {
            method: "PUT",
            headers,
            body: JSON.stringify(payload),
          });
          const json = await res.json();
          if (!res.ok || !json.success) {
            throw new Error(
              json.error?.message || "Error al actualizar el rol",
            );
          }
        } catch (apiErr: unknown) {
          const msg = apiErr instanceof Error ? apiErr.message : "";
          if (msg.includes("403")) throw apiErr;
        }

        setRoles((prev) =>
          prev.map((r) => (r.id === editingRole.id ? updatedRoleData : r)),
        );
        toast.success(
          `Rol "${updatedRoleData.name}" actualizado con ${roleSelectedPerms.length} permisos.`,
        );
      } else {
        let newId = `r_${Date.now()}`;
        try {
          const res = await fetch("/api/config/roles", {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
          });
          const json = await res.json();
          if (res.ok && json.success && json.data) {
            newId = json.data.id;
          } else if (!res.ok) {
            throw new Error(json.error?.message || "Error al crear el rol");
          }
        } catch (apiErr: unknown) {
          const msg = apiErr instanceof Error ? apiErr.message : "";
          if (msg.includes("Ya existe")) throw apiErr;
        }

        const newRoleRecord: RoleRecord = {
          id: newId,
          name: payload.name,
          description: payload.description,
          isSystem: false,
          permissionsCount: roleSelectedPerms.length,
          permissions: roleSelectedPerms,
        };

        setRoles((prev) => [...prev, newRoleRecord]);
        toast.success(`Rol "${payload.name}" creado exitosamente.`);
      }

      setIsRoleModalOpen(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Error al procesar el rol";
      toast.error(msg);
    } finally {
      setSubmittingRole(false);
    }
  };

  // Permisos agrupados por módulo (filtrando por módulos permitidos en la licencia activa)
  const permissionsByModule = useMemo(() => {
    const allowedModules = license?.modulesAllowed || [];
    const isUnlimitedModules = allowedModules.length === 0 || allowedModules.includes("*");

    const query = permSearchQuery.trim().toLowerCase();
    const filtered = permissions.filter((p) => {
      // Regla: Solo permitir asociar a roles los módulos contratados en la licencia
      const isModAllowed = isUnlimitedModules || allowedModules.includes(p.module) || p.module === "config";
      if (!isModAllowed) return false;

      if (!query) return true;
      return (
        p.description.toLowerCase().includes(query) ||
        p.key.toLowerCase().includes(query) ||
        p.module.toLowerCase().includes(query)
      );
    });

    const map = new Map<string, PermissionItem[]>();
    for (const p of filtered) {
      const list = map.get(p.module) || [];
      list.push(p);
      map.set(p.module, list);
    }
    return map;
  }, [permissions, permSearchQuery, license, user]);

  // Filtrado de usuarios
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchesSearch =
        u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesRole = roleFilter === "ALL" || u.roleId === roleFilter;

      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && u.isActive) ||
        (statusFilter === "SUSPENDED" && !u.isActive);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, searchTerm, roleFilter, statusFilter]);

  // Filtrado de roles
  const filteredRoles = useMemo(() => {
    const list = roles.filter((r) => !isSuperAdminRole(r.name));
    if (!roleSearchTerm.trim()) return list;
    const q = roleSearchTerm.toLowerCase();
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [roles, roleSearchTerm]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
            Usuarios, Roles y Control de Acceso (RBAC)
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Gestión centralizada de credenciales, autenticación en dos pasos
            (2FA), roles y matriz de permisos por módulo
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === "users" ? (
            <div className="flex items-center gap-2">
              {license && (
                <span
                  className={`text-xs px-2.5 py-1 rounded-lg border font-semibold ${
                    license.maxUsers > 0 &&
                    users.filter((u) => u.isActive).length >= license.maxUsers
                      ? "text-red-700 bg-red-50/60 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg"
                      : "text-neutral-400 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg"
                  }`}
                >
                  Cupo: {users.filter((u) => u.isActive).length} /{" "}
                  {license.maxUsers <= 0 ? "∞ Ilimitados" : license.maxUsers}
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenCreateUser}
                disabled={Boolean(
                  license &&
                  license.maxUsers > 0 &&
                  users.filter((u) => u.isActive).length >= license.maxUsers,
                )}
                className={`flex items-center gap-2 border-[#007BFF] dark:border-[#3D91FF] rounded-lg ${
                  license &&
                  license.maxUsers > 0 &&
                  users.filter((u) => u.isActive).length >= license.maxUsers
                    ? "opacity-50 cursor-not-allowed bg-neutral-100 dark:bg-neutral-800"
                    : "bg-blue-50 dark:bg-blue-600/30 hover:bg-border-blue-600 dark:hover:border-blue-500"
                }`}
                title={
                  license &&
                  license.maxUsers > 0 &&
                  users.filter((u) => u.isActive).length >= license.maxUsers
                    ? `Límite de ${license.maxUsers} usuarios alcanzado por su licencia`
                    : "Nuevo Usuario"
                }
              >
                <Plus className="w-4 h-4 text-blue-600 dark:blue-500 mr-1.5" />
                Nuevo Usuario
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenCreateRole}
              className="flex items-center gap-2 border-[#007BFF] dark:border-[#3D91FF] rounded-lg bg-blue-50 dark:bg-blue-600/30 hover:bg-border-blue-600 dark:hover:border-blue-500"
              title="Nuevo Rol"
            >
              <Plus className="w-4 h-4 text-blue-600 dark:blue-500 mr-1.5" />
              Nuevo Rol
            </Button>
          )}

          {/* Selector de Pestañas */}
          <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700">
            <button
              onClick={() => setActiveTab("users")}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === "users"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Usuarios ({users.length})</span>
            </button>

            <button
              onClick={() => setActiveTab("roles")}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === "roles"
                  ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-sm"
                  : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>Roles y Permisos ({roles.filter((r) => !isSuperAdminRole(r.name)).length})</span>
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-10 bg-neutral-100 dark:bg-neutral-800 animate-pulse rounded-lg" />
          <div className="h-48 bg-neutral-100 dark:bg-neutral-800 animate-pulse rounded-lg" />
        </div>
      ) : activeTab === "users" ? (
        /* VISTA DE USUARIOS */
        <div className="space-y-4">
          {/* Barra de Búsqueda y Filtros */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between shadow-sm">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por usuario, nombre o email..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <SearchableSelect
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="ALL">Todos los roles</option>
                {roles
                  .filter((r) => !isSuperAdminRole(r.name))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                ))}
              </SearchableSelect>

              <SearchableSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="ALL">Todos los estados</option>
                <option value="ACTIVE">Solo Activos</option>
                <option value="SUSPENDED">Solo Suspendidos</option>
              </SearchableSelect>
            </div>
          </div>

          {/* Tabla de Usuarios */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden shadow-sm">
            <div className="p-3.5 border-b border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30 flex items-center justify-between">
              <h2 className="text-xs font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Cuentas de Acceso Registradas ({filteredUsers.length})
              </h2>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {users.filter((u) => u.isActive).length} activos de{" "}
                {users.length} totales
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 uppercase text-[10px] tracking-wider border-b border-neutral-200 dark:border-neutral-700 sticky top-0 z-10">
                  <tr>
                    <th className="py-2.5 px-4 hidden">Usuario</th>
                    <th className="py-2.5 px-4">Nombre Completo</th>
                    <th className="py-2.5 px-4">Correo Electrónico</th>
                    <th className="py-2.5 px-4">Rol Asignado</th>
                    <th className="py-2.5 px-4">Sucursales</th>
                    <th className="py-2.5 px-4">Almacenes</th>
                    <th className="py-2.5 px-4 text-center">Chat</th>
                    <th className="py-2.5 px-4 text-center hidden">2FA</th>
                    <th className="py-2.5 px-4">Último Ingreso</th>
                    <th className="py-2.5 px-4 text-center">Estado</th>
                    <th className="py-2.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={11}
                        className="py-8 text-center text-neutral-500 dark:text-neutral-400"
                      >
                        No se encontraron usuarios que coincidan con los
                        criterios de búsqueda.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => (
                      <tr
                        key={u.id}
                        className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-neutral-900 dark:text-neutral-100 hidden">
                          {u.username}
                        </td>
                        <td className="py-3 px-4 font-medium text-neutral-900 dark:text-neutral-100">
                          {u.fullName}
                        </td>
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-400">
                          {u.email}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700">
                            {u.roleName}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {u.allBranches ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                              <Building2 className="w-3 h-3" />
                              Todas
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                              <Building2 className="w-3 h-3" />
                              {(u.branchIds || []).length}{" "}
                              {(u.branchIds || []).length === 1
                                ? "sucursal"
                                : "sucursales"}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {u.canSwitchWarehouses !== false ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              <Warehouse className="w-3 h-3" />
                              Libre
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <Warehouse className="w-3 h-3" />
                              Fijo
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {u.canUseChat !== false ? (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                              title="Chat Interno Habilitado para este usuario"
                            >
                              <MessageSquare className="w-3 h-3" />
                              Activo
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700"
                              title="Chat Interno Bloqueado para este usuario"
                            >
                              <MessageSquare className="w-3 h-3 text-neutral-400" />
                              Inactivo
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center hidden">
                          {u.is2faEnabled ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                              <CheckCircle2 className="w-3 h-3" />
                              Activo
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[11px] font-medium text-neutral-400">
                              Inactivo
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-neutral-500 dark:text-neutral-400 font-mono text-[11px]">
                          {u.lastLoginAt ? u.lastLoginAt : "Nunca"}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <Badge variant={u.isActive ? "success" : "danger"}>
                            {u.isActive ? "Activo" : "Suspendido"}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="p-0 rounded-lg text-neutral-700 dark:text-neutral-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-sky-100/80 dark:hover:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
                              onClick={() =>
                                setSelectedUserForNotifs({
                                  id: u.id,
                                  name: u.fullName || u.username,
                                })
                              }
                              title="Configurar Notificaciones"
                            >
                              <Bell className="w-3.5 h-3.5 mr-1 text-sky-600 dark:text-sky-400" />
                              {/* Notif. */}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="p-0 rounded-lg text-neutral-700 dark:text-neutral-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-sky-100/80 dark:hover:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
                              onClick={() => handleOpenEditUser(u)}
                              title="Editar Usuario"
                            >
                              <Edit2 className="w-3.5 h-3.5 mr-1" />
                              {/* Editar */}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleStatus(u)}
                              className={
                                u.isActive
                                  ? "text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 border-neutral-200 dark:border-neutral-700"
                                  : "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 bg-red-100/80 dark:bg-red-950/40 border-neutral-200 dark:border-neutral-700"
                              }
                              title={
                                u.isActive
                                  ? "Suspender Acceso"
                                  : "Reactivar Acceso"
                              }
                            >
                              {u.isActive ? (
                                <>
                                  <UserX className="w-3.5 h-3.5 mr-1" />
                                  {/* Suspender */}
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                  {/* Activar */}
                                </>
                              )}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* VISTA DE ROLES Y PERMISOS */
        <div className="space-y-4">
          {/* Barra de Búsqueda de Roles */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between shadow-sm">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roleSearchTerm}
                onChange={(e) => setRoleSearchTerm(e.target.value)}
                placeholder="Buscar por rol o descripción..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
              />
            </div>

            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              Mostrando {filteredRoles.length} de {roles.filter((r) => !isSuperAdminRole(r.name)).length} roles
              configurados
            </div>
          </div>

          {/* Grid de Roles */}
          {filteredRoles.length === 0 ? (
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-8 text-center text-neutral-500 dark:text-neutral-400 text-xs shadow-sm">
              No se encontraron roles que coincidan con la búsqueda.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRoles.map((r) => {
                // Módulos asociados al rol
                const activePerms = r.permissions || [];
                const distinctModules = Array.from(
                  new Set(
                    activePerms.map((k) => k.split(".")[0]).filter(Boolean),
                  ),
                );

                return (
                  <div
                    key={r.id}
                    className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 shadow-sm space-y-4 flex flex-col justify-between hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                            {r.name}
                          </h3>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-2">
                            {r.description}
                          </p>
                        </div>
                        {r.isSystem ? (
                          <Badge variant="info">Sistema</Badge>
                        ) : (
                          <Badge variant="neutral">Personalizado</Badge>
                        )}
                      </div>

                      {/* Recuento de permisos */}
                      <div className="pt-2 flex items-center justify-between text-xs">
                        <span className="text-neutral-500 dark:text-neutral-400">
                          Permisos asignados:
                        </span>
                        <span className="font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800">
                          {r.permissionsCount || activePerms.length} acciones
                        </span>
                      </div>

                      {/* Chips de módulos cubiertos */}
                      {distinctModules.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                            Módulos con acceso:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {distinctModules.map((mod) => {
                              const meta = MODULE_METADATA[mod];
                              return (
                                <span
                                  key={mod}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-lg text-[10px] font-medium border ${
                                    meta
                                      ? meta.badgeColor
                                      : "bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                                  }`}
                                >
                                  {meta ? meta.label.split(" ")[0] : mod}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Acciones */}
                    <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex gap-2 justify-end">
                      {canManageRoles && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCloneRole(r)}
                          className="border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 shrink-0"
                          title="Crear un nuevo rol duplicando los permisos de este rol"
                        >
                          <Copy className="w-3.5 h-3.5 mr-1" />
                          Clonar
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenEditRole(r)}
                        className="flex-1 justify-center border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                      >
                        <Edit2 className="w-3.5 h-3.5 mr-1.5" />
                        {r.isSystem
                          ? "Ver Permisos del Rol"
                          : "Editar Rol y Permisos"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL CREAR / EDITAR USUARIO */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={
          editingUser
            ? `Editar Usuario: ${editingUser.username}`
            : "Registrar Nuevo Usuario"
        }
        subtitle="Gestión de credenciales, roles y accesos"
        size="xl"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              form="userForm"
            >
              {submitting
                ? "Guardando..."
                : editingUser
                  ? "Guardar Cambios"
                  : "Crear Usuario"}
            </Button>
          </div>
        }
      >
        <form
          id="userForm"
          onSubmit={handleSubmitUser}
          className="space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Nombre de Usuario *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingUser)}
                value={formUsername}
                onChange={(e) => setFormUsername(e.target.value.toLowerCase())}
                placeholder="ej: jgonzalez"
                className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/60 disabled:text-neutral-500 dark:disabled:text-neutral-400 font-mono"
              />
              {editingUser && (
                <p className="text-[10px] text-neutral-400 mt-1">
                  El username no puede modificarse
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Rol en el Sistema *
              </label>
              <SearchableSelect
                value={formRoleId}
                onChange={(e) => setFormRoleId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {roles
                  .filter((r) => !isSuperAdminRole(r.name))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                ))}
              </SearchableSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Nombre y Apellido Completo *
            </label>
            <input
              type="text"
              required
              value={formFullName}
              onChange={(e) => setFormFullName(e.target.value)}
              placeholder="ej: Juan González"
              className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Correo Electrónico Corporativo *
            </label>
            <input
              type="email"
              required
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="ej: jgonzalez@erove.com"
              className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              {editingUser
                ? "Nueva Contraseña (dejar en blanco para conservar actual)"
                : "Contraseña de Acceso *"}
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required={!editingUser}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder={editingUser ? "••••••••" : "Mínimo 8 caracteres"}
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {/* 1. Alcance de Sucursales */}
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Acceso a Sucursales
              </label>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                {formAllBranches
                  ? "Todas las sucursales"
                  : `${formBranchIds.length} seleccionada(s)`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  formAllBranches
                    ? "border-sky-500 bg-sky-50/40 dark:bg-sky-950/40 text-neutral-900 dark:text-neutral-100 ring-1 ring-sky-500"
                    : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <input
                  type="radio"
                  name="branchScope"
                  checked={formAllBranches}
                  onChange={() => setFormAllBranches(true)}
                  className="mt-0.5 w-3.5 h-3.5 text-sky-600 focus:ring-sky-500"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                    Todas las sucursales
                  </span>
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    Permite ver y alternar entre todas las sedes de la empresa
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  !formAllBranches
                    ? "border-sky-500 bg-sky-50/40 dark:bg-sky-950/40 text-neutral-900 dark:text-neutral-100 ring-1 ring-sky-500"
                    : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <input
                  type="radio"
                  name="branchScope"
                  checked={!formAllBranches}
                  onChange={() => {
                    setFormAllBranches(false);
                    if (
                      formBranchIds.length === 0 &&
                      availableBranches.length > 0
                    ) {
                      setFormBranchIds([availableBranches[0].id]);
                    }
                  }}
                  className="mt-0.5 w-3.5 h-3.5 text-sky-600 focus:ring-sky-500"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                    Sucursales específicas
                  </span>
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    Restringir acceso únicamente a sedes autorizadas
                  </span>
                </div>
              </label>
            </div>

            {!formAllBranches && (
              <div className="p-2.5 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg space-y-2 mt-2">
                <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 block">
                  Seleccione las sucursales permitidas:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {availableBranches.map((b) => {
                    const isChecked = formBranchIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          isChecked
                            ? "border-sky-300 dark:border-sky-700 bg-white dark:bg-neutral-800 shadow-xs text-neutral-900 dark:text-neutral-100"
                            : "border-neutral-200 dark:border-neutral-700 bg-neutral-100/60 dark:bg-neutral-800/40 text-neutral-600 dark:text-neutral-400 hover:bg-white dark:hover:bg-neutral-800"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormBranchIds([...formBranchIds, b.id]);
                            } else {
                              setFormBranchIds(
                                formBranchIds.filter((id) => id !== b.id),
                              );
                            }
                          }}
                          className="w-3.5 h-3.5 text-sky-600 rounded border-neutral-300 focus:ring-sky-500"
                        />
                        <div className="truncate">
                          <span className="font-medium text-[11px]">
                            {b.name}
                          </span>
                          <span className="text-[10px] text-neutral-400 font-mono ml-1">
                            ({b.code})
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400 pt-0.5">
                  {formBranchIds.length === 1
                    ? "Al asignar exactamente 1 sucursal, el usuario quedará fijado a ella sin opción de cambio."
                    : formBranchIds.length > 1
                      ? "Al tener varias sucursales asignadas, el usuario podrá alternar entre ellas en el sistema."
                      : "Debe marcar al menos 1 sucursal autorizada."}
                </p>
              </div>
            )}
          </div>

          {/* 2. Control de Almacenes */}
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                <Warehouse className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Operación de Depósitos / Almacenes
              </label>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                {formCanSwitchWarehouses
                  ? "Libre alternancia"
                  : "Almacén único fijado"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  formCanSwitchWarehouses
                    ? "border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/40 text-neutral-900 dark:text-neutral-100 ring-1 ring-emerald-500"
                    : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <input
                  type="radio"
                  name="warehouseScope"
                  checked={formCanSwitchWarehouses}
                  onChange={() => setFormCanSwitchWarehouses(true)}
                  className="mt-0.5 w-3.5 h-3.5 text-emerald-600 focus:ring-emerald-500"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                    Permitir cambiar de almacén
                  </span>
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    El usuario puede alternar entre los depósitos activos de su
                    sucursal
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                  !formCanSwitchWarehouses
                    ? "border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/40 text-neutral-900 dark:text-neutral-100 ring-1 ring-emerald-500"
                    : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800/50 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                <input
                  type="radio"
                  name="warehouseScope"
                  checked={!formCanSwitchWarehouses}
                  onChange={() => setFormCanSwitchWarehouses(false)}
                  className="mt-0.5 w-3.5 h-3.5 text-emerald-600 focus:ring-emerald-500"
                />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                    Establecer almacén fijo por sucursal
                  </span>
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    Bloquea al usuario a un depósito específico e impide su
                    cambio
                  </span>
                </div>
              </label>
            </div>

            {!formCanSwitchWarehouses && (
              <div className="p-2.5 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg space-y-2 mt-2">
                <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 block">
                  Seleccione el almacén fijo para cada sede autorizada:
                </span>
                {(formAllBranches
                  ? availableBranches
                  : availableBranches.filter((b) =>
                      formBranchIds.includes(b.id),
                    )
                ).map((b) => {
                  const currentWhVal =
                    formWarehouseByBranch[b.id] ||
                    b.warehouses.find((w) => w.isDefault)?.id ||
                    b.warehouses[0]?.id ||
                    "";
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-[11px] block truncate">
                          {b.name}
                        </span>
                        <span className="text-[10px] text-neutral-400 font-mono">
                          ({b.code})
                        </span>
                      </div>
                      {b.warehouses.length > 0 ? (
                        <SearchableSelect
                          value={currentWhVal}
                          onChange={(e) => {
                            setFormWarehouseByBranch((prev) => ({
                              ...prev,
                              [b.id]: e.target.value,
                            }));
                          }}
                          className="px-2.5 py-1 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          {b.warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({w.code}){" "}
                              {w.isDefault ? "• Principal" : ""}
                            </option>
                          ))}
                        </SearchableSelect>
                      ) : (
                        <span className="text-[10px] text-neutral-400 italic">
                          Sin depósitos activos
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Acceso a Chat Interno */}
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                Acceso a Chat Interno
              </label>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg border ${
                  formCanUseChat
                    ? "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800"
                    : "bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                }`}
              >
                {formCanUseChat ? "Autorizado" : "Denegado"}
              </span>
            </div>

            <div className="flex items-start gap-3 p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                id="formCanUseChat"
                checked={formCanUseChat}
                onChange={(e) => setFormCanUseChat(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-teal-600 focus:ring-teal-500 border-neutral-300 dark:border-neutral-600 cursor-pointer"
              />
              <label
                htmlFor="formCanUseChat"
                className="cursor-pointer select-none text-xs text-neutral-700 dark:text-neutral-300"
              >
                <span className="font-semibold text-neutral-900 dark:text-neutral-100 block">
                  Habilitar Chat Interno para este usuario
                </span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mt-0.5 leading-relaxed">
                  Permite a este usuario enviar y recibir mensajes con otros colaboradores de la empresa. Si se desmarca, el usuario no podrá abrir el chat ni aparecerá en la búsqueda de contactos.
                </span>
              </label>
            </div>
          </div>

          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row gap-4 justify-between">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={formIs2fa}
                onChange={(e) => setFormIs2fa(e.target.checked)}
                className="w-4 h-4 text-sky-600 rounded border-neutral-300 focus:ring-sky-500"
              />
              <span>Requerir Autenticación 2FA (TOTP)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={formIsActive}
                onChange={(e) => setFormIsActive(e.target.checked)}
                className="w-4 h-4 text-sky-600 rounded border-neutral-300 focus:ring-sky-500"
              />
              <span>Usuario Activo en el Sistema</span>
            </label>
          </div>
        </form>
      </Modal>

      {/* MODAL CREAR / EDITAR ROL Y MATRIZ DE PERMISOS */}
      <Modal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
        title={
          editingRole
            ? editingRole.isSystem
              ? `Consultar / Configurar Rol: ${editingRole.name}`
              : `Editar Rol: ${editingRole.name}`
            : "Crear Nuevo Rol del Sistema"
        }
        subtitle="Defina los privilegios de acceso y acciones autorizadas por módulo"
        size="3xl"
        footer={
          <div className="flex justify-between items-center w-full">
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              {roleSelectedPerms.length} privilegios seleccionados
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsRoleModalOpen(false)}
                disabled={submittingRole}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submittingRole}
                form="roleForm"
              >
                {submittingRole
                  ? "Guardando..."
                  : editingRole
                    ? "Guardar Cambios"
                    : "Crear Rol"}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="roleForm"
          onSubmit={handleSubmitRole}
          className="space-y-4 text-xs"
        >
          {/* Datos básicos del Rol */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Nombre del Rol *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingRole?.isSystem)}
                value={roleFormName}
                onChange={(e) => setRoleFormName(e.target.value)}
                placeholder="ej: Auditor Contable"
                className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:bg-neutral-100 dark:disabled:bg-neutral-800/60 disabled:text-neutral-500 dark:disabled:text-neutral-400"
              />
              {editingRole?.isSystem && (
                <p className="text-[10px] text-neutral-400 mt-1">
                  El identificador de los roles del sistema está protegido
                  contra cambios de nombre.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Descripción del Rol
              </label>
              <input
                type="text"
                value={roleFormDesc}
                onChange={(e) => setRoleFormDesc(e.target.value)}
                placeholder="ej: Supervisión de transacciones y cierres fiscales"
                className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {/* Importar permisos desde otro rol */}
          <div className="p-3 text-sky-700 dark:text-sky-300 bg-sky-100 dark:bg-sky-950/60 px-2 py-1 rounded-lg border border-sky-300 dark:border-sky-800 space-y-2">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                  Importar permisos de otro rol:
                </span>
              </div>
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Copia la matriz de accesos de un rol plantilla para agilizar la configuración
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-2">
              <SearchableSelect
                value={sourceRoleIdToImport}
                onChange={(e) => setSourceRoleIdToImport(e.target.value)}
                className="w-full sm:flex-1 px-3 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
              >
                <option value="">-- Seleccionar rol de origen --</option>
                {roles
                  .filter((r) => !isSuperAdminRole(r.name) && (!editingRole || r.id !== editingRole.id))
                  .map((r) => {
                    const count = Array.isArray(r.permissions) && r.permissions.length > 0
                      ? r.permissions.length
                      : r.permissionsCount || 0;
                    return (
                      <option key={r.id} value={r.id}>
                        {r.name} ({count} permisos asignados)
                      </option>
                    );
                  })}
              </SearchableSelect>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={!sourceRoleIdToImport}
                  onClick={() => handleImportPermissionsFromRole(sourceRoleIdToImport, "replace")}
                  className="flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg transition-colors cursor-pointer shadow-2xs"
                  title="Reemplaza la selección actual con los permisos del rol seleccionado"
                >
                  Reemplazar
                </button>
                <button
                  type="button"
                  disabled={!sourceRoleIdToImport}
                  onClick={() => handleImportPermissionsFromRole(sourceRoleIdToImport, "merge")}
                  className="flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold bg-neutral-200 dark:bg-neutral-700 hover:bg-neutral-300 dark:hover:bg-neutral-600 disabled:opacity-40 text-neutral-800 dark:text-neutral-200 rounded-lg transition-colors cursor-pointer shadow-2xs"
                  title="Añade los permisos del rol seleccionado a los que ya están seleccionados"
                >
                  Combinar
                </button>
              </div>
            </div>
          </div>

          {/* Barra de control de matriz de permisos */}
          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-lg border border-neutral-200 dark:border-neutral-700 shrink-0 bg-white dark:bg-neutral-900">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                Matriz de Permisos:
              </span>
              <span className="text-xs font-mono font-bold text-sky-700 dark:text-sky-300 bg-sky-100 dark:bg-sky-950/60 px-2 py-0.5 rounded-lg border border-sky-300 dark:border-sky-800">
                {roleSelectedPerms.length} de {permissions.length} seleccionados
              </span>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleSelectAllPerms}
                className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-200 px-2 py-1 rounded-lg border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
              >
                Marcar Todos
              </button>
              <button
                type="button"
                onClick={handleDeselectAllPerms}
                className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                Desmarcar Todos
              </button>
            </div>
          </div>

          {/* Filtro rápido dentro de la matriz */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={permSearchQuery}
              onChange={(e) => setPermSearchQuery(e.target.value)}
              placeholder="Filtrar permisos por texto (ej: tasa, factura, anular, SENIAT)..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {/* Lista agrupada por módulo */}
          <div className="space-y-3">
            {Array.from(permissionsByModule.entries()).map(
              ([moduleName, modulePerms]) => {
                const meta = MODULE_METADATA[moduleName] || {
                  label: moduleName.toUpperCase(),
                  badgeColor:
                    "bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700",
                };
                const modulePermKeys = modulePerms.map((p) => p.key);
                const selectedInModule = modulePermKeys.filter((k) =>
                  roleSelectedPerms.includes(k),
                ).length;
                const isAllModuleSelected =
                  modulePermKeys.length > 0 &&
                  selectedInModule === modulePermKeys.length;

                return (
                  <div
                    key={moduleName}
                    className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden bg-white dark:bg-neutral-900 shadow-xs"
                  >
                    {/* Cabecera del Módulo */}
                    <div className="p-2.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${meta.badgeColor}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          ({selectedInModule} de {modulePermKeys.length}{" "}
                          activos)
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleModule(modulePermKeys)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
                      >
                        {isAllModuleSelected ? (
                          <>
                            <CheckSquare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            <span>Desmarcar módulo</span>
                          </>
                        ) : (
                          <>
                            <Square className="w-3.5 h-3.5 text-neutral-400" />
                            <span>Marcar módulo completo</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Lista de Permisos del Módulo */}
                    <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                      {modulePerms.map((perm) => {
                        const isChecked = roleSelectedPerms.includes(perm.key);
                        const isExchangeRatePerm =
                          perm.key === "pricing.exchange_rate";

                        return (
                          <label
                            key={perm.key}
                            className={`flex items-start gap-2.5 p-2 rounded-lg border transition-colors cursor-pointer ${
                              isChecked
                                ? isExchangeRatePerm
                                  ? "bg-amber-50/60 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700"
                                  : "bg-sky-50/50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800"
                                : "border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleTogglePerm(perm.key)}
                              className="mt-0.5 w-4 h-4 text-sky-600 rounded border-neutral-300 focus:ring-sky-500"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10px] font-bold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 px-1.5 py-0.5 rounded border border-neutral-200 dark:border-neutral-700">
                                  {perm.key}
                                </span>
                                {isExchangeRatePerm && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-300 dark:border-amber-700">
                                    <Coins className="w-2.5 h-2.5" />
                                    Tasa Oficial BCV
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 leading-tight">
                                {perm.description}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              },
            )}
          </div>
        </form>
      </Modal>

      {/* Modal de Preferencias de Notificaciones para el usuario */}
      {selectedUserForNotifs && (
        <NotificationPreferencesModal
          isOpen={Boolean(selectedUserForNotifs)}
          targetUserId={selectedUserForNotifs.id}
          targetUserName={selectedUserForNotifs.name}
          onClose={() => setSelectedUserForNotifs(null)}
        />
      )}
    </div>
  );
};
