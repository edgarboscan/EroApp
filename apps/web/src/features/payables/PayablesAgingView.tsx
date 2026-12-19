import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, isSuperAdminRole } from '../../stores/authStore';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { toast } from 'sonner';
import {
  Search,
  AlertCircle,
  FileText,
  DollarSign,
  ArrowRight,
  TrendingDown,
  Clock,
  Truck,
  Building2,
  CheckCircle2,
  Send,
  ShieldAlert,
  Plus,
  History,
  Loader2,
} from 'lucide-react';
import { formatMoneyUSD, formatMoneyVES } from '../../utils/formatters';
import { Modal } from '../../components/ui/Modal';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { SupplierExpenseInvoiceModal } from './SupplierExpenseInvoiceModal';

interface PayablePaymentRow {
  id: string;
  receiptNumber: string;
  date: string | null;
  method: string;
  referenceNumber: string | null;
  amountUSD: number;
  amountVES: number;
  exchangeRate: number;
  bankName: string | null;
  registeredByName: string | null;
  notes: string | null;
}

interface AgingItem {
  payableId: string;
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierRif: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceType?: string;
  invoiceNotes?: string;
  dueDate: string;
  daysOverdue: number;
  amountTotal: number;
  amountPaid: number;
  amountBalance: number;
  currentDue: number;
  days1_30: number;
  days31_60: number;
  days61_90: number;
  days90Plus: number;
  isVerified?: boolean;
  verifiedAt?: string;
  verifiedBy?: string;
  verifiedByName?: string;
}


export const PayablesAgingView: React.FC = () => {
  const navigate = useNavigate();
  const { token, activeBranchId, hasPermission, user } = useAuthStore();
  const canPay = hasPermission('payables', 'create') || hasPermission('treasury', 'create') || isSuperAdminRole(user?.role);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [items, setItems] = useState<AgingItem[]>([]);
  const [paymentsModal, setPaymentsModal] = useState<{
    isOpen: boolean;
    loading: boolean;
    item: AgingItem | null;
    payments: PayablePaymentRow[];
  }>({
    isOpen: false,
    loading: false,
    item: null,
    payments: [],
  });
  const [pdfModal, setPdfModal] = useState<{
    isOpen: boolean;
    endpoint: string | null;
    title: string;
    filename?: string;
  }>({
    isOpen: false,
    endpoint: null,
    title: '',
  });
  const [annullingPayment, setAnnullingPayment] = useState<PayablePaymentRow | null>(null);
  const [annulPaymentReason, setAnnulPaymentReason] = useState('');
  const [isAnnullingPayment, setIsAnnullingPayment] = useState(false);

  const handleConfirmAnnulPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annullingPayment || !annulPaymentReason.trim()) return;
    setIsAnnullingPayment(true);
    try {
      const res = await fetch(`/api/payables/payments/${annullingPayment.id}/annul`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reason: annulPaymentReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Error al anular el pago');
      }
      toast.success(`Pago ${annullingPayment.receiptNumber} anulado y saldos restaurados.`);
      setAnnullingPayment(null);
      setAnnulPaymentReason('');
      await fetchAging();
      if (paymentsModal.item) {
        await handleViewPayments(paymentsModal.item);
      }
    } catch (err: any) {
      toast.error(err.message || 'No se pudo anular el pago');
    } finally {
      setIsAnnullingPayment(false);
    }
  };

  const handleViewPayments = async (item: AgingItem) => {
    setPaymentsModal({ isOpen: true, loading: true, item, payments: [] });
    try {
      const res = await fetch(`/api/payables/${item.payableId}/payments`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Error al consultar los pagos de la factura');
      }
      setPaymentsModal({
        isOpen: true,
        loading: false,
        item,
        payments: Array.isArray(json.data?.payments) ? json.data.payments : [],
      });
    } catch (err: any) {
      toast.error(err.message || 'No se pudieron cargar los pagos de la factura');
      setPaymentsModal((prev) => ({ ...prev, loading: false }));
    }
  };
  const [totals, setTotals] = useState({
    current: 0,
    days1_30: 0,
    days31_60: 0,
    days61_90: 0,
    days90Plus: 0,
    grandTotal: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const fetchAging = async () => {
    setLoading(true);
    try {
      const branchParam = activeBranchId ? `?branchId=${activeBranchId}` : '';
      const res = await fetch(`/api/payables/aging${branchParam}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setItems(json.data.items || []);
        setTotals(
          json.data.totals || {
            current: 0,
            days1_30: 0,
            days31_60: 0,
            days61_90: 0,
            days90Plus: 0,
            grandTotal: 0,
          }
        );
      } else {
        setItems([]);
        setTotals({
          current: 0,
          days1_30: 0,
          days31_60: 0,
          days61_90: 0,
          days90Plus: 0,
          grandTotal: 0,
        });
      }
    } catch {
      setItems([]);
      setTotals({
        current: 0,
        days1_30: 0,
        days31_60: 0,
        days61_90: 0,
        days90Plus: 0,
        grandTotal: 0,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (payableId: string) => {
    setVerifyingId(payableId);
    try {
      const res = await fetch(`/api/payables/${payableId}/verify`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        toast.success('Factura verificada exitosamente. Enviada a Pagos por Procesar en Tesorería.');
        await fetchAging();
      } else {
        const err = await res.json();
        toast.error(err?.error?.message || 'Error al verificar la factura');
      }
    } catch {
      toast.error('Error de red al verificar la factura');
    } finally {
      setVerifyingId(null);
    }
  };

  useEffect(() => {
    fetchAging();
  }, [activeBranchId]);

  const filteredItems = items.filter(
    (i) =>
      i.supplierName.toLowerCase().includes(search.toLowerCase()) ||
      i.supplierRif.toLowerCase().includes(search.toLowerCase()) ||
      i.invoiceNumber.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
            <Clock className="w-5 h-5 text-sky-600" />
            Antigüedad de Saldos a Proveedores (CxP)
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Monitoreo y programación de pagos comerciales según tramos de
            vencimiento
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {(canPay || hasPermission('purchases', 'create')) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowInvoiceModal(true)}
              className="flex-1 sm:flex-none"
            >
              <Plus className="w-4 h-4 mr-1 text-sky-600" />
              Cargar Factura
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/suppliers")}
            className="flex-1 sm:flex-none"
          >
            <Truck className="w-4 h-4 mr-1 text-neutral-600" />
            Directorio Proveedores
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/supplier-notes")}
            className="flex-1 sm:flex-none"
          >
            <FileText className="w-4 h-4 mr-1 text-sky-600" />
            Notas Crédito / Débito
          </Button>
          <Button
            size="sm"
            onClick={() => navigate("/payables/payments")}
            className="flex-1 sm:flex-none"
          >
            <DollarSign className="w-4 h-4 mr-1" />
            Emitir Pago
          </Button>
        </div>
      </div>

      {/* 6  Buckets KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-3.5 border-l-4 border-l-[#007BFF] dark:border-l-[#3D91FF] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            Total Deuda CxP
          </p>
          <p className="text-lg font-bold text-[#007BFF] dark:text-[#3D91FF] mt-1 font-mono">
            {formatMoneyUSD(totals.grandTotal)}
          </p>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Compromisos vigentes
          </span>
        </Card>

        <Card className="p-3.5 border-l-4 border-l-[#28A745] dark:border-l-[#4ADE80] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            Corriente (Al Día)
          </p>
          <p className="text-lg font-bold text-[#28A745] dark:text-[#4ADE80] mt-1 font-mono">
            {formatMoneyUSD(totals.current)}
          </p>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Por vencer
          </span>
        </Card>

        <Card className="p-3.5 border-l-4 border-l-[#17A2B8] dark:border-l-[#38C9DD] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            1 - 30 Días
          </p>
          <p className="text-lg font-bold text-[#17A2B8] dark:text-[#38C9DD] mt-1 font-mono">
            {formatMoneyUSD(totals.days1_30)}
          </p>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Vencimiento reciente
          </span>
        </Card>

        <Card className="p-3.5 border-l-4 border-l-[#FFC107] dark:border-l-[#FBBF24] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            31 - 60 Días
          </p>
          <p className="text-lg font-bold text-[#b28500] dark:text-[#FBBF24] mt-1 font-mono">
            {formatMoneyUSD(totals.days31_60)}
          </p>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Mora moderada
          </span>
        </Card>

        <Card className="p-3.5 border-l-4 border-l-orange-500 dark:border-l-orange-400 bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            61 - 90 Días
          </p>
          <p className="text-lg font-bold text-orange-600 dark:text-orange-400 mt-1 font-mono">
            {formatMoneyUSD(totals.days61_90)}
          </p>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Mora crítica
          </span>
        </Card>

        <Card className="p-3.5 border-l-4 border-l-red-500 dark:border-l-red-400 bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            + 90 Días
          </p>
          <p className="text-lg font-bold text-red-600 dark:text-red-400 mt-1 font-mono">
            {formatMoneyUSD(totals.days90Plus)}
          </p>
          <span className="text-[11px] text-red-500 font-semibold">
            Excedida
          </span>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="border-neutral-200 overflow-hidden">
        <div className="p-4 border-b border-neutral-200 flex flex-col sm:flex-row justify-between items-center gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              placeholder="Buscar proveedor o factura..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2  text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg px-3 py-2 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
          <span className="text-xs text-neutral-500">
            Mostrando {filteredItems.length} cuentas por pagar
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-neutral-100 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 uppercase font-bold text-[11px] tracking-wider border-b border-neutral-300 dark:border-neutral-800 sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4">Proveedor</th>
                <th className="py-3 px-4">Factura Compra</th>
                <th className="py-3 px-4">Emisión</th>
                <th className="py-3 px-4">Vencimiento</th>
                <th className="py-3 px-4 text-center">Estado Mora</th>
                <th className="py-3 px-4 text-center">Verificación CxP</th>
                <th className="py-3 px-4 text-right">Total Factura</th>
                <th className="py-3 px-4 text-right">Amortizado</th>
                <th className="py-3 px-4 text-right">Saldo Deudor</th>
                <th className="py-3 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr
                    key={i}
                    className="border-b border-gray-100 dark:border-gray-800/80 animate-pulse"
                  >
                    <td className="py-4 px-4">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-36 mb-1" />
                      <div className="h-3 bg-neutral-200 dark:bg-neutral-800/60 rounded w-20" />
                    </td>
                    <td className="py-4 px-4">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-24" />
                    </td>
                    <td className="py-4 px-4">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-20" />
                    </td>
                    <td className="py-4 px-4">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-20" />
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="h-5 bg-neutral-300 dark:bg-neutral-800 rounded w-16 mx-auto" />
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="h-5 bg-neutral-300 dark:bg-neutral-800 rounded w-20 mx-auto" />
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-16 ml-auto" />
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-16 ml-auto" />
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="h-4 bg-neutral-300 dark:bg-neutral-800 rounded w-16 ml-auto" />
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="h-7 bg-neutral-300 dark:bg-neutral-800 rounded w-20 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="text-center py-12 text-neutral-500 dark:text-neutral-400"
                  >
                    <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-50 text-neutral-400 dark:text-neutral-500" />
                    <p className="font-medium text-neutral-800 dark:text-neutral-200">
                      No hay cuentas por pagar con saldo pendiente
                    </p>
                    <p className="tex|t-xs text-neutral-500 dark:text-neutral-400 mt-1">
                      Todas las obligaciones comerciales se encuentran
                      solventes.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr
                    key={item.payableId}
                    className="hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-neutral-900 dark:text-neutral-100">
                        {item.supplierName}
                      </div>
                      <div className="text-xs text-neutral-700 dark:text-neutral-300 font-mono mt-0.5">
                        {item.supplierRif}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-bold text-[#007BFF] dark:text-[#3D91FF]">
                      <div>{item.invoiceNumber}</div>
                      {item.invoiceType && item.invoiceType !== 'MERCHANDISE' && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                          {item.invoiceType === 'SERVICE'
                            ? 'Servicio'
                            : item.invoiceType === 'FIXED_ASSET'
                              ? 'Mobiliario / Equipo'
                              : 'Gasto'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-neutral-800 dark:text-neutral-200">
                      {new Date(item.invoiceDate).toLocaleDateString("es-VE")}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono font-medium text-neutral-800 dark:text-neutral-200">
                      {new Date(item.dueDate).toLocaleDateString("es-VE")}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {item.daysOverdue <= 0 ? (
                        <Badge variant="success">Corriente</Badge>
                      ) : item.daysOverdue <= 30 ? (
                        <Badge variant="warning">
                          {item.daysOverdue} d mora
                        </Badge>
                      ) : (
                        <Badge variant="danger">
                          {item.daysOverdue} d mora
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {item.isVerified ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          Verificada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                          <Clock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                          Por Verificar
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-bold font-mono text-neutral-900 dark:text-neutral-100">
                      {formatMoneyUSD(item.amountTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                      {formatMoneyUSD(item.amountPaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold font-mono text-rose-700 dark:text-rose-400">
                      {formatMoneyUSD(item.amountBalance)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleViewPayments(item)}
                          className="h-7 text-xs px-2 focus-visible:ring-2"
                          title="Ver pagos y abonos realizados a esta factura"
                        >
                          <History className="w-3.5 h-3.5 mr-1 text-neutral-600 dark:text-neutral-300" />
                          Pagos
                        </Button>
                        {canPay ? (
                          <>
                            {!item.isVerified && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleVerify(item.payableId)}
                                disabled={verifyingId === item.payableId}
                                className="h-7 text-xs px-2"
                                title="Verificar para Tesorería sin pagar ahora"
                              >
                                <Send className="w-3 h-3 mr-1 text-sky-600" />
                                {verifyingId === item.payableId ? "..." : "Verificar"}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              onClick={() =>
                                navigate(
                                  `/payables/payments?payableId=${item.payableId}`,
                                )
                              }
                              className="h-7 text-xs px-2.5"
                            >
                              <DollarSign className="w-3.5 h-3.5 mr-1" />
                              Pagar
                            </Button>
                          </>
                        ) : (
                          <>
                            {!item.isVerified ? (
                              <Button
                                size="sm"
                                onClick={() => handleVerify(item.payableId)}
                                disabled={verifyingId === item.payableId}
                                className="h-7 text-xs bg-sky-600 hover:bg-sky-700 text-white"
                              >
                                <Send className="w-3 h-3 mr-1" />
                                {verifyingId === item.payableId ? "Procesando..." : "Verificar Factura"}
                              </Button>
                            ) : (
                              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                                En Tesorería
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <SupplierExpenseInvoiceModal
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
        onSuccess={fetchAging}
      />

      <Modal
        isOpen={paymentsModal.isOpen}
        onClose={() => setPaymentsModal((prev) => ({ ...prev, isOpen: false }))}
        title={`Pagos Realizados — ${paymentsModal.item?.invoiceNumber || ''}`}
        subtitle={
          paymentsModal.item
            ? `${paymentsModal.item.supplierName} (${paymentsModal.item.supplierRif})`
            : undefined
        }
        size="4xl"
        footer={
          <div className="flex justify-end w-full">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPaymentsModal((prev) => ({ ...prev, isOpen: false }))}
              className="rounded-lg text-xs"
            >
              Cerrar
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {paymentsModal.item && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50">
                <span className="text-[11px] text-neutral-500 block">Total Factura</span>
                <span className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100">
                  {formatMoneyUSD(paymentsModal.item.amountTotal)}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30">
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">Total Pagado</span>
                <span className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400">
                  {formatMoneyUSD(paymentsModal.item.amountPaid)}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/30">
                <span className="text-[11px] text-rose-700 dark:text-rose-400 block">Saldo Pendiente</span>
                <span className="text-sm font-bold font-mono text-rose-700 dark:text-rose-400">
                  {formatMoneyUSD(paymentsModal.item.amountBalance)}
                </span>
              </div>
            </div>
          )}

          <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-neutral-100 dark:bg-neutral-800 text-[11px] uppercase text-neutral-600 dark:text-neutral-300">
                  <tr>
                    <th className="py-2.5 px-3">Recibo</th>
                    <th className="py-2.5 px-3">Fecha</th>
                    <th className="py-2.5 px-3">Método / Banco</th>
                    <th className="py-2.5 px-3">Referencia</th>
                    <th className="py-2.5 px-3 text-right">Monto USD</th>
                    <th className="py-2.5 px-3 text-right">Monto VES</th>
                    <th className="py-2.5 px-3">Usuario</th>
                    <th className="py-2.5 px-3 text-center">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
                  {paymentsModal.loading ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-neutral-500">
                        <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                        Cargando pagos registrados...
                      </td>
                    </tr>
                  ) : paymentsModal.payments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-neutral-500 dark:text-neutral-400">
                        No se han registrado pagos en Tesorería/CxP para esta factura.
                      </td>
                    </tr>
                  ) : (
                    paymentsModal.payments.map((p) => (
                      <tr key={p.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                        <td className="py-2.5 px-3 font-mono font-semibold text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                          {p.receiptNumber}
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                          {p.date ? new Date(p.date).toLocaleString('es-VE') : '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-neutral-800 dark:text-neutral-200">{p.method}</div>
                          {p.bankName && (
                            <div className="text-[11px] text-neutral-500">{p.bankName}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                          {p.referenceNumber || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatMoneyUSD(p.amountUSD)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                          {formatMoneyVES(p.amountVES)}
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                          {p.registeredByName || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setPdfModal({
                                  isOpen: true,
                                  endpoint: `/api/payables/payments/${p.id}/pdf`,
                                  title: `Comprobante de Pago ${p.receiptNumber}`,
                                  filename: `recibo_pago_${p.receiptNumber}.pdf`,
                                })
                              }
                              className="h-7 px-2 text-[11px] rounded-lg focus-visible:ring-2"
                            >
                              <FileText className="w-3.5 h-3.5 mr-1 text-sky-600" />
                              PDF
                            </Button>
                            {canPay && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setAnnulPaymentReason('');
                                  setAnnullingPayment(p);
                                }}
                                className="h-7 px-2 text-[11px] rounded-lg border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 focus-visible:ring-2"
                                title="Anular este pago y restaurar saldo CxP y banco"
                              >
                                Anular
                              </Button>
                            )}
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
      </Modal>

      <PdfViewerModal
        isOpen={pdfModal.isOpen}
        onClose={() => setPdfModal((prev) => ({ ...prev, isOpen: false }))}
        title={pdfModal.title}
        endpoint={pdfModal.endpoint}
        filename={pdfModal.filename}
      />

      <Modal
        isOpen={Boolean(annullingPayment)}
        onClose={() => setAnnullingPayment(null)}
        title={`Anular Pago ${annullingPayment?.receiptNumber || ''}`}
        subtitle="Esta acción revertirá el abono en CxP y reintegrará el monto al banco"
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAnnullingPayment(null)}
              className="rounded-lg text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="annulPaymentForm"
              disabled={isAnnullingPayment || !annulPaymentReason.trim()}
              className="rounded-lg text-xs bg-red-600 hover:bg-red-700 text-white"
            >
              {isAnnullingPayment ? 'Anulando...' : 'Confirmar Reverso'}
            </Button>
          </div>
        }
      >
        <form id="annulPaymentForm" onSubmit={handleConfirmAnnulPayment} className="space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200">
            Monto a revertir: <strong className="font-mono">{formatMoneyUSD(annullingPayment?.amountUSD || 0)}</strong>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Motivo de la anulación *
            </label>
            <textarea
              required
              rows={3}
              value={annulPaymentReason}
              onChange={(e) => setAnnulPaymentReason(e.target.value)}
              placeholder="Ej. Pago registrado antes de emitir la retención de IVA..."
              className="w-full px-3 py-2 text-xs border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
