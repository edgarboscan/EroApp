import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import {
  Trash2,
  Plus,
  Minus,
  CreditCard,
  Search,
  ShoppingCart,
  DollarSign,
  AlertTriangle,
  Lock,
  Unlock,
  Check,
  Building2,
  Barcode,
  X,
  User,
  UserPlus,
  UserCheck,
  RotateCcw,
  Loader2,
  ListChecks,
  Printer,
  SlidersHorizontal,
  ArrowLeftRight,
  Edit2,
  Warehouse,
  ShieldCheck,
  LayoutGrid,
  List,
  Percent,
  Eye,
  Package,
  Boxes,
  Utensils,
  Sparkles,
  ExternalLink,
  CheckCircle2,
} from "lucide-react";
import type { SelectedAddonItem } from "@ero/shared";
import {
  ProductAddonsSelectModal,
  AssignableAddonOption,
} from "../../components/pos/ProductAddonsSelectModal";
import { toast } from "sonner";
import { showLeaveCartAlert, showClearCartAlert } from "../../lib/sweetalert";
import { useAuthStore } from "../../stores/authStore";
import { useExchangeRateStore } from "../../stores/exchangeRateStore";
import {
  FiscalInvoiceModal,
  FiscalInvoiceTicketData,
} from "./FiscalInvoiceModal";
import { ImportRestaurantOrderModal } from "./ImportRestaurantOrderModal";
import { ProductSearchModal } from "../../components/search/ProductSearchModal";
import {
  formatNumber,
  formatCurrency,
  formatMoneyUSD,
  formatMoneyVES,
  formatExchangeRate,
  formatPercent,
  parseFormattedNumber,
  PaymentMethod,
  isSuperAdminRole,
  isSupervisorOrAdminRole,
  canAuthorizeOperations,
} from "@ero/shared";
import { SearchableSelect } from '../../components/ui/SearchableSelect';

export interface ProductPresentationPOS {
  id: string;
  name: string;
  departmentId?: string;
  sku?: string | null;
  barcode?: string | null;
  multiplier: number;
  basePrice?: number | null;
  costPrice?: number | null;
  requiresAuthorization?: boolean;
  isDefault?: boolean;
}

interface ProductItem {
  id: string;
  sku: string;
  name: string;
  departmentId?: string;
  description?: string | null;
  productType?: string;
  priceUSD: number;
  taxRatePercent: number;
  stock?: number;
  tracksInventory?: boolean;
  barcode?: string;
  unitOfMeasure?: string;
  presentations?: ProductPresentationPOS[];
  addons?: AssignableAddonOption[];
}

interface CartItem {
  productId: string;
  sku: string;
  name: string;
  departmentId?: string;
  quantity: number;
  unitPrice: number;
  taxRatePercent: number;
  grossAmount: number;
  discountPercent: number;
  discountAmount: number;
  subtotal: number;
  taxAmount: number;
  total: number;
  isNegativeStockAuthorized?: boolean;
  isPresentationAuthorized?: boolean;
  requiresAuthorization?: boolean;
  supervisorApprovedBy?: string;
  presentationId?: string | null;
  presentationName?: string | null;
  multiplier?: number;
  addons?: SelectedAddonItem[];
}

interface PaymentEntry {
  method: string;
  methodName?: string;
  amountUSD: number;
  amountVES: number;
  exchangeRate: number;
  referenceNumber?: string;
  appliesIGTF: boolean;
  igtfAmountUSD: number;
  igtfAmountVES: number;
}

const FRACTIONAL_UNITS = new Set([
  'KG', 'KILO', 'KILOS', 'KILOGRAMO', 'KILOGRAMOS',
  'G', 'GR', 'GRAMO', 'GRAMOS', 'MG',
  'LB', 'LIBRA', 'LIBRAS', 'OZ', 'ONZA', 'ONZAS', 'TON',
  'L', 'LT', 'LTS', 'LITRO', 'LITROS', 'ML', 'CC', 'GAL',
  'M', 'MT', 'MTS', 'METRO', 'METROS', 'CM', 'MM',
]);

const INTEGER_CONTAINER_KEYWORDS = [
  'UNIDAD', 'UND', 'UNID', 'CAJA', 'BULTO', 'PAQUETE', 'SACO',
  'DOCENA', 'PIEZA', 'PZA', 'BOTELLA', 'LATA', 'COMBO', 'PLATO', 'PORCION',
];

function isFractionalUnitName(raw?: string | null): boolean {
  if (!raw) return false;
  const upper = raw.trim().toUpperCase();
  if (FRACTIONAL_UNITS.has(upper)) return true;
  return upper
    .split(/[\s/().,-]+/)
    .some((token) => FRACTIONAL_UNITS.has(token));
}

function isFractionalProductOrPresentation(
  product: ProductItem,
  presentation?: ProductPresentationPOS | null,
): boolean {
  if (presentation) {
    const presUpper = (presentation.name || '').trim().toUpperCase();
    if (INTEGER_CONTAINER_KEYWORDS.some((kw) => presUpper.includes(kw))) {
      return false;
    }
    if (isFractionalUnitName(presentation.name)) {
      return true;
    }
    return (Number(presentation.multiplier) || 1) === 1 && isFractionalUnitName(product.unitOfMeasure);
  }
  return isFractionalUnitName(product.unitOfMeasure);
}

export const POSRegister: React.FC = () => {
  const navigate = useNavigate();
  const { activeBranchId, activeWarehouseId, token, user } = useAuthStore();

  const exchangeRateBCV = useExchangeRateStore((s) => s.rate);
  const fetchRate = useExchangeRateStore((s) => s.fetchRate);

  // Modal de Verificación del Carrito
  const [isCartReviewModalOpen, setIsCartReviewModalOpen] = useState(false);

  useEffect(() => {
    fetchRate();
  }, [fetchRate]);

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [isProductSearchModalOpen, setIsProductSearchModalOpen] =
    useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeShift, setActiveShift] = useState<any>(null);
  const [loadingShift, setLoadingShift] = useState(true);

  // Información de la empresa para encabezados de tickets fiscales y tickets de venta
  const [companyInfo, setCompanyInfo] = useState<{
    tradeName?: string;
    legalName?: string;
    rif?: string;
    fiscalAddress?: string;
    phone?: string;
  } | null>(null);

  // Atajo de teclado F3 para buscador de catálogo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F3") {
        e.preventDefault();
        setIsProductSearchModalOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Estado para apertura de turno de caja dentro del POS
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);
  const [availableRegisters, setAvailableRegisters] = useState<any[]>([]);
  const [loadingRegisters, setLoadingRegisters] = useState(false);
  const [openRegisterId, setOpenRegisterId] = useState("");
  const [openInitialUSD, setOpenInitialUSD] = useState<number | string>("0.00");
  const [openInitialVES, setOpenInitialVES] = useState<number | string>("0.00");
  const [openNotes, setOpenNotes] = useState("");
  const [isOpeningShift, setIsOpeningShift] = useState(false);

  // Opciones de visualización y densidad del catálogo de productos
  const [catalogViewMode, setCatalogViewMode] = useState<"grid" | "list">(
    "grid",
  );
  const [catalogOptions, setCatalogOptions] = useState({
    showBarcode: true,
    showSku: true,
    showPrice: true,
    showStock: true,
    showDescription: true,
  });
  const [isOptionsDropdownOpen, setIsOptionsDropdownOpen] = useState(false);

  // Modal de Selección de Presentaciones del Producto
  const [isPresentationModalOpen, setIsPresentationModalOpen] = useState(false);
  const [selectedProductForPresentation, setSelectedProductForPresentation] =
    useState<ProductItem | null>(null);
  const [selectedPresentationId, setSelectedPresentationId] = useState<
    string | null
  >(null);
  const [presentationQty, setPresentationQty] = useState<number>(1);
  const [presentationModalError, setPresentationModalError] = useState<
    string | null
  >(null);

  // Modal para ingresar peso o cantidad decimal (ej. Kg, Gr, L, Mt)
  const [qtyPromptState, setQtyPromptState] = useState<{
    product: ProductItem;
    presentation: ProductPresentationPOS | null;
  } | null>(null);
  const [qtyPromptInput, setQtyPromptInput] = useState<string>("1");
  const [qtyPromptError, setQtyPromptError] = useState<string | null>(null);

  // Modal para aplicar descuento individual a renglón del carrito
  const [editingDiscountItem, setEditingDiscountItem] = useState<{
    productId: string;
    presentationId: string | null;
    productName: string;
    currentDiscountPercent: number;
  } | null>(null);
  const [discountInputPercent, setDiscountInputPercent] = useState<string>("0");

  // Reglas de negocio (Stock negativo y autorizaciones)
  const [businessRules, setBusinessRules] = useState<{
    allowNegativeStock: boolean;
    requireApprovalNegativeStock: boolean;
    showRawMaterialsInPos: boolean;
  }>({
    allowNegativeStock: true,
    requireApprovalNegativeStock: true,
    showRawMaterialsInPos: false,
  });

  // Modal de Autorización de Supervisor para Stock en Negativo o Presentaciones Restringidas
  interface SupervisorApprovalRequest {
    productId: string;
    productName: string;
    sku: string;
    availableStock: number;
    targetQty: number;
    deficit: number;
    action: "ADD" | "UPDATE" | "PRESENTATION_AUTH";
    presentationId?: string | null;
    presentationName?: string | null;
    multiplier?: number;
    unitPrice?: number;
  }
  const [pendingStockApproval, setPendingStockApproval] =
    useState<SupervisorApprovalRequest | null>(null);
  const [isSupervisorModalOpen, setIsSupervisorModalOpen] = useState(false);
  const [supervisorUsername, setSupervisorUsername] = useState("");
  const [supervisorPassword, setSupervisorPassword] = useState("");
  const [supervisorNotes, setSupervisorNotes] = useState("");
  const [isAuthorizingSupervisor, setIsAuthorizingSupervisor] = useState(false);
  const [supervisorAuthError, setSupervisorAuthError] = useState<string | null>(
    null,
  );

  // Cliente de la venta
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null,
  );
  const [customerDocType, setCustomerDocType] = useState<
    "V" | "E" | "J" | "G" | "P"
  >("V");
  const [customerDocNumber, setCustomerDocNumber] = useState("99999999");
  const [customerName, setCustomerName] = useState("CONSUMIDOR FINAL");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [isSpecialTaxpayer, setIsSpecialTaxpayer] = useState(false);

  // Modal de Búsqueda y Selección de Cliente
  const [isCustomerSearchModalOpen, setIsCustomerSearchModalOpen] =
    useState(false);

  // Búsqueda de clientes
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
  const [isSearchingCustomer, setIsSearchingCustomer] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  // Modal: Registrar Nuevo Cliente
  const [isNewCustomerModalOpen, setIsNewCustomerModalOpen] = useState(false);
  const [newCustomerDocType, setNewCustomerDocType] = useState<
    "V" | "E" | "J" | "G" | "P"
  >("V");
  const [newCustomerDocNumber, setNewCustomerDocNumber] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerAddress, setNewCustomerAddress] = useState("");
  const [newCustomerIsSpecialTaxpayer, setNewCustomerIsSpecialTaxpayer] =
    useState(false);
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [newCustomerError, setNewCustomerError] = useState<string | null>(null);
  const [isLookingUpPosRif, setIsLookingUpPosRif] = useState(false);
  const [posRifDiagnostic, setPosRifDiagnostic] = useState<{
    isValidChecksum?: boolean;
    source?: string;
    seniatPortalUrl?: string;
    message?: string;
  } | null>(null);

  const handlePosLookupRif = async (targetRif?: string) => {
    const rawRif = (targetRif || `${newCustomerDocType}${newCustomerDocNumber}`).trim();
    if (!rawRif || rawRif.length < 3) return;

    setIsLookingUpPosRif(true);
    try {
      const res = await fetch(`/api/customers/lookup-rif/${encodeURIComponent(rawRif)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const d = json.data;
          if (d.docType && ["V", "E", "J", "G", "P"].includes(d.docType)) {
            setNewCustomerDocType(d.docType as any);
          }
          if (d.docNumber) {
            setNewCustomerDocNumber(d.docNumber);
          }
          if (d.customer?.name) {
            setNewCustomerName(d.customer.name);
          }
          if (d.customer?.phone) {
            setNewCustomerPhone(d.customer.phone);
          }
          if (d.customer?.email) {
            setNewCustomerEmail(d.customer.email);
          }
          if (d.customer?.address) {
            setNewCustomerAddress(d.customer.address);
          }
          if (d.customer?.isSpecialTaxpayer !== undefined) {
            setNewCustomerIsSpecialTaxpayer(Boolean(d.customer.isSpecialTaxpayer));
          }

          let sourceLabel = "Algoritmo SENIAT (Módulo 11)";
          if (d.source === "existing_customer") sourceLabel = "Registro previo de cliente";
          else if (d.source === "existing_supplier") sourceLabel = "Directorio de proveedores";
          else if (d.source === "external_api") sourceLabel = "API SENIAT Externa";

          setPosRifDiagnostic({
            isValidChecksum: d.isValidChecksum,
            source: d.source,
            seniatPortalUrl: d.seniatPortalUrl,
            message: d.foundInDatabase
              ? `Datos autocompletados desde: ${sourceLabel}`
              : d.isValidChecksum
                ? `Módulo 11 válido (${d.personType}). Corrobore en SENIAT.`
                : `Atención: El dígito verificador no coincide con la fórmula matemática del SENIAT.`,
          });

          if (d.foundInDatabase) {
            toast.success(`Datos fiscales autocompletados desde ${sourceLabel}`);
          }
        }
      }
    } catch (err: any) {
      console.warn("Error en lookup RIF en POS:", err);
    } finally {
      setIsLookingUpPosRif(false);
    }
  };

  // Modal de Pago
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [currentMethod, setCurrentMethod] = useState<string>("CASH_USD");
  const [availablePaymentMethods, setAvailablePaymentMethods] = useState<
    PaymentMethod[]
  >([]);
  const [paymentCurrencyMode, setPaymentCurrencyMode] = useState<"USD" | "VES">(
    "USD",
  );
  const [paymentAmountInput, setPaymentAmountInput] = useState<string>("");
  const [paymentRefInput, setPaymentRefInput] = useState<string>("");
  const [casheaStatus, setCasheaStatus] = useState<{
    isEnabled: boolean;
    environment: "SANDBOX" | "PRODUCTION";
    minAmountUsd: number;
    downPaymentPercent: number;
    installmentsCount: number;
    autoConfirmOnPos: boolean;
  } | null>(null);
  const [casheaCustomerDoc, setCasheaCustomerDoc] = useState<string>("");
  const [casheaOrderCode, setCasheaOrderCode] = useState<string>("");
  const [casheaVerifying, setCasheaVerifying] = useState(false);
  const [casheaVerifiedMsg, setCasheaVerifiedMsg] = useState<string | null>(null);
  const [fulfillmentType, setFulfillmentType] = useState<
    "IN_STORE" | "PICKUP" | "DELIVERY"
  >("IN_STORE");
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [deliveryPhone, setDeliveryPhone] = useState<string>("");
  const [deliveryDriverName, setDeliveryDriverName] = useState<string>("");
  const [deliveryNotes, setDeliveryNotes] = useState<string>("");
  const [deliveryFeeMode, setDeliveryFeeMode] = useState<
    "NONE" | "INCLUDED_IN_INVOICE" | "PAY_ON_DELIVERY"
  >("NONE");
  const [deliveryFeeUsdInput, setDeliveryFeeUsdInput] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal de Ticket Fiscal Emitido / Ticket de Venta
  const [invoiceTicketData, setInvoiceTicketData] =
    useState<FiscalInvoiceTicketData | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [showPrintPromptModal, setShowPrintPromptModal] = useState(false);

  // Control de Impresión Fiscal (Impresa / No Impresa / Reimprimir / Anular con Autorización)
  const [isFiscalControlOpen, setIsFiscalControlOpen] = useState(false);
  const [posInvoices, setPosInvoices] = useState<any[]>([]);
  const [loadingPosInvoices, setLoadingPosInvoices] = useState(false);
  const [reprintingInvoiceId, setReprintingInvoiceId] = useState<string | null>(null);
  const [annulTargetInvoice, setAnnulTargetInvoice] = useState<any | null>(null);
  const [annulReason, setAnnulReason] = useState("");
  const [annulAuthUser, setAnnulAuthUser] = useState("");
  const [annulAuthPass, setAnnulAuthPass] = useState("");
  const [annullingInvoice, setAnnullingInvoice] = useState(false);

  // Verificación de Status de Impresora Fiscal
  const [isFiscalStatusModalOpen, setIsFiscalStatusModalOpen] = useState(false);
  const [checkingFiscalStatus, setCheckingFiscalStatus] = useState(false);
  const [fiscalStatusResult, setFiscalStatusResult] = useState<{
    online: boolean;
    statusLabel: string;
    message: string;
    brand: string;
    connection: string;
    port: string | null;
    baudRate: number;
    serial: string | null;
    rawStatus: string | null;
    checkedAt: string;
  } | null>(null);

  const handleCheckFiscalPrinterStatus = async () => {
    if (!token || !isFiscal) return;
    setIsFiscalStatusModalOpen(true);
    setCheckingFiscalStatus(true);
    try {
      const res = await fetch("/api/pos/fiscal-printers/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cashRegisterId: activeShift?.cashRegisterId || null,
          brand: activeShift?.fiscalPrinterBrand || "BIXOLON_HKA",
          connection: activeShift?.fiscalPrinterConnection || "SERIAL_COM",
          port: activeShift?.fiscalPrinterPort || null,
          baudRate: Number(activeShift?.fiscalPrinterBaudRate || 9600),
          bridgeUrl: activeShift?.fiscalPrinterBridgeUrl || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json?.data) {
        setFiscalStatusResult(json.data);
      } else {
        toast.error(json?.error?.message || "No se pudo consultar el status de la impresora fiscal");
      }
    } catch {
      toast.error("Error de red al consultar status de impresora fiscal");
    } finally {
      setCheckingFiscalStatus(false);
    }
  };

  const fetchPosInvoices = useCallback(async () => {
    if (!token) return;
    setLoadingPosInvoices(true);
    try {
      const params = new URLSearchParams();
      if (activeBranchId) params.append("branchId", activeBranchId);
      if (activeShift?.id) params.append("shiftId", activeShift.id);
      params.append("limit", "50");
      const res = await fetch(`/api/pos/invoices?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setPosInvoices(Array.isArray(json.data) ? json.data : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingPosInvoices(false);
    }
  }, [token, activeBranchId, activeShift?.id]);

  const handleReprintFiscal = async (inv: any) => {
    if (!token) return;
    setReprintingInvoiceId(inv.id);
    try {
      const res = await fetch(`/api/pos/invoices/${inv.id}/reprint-fiscal`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(json.data?.message || `Factura ${inv.invoiceNumber} reimpresa`);
        await fetchPosInvoices();
      } else {
        toast.error(json?.error?.message || "No se pudo reimprimir la factura fiscal");
        await fetchPosInvoices();
      }
    } catch {
      toast.error("Error de red al reimprimir factura fiscal");
    } finally {
      setReprintingInvoiceId(null);
    }
  };

  const handleConfirmAnnulUnprinted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annulTargetInvoice || !token) return;
    if (!annulReason.trim()) {
      toast.error("Debe indicar el motivo de anulación");
      return;
    }
    const canSelfAuth = isSupervisorOrAdminRole(user?.role);
    if (!canSelfAuth && (!annulAuthUser.trim() || !annulAuthPass)) {
      toast.error("Ingrese usuario y contraseña de un supervisor autorizado");
      return;
    }
    setAnnullingInvoice(true);
    try {
      const res = await fetch(
        `/api/pos/invoices/${annulTargetInvoice.id}/annul-unprinted`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            reason: annulReason.trim(),
            selfAuthorize: canSelfAuth && !annulAuthUser.trim(),
            usernameOrEmail: annulAuthUser.trim() || undefined,
            password: annulAuthPass || undefined,
          }),
        },
      );
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(
          `Factura ${annulTargetInvoice.invoiceNumber} anulada (Autorizó: ${json.data?.approvedBy || "Supervisor"})`,
        );
        setAnnulTargetInvoice(null);
        setAnnulReason("");
        setAnnulAuthUser("");
        setAnnulAuthPass("");
        await fetchPosInvoices();
        fetchProducts();
      } else {
        toast.error(json?.error?.message || "No se pudo anular la factura");
      }
    } catch {
      toast.error("Error de red al anular factura");
    } finally {
      setAnnullingInvoice(false);
    }
  };

  // Integración Restaurante -> POS (Importar Comandas Cerradas)
  const [isImportRestaurantModalOpen, setIsImportRestaurantModalOpen] =
    useState(false);
  const [importedRestaurantOrderId, setImportedRestaurantOrderId] = useState<
    string | null
  >(null);

  const handleImportRestaurantOrder = (restaurantOrder: any) => {
    if (
      !restaurantOrder ||
      !restaurantOrder.items ||
      restaurantOrder.items.length === 0
    ) {
      toast.error("La comanda seleccionada no contiene productos");
      return;
    }

    const newCartItems: CartItem[] = restaurantOrder.items.map((it: any) => {
      const matchedProd = products.find(
        (p) => p.id === it.product_id || p.sku === it.sku,
      );
      const taxRatePercent = matchedProd ? matchedProd.taxRatePercent : 16;
      const unitPrice = Number(it.unit_price_usd);
      const quantity = Number(it.quantity);
      const grossAmount = Number((unitPrice * quantity).toFixed(2));
      const discountPercent = 0;
      const discountAmount = 0;
      const subtotal = grossAmount;
      const taxAmount = Number(((subtotal * taxRatePercent) / 100).toFixed(2));
      const total = Number((subtotal + taxAmount).toFixed(2));

      const parsedAddons = Array.isArray(it.addons)
        ? it.addons
        : Array.isArray(it.addons_json)
          ? it.addons_json
          : typeof it.addons_json === "string"
            ? (() => {
                try {
                  const p = JSON.parse(it.addons_json);
                  return Array.isArray(p) ? p : [];
                } catch {
                  return [];
                }
              })()
            : [];

      return {
        productId: it.product_id || `rest-${it.id}`,
        sku: it.sku || "REST-ITEM",
        name: it.product_name,
        quantity,
        unitPrice,
        taxRatePercent,
        grossAmount,
        discountPercent,
        discountAmount,
        subtotal,
        taxAmount,
        total,
        addons: parsedAddons,
      };
    });

    const tipUsd = Number(restaurantOrder.tip_usd || 0);
    if (tipUsd > 0) {
      const tipCatalogProduct = products.find((p) => p.sku === "PROPINA");
      newCartItems.push({
        productId: tipCatalogProduct
          ? tipCatalogProduct.id
          : `rest-tip-${restaurantOrder.id}`,
        sku: "PROPINA",
        name: `Propina del Servicio (${restaurantOrder.table_name || "Mesa " + restaurantOrder.table_number})`,
        quantity: 1,
        unitPrice: tipUsd,
        taxRatePercent: 0,
        grossAmount: tipUsd,
        discountPercent: 0,
        discountAmount: 0,
        subtotal: tipUsd,
        taxAmount: 0,
        total: tipUsd,
      });
    }

    setCart(newCartItems);
    setImportedRestaurantOrderId(restaurantOrder.id);

    if (restaurantOrder.customer_id) {
      setSelectedCustomerId(restaurantOrder.customer_id);
      if (restaurantOrder.customer_name) {
        setCustomerName(restaurantOrder.customer_name);
      }
    }

    toast.success(
      `Comanda ${restaurantOrder.order_number} (${restaurantOrder.table_name || "Mesa"}) importada al carrito`,
    );
  };

  // Modal de captura / edición de referencia bancaria o lote
  const [quickRefPrompt, setQuickRefPrompt] = useState<{
    isOpen: boolean;
    method: string;
    methodName: string;
    amountUSD: number;
    amountVES: number;
    isVES: boolean;
    refValue: string;
    isEditingPaymentIndex?: number;
  }>({
    isOpen: false,
    method: "",
    methodName: "",
    amountUSD: 0,
    amountVES: 0,
    isVES: false,
    refValue: "",
  });

  // Manejo global de tecla Escape para cancelar o cerrar modales activos
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (quickRefPrompt.isOpen) {
          setQuickRefPrompt({
            isOpen: false,
            method: "",
            methodName: "",
            amountUSD: 0,
            amountVES: 0,
            isVES: false,
            refValue: "",
          });
        } else if (editingDiscountItem) {
          setEditingDiscountItem(null);
        } else if (qtyPromptState !== null) {
          setQtyPromptState(null);
          setQtyPromptError(null);
        } else if (isPresentationModalOpen) {
          setIsPresentationModalOpen(false);
          setSelectedProductForPresentation(null);
          setPresentationModalError(null);
        } else if (isOptionsDropdownOpen) {
          setIsOptionsDropdownOpen(false);
        } else if (showPrintPromptModal) {
          setShowPrintPromptModal(false);
        } else if (isNewCustomerModalOpen) {
          setIsNewCustomerModalOpen(false);
        } else if (isCartReviewModalOpen) {
          setIsCartReviewModalOpen(false);
        } else if (isInvoiceModalOpen) {
          setIsInvoiceModalOpen(false);
        } else if (isPaymentModalOpen) {
          setIsPaymentModalOpen(false);
        } else if (isCustomerSearchModalOpen) {
          setIsCustomerSearchModalOpen(false);
        } else if (isSupervisorModalOpen) {
          setIsSupervisorModalOpen(false);
          setPendingStockApproval(null);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    quickRefPrompt.isOpen,
    editingDiscountItem,
    isPresentationModalOpen,
    qtyPromptState,
    isOptionsDropdownOpen,
    showPrintPromptModal,
    isNewCustomerModalOpen,
    isCartReviewModalOpen,
    isInvoiceModalOpen,
    isPaymentModalOpen,
    isCustomerSearchModalOpen,
    isSupervisorModalOpen,
  ]);

  // Guard de Navegación con SweetAlert: advertir al usuario si intenta cambiar de página con productos en el carrito
  useEffect(() => {
    if (cart.length === 0) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
      return "";
    };

    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:"))
        return;
      if (anchor.target === "_blank") return;

      const currentPath = window.location.pathname;
      if (href !== currentPath && !href.startsWith(currentPath + "#")) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        showLeaveCartAlert().then((confirmed) => {
          if (confirmed) {
            setCart([]);
            if (href.startsWith("http://") || href.startsWith("https://")) {
              window.location.href = href;
            } else {
              navigate(href);
            }
          }
        });
      }
    };

    const handlePopState = () => {
      window.history.pushState(null, "", window.location.pathname);
      showLeaveCartAlert().then((confirmed) => {
        if (confirmed) {
          setCart([]);
          window.history.back();
        }
      });
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [cart.length, navigate]);

  // Determinar si la caja activa opera con impresora fiscal
  const isFiscal = useMemo(() => {
    if (!activeShift) return false;
    return activeShift.invoiceMode === "fiscal_printer";
  }, [activeShift]);

  useEffect(() => {
    checkCurrentShift();
    fetchBusinessRules();
    fetchProducts();
    fetchPaymentMethods();
    fetchCompanyInfo();
  }, [activeBranchId]);

  // Búsqueda debounced de clientes (300ms)
  useEffect(() => {
    if (!customerSearchQuery.trim()) {
      setCustomerSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingCustomer(true);
      try {
        const headers = token
          ? { Authorization: `Bearer ${token}` }
          : undefined;
        const res = await fetch(
          `/api/customers?search=${encodeURIComponent(customerSearchQuery.trim())}`,
          { headers },
        );
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.data)) {
            setCustomerSearchResults(json.data);
          }
        }
      } catch {
        setCustomerSearchResults([]);
      } finally {
        setIsSearchingCustomer(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [customerSearchQuery, token]);

  const fetchBusinessRules = async () => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch("/api/config/business-rules", { headers });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setBusinessRules({
            allowNegativeStock:
              json.data.allowNegativeStock !== undefined
                ? Boolean(json.data.allowNegativeStock)
                : true,
            requireApprovalNegativeStock:
              json.data.requireApprovalNegativeStock !== undefined
                ? Boolean(json.data.requireApprovalNegativeStock)
                : true,
            showRawMaterialsInPos:
              json.data.showRawMaterialsInPos !== undefined
                ? Boolean(json.data.showRawMaterialsInPos)
                : false,
          });
        }
      }
    } catch {
      // Usar defaults
    }
  };

  const fetchCompanyInfo = async () => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch("/api/config/company", { headers });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setCompanyInfo({
            tradeName: json.data.tradeName || json.data.trade_name,
            legalName: json.data.legalName || json.data.legal_name,
            rif: json.data.rif,
            fiscalAddress: json.data.fiscalAddress || json.data.fiscal_address,
            phone: json.data.phone,
          });
        }
      }
    } catch {
      // Fallback silencioso a defaults
    }
  };

  const checkCurrentShift = async () => {
    setLoadingShift(true);
    try {
      const branchParam = activeBranchId ? `?branchId=${activeBranchId}` : "";
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch(`/api/pos/shifts/current${branchParam}`, {
        headers,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setActiveShift(json.data);
          fetchProducts(json.data.warehouseId, json.data.cashRegisterId);
        } else {
          setActiveShift(null);
        }
      } else {
        setActiveShift(null);
      }
    } catch {
      setActiveShift(null);
    } finally {
      setLoadingShift(false);
    }
  };

  const fetchRegistersForShift = async () => {
    setLoadingRegisters(true);
    try {
      const branchParam = activeBranchId ? `?branchId=${activeBranchId}` : "";
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch(`/api/pos/registers${branchParam}`, { headers });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setAvailableRegisters(json.data);
          const firstAvailable = json.data.find((r: any) => !r.hasActiveShift);
          if (firstAvailable) {
            setOpenRegisterId(firstAvailable.id);
          }
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingRegisters(false);
    }
  };

  const handleOpenShiftSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!openRegisterId) {
      toast.error("Debe seleccionar una caja registradora");
      return;
    }
    const reg = availableRegisters.find((r) => r.id === openRegisterId);
    if (reg?.hasActiveShift) {
      toast.error(
        `La caja ${reg.code} ya tiene un turno abierto por ${reg.activeCashierName || "otro cajero"}`,
      );
      return;
    }

    setIsOpeningShift(true);
    try {
      const res = await fetch("/api/pos/shifts/open", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          cashRegisterId: openRegisterId,
          branchId:
            activeBranchId ||
            reg?.branchId ||
            "b1111111-1111-1111-1111-111111111111",
          initialCashUSD: Number(openInitialUSD) || 0,
          initialCashVES: Number(openInitialVES) || 0,
          notes: openNotes.trim() || null,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || json.message || "Error al abrir el turno",
        );
      }

      toast.success("Turno de caja abierto correctamente");
      setShowOpenShiftModal(false);
      await checkCurrentShift();
    } catch (err: any) {
      toast.error(err.message || "Error al abrir turno");
    } finally {
      setIsOpeningShift(false);
    }
  };

  const fetchProducts = async (
    warehouseIdOverride?: string,
    cashRegisterIdOverride?: string,
  ) => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const targetWh =
        warehouseIdOverride || activeShift?.warehouseId || activeWarehouseId;
      const targetCR = cashRegisterIdOverride || activeShift?.cashRegisterId;
      const params = new URLSearchParams();
      if (targetWh) {
        params.append("warehouseId", targetWh);
      } else {
        params.append("warehouseScope", "pos");
      }
      if (targetCR) {
        params.append("cashRegisterId", targetCR);
      }
      if (activeBranchId) {
        params.append("branchId", activeBranchId);
      }
      const res = await fetch(`/api/inventory/products?${params.toString()}`, {
        headers,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          const mapped: ProductItem[] = json.data.map((p: any) => {
            const rawTax = p.taxRate ?? p.tax_rate_percentage ?? p.tax_rate;
            const parsedTax =
              rawTax !== undefined && rawTax !== null
                ? parseFloat(rawTax)
                : 16.0;
            const price = parseFloat(
              p.basePrice ?? p.sale_price_usd ?? p.base_price ?? 0,
            );
            const stock = parseFloat(p.currentStock ?? p.stock ?? 0);

            return {
              id: p.id,
              sku: p.sku,
              name: p.name,
              departmentId: p.departmentId,
              description: p.description || null,
              priceUSD: isNaN(price) || price <= 0 ? 0 : price,
              taxRatePercent: isNaN(parsedTax) ? 16.0 : parsedTax,
              stock: isNaN(stock) ? 0 : stock,
              tracksInventory:
                p.tracksInventory !== false && p.tracks_inventory !== 0,
              barcode: p.barcode,
              unitOfMeasure: p.unitOfMeasure,
              productType: p.productType,
              addons: Array.isArray(p.addons) ? p.addons : [],
              presentations: Array.isArray(p.presentations)
                ? p.presentations.map((pr: any) => ({
                    id: pr.id,
                    name: pr.name,
                    sku: pr.sku,
                    barcode: pr.barcode,
                    multiplier: Number(pr.multiplier) || 1,
                    basePrice:
                      pr.basePrice !== null && pr.basePrice !== undefined
                        ? Number(pr.basePrice)
                        : null,
                    costPrice:
                      pr.costPrice !== null && pr.costPrice !== undefined
                        ? Number(pr.costPrice)
                        : null,
                    requiresAuthorization: Boolean(pr.requiresAuthorization),
                    isDefault: Boolean(pr.isDefault),
                  }))
                : [],
            };
          });
          setProducts(mapped);
        } else {
          setProducts([]);
        }
      } else {
        setProducts([]);
      }
    } catch {
      setProducts([]);
    }
  };

  const fetchPaymentMethods = async () => {
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
      const res = await fetch("/api/pos/payment-methods", { headers });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setAvailablePaymentMethods(json.data);
        } else {
          setAvailablePaymentMethods([]);
        }
      } else {
        setAvailablePaymentMethods([]);
      }
      const cshRes = await fetch("/api/pos/cashea/status", { headers });
      if (cshRes.ok) {
        const cshJson = await cshRes.json();
        if (cshJson.success && cshJson.data) {
          setCasheaStatus(cshJson.data);
        }
      }
    } catch {
      setAvailablePaymentMethods([]);
    }
  };

  const handleSelectCustomer = (c: any) => {
    const isBlocked = Boolean(
      c.isBlocked || c.is_blocked || c.status === "BLOCKED",
    );
    if (isBlocked) {
      toast.error(
        `El cliente "${c.name}" está BLOQUEADO. Motivo: ${c.blockReason || c.block_reason || "Consulte con administración"}. No puede ser seleccionado.`,
      );
      return;
    }
    setSelectedCustomerId(c.id);
    setCustomerDocType(c.docType || "V");
    setCustomerDocNumber(c.docNumber || "");
    setCustomerName(c.name || "");
    setCustomerAddress(c.address || "");
    setCustomerPhone(c.phone || "");
    setIsSpecialTaxpayer(Boolean(c.isSpecialTaxpayer));
    setCustomerSearchQuery("");
    setShowCustomerDropdown(false);
    setIsCustomerSearchModalOpen(false);
    toast.success(`Cliente seleccionado: ${c.name}`);
  };

  const handleResetToConsumerFinal = () => {
    setSelectedCustomerId(null);
    setCustomerDocType("V");
    setCustomerDocNumber("99999999");
    setCustomerName("CONSUMIDOR FINAL");
    setCustomerAddress("");
    setCustomerPhone("");
    setIsSpecialTaxpayer(false);
    setCustomerSearchQuery("");
    setShowCustomerDropdown(false);
    setIsCustomerSearchModalOpen(false);
    toast.info("Cliente restablecido a Consumidor Final");
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerDocNumber.trim()) {
      setNewCustomerError("El número de documento es requerido");
      return;
    }
    if (!newCustomerName.trim()) {
      setNewCustomerError("El nombre o razón social es requerido");
      return;
    }

    setIsCreatingCustomer(true);
    setNewCustomerError(null);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          docType: newCustomerDocType,
          docNumber: newCustomerDocNumber.trim(),
          name: newCustomerName.trim(),
          phone: newCustomerPhone.trim() || undefined,
          email: newCustomerEmail.trim() || undefined,
          address: newCustomerAddress.trim() || undefined,
          isSpecialTaxpayer: newCustomerIsSpecialTaxpayer,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ||
            json.message ||
            "Error al registrar el cliente",
        );
      }

      handleSelectCustomer(json.data);
      toast.success("Cliente registrado exitosamente");
      setIsNewCustomerModalOpen(false);
      setNewCustomerDocNumber("");
      setNewCustomerName("");
      setNewCustomerPhone("");
      setNewCustomerEmail("");
      setNewCustomerAddress("");
      setNewCustomerIsSpecialTaxpayer(false);
    } catch (err: any) {
      setNewCustomerError(err.message || "Error al registrar cliente");
    } finally {
      setIsCreatingCustomer(false);
    }
  };

  // Departamentos permitidos para la caja registradora activa
  const allowedDepartmentIds = useMemo<string[]>(() => {
    return Array.isArray(activeShift?.allowedDepartmentIds)
      ? activeShift.allowedDepartmentIds
      : [];
  }, [activeShift]);

  // Productos visibles en la caja (filtra materia prima según regla de negocio y departamentos permitidos)
  const visibleProducts = useMemo(() => {
    return products.filter((p) => {
      if (
        !businessRules.showRawMaterialsInPos &&
        p.productType === "raw_material"
      ) {
        return false;
      }
      if (allowedDepartmentIds.length > 0) {
        return Boolean(
          p.departmentId && allowedDepartmentIds.includes(p.departmentId),
        );
      }
      return true;
    });
  }, [products, allowedDepartmentIds, businessRules.showRawMaterialsInPos]);

  // Filtrado de productos (búsqueda por nombre, SKU principal, código de barras o SKUs/códigos de presentaciones)
  const filteredProducts = useMemo(() => {
    if (!searchTerm.trim()) return visibleProducts;
    const term = searchTerm.toLowerCase();
    return visibleProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.sku.toLowerCase().includes(term) ||
        (p.barcode && p.barcode.toLowerCase().includes(term)) ||
        (p.presentations &&
          p.presentations.some(
            (pr) =>
              (pr.sku && pr.sku.toLowerCase().includes(term)) ||
              (pr.barcode && pr.barcode.toLowerCase().includes(term)) ||
              (pr.name && pr.name.toLowerCase().includes(term)),
          )),
    );
  }, [visibleProducts, searchTerm]);

  // Escaneo o ingreso de SKU / Código de barras (Reconocimiento de presentaciones)
  const handleBarcodeOrSkuScan = (query: string) => {
    const term = query.trim();
    if (!term) return;

    // 1. Prioridad: Verificar si coincide exactamente con el SKU o Código de Barras de una Presentación
    for (const p of visibleProducts) {
      if (p.presentations && p.presentations.length > 0) {
        const matchedPres = p.presentations.find(
          (pr) =>
            (pr.barcode &&
              pr.barcode.trim().toLowerCase() === term.toLowerCase()) ||
            (pr.sku && pr.sku.trim().toLowerCase() === term.toLowerCase()),
        );
        if (matchedPres) {
          addPresentationToCart(p, matchedPres);
          setSearchTerm("");
          return;
        }
      }
    }

    // 2. Verificar si coincide exactamente con el SKU o Código de Barras de un Producto Base
    const exactProduct = visibleProducts.find(
      (p) =>
        (p.barcode && p.barcode.trim().toLowerCase() === term.toLowerCase()) ||
        p.sku.trim().toLowerCase() === term.toLowerCase(),
    );
    if (exactProduct) {
      addPresentationToCart(exactProduct, null);
      setSearchTerm("");
      return;
    }

    // 3. Fallback: Si la búsqueda filtrada arrojó resultados, añadir el primero
    if (filteredProducts.length > 0) {
      const topProduct = filteredProducts[0];
      const matchedPresInTop = topProduct.presentations?.find(
        (pr) =>
          (pr.barcode &&
            pr.barcode.trim().toLowerCase() === term.toLowerCase()) ||
          (pr.sku && pr.sku.trim().toLowerCase() === term.toLowerCase()),
      );
      if (matchedPresInTop) {
        addPresentationToCart(topProduct, matchedPresInTop);
      } else {
        addPresentationToCart(topProduct, null);
      }
      setSearchTerm("");
      return;
    }

    toast.error(
      `No se encontró ningún producto o presentación con el código "${term}"`,
    );
  };

  const [addonsModalProduct, setAddonsModalProduct] =
    useState<ProductItem | null>(null);
  const [pendingAddonsQty, setPendingAddonsQty] = useState<number>(1);
  const [pendingAddonsPres, setPendingAddonsPres] =
    useState<ProductPresentationPOS | null>(null);

  // Aplica la modificación al carrito registrando el estado de autorización si aplica
  const applyCartItem = (
    product: ProductItem,
    newQuantity: number,
    presentation?: ProductPresentationPOS | null,
    isAuthorized = false,
    authorizedBy?: string,
    isPresAuthorized = false,
    discountPercentOverride?: number,
    selectedAddons?: SelectedAddonItem[],
  ) => {
    const presId = presentation?.id || null;
    const multiplier = presentation?.multiplier || 1;
    const presName = presentation?.name || null;
    const presSku = presentation?.sku || product.sku;
    const addonsList = selectedAddons || [];
    const addonsUnitCost = addonsList.reduce(
      (sum, a) => sum + Number(a.priceUsd || 0) * Number(a.quantity || 1),
      0,
    );
    const basePresPrice =
      presentation?.basePrice !== null && presentation?.basePrice !== undefined
        ? presentation.basePrice
        : Number((product.priceUSD * multiplier).toFixed(4));
    const presPrice = Number((basePresPrice + addonsUnitCost).toFixed(4));
    const displayName = presName
      ? `${product.name} (${presName})`
      : product.name;
    const requiresAuth = Boolean(presentation?.requiresAuthorization);

    setCart((prev) => {
      const existing = prev.find(
        (item) =>
          item.productId === product.id &&
          (item.presentationId || null) === presId,
      );
      if (newQuantity <= 0) {
        return prev.filter(
          (item) =>
            !(
              item.productId === product.id &&
              (item.presentationId || null) === presId
            ),
        );
      }

      const discPercent =
        discountPercentOverride !== undefined
          ? discountPercentOverride
          : existing?.discountPercent || 0;

      const grossAmount = Number((newQuantity * presPrice).toFixed(2));
      const discountAmount = Number(
        ((grossAmount * discPercent) / 100).toFixed(2),
      );
      const subtotal = Number((grossAmount - discountAmount).toFixed(2));
      const taxAmount = Number(
        ((subtotal * product.taxRatePercent) / 100).toFixed(2),
      );
      const total = Number((subtotal + taxAmount).toFixed(2));

      if (existing) {
        return prev.map((item) =>
          item.productId === product.id &&
          (item.presentationId || null) === presId
            ? {
                ...item,
                quantity: newQuantity,
                unitPrice: presPrice,
                grossAmount,
                discountPercent: discPercent,
                discountAmount,
                subtotal,
                taxAmount,
                total,
                isNegativeStockAuthorized:
                  isAuthorized || item.isNegativeStockAuthorized,
                isPresentationAuthorized:
                  isPresAuthorized || item.isPresentationAuthorized,
                requiresAuthorization:
                  requiresAuth || item.requiresAuthorization,
                supervisorApprovedBy: authorizedBy || item.supervisorApprovedBy,
              }
            : item,
        );
      }

      return [
        ...prev,
        {
          productId: product.id,
          sku: presSku,
          name: displayName,
          quantity: newQuantity,
          unitPrice: presPrice,
          taxRatePercent: product.taxRatePercent,
          grossAmount,
          discountPercent: discPercent,
          discountAmount,
          subtotal,
          taxAmount,
          total,
          isNegativeStockAuthorized: isAuthorized,
          isPresentationAuthorized: isPresAuthorized,
          requiresAuthorization: requiresAuth,
          supervisorApprovedBy: authorizedBy,
          presentationId: presId,
          presentationName: presName,
          multiplier,
          addons: addonsList,
        },
      ];
    });
  };

  // Añadir presentación o producto base al carrito con validación rigurosa de stock disponible y autorizaciones
  const addPresentationToCart = (
    product: ProductItem,
    presentation?: ProductPresentationPOS | null,
    qtyToAdd = 1,
  ) => {
    const validQtyToAdd = qtyToAdd > 0 ? Number(qtyToAdd.toFixed(3)) : 1;
    const presId = presentation?.id || null;
    const multiplier = presentation?.multiplier || 1;
    const presName = presentation?.name || null;
    const displayName = presName
      ? `${product.name} (${presName})`
      : product.name;

    const existing = cart.find(
      (item) =>
        item.productId === product.id &&
        (item.presentationId || null) === presId,
    );
    const currentQty = existing ? existing.quantity : 0;
    const targetQty = Number((currentQty + validQtyToAdd).toFixed(3));

    // Validar si la presentación requiere autorización de supervisor para ser vendida
    const isAlreadyPresAuthorized = Boolean(existing?.isPresentationAuthorized);
    if (presentation?.requiresAuthorization && !isAlreadyPresAuthorized) {
      const isCurrentUserAdmin = canAuthorizeOperations(
        user?.role,
        user?.permissions,
      );
      if (!isCurrentUserAdmin) {
        setPendingStockApproval({
          productId: product.id,
          productName: displayName,
          sku: presentation?.sku || product.sku,
          availableStock: product.stock ?? 0,
          targetQty,
          deficit: 0,
          action: "PRESENTATION_AUTH",
          presentationId: presId,
          presentationName: presName,
          multiplier,
          unitPrice:
            presentation?.basePrice !== null &&
            presentation?.basePrice !== undefined
              ? presentation.basePrice
              : Number((product.priceUSD * multiplier).toFixed(4)),
        });
        setSupervisorAuthError(null);
        setSupervisorUsername("");
        setSupervisorPassword("");
        setSupervisorNotes("");
        setIsSupervisorModalOpen(true);
        toast.warning(
          `La presentación "${presName}" requiere autorización de supervisor para ser vendida.`,
        );
        return;
      }
    }

    // Calcular cuántas unidades base del producto ya están en el carrito por otros renglones
    const otherCommittedUnits = cart
      .filter(
        (i) =>
          i.productId === product.id && (i.presentationId || null) !== presId,
      )
      .reduce((sum, i) => sum + i.quantity * (i.multiplier || 1), 0);

    const totalBaseUnitsRequested =
      otherCommittedUnits + targetQty * multiplier;
    const availableStock = product.stock ?? 0;
    const tracksInventory =
      product.tracksInventory !== false && product.productType !== "kit";

    // Validar si el producto no tiene existencia suficiente en almacén (solo si maneja inventario)
    if (tracksInventory && totalBaseUnitsRequested > availableStock) {
      if (!businessRules.allowNegativeStock) {
        toast.error(
          `Existencia insuficiente para "${displayName}" en almacén (Disponible: ${availableStock} unidades base, Requerido total: ${totalBaseUnitsRequested}). Las reglas de negocio no permiten ventas con existencia en negativo.`,
        );
        return;
      }

      if (businessRules.requireApprovalNegativeStock) {
        setPendingStockApproval({
          productId: product.id,
          productName: displayName,
          sku: presentation?.sku || product.sku,
          availableStock,
          targetQty,
          deficit: totalBaseUnitsRequested - availableStock,
          action: existing ? "UPDATE" : "ADD",
          presentationId: presId,
          presentationName: presName,
          multiplier,
          unitPrice:
            presentation?.basePrice !== null &&
            presentation?.basePrice !== undefined
              ? presentation.basePrice
              : Number((product.priceUSD * multiplier).toFixed(4)),
        });
        setSupervisorAuthError(null);
        setSupervisorUsername("");
        setSupervisorPassword("");
        setSupervisorNotes("");
        setIsSupervisorModalOpen(true);
        toast.warning(
          `"${displayName}" excede la existencia disponible en almacén (${availableStock} unidades base). Se requiere autorización de supervisor para continuar.`,
        );
        return;
      }

      toast.warning(
        `Atención: "${displayName}" excede la existencia disponible (${availableStock} unidades base). Se registrará con existencia en negativo.`,
      );
    }

    const autoPresAuth = Boolean(
      presentation?.requiresAuthorization &&
      canAuthorizeOperations(user?.role, user?.permissions),
    );
    applyCartItem(
      product,
      targetQty,
      presentation,
      false,
      autoPresAuth ? user?.fullName || user?.role || "Supervisor" : undefined,
      autoPresAuth,
    );
  };

  // Wrapper para añadir producto base
  const addToCart = (product: ProductItem) => {
    addPresentationToCart(product, null, 1);
  };

  // Manejador centralizado para seleccionar un producto desde el catálogo
  const handleSelectProduct = (product: ProductItem) => {
    const presList = product.presentations || [];
    const singlePres = presList.length === 1 ? presList[0] : null;
    const needsPresModal =
      presList.length > 1 ||
      (singlePres !== null &&
        Boolean(singlePres.requiresAuthorization) &&
        !canAuthorizeOperations(user?.role, user?.permissions));

    if (needsPresModal) {
      // Tiene varias presentaciones registradas (o requiere autorización): desplegar modal para seleccionar
      setSelectedProductForPresentation(product);
      const defaultPres = presList.find((pr) => pr.isDefault);
      setSelectedPresentationId(defaultPres ? defaultPres.id : presList[0].id);
      setPresentationQty(1);
      setPresentationModalError(null);
      setIsPresentationModalOpen(true);
    } else if (isFractionalProductOrPresentation(product, singlePres)) {
      // Unidad fraccionaria / pesable (ej. Kg, Gr, L): solicitar peso o cantidad antes de agregar
      setQtyPromptState({ product, presentation: singlePres });
      setQtyPromptInput("1");
      setQtyPromptError(null);
    } else if (product.addons && product.addons.length > 0) {
      setPendingAddonsPres(singlePres);
      setPendingAddonsQty(1);
      setAddonsModalProduct(product);
    } else if (singlePres) {
      // Única presentación: agregar directamente sin preguntar
      addPresentationToCart(product, singlePres, 1);
    } else {
      // Producto sin presentaciones ni adicionales: agregar directamente
      addToCart(product);
    }
  };

  // Confirmar y agregar la presentación seleccionada desde la ventana modal
  const handleConfirmAddPresentation = () => {
    if (!selectedProductForPresentation) return;

    if (!selectedPresentationId) {
      setPresentationModalError(
        "Debe seleccionar una presentación para agregar al carrito.",
      );
      return;
    }

    const qty = Number(presentationQty);
    if (isNaN(qty) || qty <= 0) {
      setPresentationModalError("La cantidad debe ser mayor a 0.");
      return;
    }

    const pres = selectedProductForPresentation.presentations?.find(
      (p) => p.id === selectedPresentationId,
    );
    if (!pres) {
      setPresentationModalError("La presentación seleccionada no es válida.");
      return;
    }

    // Pedir autorización solo si la presentación requiere autorización
    if (pres.requiresAuthorization) {
      const isAuthorizedUser = canAuthorizeOperations(
        user?.role,
        user?.permissions,
      );
      if (!isAuthorizedUser) {
        setPresentationModalError(
          `La presentación "${pres.name}" requiere autorización de un usuario supervisor o administrador. Su usuario no posee permisos para autorizarla.`,
        );
        return;
      }
    }

    setPresentationModalError(null);
    if (
      selectedProductForPresentation.addons &&
      selectedProductForPresentation.addons.length > 0
    ) {
      setPendingAddonsPres(pres);
      setPendingAddonsQty(qty);
      setAddonsModalProduct(selectedProductForPresentation);
    } else {
      addPresentationToCart(selectedProductForPresentation, pres, qty);
    }
    setIsPresentationModalOpen(false);
    setSelectedProductForPresentation(null);
  };

  // Abrir modal de supervisor directamente desde el error del modal de presentación
  const handleRequestSupervisorForPresentation = () => {
    if (!selectedProductForPresentation || !selectedPresentationId) return;
    const pres = selectedProductForPresentation.presentations?.find(
      (p) => p.id === selectedPresentationId,
    );
    if (!pres) return;

    const qty = Math.max(1, Number(presentationQty) || 1);
    const presPrice =
      pres.basePrice !== null && pres.basePrice !== undefined
        ? pres.basePrice
        : Number(
            (
              selectedProductForPresentation.priceUSD * (pres.multiplier || 1)
            ).toFixed(4),
          );
    const displayName = `${selectedProductForPresentation.name} (${pres.name})`;

    setPendingStockApproval({
      productId: selectedProductForPresentation.id,
      productName: displayName,
      sku: pres.sku || selectedProductForPresentation.sku,
      availableStock: selectedProductForPresentation.stock ?? 0,
      targetQty: qty,
      deficit: 0,
      action: "PRESENTATION_AUTH",
      presentationId: pres.id,
      presentationName: pres.name,
      multiplier: pres.multiplier,
      unitPrice: presPrice,
    });
    setSupervisorAuthError(null);
    setSupervisorUsername("");
    setSupervisorPassword("");
    setSupervisorNotes("");
    setIsPresentationModalOpen(false);
    setIsSupervisorModalOpen(true);
  };

  // Aplicar descuento por porcentaje a un ítem del carrito
  const handleApplyItemDiscount = (
    productId: string,
    presentationId: string | null,
    percent: number,
  ) => {
    const validPercent = Math.max(
      0,
      Math.min(100, isNaN(percent) ? 0 : percent),
    );
    setCart((prev) =>
      prev.map((item) => {
        if (
          item.productId === productId &&
          (item.presentationId || null) === (presentationId || null)
        ) {
          const grossAmount = Number(
            (item.quantity * item.unitPrice).toFixed(2),
          );
          const discountAmount = Number(
            ((grossAmount * validPercent) / 100).toFixed(2),
          );
          const subtotal = Number((grossAmount - discountAmount).toFixed(2));
          const taxAmount = Number(
            ((subtotal * item.taxRatePercent) / 100).toFixed(2),
          );
          const total = Number((subtotal + taxAmount).toFixed(2));
          return {
            ...item,
            discountPercent: validPercent,
            discountAmount,
            grossAmount,
            subtotal,
            taxAmount,
            total,
          };
        }
        return item;
      }),
    );
    setEditingDiscountItem(null);
    toast.success(`Descuento de ${validPercent}% aplicado al producto.`);
  };

  const updateCartQty = (
    productId: string,
    presentationId: string | null | undefined,
    delta: number,
  ) => {
    const targetPresId = presentationId || null;
    const existing = cart.find(
      (item) =>
        item.productId === productId &&
        (item.presentationId || null) === targetPresId,
    );
    if (!existing) return;

    const targetQty = existing.quantity + delta;
    if (targetQty <= 0) {
      removeFromCart(productId, targetPresId);
      return;
    }

    const product = products.find((p) => p.id === productId);
    const availableStock = product?.stock ?? 0;
    const multiplier = existing.multiplier || 1;

    // Unidades base comprometidas por otros renglones del mismo producto
    const otherCommittedUnits = cart
      .filter(
        (i) =>
          i.productId === productId &&
          (i.presentationId || null) !== targetPresId,
      )
      .reduce((sum, i) => sum + i.quantity * (i.multiplier || 1), 0);

    const totalBaseUnitsRequested =
      otherCommittedUnits + targetQty * multiplier;
    const tracksInventory = product ? product.tracksInventory !== false : true;

    // Solo se valida stock si se está aumentando la cantidad y el producto controla existencias
    if (
      tracksInventory &&
      delta > 0 &&
      totalBaseUnitsRequested > availableStock
    ) {
      if (!businessRules.allowNegativeStock) {
        toast.error(
          `Existencia insuficiente para "${existing.name}" en almacén (Disponible: ${availableStock} unidades base, Solicitado total: ${totalBaseUnitsRequested}). Las reglas de negocio no permiten ventas con existencia en negativo.`,
        );
        return;
      }

      if (businessRules.requireApprovalNegativeStock) {
        setPendingStockApproval({
          productId: existing.productId,
          productName: existing.name,
          sku: existing.sku,
          availableStock,
          targetQty,
          deficit: totalBaseUnitsRequested - availableStock,
          action: "UPDATE",
          presentationId: targetPresId,
          presentationName: existing.presentationName,
          multiplier,
          unitPrice: existing.unitPrice,
        });
        setSupervisorAuthError(null);
        setSupervisorUsername("");
        setSupervisorPassword("");
        setSupervisorNotes("");
        setIsSupervisorModalOpen(true);
        toast.warning(
          `Modificación a cantidad ${targetQty} de "${existing.name}" dejará existencia en negativo (${availableStock - totalBaseUnitsRequested} unidades). Se requiere autorización de supervisor.`,
        );
        return;
      }

      toast.warning(
        `Atención: Cantidad solicitada (${targetQty}) para "${existing.name}" excede la existencia disponible (${availableStock} unidades).`,
      );
    }

    if (product) {
      const presObj =
        product.presentations?.find((pr) => pr.id === targetPresId) || null;
      applyCartItem(product, targetQty, presObj);
    } else {
      setCart((prev) =>
        prev.map((item) => {
          if (
            item.productId === productId &&
            (item.presentationId || null) === targetPresId
          ) {
            const grossAmount = Number((targetQty * item.unitPrice).toFixed(2));
            const discountAmount = Number(
              ((grossAmount * (item.discountPercent || 0)) / 100).toFixed(2),
            );
            const subtotal = Number((grossAmount - discountAmount).toFixed(2));
            const taxAmount = Number(
              ((subtotal * item.taxRatePercent) / 100).toFixed(2),
            );
            const total = Number((subtotal + taxAmount).toFixed(2));
            return {
              ...item,
              quantity: targetQty,
              grossAmount,
              discountAmount,
              subtotal,
              taxAmount,
              total,
            };
          }
          return item;
        }),
      );
    }
  };

  // Confirmar autorización de supervisor para stock negativo o presentaciones restringidas
  const handleConfirmSupervisorApproval = async (selfAuth = false) => {
    if (!pendingStockApproval) return;
    if (!selfAuth && (!supervisorUsername.trim() || !supervisorPassword)) {
      setSupervisorAuthError(
        "Ingrese usuario o correo y contraseña del supervisor",
      );
      return;
    }

    if (!selfAuth && !canAuthorizeOperations(user?.role, user?.permissions)) {
      const inputUser = supervisorUsername.trim().toLowerCase();
      const currentEmail = (user?.email || "").toLowerCase();
      const currentUsername = (user?.username || "").toLowerCase();
      if (
        (currentEmail && inputUser === currentEmail) ||
        (currentUsername && inputUser === currentUsername)
      ) {
        setSupervisorAuthError(
          "Su usuario actual no posee nivel de administrador o supervisor. Las autorizaciones deben ser emitidas por un usuario administrador o con nivel para autorizar.",
        );
        return;
      }
    }

    setIsAuthorizingSupervisor(true);
    setSupervisorAuthError(null);

    const isPresAuth = pendingStockApproval.action === "PRESENTATION_AUTH";

    try {
      const res = await fetch("/api/pos/authorize-supervisor", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          selfAuthorize: selfAuth,
          usernameOrEmail: selfAuth ? undefined : supervisorUsername.trim(),
          password: selfAuth ? undefined : supervisorPassword,
          reason:
            supervisorNotes.trim() ||
            (isPresAuth
              ? `Autorización de venta para presentación restringida: ${pendingStockApproval.productName}`
              : `Autorización de stock negativo para ${pendingStockApproval.productName}`),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Autorización de supervisor rechazada",
        );
      }

      const approverName = json.data?.approvedByUserName || "Supervisor";
      const product = products.find(
        (p) => p.id === pendingStockApproval.productId,
      ) || {
        id: pendingStockApproval.productId,
        sku: pendingStockApproval.sku,
        name: pendingStockApproval.productName,
        priceUSD:
          cart.find((i) => i.productId === pendingStockApproval.productId)
            ?.unitPrice || 0,
        taxRatePercent:
          cart.find((i) => i.productId === pendingStockApproval.productId)
            ?.taxRatePercent || 16,
        stock: pendingStockApproval.availableStock,
      };

      const presObj = pendingStockApproval.presentationId
        ? product.presentations?.find(
            (pr) => pr.id === pendingStockApproval.presentationId,
          ) || {
            id: pendingStockApproval.presentationId,
            name: pendingStockApproval.presentationName || "",
            multiplier: pendingStockApproval.multiplier || 1,
            basePrice: pendingStockApproval.unitPrice || 0,
            requiresAuthorization: isPresAuth,
          }
        : null;

      applyCartItem(
        product,
        pendingStockApproval.targetQty,
        presObj,
        !isPresAuth, // isNegativeStockAuthorized
        approverName,
        isPresAuth, // isPresentationAuthorized
      );

      toast.success(
        isPresAuth
          ? `Venta de presentación autorizada por ${approverName} para "${pendingStockApproval.productName}"`
          : `Venta con existencia en negativo aprobada por ${approverName} para "${pendingStockApproval.productName}"`,
      );
      setIsSupervisorModalOpen(false);
      setPendingStockApproval(null);
    } catch (err: any) {
      setSupervisorAuthError(err.message || "Error al autorizar operación");
    } finally {
      setIsAuthorizingSupervisor(false);
    }
  };

  const removeFromCart = (
    productId: string,
    presentationId?: string | null,
  ) => {
    const targetPresId = presentationId || null;
    setCart((prev) =>
      prev.filter(
        (item) =>
          !(
            item.productId === productId &&
            (item.presentationId || null) === targetPresId
          ),
      ),
    );
  };

  // Cálculos de Totales
  const baseExempt = Number(
    cart
      .filter((i) => i.taxRatePercent === 0)
      .reduce((sum, i) => sum + i.subtotal, 0)
      .toFixed(2),
  );
  const baseTaxable = Number(
    cart
      .filter((i) => i.taxRatePercent > 0)
      .reduce((sum, i) => sum + i.subtotal, 0)
      .toFixed(2),
  );
  const taxAmount = Number(
    cart.reduce((sum, i) => sum + i.taxAmount, 0).toFixed(2),
  );
  const discountTotalAmount = Number(
    cart.reduce((sum, i) => sum + (i.discountAmount || 0), 0).toFixed(2),
  );
  const subtotalBeforeIGTF = Number(
    (baseExempt + baseTaxable + taxAmount).toFixed(2),
  );

  // IGTF calculado de los pagos registrados
  const totalIGTFUSD = Number(
    payments.reduce((sum, p) => sum + p.igtfAmountUSD, 0).toFixed(2),
  );
  const parsedDeliveryFeeUSD =
    fulfillmentType === "DELIVERY" && deliveryFeeMode !== "NONE"
      ? Math.max(0, Number(parseFormattedNumber(deliveryFeeUsdInput).toFixed(2)))
      : 0;
  const includedDeliveryFeeUSD =
    fulfillmentType === "DELIVERY" && deliveryFeeMode === "INCLUDED_IN_INVOICE"
      ? parsedDeliveryFeeUSD
      : 0;
  const finalTotalUSD = Number(
    (subtotalBeforeIGTF + totalIGTFUSD + includedDeliveryFeeUSD).toFixed(2),
  );
  const finalTotalVES = Number((finalTotalUSD * exchangeRateBCV).toFixed(2));

  // Total pagado acumulado
  const totalPaidUSD = Number(
    payments.reduce((sum, p) => sum + p.amountUSD, 0).toFixed(2),
  );
  // El saldo restante debe ser contra el Total Final exigible (incluyendo IGTF)
  const remainingUSD = Math.max(
    0,
    Number((finalTotalUSD - totalPaidUSD).toFixed(2)),
  );
  const remainingVES = Number((remainingUSD * exchangeRateBCV).toFixed(2));

  // Verificar si un medio de pago requiere número de referencia bancaria o lote
  const isMethodRequiringReference = (methodCode: string): boolean => {
    const conf = availablePaymentMethods.find((m) => m.code === methodCode);
    if (conf) {
      return Boolean(conf.requiresReference);
    }
    return [
      "PAGO_MOVIL",
      "DEBIT_CARD",
      "CREDIT_CARD",
      "TRANSFER",
      "ZELLE",
    ].includes(methodCode);
  };

  const getMethodName = (methodCode: string): string => {
    const conf = availablePaymentMethods.find((m) => m.code === methodCode);
    if (conf?.name) return conf.name;
    switch (methodCode) {
      case "DEBIT_CARD":
        return "Punto Débito";
      case "CREDIT_CARD":
        return "Punto Crédito";
      case "PAGO_MOVIL":
        return "Pago Móvil";
      case "CASH_USD":
        return "Efectivo $";
      case "CASH_VES":
        return "Efectivo Bs";
      case "TRANSFER":
        return "Transferencia Bancaria";
      case "ZELLE":
        return "Zelle";
      default:
        return methodCode;
    }
  };

  // Cobro rápido con verificación automática de referencia bancaria
  const handleQuickPay = (
    method: string,
    amount: number,
    isAmountInVES = false,
  ) => {
    if (amount <= 0.005) return;
    setCurrentMethod(method);

    const requiresRef = isMethodRequiringReference(method);
    const currentRef = paymentRefInput.trim();

    // Si requiere referencia y no se ha especificado, abrir modal prompt de captura
    if (requiresRef && !currentRef) {
      const amtUSD = isAmountInVES
        ? Number((amount / exchangeRateBCV).toFixed(2))
        : amount;
      const amtVES = Number((amtUSD * exchangeRateBCV).toFixed(2));
      setQuickRefPrompt({
        isOpen: true,
        method,
        methodName: getMethodName(method),
        amountUSD: amtUSD,
        amountVES: amtVES,
        isVES: isAmountInVES,
        refValue: "",
      });
      return;
    }

    // Agregar directamente el pago con la referencia ya indicada o sin referencia si no la requiere
    handleAddPayment(method, amount, isAmountInVES, currentRef || undefined);
  };

  // Confirmar la referencia bancaria del modal prompt
  const handleConfirmQuickRef = () => {
    const trimmed = quickRefPrompt.refValue.trim();
    if (!trimmed) {
      toast.error("Por favor ingrese el número de referencia para continuar");
      return;
    }

    if (quickRefPrompt.isEditingPaymentIndex !== undefined) {
      const idx = quickRefPrompt.isEditingPaymentIndex;
      setPayments((prev) =>
        prev.map((p, i) =>
          i === idx ? { ...p, referenceNumber: trimmed } : p,
        ),
      );
      toast.success("Referencia bancaria actualizada");
    } else {
      handleAddPayment(
        quickRefPrompt.method,
        quickRefPrompt.isVES
          ? quickRefPrompt.amountVES
          : quickRefPrompt.amountUSD,
        quickRefPrompt.isVES,
        trimmed,
      );
    }

    setQuickRefPrompt({
      isOpen: false,
      method: "",
      methodName: "",
      amountUSD: 0,
      amountVES: 0,
      isVES: false,
      refValue: "",
    });
  };

  // Agregar forma de pago
  const handleAddPayment = (
    method: string,
    amount: number,
    isAmountInVES = false,
    ref?: string,
  ) => {
    let amountUSD = amount;
    if (isAmountInVES) {
      amountUSD = Number((amount / exchangeRateBCV).toFixed(2));
    }
    if (amountUSD <= 0) return;

    const requiresRef = isMethodRequiringReference(method);
    const trimmedRef = ref?.trim();
    if (requiresRef && !trimmedRef) {
      const amtVES = Number((amountUSD * exchangeRateBCV).toFixed(2));
      setQuickRefPrompt({
        isOpen: true,
        method,
        methodName: getMethodName(method),
        amountUSD,
        amountVES: amtVES,
        isVES: isAmountInVES,
        refValue: "",
      });
      return;
    }

    // Si ya se cubrió el valor de la mercancía (subtotal previo a IGTF), los pagos subsiguientes
    // corresponden a la liquidación del IGTF. Por principio de no doble tributación (COT Art. 3),
    // no se aplica IGTF sobre el pago del propio impuesto IGTF.
    const isPayingOnlyIGTF =
      totalPaidUSD >= subtotalBeforeIGTF && totalIGTFUSD > 0;
    const methodConfig = availablePaymentMethods.find((m) => m.code === method);
    const appliesIGTF =
      !isPayingOnlyIGTF &&
      (methodConfig
        ? methodConfig.appliesIGTF
        : method === "CASH_USD" || method === "ZELLE");
    const igtfAmountUSD = appliesIGTF
      ? Number((amountUSD * 0.03).toFixed(2))
      : 0;
    const amountVES = Number((amountUSD * exchangeRateBCV).toFixed(2));
    const igtfAmountVES = Number((igtfAmountUSD * exchangeRateBCV).toFixed(2));

    const newPayment: PaymentEntry = {
      method,
      methodName: methodConfig?.name || getMethodName(method),
      amountUSD,
      amountVES,
      exchangeRate: exchangeRateBCV,
      referenceNumber: trimmedRef || (null as any),
      appliesIGTF,
      igtfAmountUSD,
      igtfAmountVES,
    };

    setPayments((prev) => [...prev, newPayment]);
    setPaymentAmountInput("");
    setPaymentRefInput("");
  };

  const removePayment = (index: number) => {
    setPayments((prev) => prev.filter((_, idx) => idx !== index));
  };

  // Procesar Venta Fiscal
  const handleProcessSale = async () => {
    if (cart.length === 0) {
      toast.error("El carrito de compras está vacío");
      return;
    }
    if (remainingUSD > 0.01) {
      toast.error(
        `Falta pagar ${formatMoneyUSD(remainingUSD)} para completar el total`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        branchId: activeBranchId || "b1111111-1111-1111-1111-111111111111",
        warehouseId:
          activeShift?.warehouseId ||
          activeWarehouseId ||
          "w1111111-1111-1111-1111-111111111111",
        customerId: selectedCustomerId || undefined,
        customerDocType,
        customerDocNumber: customerDocNumber.trim(),
        customerName: customerName.trim(),
        customerAddress: customerAddress.trim() || "Caracas, Venezuela",
        invoiceMode: isFiscal ? "fiscal_printer" : "normal_printer",
        currency: "USD",
        exchangeRate: exchangeRateBCV,
        items: cart.map((item) => {
          const prod = products.find((p) => p.id === item.productId);
          return {
            productId: item.productId,
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            unitOfMeasure: prod?.unitOfMeasure || null,
            addons: item.addons || [],
            discountPercent: item.discountPercent || 0,
            taxRatePercent: item.taxRatePercent,
            subtotal: item.subtotal,
            taxAmount: item.taxAmount,
            total: item.total,
            presentationId: item.presentationId || null,
            multiplier: item.multiplier || 1,
            isNegativeStockAuthorized: Boolean(item.isNegativeStockAuthorized),
            isPresentationAuthorized: Boolean(item.isPresentationAuthorized),
            supervisorApprovedBy: item.supervisorApprovedBy || null,
          };
        }),
        payments: payments.map((p) => ({
          method: p.method,
          amountVES: p.amountVES,
          amountUSD: p.amountUSD,
          exchangeRate: p.exchangeRate,
          referenceNumber: p.referenceNumber || null,
          appliesIGTF: p.appliesIGTF,
          igtfAmountVES: p.igtfAmountVES,
          igtfAmountUSD: p.igtfAmountUSD,
        })),
        baseExemptAmount: baseExempt,
        baseTaxableAmount: baseTaxable,
        taxAmount,
        igtfTotalAmount: totalIGTFUSD,
        discountTotalAmount,
        finalTotalAmount: finalTotalUSD,
        fulfillmentType,
        deliveryAddress:
          fulfillmentType === "DELIVERY"
            ? deliveryAddress.trim() || customerAddress || null
            : null,
        deliveryPhone:
          fulfillmentType !== "IN_STORE" ? deliveryPhone.trim() || null : null,
        deliveryDriverName:
          fulfillmentType === "DELIVERY"
            ? deliveryDriverName.trim() || null
            : null,
        deliveryNotes:
          fulfillmentType !== "IN_STORE" ? deliveryNotes.trim() || null : null,
        deliveryFeeMode:
          fulfillmentType === "DELIVERY" ? deliveryFeeMode : "NONE",
        deliveryFeeUsd:
          fulfillmentType === "DELIVERY" ? parsedDeliveryFeeUSD : 0,
        restaurantOrderId: importedRestaurantOrderId || null,
      };

      if (
        fulfillmentType === "DELIVERY" &&
        deliveryFeeMode !== "NONE" &&
        parsedDeliveryFeeUSD <= 0
      ) {
        toast.error("Ingrese el monto del delivery mayor a 0 o seleccione Sin costo adicional.");
        setIsSubmitting(false);
        return;
      }

      if (
        fulfillmentType === "DELIVERY" &&
        !payload.deliveryAddress
      ) {
        toast.error("Ingrese la dirección de entrega para ventas con Delivery.");
        setIsSubmitting(false);
        return;
      }

      const res = await fetch("/api/pos/sales", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Error al procesar la venta");
      }

      if (isFiscal) {
        toast.success(
          "¡Factura fiscal emitida y registrada en memoria fiscal!",
        );
      } else {
        toast.success("¡Venta registrada exitosamente!");
      }

      // Preparar datos para el ticket impreso
      const calculatedTotalDiscount = cart.reduce(
        (acc, i) => acc + (i.discountAmount || 0),
        0,
      );

      setInvoiceTicketData({
        invoiceId: json.data.invoiceId,
        invoiceNumber: json.data.invoiceNumber || "FACT-00010452",
        controlNumber: json.data.controlNumber || "00-0010452",
        invoiceDate: new Date().toISOString(),
        cashierName: activeShift?.cashierName || user?.fullName || "Cajero",
        cashRegisterCode: activeShift?.cashRegisterCode || "CAJA-01",
        companyTradeName: companyInfo?.tradeName || "ERO DISTRIBUCION",
        companyLegalName: companyInfo?.legalName || "DISTRIBUIDORA ERO VE C.A.",
        companyRif: companyInfo?.rif || "J-12345678-9",
        companyAddress: companyInfo?.fiscalAddress || "Caracas, Venezuela",
        companyPhone: companyInfo?.phone || "+58 212 555-0199",
        customerName,
        customerRif: `${customerDocType}-${customerDocNumber}`,
        customerAddress: customerAddress || "Caracas, Venezuela",
        fulfillmentType,
        deliveryAddress:
          fulfillmentType === "DELIVERY"
            ? deliveryAddress.trim() || customerAddress || undefined
            : undefined,
        deliveryPhone:
          fulfillmentType !== "IN_STORE"
            ? deliveryPhone.trim() || undefined
            : undefined,
        deliveryDriverName:
          fulfillmentType === "DELIVERY"
            ? deliveryDriverName.trim() || undefined
            : undefined,
        deliveryNotes:
          fulfillmentType !== "IN_STORE"
            ? deliveryNotes.trim() || undefined
            : undefined,
        deliveryFeeMode:
          fulfillmentType === "DELIVERY" ? deliveryFeeMode : "NONE",
        deliveryFeeUsd:
          fulfillmentType === "DELIVERY" ? parsedDeliveryFeeUSD : 0,
        items: cart.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          taxRate: i.taxRatePercent,
          discountPercent: i.discountPercent || 0,
          discountAmount: i.discountAmount || 0,
          addons: i.addons || [],
          total: i.total,
        })),
        baseExempt,
        baseTaxable,
        taxAmount,
        igtfAmount: totalIGTFUSD,
        totalDiscountUSD: calculatedTotalDiscount,
        totalUSD: finalTotalUSD,
        totalVES: finalTotalVES,
        exchangeRate: exchangeRateBCV,
        payments: payments.map((p) => ({
          method: p.method,
          amountUSD: p.amountUSD,
          amountVES: p.amountVES,
        })),
      });

      // Si la venta provino de una comanda de restaurante, marcarla como facturada
      if (importedRestaurantOrderId) {
        try {
          await fetch(
            `/api/restaurant/orders/${importedRestaurantOrderId}/mark-invoiced`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(activeBranchId ? { "x-branch-id": activeBranchId } : {}),
              },
              body: JSON.stringify({ invoice_id: json.data.invoiceId }),
            },
          );
        } catch (e) {
          console.error("Error marking restaurant order as invoiced:", e);
        }
        setImportedRestaurantOrderId(null);
      }

      const fiscalPrintPayload = {
        invoiceId: json.data.invoiceId,
        invoiceNumber: json.data.invoiceNumber || "FACT-00010452",
        customerRif: `${customerDocType}-${customerDocNumber}`,
        customerName,
        customerAddress: customerAddress || "Caracas, Venezuela",
        exchangeRate: exchangeRateBCV,
        items: cart.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          taxRate: i.taxRatePercent,
          discountPercent: i.discountPercent || 0,
          addons: i.addons || [],
        })),
        igtfAmount: totalIGTFUSD,
        totalVES: finalTotalVES,
        fulfillmentType,
        deliveryAddress:
          fulfillmentType === "DELIVERY"
            ? deliveryAddress.trim() || customerAddress || null
            : null,
        deliveryPhone:
          fulfillmentType !== "IN_STORE" ? deliveryPhone.trim() || null : null,
        deliveryDriverName:
          fulfillmentType === "DELIVERY"
            ? deliveryDriverName.trim() || null
            : null,
        deliveryNotes:
          fulfillmentType !== "IN_STORE" ? deliveryNotes.trim() || null : null,
        deliveryFeeMode:
          fulfillmentType === "DELIVERY" ? deliveryFeeMode : "NONE",
        deliveryFeeUsd:
          fulfillmentType === "DELIVERY" ? parsedDeliveryFeeUSD : 0,
      };

      // Limpiar carrito y cerrar modal de pago
      setCart([]);
      setPayments([]);
      setFulfillmentType("IN_STORE");
      setDeliveryAddress("");
      setDeliveryPhone("");
      setDeliveryDriverName("");
      setDeliveryNotes("");
      setDeliveryFeeMode("NONE");
      setDeliveryFeeUsdInput("");
      setIsPaymentModalOpen(false);

      // Si es fiscal y tiene impresora/emulador configurado en el equipo, enviar directo sin abrir el visor
      const hasFiscalHardware =
        Boolean(activeShift?.fiscalPrinterPort) ||
        Boolean(activeShift?.fiscalPrinterBridgeUrl) ||
        activeShift?.fiscalPrinterConnection === "WEB_SERIAL";

      if (isFiscal && hasFiscalHardware) {
        const printingLabel =
          fiscalPrintPayload.fulfillmentType === "DELIVERY"
            ? `Imprimiendo Factura Fiscal (${fiscalPrintPayload.invoiceNumber}) y Documento No Fiscal (Comprobante de Delivery)...`
            : fiscalPrintPayload.fulfillmentType === "PICKUP"
              ? `Imprimiendo Factura Fiscal (${fiscalPrintPayload.invoiceNumber}) y Documento No Fiscal (Comprobante de Pickup)...`
              : `Imprimiendo Factura Fiscal (${fiscalPrintPayload.invoiceNumber})...`;
        const printToastId = toast.loading(printingLabel);
        try {
          const printRes = await fetch("/api/pos/fiscal-printers/print-invoice", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              invoiceId: json.data.invoiceId,
              brand: activeShift?.fiscalPrinterBrand || "BIXOLON_HKA",
              connection: activeShift?.fiscalPrinterConnection || "SERIAL_COM",
              port: activeShift?.fiscalPrinterPort || null,
              baudRate: Number(activeShift?.fiscalPrinterBaudRate || 9600),
              bridgeUrl: activeShift?.fiscalPrinterBridgeUrl || null,
              invoice: fiscalPrintPayload,
            }),
          });
          const printJson = await printRes.json().catch(() => null);
          if (printRes.ok && printJson?.success && printJson?.data?.printed) {
            toast.success(
              printJson.data.message || "Factura enviada a impresora fiscal",
              { id: printToastId },
            );
            if (printJson.data.nonFiscalError) {
              toast.error(printJson.data.nonFiscalError);
            }
          } else {
            toast.error(
              printJson?.error?.message ||
                "No se pudo imprimir en la impresora fiscal. Se abre el visor de respaldo.",
              { id: printToastId },
            );
            setIsInvoiceModalOpen(true);
          }
        } catch {
          toast.error(
            "Error de comunicación con impresora fiscal. Se abre el visor de respaldo.",
            { id: printToastId },
          );
          setIsInvoiceModalOpen(true);
        }
      } else if (isFiscal) {
        setIsInvoiceModalOpen(true);
      } else {
        const printMode = activeShift?.ticketPrintMode || "prompt";
        if (printMode === "direct") {
          setIsInvoiceModalOpen(true);
        } else {
          setShowPrintPromptModal(true);
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Error al procesar venta");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loadingShift) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100vh-12rem)] p-6 space-y-4">
        <div className="w-10 h-10 rounded-lg bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center animate-pulse">
          <Loader2 className="w-5 h-5 text-neutral-400 dark:text-neutral-500 animate-spin" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
            Verificando turno de caja...
          </p>
          <p className="text-xs text-neutral-400 dark:text-neutral-500">
            Consultando estado de caja en la sucursal actual
          </p>
        </div>
      </div>
    );
  }

  if (!activeShift) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100vh-12rem)] p-4 sm:p-6">
        <div className="max-w-md w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-6 sm:p-8 text-center space-y-5 shadow-xs">
          <div className="w-12 h-12 mx-auto rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
            <Lock className="w-5 h-5 text-amber-700 dark:text-amber-400" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              Turno de Caja Requerido
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              No tienes un turno de caja abierto en esta sucursal. Para
              registrar ventas, cobrar productos y emitir comprobantes en el
              Punto de Venta, es necesario realizar la apertura de turno.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <Button
              type="button"
              onClick={() => {
                fetchRegistersForShift();
                setShowOpenShiftModal(true);
              }}
              className="w-full sm:w-auto px-5 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <Unlock className="w-4 h-4 mr-1.5" />
              Abrir Turno de Caja
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("/pos/cierre")}
              className="w-full sm:w-auto px-4 py-2.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer"
            >
              Gestión de Cajas
            </Button>
          </div>
        </div>

        {/* Modal: Apertura de Turno de Caja */}
        <Modal
          isOpen={showOpenShiftModal}
          onClose={() => setShowOpenShiftModal(false)}
          title="Apertura de Turno de Caja"
          icon={<Unlock className="w-5 h-5 text-sky-600 dark:text-sky-400" />}
          size="md"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowOpenShiftModal(false)}
                disabled={isOpeningShift}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleOpenShiftSubmit as any}
                disabled={isOpeningShift || !openRegisterId}
              >
                {isOpeningShift ? "Abriendo Turno..." : "Abrir Turno"}
              </Button>
            </div>
          }
        >
          <form
            onSubmit={handleOpenShiftSubmit}
            className="space-y-3.5 text-xs"
          >
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Caja Registradora *
              </label>
              {loadingRegisters ? (
                <div className="h-9 px-3 border border-neutral-200 dark:border-neutral-800 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 flex items-center text-xs text-neutral-400 dark:text-neutral-500">
                  Cargando cajas disponibles...
                </div>
              ) : (
                <SearchableSelect
                  value={openRegisterId}
                  onChange={(e) => setOpenRegisterId(e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  required
                >
                  <option value="">Seleccione una caja...</option>
                  {availableRegisters.map((r) => {
                    const isRegFiscal =
                      r.invoiceMode === "fiscal_printer" ||
                      Boolean(
                        r.fiscalPrinterSerial && r.fiscalPrinterSerial.trim(),
                      );
                    return (
                      <option
                        key={r.id}
                        value={r.id}
                        disabled={r.hasActiveShift}
                      >
                        {r.code} - {r.name} (
                        {isRegFiscal ? "Fiscal" : "No Fiscal"}) [Almacén:{" "}
                        {r.warehouseName || "Principal"}]{" "}
                        {r.hasActiveShift
                          ? `(Ocupada por ${r.activeCashierName || "otro cajero"})`
                          : "(Disponible)"}
                      </option>
                    );
                  })}
                </SearchableSelect>
              )}
              {openRegisterId && (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                  Almacén de descarga de stock:{" "}
                  <strong className="text-neutral-800 dark:text-neutral-200">
                    {availableRegisters.find((r) => r.id === openRegisterId)
                      ?.warehouseName || "Almacén Principal"}
                  </strong>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Fondo Inicial USD ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={openInitialUSD}
                  onChange={(e) => setOpenInitialUSD(e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Fondo Inicial VES (Bs)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={openInitialVES}
                  onChange={(e) => setOpenInitialVES(e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  placeholder="0.00"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Observaciones / Notas
              </label>
              <input
                type="text"
                value={openNotes}
                onChange={(e) => setOpenNotes(e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="Ej: Turno de la mañana, cambio inicial en caja"
              />
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row gap-6 h-[calc(100vh-8rem)]">
      {/* Columna Izquierda: Catálogo y Búsqueda */}
      <div className="flex-1 flex flex-col gap-4 overflow-hidden">
        {/* Banner de Caja Activa y Modalidad Fiscal */}
        {activeShift && (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-2.5 flex items-center justify-between text-xs shadow-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-neutral-900 dark:text-neutral-100">
                {activeShift.cashRegisterCode || "CAJA-01"}
              </span>
              <span className="text-neutral-300 dark:text-neutral-700">•</span>
              <span className="text-neutral-600 dark:text-neutral-400 font-medium">
                {activeShift.cashRegisterName || "Punto de Venta"}
              </span>
              <span className="text-neutral-300 dark:text-neutral-700">•</span>
              <span className="text-neutral-500 dark:text-neutral-400">
                Cajero:{" "}
                <strong className="text-neutral-700 dark:text-neutral-200">
                  {activeShift.cashierName || user?.fullName}
                </strong>
              </span>
              <span className="text-neutral-300 dark:text-neutral-700">•</span>
              <span className="text-neutral-500 dark:text-neutral-400 flex items-center gap-1 font-medium">
                <Warehouse className="w-3.5 h-3.5 text-neutral-400 dark:text-neutral-500" />
                Almacén:{" "}
                <strong className="text-neutral-700 dark:text-neutral-200">
                  {activeShift.warehouseName || "Almacén Principal"}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isFiscal && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCheckFiscalPrinterStatus}
                    disabled={checkingFiscalStatus}
                    className="h-7 px-2.5 text-[11px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300"
                    title="Verificar comunicación y estado actual (S1) de la impresora fiscal"
                  >
                    <Printer className="w-3.5 h-3.5 mr-1" />
                    {checkingFiscalStatus
                      ? "Verificando..."
                      : "Status Impresora"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setIsFiscalControlOpen(true);
                      fetchPosInvoices();
                    }}
                    className="h-7 px-2.5 text-[11px] border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300"
                  >
                    <Printer className="w-3.5 h-3.5 mr-1" />
                    Control Fiscal
                  </Button>
                </>
              )}
              {isFiscal ? (
                <Badge
                  variant="success"
                  className="font-mono text-[10px] flex items-center gap-1"
                >
                  <Printer className="w-3 h-3" />
                  Impresora Fiscal{" "}
                  {activeShift.fiscalPrinterSerial
                    ? `[${activeShift.fiscalPrinterSerial}]`
                    : "Conectada"}
                </Badge>
              ) : (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge
                    variant="neutral"
                    className="text-[10px] flex items-center gap-1"
                  >
                    <Printer className="w-3 h-3" />
                    {activeShift.ticketPrinterType === "thermal_58mm"
                      ? "Térmica 58mm"
                      : activeShift.ticketPrinterType === "generic_esc_pos"
                        ? "ESC/POS"
                        : activeShift.ticketPrinterType === "windows_spooler"
                          ? "Spooler"
                          : activeShift.ticketPrinterType === "pdf_virtual"
                            ? "PDF"
                            : "Térmica 80mm"}
                  </Badge>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                      activeShift.ticketPrintMode === "direct"
                        ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                        : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                    }`}
                  >
                    {activeShift.ticketPrintMode === "direct"
                      ? "Impresión Directa"
                      : "Preguntar Ticket"}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Barra de Búsqueda Rápida / Código de Barras */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-3.5 text-neutral-400 dark:text-neutral-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleBarcodeOrSkuScan(searchTerm);
                }
              }}
              placeholder="Escanear código de barras o buscar producto/presentación (Enter para añadir)..."
              className="w-full h-11 pl-10 pr-10 text-xs bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-sky-500 text-neutral-800 dark:text-neutral-200 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 font-medium"
            />
            <Barcode className="w-5 h-5 absolute right-3 top-3 text-neutral-400 dark:text-neutral-500" />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsProductSearchModalOpen(true)}
            className="h-11 px-3 rounded-lg text-xs flex items-center gap-1.5 shrink-0"
            title="Buscador en catálogo de ventas (F3)"
          >
            <Search className="w-4 h-4" />
            <span className="hidden sm:inline">Buscar (F3)</span>
          </Button>
        </div>

        {/* Contenedor del Catálogo: Toolbar + Grid o Lista Densa */}
        <div className="flex-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg p-3 sm:p-4 overflow-hidden flex flex-col shadow-sm">
          {/* Toolbar del Catálogo */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider">
                Catálogo de Productos ({filteredProducts.length})
              </h2>
              <span className="text-[11px] text-neutral-400 dark:text-neutral-500 font-mono hidden sm:inline">
                • Tasa BCV: Bs. {formatExchangeRate(exchangeRateBCV, 2)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Selector de Modo de Vista: Cuadrícula Compacta vs Lista Densa */}
              <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700">
                <button
                  type="button"
                  onClick={() => setCatalogViewMode("grid")}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    catalogViewMode === "grid"
                      ? "bg-white dark:bg-neutral-700 text-sky-700 dark:text-sky-300 shadow-xs"
                      : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                  }`}
                  title="Vista Cuadrícula Compacta"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogViewMode("list")}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    catalogViewMode === "list"
                      ? "bg-white dark:bg-neutral-700 text-sky-700 dark:text-sky-300 shadow-xs"
                      : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                  }`}
                  title="Vista Lista / Tabla Densa"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>

              {/* Botón y Dropdown de Opciones de Visualización de Información */}
              <div className="relative">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsOptionsDropdownOpen((prev) => !prev)}
                  className="h-8 px-2 text-xs text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                  title="Configurar información visible del producto"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 mr-1 text-neutral-500 dark:text-neutral-400" />
                  <span>Columnas e Info</span>
                </Button>

                {/* Botón para Importar Comanda Cerrada de Restaurante */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsImportRestaurantModalOpen(true)}
                  className="h-8 px-2.5 text-xs text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/50 flex items-center gap-1.5 cursor-pointer ml-1"
                  title="Importar comanda cerrada de restaurante para facturación fiscal"
                >
                  <Utensils className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Importar Comanda</span>
                </Button>

                {isOptionsDropdownOpen && (
                  <div className="absolute right-0 top-9 z-30 w-56 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg shadow-lg p-2.5 text-xs space-y-2">
                    <div className="font-semibold text-neutral-800 dark:text-neutral-200 pb-1 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                      <span>Mostrar en Producto:</span>
                      <button
                        type="button"
                        onClick={() => setIsOptionsDropdownOpen(false)}
                        className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100">
                      <input
                        type="checkbox"
                        checked={catalogOptions.showSku}
                        onChange={(e) =>
                          setCatalogOptions((o) => ({
                            ...o,
                            showSku: e.target.checked,
                          }))
                        }
                        className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 h-3.5 w-3.5"
                      />
                      <span>Código de Producto (SKU)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100">
                      <input
                        type="checkbox"
                        checked={catalogOptions.showBarcode}
                        onChange={(e) =>
                          setCatalogOptions((o) => ({
                            ...o,
                            showBarcode: e.target.checked,
                          }))
                        }
                        className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 h-3.5 w-3.5"
                      />
                      <span>Código de Barras</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100">
                      <input
                        type="checkbox"
                        checked={catalogOptions.showPrice}
                        onChange={(e) =>
                          setCatalogOptions((o) => ({
                            ...o,
                            showPrice: e.target.checked,
                          }))
                        }
                        className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 h-3.5 w-3.5"
                      />
                      <span>Precio (USD / Bs.)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100">
                      <input
                        type="checkbox"
                        checked={catalogOptions.showStock}
                        onChange={(e) =>
                          setCatalogOptions((o) => ({
                            ...o,
                            showStock: e.target.checked,
                          }))
                        }
                        className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 h-3.5 w-3.5"
                      />
                      <span>Stock Actual</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100">
                      <input
                        type="checkbox"
                        checked={catalogOptions.showDescription}
                        onChange={(e) =>
                          setCatalogOptions((o) => ({
                            ...o,
                            showDescription: e.target.checked,
                          }))
                        }
                        className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 h-3.5 w-3.5"
                      />
                      <span>Descripción del Producto</span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Área de Visualización: Grid Compacto o Lista Densa */}
          <div className="flex-1 overflow-y-auto pt-3">
            {filteredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-neutral-400 dark:text-neutral-500 py-12">
                <Search className="w-8 h-8 mb-2 stroke-1 text-neutral-300 dark:text-neutral-600" />
                <p className="text-xs">
                  No se encontraron productos coincidentes
                </p>
              </div>
            ) : catalogViewMode === "grid" ? (
              /* Cuadrícula Compacta */
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5">
                {filteredProducts.map((p) => {
                  const priceVES = p.priceUSD * exchangeRateBCV;
                  const hasNoStock = (p.stock ?? 0) <= 0;
                  const hasPresentations = Boolean(
                    p.presentations && p.presentations.length > 0,
                  );

                  return (
                    <div
                      key={p.id}
                      onClick={() => handleSelectProduct(p)}
                      className="flex flex-col text-left p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-sky-500 dark:hover:border-sky-500 hover:bg-sky-50/20 dark:hover:bg-neutral-800/60 transition-all cursor-pointer group bg-white dark:bg-neutral-800/50 shadow-xs"
                    >
                      {/* Cabecera de la tarjeta: SKU, Barra, Stock */}
                      <div className="flex items-center justify-between w-full text-[10px] gap-1">
                        <div className="flex items-center gap-1.5 truncate">
                          {catalogOptions.showSku && (
                            <span className="font-mono text-neutral-400 dark:text-neutral-500 group-hover:text-sky-600 dark:group-hover:text-sky-400 truncate">
                              {p.sku}
                            </span>
                          )}
                          {catalogOptions.showBarcode && p.barcode && (
                            <span
                              className="font-mono text-neutral-400 dark:text-neutral-500 truncate flex items-center gap-0.5"
                              title={`Código de barras: ${p.barcode}`}
                            >
                              <Barcode className="w-3 h-3 shrink-0" />
                              <span className="truncate">{p.barcode}</span>
                            </span>
                          )}
                        </div>

                        {catalogOptions.showStock &&
                          (p.tracksInventory === false ? (
                            <span className="shrink-0 text-[9px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                              Sin control
                            </span>
                          ) : hasNoStock ? (
                            <span className="shrink-0 text-[9px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                              Sin stock ({p.stock ?? 0})
                            </span>
                          ) : (
                            <span className="shrink-0 text-[9px] font-mono text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-700/60 px-1 py-0.2 rounded">
                              Stock: {p.stock}
                            </span>
                          ))}
                      </div>

                      {/* Nombre del producto */}
                      <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 mt-1 line-clamp-2 leading-tight">
                        {p.name}
                      </span>

                      {/* Descripción opcional */}
                      {catalogOptions.showDescription && p.description && (
                        <p className="text-[10px] text-neutral-500 dark:text-neutral-400 line-clamp-1 mt-0.5 italic">
                          {p.description}
                        </p>
                      )}

                      {/* Precio y Presentaciones */}
                      <div className="mt-auto pt-2 flex items-baseline justify-between gap-1 border-t border-neutral-100/70 dark:border-neutral-800">
                        {catalogOptions.showPrice ? (
                          <div>
                            <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                              {formatMoneyUSD(p.priceUSD)}
                            </div>
                            <div className="text-[9px] font-mono text-neutral-400 dark:text-neutral-500">
                              {formatMoneyVES(priceVES)}
                            </div>
                          </div>
                        ) : (
                          <div></div>
                        )}

                        <Badge
                          variant={p.taxRatePercent === 0 ? "neutral" : "info"}
                          className="text-[9px] py-0 px-1"
                        >
                          {p.taxRatePercent === 0
                            ? "Exento"
                            : `IVA ${p.taxRatePercent}%`}
                        </Badge>
                      </div>

                      {/* Indicador de Presentaciones */}
                      {hasPresentations && (
                        <div className="mt-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[10px] text-sky-700 dark:text-sky-300 bg-sky-50/60 dark:bg-sky-950/40 px-1.5 py-0.5 rounded border border-sky-100 dark:border-sky-900/50">
                          <span className="flex items-center gap-1 font-medium">
                            {p.presentations!.length === 1 ? (
                              <Package className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                            ) : (
                              <Boxes className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                            )}
                            {p.presentations!.length}{" "}
                            {/* {p.presentations!.length === 1
                              ? "presentación"
                              : "presentaciones"} */}
                          </span>
                          <span className="text-[9px] font-bold text-sky-800 dark:text-sky-200">
                            Elegir
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Lista / Tabla Densa de Alta Capacidad */
              <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-semibold uppercase text-[10px] tracking-wider sticky top-0 border-b border-neutral-200 dark:border-neutral-700 z-10">
                    <tr>
                      {catalogOptions.showSku && (
                        <th className="py-2 px-2.5">Código (SKU)</th>
                      )}
                      {catalogOptions.showBarcode && (
                        <th className="py-2 px-2.5">Código de Barras</th>
                      )}
                      <th className="py-2 px-2.5">Producto</th>
                      {catalogOptions.showStock && (
                        <th className="py-2 px-2 text-center">Stock</th>
                      )}
                      {catalogOptions.showPrice && (
                        <th className="py-2 px-2.5 text-right">Precio ($)</th>
                      )}
                      {catalogOptions.showPrice && (
                        <th className="py-2 px-2.5 text-right">Precio (Bs.)</th>
                      )}
                      <th className="py-2 px-2 text-center">Presentaciones</th>
                      <th className="py-2 px-2 text-center w-12">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {filteredProducts.map((p) => {
                      const priceVES = p.priceUSD * exchangeRateBCV;
                      const hasNoStock = (p.stock ?? 0) <= 0;
                      const hasPresentations = Boolean(
                        p.presentations && p.presentations.length > 0,
                      );

                      return (
                        <tr
                          key={p.id}
                          onClick={() => handleSelectProduct(p)}
                          className="hover:bg-sky-50/40 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer group"
                        >
                          {catalogOptions.showSku && (
                            <td className="py-1.5 px-2.5 font-mono text-[11px] text-neutral-600 dark:text-neutral-400 group-hover:text-sky-700 dark:group-hover:text-sky-300 whitespace-nowrap">
                              {p.sku}
                            </td>
                          )}
                          {catalogOptions.showBarcode && (
                            <td className="py-1.5 px-2.5 font-mono text-[11px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                              {p.barcode || "—"}
                            </td>
                          )}

                          <td className="py-1.5 px-2.5">
                            <div className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs">
                              {p.name}
                            </div>
                            {catalogOptions.showDescription &&
                              p.description && (
                                <div className="text-[10px] text-neutral-400 dark:text-neutral-500 line-clamp-1 italic">
                                  {p.description}
                                </div>
                              )}
                          </td>

                          {catalogOptions.showStock && (
                            <td className="py-1.5 px-2 text-center font-mono text-xs whitespace-nowrap">
                              {p.tracksInventory === false ? (
                                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                                  Sin control
                                </span>
                              ) : hasNoStock ? (
                                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                                  {p.stock ?? 0}
                                </span>
                              ) : (
                                <span className="text-neutral-700 dark:text-neutral-300">
                                  {p.stock}
                                </span>
                              )}
                            </td>
                          )}

                          {catalogOptions.showPrice && (
                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-neutral-900 dark:text-neutral-100 text-xs whitespace-nowrap">
                              {formatMoneyUSD(p.priceUSD)}
                            </td>
                          )}

                          {catalogOptions.showPrice && (
                            <td className="py-1.5 px-2.5 text-right font-mono text-neutral-500 dark:text-neutral-400 text-[11px] whitespace-nowrap">
                              {formatMoneyVES(priceVES)}
                            </td>
                          )}

                          <td className="py-1.5 px-2 text-center whitespace-nowrap">
                            {hasPresentations ? (
                              <span className="text-[10px] font-medium bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-800">
                                {p.presentations!.length} pres.
                              </span>
                            ) : (
                              <span className="text-neutral-400 dark:text-neutral-600 text-[10px]">
                                —
                              </span>
                            )}
                          </td>

                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectProduct(p);
                              }}
                              className="px-2 py-0.5 text-[11px] font-medium bg-sky-600 hover:bg-sky-700 text-white rounded transition-colors cursor-pointer"
                            >
                              + Añadir
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Columna Derecha: Detalle de Venta / Carrito de Alta Densidad */}
      <div className="w-full lg:w-[460px] xl:w-[480px] flex flex-col bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg shadow-sm overflow-hidden shrink-0">
        {/* Encabezado */}
        <div className="p-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50 dark:bg-neutral-800/60">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-neutral-700 dark:text-neutral-300" />
            <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
              Detalle de la Venta
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setIsCartReviewModalOpen(true)}
                className="h-7 text-[11px] px-2 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                title="Abrir modal de verificación detallada del carrito"
              >
                <ListChecks className="w-3.5 h-3.5 mr-1" />
                Verificar ({cart.reduce((s, i) => s + i.quantity, 0)})
              </Button>
            )}
            {activeShift && (
              <span className="text-[11px] font-mono bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 px-2 py-0.5 rounded font-semibold">
                {activeShift.cashRegisterCode}
              </span>
            )}
          </div>
        </div>

        {/* Barra compacta de Cliente de la Venta */}
        <div className="px-3 py-1.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/60 flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-2">
            <User className="w-3.5 h-3.5 text-neutral-400 dark:text-neutral-500 shrink-0" />
            <span className="text-neutral-500 dark:text-neutral-400 text-[11px] font-medium shrink-0">
              Cliente:
            </span>
            <span
              className="font-semibold text-neutral-800 dark:text-neutral-200 truncate text-[11px]"
              title={`${customerDocType}-${customerDocNumber} • ${customerName}`}
            >
              {customerName}
            </span>
            {isSpecialTaxpayer && (
              <Badge variant="info" className="text-[9px] px-1 py-0 shrink-0">
                Esp.
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectedCustomerId && (
              <button
                type="button"
                onClick={handleResetToConsumerFinal}
                title="Restablecer a Consumidor Final"
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 p-1 rounded hover:bg-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => setIsCustomerSearchModalOpen(true)}
              className="h-6 text-[10px] px-2 border-neutral-300 dark:border-neutral-700 hover:bg-sky-50 dark:hover:bg-neutral-800 text-sky-700 dark:text-sky-300"
            >
              <Search className="w-3 h-3 mr-1" />
              Buscar / Cambiar
            </Button>
          </div>
        </div>

        {/* Tabla de Items del Carrito de Alta Densidad */}
        <div className="flex-1 overflow-y-auto">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-neutral-400 dark:text-neutral-500 py-12">
              <ShoppingCart className="w-8 h-8 mb-2 stroke-1 text-neutral-300 dark:text-neutral-600" />
              <p className="text-xs">El carrito está vacío</p>
              <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">
                Seleccione productos del catálogo para agregarlos
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-semibold uppercase text-[10px] tracking-wider sticky top-0 border-b border-neutral-200 dark:border-neutral-700 z-10">
                  <tr>
                    <th className="py-2 px-2">Descripción</th>
                    <th className="py-2 px-1 text-right">Precio</th>
                    <th className="py-2 px-1 text-center">Cant.</th>
                    <th className="py-2 px-1 text-right">Monto</th>
                    <th className="py-2 px-1 text-center">Desc.</th>
                    <th className="py-2 px-1 text-right">Total</th>
                    <th className="py-2 px-1 text-center w-7"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {cart.map((item, idx) => {
                    const prod = products.find((p) => p.id === item.productId);
                    const presObj =
                      prod?.presentations?.find(
                        (pr) => pr.id === (item.presentationId || null),
                      ) || null;
                    const isFractionalItem = prod
                      ? isFractionalProductOrPresentation(prod, presObj)
                      : false;
                    const tracksInventory = prod
                      ? prod.tracksInventory !== false &&
                        prod.productType !== "kit"
                      : true;
                    const availableStock = prod?.stock ?? 0;
                    const totalCommittedUnits = cart
                      .filter((i) => i.productId === item.productId)
                      .reduce(
                        (s, i) => s + i.quantity * (i.multiplier || 1),
                        0,
                      );
                    const isNegative =
                      tracksInventory && totalCommittedUnits > availableStock;
                    const itemKey = `${item.productId}-${item.presentationId || "base"}-${idx}`;
                    const grossAmount =
                      item.grossAmount ||
                      Number((item.quantity * item.unitPrice).toFixed(2));
                    const hasDiscount = (item.discountPercent || 0) > 0;

                    return (
                      <tr
                        key={itemKey}
                        className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/50 transition-colors"
                      >
                        {/* Descripción */}
                        <td className="py-1.5 px-2 max-w-[125px]">
                          <div
                            className="font-semibold text-neutral-800 dark:text-neutral-200 text-[11px] truncate"
                            title={item.name}
                          >
                            {item.name}
                          </div>
                          {item.addons && item.addons.length > 0 && (
                            <div className="space-y-0.5 mt-0.5 pl-1.5 border-l border-sky-300 dark:border-sky-700">
                              {item.addons.map((ad, adIdx) => (
                                <div
                                  key={adIdx}
                                  className="text-[9px] text-sky-700 dark:text-sky-400 truncate"
                                >
                                  + {ad.quantity > 1 ? `${ad.quantity}x ` : ""}
                                  {ad.name} (
                                  {ad.priceUsd > 0
                                    ? `+${formatMoneyUSD(ad.priceUsd * ad.quantity)}`
                                    : "Sin costo"}
                                  )
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="flex items-center gap-1 flex-wrap mt-0.5">
                            {item.presentationName && (
                              <span className="text-[9px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 px-1 py-0.2 rounded border border-emerald-200 dark:border-emerald-800">
                                x{item.multiplier || 1} {item.presentationName}
                              </span>
                            )}
                            {isNegative && (
                              <span className="text-[9px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                                Neg ({availableStock - totalCommittedUnits})
                              </span>
                            )}
                            {item.requiresAuthorization &&
                              (item.isPresentationAuthorized ? (
                                <span className="text-[9px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1 py-0.2 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-0.5">
                                  <ShieldCheck className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                  Aut.
                                </span>
                              ) : (
                                <span className="text-[9px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                                  Req. Aut.
                                </span>
                              ))}
                          </div>
                        </td>

                        {/* Precio */}
                        <td className="py-1.5 px-1 text-right font-mono text-[11px] text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                          {formatMoneyUSD(item.unitPrice)}
                        </td>

                        {/* Cantidad (- / + solo para productos enteros) */}
                        <td className="py-1.5 px-1 whitespace-nowrap">
                          {isFractionalItem ? (
                            <div className="flex items-center justify-center">
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-center font-mono text-neutral-900 dark:text-neutral-100">
                                {item.quantity}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center justify-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartQty(
                                    item.productId,
                                    item.presentationId,
                                    -1,
                                  )
                                }
                                className="w-5 h-5 rounded bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                                title="Disminuir cantidad"
                              >
                                <Minus className="w-2.5 h-2.5" />
                              </button>
                              <span className="text-[11px] font-bold min-w-[2.25rem] px-1 text-center font-mono text-neutral-900 dark:text-neutral-100">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartQty(
                                    item.productId,
                                    item.presentationId,
                                    1,
                                  )
                                }
                                className="w-5 h-5 rounded bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                                title="Aumentar cantidad"
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Monto Bruto */}
                        <td className="py-1.5 px-1 text-right font-mono text-[11px] text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                          {formatMoneyUSD(grossAmount)}
                        </td>

                        {/* Descuento si existe */}
                        <td className="py-1.5 px-1 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDiscountItem({
                                productId: item.productId,
                                presentationId: item.presentationId || null,
                                productName: item.name,
                                currentDiscountPercent:
                                  item.discountPercent || 0,
                              });
                              setDiscountInputPercent(
                                String(item.discountPercent || 0),
                              );
                            }}
                            className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-medium border cursor-pointer transition-colors ${
                              hasDiscount
                                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                                : "bg-neutral-50 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border-neutral-200 dark:border-neutral-700 hover:text-sky-600 dark:hover:text-sky-400 hover:border-sky-300 dark:hover:border-sky-700"
                            }`}
                            title="Modificar descuento para este producto"
                          >
                            {hasDiscount ? `-${item.discountPercent}%` : "0%"}
                          </button>
                        </td>

                        {/* Total del producto */}
                        <td className="py-1.5 px-1 text-right font-mono font-bold text-[11px] text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                          {formatMoneyUSD(item.total)}
                        </td>

                        {/* Eliminar */}
                        <td className="py-1.5 px-1 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              removeFromCart(
                                item.productId,
                                item.presentationId,
                              )
                            }
                            className="text-neutral-300 dark:text-neutral-600 hover:text-red-500 dark:hover:text-red-400 p-0.5 rounded cursor-pointer transition-colors"
                            title="Eliminar producto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Resumen Fiscal */}
        <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50 space-y-1.5 text-xs">
          {discountTotalAmount > 0 && (
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
              <span>Descuento Aplicado:</span>
              <span className="font-mono">
                -{formatMoneyUSD(discountTotalAmount)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
            <span>Base Exenta:</span>
            <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
              {formatMoneyUSD(baseExempt)}
            </span>
          </div>
          <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
            <span>Base Imponible (16%):</span>
            <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
              {formatMoneyUSD(baseTaxable)}
            </span>
          </div>
          <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
            <span>IVA (16%):</span>
            <span className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
              {formatMoneyUSD(taxAmount)}
            </span>
          </div>

          <div className="border-t border-neutral-300 dark:border-neutral-700 pt-2 flex items-baseline justify-between">
            <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
              Total a Pagar:
            </span>
            <div className="text-right">
              <div className="text-xl font-bold font-mono text-sky-700 dark:text-sky-400">
                {formatMoneyUSD(subtotalBeforeIGTF)}
              </div>
              <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {formatMoneyVES(subtotalBeforeIGTF * exchangeRateBCV)}
              </div>
            </div>
          </div>

          {/* <div className="flex gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={cart.length === 0}
              onClick={() => setIsCartReviewModalOpen(true)}
              className="flex-1 h-8 text-xs text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700"
            >
              <ListChecks className="w-3.5 h-3.5 mr-1 text-sky-600 dark:text-sky-400" />
              Verificar Carrito ({cart.length})
            </Button>
           
          </div> */}
          <div className="flex gap-2 pt-1">
            <Button
              className="w-full mt-2 h-11 text-xs font-bold shadow-md"
              disabled={cart.length === 0}
              onClick={() => {
                setPayments([]);
                setIsPaymentModalOpen(true);
              }}
            >
              <CreditCard className="w-4 h-4 mr-2" />
              Cobrar & Emitir Factura Fiscal
            </Button>
            <Button
              variant="outline"
              type="button"
              disabled={cart.length === 0}
              onClick={async () => {
                const confirmed = await showClearCartAlert();
                if (confirmed) setCart([]);
              }}
              className="mt-2 h-11 px-2 text-neutral-400 hover:text-red-600 dark:hover:text-red-400 border-red-300 dark:border-red-700 dark:bg-red-600"
              title="Vaciar Carrito"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Modal de Pago Multi-Moneda y Mixto */}
      <Modal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        title="Cobro Multi-Moneda & Facturación Fiscal"
        subtitle={`Tasa Oficial BCV: Bs. ${formatExchangeRate(exchangeRateBCV, 2)}`}
        icon={<CreditCard className="w-5 h-5 text-sky-600 dark:text-sky-400" />}
        size="4xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-neutral-500 dark:text-neutral-400">
                Saldo pendiente:
              </span>
              <span
                className={`font-mono font-bold ${remainingUSD <= 0.01 ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
              >
                {remainingUSD <= 0.01
                  ? "Pagado Totalmente"
                  : `${formatMoneyUSD(remainingUSD)} (${formatMoneyVES(remainingVES)})`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                title="Cancelar cobro (Esc)"
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                type="button"
                disabled={isSubmitting || remainingUSD > 0.01}
                onClick={handleProcessSale}
                className="font-bold shadow-sm"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Procesando Venta...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 mr-1.5" />
                    Emitir Factura Fiscal SENIAT
                  </>
                )}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Fila Superior: Resumen de Totales en 3 Columnas */}
          <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">
                Total a Pagar:
              </span>
              <span className="text-base font-bold font-mono text-neutral-900 dark:text-neutral-100">
                {formatMoneyUSD(finalTotalUSD)}
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono block">
                {formatMoneyVES(finalTotalVES)}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">
                Total Abonado:
              </span>
              <span className="text-base font-bold font-mono text-sky-600 dark:text-sky-400">
                {formatMoneyUSD(Math.max(0, finalTotalUSD - remainingUSD))}
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono block">
                {formatMoneyVES(Math.max(0, finalTotalVES - remainingVES))}
              </span>
            </div>
            <div>
              <span className="text-neutral-500 dark:text-neutral-400 block">
                Restante por Pagar:
              </span>
              <span
                className={`text-base font-bold font-mono ${remainingUSD <= 0.01 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
              >
                {formatMoneyUSD(remainingUSD)}
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono block">
                {formatMoneyVES(remainingVES)}
              </span>
            </div>
          </div>

          {/* Banner de Liquidación de Diferencia por IGTF */}
          {totalIGTFUSD > 0 && remainingUSD > 0.005 && (
            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs space-y-2">
              <div className="flex items-center justify-between font-semibold text-indigo-950 dark:text-indigo-200">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400 animate-pulse" />
                  Diferencia IGTF (3%) por cancelar:
                </span>
                <span className="font-mono text-indigo-800 dark:text-indigo-300 font-extrabold text-sm">
                  {formatMoneyUSD(remainingUSD)}{" "}
                  <span className="text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                    ({formatMoneyVES(remainingVES)})
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-0.5">
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() =>
                    handleQuickPay("DEBIT_CARD", remainingUSD, false)
                  }
                  className="text-[11px] h-8 px-2 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-white dark:bg-neutral-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 justify-start"
                >
                  Débito ({formatMoneyVES(remainingVES)})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() =>
                    handleQuickPay("CREDIT_CARD", remainingUSD, false)
                  }
                  className="text-[11px] h-8 px-2 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-white dark:bg-neutral-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 justify-start"
                >
                  Crédito ({formatMoneyVES(remainingVES)})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() =>
                    handleQuickPay("PAGO_MOVIL", remainingUSD, false)
                  }
                  className="text-[11px] h-8 px-2 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-white dark:bg-neutral-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 justify-start"
                >
                  Pago Móvil
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() =>
                    handleQuickPay("CASH_VES", remainingUSD, false)
                  }
                  className="text-[11px] h-8 px-2 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-white dark:bg-neutral-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 justify-start"
                >
                  Efectivo Bs
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() =>
                    handleQuickPay("CASH_USD", remainingUSD, false)
                  }
                  className="text-[11px] h-8 px-2 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-white dark:bg-neutral-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 justify-start"
                >
                  Efectivo $
                </Button>
              </div>
            </div>
          )}

          {/* Cuerpo Principal en 2 Columnas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Columna Izquierda: Cobro Rápido + Pago Personalizado */}
            <div className="lg:col-span-7 space-y-4">
              {/* Accesos Rápidos de Cobro Total */}
              <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="text-[10px] uppercase font-bold text-neutral-600 dark:text-neutral-400 tracking-wider">
                    Cobro Rápido Total:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium">
                      Ref / Lote:
                    </span>
                    <input
                      type="text"
                      value={paymentRefInput}
                      onChange={(e) => setPaymentRefInput(e.target.value)}
                      placeholder="N° Referencia..."
                      className="h-7 w-36 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg text-[11px] font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus-visible:ring-2 focus-visible:ring-sky-500"
                      title="Opcional: Si ingresa la referencia aquí, se aplicará directamente al presionar el medio."
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPay("DEBIT_CARD", remainingUSD, false)
                    }
                    disabled={remainingUSD <= 0.01}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 hover:bg-sky-200 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 transition-colors disabled:opacity-50 cursor-pointer text-left"
                  >
                    Punto Débito
                    <span className="block text-[10px] font-mono opacity-80">
                      {formatMoneyVES(remainingVES)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPay("CREDIT_CARD", remainingUSD, false)
                    }
                    disabled={remainingUSD <= 0.01}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition-colors disabled:opacity-50 cursor-pointer text-left"
                  >
                    Punto Crédito
                    <span className="block text-[10px] font-mono opacity-80">
                      {formatMoneyVES(remainingVES)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPay("PAGO_MOVIL", remainingUSD, false)
                    }
                    disabled={remainingUSD <= 0.01}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 transition-colors disabled:opacity-50 cursor-pointer text-left"
                  >
                    Pago Móvil
                    <span className="block text-[10px] font-mono opacity-80">
                      {formatMoneyVES(remainingVES)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPay("CASH_USD", remainingUSD, false)
                    }
                    disabled={remainingUSD <= 0.01}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 transition-colors disabled:opacity-50 cursor-pointer text-left"
                  >
                    Efectivo $
                    <span className="block text-[10px] font-mono opacity-80">
                      {formatMoneyUSD(remainingUSD)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickPay("CASH_VES", remainingUSD, false)
                    }
                    disabled={remainingUSD <= 0.01}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-300 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 transition-colors disabled:opacity-50 cursor-pointer text-left"
                  >
                    Efectivo Bs
                    <span className="block text-[10px] font-mono opacity-80">
                      {formatMoneyVES(remainingVES)}
                    </span>
                  </button>
                </div>
              </div>

              {/* Formulario de Agregar Pago Personalizado */}
              <div className="space-y-3 text-xs border border-neutral-200 dark:border-neutral-800 p-3 rounded-lg bg-neutral-50/40 dark:bg-neutral-800/40">
                <span className="font-semibold text-neutral-800 dark:text-neutral-200 block">
                  Agregar Forma de Pago Personalizada:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-400 mb-1">
                      Medio de Pago
                    </label>
                    <SearchableSelect
                      value={currentMethod}
                      onChange={(e) => {
                        const m = e.target.value;
                        setCurrentMethod(m);
                        const conf = availablePaymentMethods.find(
                          (c) => c.code === m,
                        );
                        if (conf && conf.currency === "VES") {
                          setPaymentCurrencyMode("VES");
                        } else if (conf && conf.currency === "USD") {
                          setPaymentCurrencyMode("USD");
                        }
                      }}
                      className="w-full h-8 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-medium focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      {availablePaymentMethods
                        .filter((m) => m.isActive)
                        .map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.name} {m.appliesIGTF ? "[+3% IGTF]" : ""}
                          </option>
                        ))}
                    </SearchableSelect>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <div className="flex items-center gap-1.5">
                        <label className="text-neutral-600 dark:text-neutral-400">
                          Monto
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentCurrencyMode((prev) =>
                              prev === "USD" ? "VES" : "USD",
                            )
                          }
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-neutral-100 dark:bg-neutral-800 hover:bg-sky-100 dark:hover:bg-neutral-700 text-sky-800 dark:text-sky-300 border border-neutral-200 dark:border-neutral-700 transition-colors cursor-pointer"
                          title="Cambiar moneda de entrada"
                        >
                          <ArrowLeftRight className="w-2.5 h-2.5" />
                          {paymentCurrencyMode === "USD"
                            ? "USD ($)"
                            : "Bs (VES)"}
                        </button>
                      </div>
                      <span className="text-[10px] text-neutral-400 dark:text-neutral-500 font-mono">
                        {paymentCurrencyMode === "USD" ? (
                          <>
                            Equiv:{" "}
                            {formatMoneyVES(
                              (parseFormattedNumber(paymentAmountInput) ||
                                remainingUSD) * exchangeRateBCV,
                            )}
                          </>
                        ) : (
                          <>
                            Equiv:{" "}
                            {formatMoneyUSD(
                              (parseFormattedNumber(paymentAmountInput) ||
                                remainingVES) / exchangeRateBCV,
                            )}
                          </>
                        )}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={paymentAmountInput}
                      onChange={(e) => setPaymentAmountInput(e.target.value)}
                      placeholder={
                        paymentCurrencyMode === "USD"
                          ? remainingUSD > 0
                            ? remainingUSD.toFixed(2)
                            : "0.00"
                          : remainingVES > 0
                            ? remainingVES.toFixed(2)
                            : "0.00"
                      }
                      className="w-full h-8 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus-visible:ring-2 focus-visible:ring-sky-500"
                    />
                  </div>
                </div>

                {(() => {
                  const showRef = isMethodRequiringReference(currentMethod);
                  const isCasheaMethod =
                    currentMethod.toUpperCase() === "CASHEA";
                  const rawAmt = parseFormattedNumber(paymentAmountInput);
                  const baseAmtUsd =
                    rawAmt > 0
                      ? paymentCurrencyMode === "USD"
                        ? rawAmt
                        : rawAmt / exchangeRateBCV
                      : remainingUSD;

                  const handleVerifyCashea = async () => {
                    const docVal =
                      casheaCustomerDoc.trim() ||
                      (customerDocNumber &&
                      customerDocNumber !== "99999999" &&
                      customerDocNumber !== "00000000"
                        ? `${customerDocType || "V"}-${customerDocNumber}`
                        : "");
                    if (!docVal) {
                      toast.error(
                        "Ingrese la Cédula o RIF del cliente para validar con Cashea.",
                      );
                      return;
                    }
                    if (baseAmtUsd <= 0) {
                      toast.error("El monto a validar debe ser mayor a 0.");
                      return;
                    }

                    setCasheaVerifying(true);
                    setCasheaVerifiedMsg(null);
                    try {
                      const res = await fetch("/api/pos/cashea/verify-order", {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                          ...(token
                            ? { Authorization: `Bearer ${token}` }
                            : {}),
                        },
                        body: JSON.stringify({
                          branchId: activeBranchId || null,
                          amountUsd: Number(baseAmtUsd.toFixed(2)),
                          customerDocument: docVal,
                          externalOrderCode: casheaOrderCode.trim() || null,
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok) {
                        toast.error(
                          json?.error?.message ||
                            "No se pudo validar la orden con Cashea.",
                        );
                        return;
                      }
                      const refCode =
                        json.data?.referenceNumber || json.data?.orderId;
                      if (refCode && casheaStatus?.autoConfirmOnPos !== false) {
                        setPaymentRefInput(refCode);
                      }
                      setCasheaVerifiedMsg(
                        json.data?.message || `Orden ${refCode} verificada.`,
                      );
                      toast.success(
                        json.data?.message ||
                          "Orden Cashea verificada con éxito.",
                      );
                    } catch {
                      toast.error("Error de red al validar con Cashea API.");
                    } finally {
                      setCasheaVerifying(false);
                    }
                  };

                  return (
                    <>
                      {isCasheaMethod && casheaStatus?.isEnabled && (
                        <div className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20 space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-amber-800 dark:text-amber-300">
                              Validación API Cashea ({casheaStatus.environment})
                            </span>
                            <span className="text-neutral-600 dark:text-neutral-400 font-mono">
                              Inicial ref. {casheaStatus.downPaymentPercent}% •{" "}
                              {casheaStatus.installmentsCount} cuotas
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={casheaCustomerDoc}
                              onChange={(e) => {
                                setCasheaCustomerDoc(e.target.value);
                                setCasheaVerifiedMsg(null);
                              }}
                              placeholder={
                                customerDocNumber &&
                                customerDocNumber !== "99999999" &&
                                customerDocNumber !== "00000000"
                                  ? `${customerDocType || "V"}-${customerDocNumber}`
                                  : "Cédula / RIF cliente (ej. V-12345678)"
                              }
                              className="w-full h-8 px-2 border border-amber-300 dark:border-amber-800 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                            />
                            <input
                              type="text"
                              value={casheaOrderCode}
                              onChange={(e) => {
                                setCasheaOrderCode(e.target.value);
                                setCasheaVerifiedMsg(null);
                              }}
                              placeholder="Código / Orden Cashea (Opcional en Sandbox)"
                              className="w-full h-8 px-2 border border-amber-300 dark:border-amber-800 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleVerifyCashea}
                              disabled={casheaVerifying}
                              className="h-7 px-2.5 text-[11px] border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200"
                            >
                              {casheaVerifying
                                ? "Validando con Cashea..."
                                : "Validar Orden Cashea API"}
                            </Button>
                            {casheaVerifiedMsg && (
                              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 truncate">
                                {casheaVerifiedMsg}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {showRef && (
                        <div>
                          <label className="block text-neutral-600 dark:text-neutral-400 mb-1">
                            Número de Referencia / Lote Bancario{" "}
                            <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={paymentRefInput}
                            onChange={(e) => setPaymentRefInput(e.target.value)}
                            placeholder="Últimos 4 o 6 dígitos del lote o confirmación"
                            className="w-full h-8 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus-visible:ring-2 focus-visible:ring-sky-500"
                          />
                        </div>
                      )}
                    </>
                  );
                })()}

                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => {
                      const parsed = parseFormattedNumber(paymentAmountInput);
                      const isVES = paymentCurrencyMode === "VES";
                      const amt =
                        parsed > 0
                          ? parsed
                          : isVES
                            ? remainingVES
                            : remainingUSD;
                      handleAddPayment(
                        currentMethod,
                        amt,
                        isVES,
                        paymentRefInput,
                      );
                    }}
                    disabled={remainingUSD <= 0.01 && !paymentAmountInput}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Agregar Pago
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => {
                      if (paymentCurrencyMode === "VES") {
                        handleAddPayment(
                          currentMethod,
                          remainingVES,
                          true,
                          paymentRefInput,
                        );
                      } else {
                        handleAddPayment(
                          currentMethod,
                          remainingUSD,
                          false,
                          paymentRefInput,
                        );
                      }
                    }}
                    disabled={remainingUSD <= 0.01}
                    className="text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                  >
                    Pagar Restante Total ({formatMoneyUSD(remainingUSD)} /{" "}
                    {formatMoneyVES(remainingVES)})
                  </Button>
                </div>
              </div>

              {/* Lista de Pagos Agregados */}
            </div>

            {/* Columna Derecha: Modalidad de Entrega + Pagos Registrados */}
            <div className="lg:col-span-5 space-y-4">
              {/* Modalidad de Entrega: En Persona / Pickup / Delivery */}
              <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-bold text-neutral-600 dark:text-neutral-400 tracking-wider">
                    Modalidad de Entrega:
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: "IN_STORE", label: "En Persona" },
                        { id: "PICKUP", label: "Pickup" },
                        { id: "DELIVERY", label: "Delivery" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFulfillmentType(opt.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer focus-visible:ring-2 ${
                          fulfillmentType === opt.id
                            ? "bg-sky-600 text-white"
                            : "bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {fulfillmentType === "PICKUP" && (
                  <div className="grid grid-cols-1 gap-2 pt-1">
                    <input
                      type="text"
                      value={deliveryPhone}
                      onChange={(e) => setDeliveryPhone(e.target.value)}
                      placeholder="Teléfono de contacto (Pickup)"
                      className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                    />
                    <input
                      type="text"
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Quién retira / Hora estimada"
                      className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                    />
                  </div>
                )}

                {fulfillmentType === "DELIVERY" && (
                  <div className="grid grid-cols-1 gap-2 pt-1">
                    <input
                      type="text"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={
                        customerAddress
                          ? `Dirección * (Defecto: ${customerAddress})`
                          : "Dirección exacta de entrega *"
                      }
                      className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={deliveryPhone}
                        onChange={(e) => setDeliveryPhone(e.target.value)}
                        placeholder="Teléfono receptor"
                        className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                      />
                      <input
                        type="text"
                        value={deliveryDriverName}
                        onChange={(e) => setDeliveryDriverName(e.target.value)}
                        placeholder="Motorizado (Opcional)"
                        className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                      />
                    </div>
                    <input
                      type="text"
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Punto de referencia / Indicaciones"
                      className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                    />
                    <div className="space-y-2 pt-1 border-t border-neutral-200 dark:border-neutral-700">
                      <SearchableSelect
                        value={deliveryFeeMode}
                        onChange={(e) =>
                          setDeliveryFeeMode(
                            e.target.value as
                              | "NONE"
                              | "INCLUDED_IN_INVOICE"
                              | "PAY_ON_DELIVERY",
                          )
                        }
                      >
                        <option value="NONE">
                          Delivery sin costo adicional
                        </option>
                        <option value="INCLUDED_IN_INVOICE">
                          Incluir costo de Delivery en factura
                        </option>
                        <option value="PAY_ON_DELIVERY">
                          Cancelar Delivery al entregar
                        </option>
                      </SearchableSelect>

                      {deliveryFeeMode !== "NONE" && (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={deliveryFeeUsdInput}
                            onChange={(e) =>
                              setDeliveryFeeUsdInput(e.target.value)
                            }
                            placeholder="Costo Delivery ($ USD)"
                            className="w-full h-8 px-2.5 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200"
                          />
                          <span className="text-[10px] font-mono text-neutral-500 whitespace-nowrap">
                            {formatMoneyVES(
                              parsedDeliveryFeeUSD * exchangeRateBCV,
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Lista de Pagos Agregados */}
              <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/40 dark:bg-neutral-800/30 space-y-2">
                <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 block">
                  Pagos Registrados ({payments.length}):
                </span>
                {payments.length === 0 ? (
                  <div className="bg-sky-50/60 dark:bg-sky-950/30 p-4 rounded-lg border border-sky-200 dark:border-sky-800 flex items-center justify-between gap-4">
                    No se han registrado pagos aún
                  </div>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {payments.map((p, idx) => (
                      <div
                        key={idx}
                        className="bg-white dark:bg-neutral-900 p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs whitespace-nowrap truncate">
                              {p.methodName || p.method}
                            </span>
                          </div>
                          {(p.referenceNumber ||
                            isMethodRequiringReference(p.method)) && (
                            <div className="flex items-center gap-1.5 min-w-0">
                              {p.referenceNumber ? (
                                <span className="font-mono text-[11px] text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded whitespace-nowrap truncate">
                                  Ref: {p.referenceNumber}
                                </span>
                              ) : (
                                <span className="text-[10px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 rounded whitespace-nowrap">
                                  Sin Referencia
                                </span>
                              )}
                              {isMethodRequiringReference(p.method) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickRefPrompt({
                                      isOpen: true,
                                      method: p.method,
                                      methodName: p.methodName || p.method,
                                      amountUSD: p.amountUSD,
                                      amountVES: p.amountVES,
                                      isVES: false,
                                      refValue: p.referenceNumber || "",
                                      isEditingPaymentIndex: idx,
                                    });
                                  }}
                                  className="text-neutral-400 hover:text-sky-600 dark:hover:text-sky-400 p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0 focus-visible:ring-2"
                                  title="Editar o agregar número de referencia"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                          {p.appliesIGTF && (
                            <div className="flex items-center min-w-0">
                              <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded whitespace-nowrap">
                                +IGTF 3%: {formatMoneyUSD(p.igtfAmountUSD)}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="flex flex-col items-end leading-tight">
                            <span className="font-mono font-bold text-xs text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                              {formatMoneyUSD(p.amountUSD)}
                            </span>
                            <span className="font-mono text-[10px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                              {formatMoneyVES(p.amountVES)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removePayment(idx)}
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 transition-colors cursor-pointer shrink-0 focus-visible:ring-2"
                            title="Eliminar este pago"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal Prompt para Captura / Edición de Referencia de Pago */}
      <Modal
        isOpen={quickRefPrompt.isOpen}
        onClose={() =>
          setQuickRefPrompt({
            isOpen: false,
            method: "",
            methodName: "",
            amountUSD: 0,
            amountVES: 0,
            isVES: false,
            refValue: "",
          })
        }
        title={
          quickRefPrompt.isEditingPaymentIndex !== undefined
            ? "Editar Referencia"
            : "Referencia de Pago Requerida"
        }
        icon={<CreditCard className="w-4 h-4 text-sky-600 dark:text-sky-400" />}
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() =>
                setQuickRefPrompt({
                  isOpen: false,
                  method: "",
                  methodName: "",
                  amountUSD: 0,
                  amountVES: 0,
                  isVES: false,
                  refValue: "",
                })
              }
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              type="button"
              onClick={handleConfirmQuickRef}
              className="font-bold"
            >
              <Check className="w-3.5 h-3.5 mr-1" />
              Confirmar
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="p-2.5 bg-sky-50 dark:bg-sky-950/40 border border-sky-100 dark:border-sky-800 rounded-lg text-sky-900 dark:text-sky-200">
            <div className="font-semibold">{quickRefPrompt.methodName}</div>
            <div className="text-[11px] font-mono text-sky-700 dark:text-sky-300">
              Monto: {formatMoneyUSD(quickRefPrompt.amountUSD)} (
              {formatMoneyVES(quickRefPrompt.amountVES)})
            </div>
          </div>

          <div>
            <label className="block text-neutral-700 dark:text-neutral-300 font-semibold mb-1">
              Número de Referencia / Lote / Aprobación *
            </label>
            <input
              type="text"
              autoFocus
              value={quickRefPrompt.refValue}
              onChange={(e) =>
                setQuickRefPrompt((prev) => ({
                  ...prev,
                  refValue: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleConfirmQuickRef();
                }
              }}
              placeholder="Ej: 489201 ó 1234"
              className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-sm bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
            />
            <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-1">
              Presione Enter para confirmar o Esc para cancelar
            </p>
          </div>
        </div>
      </Modal>

      {/* Modal: Registrar Nuevo Cliente */}
      <Modal
        isOpen={isNewCustomerModalOpen}
        zIndex="z-[60]"
        onClose={() => setIsNewCustomerModalOpen(false)}
        title="Registrar Nuevo Cliente"
        icon={
          <UserPlus className="w-5 h-5 text-neutral-800 dark:text-neutral-200" />
        }
        size="md"
      >
        <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
          {newCustomerError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-300">
              {newCustomerError}
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Tipo
              </label>
              <SearchableSelect
                value={newCustomerDocType}
                onChange={(e) => setNewCustomerDocType(e.target.value as any)}
                className="w-full h-9 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              >
                <option value="V">V - Venezolano</option>
                <option value="E">E - Extranjero</option>
                <option value="J">J - Jurídico</option>
                <option value="G">G - Gubernamental</option>
                <option value="P">P - Pasaporte</option>
              </SearchableSelect>
            </div>
            <div className="col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300">
                  Cédula / RIF *
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePosLookupRif()}
                    disabled={isLookingUpPosRif || !newCustomerDocNumber.trim()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 disabled:opacity-50 cursor-pointer"
                    title="Validar formato Módulo 11 y autocompletar desde el directorio interno"
                  >
                    {isLookingUpPosRif ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    <span>Autocompletar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const clean =
                        `${newCustomerDocType}${newCustomerDocNumber}`
                          .replace(/[^A-Za-z0-9]/g, "")
                          .toUpperCase();
                      window.open(
                        `https://contribuyente.seniat.gob.ve/BuscaRif/BuscaRif.jsp?p_rif=${clean}`,
                        "_blank",
                        "width=780,height=580,scrollbars=yes",
                      );
                    }}
                    disabled={!newCustomerDocNumber.trim()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 disabled:opacity-50 cursor-pointer"
                    title="Verificar en portal oficial SENIAT"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>SENIAT</span>
                  </button>
                </div>
              </div>
              <input
                type="text"
                required
                value={newCustomerDocNumber}
                onChange={(e) => {
                  const raw = e.target.value;
                  const cleanUpper = raw.trim().toUpperCase();
                  const match = cleanUpper.match(
                    /^([VEJGP])[- ]?(\d+[-]?\d*)$/,
                  );
                  if (match) {
                    setNewCustomerDocType(match[1] as any);
                    setNewCustomerDocNumber(match[2].replace(/[^0-9]/g, ""));
                    handlePosLookupRif(
                      `${match[1]}${match[2].replace(/[^0-9]/g, "")}`,
                    );
                  } else {
                    setNewCustomerDocNumber(raw);
                  }
                }}
                onBlur={() => {
                  const clean = newCustomerDocNumber.replace(/[^0-9]/g, "");
                  if (clean.length >= 7 && !newCustomerName.trim()) {
                    handlePosLookupRif(`${newCustomerDocType}${clean}`);
                  }
                }}
                placeholder="Ej: 18222333 ó J-30555666-0"
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              />
            </div>
          </div>

          {posRifDiagnostic && (
            <div
              className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                posRifDiagnostic.source === "existing_customer" ||
                posRifDiagnostic.source === "existing_supplier" ||
                posRifDiagnostic.source === "external_api"
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : posRifDiagnostic.isValidChecksum
                    ? "bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200"
                    : "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200"
              }`}
            >
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                {posRifDiagnostic.isValidChecksum ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <span className="truncate">{posRifDiagnostic.message}</span>
              </div>
            </div>
          )}

          <div>
            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Nombre o Razón Social *
            </label>
            <input
              type="text"
              required
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="Ej: Juan Carlos Mendoza / Inversiones ABC C.A."
              className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Teléfono
              </label>
              <input
                type="text"
                value={newCustomerPhone}
                onChange={(e) => setNewCustomerPhone(e.target.value)}
                placeholder="Ej: 0414-1234567"
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Correo Electrónico
              </label>
              <input
                type="email"
                value={newCustomerEmail}
                onChange={(e) => setNewCustomerEmail(e.target.value)}
                placeholder="cliente@ejemplo.com"
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Dirección Fiscal
            </label>
            <input
              type="text"
              value={newCustomerAddress}
              onChange={(e) => setNewCustomerAddress(e.target.value)}
              placeholder="Ej: Av. Francisco de Miranda, Caracas"
              className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            />
          </div>

          <div className="pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={newCustomerIsSpecialTaxpayer}
                onChange={(e) =>
                  setNewCustomerIsSpecialTaxpayer(e.target.checked)
                }
                className="rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus:ring-sky-500 bg-white dark:bg-neutral-800"
              />
              <span>Contribuyente Especial SENIAT (Sujeto a retención)</span>
            </label>
          </div>

          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsNewCustomerModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={isCreatingCustomer}>
              {isCreatingCustomer ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5 mr-1.5" />
                  Guardar y Asociar a Venta
                </>
              )}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal de Búsqueda y Selección de Cliente */}
      <Modal
        isOpen={isCustomerSearchModalOpen}
        onClose={() => setIsCustomerSearchModalOpen(false)}
        title="Buscar y Seleccionar Cliente"
        subtitle="Asigne el cliente a la venta actual o modifique sus datos fiscales"
        size="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetToConsumerFinal}
              className="text-neutral-700 dark:text-neutral-300"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              Consumidor Final
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCustomerSearchModalOpen(false)}
              >
                Cerrar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setIsCustomerSearchModalOpen(false);
                  toast.success(`Cliente asignado: ${customerName}`);
                }}
              >
                Listo
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Barra de Búsqueda y Acción Nuevo */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500" />
              <input
                type="text"
                autoFocus
                value={customerSearchQuery}
                onChange={(e) => setCustomerSearchQuery(e.target.value)}
                placeholder="Buscar cliente por Cédula, RIF, Nombre o Teléfono..."
                className="w-full h-10 pl-9 pr-8 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {isSearchingCustomer && (
                <Loader2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500 animate-spin" />
              )}
            </div>
            <Button
              size="sm"
              type="button"
              onClick={() => {
                setNewCustomerName(customerSearchQuery);
                setPosRifDiagnostic(null);
                setIsNewCustomerModalOpen(true);
              }}
              className="h-10 px-3 text-xs whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 mr-1.5" />+ Nuevo Cliente
            </Button>
          </div>

          {/* Resultados de Búsqueda */}
          {customerSearchQuery.trim() && (
            <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/40">
              {customerSearchResults.length === 0 ? (
                <div className="p-4 text-center text-xs text-neutral-500 dark:text-neutral-400">
                  {isSearchingCustomer ? (
                    "Buscando clientes..."
                  ) : (
                    <div className="space-y-2">
                      <p>
                        No se encontraron clientes registrados con esa búsqueda.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        onClick={() => {
                          setNewCustomerName(customerSearchQuery);
                          setNewCustomerDocNumber("");
                          setPosRifDiagnostic(null);
                          setIsNewCustomerModalOpen(true);
                        }}
                      >
                        <UserPlus className="w-3.5 h-3.5 mr-1" />
                        Registrar como nuevo cliente
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                customerSearchResults.map((cust) => {
                  const isBlocked = Boolean(
                    cust.isBlocked ||
                    cust.is_blocked ||
                    cust.status === "BLOCKED",
                  );
                  const blockReason = cust.blockReason || cust.block_reason;
                  const isSelected = selectedCustomerId === cust.id;

                  return (
                    <div
                      key={cust.id}
                      className={`p-3 flex items-center justify-between gap-3 text-xs transition-colors ${
                        isSelected
                          ? "bg-sky-50 dark:bg-sky-950/40 border-l-4 border-sky-500"
                          : isBlocked
                            ? "bg-red-50/50 dark:bg-red-950/20"
                            : "hover:bg-neutral-100/70 dark:hover:bg-neutral-800/50"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                            {cust.name}
                          </span>
                          {cust.isSpecialTaxpayer && (
                            <Badge variant="info">Esp.</Badge>
                          )}
                          {isBlocked && (
                            <Badge variant="danger">Bloqueado</Badge>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {cust.docType}-{cust.docNumber}{" "}
                          {cust.phone ? `• ${cust.phone}` : ""}
                        </div>
                        {isBlocked && blockReason && (
                          <div className="text-[11px] text-red-600 dark:text-red-400 font-medium mt-0.5">
                            Motivo: {blockReason}
                          </div>
                        )}
                      </div>

                      <Button
                        size="sm"
                        variant={isSelected ? "primary" : "outline"}
                        disabled={isBlocked}
                        type="button"
                        onClick={() => handleSelectCustomer(cust)}
                        className="h-8 text-xs shrink-0"
                      >
                        {isSelected ? (
                          <>
                            <Check className="w-3.5 h-3.5 mr-1" />
                            Seleccionado
                          </>
                        ) : (
                          "Seleccionar"
                        )}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Datos Fiscales Rápidos del Cliente de la Venta */}
          <div className="p-3 bg-neutral-100/70 dark:bg-neutral-800/40 rounded-lg border border-neutral-200 dark:border-neutral-700/60 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 uppercase tracking-wider">
                Datos Fiscales para el Comprobante
              </span>
              {selectedCustomerId && (
                <Badge variant="info" className="text-[10px]">
                  Cliente Registrado
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Tipo Doc
                </label>
                <SearchableSelect
                  value={customerDocType}
                  onChange={(e) => setCustomerDocType(e.target.value as any)}
                  className="w-full h-8 px-2 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                >
                  <option value="V">V - Venezolano</option>
                  <option value="E">E - Extranjero</option>
                  <option value="J">J - Jurídico</option>
                  <option value="G">G - Gubernamental</option>
                  <option value="P">P - Pasaporte</option>
                </SearchableSelect>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Cédula / RIF
                </label>
                <input
                  type="text"
                  value={customerDocNumber}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const cleanUpper = raw.trim().toUpperCase();
                    const match = cleanUpper.match(
                      /^([VEJGP])[- ]?(\d+[-]?\d*)$/,
                    );
                    if (match) {
                      setCustomerDocType(match[1] as any);
                      setCustomerDocNumber(match[2].replace(/[^0-9]/g, ""));
                    } else {
                      setCustomerDocNumber(raw);
                    }
                  }}
                  placeholder="Doc / RIF"
                  className="w-full h-8 px-2.5 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Nombre o Razón Social
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nombre o Razón Social"
                  className="w-full h-8 px-2.5 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                Dirección Fiscal (Opcional)
              </label>
              <input
                type="text"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="Ej: Av. Francisco de Miranda, Caracas"
                className="w-full h-8 px-2.5 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal de Ticket Fiscal Emitido / Ticket de Venta */}
      <FiscalInvoiceModal
        isOpen={isInvoiceModalOpen}
        data={invoiceTicketData}
        onClose={() => setIsInvoiceModalOpen(false)}
        isFiscal={isFiscal}
        printerType={activeShift?.ticketPrinterType}
        printerName={activeShift?.ticketPrinterName}
      />

      {/* Modal de Pregunta: ¿Desea imprimir un ticket de venta? (Modo No Fiscal) */}
      <Modal
        isOpen={showPrintPromptModal}
        onClose={() => setShowPrintPromptModal(false)}
        title="¿Imprimir Ticket de Venta?"
        subtitle="Venta completada en modo no fiscal"
        icon={<Printer className="w-5 h-5 text-sky-600 dark:text-sky-400" />}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowPrintPromptModal(false)}
            >
              No Imprimir
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setShowPrintPromptModal(false);
                setIsInvoiceModalOpen(true);
              }}
            >
              <Printer className="w-4 h-4 mr-1.5" />
              Imprimir Ticket
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 space-y-1">
            <p>
              La venta ha sido registrada exitosamente y el inventario fue
              actualizado.
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              ¿Desea imprimir el comprobante de entrega para el cliente o
              continuar con la siguiente transacción?
            </p>
          </div>
        </div>
      </Modal>

      {/* Modal: Verificación y Auditoría del Carrito de Compras */}
      <Modal
        isOpen={isCartReviewModalOpen}
        onClose={() => setIsCartReviewModalOpen(false)}
        title="Verificación Detallada del Carrito de Compras"
        subtitle={`${cart.length} líneas de producto • ${cart.reduce((s, i) => s + i.quantity, 0)} unidades • Tasa BCV: Bs. ${formatExchangeRate(exchangeRateBCV, 2)}`}
        icon={<ListChecks className="w-5 h-5 text-sky-600 dark:text-sky-400" />}
        size="4xl"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <div>
              {cart.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={async () => {
                    const confirmed = await showClearCartAlert();
                    if (confirmed) {
                      setCart([]);
                      setIsCartReviewModalOpen(false);
                    }
                  }}
                  className="text-red-600 dark:text-red-400 border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Vaciar Carrito
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsCartReviewModalOpen(false)}
              >
                Volver a la Caja
              </Button>
              <Button
                size="sm"
                disabled={cart.length === 0}
                onClick={() => {
                  setIsCartReviewModalOpen(false);
                  setPayments([]);
                  setIsPaymentModalOpen(true);
                }}
              >
                <CreditCard className="w-4 h-4 mr-1.5" />
                Proceder al Cobro ({formatMoneyUSD(subtotalBeforeIGTF)})
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {cart.length === 0 ? (
            <div className="py-12 text-center text-neutral-400 dark:text-neutral-500 flex flex-col items-center">
              <ShoppingCart className="w-10 h-10 mb-2 stroke-1 text-neutral-300 dark:text-neutral-600" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                El carrito está vacío
              </p>
              <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
                Agregue productos desde el catálogo para visualizarlos y
                auditarlos aquí.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-neutral-200 dark:border-neutral-800 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-semibold uppercase text-[10px] tracking-wider sticky top-0 border-b border-neutral-200 dark:border-neutral-700">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3">Producto</th>
                    <th className="py-2.5 px-3 text-center">Cant.</th>
                    <th className="py-2.5 px-3 text-right">P. Unit ($)</th>
                    <th className="py-2.5 px-3 text-right">P. Unit (Bs.)</th>
                    <th className="py-2.5 px-3 text-center">IVA</th>
                    <th className="py-2.5 px-3 text-right">Subtotal ($)</th>
                    <th className="py-2.5 px-3 text-right">Total ($)</th>
                    <th className="py-2.5 px-3 text-right">Total (Bs.)</th>
                    <th className="py-2.5 px-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {cart.map((item, idx) => {
                    const unitPriceVES = item.unitPrice * exchangeRateBCV;
                    const totalVES = item.total * exchangeRateBCV;
                    const itemKey = `${item.productId}-${item.presentationId || "base"}-${idx}`;
                    const prod = products.find((p) => p.id === item.productId);
                    const presObj =
                      prod?.presentations?.find(
                        (pr) => pr.id === (item.presentationId || null),
                      ) || null;
                    const isFractionalItem = prod
                      ? isFractionalProductOrPresentation(prod, presObj)
                      : false;
                    const tracksInventory = prod
                      ? prod.tracksInventory !== false &&
                        prod.productType !== "kit"
                      : true;
                    const availableStock = prod?.stock ?? 0;
                    const totalCommittedUnits = cart
                      .filter((i) => i.productId === item.productId)
                      .reduce(
                        (s, i) => s + i.quantity * (i.multiplier || 1),
                        0,
                      );
                    const isNegative =
                      tracksInventory && totalCommittedUnits > availableStock;

                    return (
                      <tr
                        key={itemKey}
                        className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors"
                      >
                        <td className="py-2 px-3 font-mono text-neutral-400 dark:text-neutral-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-mono font-medium text-neutral-700 dark:text-neutral-300">
                          {item.sku}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                            <span>{item.name}</span>
                            {item.presentationName && (
                              <span className="text-[10px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.2 rounded border border-emerald-200 dark:border-emerald-800">
                                x{item.multiplier || 1}
                              </span>
                            )}
                          </div>
                          {item.addons && item.addons.length > 0 && (
                            <div className="space-y-0.5 mt-1 pl-2 border-l-2 border-sky-300 dark:border-sky-700">
                              {item.addons.map((ad, adIdx) => (
                                <div
                                  key={adIdx}
                                  className="text-[11px] text-sky-700 dark:text-sky-400"
                                >
                                  + {ad.quantity > 1 ? `${ad.quantity}x ` : ""}
                                  {ad.name} (
                                  {ad.priceUsd > 0
                                    ? `+${formatMoneyUSD(ad.priceUsd * ad.quantity)}`
                                    : "Sin costo"}
                                  )
                                </div>
                              ))}
                            </div>
                          )}
                          {isNegative && (
                            <div className="flex items-center gap-1 mt-0.5">
                              <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                                Stock neg (
                                {availableStock - totalCommittedUnits})
                              </span>
                              {item.isNegativeStockAuthorized && (
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1 py-0.2 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-0.5 font-medium">
                                  <ShieldCheck className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                  {item.supervisorApprovedBy || "Autorizado"}
                                </span>
                              )}
                            </div>
                          )}
                          {item.requiresAuthorization && (
                            <div className="flex items-center gap-1 mt-0.5">
                              {item.isPresentationAuthorized ? (
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.2 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-0.5 font-medium">
                                  <ShieldCheck className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                  Pres. Autorizada (
                                  {item.supervisorApprovedBy || "Supervisor"})
                                </span>
                              ) : (
                                <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800 flex items-center gap-0.5">
                                  <ShieldCheck className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                                  Req. Autorización
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQty(
                                  item.productId,
                                  item.presentationId,
                                  -1,
                                )
                              }
                              className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-7 text-center font-mono font-bold text-neutral-900 dark:text-neutral-100">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQty(
                                  item.productId,
                                  item.presentationId,
                                  1,
                                )
                              }
                              className="w-5 h-5 rounded bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-800 dark:text-neutral-200">
                          {formatMoneyUSD(item.unitPrice)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-500 dark:text-neutral-400">
                          {formatMoneyVES(unitPriceVES)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="flex flex-col items-center">
                            <Badge
                              variant={
                                item.taxRatePercent === 0 ? "neutral" : "info"
                              }
                            >
                              {item.taxRatePercent === 0
                                ? "Exento"
                                : `${item.taxRatePercent}%`}
                            </Badge>
                            {item.taxRatePercent > 0 && (
                              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">
                                +{formatMoneyUSD(item.taxAmount)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-800 dark:text-neutral-200">
                          {formatMoneyUSD(item.subtotal)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-neutral-900 dark:text-neutral-100">
                          {formatMoneyUSD(item.total)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-sky-700 dark:text-sky-400">
                          {formatMoneyVES(totalVES)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              removeFromCart(
                                item.productId,
                                item.presentationId,
                              )
                            }
                            className="text-neutral-400 hover:text-red-600 dark:hover:text-red-400 p-1 rounded cursor-pointer"
                            title="Eliminar del carrito"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Resumen Fiscal / Totales */}
          {cart.length > 0 && (
            <div className="bg-neutral-50 dark:bg-neutral-800/60 p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-neutral-500 dark:text-neutral-400 block">
                  Base Exenta:
                </span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                  {formatMoneyUSD(baseExempt)}
                </span>
                <span className="text-[10px] text-neutral-400 dark:text-neutral-500 font-mono block">
                  {formatMoneyVES(baseExempt * exchangeRateBCV)}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 dark:text-neutral-400 block">
                  Base Imponible (16%):
                </span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                  {formatMoneyUSD(baseTaxable)}
                </span>
                <span className="text-[10px] text-neutral-400 dark:text-neutral-500 font-mono block">
                  {formatMoneyVES(baseTaxable * exchangeRateBCV)}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 dark:text-neutral-400 block">
                  IVA Acumulado:
                </span>
                <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 text-sm">
                  {formatMoneyUSD(taxAmount)}
                </span>
                <span className="text-[10px] text-neutral-400 dark:text-neutral-500 font-mono block">
                  {formatMoneyVES(taxAmount * exchangeRateBCV)}
                </span>
              </div>
              <div className="bg-white dark:bg-neutral-900 p-2.5 rounded-lg border border-sky-200 dark:border-sky-800">
                <span className="text-sky-800 dark:text-sky-300 font-semibold block">
                  Total General:
                </span>
                <span className="font-mono font-extrabold text-sky-700 dark:text-sky-400 text-base">
                  {formatMoneyUSD(subtotalBeforeIGTF)}
                </span>
                <span className="text-xs text-sky-900 dark:text-sky-200 font-mono block font-semibold">
                  {formatMoneyVES(subtotalBeforeIGTF * exchangeRateBCV)}
                </span>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal de Autorización de Supervisor para Stock en Negativo */}
      <Modal
        isOpen={Boolean(isSupervisorModalOpen && pendingStockApproval)}
        onClose={() => {
          setIsSupervisorModalOpen(false);
          setPendingStockApproval(null);
        }}
        title="Autorización de Supervisor Requerida"
        subtitle={
          pendingStockApproval?.action === "PRESENTATION_AUTH"
            ? "Presentación de producto restringida para la venta"
            : "Venta con existencia de inventario en negativo"
        }
        icon={
          <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
        }
        size="md"
      >
        {pendingStockApproval && (
          <div className="space-y-4 text-xs">
            {pendingStockApproval.action === "PRESENTATION_AUTH" ? (
              /* Tarjeta de Resumen para Presentación Restringida */
              <div className="p-3 bg-amber-50/60 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800 space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-bold text-neutral-900 dark:text-neutral-100 block text-xs">
                      {pendingStockApproval.productName}
                    </span>
                    <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      SKU: {pendingStockApproval.sku}
                    </span>
                  </div>
                  <Badge variant="warning" className="text-[10px]">
                    Req. Autorización
                  </Badge>
                </div>

                <div className="pt-2 border-t border-amber-200/60 dark:border-amber-800/60 text-[11px] text-neutral-700 dark:text-neutral-300 space-y-1">
                  <p>
                    La presentación o empaque{" "}
                    <strong>
                      {pendingStockApproval.presentationName || "seleccionada"}
                    </strong>{" "}
                    (x{pendingStockApproval.multiplier || 1}) está configurada
                    para requerir autorización expresa de supervisor antes de
                    ser comercializada en caja.
                  </p>
                  <p className="text-neutral-500 dark:text-neutral-400 text-[10px]">
                    Por favor, solicite a un supervisor que ingrese sus
                    credenciales para autorizar el despacho.
                  </p>
                </div>
              </div>
            ) : (
              /* Tarjeta de Resumen de Stock */
              <div className="p-3 bg-amber-50/60 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800 space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-bold text-neutral-900 dark:text-neutral-100 block text-xs">
                      {pendingStockApproval.productName}
                    </span>
                    <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      SKU: {pendingStockApproval.sku}
                    </span>
                  </div>
                  <Badge variant="warning" className="text-[10px]">
                    Déficit: -{pendingStockApproval.deficit}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-amber-200/60 dark:border-amber-800/60 text-[11px]">
                  <div>
                    <span className="text-neutral-500 dark:text-neutral-400 block">
                      Almacén de la Caja:
                    </span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                      {activeShift?.warehouseName || "Almacén Principal"}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-500 dark:text-neutral-400 block">
                      Existencia Actual:
                    </span>
                    <span
                      className={`font-mono font-bold ${pendingStockApproval.availableStock <= 0 ? "text-red-600 dark:text-red-400" : "text-neutral-800 dark:text-neutral-200"}`}
                    >
                      {pendingStockApproval.availableStock} unidades
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-500 dark:text-neutral-400 block">
                      Cantidad a Vender:
                    </span>
                    <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100">
                      {pendingStockApproval.targetQty} unidades
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-500 dark:text-neutral-400 block">
                      Saldo Resultante:
                    </span>
                    <span className="font-mono font-bold text-red-600 dark:text-red-400">
                      {pendingStockApproval.availableStock -
                        pendingStockApproval.targetQty}{" "}
                      unidades
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Opción rápida si el usuario actual es Administrador o Supervisor con nivel para autorizar */}
            {canAuthorizeOperations(user?.role, user?.permissions) ? (
              <div className="p-3 bg-sky-50 dark:bg-sky-950/30 rounded-lg border border-sky-200 dark:border-sky-800 space-y-2">
                <p className="text-[11px] text-sky-800 dark:text-sky-300">
                  Su sesión actual posee rango de{" "}
                  <strong>{user?.role || "Administrador / Supervisor"}</strong>{" "}
                  con nivel para autorizar operaciones. Puede autorizar esta
                  venta inmediatamente:
                </p>
                <Button
                  type="button"
                  variant="primary"
                  disabled={isAuthorizingSupervisor}
                  onClick={() => handleConfirmSupervisorApproval(true)}
                  className="w-full flex items-center justify-center gap-1.5 py-2"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>
                    {isAuthorizingSupervisor
                      ? "Autorizando..."
                      : "Autorizar como Administrador / Supervisor"}
                  </span>
                </Button>
                <div className="relative my-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-sky-200 dark:border-sky-800"></div>
                  </div>
                  <div className="relative flex justify-center text-[10px] uppercase text-sky-500 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 px-2 font-medium">
                    O ingresar credenciales de otro supervisor
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                  Las autorizaciones deben ser aprobadas exclusivamente por un
                  usuario que sea <strong>Administrador</strong> o cuente con
                  nivel de <strong>Supervisor</strong> autorizado. Ingrese a
                  continuación las credenciales del autorizador.
                </p>
              </div>
            )}

            {/* Formulario de Credenciales de Supervisor */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleConfirmSupervisorApproval(false);
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Usuario o Correo del Supervisor *
                </label>
                <input
                  type="text"
                  value={supervisorUsername}
                  onChange={(e) => setSupervisorUsername(e.target.value)}
                  placeholder="ej: supervisor / admin@empresa.com"
                  className="w-full h-9 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-xs text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
                  required={
                    !canAuthorizeOperations(user?.role, user?.permissions)
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Contraseña del Supervisor *
                </label>
                <input
                  type="password"
                  value={supervisorPassword}
                  onChange={(e) => setSupervisorPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-9 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-xs text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
                  required={
                    !canAuthorizeOperations(user?.role, user?.permissions)
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Motivo u Observación (Opcional)
                </label>
                <input
                  type="text"
                  value={supervisorNotes}
                  onChange={(e) => setSupervisorNotes(e.target.value)}
                  placeholder="ej: Mercancía física disponible pendiente por recepción"
                  className="w-full h-9 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 text-xs text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
                />
              </div>

              {supervisorAuthError && (
                <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2 rounded-lg border border-red-200 dark:border-red-800">
                  {supervisorAuthError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsSupervisorModalOpen(false);
                    setPendingStockApproval(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={
                    isAuthorizingSupervisor ||
                    !supervisorUsername.trim() ||
                    !supervisorPassword
                  }
                >
                  {isAuthorizingSupervisor ? "Validando..." : "Autorizar Venta"}
                </Button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Modal de Selección de Presentaciones */}
      <Modal
        isOpen={Boolean(
          isPresentationModalOpen && selectedProductForPresentation,
        )}
        onClose={() => {
          setIsPresentationModalOpen(false);
          setSelectedProductForPresentation(null);
          setPresentationModalError(null);
        }}
        title="Seleccionar Presentación"
        subtitle={
          selectedProductForPresentation
            ? `${selectedProductForPresentation.name} • SKU: ${selectedProductForPresentation.sku}`
            : ""
        }
        icon={<Package className="w-5 h-5 text-sky-600 dark:text-sky-400" />}
        size="lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsPresentationModalOpen(false);
                setSelectedProductForPresentation(null);
                setPresentationModalError(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleConfirmAddPresentation}
              className="flex items-center gap-1.5"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>Agregar al Carrito</span>
            </Button>
          </>
        }
      >
        {selectedProductForPresentation && (
          <div className="space-y-4">
            {/* Información base del producto */}
            <div className="p-2.5 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs">
              <div>
                <span className="text-neutral-500 dark:text-neutral-400 block text-[10px] uppercase font-semibold">
                  Precio Base (Unidad)
                </span>
                <span className="font-bold text-neutral-900 dark:text-neutral-100">
                  {formatMoneyUSD(selectedProductForPresentation.priceUSD)}
                </span>
                <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 ml-1.5">
                  (
                  {formatMoneyVES(
                    selectedProductForPresentation.priceUSD * exchangeRateBCV,
                  )}
                  )
                </span>
              </div>
              <div className="text-right">
                <span className="text-neutral-500 dark:text-neutral-400 block text-[10px] uppercase font-semibold">
                  Stock en Almacén
                </span>
                <span
                  className={`font-mono font-bold ${(selectedProductForPresentation.stock ?? 0) <= 0 ? "text-amber-600 dark:text-amber-400" : "text-neutral-800 dark:text-neutral-200"}`}
                >
                  {selectedProductForPresentation.stock ?? 0} unidades base
                </span>
              </div>
            </div>

            {/* Lista de presentaciones disponibles */}
            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-2">
                Presentaciones Disponibles (
                {selectedProductForPresentation.presentations?.length || 0}):
              </label>
              <div className="space-y-2">
                {selectedProductForPresentation.presentations?.map((pres) => {
                  const isSelected = selectedPresentationId === pres.id;
                  const presPrice =
                    pres.basePrice !== null && pres.basePrice !== undefined
                      ? pres.basePrice
                      : Number(
                          (
                            selectedProductForPresentation.priceUSD *
                            (pres.multiplier || 1)
                          ).toFixed(4),
                        );
                  const presPriceVES = presPrice * exchangeRateBCV;

                  return (
                    <div
                      key={pres.id}
                      onClick={() => {
                        setSelectedPresentationId(pres.id);
                        setPresentationModalError(null);
                      }}
                      className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? "border-sky-500 bg-sky-50/50 dark:bg-sky-950/30 ring-1 ring-sky-500"
                          : "border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 bg-white dark:bg-neutral-900"
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="radio"
                          name="pos-product-presentation"
                          checked={isSelected}
                          onChange={() => {
                            setSelectedPresentationId(pres.id);
                            setPresentationModalError(null);
                          }}
                          className="mt-1 h-4 w-4 text-sky-600 border-neutral-300 dark:border-neutral-700 focus:ring-sky-500 cursor-pointer bg-white dark:bg-neutral-800"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                              {pres.name}
                            </span>
                            {pres.isDefault && (
                              <span className="text-[10px] font-semibold bg-sky-100 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-800 px-1.5 py-0.2 rounded">
                                Predeterminada
                              </span>
                            )}
                            {pres.requiresAuthorization && (
                              <span className="text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 px-1.5 py-0.2 rounded flex items-center gap-0.5">
                                <Lock className="w-2.5 h-2.5" />
                                Requiere Autorización
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 flex items-center gap-2">
                            <span>
                              Contiene:{" "}
                              <strong className="text-neutral-700 dark:text-neutral-300">
                                {pres.multiplier || 1} unidades base
                              </strong>
                            </span>
                            {pres.sku && (
                              <span>
                                • SKU:{" "}
                                <span className="font-mono">{pres.sku}</span>
                              </span>
                            )}
                            {pres.barcode && (
                              <span>
                                • Barras:{" "}
                                <span className="font-mono">
                                  {pres.barcode}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                          {formatMoneyUSD(presPrice)}
                        </div>
                        <div className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
                          {formatMoneyVES(presPriceVES)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selector de Cantidad */}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Cantidad a agregar:
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPresentationQty((q) => Math.max(1, q - 1))
                    }
                    className="w-8 h-8 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={presentationQty}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setPresentationQty(isNaN(val) ? 0 : Math.max(0, val));
                      setPresentationModalError(null);
                    }}
                    className="w-20 h-8 text-center text-xs font-bold font-mono border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  />
                  <button
                    type="button"
                    onClick={() => setPresentationQty((q) => q + 1)}
                    className="w-8 h-8 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-700 dark:text-neutral-300 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Subtotal estimado */}
              {selectedPresentationId && (
                <div className="text-right">
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400 block uppercase font-semibold">
                    Subtotal Estimado
                  </span>
                  {(() => {
                    const pres =
                      selectedProductForPresentation.presentations?.find(
                        (p) => p.id === selectedPresentationId,
                      );
                    const presPrice = pres
                      ? pres.basePrice !== null && pres.basePrice !== undefined
                        ? pres.basePrice
                        : Number(
                            (
                              selectedProductForPresentation.priceUSD *
                              (pres.multiplier || 1)
                            ).toFixed(4),
                          )
                      : 0;
                    const subTotal = presPrice * (presentationQty || 1);
                    return (
                      <div>
                        <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                          {formatMoneyUSD(subTotal)}
                        </span>
                        <span className="block text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                          {formatMoneyVES(subTotal * exchangeRateBCV)}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Mensaje de error / advertencia de autorización */}
            {presentationModalError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-700 dark:text-red-300 font-medium">
                    {presentationModalError}
                  </p>
                </div>
                {/* Botón de solicitar supervisor si la causa es falta de autorización */}
                {selectedProductForPresentation.presentations?.find(
                  (p) => p.id === selectedPresentationId,
                )?.requiresAuthorization &&
                  !canAuthorizeOperations(user?.role, user?.permissions) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleRequestSupervisorForPresentation}
                      className="w-full mt-1 border-red-300 dark:border-red-700 text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/40 flex items-center justify-center gap-1.5 text-xs"
                    >
                      <ShieldCheck className="w-4 h-4 text-red-600 dark:text-red-400" />
                      <span>Solicitar Autorización de Supervisor</span>
                    </Button>
                  )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal de Edición de Descuento por Renglón */}
      <Modal
        isOpen={Boolean(editingDiscountItem)}
        onClose={() => setEditingDiscountItem(null)}
        title="Descuento de Producto"
        icon={<Percent className="w-4 h-4 text-sky-600 dark:text-sky-400" />}
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingDiscountItem(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                if (!editingDiscountItem) return;
                handleApplyItemDiscount(
                  editingDiscountItem.productId,
                  editingDiscountItem.presentationId,
                  parseFloat(discountInputPercent) || 0,
                );
              }}
            >
              Aplicar
            </Button>
          </>
        }
      >
        {editingDiscountItem && (
          <div className="space-y-4">
            <p className="text-xs text-neutral-600 dark:text-neutral-300 font-medium">
              Producto:{" "}
              <strong className="text-neutral-900 dark:text-neutral-100">
                {editingDiscountItem.productName}
              </strong>
            </p>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Porcentaje de Descuento (0% - 100%):
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={discountInputPercent}
                  onChange={(e) => setDiscountInputPercent(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 pl-3 pr-8 text-xs font-mono font-bold border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <span className="absolute right-3 top-2.5 text-xs text-neutral-400 dark:text-neutral-500 font-bold">
                  %
                </span>
              </div>
            </div>

            {/* Atajos Rápidos */}
            <div className="space-y-1">
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-semibold uppercase">
                Atajos rápidos:
              </span>
              <div className="flex gap-1.5 flex-wrap">
                {[0, 5, 10, 15, 20, 25, 50].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountInputPercent(String(pct))}
                    className="px-2 py-1 text-[11px] font-mono rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 transition-colors cursor-pointer"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Importar Comanda de Restaurante */}
      <ImportRestaurantOrderModal
        isOpen={isImportRestaurantModalOpen}
        onClose={() => setIsImportRestaurantModalOpen(false)}
        onImportOrder={handleImportRestaurantOrder}
        token={token}
        activeBranchId={activeBranchId}
        currentImportedOrderId={importedRestaurantOrderId}
      />

      {/* Modal Buscador de Productos en Catálogo de Ventas */}
      <ProductSearchModal
        isOpen={isProductSearchModalOpen}
        onClose={() => setIsProductSearchModalOpen(false)}
        mode="pos"
        cashRegisterId={activeShift?.cashRegisterId}
        allowedDepartmentIds={allowedDepartmentIds}
        warehouseId={activeShift?.warehouseId || activeWarehouseId || undefined}
        warehouseName={activeShift?.warehouseName || "Almacén de Ventas"}
        onSelect={(prod) => {
          setIsProductSearchModalOpen(false);
          const found = visibleProducts.find((p) => p.id === prod.id);
          if (found) {
            handleSelectProduct(found);
          } else {
            handleBarcodeOrSkuScan(prod.sku || prod.barcode || prod.name);
          }
        }}
      />
      <Modal
        isOpen={qtyPromptState !== null}
        onClose={() => {
          setQtyPromptState(null);
          setQtyPromptError(null);
        }}
        title="Ingresar Peso / Cantidad"
        subtitle={
          qtyPromptState
            ? `${qtyPromptState.product.name}${qtyPromptState.presentation ? ` (${qtyPromptState.presentation.name})` : qtyPromptState.product.unitOfMeasure ? ` (${qtyPromptState.product.unitOfMeasure})` : ""}`
            : ""
        }
        size="sm"
      >
        {qtyPromptState &&
          (() => {
            const { product: qProd, presentation: qPres } = qtyPromptState;
            const unitLabel = qPres?.name || qProd.unitOfMeasure || "Unidad";
            const unitPriceUsd =
              qPres?.basePrice !== null && qPres?.basePrice !== undefined
                ? qPres.basePrice
                : Number(
                    (qProd.priceUSD * (qPres?.multiplier || 1)).toFixed(4),
                  );
            const parsedQty = parseFloat(qtyPromptInput);
            const previewTotal =
              !isNaN(parsedQty) && parsedQty > 0
                ? Number((unitPriceUsd * parsedQty).toFixed(2))
                : 0;

            const confirmQtyPrompt = (e: React.FormEvent) => {
              e.preventDefault();
              if (isNaN(parsedQty) || parsedQty <= 0) {
                setQtyPromptError("Ingrese una cantidad o peso mayor a 0.");
                return;
              }
              const finalQty = Number(parsedQty.toFixed(3));
              setQtyPromptState(null);
              setQtyPromptError(null);
              if (qProd.addons && qProd.addons.length > 0) {
                setPendingAddonsPres(qPres);
                setPendingAddonsQty(finalQty);
                setAddonsModalProduct(qProd);
              } else {
                addPresentationToCart(qProd, qPres, finalQty);
              }
            };

            return (
              <form onSubmit={confirmQtyPrompt} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    Cantidad / Peso en {unitLabel} *
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    value={qtyPromptInput}
                    onChange={(e) => {
                      setQtyPromptInput(e.target.value);
                      setQtyPromptError(null);
                    }}
                    className="w-full h-11 px-3 text-lg font-bold font-mono text-center border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    placeholder="Ej. 0.450 o 1.5"
                  />
                  {qtyPromptError && (
                    <p className="text-xs text-red-600 mt-1">
                      {qtyPromptError}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700">
                  <span className="text-neutral-600 dark:text-neutral-400">
                    Precio ({unitLabel}):{" "}
                    <strong className="font-mono text-neutral-900 dark:text-neutral-100">
                      {formatMoneyUSD(unitPriceUsd)}
                    </strong>
                  </span>
                  <span className="text-neutral-600 dark:text-neutral-400">
                    Subtotal:{" "}
                    <strong className="font-mono text-sky-600 dark:text-sky-400">
                      {formatMoneyUSD(previewTotal)}
                    </strong>
                  </span>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQtyPromptState(null);
                      setQtyPromptError(null);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" size="sm">
                    Agregar al Carrito
                  </Button>
                </div>
              </form>
            );
          })()}
      </Modal>
      <ProductAddonsSelectModal
        isOpen={addonsModalProduct !== null}
        onClose={() => setAddonsModalProduct(null)}
        productName={addonsModalProduct?.name || ""}
        basePriceUsd={
          pendingAddonsPres?.basePrice ?? addonsModalProduct?.priceUSD ?? 0
        }
        addons={addonsModalProduct?.addons || []}
        onConfirm={(selectedAddons) => {
          if (!addonsModalProduct) return;
          applyCartItem(
            addonsModalProduct,
            pendingAddonsQty,
            pendingAddonsPres,
            false,
            undefined,
            false,
            undefined,
            selectedAddons,
          );
        }}
      />

      {/* Modal Control de Impresión Fiscal */}
      <Modal
        isOpen={isFiscalControlOpen}
        onClose={() => setIsFiscalControlOpen(false)}
        title="Control de Impresión Fiscal (Turno Actual)"
        subtitle="Verifique si las facturas fiscales fueron impresas; reimprima o anule con autorización las pendientes"
        icon={<Printer className="w-5 h-5 text-sky-600" />}
        size="4xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              Mostrando facturas emitidas en este turno ({posInvoices.length})
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={fetchPosInvoices}
              disabled={loadingPosInvoices}
            >
              Actualizar
            </Button>
          </div>

          <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300">
                <tr>
                  <th className="py-2 px-3">Factura</th>
                  <th className="py-2 px-3">Cliente</th>
                  <th className="py-2 px-3 text-right">Total</th>
                  <th className="py-2 px-3">Estado Fiscal</th>
                  <th className="py-2 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {loadingPosInvoices ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-center text-neutral-500"
                    >
                      Cargando facturas...
                    </td>
                  </tr>
                ) : posInvoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-center text-neutral-500"
                    >
                      No hay facturas registradas en este turno.
                    </td>
                  </tr>
                ) : (
                  posInvoices.map((inv) => {
                    const isAnnulled = inv.status === "ANNULLED";
                    const isPrinted = Boolean(inv.fiscalPrinted);
                    return (
                      <tr
                        key={inv.id}
                        className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40"
                      >
                        <td className="py-2 px-3 font-mono font-semibold">
                          <div>{inv.invoiceNumber}</div>
                          <div className="text-[10px] text-neutral-400">
                            {new Date(inv.createdAt).toLocaleTimeString()}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium">{inv.customerName}</div>
                          <div className="text-[10px] text-neutral-400 font-mono">
                            {inv.customerDoc}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold">
                          {formatMoneyUSD(inv.totalAmount)}
                        </td>
                        <td className="py-2 px-3">
                          {isAnnulled ? (
                            <Badge variant="danger">ANULADA</Badge>
                          ) : isPrinted ? (
                            <div className="space-y-0.5">
                              <Badge variant="success">IMPRESA FISCAL</Badge>
                              {inv.fiscalPrintedAt && (
                                <div className="text-[10px] text-neutral-400">
                                  {new Date(
                                    inv.fiscalPrintedAt,
                                  ).toLocaleTimeString()}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <Badge variant="warning">NO IMPRESA</Badge>
                              {inv.fiscalPrintError && (
                                <div
                                  className="text-[10px] text-red-500 max-w-[200px] truncate"
                                  title={inv.fiscalPrintError}
                                >
                                  {inv.fiscalPrintError}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {!isAnnulled && !isPrinted ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={reprintingInvoiceId === inv.id}
                                onClick={() => handleReprintFiscal(inv)}
                                className="h-7 px-2 text-[11px]"
                              >
                                {reprintingInvoiceId === inv.id
                                  ? "Enviando..."
                                  : "Reimprimir"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => {
                                  setAnnulTargetInvoice(inv);
                                  setAnnulReason("");
                                  setAnnulAuthUser("");
                                  setAnnulAuthPass("");
                                }}
                                className="h-7 px-2 text-[11px]"
                              >
                                Anular
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-neutral-400">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* Modal Autorización para Anular Factura Fiscal No Impresa */}
      <Modal
        isOpen={Boolean(annulTargetInvoice)}
        onClose={() => setAnnulTargetInvoice(null)}
        title={`Anular Factura No Impresa (${annulTargetInvoice?.invoiceNumber || ""})`}
        subtitle="Requiere autorización de supervisor/administrador. Se revertirá el inventario descontado."
        size="md"
      >
        <form
          onSubmit={handleConfirmAnnulUnprinted}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Motivo de Anulación *
            </label>
            <input
              type="text"
              required
              placeholder="Ej: Falla de papel / error de comunicación con impresora fiscal"
              value={annulReason}
              onChange={(e) => setAnnulReason(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus-visible:ring-2"
            />
          </div>

          {!isSupervisorOrAdminRole(user?.role) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Usuario Supervisor *
                </label>
                <input
                  type="text"
                  required
                  value={annulAuthUser}
                  onChange={(e) => setAnnulAuthUser(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Contraseña Supervisor *
                </label>
                <input
                  type="password"
                  required
                  value={annulAuthPass}
                  onChange={(e) => setAnnulAuthPass(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
            </div>
          ) : (
            <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
              Tu usuario ({user?.fullName}) tiene rango de
              Supervisor/Administrador para autorizar esta anulación.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAnnulTargetInvoice(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              disabled={annullingInvoice}
            >
              {annullingInvoice ? "Anulando..." : "Confirmar Anulación"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Status de Impresora Fiscal */}
      <Modal
        isOpen={isFiscalStatusModalOpen}
        onClose={() => setIsFiscalStatusModalOpen(false)}
        title="Status de Impresora Fiscal"
        subtitle="Diagnóstico de comunicación y consulta de estado (S1) en el equipo"
        icon={<Printer className="w-5 h-5 text-sky-600" />}
        size="md"
      >
        <div className="space-y-3 text-xs">
          {checkingFiscalStatus ? (
            <div className="py-8 text-center text-neutral-500">
              Consultando estado de la impresora fiscal (S1)...
            </div>
          ) : fiscalStatusResult ? (
            <>
              <div
                className={`p-3 rounded-lg border flex items-center justify-between gap-2 ${
                  fiscalStatusResult.online
                    ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
                    : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800"
                }`}
              >
                <div className="space-y-0.5">
                  <Badge
                    variant={fiscalStatusResult.online ? "success" : "danger"}
                  >
                    {fiscalStatusResult.statusLabel}
                  </Badge>
                  <p className="text-neutral-700 dark:text-neutral-200 mt-1">
                    {fiscalStatusResult.message}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40">
                <div>
                  <span className="text-neutral-400 block">
                    Marca / Protocolo:
                  </span>
                  <span className="font-semibold">
                    {fiscalStatusResult.brand}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-400 block">
                    Conexión / Puerto:
                  </span>
                  <span className="font-mono font-semibold">
                    {fiscalStatusResult.connection} (
                    {fiscalStatusResult.port || "N/A"})
                  </span>
                </div>
                <div>
                  <span className="text-neutral-400 block">Serial Fiscal:</span>
                  <span className="font-mono font-semibold">
                    {fiscalStatusResult.serial ||
                      activeShift?.fiscalPrinterSerial ||
                      "N/A"}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-400 block">Velocidad:</span>
                  <span className="font-mono font-semibold">
                    {fiscalStatusResult.baudRate} bps
                  </span>
                </div>
              </div>

              {fiscalStatusResult.rawStatus && (
                <div className="space-y-1">
                  <span className="font-semibold text-neutral-600 dark:text-neutral-300 block">
                    Respuesta Cruda (S1):
                  </span>
                  <pre className="p-2.5 rounded-lg bg-neutral-900 text-neutral-100 font-mono text-[11px] overflow-x-auto">
                    {fiscalStatusResult.rawStatus}
                  </pre>
                </div>
              )}

              <div className="text-[10px] text-neutral-400 text-right">
                Verificado:{" "}
                {new Date(fiscalStatusResult.checkedAt).toLocaleString()}
              </div>
            </>
          ) : (
            <div className="py-6 text-center text-neutral-500">
              Presione "Re-verificar" para consultar la impresora fiscal.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsFiscalStatusModalOpen(false)}
            >
              Cerrar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={checkingFiscalStatus}
              onClick={handleCheckFiscalPrinterStatus}
            >
              {checkingFiscalStatus ? "Verificando..." : "Re-verificar Status"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
