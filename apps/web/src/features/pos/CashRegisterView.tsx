import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { DataTable, Column } from "../../components/ui/DataTable";
import {
  DollarSign,
  FileText,
  Plus,
  Minus,
  Lock,
  Unlock,
  Printer,
  History,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  X,
  CreditCard,
  Building2,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore, isSupervisorOrAdminRole } from "../../stores/authStore";
import { FiscalReportModal, FiscalReportData } from "./FiscalReportModal";
import {
  formatNumber,
  formatCurrency,
  formatMoneyUSD,
  formatMoneyVES,
  parseFormattedNumber,
} from "@ero/shared";
import { PdfViewerModal } from "../../components/ui/PdfViewerModal";
import { Modal } from "../../components/ui/Modal";
import { SearchableSelect } from "../../components/ui/SearchableSelect";

interface CashRegister {
  id: string;
  branchId: string;
  code: string;
  name: string;
  fiscalPrinterSerial?: string | null;
  invoiceMode: string;
  warehouseId?: string | null;
  warehouseName?: string | null;
  defaultBankAccountIdVES?: string | null;
  defaultBankAccountIdUSD?: string | null;
  isActive: boolean;
  activeShiftId?: string | null;
  activeCashierName?: string | null;
  hasActiveShift: boolean;
  acceptsOrders?: boolean;
}

interface CurrentShiftSummary {
  totalInvoices: number;
  cashSalesUSD: number;
  cashSalesVES: number;
  pagomovilVES: number;
  debitVES: number;
  creditVES?: number;
  posBatchVES?: number;
  zelleUSD: number;
  otherVES?: number;
  otherUSD?: number;
  totalCollectedVES?: number;
  totalCollectedUSD?: number;
  totalIGTFUSD: number;
  inflowsUSD: number;
  outflowsUSD: number;
  inflowsVES: number;
  outflowsVES: number;
}

interface CurrentShift {
  id: string;
  cashRegisterId: string;
  cashRegisterCode: string;
  cashRegisterName: string;
  fiscalPrinterSerial?: string | null;
  invoiceMode: string;
  defaultBankAccountIdVES?: string | null;
  defaultBankAccountIdUSD?: string | null;
  branchId: string;
  userId: string;
  cashierName: string;
  openedAt: string;
  initialCashUSD: number;
  initialCashVES: number;
  expectedCashUSD: number;
  expectedCashVES: number;
  summary: CurrentShiftSummary;
  status: string;
  notes?: string | null;
}

interface BankAccountOption {
  id: string;
  bankName: string;
  accountNumber: string;
  currency: "USD" | "VES";
  currentBalance: number;
  description?: string;
}

interface FiscalReportItem {
  id: string;
  reportType: "X" | "Z";
  zNumber?: number | null;
  cashRegisterCode: string;
  cashRegisterName: string;
  cashierName: string;
  reportDate: string;
  invoicesCount: number;
  firstInvoiceNumber: string;
  lastInvoiceNumber: string;
  baseExempt: number;
  baseTaxableGeneral: number;
  taxGeneral: number;
  igtfAmount: number;
  totalSales: number;
  rawContent?: string;
}

export const CashRegisterView: React.FC = () => {
  const navigate = useNavigate();
  const { activeBranchId, token, user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<"SHIFT" | "HISTORY">("SHIFT");
  const [loading, setLoading] = useState(false);

  const canAudit =
    user?.permissions?.includes("pos.audit_shifts") ||
    ["admin", "superadmin", "supervisor"].includes(user?.role || "");

  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [currentShift, setCurrentShift] = useState<CurrentShift | null>(null);
  const [fiscalReports, setFiscalReports] = useState<FiscalReportItem[]>([]);

  // Determinar si la caja activa (o la sucursal) opera en modalidad fiscal
  const isFiscal = useMemo(() => {
    if (currentShift) {
      return (
        currentShift.invoiceMode === "fiscal_printer" ||
        Boolean(
          currentShift.fiscalPrinterSerial &&
          currentShift.fiscalPrinterSerial.trim(),
        )
      );
    }
    return registers.some(
      (r) =>
        r.invoiceMode === "fiscal_printer" ||
        Boolean(r.fiscalPrinterSerial && r.fiscalPrinterSerial.trim()),
    );
  }, [currentShift, registers]);

  // Si la caja no es fiscal y estaba en la pestaña de historial fiscal, regresar a turno
  useEffect(() => {
    if (!isFiscal && activeTab === "HISTORY") {
      setActiveTab("SHIFT");
    }
  }, [isFiscal, activeTab]);

  // Modales
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [showFiscalModal, setShowFiscalModal] = useState(false);
  const [activeFiscalReport, setActiveFiscalReport] =
    useState<FiscalReportData | null>(null);
  const [duplicateZPrompt, setDuplicateZPrompt] = useState<{
    isOpen: boolean;
    requireSupervisor: boolean;
    existingZNumber: number | null;
    reason: string;
    username: string;
    password: string;
  } | null>(null);
  const [pdfModal, setPdfModal] = useState<{
    isOpen: boolean;
    endpoint: string | null;
    title: string;
    filename?: string;
  }>({
    isOpen: false,
    endpoint: null,
    title: "",
  });

  // Form State: Apertura de Turno
  const [openRegisterId, setOpenRegisterId] = useState("");
  const [openInitialUSD, setOpenInitialUSD] = useState<number>(0);
  const [openInitialVES, setOpenInitialVES] = useState<number>(0);
  const [openNotes, setOpenNotes] = useState("");

  // Form State: Cierre de Turno y Depósito a Bancos
  const [countedCashUSD, setCountedCashUSD] = useState<number>(0);
  const [countedCashVES, setCountedCashVES] = useState<number>(0);
  const [closeNotes, setCloseNotes] = useState("");

  // Cuentas Bancarias de Tesorería para Depósito
  const [bankAccounts, setBankAccounts] = useState<BankAccountOption[]>([]);
  const [depositBankAccountIdVES, setDepositBankAccountIdVES] =
    useState<string>("");
  const [depositAmountVES, setDepositAmountVES] = useState<number>(0);
  const [depositAmountVESInput, setDepositAmountVESInput] =
    useState<string>("0");
  const [depositReferenceVES, setDepositReferenceVES] = useState<string>("");
  const [depositBankAccountIdUSD, setDepositBankAccountIdUSD] =
    useState<string>("");
  const [depositAmountUSD, setDepositAmountUSD] = useState<number>(0);
  const [depositAmountUSDInput, setDepositAmountUSDInput] =
    useState<string>("0");
  const [depositReferenceUSD, setDepositReferenceUSD] = useState<string>("");

  // Form State: Movimiento Manual
  const [movementType, setMovementType] = useState<"INFLOW" | "OUTFLOW">(
    "OUTFLOW",
  );
  const [movementCurrency, setMovementCurrency] = useState<"USD" | "VES">(
    "USD",
  );
  const [movementAmount, setMovementAmount] = useState<number>(0);
  const [movementReason, setMovementReason] = useState("");

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchCurrentState();
  }, [activeBranchId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showFiscalModal) setShowFiscalModal(false);
        else if (showMovementModal) setShowMovementModal(false);
        else if (showCloseShiftModal) setShowCloseShiftModal(false);
        else if (showOpenShiftModal) setShowOpenShiftModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    showFiscalModal,
    showMovementModal,
    showCloseShiftModal,
    showOpenShiftModal,
  ]);

  const fetchCurrentState = async () => {
    setLoading(true);
    try {
      const branchParam = activeBranchId ? `?branchId=${activeBranchId}` : "";
      const headers = token ? { Authorization: `Bearer ${token}` } : undefined;

      // 1. Cajas
      let currentRegs: CashRegister[] = [];
      const regRes = await fetch(`/api/pos/registers${branchParam}`, {
        headers,
      });
      if (regRes.ok) {
        const json = await regRes.json();
        if (json.success && json.data) {
          currentRegs = json.data;
          setRegisters(currentRegs);
        }
      }

      // 2. Turno Actual
      let currShift: CurrentShift | null = null;
      const shiftRes = await fetch(`/api/pos/shifts/current${branchParam}`, {
        headers,
      });
      if (shiftRes.ok) {
        const json = await shiftRes.json();
        if (json.success) {
          currShift = json.data || null;
          setCurrentShift(currShift);
          if (json.data) {
            const expUSD = json.data.expectedCashUSD || 0;
            const expVES = json.data.expectedCashVES || 0;
            const posVES =
              json.data.summary?.posBatchVES ||
              (json.data.summary?.debitVES || 0) +
                (json.data.summary?.creditVES || 0);
            const totalVES =
              json.data.summary?.totalCollectedVES ||
              expVES + posVES + (json.data.summary?.pagomovilVES || 0);
            setCountedCashUSD(expUSD);
            setCountedCashVES(expVES);
            setDepositAmountUSD(expUSD);
            setDepositAmountUSDInput(String(expUSD));
            const initDepositVES =
              expVES > 0 ? expVES : posVES > 0 ? posVES : totalVES;
            setDepositAmountVES(initDepositVES);
            setDepositAmountVESInput(String(initDepositVES));
            if (json.data.defaultBankAccountIdVES) {
              setDepositBankAccountIdVES(json.data.defaultBankAccountIdVES);
            }
            if (json.data.defaultBankAccountIdUSD) {
              setDepositBankAccountIdUSD(json.data.defaultBankAccountIdUSD);
            }
          }
        }
      }

      // 3. Historial de Reportes Fiscales (solo si la caja/turno es fiscal)
      const isShiftFiscal = currShift
        ? currShift.invoiceMode === "fiscal_printer" ||
          Boolean(
            currShift.fiscalPrinterSerial &&
            currShift.fiscalPrinterSerial.trim(),
          )
        : currentRegs.some(
            (r) =>
              r.invoiceMode === "fiscal_printer" ||
              Boolean(r.fiscalPrinterSerial && r.fiscalPrinterSerial.trim()),
          );

      if (isShiftFiscal) {
        const repRes = await fetch(`/api/pos/fiscal-reports${branchParam}`, {
          headers,
        });
        if (repRes.ok) {
          const json = await repRes.json();
          if (json.success && json.data) setFiscalReports(json.data);
        }
      } else {
        setFiscalReports([]);
      }

      // 4. Cuentas Bancarias de Tesorería para Depósitos
      const accRes = await fetch("/api/treasury/accounts", { headers });
      if (accRes.ok) {
        const json = await accRes.json();
        if (json.success && Array.isArray(json.data)) {
          setBankAccounts(json.data);
        }
      }
    } catch {
      setRegisters([]);
      setCurrentShift(null);
      setFiscalReports([]);
    } finally {
      setLoading(false);
    }
  };

  // Apertura de turno
  const handleOpenShift = async () => {
    if (!openRegisterId) {
      toast.error("Debe seleccionar una caja registradora");
      return;
    }
    const selectedRegister = registers.find((r) => r.id === openRegisterId);
    if (selectedRegister?.hasActiveShift) {
      toast.error(
        `La caja ${selectedRegister.code} ya tiene un turno abierto por ${selectedRegister.activeCashierName || "otro cajero"}`,
      );
      return;
    }
    setSubmitting(true);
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
            selectedRegister?.branchId ||
            "b1111111-1111-1111-1111-111111111111",
          initialCashUSD: Number(openInitialUSD) || 0,
          initialCashVES: Number(openInitialVES) || 0,
          notes: openNotes || null,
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
      fetchCurrentState();
    } catch (err: any) {
      toast.error(err.message || "Error al abrir turno");
    } finally {
      setSubmitting(false);
    }
  };

  // Cierre de turno (Arqueo de cajero)
  const handleCloseShift = async () => {
    if (!currentShift) return;

    const shiftDiffUSD = Number(
      (
        (Number(countedCashUSD) || 0) - (currentShift.expectedCashUSD || 0)
      ).toFixed(2),
    );
    const shiftDiffVES = Number(
      (
        (Number(countedCashVES) || 0) - (currentShift.expectedCashVES || 0)
      ).toFixed(2),
    );
    const isMajorDiscrepancy =
      Math.abs(shiftDiffUSD) >= 1.0 || Math.abs(shiftDiffVES) >= 50.0;

    if (isMajorDiscrepancy && !closeNotes.trim()) {
      toast.error(
        "El arqueo presenta un descuadre significativo. Debe ingresar una justificación obligatoria en las observaciones antes de confirmar el cierre.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/pos/shifts/close", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          shiftId: currentShift.id,
          finalCashUSDCounted: Number(countedCashUSD) || 0,
          finalCashVESCounted: Number(countedCashVES) || 0,
          notes: closeNotes || null,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Error al cerrar el turno");
      }

      const closedShiftId = currentShift.id;
      if (json.data?.hasDiscrepancy) {
        toast.warning(
          "Turno cerrado con diferencia. Se ha generado un Reporte de Auditoría y notificado a la supervisión.",
          { duration: 6000 },
        );
      } else {
        toast.success(
          "Turno de caja cerrado exitosamente con arqueo cuadrado.",
        );
      }

      setShowCloseShiftModal(false);
      fetchCurrentState();

      // Abrir comprobante PDF de Cierre y Arqueo de Caja resultante
      setPdfModal({
        isOpen: true,
        endpoint: `/api/pos/shifts/${closedShiftId}/pdf`,
        title: "Acta Oficial de Cierre y Arqueo de Caja",
        filename: `cierre_caja_${closedShiftId}.pdf`,
      });
    } catch (err: any) {
      toast.error(err.message || "Error al cerrar turno");
    } finally {
      setSubmitting(false);
    }
  };

  // Registrar Movimiento Manual
  const handleRegisterMovement = async () => {
    if (!currentShift) return;
    if (movementAmount <= 0) {
      toast.error("El monto del movimiento debe ser mayor a 0");
      return;
    }
    if (!movementReason.trim()) {
      toast.error("Debe indicar el motivo o concepto del movimiento");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/pos/shifts/movements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          shiftId: currentShift.id,
          type: movementType,
          currency: movementCurrency,
          amount: Number(movementAmount),
          reason: movementReason.trim(),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Error al registrar movimiento");
      }

      toast.success("Movimiento registrado en caja");
      setShowMovementModal(false);
      setMovementAmount(0);
      setMovementReason("");
      fetchCurrentState();
    } catch (err: any) {
      toast.error(err.message || "Error al registrar movimiento");
    } finally {
      setSubmitting(false);
    }
  };

  // Generar Reporte X o Z
  const handleGenerateFiscalReport = async (
    reportType: "X" | "Z",
    extra?: {
      forceDuplicateZ?: boolean;
      supervisorUsernameOrEmail?: string;
      supervisorPassword?: string;
      selfAuthorize?: boolean;
      duplicateReason?: string;
    },
  ) => {
    if (!currentShift) {
      toast.error("No hay un turno activo para emitir el reporte fiscal");
      return;
    }
    if (!isFiscal) {
      toast.error("Esta caja registradora no está configurada como fiscal");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/pos/fiscal-reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          cashRegisterId: currentShift.cashRegisterId,
          branchId: currentShift.branchId,
          shiftId: currentShift.id,
          reportType,
          ...(extra || {}),
        }),
      });

      const json = await res.json();
      if (
        res.status === 409 &&
        (json?.error?.code === "DUPLICATE_Z_SUPERVISOR_REQUIRED" ||
          json?.error?.code === "DUPLICATE_Z_CONFIRMATION_REQUIRED")
      ) {
        setDuplicateZPrompt({
          isOpen: true,
          requireSupervisor: Boolean(
            json.error?.meta?.requireSupervisorApproval,
          ),
          existingZNumber: json.error?.meta?.existingZNumber ?? null,
          reason: "",
          username: "",
          password: "",
        });
        return;
      }

      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Error al emitir reporte fiscal",
        );
      }

      setDuplicateZPrompt(null);

      const baseMsg =
        reportType === "Z"
          ? "Reporte Z (Cierre Diario SENIAT) generado y guardado en BD"
          : "Reporte X (Corte Parcial) generado con éxito";
      if (json.data?.printerPrinted) {
        toast.success(
          `${baseMsg}. ${json.data.printerMessage}${json.data.memoryRead ? " (Memoria Fiscal Z leída)" : ""}`,
        );
      } else {
        toast.success(baseMsg);
        if (json.data?.printerMessage) {
          toast.info(json.data.printerMessage);
        }
      }

      setActiveFiscalReport(json.data);
      setShowFiscalModal(true);
      fetchCurrentState();
    } catch (err: any) {
      toast.error(err.message || "Error al generar reporte fiscal");
    } finally {
      setSubmitting(false);
    }
  };

  // Cálculo de diferencia de arqueo en el modal de cierre
  const diffUSD = currentShift
    ? Number((countedCashUSD - currentShift.expectedCashUSD).toFixed(2))
    : 0;
  const diffVES = currentShift
    ? Number((countedCashVES - currentShift.expectedCashVES).toFixed(2))
    : 0;

  // Columnas para el historial de reportes fiscales
  const reportColumns: Column<FiscalReportItem>[] = [
    {
      header: "Fecha / Hora",
      accessorKey: "reportDate",
      cell: (r) => (
        <div className="flex flex-col text-xs">
          <span className="font-semibold text-neutral-800">
            {new Date(r.reportDate).toLocaleDateString("es-VE")}
          </span>
          <span className="text-[11px] text-neutral-400">
            {new Date(r.reportDate).toLocaleTimeString("es-VE")}
          </span>
        </div>
      ),
    },
    {
      header: "Tipo",
      accessorKey: "reportType",
      cell: (r) => (
        <Badge variant={r.reportType === "Z" ? "danger" : "info"}>
          {r.reportType === "Z"
            ? `Reporte Z ${r.zNumber ? `(Z-${r.zNumber.toString().padStart(4, "0")})` : ""}`
            : "Reporte X"}
        </Badge>
      ),
    },
    {
      header: "Caja / Cajero",
      cell: (r) => (
        <div className="flex flex-col text-xs">
          <span className="font-medium text-neutral-900">
            {r.cashRegisterCode}
          </span>
          <span className="text-[11px] text-neutral-500">{r.cashierName}</span>
        </div>
      ),
    },
    {
      header: "Facturas",
      cell: (r) => (
        <div className="flex flex-col text-xs font-mono">
          <span>
            {r.firstInvoiceNumber} al {r.lastInvoiceNumber}
          </span>
          <span className="text-[10px] text-neutral-400">
            {r.invoicesCount} doc(s)
          </span>
        </div>
      ),
    },
    {
      header: "Base Imp. (16%)",
      accessorKey: "baseTaxableGeneral",
      cell: (r) => (
        <span className="font-mono text-xs">
          {formatMoneyUSD(r.baseTaxableGeneral)}
        </span>
      ),
    },
    {
      header: "IVA (16%)",
      accessorKey: "taxGeneral",
      cell: (r) => (
        <span className="font-mono text-xs">
          {formatMoneyUSD(r.taxGeneral)}
        </span>
      ),
    },
    {
      header: "IGTF (3%)",
      accessorKey: "igtfAmount",
      cell: (r) => (
        <span className="font-mono text-xs">
          {formatMoneyUSD(r.igtfAmount)}
        </span>
      ),
    },
    {
      header: "Total Ventas",
      accessorKey: "totalSales",
      cell: (r) => (
        <span className="font-mono font-bold text-xs text-neutral-900">
          {formatMoneyUSD(r.totalSales)}
        </span>
      ),
    },
    {
      header: "Acción",
      cell: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setPdfModal({
                isOpen: true,
                endpoint: `/api/pos/fiscal-reports/${r.id}/pdf`,
                title: `Acta Fiscal de Caja (${r.reportType})`,
                filename: `acta_fiscal_${r.reportType}_${r.id}.pdf`,
              })
            }
            title="Descargar o Ver Acta en PDF"
            className="h-8 px-2 text-xs text-sky-700 hover:text-sky-800"
          >
            <FileText className="w-3.5 h-3.5 mr-1 text-sky-600" />
            PDF
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActiveFiscalReport({
                reportType: r.reportType,
                zNumber: r.zNumber,
                cashRegisterCode: r.cashRegisterCode,
                fiscalPrinterSerial: "Z1B89201928",
                reportDate: r.reportDate,
                invoicesCount: r.invoicesCount,
                firstInvoiceNumber: r.firstInvoiceNumber,
                lastInvoiceNumber: r.lastInvoiceNumber,
                baseExempt: r.baseExempt,
                baseTaxableGeneral: r.baseTaxableGeneral,
                taxGeneral: r.taxGeneral,
                igtfAmount: r.igtfAmount,
                totalSales: r.totalSales,
                formattedText: r.rawContent,
              });
              setShowFiscalModal(true);
            }}
          >
            <Printer className="w-3.5 h-3.5 mr-1" />
            Ver Ticket
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
              {isFiscal
                ? "Cierre de Caja & Arqueo Fiscal (SENIAT)"
                : "Cierre de Caja & Arqueo"}
            </h1>
            {currentShift ? (
              <Badge variant="success">TURNO ABIERTO</Badge>
            ) : (
              <Badge variant="neutral">CAJA CERRADA</Badge>
            )}
            {!isFiscal && currentShift && (
              <Badge variant="neutral" className="text-xs">
                NO FISCAL
              </Badge>
            )}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {isFiscal
              ? "Arqueo de efectivo en divisas y bolívares, control de turnos y emisión de Reportes X / Z homologados."
              : "Arqueo de efectivo en divisas y bolívares y control de turnos de caja."}
          </p>
        </div>

        {/* Botones de Acción Global */}
        <div className="flex items-center gap-2">
          {canAudit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/pos/auditoria-arqueos")}
              className="border-neutral-300 text-neutral-700 hover:bg-neutral-100"
            >
              <ClipboardCheck className="w-4 h-4 mr-1.5 text-sky-600" />
              Verificación de Arqueos & Depósitos
            </Button>
          )}
          {currentShift ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowMovementModal(true)}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                Movimiento de Caja
              </Button>
              {isFiscal && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={submitting}
                    onClick={() => handleGenerateFiscalReport("X")}
                  >
                    <Printer className="w-4 h-4 mr-1.5" />
                    Reporte X
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={submitting}
                    onClick={() => handleGenerateFiscalReport("Z")}
                    className="text-red-700 border-red-200 hover:bg-red-50"
                  >
                    <Printer className="w-4 h-4 mr-1.5" />
                    Reporte Z
                  </Button>
                </>
              )}
              <Button
                size="sm"
                onClick={() => {
                  const expUSD = currentShift.expectedCashUSD || 0;
                  const expVES = currentShift.expectedCashVES || 0;
                  const posVES =
                    currentShift.summary?.posBatchVES ||
                    (currentShift.summary?.debitVES || 0) +
                      (currentShift.summary?.creditVES || 0);
                  const totalVES =
                    currentShift.summary?.totalCollectedVES ||
                    expVES + posVES + (currentShift.summary?.pagomovilVES || 0);
                  setCountedCashUSD(expUSD);
                  setCountedCashVES(expVES);
                  setDepositAmountUSD(expUSD);
                  setDepositAmountUSDInput(String(expUSD));
                  const initVES =
                    expVES > 0 ? expVES : posVES > 0 ? posVES : totalVES;
                  setDepositAmountVES(initVES);
                  setDepositAmountVESInput(String(initVES));
                  setShowCloseShiftModal(true);
                }}
              >
                <Lock className="w-4 h-4 mr-1.5" />
                Arqueo & Cierre
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setPdfModal({
                    isOpen: true,
                    endpoint: `/api/pos/shifts/${currentShift.id}/pdf`,
                    title: `Acta de Caja - Turno ${currentShift.cashRegisterCode}`,
                    filename: `acta_caja_${currentShift.cashRegisterCode}.pdf`,
                  })
                }
                title="Ver / Imprimir Acta Oficial de Caja en PDF"
              >
                <FileText className="w-4 h-4 mr-1.5 text-sky-600" />
                Acta PDF
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                const available = registers.find((r) => !r.hasActiveShift);
                if (available) {
                  setOpenRegisterId(available.id);
                } else if (registers.length > 0) {
                  setOpenRegisterId(registers[0].id);
                }
                setShowOpenShiftModal(true);
              }}
            >
              <Unlock className="w-4 h-4 mr-1.5" />
              Abrir Turno de Caja
            </Button>
          )}
        </div>
      </div>

      {/* Tabs (Solo se muestra selector si la caja es fiscal para poder acceder a su historial) */}
      {isFiscal && (
        <div className="flex border-b border-neutral-200 text-xs font-semibold gap-6">
          <button
            onClick={() => setActiveTab("SHIFT")}
            className={`pb-2.5 transition-colors border-b-2 ${
              activeTab === "SHIFT"
                ? "border-sky-600 text-sky-300"
                : "border-transparent text-neutral-300 hover:text-neutral-800"
            }`}
          >
            Estado del Turno & Arqueo en Vivo
          </button>
          <button
            onClick={() => setActiveTab("HISTORY")}
            className={`pb-2.5 transition-colors border-b-2 ${
              activeTab === "HISTORY"
                ? "border-sky-600 text-sky-300"
                : "border-transparent text-neutral-300 hover:text-neutral-800"
            }`}
          >
            Historial de Reportes Fiscales (X / Z)
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-28 bg-neutral-200/80 dark:bg-neutral-800 rounded-lg animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="h-24 bg-neutral-200/60 dark:bg-neutral-800/60 rounded-lg animate-pulse" />
            <div className="h-24 bg-neutral-200/60 dark:bg-neutral-800/60 rounded-lg animate-pulse" />
            <div className="h-24 bg-neutral-200/60 dark:bg-neutral-800/60 rounded-lg animate-pulse" />
            <div className="h-24 bg-neutral-200/60 dark:bg-neutral-800/60 rounded-lg animate-pulse" />
          </div>
        </div>
      ) : activeTab === "SHIFT" ? (
        currentShift ? (
          <div className="space-y-6">
            {/* Banner Informativo del Turno */}
            <div className="bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-lg text-white flex items-center justify-center text-sm text-center font-bold bg-sky-950 p-6 ">
                  {currentShift.cashRegisterCode}
                </div>
                <div>
                  <div className="font-bold font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
                    {currentShift.cashRegisterName}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                    Cajero:{" "}
                    <span className="font-semibold">
                      {currentShift.cashierName}
                    </span>{" "}
                    • Apertura:{" "}
                    <span className="font-mono ">
                      {new Date(currentShift.openedAt).toLocaleTimeString(
                        "es-VE",
                      )}
                    </span>
                    {isFiscal ? (
                      <>
                        {" "}
                        • Serial Fiscal:{" "}
                        <span className="font-mono ">
                          {currentShift.fiscalPrinterSerial || "N/A"}
                        </span>
                      </>
                    ) : (
                      <>
                        {" "}
                        • Modalidad:{" "}
                        <span className="font-medium text-neutral-300">
                          No Fiscal
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 text-neutral-400">
                <div>
                  <span className="text-neutral-400">Saldo Inicial USD:</span>{" "}
                  <span className="font-mono font-bold text-neutral-300">
                    {formatMoneyUSD(currentShift.initialCashUSD)}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-400">Saldo Inicial Bs:</span>{" "}
                  <span className="font-mono font-bold text-neutral-300">
                    {formatMoneyVES(currentShift.initialCashVES)}
                  </span>
                </div>
              </div>
            </div>

            {/* Tarjetas de Métricas de Recaudación */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="p-4 border-l-4 border-l-[#007BFF] dark:border-l-[#3D91FF] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
                <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider block">
                  Efectivo en Divisas (Esperado)
                </span>
                <div className="text-2xl font-bold font-mono text-[#007BFF] dark:text-[#3D91FF] mt-1">
                  {formatMoneyUSD(currentShift.expectedCashUSD)}
                </div>
                <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
                  Ventas: {formatMoneyUSD(currentShift.summary.cashSalesUSD)} •
                  Salidas: -{formatMoneyUSD(currentShift.summary.outflowsUSD)}
                </div>
              </Card>

              <Card className="p-4 border-l-4 border-l-[#28A745] dark:border-l-[#4ADE80] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
                <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider block">
                  Efectivo en Bolívares (Esperado)
                </span>
                <div className="text-2xl font-bold font-mono text-[#28A745] dark:text-[#4ADE80] mt-1">
                  {formatMoneyVES(currentShift.expectedCashVES)}
                </div>
                <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
                  Ventas en Bs físico en caja
                </div>
              </Card>

              <Card className="p-4 border-l-4 border-l-[#17A2B8] dark:border-l-[#38C9DD] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
                <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider block">
                  Pagos Digitales en Bs
                </span>
                <div className="text-2xl font-bold font-mono text-[#17A2B8] dark:text-[#38C9DD] mt-1">
                  {formatMoneyVES(
                    currentShift.summary.pagomovilVES +
                      currentShift.summary.debitVES,
                  )}
                </div>
                <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
                  Pago Móvil:{" "}
                  {formatMoneyVES(currentShift.summary.pagomovilVES)} • Débito:{" "}
                  {formatMoneyVES(currentShift.summary.debitVES)}
                </div>
              </Card>

              <Card className="p-4 border-l-4 border-l-[#FFC107] dark:border-l-[#FBBF24] bg-white dark:bg-[#1E1F21] rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs">
                <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider block">
                  Zelle / IGTF Divisas
                </span>
                <div className="text-2xl font-bold font-mono text-[#b28500] dark:text-[#FBBF24] mt-1">
                  {formatMoneyUSD(currentShift.summary.zelleUSD)}
                </div>
                <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
                  IGTF 3% recaudado:{" "}
                  {formatMoneyUSD(currentShift.summary.totalIGTFUSD)}
                </div>
              </Card>
            </div>

            {/* Detalle de Métodos de Pago y Desglose */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Desglose por Método de Pago */}
              <Card className="p-5 space-y-4 p-3 bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-lg border border-sky-200 dark:border-sky-800">
                <h3 className="text-sm font-bold font-bold text-neutral-900 dark:text-neutral-100 tracking-tightpb-2">
                  Desglose por Método de Cobro en el Turno
                </h3>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-sky-300 dark:border-sky-900">
                    <span className="text-neutral-400">
                      Efectivo Divisas ($)
                    </span>
                    <span className="font-mono font-semibold">
                      {formatMoneyUSD(currentShift.summary.cashSalesUSD)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-sky-300 dark:border-sky-900">
                    <span className="text-neutral-400">
                      Efectivo Bolívares (Bs en Gaveta)
                    </span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                      {formatMoneyVES(currentShift.summary.cashSalesVES)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <span className="text-neutral-400">
                      Punto de Venta - Tarjeta de Débito
                    </span>
                    <span className="font-mono font-semibold">
                      {formatMoneyVES(currentShift.summary.debitVES)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <span className="text-neutral-400">
                      Punto de Venta - Tarjeta de Crédito
                    </span>
                    <span className="font-mono font-semibold">
                      {formatMoneyVES(currentShift.summary.creditVES || 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 bg-sky-50/60 dark:bg-sky-950/30 p-4 rounded-lg border border-sky-200 dark:border-sky-800 gap-4">
                    <span className="font-bold">
                      Lote Consolidado Punto de Venta (POS):
                    </span>
                    <span className="font-mono font-bold">
                      {formatMoneyVES(
                        currentShift.summary.posBatchVES ||
                          (currentShift.summary.debitVES || 0) +
                            (currentShift.summary.creditVES || 0),
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <span className="text-neutral-400">
                      Pago Móvil Bancario
                    </span>
                    <span className="font-mono font-semibold">
                      {formatMoneyVES(currentShift.summary.pagomovilVES)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <span className="text-neutral-400">
                      Transferencia / Zelle ($)
                    </span>
                    <span className="font-mono font-semibold">
                      {formatMoneyUSD(currentShift.summary.zelleUSD)}
                    </span>
                  </div>
                  {((currentShift.summary.otherVES || 0) > 0 ||
                    (currentShift.summary.otherUSD || 0) > 0) && (
                    <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                      <span className="text-neutral-400">
                        Otros Medios de Pago
                      </span>
                      <span className="font-mono font-semibold">
                        {(currentShift.summary.otherVES || 0) > 0
                          ? formatMoneyVES(currentShift.summary.otherVES)
                          : ""}
                        {(currentShift.summary.otherUSD || 0) > 0
                          ? ` ${formatMoneyUSD(currentShift.summary.otherUSD)}`
                          : ""}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-neutral-200 font-bold text-neutral-500">
                    <span className="dark:text-sky-300 text-sky-700">
                      Total Recaudado en Bolívares (VES):
                    </span>
                    <span className="font-mono dark:text-sky-300 text-sky-700 font-extrabold text-sm">
                      {formatMoneyVES(
                        currentShift.summary.totalCollectedVES ||
                          currentShift.summary.cashSalesVES +
                            (currentShift.summary.posBatchVES || 0) +
                            currentShift.summary.pagomovilVES,
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-neutral-100 font-medium text-neutral-400">
                    <span>Documentos / Facturas Emitidas:</span>
                    <span className="font-mono font-semibold">
                      {currentShift.summary.totalInvoices} operaciones
                    </span>
                  </div>
                </div>
              </Card>

              {/* Movimientos de Caja Registrados */}
              <Card className="p-5 space-y-4 bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-lg border border-sky-200 dark:border-sky-800">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                  <h3 className="text-sm font-bold font-bold text-neutral-900 dark:text-neutral-100 tracking-tightpb-2">
                    Movimientos Manuales (Entradas y Salidas)
                  </h3>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowMovementModal(true)}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Registrar
                  </Button>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <div className="flex items-center gap-2">
                      <ArrowDownRight className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                      <span>Entradas de Efectivo (USD)</span>
                    </div>
                    <span className="font-mono text-emerald-700 dark:text-emerald-300">
                      +{formatMoneyUSD(currentShift.summary.inflowsUSD)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <div className="flex items-center gap-2">
                      <ArrowUpRight className="w-4 h-4 text-amber-600" />
                      <span>Salidas de Efectivo (USD)</span>
                    </div>
                    <span className="font-mono text-amber-600">
                      -{formatMoneyUSD(currentShift.summary.outflowsUSD)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <div className="flex items-center gap-2">
                      <ArrowDownRight className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                      <span>Entradas de Efectivo (VES)</span>
                    </div>
                    <span className="font-mono text-emerald-700 dark:text-emerald-300">
                      +{formatMoneyVES(currentShift.summary.inflowsVES)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-neutral-50">
                    <div className="flex items-center gap-2">
                      <ArrowUpRight className="w-4 h-4 text-amber-600" />
                      <span>Salidas de Efectivo (VES)</span>
                    </div>
                    <span className="font-mono text-amber-600">
                      -{formatMoneyVES(currentShift.summary.outflowsVES)}
                    </span>
                  </div>
                  <div className="bg-sky-50/60 dark:bg-sky-950/30 p-4 rounded-lg border border-sky-200 dark:border-sky-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    Nota: Los movimientos de caja afectan directamente el saldo
                    teórico esperado en gaveta durante el arqueo final.
                  </div>
                </div>
              </Card>
            </div>
          </div>
        ) : (
          <Card className="p-12 text-center flex flex-col items-center justify-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-neutral-900">
                No hay ningún turno de caja abierto
              </h3>
              <p className="text-xs text-neutral-500 max-w-sm mt-1">
                {isFiscal
                  ? "Para comenzar a facturar en el Punto de Venta y emitir tickets fiscales SENIAT, debes realizar la apertura de turno indicando el fondo de caja inicial."
                  : "Para comenzar a facturar en el Punto de Venta, debes realizar la apertura de turno indicando el fondo de caja inicial."}
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                if (registers.length > 0) setOpenRegisterId(registers[0].id);
                setShowOpenShiftModal(true);
              }}
            >
              <Unlock className="w-4 h-4 mr-1.5" />
              Abrir Turno de Caja Ahora
            </Button>
          </Card>
        )
      ) : (
        /* Pestaña: Historial de Reportes Fiscales */
        <Card className="p-4">
          <DataTable
            data={fiscalReports}
            columns={reportColumns}
            searchPlaceholder="Buscar por N° reporte, caja o cajero..."
            searchKey="cashRegisterCode"
          />
        </Card>
      )}

      {/* Modal: Apertura de Turno */}
      <Modal
        isOpen={showOpenShiftModal}
        onClose={() => setShowOpenShiftModal(false)}
        title="Apertura de Turno de Caja"
        description="Seleccione la caja registradora e ingrese los fondos iniciales"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowOpenShiftModal(false)}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={submitting || !openRegisterId}
              onClick={handleOpenShift}
            >
              Abrir Turno
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
              Caja Registradora
            </label>
            <SearchableSelect
              value={openRegisterId}
              onChange={(e) => setOpenRegisterId(e.target.value)}
              className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
            >
              <option value="">Seleccione una caja...</option>
              {registers.map((r) => {
                const isRegFiscal =
                  r.invoiceMode === "fiscal_printer" ||
                  Boolean(
                    r.fiscalPrinterSerial && r.fiscalPrinterSerial.trim(),
                  );
                return (
                  <option key={r.id} value={r.id} disabled={r.hasActiveShift}>
                    {r.code} - {r.name} ({isRegFiscal ? "Fiscal" : "No Fiscal"})
                    [Almacén: {r.warehouseName || "Principal"}]{" "}
                    {r.hasActiveShift
                      ? `(Ocupada por ${r.activeCashierName || "otro cajero"})`
                      : "(Disponible)"}
                  </option>
                );
              })}
            </SearchableSelect>
            {openRegisterId && (
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                Almacén de descarga de stock:{" "}
                <strong>
                  {registers.find((r) => r.id === openRegisterId)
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
                onChange={(e) =>
                  setOpenInitialUSD(parseFloat(e.target.value) || 0)
                }
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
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
                onChange={(e) =>
                  setOpenInitialVES(parseFloat(e.target.value) || 0)
                }
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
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
              className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400"
              placeholder="Ej: Turno mañana, billetes de baja denominación para cambio"
            />
          </div>
        </div>
      </Modal>

      {/* Modal: Arqueo y Cierre de Turno */}
      <Modal
        isOpen={showCloseShiftModal && !!currentShift}
        onClose={() => setShowCloseShiftModal(false)}
        title="Arqueo y Cierre de Turno de Caja"
        description="Conteo físico de gaveta y conciliación de saldos"
        size="2xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowCloseShiftModal(false)}
            >
              Cancelar
            </Button>
            <Button size="sm" disabled={submitting} onClick={handleCloseShift}>
              Confirmar Arqueo y Cerrar Turno
            </Button>
          </div>
        }
      >
        {currentShift && (
          <div className="space-y-4 text-xs">
            <p className="text-neutral-600 dark:text-neutral-400">
              Ingrese el conteo físico real de billetes en gaveta. El sistema
              contrastará contra el saldo teórico de ventas y movimientos
              registrados.
            </p>

            {/* Conteo USD */}
            <div className="p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg border border-neutral-200 dark:border-neutral-700 space-y-2">
              <div className="flex justify-between items-center font-semibold text-neutral-700 dark:text-neutral-300">
                <span>Efectivo Divisas ($)</span>
                <span className="font-mono text-neutral-500 dark:text-neutral-400">
                  Esperado: {formatMoneyUSD(currentShift.expectedCashUSD)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Monto Contado ($):
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={countedCashUSD}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 0;
                      setCountedCashUSD(val);
                      setDepositAmountUSD(val);
                    }}
                    className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mb-1">
                    Diferencia:
                  </span>
                  <Badge
                    variant={
                      diffUSD === 0
                        ? "success"
                        : diffUSD > 0
                          ? "info"
                          : "danger"
                    }
                  >
                    {diffUSD === 0
                      ? `Cuadrado (${formatMoneyUSD(0)})`
                      : diffUSD > 0
                        ? `Sobrante +${formatMoneyUSD(diffUSD)}`
                        : `Faltante -${formatMoneyUSD(Math.abs(diffUSD))}`}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Conteo VES */}
            <div className="p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg border border-neutral-200 dark:border-neutral-700 space-y-2">
              <div className="flex justify-between items-center font-semibold text-neutral-700 dark:text-neutral-300">
                <span>Efectivo Bolívares (Bs)</span>
                <span className="font-mono text-neutral-500 dark:text-neutral-400">
                  Esperado: {formatMoneyVES(currentShift.expectedCashVES)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Monto Contado (Bs):
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={countedCashVES}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 0;
                      setCountedCashVES(val);
                      setDepositAmountVES(val);
                    }}
                    className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus-visible:ring-2 focus-visible:ring-sky-500"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400 block mb-1">
                    Diferencia:
                  </span>
                  <Badge
                    variant={
                      diffVES === 0
                        ? "success"
                        : diffVES > 0
                          ? "info"
                          : "danger"
                    }
                  >
                    {diffVES === 0
                      ? `Cuadrado (${formatMoneyVES(0)})`
                      : diffVES > 0
                        ? `Sobrante +${formatMoneyVES(diffVES)}`
                        : `Faltante -${formatMoneyVES(Math.abs(diffVES))}`}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Dictamen de Cuadre / Alerta de Auditoría con Semáforo */}
            {(() => {
              const isMajor =
                Math.abs(diffUSD) >= 1.0 || Math.abs(diffVES) >= 50.0;
              const hasDiff = diffUSD !== 0 || diffVES !== 0;

              if (!hasDiff) {
                return (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg border border-emerald-300 dark:border-emerald-700 flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-emerald-900 dark:text-emerald-200 text-xs">
                        Arqueo Cuadrado Exitosamente
                      </p>
                      <p className="text-[11px] text-emerald-800 dark:text-emerald-300 leading-relaxed mt-0.5">
                        El efectivo físico contado coincide exactamente con las
                        ventas en efectivo y movimientos registrados durante el
                        turno.
                      </p>
                    </div>
                  </div>
                );
              }

              if (isMajor) {
                return (
                  <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 rounded-lg border border-rose-300 dark:border-rose-700 flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-rose-900 dark:text-rose-200 text-xs">
                        Alerta: Descuadre Significativo Detectado (Justificación
                        Obligatoria)
                      </p>
                      <p className="text-[11px] text-rose-800 dark:text-rose-300 leading-relaxed">
                        La diferencia supera el umbral de tolerancia permitido (
                        {diffUSD !== 0
                          ? `USD: ${diffUSD > 0 ? "+" : ""}${formatMoneyUSD(diffUSD)} `
                          : ""}
                        {diffVES !== 0
                          ? `VES: ${diffVES > 0 ? "+" : ""}${formatMoneyVES(diffVES)}`
                          : ""}
                        ). Es obligatorio ingresar la justificación del motivo
                        en el campo inferior antes de confirmar el cierre.
                      </p>
                    </div>
                  </div>
                );
              }

              return (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 rounded-lg border border-amber-300 dark:border-amber-700 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-amber-900 dark:text-amber-200 text-xs">
                      Aviso de Discrepancia Menor en Arqueo
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      El conteo físico de gaveta presenta una diferencia menor
                      dentro de tolerancia (
                      {diffUSD !== 0
                        ? `USD: ${diffUSD > 0 ? "+" : ""}${formatMoneyUSD(diffUSD)} `
                        : ""}
                      {diffVES !== 0
                        ? `VES: ${diffVES > 0 ? "+" : ""}${formatMoneyVES(diffVES)}`
                        : ""}
                      ). Se registrará en la bitácora de auditoría para revisión
                      de supervisión.
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Nota sobre el flujo de depósitos bancarios */}
            <div className="p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg border border-neutral-200 dark:border-neutral-700 flex items-center gap-2 text-neutral-600 dark:text-neutral-400 text-[11px]">
              <Building2 className="w-4 h-4 text-neutral-500 shrink-0" />
              <span>
                Los depósitos bancarios de efectivo y lotes de punto de venta /
                electrónicos serán auditados y asignados a cuentas bancarias por
                Supervisión en el módulo de{" "}
                <strong>Verificación de Arqueos</strong>.
              </span>
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Observaciones / Justificación del Cajero{" "}
                {(Math.abs(diffUSD) >= 1.0 || Math.abs(diffVES) >= 50.0) && (
                  <span className="text-red-500 font-bold">
                    * (Obligatorio por Descuadre)
                  </span>
                )}
              </label>
              <input
                type="text"
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
                className={`w-full h-9 px-3 border rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  (Math.abs(diffUSD) >= 1.0 || Math.abs(diffVES) >= 50.0) &&
                  !closeNotes.trim()
                    ? "border-red-500 focus-visible:ring-red-500"
                    : "border-neutral-300 dark:border-neutral-700"
                }`}
                placeholder="Ej: Justificación detallada de diferencias en conteo, billetes falsificados o incidencias en turno"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Registrar Movimiento Manual */}
      <Modal
        isOpen={showMovementModal && !!currentShift}
        onClose={() => setShowMovementModal(false)}
        title="Registrar Movimiento de Caja"
        description="Entrada o salida manual de efectivo en turno"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowMovementModal(false)}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={
                submitting || movementAmount <= 0 || !movementReason.trim()
              }
              onClick={handleRegisterMovement}
            >
              Guardar Movimiento
            </Button>
          </div>
        }
      >
        {currentShift && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Tipo de Movimiento
                </label>
                <SearchableSelect
                  value={movementType}
                  onChange={(e) => setMovementType(e.target.value as any)}
                  className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                >
                  <option value="OUTFLOW">Salida de Efectivo</option>
                  <option value="INFLOW">Entrada de Efectivo</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Moneda
                </label>
                <SearchableSelect
                  value={movementCurrency}
                  onChange={(e) => setMovementCurrency(e.target.value as any)}
                  className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                >
                  <option value="USD">Dólares ($)</option>
                  <option value="VES">Bolívares (Bs)</option>
                </SearchableSelect>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Monto
              </label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={movementAmount}
                onChange={(e) =>
                  setMovementAmount(parseFloat(e.target.value) || 0)
                }
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                placeholder="0.00"
              />
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Motivo / Justificación
              </label>
              <input
                type="text"
                value={movementReason}
                onChange={(e) => setMovementReason(e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400"
                placeholder="Ej: Pago de flete / delivery, cambio de sencillo, etc."
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Visor de Ticket Fiscal Térmico Emulado */}
      {isFiscal && (
        <FiscalReportModal
          isOpen={showFiscalModal}
          data={activeFiscalReport}
          onClose={() => setShowFiscalModal(false)}
        />
      )}

      {/* Modal: Confirmación o Aprobación de Supervisor para Reporte Z Duplicado del Día */}
      <Modal
        isOpen={Boolean(duplicateZPrompt?.isOpen)}
        onClose={() => setDuplicateZPrompt(null)}
        size="xl"
        title={
          duplicateZPrompt?.requireSupervisor
            ? "Aprobación de Supervisor — Reporte Z Ya Emitido Hoy"
            : "Reporte Z Ya Emitido Hoy"
        }
        subtitle={`Ya existe un Reporte Z ${
          duplicateZPrompt?.existingZNumber
            ? `(Z-${String(duplicateZPrompt.existingZNumber).padStart(4, "0")})`
            : ""
        } emitido el día de hoy para esta caja.`}
        icon={<AlertTriangle className="w-5 h-5 text-amber-600" />}
      >
        {duplicateZPrompt && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (duplicateZPrompt.requireSupervisor) {
                const canSelf = isSupervisorOrAdminRole(user?.role);
                if (
                  !canSelf &&
                  (!duplicateZPrompt.username.trim() ||
                    !duplicateZPrompt.password)
                ) {
                  toast.error("Ingrese usuario y contraseña de supervisor");
                  return;
                }
                handleGenerateFiscalReport("Z", {
                  forceDuplicateZ: true,
                  selfAuthorize: canSelf && !duplicateZPrompt.username.trim(),
                  supervisorUsernameOrEmail:
                    duplicateZPrompt.username.trim() || undefined,
                  supervisorPassword: duplicateZPrompt.password || undefined,
                  duplicateReason:
                    duplicateZPrompt.reason.trim() ||
                    "Re-emisión de Reporte Z del día",
                });
              } else {
                handleGenerateFiscalReport("Z", {
                  forceDuplicateZ: true,
                });
              }
            }}
            className="space-y-3 text-xs"
          >
            {duplicateZPrompt.requireSupervisor ? (
              <>
                <p className="text-neutral-600 dark:text-neutral-300">
                  La regla de negocio exige autorización de
                  supervisor/administrador para emitir un segundo Reporte Z en
                  el mismo día.
                </p>
                <div>
                  <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    Motivo (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Segundo turno del día / reimpresión de cierre"
                    value={duplicateZPrompt.reason}
                    onChange={(e) =>
                      setDuplicateZPrompt({
                        ...duplicateZPrompt,
                        reason: e.target.value,
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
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
                        value={duplicateZPrompt.username}
                        onChange={(e) =>
                          setDuplicateZPrompt({
                            ...duplicateZPrompt,
                            username: e.target.value,
                          })
                        }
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
                        value={duplicateZPrompt.password}
                        onChange={(e) =>
                          setDuplicateZPrompt({
                            ...duplicateZPrompt,
                            password: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
                    Tu usuario ({user?.fullName}) tiene rango de
                    Supervisor/Administrador para autorizar la re-emisión del
                    Reporte Z.
                  </div>
                )}
              </>
            ) : (
              <p className="text-neutral-700 dark:text-neutral-200">
                Ya se generó un Reporte Z el día de hoy para esta caja. ¿Desea
                sacarlo nuevamente?
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDuplicateZPrompt(null)}
              >
                No, Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting
                  ? "Emitiendo..."
                  : duplicateZPrompt.requireSupervisor
                    ? "Autorizar y Emitir Z"
                    : "Sí, Sacar de Nuevo"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Visor / Descarga PDF Acta Oficial de Caja */}
      <PdfViewerModal
        isOpen={pdfModal.isOpen}
        onClose={() => setPdfModal((prev) => ({ ...prev, isOpen: false }))}
        title={pdfModal.title}
        endpoint={pdfModal.endpoint}
        filename={pdfModal.filename}
      />
    </div>
  );
};
