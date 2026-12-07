import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Utensils,
  Search,
  Plus,
  Trash2,
  DollarSign,
  Users,
  Clock,
  Eye,
  CheckCircle,
  CreditCard,
  ChefHat,
  Wine,
  FileText,
  X,
  ChevronRight,
  Split,
  MessageSquare,
  LayoutGrid,
  UserCheck,
  UserPlus,
  AlertCircle,
  Store,
  Receipt,
  Coins,
  Printer,
  FolderTree,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../../stores/authStore';
import { useExchangeRateStore } from '../../stores/exchangeRateStore';
import { TableManagementModal } from './TableManagementModal';
import { TableClosuresModal } from './TableClosuresModal';
import { RestaurantTipsReportModal } from './RestaurantTipsReportModal';
import { RestaurantSettingsModal } from './RestaurantSettingsModal';
import { RestaurantTicketModal } from './RestaurantTicketModal';
import { HierarchySearchModal, HierarchySelection } from '../../components/search';
import type {
  RestaurantTable,
  RestaurantOrder,
  RestaurantOrderItem,
  PreparationStation,
  RestaurantSettings,
  SelectedAddonItem,
} from '@ero/shared';
import {
  ProductAddonsSelectModal,
  AssignableAddonOption,
} from '../../components/pos/ProductAddonsSelectModal';
import { SearchableSelect } from '../../components/ui/SearchableSelect';

interface RestaurantCashRegister {
  id: string;
  code: string;
  name: string;
  status?: 'OPEN' | 'CLOSED' | 'MAINTENANCE' | 'open' | 'closed';
  allowedDepartmentIds?: string[];
  acceptsOrders?: boolean;
  hasActiveShift?: boolean;
}

interface RestaurantProduct {
  id: string;
  sku: string;
  name: string;
  description: string;
  department_id?: string;
  department_name?: string;
  group_id?: string;
  group_name?: string;
  price_usd: number;
  price_ves: number;
  suggested_station: PreparationStation;
  addons?: AssignableAddonOption[];
}

interface PresetNote {
  id: string;
  category: string;
  note_text: string;
}

interface ERPCustomer {
  id: string;
  doc_type?: string;
  doc_number: string;
  name: string;
  email?: string;
  phone?: string;
}

export const RestaurantOrdersView: React.FC = () => {
  const {
    token,
    user,
    activeBranchId,
    activeCashRegisterId,
    setActiveCashRegister,
  } = useAuthStore();
  const rate = useExchangeRateStore((s) => s.rate);

  // Estados de datos
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [products, setProducts] = useState<RestaurantProduct[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [groups, setGroups] = useState<Array<{ id: string; department_id: string; name: string }>>([]);
  const [presetNotes, setPresetNotes] = useState<PresetNote[]>([]);
  const [erpCustomers, setErpCustomers] = useState<ERPCustomer[]>([]);
  const [cashRegisters, setCashRegisters] = useState<RestaurantCashRegister[]>([]);
  const [selectedCashRegisterId, setSelectedCashRegisterId] = useState<string>(
    activeCashRegisterId || '',
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Filtros de mesas
  const [selectedZone, setSelectedZone] = useState<string>('ALL');
  const [searchTable, setSearchTable] = useState<string>('');

  // Mesa y comanda activa seleccionada
  const [selectedTable, setSelectedTable] = useState<RestaurantTable | null>(null);
  const [activeOrder, setActiveOrder] = useState<RestaurantOrder | null>(null);
  const [isOrderLoading, setIsOrderLoading] = useState<boolean>(false);

  // Cliente activo en la comanda
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);

  // Filtros de productos en la comanda
  const [selectedDeptId, setSelectedDeptId] = useState<string>('ALL');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');
  const [searchProduct, setSearchProduct] = useState<string>('');

  // Modales
  const [showOpenTableModal, setShowOpenTableModal] = useState<boolean>(false);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState<boolean>(false);
  const [showProductDetailModal, setShowProductDetailModal] = useState<boolean>(false);
  const [showAdHocProductModal, setShowAdHocProductModal] = useState<boolean>(false);
  const [showItemNotesModal, setShowItemNotesModal] = useState<boolean>(false);
  const [showTableManagementModal, setShowTableManagementModal] = useState<boolean>(false);
  const [showTableClosuresModal, setShowTableClosuresModal] = useState<boolean>(false);
  const [showTipsReportModal, setShowTipsReportModal] = useState<boolean>(false);
  const [showCloseOrderPromptModal, setShowCloseOrderPromptModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showTicketModal, setShowTicketModal] = useState<boolean>(false);
  const [ticketModalType, setTicketModalType] = useState<'order_ticket' | 'waiter_copy' | 'kitchen_ticket'>('order_ticket');
  const [restaurantSettings, setRestaurantSettings] = useState<RestaurantSettings | null>(null);
  const [showPrintConfirmModal, setShowPrintConfirmModal] = useState<boolean>(false);
  const [pendingPrintOrder, setPendingPrintOrder] = useState<{ order: RestaurantOrder; table: RestaurantTable } | null>(null);
  const [isHierarchyModalOpen, setIsHierarchyModalOpen] = useState<boolean>(false);

  // Estados para abrir mesa y búsqueda / creación de cliente
  const [openWaiterName, setOpenWaiterName] = useState<string>(user?.fullName || user?.username || '');
  const [initialCustomerInput, setInitialCustomerInput] = useState<string>('Cliente 1, Cliente 2');
  const [openOrderNotes, setOpenOrderNotes] = useState<string>('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [customerSearchResults, setCustomerSearchResults] = useState<ERPCustomer[]>([]);
  const [isSearchingCustomer, setIsSearchingCustomer] = useState<boolean>(false);
  const [selectedErpCustomer, setSelectedErpCustomer] = useState<ERPCustomer | null>(null);
  const [showQuickNewCustomer, setShowQuickNewCustomer] = useState<boolean>(false);
  const [quickCustomerDocType, setQuickCustomerDocType] = useState<'V' | 'J' | 'E' | 'G'>('V');
  const [quickCustomerDocNumber, setQuickCustomerDocNumber] = useState<string>('');
  const [quickCustomerName, setQuickCustomerName] = useState<string>('');
  const [quickCustomerPhone, setQuickCustomerPhone] = useState<string>('');
  const [quickCustomerEmail, setQuickCustomerEmail] = useState<string>('');
  const [isCreatingQuickCustomer, setIsCreatingQuickCustomer] = useState<boolean>(false);

  // Estados para cierre de mesa (auditoría / propina / notas)
  const [closureTipUsd, setClosureTipUsd] = useState<string>('0');
  const [closureNotes, setClosureNotes] = useState<string>('');

  // Estado para nuevo cliente en mesa
  const [newCustomerName, setNewCustomerName] = useState<string>('');
  const [newCustomerNotes, setNewCustomerNotes] = useState<string>('');

  // Estado para producto ad-hoc fuera de carta
  const [adHocName, setAdHocName] = useState<string>('');
  const [adHocPriceUsd, setAdHocPriceUsd] = useState<string>('');
  const [adHocStation, setAdHocStation] = useState<PreparationStation>('KITCHEN');
  const [adHocNotes, setAdHocNotes] = useState<string>('');

  // Estado para editar notas de ítem
  const [editingItem, setEditingItem] = useState<RestaurantOrderItem | null>(null);
  const [itemNoteText, setItemNoteText] = useState<string>('');
  const [saveAsPreset, setSaveAsPreset] = useState<boolean>(false);
  // Estado para vista en modal de detalle (por cliente vs por mesa)
  const [detailViewMode, setDetailViewMode] = useState<'BY_CUSTOMER' | 'BY_TABLE'>('BY_CUSTOMER');

  // Vista en móvil de comanda (drawer)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showNotification = (text: string, type: 'success' | 'error' = 'success') => {
    if (type === 'error') {
      toast.error(text);
    } else {
      toast.success(text);
    }
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const getHeaders = useCallback(() => {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Branch-Id': activeBranchId || 'b1111111-1111-1111-1111-111111111111',
    };
  }, [token, activeBranchId]);

  // Carga inicial de mesas, catálogo y observaciones
  const fetchTables = useCallback(async () => {
    try {
      const res = await fetch('/api/restaurant/tables', { headers: getHeaders() });
      const data = await res.json();
      if (data.success) {
        setTables(data.data);
      }
    } catch {
      showNotification('Error al cargar mesas del restaurante', 'error');
    }
  }, [getHeaders]);

  // Carga de cajas registradoras para filtro de departamentos
  const fetchCashRegisters = useCallback(async () => {
    try {
      const branchParam = activeBranchId
        ? `?branch_id=${activeBranchId}&accepts_orders=true`
        : '?accepts_orders=true';
      let res = await fetch(`/api/pos/registers${branchParam}`, { headers: getHeaders() });
      let data = await res.json();
      let orderRegisters = data.success && Array.isArray(data.data) ? data.data : [];
      if (orderRegisters.length === 0) {
        const fallbackParam = activeBranchId ? `?branch_id=${activeBranchId}` : '';
        res = await fetch(`/api/pos/registers${fallbackParam}`, { headers: getHeaders() });
        data = await res.json();
        orderRegisters = data.success && Array.isArray(data.data) ? data.data : [];
      }
      if (orderRegisters.length > 0) {
        setCashRegisters(orderRegisters);
        setSelectedCashRegisterId((prev) => {
          const authRegId = useAuthStore.getState().activeCashRegisterId;
          if (authRegId && orderRegisters.some((r: any) => r.id === authRegId)) {
            return authRegId;
          }
          if (prev && orderRegisters.some((r: any) => r.id === prev)) return prev;
          const openReg = orderRegisters.find(
            (r: any) =>
              r.status?.toUpperCase() === 'OPEN' || r.status?.toLowerCase() === 'open' || r.hasActiveShift,
          );
          return openReg ? openReg.id : (orderRegisters[0]?.id || '');
        });
      }
    } catch {
      // Ignorar fallo no crítico
    }
  }, [activeBranchId, getHeaders]);

  const fetchCatalogAndPresets = useCallback(async (cashRegisterId?: string) => {
    try {
      const regIdToUse = cashRegisterId !== undefined ? cashRegisterId : selectedCashRegisterId;
      const cashParam = regIdToUse ? `?cash_register_id=${encodeURIComponent(regIdToUse)}` : '';
      const [prodsRes, deptsRes, notesRes, custsRes] = await Promise.all([
        fetch(`/api/restaurant/products${cashParam}`, { headers: getHeaders() }),
        fetch(`/api/restaurant/departments${cashParam}`, { headers: getHeaders() }),
        fetch('/api/restaurant/preset-notes', { headers: getHeaders() }),
        fetch('/api/customers', { headers: getHeaders() }),
      ]);

      const [prodsData, deptsData, notesData, custsData] = await Promise.all([
        prodsRes.json(),
        deptsRes.json(),
        notesRes.json(),
        custsRes.json(),
      ]);

      if (prodsData.success) setProducts(prodsData.data);
      if (deptsData.success) {
        setDepartments(deptsData.data.departments || []);
        setGroups(deptsData.data.groups || []);
      }
      if (notesData.success) setPresetNotes(notesData.data);
      if (custsData.success) setErpCustomers(custsData.data || []);
    } catch {
      showNotification('Error al cargar datos auxiliares del restaurante', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [getHeaders, selectedCashRegisterId]);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/restaurant/settings', { headers: getHeaders() });
      const json = await res.json();
      if (json.success && json.data) {
        setRestaurantSettings(json.data);
      }
    } catch {
      // ignore
    }
  }, [getHeaders]);

  useEffect(() => {
    fetchTables();
    fetchCashRegisters();
    fetchSettings();
  }, [fetchTables, fetchCashRegisters, fetchSettings]);

  useEffect(() => {
    setSelectedDeptId('ALL');
    setSelectedGroupId('ALL');
    fetchCatalogAndPresets(selectedCashRegisterId);
  }, [selectedCashRegisterId, fetchCatalogAndPresets]);

  // Cargar comanda activa de la mesa seleccionada
  const fetchActiveOrder = useCallback(
    async (tableId: string) => {
      setIsOrderLoading(true);
      try {
        const res = await fetch(`/api/restaurant/orders/table/${tableId}`, { headers: getHeaders() });
        const data = await res.json();
        if (data.success && data.data) {
          setActiveOrder(data.data);
          if (data.data.cash_register_id) {
            setSelectedCashRegisterId(data.data.cash_register_id);
          }
          // Por defecto seleccionar el primer cliente si no hay uno activo
          if (data.data.customers && data.data.customers.length > 0) {
            setSelectedCustomerId(data.data.customers[0].id);
          } else {
            setSelectedCustomerId(null);
          }
        } else {
          setActiveOrder(null);
          setSelectedCustomerId(null);
        }
      } catch {
        showNotification('Error al cargar la comanda de la mesa', 'error');
      } finally {
        setIsOrderLoading(false);
      }
    },
    [getHeaders]
  );

  const handleSelectTable = (table: RestaurantTable) => {
    setSelectedTable(table);
    if (table.status === 'OCCUPIED' && table.active_order_id) {
      fetchActiveOrder(table.id);
    } else {
      setActiveOrder(null);
      setSelectedCustomerId(null);
      setSelectedErpCustomer(null);
      setCustomerSearchQuery('');
      setCustomerSearchResults([]);
      setShowQuickNewCustomer(false);
      setInitialCustomerInput('Cliente 1, Cliente 2');
      setShowOpenTableModal(true);
    }
  };

  // Buscar clientes en el directorio ERP
  const handleSearchCustomers = async (term: string) => {
    setCustomerSearchQuery(term);
    if (!term.trim() || term.length < 2) {
      setCustomerSearchResults([]);
      return;
    }
    setIsSearchingCustomer(true);
    try {
      const res = await fetch(`/api/customers?search=${encodeURIComponent(term.trim())}&limit=8`, {
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setCustomerSearchResults(data.data);
      } else {
        setCustomerSearchResults([]);
      }
    } catch {
      setCustomerSearchResults([]);
    } finally {
      setIsSearchingCustomer(false);
    }
  };

  const handleSelectErpCustomer = (cust: ERPCustomer) => {
    setSelectedErpCustomer(cust);
    setCustomerSearchQuery('');
    setCustomerSearchResults([]);
    // Si la lista de comensales tiene 'Cliente 1', reemplazar por el nombre del cliente
    setInitialCustomerInput((prev) => {
      if (prev.includes('Cliente 1')) {
        return prev.replace('Cliente 1', cust.name);
      }
      return `${cust.name}, Acompañante 2`;
    });
  };

  // Crear cliente nuevo de manera rápida en ERP
  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustomerDocNumber.trim() || !quickCustomerName.trim()) {
      showNotification('Documento y Nombre son requeridos', 'error');
      return;
    }
    setIsCreatingQuickCustomer(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          doc_type: quickCustomerDocType,
          doc_number: quickCustomerDocNumber.trim(),
          name: quickCustomerName.trim(),
          phone: quickCustomerPhone.trim() || null,
          email: quickCustomerEmail.trim() || null,
          address: 'Cliente Restaurante',
        }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        showNotification(`Cliente ${data.data.name} registrado con éxito`);
        handleSelectErpCustomer(data.data);
        setShowQuickNewCustomer(false);
        setQuickCustomerDocNumber('');
        setQuickCustomerName('');
        setQuickCustomerPhone('');
        setQuickCustomerEmail('');
      } else {
        showNotification(data.error?.message || 'Error al registrar cliente', 'error');
      }
    } catch {
      showNotification('Error de conexión al registrar cliente', 'error');
    } finally {
      setIsCreatingQuickCustomer(false);
    }
  };

  // Abrir comanda
  const handleOpenTableOrder = async () => {
    if (!selectedTable) return;
    const names = initialCustomerInput
      .split(',')
      .map((n) => n.trim())
      .filter((n) => n.length > 0);

    const initialList = names.length > 0 ? names : [selectedErpCustomer?.name || 'Cliente 1'];

    try {
      const res = await fetch('/api/restaurant/orders/open', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          table_id: selectedTable.id,
          cash_register_id: selectedCashRegisterId || null,
          waiter_name: openWaiterName,
          customer_id: selectedErpCustomer?.id || null,
          customer_name: selectedErpCustomer?.name || null,
          initial_customers: initialList,
          notes: openOrderNotes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification('Comanda abierta exitosamente');
        setShowOpenTableModal(false);
        setSelectedErpCustomer(null);
        await fetchTables();
        await fetchActiveOrder(selectedTable.id);
      } else {
        showNotification(data.error?.message || 'Error al abrir mesa', 'error');
      }
    } catch {
      showNotification('Error de conexión al abrir mesa', 'error');
    }
  };

  // Agregar cliente a la comanda activa
  const handleAddCustomer = async () => {
    if (!activeOrder || !newCustomerName.trim()) return;
    try {
      const res = await fetch(`/api/restaurant/orders/${activeOrder.id}/customers`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          customer_name: newCustomerName.trim(),
          notes: newCustomerNotes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(`Cliente "${newCustomerName}" agregado a la mesa`);
        setActiveOrder(data.data);
        const lastCust = data.data.customers[data.data.customers.length - 1];
        if (lastCust) setSelectedCustomerId(lastCust.id);
        setShowAddCustomerModal(false);
        setNewCustomerName('');
        setNewCustomerNotes('');
        fetchTables();
      } else {
        showNotification(data.error?.message || 'Error al agregar cliente', 'error');
      }
    } catch {
      showNotification('Error al agregar cliente', 'error');
    }
  };

  const [addonsModalProduct, setAddonsModalProduct] = useState<RestaurantProduct | null>(null);

  // Agregar ítem de producto regular
  const handleAddProductToOrder = async (
    product: RestaurantProduct,
    selectedAddons?: SelectedAddonItem[]
  ) => {
    if (!activeOrder) return;
    if (selectedAddons === undefined && product.addons && product.addons.length > 0) {
      setAddonsModalProduct(product);
      return;
    }
    try {
      const res = await fetch(`/api/restaurant/orders/${activeOrder.id}/items`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          order_customer_id: selectedCustomerId || null,
          product_id: product.id || null,
          product_name: product.name,
          sku: product.sku || null,
          quantity: 1,
          unit_price_usd: Number(product.price_usd) || 0,
          addons: selectedAddons || [],
          station: product.suggested_station || 'KITCHEN',
          department_id: product.department_id || null,
          group_id: product.group_id || null,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(`Agregado: ${product.name}`);
        await fetchActiveOrder(selectedTable!.id);
        fetchTables();
      } else {
        const errMsg = data.error?.message || (typeof data.error === 'string' ? data.error : 'Error al agregar ítem');
        showNotification(errMsg, 'error');
      }
    } catch {
      showNotification('Error de conexión al agregar ítem', 'error');
    }
  };

  // Agregar producto ad-hoc fuera de carta
  const handleAddAdHocProduct = async () => {
    if (!activeOrder || !adHocName.trim()) return;
    const price = parseFloat(adHocPriceUsd) || 0;
    try {
      const res = await fetch(`/api/restaurant/orders/${activeOrder.id}/items`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          order_customer_id: selectedCustomerId,
          product_name: adHocName.trim(),
          quantity: 1,
          unit_price_usd: price,
          station: adHocStation,
          notes: adHocNotes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification(`Producto personalizado agregado: ${adHocName}`);
        setShowAdHocProductModal(false);
        setAdHocName('');
        setAdHocPriceUsd('');
        setAdHocNotes('');
        await fetchActiveOrder(selectedTable!.id);
        fetchTables();
      } else {
        showNotification(data.error?.message || 'Error al crear producto rápido', 'error');
      }
    } catch {
      showNotification('Error al crear producto rápido', 'error');
    }
  };

  // Modificar cantidad de ítem
  const handleUpdateItemQuantity = async (item: RestaurantOrderItem, delta: number) => {
    const newQty = item.quantity + delta;
    if (newQty <= 0) {
      handleDeleteItem(item.id);
      return;
    }
    try {
      const res = await fetch(`/api/restaurant/items/${item.id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ quantity: newQty }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchActiveOrder(selectedTable!.id);
        fetchTables();
      }
    } catch {
      showNotification('Error al modificar cantidad', 'error');
    }
  };

  // Eliminar ítem
  const handleDeleteItem = async (itemId: string) => {
    try {
      const res = await fetch(`/api/restaurant/items/${itemId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showNotification('Ítem eliminado');
        await fetchActiveOrder(selectedTable!.id);
        fetchTables();
      }
    } catch {
      showNotification('Error al eliminar ítem', 'error');
    }
  };

  // Guardar observaciones de un ítem
  const handleSaveItemNotes = async () => {
    if (!editingItem) return;
    try {
      const res = await fetch(`/api/restaurant/items/${editingItem.id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ notes: itemNoteText.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        if (saveAsPreset && itemNoteText.trim()) {
          // Guardar en preset notes
          await fetch('/api/restaurant/preset-notes', {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({
              category: editingItem.station === 'BAR' ? 'BARRA' : 'COCINA',
              note_text: itemNoteText.trim(),
            }),
          });
          fetchCatalogAndPresets();
        }
        showNotification('Observaciones actualizadas');
        setShowItemNotesModal(false);
        setEditingItem(null);
        setItemNoteText('');
        setSaveAsPreset(false);
        await fetchActiveOrder(selectedTable!.id);
      }
    } catch {
      showNotification('Error al guardar observaciones', 'error');
    }
  };

  // Iniciar modal de confirmación y auditoría de cierre de comanda
  const handlePromptCloseOrder = () => {
    setClosureTipUsd('0');
    setClosureNotes('');
    setShowCloseOrderPromptModal(true);
  };

  // Ejecutar cierre definitivo con registro en restaurant_table_closures
  const handleConfirmCloseTableOrder = async () => {
    if (!activeOrder) return;
    try {
      const tipUsd = Number(closureTipUsd || 0);
      const tipVes = Number((tipUsd * rate).toFixed(2));
      const res = await fetch(`/api/restaurant/orders/${activeOrder.id}/close`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          notes: closureNotes.trim() || 'Cierre de comanda y mesa',
          tip_usd: tipUsd,
          tip_ves: tipVes,
          closed_by_user_id: user?.id,
          closed_by_user_name: user?.fullName || user?.username,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotification('Comanda cerrada y mesa liberada con éxito. Lista para facturar en POS.');
        setShowCloseOrderPromptModal(false);

        const currentOrder = activeOrder;
        const currentTable = selectedTable;

        setSelectedTable(null);
        setActiveOrder(null);
        setClosureTipUsd('0');
        setClosureNotes('');
        await fetchTables();

        // Evaluar políticas de impresión para comanda / saloneros
        const shouldPrintOrder = restaurantSettings?.print_order_ticket;
        const shouldPrintWaiter = restaurantSettings?.print_waiter_copy;
        if ((shouldPrintOrder || shouldPrintWaiter) && currentOrder && currentTable) {
          setPendingPrintOrder({ order: currentOrder, table: currentTable });
          if (restaurantSettings?.ticket_print_mode === 'direct') {
            setTicketModalType(shouldPrintOrder ? 'order_ticket' : 'waiter_copy');
            setShowTicketModal(true);
          } else {
            setShowPrintConfirmModal(true);
          }
        }
      } else {
        showNotification(data.error?.message || 'Error al cerrar comanda', 'error');
      }
    } catch {
      showNotification('Error al cerrar mesa', 'error');
    }
  };

  // Zonas únicas disponibles
  const zones = useMemo(() => {
    const set = new Set<string>();
    tables.forEach((t) => set.add(t.zone));
    return Array.from(set);
  }, [tables]);

  // Mesas filtradas
  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const matchZone = selectedZone === 'ALL' || t.zone === selectedZone;
      const matchSearch =
        !searchTable.trim() ||
        t.name.toLowerCase().includes(searchTable.toLowerCase()) ||
        t.table_number.toLowerCase().includes(searchTable.toLowerCase()) ||
        (t.current_waiter_name && t.current_waiter_name.toLowerCase().includes(searchTable.toLowerCase()));
      return matchZone && matchSearch;
    });
  }, [tables, selectedZone, searchTable]);

  // Grupos filtrados por departamento seleccionado
  const availableGroups = useMemo(() => {
    if (selectedDeptId === 'ALL') return groups;
    return groups.filter((g) => g.department_id === selectedDeptId);
  }, [groups, selectedDeptId]);

  // Productos filtrados para toma de pedido
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchDept = selectedDeptId === 'ALL' || p.department_id === selectedDeptId;
      const matchGroup = selectedGroupId === 'ALL' || p.group_id === selectedGroupId;
      const matchSearch =
        !searchProduct.trim() ||
        p.name.toLowerCase().includes(searchProduct.toLowerCase()) ||
        p.sku.toLowerCase().includes(searchProduct.toLowerCase());
      return matchDept && matchGroup && matchSearch;
    });
  }, [products, selectedDeptId, selectedGroupId, searchProduct]);

  // Ítems de la comanda según el cliente seleccionado
  const activeCustomerItems = useMemo(() => {
    if (!activeOrder?.items) return [];
    if (!selectedCustomerId) return activeOrder.items;
    return activeOrder.items.filter((i) => i.order_customer_id === selectedCustomerId);
  }, [activeOrder, selectedCustomerId]);

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100">
      {/* Notificación Toast */}
      {statusMessage && (
        <div
          className={`fixed top-4 right-4 z-[99999] px-4 py-3 rounded-lg text-sm font-medium shadow-2xl transition-all ${
            statusMessage.type === "success"
              ? "bg-emerald-600 text-white"
              : "bg-red-600 text-white"
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Header General */}
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-lg">
            <Utensils className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold">
              Módulo de Restaurante & Toma de Pedidos
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Gestión de mesas, comanda por clientes, separación de cuentas y
              KDS
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-xs bg-gray-100 dark:bg-gray-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hidden">
            <span className="text-gray-500 dark:text-gray-400 mr-1">
              Tasa BCV:
            </span>
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
              {rate.toFixed(4)} VES/USD
            </span>
          </div>

          {/* Selector de Caja Registradora para comanda y filtro de catálogo */}
          <div className="flex items-center gap-1.5 bg-slate-800 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg text-xs">
            <Store className="w-4 h-4 text-indigo-400" />
            <span className="text-slate-400 font-medium">Caja:</span>
            <SearchableSelect
              value={selectedCashRegisterId}
              onChange={(e) => {
                const newId = e.target.value;
                setSelectedCashRegisterId(newId);
                setActiveCashRegister(newId || null);
              }}
              className="bg-transparent text-slate-100 font-semibold border-0 focus:outline-none cursor-pointer pr-1"
            >
              {cashRegisters.length === 0 ? (
                <option value="" className="bg-slate-800 text-slate-200">
                  Sin Cajas de Comandas
                </option>
              ) : (
                cashRegisters.map((reg) => (
                  <option
                    key={reg.id}
                    value={reg.id}
                    className="bg-slate-800 text-slate-200"
                  >
                    {reg.name}{" "}
                    {reg.status?.toUpperCase() === "OPEN" || reg.hasActiveShift ? "(Abierta)" : ""}
                  </option>
                ))
              )}
            </SearchableSelect>
          </div>

          {/* Botón Administrar Mesas */}
          <button
            type="button"
            onClick={() => setShowTableManagementModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg focus-visible:ring-2 focus-visible:ring-slate-500 transition-colors"
          >
            <LayoutGrid className="w-4 h-4 text-blue-400" />
            <span>Administrar Mesas</span>
          </button>

          {/* Botón Historial de Cierres */}
          <button
            type="button"
            onClick={() => setShowTableClosuresModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg focus-visible:ring-2 focus-visible:ring-slate-500 transition-colors"
          >
            <Clock className="w-4 h-4 text-emerald-400" />
            <span>Historial de Cierres</span>
          </button>

          {/* Botón Reporte de Propinas */}
          <button
            type="button"
            onClick={() => setShowTipsReportModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg focus-visible:ring-2 focus-visible:ring-slate-500 transition-colors"
            title="Reporte de propinas por mesero y comanda"
          >
            <Coins className="w-4 h-4 text-amber-400" />
            <span>Propinas</span>
          </button>

          {/* Botón Configuración de Impresión & Pedidos */}
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg focus-visible:ring-2 focus-visible:ring-slate-500 transition-colors"
            title="Configuración de impresión de comanda, recibo y saloneros"
          >
            <Printer className="w-4 h-4 text-sky-400" />
            <span>Impresión & Pedidos</span>
          </button>

          <a
            href="/restaurant/kds"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg focus-visible:ring-2 focus-visible:ring-amber-500 transition-colors"
          >
            <ChefHat className="w-4 h-4" />
            <span>Abrir KDS Cocina/Barra</span>
          </a>
        </div>
      </header>

      {/* Layout Principal: Mapa y Grilla de Mesas a 100% de ancho */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Mapa / Grilla de Mesas */}
        <section className="flex-1 w-full flex flex-col p-4 overflow-y-auto">
          {/* Barra de Filtros de Mesas */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedZone("ALL")}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  selectedZone === "ALL"
                    ? "bg-indigo-600 text-white"
                    : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-750"
                }`}
              >
                Todas las Zonas
              </button>
              {zones.map((zone) => (
                <button
                  key={zone}
                  type="button"
                  onClick={() => setSelectedZone(zone)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    selectedZone === zone
                      ? "bg-indigo-600 text-white"
                      : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-750"
                  }`}
                >
                  {zone}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar mesa o mozo..."
                value={searchTable}
                onChange={(e) => setSearchTable(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>
          </div>

          {/* Grilla de Mesas */}
          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 animate-pulse">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div
                  key={i}
                  className="h-32 bg-gray-200 dark:bg-gray-800 rounded-lg"
                />
              ))}
            </div>
          ) : filteredTables.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white dark:bg-gray-800 rounded-lg border border-dashed border-gray-200 dark:border-gray-700">
              <Utensils className="w-8 h-8 text-gray-400 mb-2" />
              <p className="text-sm font-medium">
                No se encontraron mesas para los filtros seleccionados
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {filteredTables.map((table) => {
                const isSelected = selectedTable?.id === table.id;
                const isOccupied = table.status === "OCCUPIED";
                const isBillReq = table.status === "BILL_REQUESTED";

                return (
                  <button
                    key={table.id}
                    type="button"
                    onClick={() => handleSelectTable(table)}
                    className={`p-4 text-left rounded-lg border transition-all flex flex-col justify-between focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isSelected
                        ? "border-indigo-600 ring-2 ring-indigo-600/20 bg-indigo-50/30 dark:bg-indigo-950/20"
                        : isOccupied
                          ? "border-blue-300 dark:border-blue-900 bg-white dark:bg-gray-800 hover:border-blue-400 shadow-xs"
                          : isBillReq
                            ? "border-amber-400 dark:border-amber-700 bg-amber-50/20 dark:bg-amber-950/20 hover:border-amber-500"
                            : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-emerald-500"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                          #{table.table_number}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg uppercase ${
                            isOccupied
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                              : isBillReq
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {isOccupied
                            ? "Ocupada"
                            : isBillReq
                              ? "Cuenta"
                              : "Disponible"}
                        </span>
                      </div>
                      <h2 className="text-sm font-semibold truncate">
                        {table.name}
                      </h2>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                        {table.zone}
                      </p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700/60 flex flex-col gap-1 text-[11px]">
                      {isOccupied ? (
                        <>
                          <div className="flex items-center justify-between text-gray-600 dark:text-gray-400">
                            <span>
                              Mozo: {table.current_waiter_name || "N/A"}
                            </span>
                            <span>{table.customer_count} pers.</span>
                          </div>
                          <div className="flex items-center justify-between font-bold text-indigo-600 dark:text-indigo-400">
                            <span>Total:</span>
                            <span>${(table.total_usd || 0).toFixed(2)}</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between text-gray-400">
                          <span className="flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" /> Cap.{" "}
                            {table.capacity}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            Libre
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ======================================================== */}
      {/* MODAL PRINCIPAL: COMANDA ACTIVA Y TOMA DE PEDIDOS        */}
      {/* ======================================================== */}
      {selectedTable && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-6xl h-[92vh] max-h-[920px] rounded-lg shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
            {/* Cabecera del modal */}
            <div className="p-3.5  border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg">
                  <Utensils className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 rounded-lg">
                      Mesa #{selectedTable.table_number} - {selectedTable.name}
                    </span>
                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                      Comanda: {activeOrder.order_number}
                    </span>
                    <span className="text-xs text-gray-400">
                      ({selectedTable.zone})
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Atendido por:{" "}
                    <strong className="text-gray-700 dark:text-gray-300">
                      {activeOrder.waiter_name}
                    </strong>
                  </p>
                </div>
              </div>

              {/* Botones de acción en cabecera del modal */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowProductDetailModal(true)}
                  className="px-3 py-2 text-xs font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  title="Ver Detalle de Productos por Cliente y Mesa"
                >
                  <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span className="hidden sm:inline">Detalle Consolidado</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTicketModalType("order_ticket");
                    setShowTicketModal(true);
                  }}
                  className="px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/40 rounded-lg flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-sky-500"
                  title="Imprimir comanda o precuenta para cliente y salonero"
                >
                  <Printer className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span className="hidden sm:inline">Imprimir</span>
                </button>

                <button
                  type="button"
                  onClick={handlePromptCloseOrder}
                  className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-emerald-500 shadow-xs"
                  title="Cerrar comanda y fijar propina para posterior facturación en POS"
                >
                  <Receipt className="w-4 h-4" />
                  <span>Cerrar Comanda</span>
                </button>

                {/* Botón cerrar modal */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTable(null);
                    setActiveOrder(null);
                  }}
                  className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg focus-visible:ring-2 focus-visible:ring-gray-400 transition-colors"
                  title="Cerrar comanda"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Selector de Clientes de la comanda (Split comanda por persona) */}
            <div className="px-4 py-2 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2 overflow-x-auto">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCustomerId(null)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                    selectedCustomerId === null
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200"
                  }`}
                >
                  Mesa Consolidada
                </button>

                {activeOrder.customers?.map((cust) => (
                  <button
                    key={cust.id}
                    type="button"
                    onClick={() => setSelectedCustomerId(cust.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                      selectedCustomerId === cust.id
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200"
                    }`}
                  >
                    <span>{cust.customer_name}</span>
                    <span className="text-[10px] opacity-80">
                      (${(cust.total_usd || 0).toFixed(2)})
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowAddCustomerModal(true)}
                className="px-3 py-1.5 text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 rounded-lg flex items-center gap-1 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Plus className="w-4 h-4" />
                <span>Agregar Comensal</span>
              </button>
            </div>

            {/* Cuerpo del Modal: 2 Paneles lado a lado en Desktop (Ítems a la izquierda, Catálogo a la derecha) */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
              {/* PANEL 1: Ítems Agregados en la Comanda (col-span-5) */}
              <div className="md:col-span-5 border-r border-gray-200 dark:border-gray-700 flex flex-col h-full overflow-hidden bg-gray-50/30 dark:bg-gray-900/20">
                <div className="p-3 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                      Detalle del Pedido
                    </h3>
                    <p className="text-[11px] text-gray-400">
                      {selectedCustomerId
                        ? `Comensal: ${activeOrder.customers?.find((c) => c.id === selectedCustomerId)?.customer_name}`
                        : "Mesa Consolidada (Todos)"}
                    </p>
                  </div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                    {activeCustomerItems.length}{" "}
                    {activeCustomerItems.length === 1 ? "ítem" : "ítems"}
                  </span>
                </div>

                {/* Lista scrollable de ítems */}
                <div className="flex-1 p-3 overflow-y-auto space-y-2">
                  {activeCustomerItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-6 text-center text-gray-400">
                      <Utensils className="w-8 h-8 mb-2 opacity-40 text-indigo-400" />
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        No hay productos en esta selección
                      </p>
                      <p className="text-[11px] text-gray-400 mt-1">
                        Haga clic en un producto del catálogo para añadirlo
                        inmediatamente a la comanda.
                      </p>
                    </div>
                  ) : (
                    activeCustomerItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xs flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-lg uppercase ${
                                  item.station === "BAR"
                                    ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                }`}
                              >
                                {item.station === "BAR" ? "Barra" : "Cocina"}
                              </span>
                              <span className="text-xs font-semibold truncate">
                                {item.product_name}
                              </span>
                            </div>
                            {Array.isArray(item.addons) && item.addons.length > 0 && (
                              <div className="space-y-0.5 mt-0.5 pl-2 border-l border-sky-300 dark:border-sky-700">
                                {item.addons.map((ad, adIdx) => (
                                  <div
                                    key={adIdx}
                                    className="text-[10px] text-sky-700 dark:text-sky-400"
                                  >
                                    + {ad.quantity > 1 ? `${ad.quantity}x ` : ""}{ad.name}{" "}
                                    ({ad.priceUsd > 0 ? `+$${(ad.priceUsd * ad.quantity).toFixed(2)}` : "Sin costo"})
                                  </div>
                                ))}
                              </div>
                            )}
                            <span className="text-[10px] text-gray-500 dark:text-gray-400">
                              {item.customer_name
                                ? `${item.customer_name} • `
                                : ""}
                              ${item.unit_price_usd.toFixed(2)} c/u
                            </span>
                          </div>

                          {/* Control de cantidad */}
                          <div className="flex items-center gap-1 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg p-0.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQuantity(item, -1)}
                              className="w-6 h-6 flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg text-xs font-bold"
                            >
                              -
                            </button>
                            <span className="w-6 text-center text-xs font-bold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQuantity(item, 1)}
                              className="w-6 h-6 flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg text-xs font-bold"
                            >
                              +
                            </button>
                          </div>

                          {/* Subtotal */}
                          <span className="text-xs font-bold text-gray-900 dark:text-gray-100 w-16 text-right">
                            ${item.subtotal_usd.toFixed(2)}
                          </span>

                          {/* Eliminar */}
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="p-1 text-gray-400 hover:text-red-500 rounded-lg transition-colors"
                            title="Eliminar de la comanda"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Observaciones del ítem */}
                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-gray-100 dark:border-gray-700/60">
                          <div className="flex-1 mr-2 truncate">
                            {item.notes ? (
                              <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Obs: {item.notes}
                              </span>
                            ) : (
                              <span className="text-gray-400 italic">
                                Sin observaciones
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(item);
                              setItemNoteText(item.notes || "");
                              setShowItemNotesModal(true);
                            }}
                            className="text-indigo-600 dark:text-indigo-400 hover:underline text-[10px] font-medium flex items-center gap-0.5"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Observaciones</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Pie con totales de la mesa */}
                <div className="p-3.5 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Total Consolidado Mesa:
                    </span>
                    <div className="text-right">
                      <span className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">
                        ${activeOrder.total_usd.toFixed(2)}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">
                        ({(activeOrder.total_usd * rate).toFixed(2)} Bs)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* PANEL 2: Catálogo de Productos y Filtros (col-span-7) */}
              <div className="md:col-span-7 flex flex-col h-full overflow-hidden bg-white dark:bg-gray-800">
                {/* Filtros de Departamentos, Grupos y Buscador */}
                <div className="p-3 mx-3 mt-4 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg">
                  {/* Departamentos */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setIsHierarchyModalOpen(true)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 flex items-center gap-1 cursor-pointer"
                      title="Buscar en la jerarquía completa"
                    >
                      <FolderTree className="w-3.5 h-3.5" />
                      <span>Buscar Jerarquía</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDeptId("ALL");
                        setSelectedGroupId("ALL");
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                        selectedDeptId === "ALL"
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
                      }`}
                    >
                      Todos
                    </button>
                    {departments.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setSelectedDeptId(d.id);
                          setSelectedGroupId("ALL");
                        }}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                          selectedDeptId === d.id
                            ? "bg-indigo-600 text-white shadow-xs"
                            : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
                        }`}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>

                  {/* Subgrupos */}
                  {availableGroups.length > 0 && selectedDeptId !== "ALL" && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedGroupId("ALL")}
                        className={`px-2.5 py-1 text-[11px] rounded-lg whitespace-nowrap transition-colors ${
                          selectedGroupId === "ALL"
                            ? "bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900"
                            : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400"
                        }`}
                      >
                        Todos los Grupos
                      </button>
                      {availableGroups.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setSelectedGroupId(g.id)}
                          className={`px-2.5 py-1 text-[11px] rounded-lg whitespace-nowrap transition-colors ${
                            selectedGroupId === g.id
                              ? "bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900"
                              : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400"
                          }`}
                        >
                          {g.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Buscador de productos + Fuera de Carta */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Buscar producto por nombre o código..."
                        value={searchProduct}
                        onChange={(e) => setSearchProduct(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAdHocProductModal(true)}
                      className="px-3 py-2 text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 flex items-center gap-1.5 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-amber-500"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Fuera de Carta</span>
                    </button>
                  </div>
                </div>

                {/* Grid de Productos Disponibles */}
                <div className="flex-1 p-3 overflow-y-auto">
                  {filteredProducts.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-8 text-center text-gray-400">
                      <Search className="w-8 h-8 mb-2 opacity-40" />
                      <p className="text-sm font-medium">
                        No se encontraron productos disponibles
                      </p>
                      <p className="text-xs text-gray-400 mt-1">
                        Verifique los filtros de departamento o la caja
                        registradora activa.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {filteredProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleAddProductToOrder(p)}
                          className="p-3 text-left bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-indigo-500 hover:shadow-sm rounded-lg flex flex-col justify-between transition-all group focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                          <div>
                            <span className="text-xs font-semibold line-clamp-2 text-gray-900 dark:text-gray-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                              {p.name}
                            </span>
                            <span className="text-[10px] text-gray-400 block mt-0.5">
                              {p.sku}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs mt-2 pt-2 border-t border-gray-100 dark:border-gray-700/60">
                            <span className="font-extrabold text-indigo-600 dark:text-indigo-400">
                              ${p.price_usd.toFixed(2)}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-lg uppercase ${
                                p.suggested_station === "BAR"
                                  ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              }`}
                            >
                              {p.suggested_station === "BAR"
                                ? "Barra"
                                : "Cocina"}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 1: ABRIR MESA & COMANDA INICIAL                    */}
      {/* ======================================================== */}
      {showOpenTableModal && selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white dark:bg-gray-800 w-full max-w-lg rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Utensils className="w-5 h-5 text-indigo-600" />
                <span>Abrir Comanda - {selectedTable.name}</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowOpenTableModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Sección de Cliente Titular / ERP */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Cliente Titular de la Mesa (Opcional / Directorio ERP)
                  </label>
                  {!showQuickNewCustomer && (
                    <button
                      type="button"
                      onClick={() => setShowQuickNewCustomer(true)}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 font-medium cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>+ Crear Nuevo Cliente</span>
                    </button>
                  )}
                </div>

                {selectedErpCustomer ? (
                  <div className="flex items-center justify-between p-2.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <div>
                        <span className="font-bold text-gray-900 dark:text-white block">
                          {selectedErpCustomer.name}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {selectedErpCustomer.doc_type || "V"}-
                          {selectedErpCustomer.doc_number}{" "}
                          {selectedErpCustomer.phone
                            ? `• Tel: ${selectedErpCustomer.phone}`
                            : ""}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedErpCustomer(null);
                        setInitialCustomerInput("Cliente 1, Cliente 2");
                      }}
                      className="text-xs text-red-500 hover:text-red-700 p-1 cursor-pointer"
                      title="Quitar cliente asignado"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : showQuickNewCustomer ? (
                  /* Formulario de creación rápida de cliente */
                  <div className="p-3 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg space-y-2.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-indigo-600 dark:text-indigo-400">
                      <span>Registrar Nuevo Cliente en ERP</span>
                      <button
                        type="button"
                        onClick={() => setShowQuickNewCustomer(false)}
                        className="text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-0.5">
                          Tipo
                        </label>
                        <SearchableSelect
                          value={quickCustomerDocType}
                          onChange={(e) =>
                            setQuickCustomerDocType(e.target.value as any)
                          }
                          className="w-full px-2 py-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-xs"
                        >
                          <option value="V">V - Venezolano</option>
                          <option value="J">J - Jurídico</option>
                          <option value="E">E - Extranjero</option>
                          <option value="G">G - Gobierno</option>
                        </SearchableSelect>
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-gray-500 mb-0.5">
                          Cédula / RIF *
                        </label>
                        <input
                          type="text"
                          required
                          value={quickCustomerDocNumber}
                          onChange={(e) =>
                            setQuickCustomerDocNumber(e.target.value)
                          }
                          placeholder="Ej. 18234567"
                          className="w-full px-2 py-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-gray-500 mb-0.5">
                        Nombre / Razón Social *
                      </label>
                      <input
                        type="text"
                        required
                        value={quickCustomerName}
                        onChange={(e) => setQuickCustomerName(e.target.value)}
                        placeholder="Ej. Juan Pérez / Inversiones 2026"
                        className="w-full px-2 py-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-0.5">
                          Teléfono
                        </label>
                        <input
                          type="text"
                          value={quickCustomerPhone}
                          onChange={(e) =>
                            setQuickCustomerPhone(e.target.value)
                          }
                          placeholder="0414-1234567"
                          className="w-full px-2 py-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-0.5">
                          Email
                        </label>
                        <input
                          type="email"
                          value={quickCustomerEmail}
                          onChange={(e) =>
                            setQuickCustomerEmail(e.target.value)
                          }
                          placeholder="correo@ejemplo.com"
                          className="w-full px-2 py-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowQuickNewCustomer(false)}
                        className="px-2.5 py-1 text-xs text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-650 rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateQuickCustomer}
                        disabled={isCreatingQuickCustomer}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        {isCreatingQuickCustomer
                          ? "Guardando..."
                          : "Crear y Asignar"}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Buscador con autocompletado */
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        value={customerSearchQuery}
                        onChange={(e) => handleSearchCustomers(e.target.value)}
                        placeholder="Buscar cliente existente por nombre o cédula/RIF..."
                        className="w-full pl-8 pr-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
                      />
                      {isSearchingCustomer && (
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-indigo-500 font-medium">
                          Buscando...
                        </span>
                      )}
                    </div>

                    {customerSearchResults.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-20 max-h-44 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-750">
                        {customerSearchResults.map((c) => (
                          <div
                            key={c.id}
                            onClick={() => handleSelectErpCustomer(c)}
                            className="p-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer text-xs"
                          >
                            <span className="font-semibold text-gray-900 dark:text-white block truncate">
                              {c.name}
                            </span>
                            <span className="text-[10px] text-gray-500">
                              {c.doc_type || "V"}-{c.doc_number}{" "}
                              {c.phone ? `• Tel: ${c.phone}` : ""}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  Mozo / Mesero Asignado
                </label>
                <input
                  type="text"
                  value={openWaiterName}
                  onChange={(e) => setOpenWaiterName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
                  placeholder="Nombre del mesero"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  Clientes / Comensales (separados por coma)
                </label>
                <input
                  type="text"
                  value={initialCustomerInput}
                  onChange={(e) => setInitialCustomerInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
                  placeholder="Ej: Juan, Maria, Pedro"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Cada comensal tendrá su propia comanda y total para separar la
                  cuenta.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  Notas de la Mesa / Ocasión
                </label>
                <input
                  type="text"
                  value={openOrderNotes}
                  onChange={(e) => setOpenOrderNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500"
                  placeholder="Ej: Cumpleaños, mesa cerca de la ventana..."
                />
              </div>
            </div>

            <div className="pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowOpenTableModal(false)}
                className="px-4 py-2 text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleOpenTableOrder}
                className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
              >
                Abrir Mesa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: AGREGAR CLIENTE A COMANDA                      */}
      {/* ======================================================== */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-sm rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-sm font-bold mb-3 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-600" />
              <span>Agregar Nuevo Cliente a la Mesa</span>
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Nombre o Alias del Cliente
                </label>
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="Ej: Carlos o Cliente 3"
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Observaciones
                </label>
                <input
                  type="text"
                  value={newCustomerNotes}
                  onChange={(e) => setNewCustomerNotes(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => setShowAddCustomerModal(false)}
                className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleAddCustomer}
                className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Guardar Cliente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 3: PRODUCTO FUERA DE CARTA / NUEVO                */}
      {/* ======================================================== */}
      {showAdHocProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-md rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-sm font-bold mb-3 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-indigo-600" />
              <span>Crear Producto Rápido / Fuera de Carta</span>
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Nombre del Producto / Plato
                </label>
                <input
                  type="text"
                  value={adHocName}
                  onChange={(e) => setAdHocName(e.target.value)}
                  placeholder="Ej: Postre Especial del Chef"
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Precio Unitario ($ USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={adHocPriceUsd}
                    onChange={(e) => setAdHocPriceUsd(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Área de Preparación
                  </label>
                  <SearchableSelect
                    value={adHocStation}
                    onChange={(e) =>
                      setAdHocStation(e.target.value as PreparationStation)
                    }
                    className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                  >
                    <option value="KITCHEN">Cocina</option>
                    <option value="BAR">Barra / Bebidas</option>
                  </SearchableSelect>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Observaciones
                </label>
                <input
                  type="text"
                  value={adHocNotes}
                  onChange={(e) => setAdHocNotes(e.target.value)}
                  placeholder="Detalles para cocina o barra..."
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => setShowAdHocProductModal(false)}
                className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleAddAdHocProduct}
                className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Agregar a Comanda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 4: OBSERVACIONES DEL ÍTEM (PREESTABLECIDAS + LIBRE)*/}
      {/* ======================================================== */}
      {showItemNotesModal && editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-md rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5">
            <h2 className="text-sm font-bold mb-2 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              <span>Observaciones: {editingItem.product_name}</span>
            </h2>

            {/* Chips de notas preestablecidas */}
            <div className="mb-3">
              <label className="block text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                Notas Rápidas Preestablecidas (clic para añadir):
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-gray-50 dark:bg-gray-750 rounded-lg border border-gray-200 dark:border-gray-700">
                {presetNotes.map((pn) => (
                  <button
                    key={pn.id}
                    type="button"
                    onClick={() => {
                      const trimmed = itemNoteText.trim();
                      if (trimmed.length > 0) {
                        setItemNoteText(`${trimmed}, ${pn.note_text}`);
                      } else {
                        setItemNoteText(pn.note_text);
                      }
                    }}
                    className="px-2 py-1 text-[10px] font-medium bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg hover:border-indigo-500 transition-colors"
                  >
                    + {pn.note_text}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Observación Personalizada
              </label>
              <textarea
                rows={2}
                value={itemNoteText}
                onChange={(e) => setItemNoteText(e.target.value)}
                placeholder="Escriba especificaciones del cliente..."
                className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg"
              />
            </div>

            <div className="mt-3 flex items-center gap-2">
              <input
                type="checkbox"
                id="savePreset"
                checked={saveAsPreset}
                onChange={(e) => setSaveAsPreset(e.target.checked)}
                className="w-4 h-4 text-indigo-600 rounded-lg"
              />
              <label
                htmlFor="savePreset"
                className="text-xs text-gray-700 dark:text-gray-300"
              >
                Guardar también en catálogo de notas preestablecidas
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => {
                  setShowItemNotesModal(false);
                  setEditingItem(null);
                }}
                className="px-3 py-1.5 text-xs text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveItemNotes}
                className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Guardar Observaciones
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 5: DETALLE DE PRODUCTOS (POR CLIENTE Y POR MESA)   */}
      {/* ======================================================== */}
      {showProductDetailModal && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-2xl rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-gray-700">
              <div>
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Eye className="w-5 h-5 text-indigo-600" />
                  <span>
                    Detalle de Comanda - Mesa {activeOrder.table_number}
                  </span>
                </h2>
                <p className="text-xs text-gray-500">
                  Orden: {activeOrder.order_number}
                </p>
              </div>

              {/* Selector de modo: Por Cliente vs Por Mesa */}
              <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700 p-0.5 rounded-lg">
                <button
                  onClick={() => setDetailViewMode("BY_CUSTOMER")}
                  className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                    detailViewMode === "BY_CUSTOMER"
                      ? "bg-white dark:bg-gray-800 shadow-xs text-indigo-300 font-bold"
                      : "text-gray-600 dark:text-gray-400"
                  }`}
                >
                  Por Cliente
                </button>
                <button
                  onClick={() => setDetailViewMode("BY_TABLE")}
                  className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                    detailViewMode === "BY_TABLE"
                      ? "bg-white dark:bg-gray-800 shadow-xs text-indigo-600 font-bold"
                      : "text-gray-600 dark:text-gray-400"
                  }`}
                >
                  Por Mesa (Consolidada)
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-4">
              {detailViewMode === "BY_CUSTOMER" ? (
                <div className="space-y-4">
                  {activeOrder.customers?.map((cust) => {
                    const custItems =
                      activeOrder.items?.filter(
                        (i) => i.order_customer_id === cust.id,
                      ) || [];
                    return (
                      <div
                        key={cust.id}
                        className="p-3 bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg"
                      >
                        <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-700 pb-2 mb-2">
                          <span className="font-bold text-sm text-indigo-600 dark:text-indigo-400">
                            {cust.customer_name}
                          </span>
                          <span className="font-bold text-sm">
                            Total: ${(cust.total_usd || 0).toFixed(2)} USD (
                            {((cust.total_usd || 0) * rate).toFixed(2)} Bs)
                          </span>
                        </div>

                        {custItems.length === 0 ? (
                          <p className="text-xs text-gray-400 italic">
                            No ha agregado productos
                          </p>
                        ) : (
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-gray-500 border-b border-gray-200/50 dark:border-gray-700/50">
                                <th className="text-left py-1">Cant.</th>
                                <th className="text-left py-1">Producto</th>
                                <th className="text-left py-1">Área</th>
                                <th className="text-right py-1">Precio</th>
                                <th className="text-right py-1">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody>
                              {custItems.map((item) => (
                                <tr
                                  key={item.id}
                                  className="border-b border-gray-100 dark:border-gray-800"
                                >
                                  <td className="py-1 font-bold">
                                    {item.quantity}x
                                  </td>
                                  <td className="py-1">
                                    <div>{item.product_name}</div>
                                    {item.notes && (
                                      <div className="text-[10px] text-amber-600">
                                        Nota: {item.notes}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-1">
                                    <span className="text-[10px] uppercase font-semibold">
                                      {item.station === "BAR"
                                        ? "Barra"
                                        : "Cocina"}
                                    </span>
                                  </td>
                                  <td className="py-1 text-right">
                                    ${item.unit_price_usd.toFixed(2)}
                                  </td>
                                  <td className="py-1 text-right font-semibold">
                                    ${item.subtotal_usd.toFixed(2)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Detalle Consolidado de la Mesa */
                <div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-gray-500 border-b border-gray-200 dark:border-gray-700">
                        <th className="text-left py-2">Cliente</th>
                        <th className="text-left py-2">Cant.</th>
                        <th className="text-left py-2">Producto</th>
                        <th className="text-left py-2">Área</th>
                        <th className="text-right py-2">Precio</th>
                        <th className="text-right py-2">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeOrder.items?.map((item) => (
                        <tr
                          key={item.id}
                          className="border-b border-gray-100 dark:border-gray-800"
                        >
                          <td className="py-2 text-indigo-600 font-medium">
                            {item.customer_name || "General"}
                          </td>
                          <td className="py-2 font-bold">{item.quantity}x</td>
                          <td className="py-2">
                            <div>{item.product_name}</div>
                            {item.notes && (
                              <div className="text-[10px] text-amber-600">
                                Nota: {item.notes}
                              </div>
                            )}
                          </td>
                          <td className="py-2 uppercase font-semibold text-[10px]">
                            {item.station === "BAR" ? "Barra" : "Cocina"}
                          </td>
                          <td className="py-2 text-right">
                            ${item.unit_price_usd.toFixed(2)}
                          </td>
                          <td className="py-2 text-right font-bold">
                            ${item.subtotal_usd.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <div className="text-sm">
                <span className="text-gray-500 mr-2">Total Mesa:</span>
                <strong className="text-indigo-600 text-base">
                  ${activeOrder.total_usd.toFixed(2)} USD
                </strong>
              </div>
              <button
                onClick={() => setShowProductDetailModal(false)}
                className="px-4 py-2 text-xs font-medium bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 rounded-lg"
              >
                Cerrar Detalle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cierre de Comanda y Fijación de Propina */}
      {showCloseOrderPromptModal && selectedTable && activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-700 pb-3">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <Receipt className="w-5 h-5" />
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                  Cierre de Comanda - Mesa #{selectedTable.table_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCloseOrderPromptModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg focus-visible:ring-2 focus-visible:ring-gray-400"
                aria-label="Cerrar modal de confirmación"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Resumen de consumo */}
              <div className="bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg border border-gray-200 dark:border-gray-700 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Mesa:
                  </span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">
                    {selectedTable.name} ({selectedTable.zone})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Mozo responsable:
                  </span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">
                    {activeOrder.waiter_name || "Sin asignar"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Comensales registrados:
                  </span>
                  <span className="font-semibold text-gray-800 dark:text-gray-200">
                    {activeOrder.customers?.length || 1} personas
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-gray-200 dark:border-gray-700">
                  <span className="text-gray-500 dark:text-gray-400">
                    Subtotal Consumo Mesa:
                  </span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 text-sm">
                    ${activeOrder.total_usd.toFixed(2)} USD (
                    {(activeOrder.total_usd * rate).toFixed(2)} Bs)
                  </span>
                </div>
              </div>

              {/* Fijación de Propina del Servicio */}
              <div>
                <label className="block font-semibold mb-1 text-gray-700 dark:text-gray-300">
                  Propina Voluntaria del Servicio (USD $)
                </label>
                <div className="flex gap-2 mb-2">
                  {[0, 5, 10, 15].map((pct) => {
                    const tipVal =
                      pct === 0
                        ? "0"
                        : ((activeOrder.total_usd * pct) / 100).toFixed(2);
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setClosureTipUsd(tipVal)}
                        className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          Number(closureTipUsd) === Number(tipVal)
                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold"
                            : "border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300"
                        }`}
                      >
                        {pct === 0 ? "Sin propina" : `${pct}% ($${tipVal})`}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-medium">
                      $
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={closureTipUsd}
                      onChange={(e) => setClosureTipUsd(e.target.value)}
                      placeholder="0.00"
                      className="w-full pl-7 pr-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg font-bold focus-visible:ring-2 focus-visible:ring-indigo-500"
                    />
                  </div>
                  <div className="text-right text-xs text-gray-500 min-w-28">
                    <span>Equiv: </span>
                    <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">
                      {((Number(closureTipUsd) || 0) * rate).toFixed(2)} Bs
                    </span>
                  </div>
                </div>
              </div>

              {/* Total Final a Facturar */}
              <div className="p-3 bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                <div className="flex justify-between items-center text-xs">
                  <div>
                    <span className="font-semibold text-emerald-900 dark:text-emerald-200 block">
                      Total a Transferir al POS:
                    </span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Consumo: ${activeOrder.total_usd.toFixed(2)} + Propina: $
                      {Number(closureTipUsd || 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-base text-emerald-600 dark:text-emerald-400 block">
                      $
                      {(
                        activeOrder.total_usd + Number(closureTipUsd || 0)
                      ).toFixed(2)}{" "}
                      USD
                    </span>
                    <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      Bs.{" "}
                      {(
                        (activeOrder.total_usd + Number(closureTipUsd || 0)) *
                        rate
                      ).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Aviso explicativo POS */}
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-800 dark:text-sky-300">
                <AlertCircle className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                <span>
                  Las formas de pago (efectivo, débito, tarjeta, pago móvil,
                  etc.) se procesarán en la caja POS cuando el cajero importe
                  esta comanda para emitir la factura.
                </span>
              </div>

              {/* Observaciones / Notas de Cierre */}
              <div>
                <label className="block font-semibold mb-1 text-gray-700 dark:text-gray-300">
                  Notas de Cierre / Auditoría (opcional)
                </label>
                <textarea
                  value={closureNotes}
                  onChange={(e) => setClosureNotes(e.target.value)}
                  placeholder="Comentarios adicionales sobre el servicio o la comanda..."
                  rows={2}
                  className="w-full px-3 py-2 text-xs bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg resize-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCloseOrderPromptModal(false)}
                className="px-3 py-2 text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-gray-400"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseTableOrder}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors"
              >
                Confirmar Cierre y Liberar Mesa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal CRUD Administrador de Mesas */}
      <TableManagementModal
        isOpen={showTableManagementModal}
        onClose={() => setShowTableManagementModal(false)}
        tables={tables}
        onRefresh={fetchTables}
        token={token}
        activeBranchId={activeBranchId}
      />

      {/* Modal Historial de Cierres de Mesa */}
      <TableClosuresModal
        isOpen={showTableClosuresModal}
        onClose={() => setShowTableClosuresModal(false)}
        token={token}
        activeBranchId={activeBranchId}
      />

      {/* Modal Reporte de Propinas por Mesero / Comanda */}
      <RestaurantTipsReportModal
        isOpen={showTipsReportModal}
        onClose={() => setShowTipsReportModal(false)}
        token={token}
        activeBranchId={activeBranchId}
      />

      {/* Modal Configuración de Impresión & Pedidos de Restaurante */}
      <RestaurantSettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        token={token}
        activeBranchId={activeBranchId}
        onSettingsUpdated={(updated) => setRestaurantSettings(updated)}
      />

      {/* Modal Visor / Impresión de Ticket Térmico de Comanda */}
      <RestaurantTicketModal
        isOpen={showTicketModal}
        onClose={() => {
          setShowTicketModal(false);
          setPendingPrintOrder(null);
        }}
        order={activeOrder || pendingPrintOrder?.order || null}
        table={selectedTable || pendingPrintOrder?.table || null}
        settings={restaurantSettings}
        defaultType={ticketModalType}
      />

      {/* Modal Confirmación de Impresión al Cerrar Comanda (Modo Preguntar) */}
      {showPrintConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 w-full max-w-sm rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-sky-50 dark:bg-sky-950/50 flex items-center justify-center text-sky-600 dark:text-sky-400">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                  ¿Imprimir Comanda / Recibo?
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Comanda #{pendingPrintOrder?.order.order_number} cerrada con
                  éxito
                </p>
              </div>
            </div>

            <p className="text-xs text-gray-600 dark:text-gray-300">
              Según las preferencias configuradas, ¿desea imprimir el recibo de
              comanda para el cliente o la copia para el salonero?
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => {
                  setShowPrintConfirmModal(false);
                  setPendingPrintOrder(null);
                }}
                className="px-3 py-2 text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors"
              >
                No Imprimir
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPrintConfirmModal(false);
                  setTicketModalType(
                    restaurantSettings?.print_order_ticket
                      ? "order_ticket"
                      : "waiter_copy",
                  );
                  setShowTicketModal(true);
                }}
                className="px-3.5 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-lg flex items-center gap-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Ticket</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Búsqueda de Jerarquía */}
      <HierarchySearchModal
        isOpen={isHierarchyModalOpen}
        onClose={() => setIsHierarchyModalOpen(false)}
        onSelect={(sel) => {
          if (sel.level === 'none') {
            setSelectedDeptId('ALL');
            setSelectedGroupId('ALL');
          } else {
            if (sel.departmentId) setSelectedDeptId(sel.departmentId);
            if (sel.groupId) setSelectedGroupId(sel.groupId);
            else setSelectedGroupId('ALL');
          }
        }}
        initialDepartmentId={selectedDeptId !== 'ALL' ? selectedDeptId : ''}
        initialGroupId={selectedGroupId !== 'ALL' ? selectedGroupId : ''}
        selectionMode="any"
        title="Buscar Categoría en Comandas de Restaurante"
        subtitle="Seleccione el departamento o grupo para filtrar los productos del menú"
      />

      <ProductAddonsSelectModal
        isOpen={addonsModalProduct !== null}
        onClose={() => setAddonsModalProduct(null)}
        productName={addonsModalProduct?.name || ''}
        basePriceUsd={Number(addonsModalProduct?.price_usd || 0)}
        addons={addonsModalProduct?.addons || []}
        onConfirm={(selectedAddons) => {
          if (!addonsModalProduct) return;
          handleAddProductToOrder(addonsModalProduct, selectedAddons);
        }}
      />
    </div>
  );
};
