import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { useAuthStore } from '../../stores/authStore';
import { toast } from 'sonner';
import {
  QrCode,
  FileText,
  Download,
  Sparkles,
  Plus,
  CheckSquare,
  Square,
  Calculator,
} from 'lucide-react';
import {
  LicensePricingRates,
  LicenseQuote,
  formatMoneyUSD,
} from '@ero/shared';

interface ModuleOption {
  key: string;
  label: string;
}

export interface LicenseQuoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  pricingRates: LicensePricingRates;
  availableModules: ModuleOption[];
  onImportQuoteToIssue: (quote: LicenseQuote) => void;
}

export const LicenseQuoteModal: React.FC<LicenseQuoteModalProps> = ({
  isOpen,
  onClose,
  pricingRates,
  availableModules,
  onImportQuoteToIssue,
}) => {
  const { token } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'new' | 'history'>('new');
  const [quotes, setQuotes] = useState<LicenseQuote[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [companyName, setCompanyName] = useState('');
  const [companyRif, setCompanyRif] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [hardwareFingerprint, setHardwareFingerprint] = useState('');
  const [licenseType, setLicenseType] = useState<'temporal' | 'perpetua'>('temporal');
  const [durationMonths, setDurationMonths] = useState<number>(12);
  const [includeBaseCost, setIncludeBaseCost] = useState(false);
  const [maxUsers, setMaxUsers] = useState<number>(0);
  const [isUnlimitedUsers, setIsUnlimitedUsers] = useState(false);
  const [maxBranches, setMaxBranches] = useState<number>(0);
  const [isUnlimitedBranches, setIsUnlimitedBranches] = useState(false);
  const [hasSupport, setHasSupport] = useState(false);
  const [modulesAllowed, setModulesAllowed] = useState<string[]>([]);
  const [customModulePrices, setCustomModulePrices] = useState<Record<string, string>>({});
  const [discountUsd, setDiscountUsd] = useState<string>('0');
  const [isManualTotal, setIsManualTotal] = useState(false);
  const [manualTotalUsd, setManualTotalUsd] = useState<string>('');
  const [validityDays, setValidityDays] = useState<number>(15);
  const [notes, setNotes] = useState('');

  const fetchQuotes = async () => {
    if (!token) return;
    setLoadingQuotes(true);
    try {
      const res = await fetch('/api/licenses/quotes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setQuotes(Array.isArray(json.data) ? json.data : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingQuotes(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchQuotes();
    }
  }, [isOpen, token]);

  const getDefaultModulePrice = (key: string) => {
    const mod = pricingRates.modules?.[key];
    if (!mod) return 0;
    const factor = licenseType === 'perpetua' ? 1 : (durationMonths || 12) / 12;
    return licenseType === 'perpetua'
      ? mod.perpetuaUSD
      : Number((mod.temporalUSD * factor).toFixed(2));
  };

  const getEffectiveModulePrice = (key: string) => {
    const customStr = customModulePrices[key];
    if (customStr !== undefined && customStr.trim() !== '') {
      const parsed = Number(customStr);
      if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
    }
    return getDefaultModulePrice(key);
  };

  const estimatedTotalUsd = useMemo(() => {
    if (isManualTotal && manualTotalUsd.trim() !== '') {
      return Math.max(0, Number(manualTotalUsd) || 0);
    }
    const factor = licenseType === 'perpetua' ? 1 : (durationMonths || 12) / 12;
    const base = includeBaseCost
      ? licenseType === 'perpetua'
        ? pricingRates.basePerpetuaUSD
        : Number((pricingRates.baseAnnualTemporalUSD * factor).toFixed(2))
      : 0;
    const usersCost = isUnlimitedUsers
      ? licenseType === 'perpetua'
        ? pricingRates.unlimitedUsersPerpetuaUSD
        : Number((pricingRates.unlimitedUsersTemporalUSD * factor).toFixed(2))
      : maxUsers > 0
        ? licenseType === 'perpetua'
          ? maxUsers * pricingRates.extraUserPerpetuaUSD
          : Number((maxUsers * pricingRates.extraUserTemporalUSD * factor).toFixed(2))
        : 0;
    const branchesCost = isUnlimitedBranches
      ? licenseType === 'perpetua'
        ? pricingRates.unlimitedBranchesPerpetuaUSD
        : Number((pricingRates.unlimitedBranchesTemporalUSD * factor).toFixed(2))
      : maxBranches > 0
        ? licenseType === 'perpetua'
          ? maxBranches * pricingRates.extraBranchPerpetuaUSD
          : Number((maxBranches * pricingRates.extraBranchTemporalUSD * factor).toFixed(2))
        : 0;
    const supportCost =
      hasSupport && licenseType === 'perpetua' ? pricingRates.supportPerpetuaUSD : 0;
    const modulesCost = modulesAllowed.reduce((sum, key) => sum + getEffectiveModulePrice(key), 0);
    const disc = Math.max(0, Number(discountUsd) || 0);
    return Math.max(0, Number((base + usersCost + branchesCost + supportCost + modulesCost - disc).toFixed(2)));
  }, [
    isManualTotal,
    manualTotalUsd,
    includeBaseCost,
    licenseType,
    durationMonths,
    isUnlimitedUsers,
    maxUsers,
    isUnlimitedBranches,
    maxBranches,
    hasSupport,
    modulesAllowed,
    customModulePrices,
    discountUsd,
    pricingRates,
  ]);

  const toggleModule = (key: string) => {
    setModulesAllowed((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const openPdfFromBase64 = (base64: string, filename: string) => {
    const byteChars = atob(base64);
    const byteNumbers = new Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      byteNumbers[i] = byteChars.charCodeAt(i);
    }
    const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleDownloadQuotePdf = async (quote: LicenseQuote) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/licenses/quotes/${quote.id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error('No se pudo descargar el PDF del presupuesto');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${quote.quoteNumber}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      toast.error('Error al descargar PDF');
    }
  };

  const handleCreateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) {
      toast.error('Ingrese la razón social o nombre de la empresa');
      return;
    }
    const hasAnyItem =
      modulesAllowed.length > 0 ||
      includeBaseCost ||
      isUnlimitedUsers ||
      maxUsers > 0 ||
      isUnlimitedBranches ||
      maxBranches > 0 ||
      hasSupport ||
      isManualTotal;
    if (!hasAnyItem) {
      toast.error('Seleccione al menos un ítem o módulo para cotizar');
      return;
    }

    const numericCustomPrices: Record<string, number> = {};
    for (const key of modulesAllowed) {
      if (customModulePrices[key] !== undefined && customModulePrices[key].trim() !== '') {
        const val = Number(customModulePrices[key]);
        if (!Number.isNaN(val) && val >= 0) {
          numericCustomPrices[key] = val;
        }
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/licenses/quotes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          companyName: companyName.trim(),
          companyRif: companyRif.trim() || null,
          contactName: contactName.trim() || null,
          contactEmail: contactEmail.trim() || null,
          contactPhone: contactPhone.trim() || null,
          hardwareFingerprint: hardwareFingerprint.trim() || null,
          type: licenseType,
          durationMonths: licenseType === 'temporal' ? Number(durationMonths) || 12 : 12,
          includeBaseCost,
          maxUsers: isUnlimitedUsers ? 0 : Math.max(0, Number(maxUsers) || 0),
          unlimitedUsers: isUnlimitedUsers,
          maxBranches: isUnlimitedBranches ? 0 : Math.max(0, Number(maxBranches) || 0),
          unlimitedBranches: isUnlimitedBranches,
          hasSupport,
          modulesAllowed,
          customModulePrices: Object.keys(numericCustomPrices).length > 0 ? numericCustomPrices : undefined,
          discount: Math.max(0, Number(discountUsd) || 0),
          manualTotalCost:
            isManualTotal && manualTotalUsd.trim() !== ''
              ? Math.max(0, Number(manualTotalUsd) || 0)
              : null,
          validityDays: Number(validityDays) || 15,
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message || 'Error al generar presupuesto');
        return;
      }

      toast.success(`Presupuesto ${json.data.quote.quoteNumber} generado con QR.`);
      if (json.data?.pdfBase64) {
        openPdfFromBase64(json.data.pdfBase64, `${json.data.quote.quoteNumber}.pdf`);
      }
      await fetchQuotes();
      setActiveTab('history');
    } catch {
      toast.error('Error de red al generar presupuesto');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Generador de Presupuestos de Licencias (PDF con QR)"
      subtitle="Cotice licenciamiento AUREO ERP, descargue el PDF con código QR e impórtelo luego para emitir la licencia"
      icon={<QrCode className="w-5 h-5 text-sky-600" />}
      size="4xl"
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'new'
                ? 'bg-sky-600 text-white'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo Presupuesto
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'bg-sky-600 text-white'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Presupuestos Emitidos ({quotes.length})
          </button>
        </div>

        {activeTab === 'new' ? (
          <form onSubmit={handleCreateQuote} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Input
                  label="Empresa / Razón Social *"
                  placeholder="Ej. INVERSIONES DEL CENTRO C.A."
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                />
              </div>
              <Input
                label="RIF / Documento"
                placeholder="Ej. J-40123456-7"
                value={companyRif}
                onChange={(e) => setCompanyRif(e.target.value)}
              />
              <Input
                label="Persona de Contacto"
                placeholder="Nombre del cliente"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
              <Input
                label="Teléfono"
                placeholder="+58 414-0000000"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
              <Input
                label="Correo Electrónico"
                type="email"
                placeholder="cliente@empresa.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Modalidad *
                </label>
                <SearchableSelect
                  value={licenseType}
                  onChange={(e) => setLicenseType(e.target.value as 'temporal' | 'perpetua')}
                >
                  <option value="temporal">Suscripción Temporal</option>
                  <option value="perpetua">Licencia Perpetua</option>
                </SearchableSelect>
              </div>
              {licenseType === 'temporal' && (
                <Input
                  label="Duración (Meses)"
                  type="number"
                  min={1}
                  max={120}
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(Number(e.target.value))}
                />
              )}
              <div>
                <Input
                  label="Usuarios Máx."
                  type="number"
                  min={0}
                  disabled={isUnlimitedUsers}
                  value={isUnlimitedUsers ? 0 : maxUsers}
                  onChange={(e) => setMaxUsers(Number(e.target.value))}
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 mt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isUnlimitedUsers}
                    onChange={(e) => setIsUnlimitedUsers(e.target.checked)}
                  />
                  Ilimitados
                </label>
              </div>
              <div>
                <Input
                  label="Sucursales Máx."
                  type="number"
                  min={0}
                  disabled={isUnlimitedBranches}
                  value={isUnlimitedBranches ? 0 : maxBranches}
                  onChange={(e) => setMaxBranches(Number(e.target.value))}
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 mt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isUnlimitedBranches}
                    onChange={(e) => setIsUnlimitedBranches(e.target.checked)}
                  />
                  Ilimitadas
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input
                label="Hardware Fingerprint (Opcional)"
                placeholder="Se puede completar al emitir"
                value={hardwareFingerprint}
                onChange={(e) => setHardwareFingerprint(e.target.value)}
              />
              <Input
                label="Vigencia del Presupuesto (Días)"
                type="number"
                min={1}
                max={365}
                value={validityDays}
                onChange={(e) => setValidityDays(Number(e.target.value))}
              />
              <div className="flex flex-col gap-1.5 pb-1">
                <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBaseCost}
                    onChange={(e) => setIncludeBaseCost(e.target.checked)}
                  />
                  Incluir Tarifa Base de Licencia
                </label>
                <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSupport}
                    onChange={(e) => setHasSupport(e.target.checked)}
                  />
                  Incluir Soporte Técnico
                </label>
              </div>
            </div>

            {/* Módulos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Módulos Cotizados ({modulesAllowed.length}/{availableModules.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModulesAllowed(availableModules.map((m) => m.key))}
                    className="text-[11px] text-sky-600 hover:underline cursor-pointer"
                  >
                    Seleccionar Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setModulesAllowed([])}
                    className="text-[11px] text-neutral-500 hover:underline cursor-pointer"
                  >
                    Limpiar
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40">
                {availableModules.map((m) => {
                  const selected = modulesAllowed.includes(m.key);
                  const defaultPrice = getDefaultModulePrice(m.key);
                  const currentInputVal =
                    customModulePrices[m.key] !== undefined
                      ? customModulePrices[m.key]
                      : String(defaultPrice);
                  return (
                    <div
                      key={m.key}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] transition-colors ${
                        selected
                          ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800'
                          : 'bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleModule(m.key)}
                        className="flex items-center gap-1.5 text-left flex-1 min-w-0 cursor-pointer focus-visible:ring-2 rounded"
                      >
                        {selected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        )}
                        <span className="truncate">{m.label}</span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-neutral-400">$</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Precio de ${m.label}`}
                          value={currentInputVal}
                          onChange={(e) =>
                            setCustomModulePrices((prev) => ({
                              ...prev,
                              [m.key]: e.target.value,
                            }))
                          }
                          className="w-16 px-1.5 py-0.5 text-right font-mono text-[11px] rounded border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-100 focus-visible:ring-2"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Descuento, Total Manual y Notas */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input
                label="Descuento Comercial ($ USD)"
                type="number"
                step="0.01"
                min={0}
                value={discountUsd}
                onChange={(e) => setDiscountUsd(e.target.value)}
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Total Presupuesto (USD)
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-sky-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isManualTotal}
                      onChange={(e) => setIsManualTotal(e.target.checked)}
                    />
                    Precio Manual
                  </label>
                </div>
                {isManualTotal ? (
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={manualTotalUsd}
                    onChange={(e) => setManualTotalUsd(e.target.value)}
                    placeholder="Monto final USD"
                  />
                ) : (
                  <div className="h-9 px-3 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 flex items-center justify-between font-mono font-bold text-sm text-sky-700 dark:text-sky-300">
                    <Calculator className="w-4 h-4" />
                    <span>{formatMoneyUSD(estimatedTotalUsd)}</span>
                  </div>
                )}
              </div>
              <Input
                label="Observaciones"
                placeholder="Condiciones o notas"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cerrar
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                <QrCode className="w-3.5 h-3.5 mr-1.5" />
                {submitting ? 'Generando PDF...' : 'Generar Presupuesto + PDF con QR'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">N° Presupuesto</th>
                    <th className="py-2.5 px-3">Empresa / RIF</th>
                    <th className="py-2.5 px-3">Modalidad</th>
                    <th className="py-2.5 px-3 text-right">Total USD</th>
                    <th className="py-2.5 px-3 text-center">Estado</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {loadingQuotes ? (
                    <tr>
                      <td colSpan={6} className="text-center py-6 text-neutral-500">
                        Cargando presupuestos...
                      </td>
                    </tr>
                  ) : quotes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-8 text-neutral-400">
                        No hay presupuestos generados todavía.
                      </td>
                    </tr>
                  ) : (
                    quotes.map((q) => (
                      <tr key={q.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
                        <td className="py-2.5 px-3 font-mono font-bold text-sky-700 dark:text-sky-300">
                          {q.quoteNumber}
                          <div className="text-[10px] font-normal text-neutral-400">
                            Válido hasta: {q.validUntil}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                            {q.companyName}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-500">
                            {q.companyRif || 'Sin RIF'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-neutral-700 dark:text-neutral-300">
                          {q.type === 'perpetua' ? 'Perpetua' : `${q.durationMonths}m`} •{' '}
                          {q.maxUsers === 0 ? 'Ilim.' : `${q.maxUsers} usr`}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {formatMoneyUSD(q.totalUsd)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge
                            variant={
                              q.status === 'CONVERTED'
                                ? 'success'
                                : q.status === 'EXPIRED'
                                  ? 'danger'
                                  : 'warning'
                            }
                          >
                            {q.status === 'CONVERTED'
                              ? 'Convertido'
                              : q.status === 'EXPIRED'
                                ? 'Vencido'
                                : 'Pendiente'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleDownloadQuotePdf(q)}
                              className="h-7 px-2 text-xs"
                              title="Descargar PDF con código QR"
                            >
                              <Download className="w-3.5 h-3.5 mr-1" />
                              PDF QR
                            </Button>
                            {q.status !== 'CONVERTED' && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => onImportQuoteToIssue(q)}
                                className="h-7 px-2 text-xs"
                                title="Importar datos y emitir licencia"
                              >
                                <Sparkles className="w-3.5 h-3.5 mr-1" />
                                Emitir Licencia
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
        )}
      </div>
    </Modal>
  );
};
