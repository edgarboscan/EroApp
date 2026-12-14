import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { useAuthStore } from '../../stores/authStore';
import { toast } from 'sonner';
import {
  RefreshCw,
  KeyRound,
  CheckSquare,
  Square,
  Calculator,
  Copy,
  Download,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  DecodedLicenseSummary,
  LicenseCostBreakdown,
  formatMoneyUSD,
} from '@ero/shared';

interface ModuleOption {
  key: string;
  label: string;
}

export interface LicenseUpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableModules: ModuleOption[];
  onUpgradeCompleted?: () => void;
}

export const LicenseUpgradeModal: React.FC<LicenseUpgradeModalProps> = ({
  isOpen,
  onClose,
  availableModules,
  onUpgradeCompleted,
}) => {
  const { token } = useAuthStore();
  const [packageInput, setPackageInput] = useState('');
  const [loadingDecode, setLoadingDecode] = useState(false);
  const [currentLicense, setCurrentLicense] = useState<DecodedLicenseSummary | null>(null);

  // Upgrade form state
  const [newType, setNewType] = useState<'temporal' | 'perpetua'>('temporal');
  const [addMonths, setAddMonths] = useState<number>(0);
  const [renewFromToday, setRenewFromToday] = useState(true);
  const [newMaxUsers, setNewMaxUsers] = useState<number>(5);
  const [isUnlimitedUsers, setIsUnlimitedUsers] = useState(false);
  const [newMaxBranches, setNewMaxBranches] = useState<number>(1);
  const [isUnlimitedBranches, setIsUnlimitedBranches] = useState(false);
  const [hasSupport, setHasSupport] = useState(true);
  const [modulesAllowed, setModulesAllowed] = useState<string[]>([]);
  const [customModulePrices, setCustomModulePrices] = useState<Record<string, string>>({});
  const [discountUsd, setDiscountUsd] = useState<string>('0');
  const [isManualTotal, setIsManualTotal] = useState(false);
  const [manualTotalUsd, setManualTotalUsd] = useState<string>('');
  const [applyNow, setApplyNow] = useState(false);

  const [breakdown, setBreakdown] = useState<LicenseCostBreakdown | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [issuedResult, setIssuedResult] = useState<{
    licenseKey: string;
    licensePackage: string;
    pdfBase64: string;
    totalCost: number;
  } | null>(null);

  const applyDecodedLicense = (decoded: DecodedLicenseSummary) => {
    setCurrentLicense(decoded);
    setIssuedResult(null);
    const targetType = decoded.type === 'perpetua' ? 'perpetua' : 'temporal';
    setNewType(targetType);
    setAddMonths(decoded.isExpired && targetType === 'temporal' ? 12 : 0);
    setRenewFromToday(decoded.isExpired);
    setIsUnlimitedUsers(decoded.maxUsers === 0);
    setNewMaxUsers(decoded.maxUsers > 0 ? decoded.maxUsers : 5);
    setIsUnlimitedBranches(decoded.maxBranches === 0);
    setNewMaxBranches(decoded.maxBranches > 0 ? decoded.maxBranches : 1);
    setHasSupport(decoded.hasSupport);
    const expanded = decoded.modulesAllowed.includes('*')
      ? availableModules.map((m) => m.key)
      : decoded.modulesAllowed;
    setModulesAllowed(expanded);
    setCustomModulePrices({});
    setDiscountUsd('0');
    setIsManualTotal(false);
    setManualTotalUsd('');
  };

  const handleDecode = async (useActiveCompany: boolean) => {
    if (!token) return;
    if (!useActiveCompany && !packageInput.trim()) {
      toast.error('Pegue el paquete firmado (ERO-PKG...) de la licencia a actualizar');
      return;
    }
    setLoadingDecode(true);
    try {
      const res = await fetch('/api/licenses/decode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          useActiveCompany ? {} : { licensePackage: packageInput.trim() }
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message || 'No se pudo decodificar la licencia');
        return;
      }
      applyDecodedLicense(json.data);
      toast.success('Licencia cargada correctamente');
    } catch {
      toast.error('Error de red al decodificar licencia');
    } finally {
      setLoadingDecode(false);
    }
  };

  const buildPayload = () => {
    const numericCustomPrices: Record<string, number> = {};
    for (const key of modulesAllowed) {
      if (customModulePrices[key] !== undefined && customModulePrices[key].trim() !== '') {
        const val = Number(customModulePrices[key]);
        if (!Number.isNaN(val) && val >= 0) {
          numericCustomPrices[key] = val;
        }
      }
    }
    return {
      currentLicensePackage: packageInput.trim() || null,
      companyName: currentLicense?.companyName,
      companyRif: currentLicense?.companyRif || null,
      hardwareFingerprint: currentLicense?.hardwareFingerprint,
      newType,
      addMonths: newType === 'temporal' ? Math.max(0, Number(addMonths) || 0) : 0,
      renewFromToday,
      newMaxUsers: isUnlimitedUsers ? 0 : Math.max(1, Number(newMaxUsers) || 1),
      newMaxBranches: isUnlimitedBranches ? 0 : Math.max(1, Number(newMaxBranches) || 1),
      hasSupport,
      modulesAllowed: modulesAllowed.length > 0 ? modulesAllowed : ['dashboard'],
      customModulePrices: Object.keys(numericCustomPrices).length > 0 ? numericCustomPrices : undefined,
      discount: Math.max(0, Number(discountUsd) || 0),
      manualTotalCost:
        isManualTotal && manualTotalUsd.trim() !== ''
          ? Math.max(0, Number(manualTotalUsd) || 0)
          : null,
      applyNow,
    };
  };

  useEffect(() => {
    if (!isOpen || !currentLicense || !token) return;
    const timer = setTimeout(async () => {
      setEstimating(true);
      try {
        const res = await fetch('/api/licenses/upgrade-estimate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(buildPayload()),
        });
        const json = await res.json();
        if (res.ok && json.success) {
          setBreakdown(json.data.breakdown);
        }
      } catch {
        // ignore
      } finally {
        setEstimating(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [
    isOpen,
    currentLicense,
    newType,
    addMonths,
    renewFromToday,
    newMaxUsers,
    isUnlimitedUsers,
    newMaxBranches,
    isUnlimitedBranches,
    hasSupport,
    modulesAllowed,
    customModulePrices,
    discountUsd,
    isManualTotal,
    manualTotalUsd,
    token,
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

  const handleIssueUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentLicense || !token) return;
    if (modulesAllowed.length === 0) {
      toast.error('Debe incluir al menos un módulo en la licencia');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/licenses/upgrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload()),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message || 'Error al emitir actualización de licencia');
        return;
      }

      const data = json.data;
      setIssuedResult({
        licenseKey: data.licenseKey,
        licensePackage: data.licensePackage,
        pdfBase64: data.pdfBase64,
        totalCost: data.costBreakdown?.totalCost ?? 0,
      });
      if (data.pdfBase64) {
        openPdfFromBase64(data.pdfBase64, `${data.licenseKey}.pdf`);
      }
      toast.success(`Licencia actualizada ${data.licenseKey} emitida correctamente`);
      if (applyNow && onUpgradeCompleted) {
        onUpgradeCompleted();
      }
    } catch {
      toast.error('Error de red al emitir actualización');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Actualizar o Renovar Licencia Emitida"
      subtitle="Añada usuarios, localidades, cambie modalidad, agregue módulos o renueve una licencia vencida calculando el diferencial"
      icon={<RefreshCw className="w-5 h-5 text-sky-600" />}
      size="4xl"
    >
      <div className="space-y-4">
        {/* Carga de licencia */}
        <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              1. Cargar Licencia Existente
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loadingDecode}
              onClick={() => handleDecode(true)}
            >
              <KeyRound className="w-3.5 h-3.5 mr-1.5" />
              Cargar Licencia Activa Actual
            </Button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="O pegue aquí el paquete firmado ERO-PKG...."
              value={packageInput}
              onChange={(e) => setPackageInput(e.target.value)}
              className="flex-1 h-9 px-3 text-xs font-mono rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-100 focus-visible:ring-2"
            />
            <Button
              type="button"
              size="sm"
              disabled={loadingDecode || !packageInput.trim()}
              onClick={() => handleDecode(false)}
            >
              Decodificar Paquete
            </Button>
          </div>
        </div>

        {currentLicense && (
          <form onSubmit={handleIssueUpgrade} className="space-y-4">
            {/* Resumen licencia actual */}
            <div className="p-3 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/20 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-neutral-900 dark:text-neutral-100">
                  {currentLicense.companyName} {currentLicense.companyRif ? `(${currentLicense.companyRif})` : ''}
                </div>
                <div className="text-neutral-600 dark:text-neutral-400 font-mono text-[11px]">
                  Clave: {currentLicense.licenseKey} | HW: {currentLicense.hardwareFingerprint}
                </div>
                <div className="text-neutral-600 dark:text-neutral-400">
                  Actual: <strong className="uppercase">{currentLicense.type}</strong> |{' '}
                  {currentLicense.maxUsers === 0 ? 'Usuarios Ilimitados' : `${currentLicense.maxUsers} Usuarios`} |{' '}
                  {currentLicense.maxBranches === 0 ? 'Localidades Ilimitadas' : `${currentLicense.maxBranches} Localidades`} |{' '}
                  {currentLicense.modulesAllowed.length} Módulos
                </div>
              </div>
              <div>
                {currentLicense.isExpired ? (
                  <Badge variant="danger">
                    <AlertTriangle className="w-3 h-3 mr-1" />
                    VENCIDA
                  </Badge>
                ) : (
                  <Badge variant="success">
                    <ShieldCheck className="w-3 h-3 mr-1" />
                    VIGENTE
                  </Badge>
                )}
              </div>
            </div>

            {/* Parámetros de actualización */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Nueva Modalidad
                </label>
                <SearchableSelect
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as 'temporal' | 'perpetua')}
                >
                  <option value="temporal">Suscripción Temporal</option>
                  <option value="perpetua">Licencia Perpetua</option>
                </SearchableSelect>
              </div>
              {newType === 'temporal' && (
                <div>
                  <Input
                    label="Meses a Renovar / Añadir"
                    type="number"
                    min={0}
                    max={120}
                    value={addMonths}
                    onChange={(e) => setAddMonths(Number(e.target.value))}
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 mt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={renewFromToday}
                      onChange={(e) => setRenewFromToday(e.target.checked)}
                    />
                    Contar desde hoy
                  </label>
                </div>
              )}
              <div>
                <Input
                  label="Nuevos Usuarios Máx."
                  type="number"
                  min={1}
                  disabled={isUnlimitedUsers}
                  value={isUnlimitedUsers ? 0 : newMaxUsers}
                  onChange={(e) => setNewMaxUsers(Number(e.target.value))}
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
                  label="Nuevas Localidades Máx."
                  type="number"
                  min={1}
                  disabled={isUnlimitedBranches}
                  value={isUnlimitedBranches ? 0 : newMaxBranches}
                  onChange={(e) => setNewMaxBranches(Number(e.target.value))}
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

            {/* Módulos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Módulos Habilitados ({modulesAllowed.length}/{availableModules.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSupport}
                    onChange={(e) => setHasSupport(e.target.checked)}
                  />
                  Soporte Técnico Prioritario
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40">
                {availableModules.map((m) => {
                  const selected = modulesAllowed.includes(m.key);
                  const alreadyOwned =
                    currentLicense.modulesAllowed.includes('*') ||
                    currentLicense.modulesAllowed.includes(m.key);
                  return (
                    <div
                      key={m.key}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] ${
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
                        {alreadyOwned && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 shrink-0">
                            Activo
                          </span>
                        )}
                      </button>
                      {!alreadyOwned && selected && (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] text-neutral-400">$</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Auto"
                            aria-label={`Precio personalizado de ${m.label}`}
                            value={customModulePrices[m.key] ?? ''}
                            onChange={(e) =>
                              setCustomModulePrices((prev) => ({
                                ...prev,
                                [m.key]: e.target.value,
                              }))
                            }
                            className="w-16 px-1.5 py-0.5 text-right font-mono text-[11px] rounded border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-100 focus-visible:ring-2"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Descuento, Total Calculado y Desglose */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input
                label="Descuento ($ USD)"
                type="number"
                step="0.01"
                min={0}
                value={discountUsd}
                onChange={(e) => setDiscountUsd(e.target.value)}
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Total Actualización / Renovación
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-sky-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isManualTotal}
                      onChange={(e) => setIsManualTotal(e.target.checked)}
                    />
                    Manual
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
                    <span>{estimating ? '...' : formatMoneyUSD(breakdown?.totalCost ?? 0)}</span>
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyNow}
                  onChange={(e) => setApplyNow(e.target.checked)}
                />
                Aplicar inmediatamente en este servidor
              </label>
            </div>

            {breakdown && breakdown.items.length > 0 && (
              <div className="p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/30 space-y-1">
                <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                  Desglose de Actualización / Renovación:
                </div>
                {breakdown.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-[11px] text-neutral-700 dark:text-neutral-300"
                  >
                    <span>{item.concept}</span>
                    <span className="font-mono font-semibold">{formatMoneyUSD(item.subtotal)}</span>
                  </div>
                ))}
              </div>
            )}

            {issuedResult && (
              <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                    Licencia Actualizada Emitida: {issuedResult.licenseKey}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard.writeText(issuedResult.licensePackage);
                        toast.success('Paquete ERO-PKG copiado al portapapeles');
                      }}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" />
                      Copiar Paquete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openPdfFromBase64(issuedResult.pdfBase64, `${issuedResult.licenseKey}.pdf`)
                      }
                    >
                      <Download className="w-3.5 h-3.5 mr-1" />
                      PDF
                    </Button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cerrar
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                {submitting ? 'Emitiendo...' : 'Emitir Licencia Actualizada + PDF'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
