import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { Badge } from '../../components/ui/Badge';
import { useAuthStore } from '../../stores/authStore';
import { toast } from 'sonner';
import { ShieldCheck, Wifi, KeyRound, Settings2, CheckCircle2 } from 'lucide-react';
import { CasheaConfigPublic } from '@ero/shared';

export interface CasheaConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export const CasheaConfigModal: React.FC<CasheaConfigModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const { token } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [isEnabled, setIsEnabled] = useState(false);
  const [environment, setEnvironment] = useState<'SANDBOX' | 'PRODUCTION'>('SANDBOX');
  const [apiBaseUrl, setApiBaseUrl] = useState('https://api.cashea.app');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [hasApiSecret, setHasApiSecret] = useState(false);
  const [storeId, setStoreId] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [minAmountUsd, setMinAmountUsd] = useState<number>(10);
  const [downPaymentPercent, setDownPaymentPercent] = useState<number>(60);
  const [installmentsCount, setInstallmentsCount] = useState<number>(3);
  const [autoConfirmOnPos, setAutoConfirmOnPos] = useState(true);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!isOpen || !token) return;
    setTestResult(null);
    const loadConfig = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/config/cashea', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const json = await res.json();
          const data: CasheaConfigPublic | undefined = json?.data;
          if (data) {
            setIsEnabled(Boolean(data.isEnabled));
            setEnvironment(data.environment || 'SANDBOX');
            setApiBaseUrl(data.apiBaseUrl || 'https://api.cashea.app');
            setApiKey(data.apiKey || '');
            setHasApiSecret(Boolean(data.hasApiSecret));
            setApiSecret('');
            setStoreId(data.storeId || '');
            setBranchCode(data.branchCode || '');
            setHasWebhookSecret(Boolean(data.hasWebhookSecret));
            setWebhookSecret('');
            setMinAmountUsd(Number(data.minAmountUsd ?? 10));
            setDownPaymentPercent(Number(data.downPaymentPercent ?? 60));
            setInstallmentsCount(Number(data.installmentsCount ?? 3));
            setAutoConfirmOnPos(Boolean(data.autoConfirmOnPos));
          }
        }
      } catch {
        toast.error('Error al cargar configuración de Cashea');
      } finally {
        setLoading(false);
      }
    };
    loadConfig();
  }, [isOpen, token]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!apiBaseUrl.trim()) {
      toast.error('Ingrese la URL base de la API de Cashea');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/config/cashea', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          isEnabled,
          environment,
          apiBaseUrl: apiBaseUrl.trim(),
          apiKey: apiKey.trim() || null,
          apiSecret: apiSecret.trim() || null,
          storeId: storeId.trim() || null,
          branchCode: branchCode.trim() || null,
          webhookSecret: webhookSecret.trim() || null,
          minAmountUsd: Number(minAmountUsd) || 0,
          downPaymentPercent: Number(downPaymentPercent) || 60,
          installmentsCount: Number(installmentsCount) || 3,
          autoConfirmOnPos,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || 'No se pudo guardar la configuración de Cashea');
        return;
      }

      if (json.data) {
        setHasApiSecret(Boolean(json.data.hasApiSecret));
        setHasWebhookSecret(Boolean(json.data.hasWebhookSecret));
        setApiSecret('');
        setWebhookSecret('');
      }
      toast.success('Configuración de API Cashea guardada correctamente.');
      onSaved?.();
    } catch {
      toast.error('Error de red al guardar configuración de Cashea');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!token) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/config/cashea/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const msg = json.data?.message || 'Conexión verificada correctamente.';
        setTestResult({ ok: true, message: msg });
        toast.success(msg);
      } else {
        const msg = json?.error?.message || 'Fallo al probar conexión con Cashea.';
        setTestResult({ ok: false, message: msg });
        toast.error(msg);
      }
    } catch {
      setTestResult({ ok: false, message: 'Error de red al probar conexión con Cashea.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Integración API Cashea (BNPL)"
      subtitle="Configure credenciales de comercio, ambiente y parámetros de financiamiento para cobros en POS"
      icon={<Settings2 className="w-5 h-5 text-amber-500" />}
      size="2xl"
    >
      {loading ? (
        <div className="py-10 text-center text-xs text-neutral-500">
          Cargando parámetros de Cashea...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          {/* Estado y Ambiente */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus-visible:ring-2 focus-visible:ring-sky-500"
              />
              <div>
                <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 block">
                  Habilitar Verificación API Cashea en Caja (POS)
                </span>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block">
                  Permite validar órdenes y cédula del cliente al seleccionar Cashea en el cobro.
                </span>
              </div>
            </label>

            <Badge variant={isEnabled ? 'success' : 'neutral'}>
              {isEnabled ? 'Integración Activa' : 'Inactiva'}
            </Badge>
          </div>

          {/* Ambiente y URL Base */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Ambiente
              </label>
              <SearchableSelect
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as 'SANDBOX' | 'PRODUCTION')}
              >
                <option value="SANDBOX">Sandbox (Pruebas / Simulación)</option>
                <option value="PRODUCTION">Producción (API Real)</option>
              </SearchableSelect>
            </div>
            <div className="sm:col-span-2">
              <Input
                label="URL Base API Cashea *"
                placeholder="https://api.cashea.app"
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Credenciales de Comercio */}
          <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 space-y-3">
            <h4 className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-sky-600" />
              Credenciales de Comercio Cashea
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Store ID (ID de Comercio)"
                placeholder="Ej. store_ve_12345"
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
              />
              <Input
                label="Código de Sucursal (Opcional)"
                placeholder="Ej. SUC-01"
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value)}
              />
              <Input
                label="API Key (Clave Pública)"
                placeholder="pk_live_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <div>
                <Input
                  label={hasApiSecret ? 'API Secret (Configurado — dejar vacío para conservar)' : 'API Secret / Token Privado'}
                  type="password"
                  placeholder={hasApiSecret ? '•••••••• (configurado)' : 'sk_live_...'}
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <Input
                  label={hasWebhookSecret ? 'Webhook Secret (Configurado — dejar vacío para conservar)' : 'Webhook Secret (Opcional)'}
                  type="password"
                  placeholder={hasWebhookSecret ? '•••••••• (configurado)' : 'whsec_...'}
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Reglas Operativas */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Monto Mínimo (USD)"
              type="number"
              step="0.01"
              min="0"
              value={minAmountUsd}
              onChange={(e) => setMinAmountUsd(Number(e.target.value))}
            />
            <Input
              label="% Inicial Referencial"
              type="number"
              step="1"
              min="0"
              max="100"
              value={downPaymentPercent}
              onChange={(e) => setDownPaymentPercent(Number(e.target.value))}
            />
            <Input
              label="Cuotas Estándar"
              type="number"
              min="1"
              max="24"
              value={installmentsCount}
              onChange={(e) => setInstallmentsCount(Number(e.target.value))}
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-700 dark:text-neutral-300">
            <input
              type="checkbox"
              checked={autoConfirmOnPos}
              onChange={(e) => setAutoConfirmOnPos(e.target.checked)}
              className="w-4 h-4 rounded border-neutral-300 dark:border-neutral-700 text-sky-600 focus-visible:ring-2 focus-visible:ring-sky-500"
            />
            <span>Auto-completar número de orden verificada en la referencia del cobro POS</span>
          </label>

          {testResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          {/* Acciones */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={testing || saving}
            >
              <Wifi className="w-3.5 h-3.5 mr-1.5" />
              {testing ? 'Probando...' : 'Probar Conexión'}
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
                Cerrar
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? 'Guardando...' : 'Guardar Configuración'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
};
