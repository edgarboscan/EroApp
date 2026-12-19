import { query, withTransaction } from '../../db';
import { CreatePayablePaymentInput, CreatePurchaseInvoiceInput } from '@ero/shared';
import crypto from 'crypto';
import { AccountingAutoPostingService } from '../accounting/accounting-auto-posting.service';

export class PayablesService {
  static async getPayables(companyId: string, branchId?: string, supplierId?: string, status?: string, isVerified?: boolean) {
    let sql = `
      SELECT p.id, p.branch_id, b.name as branch_name,
             p.supplier_id, s.rif as supplier_rif, s.name as supplier_name,
             s.bank_name, s.account_number, s.account_type, s.account_holder_name, s.account_holder_id,
             s.pago_movil_bank, s.pago_movil_phone, s.pago_movil_id, s.zelle_email, s.zelle_holder_name, s.bank_notes,
             p.invoice_id, pi.invoice_number, pi.control_number, pi.invoice_date, pi.invoice_type, pi.notes as invoice_notes,
             p.amount_total, p.amount_paid, p.amount_balance, p.due_date, p.status,
             p.is_verified, p.verified_at, p.verified_by, vu.full_name as verified_by_name,
             DATEDIFF(CURRENT_DATE(), p.due_date) as days_overdue
      FROM payables p
      INNER JOIN branches b ON p.branch_id = b.id
      INNER JOIN suppliers s ON p.supplier_id = s.id
      INNER JOIN purchase_invoices pi ON p.invoice_id = pi.id
      LEFT JOIN users vu ON p.verified_by = vu.id
      WHERE b.company_id = ?
    `;
    const params: any[] = [companyId];

    if (branchId) {
      sql += ` AND p.branch_id = ?`;
      params.push(branchId);
    }

    if (supplierId) {
      sql += ` AND p.supplier_id = ?`;
      params.push(supplierId);
    }

    if (status) {
      sql += ` AND p.status = ?`;
      params.push(status);
    } else {
      sql += ` AND p.status IN ('PENDING', 'PARTIAL', 'OVERDUE')`;
    }

    if (isVerified !== undefined) {
      sql += ` AND p.is_verified = ?`;
      params.push(isVerified ? 1 : 0);
    }

    sql += ` ORDER BY p.due_date ASC`;

    const rows = await query<any>(sql, params);
    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchName: r.branch_name,
      supplierId: r.supplier_id,
      supplierRif: r.supplier_rif,
      supplierName: r.supplier_name,
      bankName: r.bank_name || undefined,
      accountNumber: r.account_number || undefined,
      accountType: r.account_type || undefined,
      accountHolderName: r.account_holder_name || undefined,
      accountHolderId: r.account_holder_id || undefined,
      pagoMovilBank: r.pago_movil_bank || undefined,
      pagoMovilPhone: r.pago_movil_phone || undefined,
      pagoMovilId: r.pago_movil_id || undefined,
      zelleEmail: r.zelle_email || undefined,
      zelleHolderName: r.zelle_holder_name || undefined,
      bankNotes: r.bank_notes || undefined,
      invoiceId: r.invoice_id,
      invoiceNumber: r.invoice_number,
      controlNumber: r.control_number,
      invoiceDate: r.invoice_date,
      invoiceType: r.invoice_type || 'MERCHANDISE',
      invoiceNotes: r.invoice_notes || undefined,
      amountTotal: Number(r.amount_total),
      amountPaid: Number(r.amount_paid),
      amountBalance: Number(r.amount_balance),
      dueDate: r.due_date,
      status: r.status,
      isVerified: Boolean(r.is_verified),
      verifiedAt: r.verified_at || undefined,
      verifiedBy: r.verified_by || undefined,
      verifiedByName: r.verified_by_name || undefined,
      daysOverdue: Number(r.days_overdue),
    }));
  }

  static async getAgingReport(companyId: string, branchId?: string) {
    let sql = `
      SELECT p.branch_id, b.name AS branch_name,
             s.id AS supplier_id, s.rif AS supplier_rif, s.name AS supplier_name,
             p.id AS payable_id, pi.invoice_number, pi.invoice_date, pi.invoice_type, pi.notes as invoice_notes, p.due_date,
             p.is_verified, p.verified_at, p.verified_by, vu.full_name as verified_by_name,
             DATEDIFF(CURRENT_DATE(), p.due_date) AS days_overdue,
             p.amount_total, p.amount_paid, p.amount_balance,
             CASE WHEN DATEDIFF(CURRENT_DATE(), p.due_date) <= 0 THEN p.amount_balance ELSE 0 END AS current_due,
             CASE WHEN DATEDIFF(CURRENT_DATE(), p.due_date) BETWEEN 1 AND 30 THEN p.amount_balance ELSE 0 END AS days_1_30,
             CASE WHEN DATEDIFF(CURRENT_DATE(), p.due_date) BETWEEN 31 AND 60 THEN p.amount_balance ELSE 0 END AS days_31_60,
             CASE WHEN DATEDIFF(CURRENT_DATE(), p.due_date) BETWEEN 61 AND 90 THEN p.amount_balance ELSE 0 END AS days_61_90,
             CASE WHEN DATEDIFF(CURRENT_DATE(), p.due_date) > 90 THEN p.amount_balance ELSE 0 END AS days_90_plus
      FROM payables p
      INNER JOIN branches b ON p.branch_id = b.id
      INNER JOIN suppliers s ON p.supplier_id = s.id
      INNER JOIN purchase_invoices pi ON p.invoice_id = pi.id
      LEFT JOIN users vu ON p.verified_by = vu.id
      WHERE b.company_id = ?
        AND p.status IN ('PENDING', 'PARTIAL', 'OVERDUE')
    `;
    const params: any[] = [companyId];

    if (branchId) {
      sql += ` AND p.branch_id = ?`;
      params.push(branchId);
    }

    sql += ` ORDER BY p.due_date ASC`;

    const rows = await query<any>(sql, params);

    let totalCurrent = 0;
    let totalDays1_30 = 0;
    let totalDays31_60 = 0;
    let totalDays61_90 = 0;
    let totalDays90Plus = 0;
    let grandTotal = 0;

    const items = rows.map((r) => {
      const cur = Number(r.current_due);
      const d1 = Number(r.days_1_30);
      const d2 = Number(r.days_31_60);
      const d3 = Number(r.days_61_90);
      const d4 = Number(r.days_90_plus);
      const bal = Number(r.amount_balance);

      totalCurrent += cur;
      totalDays1_30 += d1;
      totalDays31_60 += d2;
      totalDays61_90 += d3;
      totalDays90Plus += d4;
      grandTotal += bal;

      return {
        payableId: r.payable_id,
        branchId: r.branch_id,
        branchName: r.branch_name,
        supplierId: r.supplier_id,
        supplierRif: r.supplier_rif,
        supplierName: r.supplier_name,
        invoiceNumber: r.invoice_number,
        invoiceDate: r.invoice_date,
        invoiceType: r.invoice_type || 'MERCHANDISE',
        invoiceNotes: r.invoice_notes || undefined,
        dueDate: r.due_date,
        daysOverdue: Number(r.days_overdue),
        amountTotal: Number(r.amount_total),
        amountPaid: Number(r.amount_paid),
        amountBalance: bal,
        currentDue: cur,
        days1_30: d1,
        days31_60: d2,
        days61_90: d3,
        days90Plus: d4,
        isVerified: Boolean(r.is_verified),
        verifiedAt: r.verified_at || undefined,
        verifiedBy: r.verified_by || undefined,
        verifiedByName: r.verified_by_name || undefined,
      };
    });

    return {
      totals: {
        current: Number(totalCurrent.toFixed(2)),
        days1_30: Number(totalDays1_30.toFixed(2)),
        days31_60: Number(totalDays31_60.toFixed(2)),
        days61_90: Number(totalDays61_90.toFixed(2)),
        days90Plus: Number(totalDays90Plus.toFixed(2)),
        grandTotal: Number(grandTotal.toFixed(2)),
      },
      items,
    };
  }

  static async verifyPayable(companyId: string, payableId: string, userId: string) {
    const rows = await query<any>(
      `SELECT p.id, p.is_verified, p.status, p.amount_balance
       FROM payables p
       INNER JOIN branches b ON p.branch_id = b.id
       WHERE b.company_id = ? AND p.id = ?`,
      [companyId, payableId]
    );

    if (!rows || rows.length === 0) {
      throw new Error('Cuenta por pagar no encontrada');
    }

    await query(
      `UPDATE payables
       SET is_verified = 1, verified_at = NOW(), verified_by = ?
       WHERE id = ?`,
      [userId, payableId]
    );

    return {
      payableId,
      isVerified: true,
      verifiedBy: userId,
    };
  }

  static async registerPayment(companyId: string, userId: string, data: CreatePayablePaymentInput) {
    const rows = await query<any>(
      `SELECT p.*, pi.id as invoice_id, pi.invoice_number, pi.tax_amount as invoice_tax_amount,
              b.company_id, s.name as supplier_name,
              c.is_special_taxpayer, c.iva_retention_rate
       FROM payables p
       INNER JOIN branches b ON p.branch_id = b.id
       INNER JOIN companies c ON b.company_id = c.id
       INNER JOIN purchase_invoices pi ON p.invoice_id = pi.id
       LEFT JOIN suppliers s ON p.supplier_id = s.id
       WHERE p.id = ? AND b.company_id = ?`,
      [data.payableId, companyId]
    );

    if (!rows || rows.length === 0) {
      throw new Error('Cuenta por pagar no encontrada');
    }

    const payable = rows[0];
    const currentBalance = Number(payable.amount_balance);

    if (currentBalance <= 0) {
      throw new Error('Esta cuenta por pagar ya se encuentra totalmente saldada');
    }

    // Convert amount to USD if paid in VES
    const paymentAmountUsd =
      data.currency === 'USD' ? data.amount : Number((data.amount / data.exchangeRate).toFixed(2));
    const paymentAmountVes =
      data.currency === 'VES' ? data.amount : Number((data.amount * data.exchangeRate).toFixed(2));

    if (paymentAmountUsd > currentBalance + 0.01) {
      throw new Error(
        `El monto a pagar ($${paymentAmountUsd.toFixed(2)}) supera el saldo pendiente ($${currentBalance.toFixed(2)})`
      );
    }

    // Control preventivo de retenciones IVA/ISLR antes del pago total en CxP
    let withholdingWarning: string | null = null;
    if (Boolean(payable.is_special_taxpayer) && Number(payable.invoice_tax_amount || 0) > 0) {
      const ivaRows = await query<any>(
        `SELECT COUNT(*) as cnt FROM tax_withholdings_iva
         WHERE purchase_invoice_id = ? AND status <> 'ANNULLED'`,
        [payable.invoice_id]
      );
      const hasIvaWithholding = Number(ivaRows[0]?.cnt || 0) > 0;
      if (!hasIvaWithholding) {
        const ruleRows = await query<any>(
          `SELECT is_active FROM business_rules
           WHERE company_id = ? AND rule_key = 'require_withholding_before_payment'
           LIMIT 1`,
          [companyId]
        ).catch(() => []);
        const isBlocking = ruleRows.length > 0 && Boolean(ruleRows[0].is_active);
        const isFullPayment = paymentAmountUsd >= currentBalance - 0.01;
        if (isBlocking && isFullPayment) {
          throw new Error(
            `Pago bloqueado por regla de negocio: la factura ${payable.invoice_number} tiene IVA ($${Number(payable.invoice_tax_amount).toFixed(2)}) y aún no posee comprobante de retención de IVA emitido. Emítalo primero en Tributos SENIAT → Retenciones.`
          );
        }
        withholdingWarning = `Advertencia fiscal: la factura ${payable.invoice_number} aún no tiene comprobante de retención de IVA emitido.`;
      }
    }

    const newAmountPaid = Number((Number(payable.amount_paid) + paymentAmountUsd).toFixed(2));
    const newBalance = Number((Number(payable.amount_total) - newAmountPaid).toFixed(2));
    const newStatus = newBalance <= 0.009 ? 'PAID' : 'PARTIAL';

    return await withTransaction(async (conn) => {
      // 1. Update payable
      await conn.query(
        `UPDATE payables SET amount_paid = ?, status = ?, is_verified = 1 WHERE id = ?`,
        [newAmountPaid, newStatus, payable.id]
      );

      // 2. Insert into purchase_payments
      const paymentId = crypto.randomUUID();
      await conn.query(
        `INSERT INTO purchase_payments (
          id, invoice_id, payable_id, bank_account_id, method, amount_ves, amount_usd,
          exchange_rate, reference_number, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          paymentId,
          payable.invoice_id,
          payable.id,
          data.bankAccountId || null,
          data.paymentMethod,
          paymentAmountVes,
          paymentAmountUsd,
          data.exchangeRate,
          data.referenceNumber || null,
          data.notes || null,
        ]
      );

      // 3. Descontar saldo bancario y asentar en Tesorería si se seleccionó cuenta bancaria
      if (data.bankAccountId) {
        const [accRows]: any = await conn.query(
          `SELECT id, currency, current_balance, description FROM bank_accounts WHERE id = ? AND company_id = ? FOR UPDATE`,
          [data.bankAccountId, companyId]
        );
        if (accRows && accRows.length > 0) {
          const acc = accRows[0];
          const withdrawalAmount = acc.currency === 'VES' ? paymentAmountVes : paymentAmountUsd;
          const newBal = Number((Number(acc.current_balance) - withdrawalAmount).toFixed(2));

          await conn.query(
            `UPDATE bank_accounts SET current_balance = ?, updated_at = NOW() WHERE id = ?`,
            [newBal, acc.id]
          );

          const refNum = data.referenceNumber ? data.referenceNumber.trim() : `PAG-${Date.now().toString().slice(-6)}`;
          const concept = `Pago CxP Proveedor ${payable.supplier_name || 'Proveedor'} - Factura ${payable.invoice_number || ''} (${data.paymentMethod})`;

          await conn.query(
            `INSERT INTO bank_movements (
              id, account_id, user_id, movement_type, amount, balance_after,
              movement_date, reference_number, concept, is_reconciled
            ) VALUES (?, ?, ?, 'WITHDRAWAL', ?, ?, NOW(), ?, ?, 0)`,
            [
              crypto.randomUUID(),
              acc.id,
              userId,
              -Math.abs(withdrawalAmount),
              newBal,
              refNum,
              concept,
            ]
          );
        }
      }

      // 4. If fully paid, check if all payables for this purchase invoice are paid
      if (newStatus === 'PAID') {
        const [pendingRows] = (await conn.query(
          `SELECT COUNT(*) as count FROM payables WHERE invoice_id = ? AND status <> 'PAID'`,
          [payable.invoice_id]
        ) as any);

        if (pendingRows[0].count === 0) {
          await conn.query(
            `UPDATE purchase_invoices SET status = 'PAID' WHERE id = ?`,
            [payable.invoice_id]
          );
        }
      }

      // 5. Motor de Contabilización Automática de Pago a Proveedor
      let accountingEntryId: string | undefined;
      try {
        const postRes = await AccountingAutoPostingService.postPayablePayment(conn, paymentId, userId);
        accountingEntryId = postRes?.entryId;
      } catch (accErr: any) {
        console.error('[AutoPosting] Error contabilizando pago CxP:', accErr.message);
      }

      return {
        id: paymentId,
        paymentId,
        payableId: payable.id,
        invoiceNumber: payable.invoice_number,
        amountPaid: paymentAmountUsd,
        currency: data.currency,
        amountInCurrency: data.amount,
        remainingBalance: Math.max(0, newBalance),
        status: newStatus,
        accountingEntryId,
        withholdingWarning,
      };
    });
  }

  static async createPurchaseInvoice(companyId: string, userId: string, data: CreatePurchaseInvoiceInput) {
    const invoiceId = crypto.randomUUID();

    // Verify branch belongs to company
    const branchRows = await query<any>(
      `SELECT id FROM branches WHERE id = ? AND company_id = ?`,
      [data.branchId, companyId]
    );
    if (!branchRows || branchRows.length === 0) {
      throw new Error('Sucursal inválida');
    }

    // Verify warehouse if provided
    if (data.warehouseId) {
      const whRows = await query<any>(
        `SELECT w.id FROM warehouses w INNER JOIN branches b ON w.branch_id = b.id WHERE w.id = ? AND b.company_id = ?`,
        [data.warehouseId, companyId]
      );
      if (!whRows || whRows.length === 0) {
        throw new Error('Almacén inválido');
      }
    }

    // Verify supplier belongs to company
    const supRows = await query<any>(
      `SELECT id, name, payment_terms_days FROM suppliers WHERE id = ? AND company_id = ?`,
      [data.supplierId, companyId]
    );
    if (!supRows || supRows.length === 0) {
      throw new Error('Proveedor no encontrado');
    }
    const supplier = supRows[0];

    // Verify expense account if provided
    if (data.expenseAccountId) {
      const accRows = await query<any>(
        `SELECT id FROM accounting_accounts WHERE id = ? AND company_id = ?`,
        [data.expenseAccountId, companyId]
      );
      if (!accRows || accRows.length === 0) {
        throw new Error('La cuenta contable seleccionada no pertenece a la empresa');
      }
    }

    // Check duplicate invoice number for supplier
    const dupRows = await query<any>(
      `SELECT id FROM purchase_invoices WHERE supplier_id = ? AND invoice_number = ? AND status <> 'ANNULLED'`,
      [data.supplierId, data.invoiceNumber.trim()]
    );
    if (dupRows && dupRows.length > 0) {
      throw new Error(`Ya existe una factura registrada con el N° ${data.invoiceNumber} para este proveedor`);
    }

    // Normalize amounts to USD (payables & purchase_invoices store base amounts in USD)
    const rate = Number(data.exchangeRate) || 1;
    let baseTaxable = 0;
    let baseExempt = 0;
    let taxAmount = 0;
    let totalAmount = 0;

    const calculatedItems = data.items.map((item) => {
      const unitPriceUsd =
        data.currency === 'VES' ? Number((item.unitPrice / rate).toFixed(4)) : Number(item.unitPrice.toFixed(4));
      const subtotal = Number((item.quantity * unitPriceUsd * (1 - (item.discountPercent || 0) / 100)).toFixed(2));
      const itemTax = item.taxRate > 0 ? Number(((subtotal * item.taxRate) / 100).toFixed(2)) : 0;
      const itemTotal = Number((subtotal + itemTax).toFixed(2));

      if (item.taxRate > 0) {
        baseTaxable += subtotal;
        taxAmount += itemTax;
      } else {
        baseExempt += subtotal;
      }
      totalAmount += itemTotal;

      return {
        ...item,
        unitPriceUsd,
        subtotal,
        taxAmount: itemTax,
        total: itemTotal,
      };
    });

    baseExempt = Number(baseExempt.toFixed(2));
    baseTaxable = Number(baseTaxable.toFixed(2));
    taxAmount = Number(taxAmount.toFixed(2));
    totalAmount = Number(totalAmount.toFixed(2));

    const status = data.isCredit ? 'PENDING' : 'PAID';
    const invoiceDateFormatted = data.invoiceDate.includes('T')
      ? data.invoiceDate.split('T')[0]
      : data.invoiceDate.slice(0, 10);

    return await withTransaction(async (conn) => {
      // 1. Insert purchase invoice
      await conn.query(
        `INSERT INTO purchase_invoices (
          id, branch_id, warehouse_id, supplier_id, user_id, invoice_type, expense_account_id,
          invoice_number, control_number, invoice_date, currency, exchange_rate,
          base_exempt_amount, base_taxable_amount, tax_amount, total_amount, is_credit, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          data.branchId,
          data.warehouseId || null,
          data.supplierId,
          userId,
          data.invoiceType || 'SERVICE',
          data.expenseAccountId || null,
          data.invoiceNumber.trim(),
          data.controlNumber?.trim() || null,
          invoiceDateFormatted,
          data.currency,
          rate,
          baseExempt,
          baseTaxable,
          taxAmount,
          totalAmount,
          data.isCredit ? 1 : 0,
          status,
          data.notes?.trim() || null,
        ]
      );

      // 2. Insert items
      for (const item of calculatedItems) {
        await conn.query(
          `INSERT INTO purchase_invoice_items (
            id, invoice_id, product_id, description, quantity, unit_price, tax_rate, discount_percent, tax_amount, subtotal, total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            invoiceId,
            item.productId || null,
            item.description?.trim() || null,
            item.quantity,
            item.unitPriceUsd,
            item.taxRate,
            item.discountPercent,
            item.taxAmount,
            item.subtotal,
            item.total,
          ]
        );
      }

      // 3. If credit, register payable; if cash, register immediate payment & treasury movement
      let payableId: string | null = null;
      if (data.isCredit) {
        payableId = crypto.randomUUID();
        if (data.dueDate) {
          await conn.query(
            `INSERT INTO payables (
              id, branch_id, supplier_id, invoice_id, amount_total, amount_paid, due_date, status
            ) VALUES (?, ?, ?, ?, ?, 0.00, ?, 'PENDING')`,
            [payableId, data.branchId, data.supplierId, invoiceId, totalAmount, data.dueDate.slice(0, 10)]
          );
        } else {
          const days = data.paymentTermsDays ?? supplier.payment_terms_days ?? 15;
          await conn.query(
            `INSERT INTO payables (
              id, branch_id, supplier_id, invoice_id, amount_total, amount_paid, due_date, status
            ) VALUES (?, ?, ?, ?, ?, 0.00, DATE_ADD(?, INTERVAL ? DAY), 'PENDING')`,
            [payableId, data.branchId, data.supplierId, invoiceId, totalAmount, invoiceDateFormatted, days]
          );
        }
      } else {
        const paymentId = crypto.randomUUID();
        const pMethod = data.paymentMethod || (data.currency === 'VES' ? 'TRANSFER_VES' : 'TRANSFER_USD');
        const amountUSD = totalAmount;
        const amountVES = Number((totalAmount * rate).toFixed(2));
        const refNum = data.referenceNumber?.trim() || `CONTADO-${data.invoiceNumber.trim()}`;

        await conn.query(
          `INSERT INTO purchase_payments (
            id, invoice_id, payable_id, bank_account_id, method, amount_ves, amount_usd,
            exchange_rate, reference_number, notes
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
          [
            paymentId,
            invoiceId,
            data.bankAccountId || null,
            pMethod,
            amountVES,
            amountUSD,
            rate,
            refNum,
            data.notes?.trim() || `Pago de contado Factura ${data.invoiceNumber.trim()}`,
          ]
        );

        if (data.bankAccountId) {
          const [accRows]: any = await conn.query(
            `SELECT id, currency, current_balance FROM bank_accounts WHERE id = ? FOR UPDATE`,
            [data.bankAccountId]
          );
          if (accRows && accRows.length > 0) {
            const acc = accRows[0];
            const withdrawalAmount = acc.currency === 'VES' ? amountVES : amountUSD;
            const newBal = Number((Number(acc.current_balance) - withdrawalAmount).toFixed(2));

            await conn.query(
              `UPDATE bank_accounts SET current_balance = ?, updated_at = NOW() WHERE id = ?`,
              [newBal, acc.id]
            );

            await conn.query(
              `INSERT INTO bank_movements (
                id, account_id, user_id, movement_type, amount, balance_after,
                movement_date, reference_number, concept, is_reconciled
              ) VALUES (?, ?, ?, 'WITHDRAWAL', ?, ?, NOW(), ?, ?, 0)`,
              [
                crypto.randomUUID(),
                acc.id,
                userId,
                withdrawalAmount,
                newBal,
                refNum,
                `Pago factura ${data.invoiceNumber.trim()} - ${supplier.name}`,
              ]
            );
          }
        }
      }

      // 4. Auto-posting contable
      try {
        await AccountingAutoPostingService.postPurchaseInvoice(conn, invoiceId, userId);
      } catch (accErr: any) {
        console.error('[AutoPosting] Error contabilizando factura de proveedor:', accErr.message);
      }

      return {
        id: invoiceId,
        invoiceNumber: data.invoiceNumber.trim(),
        invoiceType: data.invoiceType || 'SERVICE',
        totalAmount,
        isCredit: data.isCredit,
        payableId,
        status,
      };
    });
  }

  /**
   * Obtiene los datos detallados de un pago a proveedor para emisión de Comprobante / Recibo de Pago
   */
  static async getPaymentById(companyId: string, paymentId: string) {
    const rows = await query<any>(
      `SELECT pp.*, pi.invoice_number, pi.control_number, pi.total_amount as invoice_total_usd,
              b.name as branch_name,
              s.name as supplier_name, s.rif as supplier_rif,
              s.phone as supplier_phone, s.fiscal_address as supplier_address,
              p.amount_total, p.amount_paid as current_amount_paid,
              COALESCE(bnk.name, ba.description, 'Tesorería') as bank_name
       FROM purchase_payments pp
       INNER JOIN purchase_invoices pi ON pp.invoice_id = pi.id
       INNER JOIN suppliers s ON pi.supplier_id = s.id
       INNER JOIN branches b ON pi.branch_id = b.id
       LEFT JOIN payables p ON pp.payable_id = p.id
       LEFT JOIN bank_accounts ba ON pp.bank_account_id = ba.id
       LEFT JOIN banks bnk ON ba.bank_id = bnk.id
       WHERE pp.id = ? AND b.company_id = ?`,
      [paymentId, companyId]
    );

    if (rows.length === 0) {
      return null;
    }

    const row = rows[0];
    const remainingBalance = row.amount_total ? Math.max(0, Number(row.amount_total) - Number(row.current_amount_paid)) : 0;
    const paymentNumber = `PAG-${row.id.slice(0, 8).toUpperCase()}`;

    return {
      id: row.id,
      receiptNumber: paymentNumber,
      paymentNumber,
      date: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      supplierName: row.supplier_name,
      supplierRif: row.supplier_rif,
      supplierPhone: row.supplier_phone || undefined,
      supplierAddress: row.supplier_address || undefined,
      branchName: row.branch_name || undefined,
      invoiceNumber: row.invoice_number,
      controlNumber: row.control_number || undefined,
      invoiceTotalUSD: Number(row.invoice_total_usd || row.amount_total || 0),
      amountPaidUSD: Number(row.amount_usd || 0),
      amountPaidVES: Number(row.amount_ves || 0),
      amountUSD: Number(row.amount_usd || 0),
      amountVES: Number(row.amount_ves || 0),
      remainingBalanceUSD: Number(remainingBalance.toFixed(2)),
      paymentMethod: row.method,
      method: row.method,
      referenceNumber: row.reference_number || undefined,
      bankName: row.bank_name || undefined,
      bankAccountName: row.bank_name || undefined,
      notes: row.notes || undefined,
      exchangeRate: Number(row.exchange_rate || 1),
    };
  }

  /**
   * Lista los pagos / abonos registrados a una cuenta por pagar específica
   */
  static async getPaymentsByPayableId(companyId: string, payableId: string) {
    const payableRows = await query<any>(
      `SELECT p.id, p.invoice_id, pi.invoice_number, p.amount_total, p.amount_paid, p.amount_balance
       FROM payables p
       INNER JOIN branches b ON p.branch_id = b.id
       LEFT JOIN purchase_invoices pi ON p.invoice_id = pi.id
       WHERE p.id = ? AND b.company_id = ?
       LIMIT 1`,
      [payableId, companyId]
    );

    if (payableRows.length === 0) {
      throw new Error('Cuenta por pagar no encontrada');
    }

    const payable = payableRows[0];

    const rows = await query<any>(
      `SELECT pp.id, pp.payable_id, pp.invoice_id, pp.method, pp.reference_number,
              pp.amount_usd, pp.amount_ves, pp.exchange_rate, pp.notes, pp.created_at,
              COALESCE(bnk.name, ba.description, 'Tesorería') as bank_name
       FROM purchase_payments pp
       LEFT JOIN bank_accounts ba ON pp.bank_account_id = ba.id
       LEFT JOIN banks bnk ON ba.bank_id = bnk.id
       WHERE pp.payable_id = ? OR (? IS NOT NULL AND pp.invoice_id = ?)
       ORDER BY pp.created_at DESC`,
      [payable.id, payable.invoice_id || null, payable.invoice_id || null]
    );

    return {
      payableId: payable.id,
      invoiceNumber: payable.invoice_number || null,
      amountTotal: Number(payable.amount_total || 0),
      amountPaid: Number(payable.amount_paid || 0),
      amountBalance: Number(payable.amount_balance || 0),
      payments: rows.map((r) => ({
        id: r.id,
        receiptNumber: `PAG-${String(r.id).slice(0, 8).toUpperCase()}`,
        date: r.created_at ? new Date(r.created_at).toISOString() : null,
        method: r.method || 'PAYMENT',
        referenceNumber: r.reference_number || null,
        amountUSD: Number(r.amount_usd || 0),
        amountVES: Number(r.amount_ves || 0),
        exchangeRate: Number(r.exchange_rate || 1),
        bankName: r.bank_name || null,
        registeredByName: null,
        notes: r.notes || null,
      })),
    };
  }

  /**
   * Anula / revierte un pago de CxP, restaurando saldo de la cuenta por pagar,
   * saldo bancario en Tesorería y estado de la factura de compra.
   */
  static async annulPayment(
    companyId: string,
    userId: string,
    paymentId: string,
    reason: string
  ) {
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      throw new Error('Debe indicar el motivo de la anulación del pago');
    }

    return await withTransaction(async (conn) => {
      const [payRows]: any = await conn.query(
        `SELECT pp.*, b.company_id, pi.invoice_number
         FROM purchase_payments pp
         INNER JOIN purchase_invoices pi ON pp.invoice_id = pi.id
         INNER JOIN branches b ON pi.branch_id = b.id
         WHERE pp.id = ? AND b.company_id = ?
         FOR UPDATE`,
        [paymentId, companyId]
      );

      if (!payRows || payRows.length === 0) {
        throw new Error('Pago de CxP no encontrado');
      }

      const pay = payRows[0];
      const amountUsd = Number(pay.amount_usd || 0);
      const amountVes = Number(pay.amount_ves || 0);

      // 1. Restaurar saldo en payables
      if (pay.payable_id) {
        const [pRows]: any = await conn.query(
          `SELECT id, amount_total, amount_paid FROM payables WHERE id = ? FOR UPDATE`,
          [pay.payable_id]
        );
        if (pRows && pRows.length > 0) {
          const newPaid = Math.max(0, Number((Number(pRows[0].amount_paid) - amountUsd).toFixed(2)));
          const newBal = Number((Number(pRows[0].amount_total) - newPaid).toFixed(2));
          const newStatus = newPaid <= 0.009 ? 'PENDING' : newBal <= 0.009 ? 'PAID' : 'PARTIAL';
          await conn.query(
            `UPDATE payables SET amount_paid = ?, status = ? WHERE id = ?`,
            [newPaid, newStatus, pay.payable_id]
          );
        }
      }

      // 2. Restaurar estado de factura de compra si estaba PAID
      await conn.query(
        `UPDATE purchase_invoices SET status = 'PENDING' WHERE id = ? AND status = 'PAID'`,
        [pay.invoice_id]
      );

      // 3. Reintegrar saldo bancario en Tesorería si salió de una cuenta bancaria
      if (pay.bank_account_id) {
        const [accRows]: any = await conn.query(
          `SELECT id, currency, current_balance FROM bank_accounts WHERE id = ? AND company_id = ? FOR UPDATE`,
          [pay.bank_account_id, companyId]
        );
        if (accRows && accRows.length > 0) {
          const acc = accRows[0];
          const restoreAmount = acc.currency === 'VES' ? amountVes : amountUsd;
          const newBal = Number((Number(acc.current_balance) + restoreAmount).toFixed(2));
          await conn.query(
            `UPDATE bank_accounts SET current_balance = ?, updated_at = NOW() WHERE id = ?`,
            [newBal, acc.id]
          );
          await conn.query(
            `INSERT INTO bank_movements (
              id, account_id, user_id, movement_type, amount, balance_after,
              movement_date, reference_number, concept, is_reconciled
            ) VALUES (?, ?, ?, 'DEPOSIT', ?, ?, NOW(), ?, ?, 0)`,
            [
              crypto.randomUUID(),
              acc.id,
              userId,
              Math.abs(restoreAmount),
              newBal,
              pay.reference_number ? `REV-${pay.reference_number}` : `REV-${paymentId.slice(0, 6).toUpperCase()}`,
              `Reverso Pago CxP Factura ${pay.invoice_number || ''}: ${cleanReason}`.slice(0, 250),
            ]
          );
        }
      }

      // 4. Eliminar el registro de pago y dejar traza en auditoría
      await conn.query(`DELETE FROM purchase_payments WHERE id = ?`, [paymentId]);

      await conn.query(
        `INSERT INTO audit_logs (id, company_id, user_id, module, action, entity_id, details, created_at)
         VALUES (?, ?, ?, 'payables', 'ANNUL_PAYMENT', ?, ?, NOW())`,
        [
          crypto.randomUUID(),
          companyId,
          userId,
          paymentId,
          JSON.stringify({
            invoiceId: pay.invoice_id,
            invoiceNumber: pay.invoice_number,
            payableId: pay.payable_id,
            amountUsd,
            amountVes,
            reason: cleanReason,
          }),
        ]
      ).catch(() => {});

      return {
        paymentId,
        invoiceNumber: pay.invoice_number,
        restoredUsd: amountUsd,
        reason: cleanReason,
      };
    });
  }
}
