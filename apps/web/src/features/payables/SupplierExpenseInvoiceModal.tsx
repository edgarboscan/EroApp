import React, { useState, useEffect, useMemo } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { useExchangeRateStore } from '../../stores/exchangeRateStore';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { toast } from 'sonner';
import { Plus, Trash2, FileText, CreditCard, Banknote, Receipt } from 'lucide-react';
import { formatMoneyUSD, formatMoneyVES } from '../../utils/formatters';

interface SupplierOption {
  id: string;
  rif: string;
  name: string;
  paymentTermsDays?: number;
}

interface AccountingAccountOption {
  id: string;
  code: string;
  name: string;
  accountType?: string;
  level: number;
  acceptsPostings?: boolean;
}

interface BankAccountOption {
  id: string;
  bankName?: string;
  description?: string;
  accountNumber: string;
  currency: 'USD' | 'VES';
  currentBalance: number;
}

interface BranchOption {
  id: string;
  name: string;
}

interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
}

export interface SupplierExpenseInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialSupplierId?: string;
}

const createEmptyLine = (): InvoiceLineItem => ({
  id: crypto.randomUUID(),
  description: '',
  quantity: 1,
  unitPrice: 0,
  taxRate: 16,
});

export const SupplierExpenseInvoiceModal: React.FC<SupplierExpenseInvoiceModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialSupplierId,
}) => {
  const { token, activeBranchId } = useAuthStore();
  const currentBcvRate = useExchangeRateStore((s) => s.rate);

  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [accounts, setAccounts] = useState<AccountingAccountOption[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountOption[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [branchId, setBranchId] = useState<string>(activeBranchId || '');
  const [supplierId, setSupplierId] = useState<string>(initialSupplierId || '');
  const [invoiceType, setInvoiceType] = useState<'SERVICE' | 'FIXED_ASSET' | 'EXPENSE'>('SERVICE');
  const [expenseAccountId, setExpenseAccountId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [controlNumber, setControlNumber] = useState<string>('');
  const [invoiceDate, setInvoiceDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState<'USD' | 'VES'>('USD');
  const [exchangeRate, setExchangeRate] = useState<number>(currentBcvRate || 1);
  const [isCredit, setIsCredit] = useState<boolean>(true);
  const [paymentTermsDays, setPaymentTermsDays] = useState<number>(15);
  const [dueDate, setDueDate] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('TRANSFER_VES');
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [items, setItems] = useState<InvoiceLineItem[]>([createEmptyLine()]);

  // Sync defaults when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setBranchId(activeBranchId || '');
    setSupplierId(initialSupplierId || '');
    setInvoiceType('SERVICE');
    setExpenseAccountId('');
    setInvoiceNumber('');
    setControlNumber('');
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setCurrency('USD');
    setExchangeRate(currentBcvRate || 1);
    setIsCredit(true);
    setPaymentTermsDays(15);
    setDueDate('');
    setPaymentMethod('TRANSFER_VES');
    setBankAccountId('');
    setReferenceNumber('');
    setNotes('');
    setItems([createEmptyLine()]);
  }, [isOpen, activeBranchId, initialSupplierId, currentBcvRate]);

  // Load catalogs when modal opens
  useEffect(() => {
    if (!isOpen || !token) return;

    const loadCatalogs = async () => {
      try {
        const [supRes, accRes, bankRes, branchRes] = await Promise.all([
          fetch('/api/suppliers', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/accounting/accounts?activeOnly=true', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/treasury/accounts', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/branches', { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        if (supRes.ok) {
          const supJson = await supRes.json();
          setSuppliers(Array.isArray(supJson.data) ? supJson.data : []);
        }
        if (accRes.ok) {
          const accJson = await accRes.json();
          const allAcc: AccountingAccountOption[] = Array.isArray(accJson.data) ? accJson.data : [];
          const postable = allAcc.filter((a) => a.acceptsPostings || a.level >= 3);
          setAccounts(postable.length > 0 ? postable : allAcc);
        }
        if (bankRes.ok) {
          const bankJson = await bankRes.json();
          setBankAccounts(Array.isArray(bankJson.data) ? bankJson.data : []);
        }
        if (branchRes.ok) {
          const brJson = await branchRes.json();
          const list: BranchOption[] = Array.isArray(brJson.data) ? brJson.data : [];
          setBranches(list);
          if (!activeBranchId && list.length > 0) {
            setBranchId(list[0].id);
          }
        }
      } catch {
        // Ignore silent catalog fetch error; user will see empty select if needed
      }
    };

    loadCatalogs();
  }, [isOpen, token, activeBranchId]);

  // Update payment terms when supplier changes
  useEffect(() => {
    if (!supplierId) return;
    const found = suppliers.find((s) => s.id === supplierId);
    if (found && typeof found.paymentTermsDays === 'number' && found.paymentTermsDays > 0) {
      setPaymentTermsDays(found.paymentTermsDays);
    }
  }, [supplierId, suppliers]);

  // Compute dueDate automatically from invoiceDate + paymentTermsDays
  const computedDueDate = useMemo(() => {
    if (dueDate) return dueDate;
    if (!invoiceDate) return '';
    const base = new Date(`${invoiceDate}T00:00:00`);
    if (Number.isNaN(base.getTime())) return '';
    base.setDate(base.getDate() + (paymentTermsDays || 0));
    return base.toISOString().slice(0, 10);
  }, [dueDate, invoiceDate, paymentTermsDays]);

  const totals = useMemo(() => {
    let baseExempt = 0;
    let baseTaxable = 0;
    let taxAmount = 0;

    for (const line of items) {
      const qty = Number(line.quantity) || 0;
      const price = Number(line.unitPrice) || 0;
      const sub = Number((qty * price).toFixed(2));
      const tax = line.taxRate > 0 ? Number(((sub * line.taxRate) / 100).toFixed(2)) : 0;
      if (line.taxRate > 0) {
        baseTaxable += sub;
        taxAmount += tax;
      } else {
        baseExempt += sub;
      }
    }

    const total = Number((baseExempt + baseTaxable + taxAmount).toFixed(2));
    const rate = Number(exchangeRate) || 1;
    const totalUsd = currency === 'USD' ? total : Number((total / rate).toFixed(2));
    const totalVes = currency === 'VES' ? total : Number((total * rate).toFixed(2));

    return {
      baseExempt: Number(baseExempt.toFixed(2)),
      baseTaxable: Number(baseTaxable.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      total,
      totalUsd,
      totalVes,
    };
  }, [items, currency, exchangeRate]);

  const handleUpdateLine = (id: string, patch: Partial<InvoiceLineItem>) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleAddLine = () => {
    setItems((prev) => [...prev, createEmptyLine()]);
  };

  const handleRemoveLine = (id: string) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!branchId) {
      toast.error('Seleccione una sucursal para registrar la factura');
      return;
    }
    if (!supplierId) {
      toast.error('Seleccione el proveedor emisor de la factura');
      return;
    }
    if (!invoiceNumber.trim()) {
      toast.error('Ingrese el número de factura');
      return;
    }
    if (!exchangeRate || exchangeRate <= 0) {
      toast.error('La tasa de cambio debe ser mayor a 0');
      return;
    }

    const validItems = items.filter((it) => it.description.trim().length > 0 && it.quantity > 0 && it.unitPrice > 0);
    if (validItems.length === 0) {
      toast.error('Agregue al menos una línea con descripción, cantidad y monto mayor a 0');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        branchId,
        warehouseId: null,
        supplierId,
        invoiceType,
        expenseAccountId: expenseAccountId || null,
        invoiceNumber: invoiceNumber.trim(),
        controlNumber: controlNumber.trim() || undefined,
        invoiceDate: `${invoiceDate}T00:00:00`,
        currency,
        exchangeRate: Number(exchangeRate),
        isCredit,
        paymentTermsDays: Number(paymentTermsDays) || 0,
        dueDate: isCredit && computedDueDate ? computedDueDate : null,
        notes: notes.trim() || null,
        paymentMethod: !isCredit ? paymentMethod : undefined,
        bankAccountId: !isCredit && bankAccountId ? bankAccountId : null,
        referenceNumber: !isCredit && referenceNumber.trim() ? referenceNumber.trim() : undefined,
        items: validItems.map((it) => ({
          productId: null,
          description: it.description.trim(),
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          taxRate: Number(it.taxRate),
          discountPercent: 0,
        })),
      };

      const res = await fetch('/api/payables/purchases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || 'No se pudo registrar la factura del proveedor');
        return;
      }

      toast.success(
        isCredit
          ? `Factura ${invoiceNumber.trim()} registrada y enviada a Cuentas por Pagar (CxP).`
          : `Factura ${invoiceNumber.trim()} registrada y pagada de contado.`
      );
      onSuccess?.();
      onClose();
    } catch {
      toast.error('Error de red al registrar la factura');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Registrar Factura de Servicio, Mobiliario o Equipo"
      subtitle="Carga facturas sin inventario físico para generar CxP, programar pagos en Tesorería y emitir retenciones SENIAT"
      icon={<Receipt className="w-5 h-5 text-sky-600" />}
      size="4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Cabecera: Proveedor, Sucursal y Clasificación */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Proveedor *
            </label>
            <SearchableSelect
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              <option value="">-- Seleccione Proveedor --</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.rif})
                </option>
              ))}
            </SearchableSelect>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Tipo de Compra / Factura *
            </label>
            <SearchableSelect
              value={invoiceType}
              onChange={(e) => setInvoiceType(e.target.value as 'SERVICE' | 'FIXED_ASSET' | 'EXPENSE')}
            >
              <option value="SERVICE">Servicio (Mantenimiento, Honorarios, Fletes, Alquiler)</option>
              <option value="FIXED_ASSET">Mobiliario y Equipos (Activo Fijo)</option>
              <option value="EXPENSE">Gastos Administrativos / Operativos</option>
            </SearchableSelect>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {!activeBranchId && (
            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Sucursal *
              </label>
              <SearchableSelect value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">-- Seleccione Sucursal --</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          )}

          <div className={activeBranchId ? 'sm:col-span-2' : ''}>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Cuenta Contable de Gasto o Activo Fijo (Opcional)
            </label>
            <SearchableSelect
              value={expenseAccountId}
              onChange={(e) => setExpenseAccountId(e.target.value)}
            >
              <option value="">Automática según tipo de factura</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
        </div>

        {/* Datos Fiscales y Moneda */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <Input
              label="N° Factura *"
              placeholder="Ej. 0004512"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              required
            />
          </div>
          <div>
            <Input
              label="N° Control"
              placeholder="Ej. 00-001234"
              value={controlNumber}
              onChange={(e) => setControlNumber(e.target.value)}
            />
          </div>
          <div>
            <Input
              label="Fecha Emisión *"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Moneda *
            </label>
            <SearchableSelect
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'USD' | 'VES')}
            >
              <option value="USD">Dólares (USD)</option>
              <option value="VES">Bolívares (VES)</option>
            </SearchableSelect>
          </div>
          <div>
            <Input
              label="Tasa BCV *"
              type="number"
              step="0.0001"
              min="0.0001"
              value={exchangeRate}
              onChange={(e) => setExchangeRate(Number(e.target.value))}
              required
            />
          </div>
        </div>

        {/* Condición de Pago (Crédito CxP vs Contado) */}
        <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Condición de Pago
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCredit(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:ring-2 ${
                  isCredit
                    ? 'bg-sky-600 text-white'
                    : 'bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                A Crédito (Generar CxP)
              </button>
              <button
                type="button"
                onClick={() => setIsCredit(false)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:ring-2 ${
                  !isCredit
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                De Contado (Pago Inmediato)
              </button>
            </div>
          </div>

          {isCredit ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Días de Crédito"
                type="number"
                min="0"
                value={paymentTermsDays}
                onChange={(e) => {
                  setPaymentTermsDays(Number(e.target.value));
                  setDueDate('');
                }}
              />
              <Input
                label="Fecha de Vencimiento"
                type="date"
                value={computedDueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Método de Pago
                </label>
                <SearchableSelect
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  <option value="TRANSFER_VES">Transferencia (VES)</option>
                  <option value="PAGO_MOVIL">Pago Móvil (VES)</option>
                  <option value="TRANSFER_USD">Transferencia (USD)</option>
                  <option value="ZELLE">Zelle (USD)</option>
                  <option value="CASH_USD">Efectivo (USD)</option>
                  <option value="CASH_VES">Efectivo (VES)</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Cuenta Bancaria / Caja (Tesorería)
                </label>
                <SearchableSelect
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                >
                  <option value="">Sin descuento automático de banco</option>
                  {bankAccounts.map((ba) => (
                    <option key={ba.id} value={ba.id}>
                      {ba.bankName || ba.description || 'Cuenta'} ({ba.currency}) - {ba.accountNumber}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
              <Input
                label="N° Referencia"
                placeholder="Ej. 0091823"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Detalle de Conceptos / Ítems */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-sky-600" />
              Detalle de Conceptos / Servicios / Equipos
            </label>
            <Button type="button" variant="outline" size="sm" onClick={handleAddLine}>
              <Plus className="w-3.5 h-3.5 mr-1" />
              Agregar Línea
            </Button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {items.map((line) => {
              const lineSub = Number(((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0)).toFixed(2));
              const lineTotal = Number((lineSub * (1 + (Number(line.taxRate) || 0) / 100)).toFixed(2));
              return (
                <div
                  key={line.id}
                  className="grid grid-cols-12 gap-2 items-end p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#1E1F21]"
                >
                  <div className="col-span-12 sm:col-span-5">
                    <Input
                      label="Descripción *"
                      placeholder="Ej. Mantenimiento A/C o Escritorio ejecutivo"
                      value={line.description}
                      onChange={(e) => handleUpdateLine(line.id, { description: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Input
                      label="Cant."
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={line.quantity}
                      onChange={(e) => handleUpdateLine(line.id, { quantity: Number(e.target.value) })}
                      required
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Input
                      label={`Monto (${currency}) *`}
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={line.unitPrice}
                      onChange={(e) => handleUpdateLine(line.id, { unitPrice: Number(e.target.value) })}
                      required
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                      IVA %
                    </label>
                    <SearchableSelect
                      value={String(line.taxRate)}
                      onChange={(e) => handleUpdateLine(line.id, { taxRate: Number(e.target.value) })}
                    >
                      <option value="16">16% General</option>
                      <option value="8">8% Reducido</option>
                      <option value="0">0% Exento</option>
                    </SearchableSelect>
                  </div>
                  <div className="col-span-12 sm:col-span-1 flex items-center justify-between sm:justify-end gap-2 pb-1">
                    <span className="text-xs font-mono font-semibold text-neutral-700 dark:text-neutral-300 sm:hidden">
                      Total: {currency === 'USD' ? formatMoneyUSD(lineTotal) : formatMoneyVES(lineTotal)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveLine(line.id)}
                      disabled={items.length <= 1}
                      className="p-2 rounded-lg text-neutral-400 hover:text-red-600 disabled:opacity-30 focus-visible:ring-2"
                      title="Eliminar línea"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Observaciones */}
        <div>
          <Input
            label="Observaciones / Concepto General (Opcional)"
            placeholder="Ej. Servicio técnico mensual sede principal o Compra de mobiliario oficina"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {/* Resumen de Totales */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-3.5 rounded-lg border border-sky-200 dark:border-sky-900/50 bg-sky-50/60 dark:bg-sky-950/20">
          <div className="text-xs text-neutral-600 dark:text-neutral-400 space-y-0.5">
            <p>
              Base Exenta:{' '}
              <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                {currency === 'USD' ? formatMoneyUSD(totals.baseExempt) : formatMoneyVES(totals.baseExempt)}
              </span>{' '}
              | Base Imponible:{' '}
              <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                {currency === 'USD' ? formatMoneyUSD(totals.baseTaxable) : formatMoneyVES(totals.baseTaxable)}
              </span>
            </p>
            <p>
              IVA:{' '}
              <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                {currency === 'USD' ? formatMoneyUSD(totals.taxAmount) : formatMoneyVES(totals.taxAmount)}
              </span>
            </p>
          </div>

          <div className="text-right">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase">
              Total Factura
            </p>
            <p className="text-lg font-bold font-mono text-sky-700 dark:text-sky-400">
              {currency === 'USD' ? formatMoneyUSD(totals.totalUsd) : formatMoneyVES(totals.totalVes)}
            </p>
            {currency === 'VES' && (
              <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                Equiv. CxP: {formatMoneyUSD(totals.totalUsd)}
              </p>
            )}
          </div>
        </div>

        {/* Acciones */}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Registrando...' : isCredit ? 'Registrar y Generar CxP' : 'Registrar Factura Pagada'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
