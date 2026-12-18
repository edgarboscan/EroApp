import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import {
  FileText,
  Search,
  Download,
  Plus,
  Printer,
  Calendar,
  Building2,
  DollarSign,
  AlertCircle,
  X,
  CheckCircle2,
  Filter,
  FileCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { showDestructiveConfirm } from '../../lib/sweetalert';
import { useAuthStore } from '../../stores/authStore';
import { WithholdingVoucherModal, WithholdingVoucherData } from './WithholdingVoucherModal';
import { STANDARD_ISLR_CONCEPTS, formatMoneyUSD } from '@ero/shared';
import { Modal } from '../../components/ui/Modal';
import { InvoiceSearchModal } from '../../components/search';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { SearchableSelect } from '../../components/ui/SearchableSelect';

interface WithholdingItem {
  id: string;
  type: 'IVA' | 'ISLR';
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierRif: string;
  supplierName: string;
  purchaseInvoiceId: string;
  voucherNumber: string;
  taxPeriod: string;
  fortnight?: 'FIRST' | 'SECOND';
  conceptCode?: string;
  conceptDescription?: string;
  personType?: string;
  invoiceNumber: string;
  controlNumber: string;
  invoiceDate: string;
  totalInvoiceAmount: number;
  taxableBaseAmount: number;
  exemptAmount?: number;
  taxRate?: number;
  ratePercentage?: number;
  taxAmount?: number;
  retainedPercentage?: number;
  retainedAmount: number;
  status: string;
  createdAt: string;
}

interface PendingInvoice {
  id: string;
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierRif: string;
  supplierName: string;
  supplierIsResident: boolean;
  supplierIslrConceptCode?: string;
  invoiceNumber: string;
  controlNumber: string;
  invoiceDate: string;
  currency: string;
  exchangeRate: number;
  baseExemptAmount: number;
  baseTaxableAmount: number;
  taxAmount: number;
  totalAmount: number;
  hasIvaWithholding: boolean;
  hasIslrWithholding: boolean;
}

interface CompanyTaxStatus {
  id: string;
  rif: string;
  legalName: string;
  tradeName: string | null;
  isSpecialTaxpayer: boolean;
  ivaRetentionRate: number;
  taxpayerCondition: string;
}

export const WithholdingsView: React.FC = () => {
  const navigate = useNavigate();
  const { token, activeBranchId } = useAuthStore();
  const [withholdings, setWithholdings] = useState<WithholdingItem[]>([]);
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoice[]>([]);
  const [companyTaxStatus, setCompanyTaxStatus] = useState<CompanyTaxStatus | null>(null);
  const [loading, setLoading] = useState(false);

  // Filters
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'IVA' | 'ISLR'>('ALL');
  const now = new Date();
  const currentPeriod = `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}`;
  const [period, setPeriod] = useState(currentPeriod);
  const [search, setSearch] = useState('');

  // Modals
  const [voucherModalData, setVoucherModalData] = useState<WithholdingVoucherData | null>(null);
  const [showEmitModal, setShowEmitModal] = useState(false);
  const [showInvoiceSearch, setShowInvoiceSearch] = useState(false);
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

  const [exportModal, setExportModal] = useState<{
    isOpen: boolean;
    type: 'IVA' | 'ISLR';
    fortnight: '1' | '2' | 'ALL';
    isExporting: boolean;
  }>({
    isOpen: false,
    type: 'IVA',
    fortnight: 'ALL',
    isExporting: false,
  });


  // Emission Form State
  const [emitType, setEmitType] = useState<'IVA' | 'ISLR'>('IVA');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [retainedPercentage, setRetainedPercentage] = useState<number>(75);
  const [fortnight, setFortnight] = useState<'FIRST' | 'SECOND'>('FIRST');
  const [conceptCode, setConceptCode] = useState('SERV_TRANS');
  const [ratePercentage, setRatePercentage] = useState(5);
  const [personType, setPersonType] = useState('PJD');
  const [subtractingFactor, setSubtractingFactor] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Load Data
  useEffect(() => {
    fetchWithholdings();
    fetchPendingInvoices();
  }, [typeFilter, period, activeBranchId]);

  const fetchWithholdings = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter !== 'ALL') params.append('type', typeFilter);
      if (period) params.append('period', period);
      if (activeBranchId) params.append('branchId', activeBranchId);

      const res = await fetch(`/api/taxes/withholdings?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          if (json.data.companyTaxStatus) {
            setCompanyTaxStatus(json.data.companyTaxStatus);
            if (json.data.companyTaxStatus.isSpecialTaxpayer && json.data.companyTaxStatus.ivaRetentionRate) {
              setRetainedPercentage(json.data.companyTaxStatus.ivaRetentionRate);
            }
          }
          const combined = [
            ...(json.data.ivaWithholdings || []),
            ...(json.data.islrWithholdings || []),
          ];
          setWithholdings(combined);
        } else {
          setWithholdings([]);
        }
      } else {
        setWithholdings([]);
      }
    } catch {
      setWithholdings([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingInvoices = async () => {
    try {
      const params = new URLSearchParams();
      if (activeBranchId) params.append('branchId', activeBranchId);
      const res = await fetch(`/api/taxes/pending-invoices?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setPendingInvoices(json.data);
        } else {
          setPendingInvoices([]);
        }
      } else {
        setPendingInvoices([]);
      }
    } catch {
      setPendingInvoices([]);
    }
  };

  // Selected Invoice Details
  const selectedInvoice = pendingInvoices.find((i) => i.id === selectedInvoiceId);

  // Live calculations for emission preview
  const previewIvaRetained = selectedInvoice
    ? Number(((selectedInvoice.taxAmount * retainedPercentage) / 100).toFixed(2))
    : 0;

  const previewIslrRetained = selectedInvoice
    ? Math.max(0, Number((((selectedInvoice.baseTaxableAmount * ratePercentage) / 100) - subtractingFactor).toFixed(2)))
    : 0;

  const handleEmitWithholding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer) {
      toast.error('Operación no permitida: La empresa es Contribuyente Ordinario. No actúa como Agente de Retención según normativa SENIAT.');
      return;
    }
    if (!selectedInvoiceId) {
      toast.error('Debe seleccionar una factura de compra');
      return;
    }

    setIsSubmitting(true);
    try {
      let resultJson: any = null;
      if (emitType === 'IVA') {
        const res = await fetch('/api/taxes/withholdings/iva', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            purchaseInvoiceId: selectedInvoiceId,
            retainedPercentage,
            fortnight,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || 'Error al emitir retención de IVA');
        }
        resultJson = json;
        toast.success(`Comprobante de IVA ${json.data.voucherNumber} generado`);
      } else {
        const concept = STANDARD_ISLR_CONCEPTS.find((c) => c.code === conceptCode);
        const res = await fetch('/api/taxes/withholdings/islr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            purchaseInvoiceId: selectedInvoiceId,
            conceptCode,
            conceptDescription: concept?.name || 'Servicios Profesionales / Técnicos',
            personType,
            ratePercentage,
            subtractingFactor,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error?.message || 'Error al emitir retención de ISLR');
        }
        resultJson = json;
        toast.success(`Comprobante de ISLR ${json.data.voucherNumber} generado`);
      }

      setShowEmitModal(false);
      setSelectedInvoiceId('');
      fetchWithholdings();
      fetchPendingInvoices();

      // Abrir inmediatamente la vista previa / descarga del PDF oficial resultante
      const emittedId = resultJson?.data?.id;
      const emittedVoucherNumber = resultJson?.data?.voucherNumber || 'voucher';
      if (emittedId) {
        setPdfModal({
          isOpen: true,
          endpoint: `/api/taxes/withholdings/${emittedId}/pdf`,
          title: `Comprobante de Retención Oficial ${emittedVoucherNumber} (${emitType})`,
          filename: `comprobante_retencion_${emittedVoucherNumber}.pdf`,
        });
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al procesar la retención');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportSENIAT = async (type: 'ISLR' | 'IVA', targetFortnight: '1' | '2' | 'ALL' = 'ALL') => {
    if (companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer) {
      toast.error('Operación no permitida: Los Contribuyentes Ordinarios no generan ni presentan Declaraciones Informativas de Retenciones (SENIAT).');
      return;
    }
    setExportModal((prev) => ({ ...prev, isExporting: true }));
    try {
      const res = await fetch(`/api/taxes/export/seniat?period=${period}&type=${type}&fortnight=${targetFortnight}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const errorJson = await res.json().catch(() => null);
        throw new Error(errorJson?.error?.message || 'Error al descargar archivo oficial SENIAT');
      }

      const disposition = res.headers.get('Content-Disposition');
      let filename = type === 'ISLR' ? `ISLR_${period.replace('-', '')}.xml` : `IVA_${period.replace('-', '')}.txt`;
      if (disposition && disposition.includes('filename="')) {
        filename = disposition.split('filename="')[1].split('"')[0];
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(`Archivo oficial ${filename} generado y descargado`);
      setExportModal((prev) => ({ ...prev, isOpen: false }));
    } catch (err: any) {
      toast.error(err.message || 'Error al exportar archivo SENIAT');
    } finally {
      setExportModal((prev) => ({ ...prev, isExporting: false }));
    }
  };

  const handleAnnul = async (item: WithholdingItem) => {
    const confirmed = await showDestructiveConfirm(
      '¿Confirmar anulación?',
      `¿Confirma anular el comprobante de retención ${item.voucherNumber} (${item.type})? Esta operación es definitiva.`,
      'Sí, anular comprobante'
    );
    if (!confirmed) {
      return;
    }

    try {
      const res = await fetch('/api/taxes/withholdings/annul', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ type: item.type, id: item.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Error al anular');
      }
      toast.success('Comprobante anulado');
      fetchWithholdings();
    } catch (err: any) {
      toast.error(err.message || 'Error al anular comprobante');
    }
  };

  // KPIs
  const activeItems = withholdings.filter((w) => w.status !== 'ANNULLED');
  const totalIvaRetained = activeItems
    .filter((w) => w.type === 'IVA')
    .reduce((sum, w) => sum + w.retainedAmount, 0);
  const totalIslrRetained = activeItems
    .filter((w) => w.type === 'ISLR')
    .reduce((sum, w) => sum + w.retainedAmount, 0);
  const totalRetained = totalIvaRetained + totalIslrRetained;

  // Search Filter
  const filteredWithholdings = withholdings.filter((w) => {
    const q = search.toLowerCase();
    const matchesSearch =
      w.voucherNumber.toLowerCase().includes(q) ||
      w.supplierName.toLowerCase().includes(q) ||
      w.supplierRif.toLowerCase().includes(q) ||
      w.invoiceNumber.toLowerCase().includes(q);
    const matchesType = typeFilter === 'ALL' || w.type === typeFilter;
    return matchesSearch && matchesType;
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight flex items-center gap-2">
              <FileText className="w-5 h-5 text-sky-600" />
              Retenciones Tributarias SENIAT (IVA e ISLR)
            </h1>
            {companyTaxStatus && (
              <Badge variant={companyTaxStatus.isSpecialTaxpayer ? 'success' : 'warning'}>
                {companyTaxStatus.isSpecialTaxpayer
                  ? `Agente de Retención (IVA: ${companyTaxStatus.ivaRetentionRate}%)`
                  : 'Contribuyente Ordinario'}
              </Badge>
            )}
          </div>
          <p className="text-sm text-neutral-500 mt-0.5">
            Control de comprobantes fiscales, retenciones a proveedores y declaraciones oficiales
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer) {
                toast.error('Operación no permitida: Los Contribuyentes Ordinarios no generan ni presentan Declaraciones Informativas de Retenciones (SENIAT).');
                return;
              }
              setExportModal({ isOpen: true, type: 'IVA', fortnight: 'ALL', isExporting: false });
            }}
            disabled={companyTaxStatus !== null && !companyTaxStatus.isSpecialTaxpayer}
            className="flex-1 sm:flex-none disabled:opacity-50 disabled:cursor-not-allowed"
            title={companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer ? 'No habilitado: La empresa es Contribuyente Ordinario' : 'Exportar TXT Oficial SENIAT IVA (Providencia SNAT/2015/0049)'}
          >
            <Download className="w-4 h-4 mr-1 text-neutral-600 dark:text-neutral-300" />
            TXT IVA
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer) {
                toast.error('Operación no permitida: Los Contribuyentes Ordinarios no generan ni presentan Declaraciones Informativas de Retenciones (SENIAT).');
                return;
              }
              setExportModal({ isOpen: true, type: 'ISLR', fortnight: 'ALL', isExporting: false });
            }}
            disabled={companyTaxStatus !== null && !companyTaxStatus.isSpecialTaxpayer}
            className="flex-1 sm:flex-none disabled:opacity-50 disabled:cursor-not-allowed"
            title={companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer ? 'No habilitado: La empresa es Contribuyente Ordinario' : 'Exportar XML Oficial SENIAT ISLR (Decreto 1808)'}
          >
            <Download className="w-4 h-4 mr-1 text-neutral-600 dark:text-neutral-300" />
            XML ISLR
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer) {
                toast.error('La empresa es Contribuyente Ordinario. No está autorizada a realizar retenciones a proveedores según normativa SENIAT.');
                return;
              }
              setShowEmitModal(true);
            }}
            disabled={companyTaxStatus !== null && !companyTaxStatus.isSpecialTaxpayer}
            className={`flex items-center gap-2 border-[#007BFF] dark:border-[#3D91FF] rounded-lg ${
              companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer
                ? 'opacity-50 cursor-not-allowed bg-neutral-100 dark:bg-neutral-800'
                : 'bg-blue-50 dark:bg-blue-600/30 hover:bg-border-blue-600 dark:hover:border-blue-500'
            } flex-1 sm:flex-none`}
            title={
              companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer
                ? 'No habilitado: La empresa no es Agente de Retención SENIAT'
                : 'Emitir Comprobante de Retención'
            }
          >
            <Plus className="w-4 h-4 text-blue-600 dark:blue-500 mr-1" />
            Emitir Retención
          </Button>
        </div>
      </div>

      {/* Alerta Informativa para Contribuyentes Ordinarios */}
      {companyTaxStatus && !companyTaxStatus.isSpecialTaxpayer && (
        <Card className="p-4 border-l-4 border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  Empresa calificada como Contribuyente Ordinario (No Agente de Retención)
                </h3>
                <Badge variant="warning">0% Retención a Proveedores</Badge>
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
                Conforme al <strong>Artículo 11 de la Ley del IVA</strong>, la <strong>Providencia Administrativa SENIAT SNAT/2015/0049</strong> y el <strong>Decreto 1808 de ISLR</strong>, las retenciones tributarias en compras son practicadas <strong>exclusivamente por Sujetos Pasivos Especiales</strong> debidamente designados por el SENIAT. Al ser Contribuyente Ordinario, esta empresa debe cancelar a sus proveedores el 100% del monto facturado (Base + IVA) y no emite comprobantes de retención. Solo los clientes que sean Agentes de Retención le retendrán a usted en sus ventas.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/config/company')}
                  className="text-xs h-7 py-0.5 px-2.5 rounded-lg border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 hover:bg-amber-100/60"
                  title="Ir a Configuración de la Empresa"
                >
                  Consultar Configuración Fiscal de la Empresa
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border-l-4 border-l-[#007BFF] dark:border-l-[#3D91FF] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
              Retenciones IVA
            </p>
            <Badge variant="info">IVA 75%/100%</Badge>
          </div>
          <p className="text-2xl font-bold text-[#007BFF] dark:text-[#3D91FF] mt-2 font-mono">
            {formatMoneyUSD(totalIvaRetained)}
          </p>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
            Acumulado en período seleccionado
          </p>
        </Card>

        <Card className="p-4 border-l-4 border-l-[#28A745] dark:border-l-[#4ADE80] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
              Retenciones ISLR
            </p>
            <Badge variant="success">Dec. 1808</Badge>
          </div>
          <p className="text-2xl font-bold text-[#28A745] dark:text-[#4ADE80] mt-2 font-mono">
            {formatMoneyUSD(totalIslrRetained)}
          </p>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
            Servicios, fletes y honorarios
          </p>
        </Card>

        <Card className="p-4 border-l-4 border-l-red-500 dark:border-l-red-400 bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
              Total Retenido SENIAT
            </p>
            <div className="p-2 bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-400 rounded-lg">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-2 font-mono">
            {formatMoneyUSD(totalRetained)}
          </p>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
            Pasivo fiscal por enterar al fisco
          </p>
        </Card>

        <Card className="p-4 border-l-4 border-l-[#17A2B8] dark:border-l-[#38C9DD] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
              Comprobantes Emitidos
            </p>
            <div className="p-2 bg-[#17A2B8]/10 text-[#17A2B8] dark:bg-[#38C9DD]/15 dark:text-[#38C9DD] rounded-lg">
              <FileCheck className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#17A2B8] dark:text-[#38C9DD] mt-2 font-mono">
            {activeItems.length}
          </p>
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
            {pendingInvoices.length} facturas con retención pendiente
          </p>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="border-neutral-200 overflow-hidden">
        {/* Filter Controls Bar */}
        <div className="p-4 border-b border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Type Filter Buttons */}
            <div className="inline-flex rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30 p-2">
              <button
                type="button"
                onClick={() => setTypeFilter("ALL")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  typeFilter === "ALL"
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-300 hover:text-neutral-900"
                }`}
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("IVA")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  typeFilter === "IVA"
                    ? "bg-sky-600 text-white"
                    : "text-neutral-300 hover:text-neutral-900"
                }`}
              >
                IVA
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("ISLR")}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  typeFilter === "ISLR"
                    ? "bg-emerald-600 text-white"
                    : "text-neutral-300 hover:text-neutral-900"
                }`}
              >
                ISLR
              </button>
            </div>

            {/* Period Selector */}
            <div className="flex items-center gap-1.5  rounded-lg px-2.5 py-1 text-xs text-neutral-600 dark:text-neutral-100">
              <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Período:</span>
              <input
                type="month"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:outline-none p-1.5"
              />
            </div>
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              placeholder="Buscar proveedor, RIF o comprobante..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-neutral-600">
            <thead className="bg-[#F4F6F9] dark:bg-[#18191A] border-b border-gray-200 dark:border-gray-800 font-semibold text-[10px] text-neutral-700 dark:text-neutral-300 uppercase tracking-wider sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4">N° Comprobante</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Período</th>
                <th className="py-3 px-4">Proveedor</th>
                <th className="py-3 px-4">Factura Afectada</th>
                <th className="py-3 px-4 text-right">Base Imponible</th>
                <th className="py-3 px-4 text-right">Tasa / %</th>
                <th className="py-3 px-4 text-right">Monto Retenido</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-24"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-12"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-16"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-36"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-20"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-16 ml-auto"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-12 ml-auto"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-16 ml-auto"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-16 mx-auto"></div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-4 bg-neutral-200 rounded w-16 ml-auto"></div>
                    </td>
                  </tr>
                ))
              ) : filteredWithholdings.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="py-12 text-center text-neutral-400"
                  >
                    <AlertCircle className="w-8 h-8 mx-auto mb-2 text-neutral-300" />
                    <p className="text-sm font-medium text-neutral-600">
                      No se encontraron comprobantes
                    </p>
                    <p className="text-xs text-neutral-400 mt-1">
                      No hay retenciones registradas en el período seleccionado
                    </p>
                  </td>
                </tr>
              ) : (
                filteredWithholdings.map((item) => (
                  <tr
                    key={`${item.type}-${item.id}`}
                    className="hover:bg-[#F4F6F9]/80 dark:hover:bg-neutral-800/50 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-medium text-neutral-400">
                      <button
                        type="button"
                        onClick={() =>
                          setVoucherModalData(item as WithholdingVoucherData)
                        }
                        className="hover:underline text-sky-600 text-left font-semibold"
                      >
                        {item.voucherNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      {item.type === "IVA" ? (
                        <Badge variant="info" className="text-[10px]">
                          IVA {item.retainedPercentage}%
                        </Badge>
                      ) : (
                        <Badge variant="success" className="text-[10px]">
                          ISLR {item.ratePercentage}%
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-neutral-400">
                      {item.taxPeriod}
                      {item.fortnight && (
                        <span className="block text-[10px] text-neutral-400">
                          {item.fortnight === "FIRST" ? "1ra Q" : "2da Q"}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-neutral-400">
                        {item.supplierName}
                      </p>
                      <p className="text-[10px] font-mono text-neutral-400">
                        {item.supplierRif}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-mono text-neutral-400">
                        {item.invoiceNumber}
                      </p>
                      <p className="text-[10px] text-neutral-400">
                        Ctrl: {item.controlNumber}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-neutral-400">
                      {formatMoneyUSD(item.taxableBaseAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-neutral-400">
                      {item.type === "IVA"
                        ? `${item.retainedPercentage}%`
                        : `${item.ratePercentage}%`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-neutral-400">
                      {formatMoneyUSD(item.retainedAmount)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {item.status === "ANNULLED" ? (
                        <Badge variant="danger" className="text-[10px]">
                          Anulado
                        </Badge>
                      ) : (
                        <Badge variant="success" className="text-[10px]">
                          Emitido
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setPdfModal({
                              isOpen: true,
                              endpoint: `/api/taxes/withholdings/${item.id}/pdf`,
                              title: `Comprobante Oficial ${item.voucherNumber} (${item.type})`,
                              filename: `comprobante_retencion_${item.voucherNumber}.pdf`,
                            })
                          }
                          className="h-7 px-2 text-xs text-sky-600 hover:text-sky-700 hover:bg-sky-50"
                          title="Ver / Descargar PDF Oficial SENIAT"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setVoucherModalData(item as WithholdingVoucherData)
                          }
                          className="h-7 px-2 text-xs"
                          title="Ver / Imprimir Comprobante"
                        >
                          <Printer className="w-3.5 h-3.5 text-neutral-600" />
                        </Button>
                        {item.status !== "ANNULLED" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAnnul(item)}
                            className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            title="Anular Comprobante"
                          >
                            <X className="w-3.5 h-3.5" />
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
      </Card>

      {/* Emission Modal */}
      <Modal
        isOpen={showEmitModal}
        onClose={() => setShowEmitModal(false)}
        title="Emitir Comprobante de Retención"
        description="Generación legal según providencias SENIAT"
        size="3xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowEmitModal(false)}
            >
              Cancelar
            </Button>
            <Button
              form="emitWithholdingForm"
              type="submit"
              size="sm"
              disabled={isSubmitting}
            >
              <CheckCircle2 className="w-4 h-4 mr-1" />
              {isSubmitting ? "Emitiendo..." : "Confirmar y Emitir Comprobante"}
            </Button>
          </div>
        }
      >
        <form
          id="emitWithholdingForm"
          onSubmit={handleEmitWithholding}
          className="space-y-4 text-xs"
        >
          {/* Type Switcher */}
          <div>
            <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Tipo de Retención
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEmitType("IVA")}
                className={`py-2 px-3 rounded-lg border text-center font-medium transition-colors cursor-pointer ${
                  emitType === "IVA"
                    ? "border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300"
                    : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                Retención de IVA (75% / 100%)
              </button>
              <button
                type="button"
                onClick={() => setEmitType("ISLR")}
                className={`py-2 px-3 rounded-lg border text-center font-medium transition-colors cursor-pointer ${
                  emitType === "ISLR"
                    ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                    : "border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
              >
                Retención de ISLR (Dec. 1808)
              </button>
            </div>
          </div>

          {/* Purchase Invoice Picker */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-medium text-neutral-700 dark:text-neutral-300">
                Factura de Compra Afectada *
              </label>
              <button
                type="button"
                onClick={() => setShowInvoiceSearch(true)}
                className="text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 font-medium flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Buscar en modal</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <SearchableSelect
                value={selectedInvoiceId}
                onChange={(e) => setSelectedInvoiceId(e.target.value)}
                className="flex-1 py-2 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                required
              >
                <option value="">
                  -- Seleccionar factura de compra pendiente --
                </option>
                {pendingInvoices
                  .filter((inv) =>
                    emitType === "IVA"
                      ? !inv.hasIvaWithholding
                      : !inv.hasIslrWithholding,
                  )
                  .map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} - {inv.supplierName} (
                      {inv.supplierRif}) - Total: ${inv.totalAmount}
                    </option>
                  ))}
              </SearchableSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowInvoiceSearch(true)}
                title="Buscar factura de compra"
                className="px-2.5 py-2 shrink-0 flex items-center gap-1 text-xs"
              >
                <Search className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400" />
                <span>Buscar</span>
              </Button>
            </div>
          </div>

          {/* Invoice details summary if selected */}
          {selectedInvoice && (
            <div className="bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-lg border border-neutral-200 dark:border-neutral-700 grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-neutral-500 dark:text-neutral-400">
                  Proveedor:
                </span>{" "}
                <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                  {selectedInvoice.supplierName}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 dark:text-neutral-400">
                  RIF:
                </span>{" "}
                <span className="font-mono text-neutral-800 dark:text-neutral-200">
                  {selectedInvoice.supplierRif}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 dark:text-neutral-400">
                  Base Imponible:
                </span>{" "}
                <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                  {formatMoneyUSD(selectedInvoice.baseTaxableAmount)}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 dark:text-neutral-400">
                  Monto IVA:
                </span>{" "}
                <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                  {formatMoneyUSD(selectedInvoice.taxAmount)}
                </span>
              </div>
            </div>
          )}

          {/* IVA specific fields */}
          {emitType === "IVA" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Porcentaje de Retención
                </label>
                <SearchableSelect
                  value={retainedPercentage}
                  onChange={(e) =>
                    setRetainedPercentage(Number(e.target.value))
                  }
                  className="w-full py-2 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                >
                  <option value={75}>75% (General Sujetos Especiales)</option>
                  <option value={100}>
                    100% (Designación Especial / Contribuyente Sin RIF)
                  </option>
                </SearchableSelect>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Quincena Fiscal
                </label>
                <SearchableSelect
                  value={fortnight}
                  onChange={(e) =>
                    setFortnight(e.target.value as "FIRST" | "SECOND")
                  }
                  className="w-full py-2 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                >
                  <option value="FIRST">1ra Quincena (Días 1 al 15)</option>
                  <option value="SECOND">
                    2da Quincena (Días 16 al último)
                  </option>
                </SearchableSelect>
              </div>
            </div>
          )}

          {/* ISLR specific fields */}
          {emitType === "ISLR" && (
            <div className="space-y-3">
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Concepto SENIAT (Decreto 1808)
                </label>
                <SearchableSelect
                  value={conceptCode}
                  onChange={(e) => {
                    setConceptCode(e.target.value);
                    const c = STANDARD_ISLR_CONCEPTS.find(
                      (item) => item.code === e.target.value,
                    );
                    if (c) {
                      setRatePercentage(
                        personType === "PJD"
                          ? c.defaultRatePJD
                          : c.defaultRatePNR,
                      );
                    }
                  }}
                  className="w-full py-2 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                >
                  {STANDARD_ISLR_CONCEPTS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} - {c.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Tipo Persona
                  </label>
                  <SearchableSelect
                    value={personType}
                    onChange={(e) => setPersonType(e.target.value)}
                    className="w-full py-2 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  >
                    <option value="PJD">PJ Domiciliada</option>
                    <option value="PNR">PN Residente</option>
                    <option value="PJND">PJ No Domiciliada</option>
                    <option value="PNNR">PN No Residente</option>
                  </SearchableSelect>
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Tarifa Retención (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={ratePercentage}
                    onChange={(e) => setRatePercentage(Number(e.target.value))}
                    className="w-full py-2 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                    required
                  />
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Sustraendo (Bs/USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={subtractingFactor}
                    onChange={(e) =>
                      setSubtractingFactor(Number(e.target.value))
                    }
                    className="w-full py-2 px-2 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Total Retained Preview Box */}
          <div className="p-3 bg-neutral-900 dark:bg-neutral-950 text-white rounded-lg flex items-center justify-between border border-neutral-800">
            <div>
              <p className="text-[11px] text-neutral-400">
                Total Impuesto a Retener
              </p>
              <p className="text-lg font-bold font-mono">
                {emitType === "IVA"
                  ? formatMoneyUSD(previewIvaRetained)
                  : formatMoneyUSD(previewIslrRetained)}
              </p>
            </div>
            <Badge variant="neutral" className="text-[10px]">
              Correlativo automático YYYYMM
            </Badge>
          </div>
        </form>
      </Modal>

      {/* Official Voucher Preview / Print Modal */}
      <WithholdingVoucherModal
        voucher={voucherModalData}
        onClose={() => setVoucherModalData(null)}
      />

      {/* Modal Buscador de Facturas de Compra */}
      <InvoiceSearchModal
        isOpen={showInvoiceSearch}
        onClose={() => setShowInvoiceSearch(false)}
        onSelect={(inv) => {
          setSelectedInvoiceId(inv.id);
          setShowInvoiceSearch(false);
        }}
        invoices={pendingInvoices
          .filter((inv) =>
            emitType === "IVA"
              ? !inv.hasIvaWithholding
              : !inv.hasIslrWithholding,
          )
          .map((inv) => ({
            id: inv.id,
            documentNumber: inv.invoiceNumber,
            partyName: inv.supplierName,
            partyDoc: inv.supplierRif,
            issueDate: inv.invoiceDate,
            amountTotal: inv.totalAmount,
            amountBalance: inv.totalAmount,
          }))}
        mode="payable"
      />

      {/* Modal Visor / Descarga PDF Oficial SENIAT */}
      <PdfViewerModal
        isOpen={pdfModal.isOpen}
        onClose={() => setPdfModal((prev) => ({ ...prev, isOpen: false }))}
        title={pdfModal.title}
        endpoint={pdfModal.endpoint}
        filename={pdfModal.filename}
      />

      {/* Modal de Exportación Oficial SENIAT */}
      <Modal
        isOpen={exportModal.isOpen}
        onClose={() => setExportModal((prev) => ({ ...prev, isOpen: false }))}
        title={exportModal.type === 'IVA' ? 'Declaración Informativa IVA (TXT SENIAT)' : 'Declaración Informativa ISLR (XML SENIAT)'}
        subtitle={`Generación de archivo oficial para el período fiscal ${period}`}
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExportModal((prev) => ({ ...prev, isOpen: false }))}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={exportModal.isExporting}
              onClick={() => handleExportSENIAT(exportModal.type, exportModal.fortnight)}
            >
              <Download className="w-4 h-4 mr-1.5" />
              {exportModal.isExporting ? 'Generando Archivo...' : 'Generar y Descargar'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-lg border border-neutral-200 dark:border-neutral-700/60 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-neutral-700 dark:text-neutral-300">Normativa Aplicable:</span>
              <span className="font-mono text-neutral-600 dark:text-neutral-400">
                {exportModal.type === 'IVA' ? 'Providencia SNAT/2015/0049' : 'Decreto Presidencial 1808'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-neutral-700 dark:text-neutral-300">Formato Resultante:</span>
              <Badge variant="info" className="font-mono">
                {exportModal.type === 'IVA' ? '.TXT Tabulado' : '.XML SENIAT'}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-neutral-700 dark:text-neutral-300">Período Seleccionado:</span>
              <span className="font-mono font-bold text-sky-600 dark:text-sky-400">{period}</span>
            </div>
          </div>

          {exportModal.type === 'IVA' && (
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                Tramo Impositivo / Quincena
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setExportModal((prev) => ({ ...prev, fortnight: 'ALL' }))}
                  className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                    exportModal.fortnight === 'ALL'
                      ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold'
                      : 'border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                  }`}
                >
                  <p className="font-medium">Mes Completo</p>
                  <p className="text-[10px] text-neutral-500">Días 01 al 31</p>
                </button>
                <button
                  type="button"
                  onClick={() => setExportModal((prev) => ({ ...prev, fortnight: '1' }))}
                  className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                    exportModal.fortnight === '1'
                      ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold'
                      : 'border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                  }`}
                >
                  <p className="font-medium">1ra Quincena</p>
                  <p className="text-[10px] text-neutral-500">Días 01 al 15</p>
                </button>
                <button
                  type="button"
                  onClick={() => setExportModal((prev) => ({ ...prev, fortnight: '2' }))}
                  className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                    exportModal.fortnight === '2'
                      ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold'
                      : 'border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                  }`}
                >
                  <p className="font-medium">2da Quincena</p>
                  <p className="text-[10px] text-neutral-500">Días 16 al fin</p>
                </button>
              </div>
            </div>
          )}

          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 space-y-1">
            <p className="font-bold">Recordatorio Tributario:</p>
            <p>
              El archivo descargado contiene la estructura requerida por el portal web del SENIAT. Ingrese con sus credenciales tributarias a <strong>seniat.gob.ve &gt; Menú Contribuyente Especial &gt; Retenciones</strong> y cargue el archivo correspondiente.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
};
