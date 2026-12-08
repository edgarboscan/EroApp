import { query } from '../../db';
import { SupplierInput, SupplierProductInput, analyzeRif } from '@ero/shared';
import crypto from 'crypto';

export interface SupplierFilters {
  search?: string;
  status?: string;
  debtStatus?: string;
  creditTerms?: string;
}

export class SuppliersService {
  static async getSuppliers(companyId: string, filters?: SupplierFilters | string) {
    const opts: SupplierFilters = typeof filters === 'string' ? { search: filters } : (filters || {});

    let sql = `
      SELECT s.id, s.company_id, s.rif, s.name, s.commercial_name, s.fiscal_address, s.contact_name,
             s.phone, s.email, s.is_person_natural, s.is_resident, s.islr_concept_code, s.credit_limit,
             s.payment_terms_days, s.is_active, s.created_at,
             s.bank_name, s.account_number, s.account_type, s.account_holder_name, s.account_holder_id,
             s.pago_movil_bank, s.pago_movil_phone, s.pago_movil_id, s.zelle_email, s.zelle_holder_name, s.bank_notes,
             COALESCE(pay.balance, 0) AS current_balance,
             COALESCE(pay.pending_count, 0) AS pending_payables_count,
             COALESCE(pur.total_amount, 0) AS total_purchases_amount,
             COALESCE(pur.invoices_count, 0) AS total_purchases_count,
             pur.last_purchase_date,
             COALESCE(prod.products_count, 0) AS products_count
      FROM suppliers s
      LEFT JOIN (
        SELECT supplier_id,
               SUM(amount_balance) AS balance,
               COUNT(CASE WHEN status IN ('PENDING', 'PARTIAL', 'OVERDUE') THEN 1 END) AS pending_count
        FROM payables
        WHERE status IN ('PENDING', 'PARTIAL', 'OVERDUE')
        GROUP BY supplier_id
      ) pay ON s.id = pay.supplier_id
      LEFT JOIN (
        SELECT supplier_id,
               SUM(total_amount) AS total_amount,
               COUNT(id) AS invoices_count,
               MAX(invoice_date) AS last_purchase_date
        FROM purchase_invoices
        WHERE status != 'ANNULLED'
        GROUP BY supplier_id
      ) pur ON s.id = pur.supplier_id
      LEFT JOIN (
        SELECT supplier_id, COUNT(id) AS products_count
        FROM supplier_products
        GROUP BY supplier_id
      ) prod ON s.id = prod.supplier_id
      WHERE s.company_id = ?
    `;
    const params: any[] = [companyId];

    if (opts.search && opts.search.trim()) {
      sql += ` AND (s.name LIKE ? OR s.commercial_name LIKE ? OR s.rif LIKE ? OR s.email LIKE ? OR s.contact_name LIKE ? OR s.phone LIKE ?)`;
      const term = `%${opts.search.trim()}%`;
      params.push(term, term, term, term, term, term);
    }

    if (opts.status === 'active') {
      sql += ` AND s.is_active = 1`;
    } else if (opts.status === 'inactive') {
      sql += ` AND s.is_active = 0`;
    }

    if (opts.creditTerms === 'credit') {
      sql += ` AND s.payment_terms_days > 0`;
    } else if (opts.creditTerms === 'cash') {
      sql += ` AND s.payment_terms_days = 0`;
    }

    if (opts.debtStatus === 'with_debt') {
      sql += ` AND COALESCE(pay.balance, 0) > 0`;
    } else if (opts.debtStatus === 'solvent') {
      sql += ` AND COALESCE(pay.balance, 0) = 0`;
    }

    sql += ` ORDER BY s.name ASC`;

    const rows = await query<any>(sql, params);
    return rows.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      rif: r.rif,
      name: r.name,
      commercialName: r.commercial_name || null,
      fiscalAddress: r.fiscal_address || null,
      contactName: r.contact_name || null,
      phone: r.phone || null,
      email: r.email || null,
      isPersonNatural: Boolean(r.is_person_natural),
      isResident: Boolean(r.is_resident),
      islrConceptCode: r.islr_concept_code || null,
      creditLimit: Number(r.credit_limit || 0),
      paymentTermsDays: Number(r.payment_terms_days || 0),
      isActive: Boolean(r.is_active),
      bankName: r.bank_name || null,
      accountNumber: r.account_number || null,
      accountType: r.account_type || 'CURRENT',
      accountHolderName: r.account_holder_name || null,
      accountHolderId: r.account_holder_id || null,
      pagoMovilBank: r.pago_movil_bank || null,
      pagoMovilPhone: r.pago_movil_phone || null,
      pagoMovilId: r.pago_movil_id || null,
      zelleEmail: r.zelle_email || null,
      zelleHolderName: r.zelle_holder_name || null,
      bankNotes: r.bank_notes || null,
      createdAt: r.created_at,
      currentBalance: Number(r.current_balance),
      pendingPayablesCount: Number(r.pending_payables_count),
      totalPurchasesAmount: Number(r.total_purchases_amount),
      totalPurchasesCount: Number(r.total_purchases_count),
      lastPurchaseDate: r.last_purchase_date || null,
      productsCount: Number(r.products_count),
    }));
  }

  static async getSupplierById(id: string, companyId: string) {
    const rows = await query<any>(
      `SELECT s.*,
              COALESCE(pay.balance, 0) AS current_balance,
              COALESCE(pay.pending_count, 0) AS pending_payables_count,
              COALESCE(pur.total_amount, 0) AS total_purchases_amount,
              COALESCE(pur.invoices_count, 0) AS total_purchases_count,
              pur.last_purchase_date,
              COALESCE(prod.products_count, 0) AS products_count
       FROM suppliers s
       LEFT JOIN (
         SELECT supplier_id,
                SUM(amount_balance) AS balance,
                COUNT(CASE WHEN status IN ('PENDING', 'PARTIAL', 'OVERDUE') THEN 1 END) AS pending_count
         FROM payables
         WHERE status IN ('PENDING', 'PARTIAL', 'OVERDUE')
         GROUP BY supplier_id
       ) pay ON s.id = pay.supplier_id
       LEFT JOIN (
         SELECT supplier_id,
                SUM(total_amount) AS total_amount,
                COUNT(id) AS invoices_count,
                MAX(invoice_date) AS last_purchase_date
         FROM purchase_invoices
         WHERE status != 'ANNULLED'
         GROUP BY supplier_id
       ) pur ON s.id = pur.supplier_id
       LEFT JOIN (
         SELECT supplier_id, COUNT(id) AS products_count
         FROM supplier_products
         GROUP BY supplier_id
       ) prod ON s.id = prod.supplier_id
       WHERE s.id = ? AND s.company_id = ?`,
      [id, companyId]
    );

    if (!rows || rows.length === 0) {
      throw new Error('Proveedor no encontrado');
    }

    const r = rows[0];
    return {
      id: r.id,
      companyId: r.company_id,
      rif: r.rif,
      name: r.name,
      commercialName: r.commercial_name || null,
      fiscalAddress: r.fiscal_address || null,
      contactName: r.contact_name || null,
      phone: r.phone || null,
      email: r.email || null,
      isPersonNatural: Boolean(r.is_person_natural),
      isResident: Boolean(r.is_resident),
      islrConceptCode: r.islr_concept_code || null,
      creditLimit: Number(r.credit_limit || 0),
      paymentTermsDays: Number(r.payment_terms_days || 0),
      isActive: Boolean(r.is_active),
      bankName: r.bank_name || null,
      accountNumber: r.account_number || null,
      accountType: r.account_type || 'CURRENT',
      accountHolderName: r.account_holder_name || null,
      accountHolderId: r.account_holder_id || null,
      pagoMovilBank: r.pago_movil_bank || null,
      pagoMovilPhone: r.pago_movil_phone || null,
      pagoMovilId: r.pago_movil_id || null,
      zelleEmail: r.zelle_email || null,
      zelleHolderName: r.zelle_holder_name || null,
      bankNotes: r.bank_notes || null,
      createdAt: r.created_at,
      currentBalance: Number(r.current_balance),
      pendingPayablesCount: Number(r.pending_payables_count),
      totalPurchasesAmount: Number(r.total_purchases_amount),
      totalPurchasesCount: Number(r.total_purchases_count),
      lastPurchaseDate: r.last_purchase_date || null,
      productsCount: Number(r.products_count),
    };
  }

  static async createSupplier(companyId: string, data: SupplierInput) {
    const existing = await query<any>(
      `SELECT id FROM suppliers WHERE company_id = ? AND rif = ?`,
      [companyId, data.rif]
    );

    if (existing.length > 0) {
      throw new Error(`Ya existe un proveedor registrado con el RIF ${data.rif}`);
    }

    const id = data.id || crypto.randomUUID();

    await query(
      `INSERT INTO suppliers (
        id, company_id, rif, name, commercial_name, fiscal_address, contact_name, phone, email,
        is_person_natural, is_resident, islr_concept_code, credit_limit,
        payment_terms_days, is_active,
        bank_name, account_number, account_type, account_holder_name, account_holder_id,
        pago_movil_bank, pago_movil_phone, pago_movil_id, zelle_email, zelle_holder_name, bank_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        companyId,
        data.rif.trim().toUpperCase(),
        data.name.trim(),
        data.commercialName ? data.commercialName.trim() : null,
        data.fiscalAddress || null,
        data.contactName ? data.contactName.trim() : null,
        data.phone || null,
        data.email || null,
        data.isPersonNatural ? 1 : 0,
        data.isResident ? 1 : 0,
        data.islrConceptCode || null,
        data.creditLimit || 0,
        data.paymentTermsDays || 0,
        data.isActive !== undefined ? (data.isActive ? 1 : 0) : 1,
        data.bankName || null,
        data.accountNumber || null,
        data.accountType || 'CURRENT',
        data.accountHolderName || null,
        data.accountHolderId || null,
        data.pagoMovilBank || null,
        data.pagoMovilPhone || null,
        data.pagoMovilId || null,
        data.zelleEmail || null,
        data.zelleHolderName || null,
        data.bankNotes || null,
      ]
    );

    return this.getSupplierById(id, companyId);
  }

  static async updateSupplier(id: string, companyId: string, data: Partial<SupplierInput>) {
    await this.getSupplierById(id, companyId);

    const fields: string[] = [];
    const values: any[] = [];

    if (data.rif !== undefined) {
      fields.push('rif = ?');
      values.push(data.rif.trim().toUpperCase());
    }
    if (data.name !== undefined) {
      fields.push('name = ?');
      values.push(data.name.trim());
    }
    if (data.commercialName !== undefined) {
      fields.push('commercial_name = ?');
      values.push(data.commercialName ? data.commercialName.trim() : null);
    }
    if (data.fiscalAddress !== undefined) {
      fields.push('fiscal_address = ?');
      values.push(data.fiscalAddress || null);
    }
    if (data.contactName !== undefined) {
      fields.push('contact_name = ?');
      values.push(data.contactName ? data.contactName.trim() : null);
    }
    if (data.phone !== undefined) {
      fields.push('phone = ?');
      values.push(data.phone || null);
    }
    if (data.email !== undefined) {
      fields.push('email = ?');
      values.push(data.email || null);
    }
    if (data.isPersonNatural !== undefined) {
      fields.push('is_person_natural = ?');
      values.push(data.isPersonNatural ? 1 : 0);
    }
    if (data.isResident !== undefined) {
      fields.push('is_resident = ?');
      values.push(data.isResident ? 1 : 0);
    }
    if (data.islrConceptCode !== undefined) {
      fields.push('islr_concept_code = ?');
      values.push(data.islrConceptCode || null);
    }
    if (data.creditLimit !== undefined) {
      fields.push('credit_limit = ?');
      values.push(data.creditLimit);
    }
    if (data.paymentTermsDays !== undefined) {
      fields.push('payment_terms_days = ?');
      values.push(data.paymentTermsDays);
    }
    if (data.isActive !== undefined) {
      fields.push('is_active = ?');
      values.push(data.isActive ? 1 : 0);
    }
    if (data.bankName !== undefined) {
      fields.push('bank_name = ?');
      values.push(data.bankName || null);
    }
    if (data.accountNumber !== undefined) {
      fields.push('account_number = ?');
      values.push(data.accountNumber || null);
    }
    if (data.accountType !== undefined) {
      fields.push('account_type = ?');
      values.push(data.accountType || 'CURRENT');
    }
    if (data.accountHolderName !== undefined) {
      fields.push('account_holder_name = ?');
      values.push(data.accountHolderName || null);
    }
    if (data.accountHolderId !== undefined) {
      fields.push('account_holder_id = ?');
      values.push(data.accountHolderId || null);
    }
    if (data.pagoMovilBank !== undefined) {
      fields.push('pago_movil_bank = ?');
      values.push(data.pagoMovilBank || null);
    }
    if (data.pagoMovilPhone !== undefined) {
      fields.push('pago_movil_phone = ?');
      values.push(data.pagoMovilPhone || null);
    }
    if (data.pagoMovilId !== undefined) {
      fields.push('pago_movil_id = ?');
      values.push(data.pagoMovilId || null);
    }
    if (data.zelleEmail !== undefined) {
      fields.push('zelle_email = ?');
      values.push(data.zelleEmail || null);
    }
    if (data.zelleHolderName !== undefined) {
      fields.push('zelle_holder_name = ?');
      values.push(data.zelleHolderName || null);
    }
    if (data.bankNotes !== undefined) {
      fields.push('bank_notes = ?');
      values.push(data.bankNotes || null);
    }

    if (fields.length === 0) {
      return this.getSupplierById(id, companyId);
    }

    values.push(id, companyId);
    await query(`UPDATE suppliers SET ${fields.join(', ')} WHERE id = ? AND company_id = ?`, values);

    return this.getSupplierById(id, companyId);
  }

  static async getAvailableBanks() {
    return query<any>(`SELECT id, code, name FROM banks WHERE is_active = 1 ORDER BY name ASC`);
  }

  // --- PRODUCTOS POR PROVEEDOR (VINCULADOS + HISTORIAL DE COMPRAS) ---
  static async getSupplierProducts(supplierId: string, companyId: string) {
    // 1. Productos vinculados explícitamente en supplier_products
    const linkedRows = await query<any>(
      `SELECT sp.id, sp.supplier_id, sp.product_id, sp.supplier_product_code,
              sp.cost_price_usd, sp.delivery_lead_time_days, sp.is_preferred, sp.notes,
              sp.created_at, sp.updated_at,
              p.name AS product_name, p.sku, p.barcode,
              p.brand AS brand_name,
              p.unit_of_measure AS unit_symbol,
              d.name AS department_name
       FROM supplier_products sp
       INNER JOIN products p ON sp.product_id = p.id
       LEFT JOIN departments d ON p.department_id = d.id
       WHERE sp.supplier_id = ? AND sp.company_id = ?
       ORDER BY sp.is_preferred DESC, p.name ASC`,
      [supplierId, companyId]
    );

    // 2. Productos que este proveedor ha vendido a la empresa (facturas de compra y recepciones)
    const purchasedRows = await query<any>(
      `SELECT p.id AS product_id, p.name AS product_name, p.sku, p.barcode,
              p.brand AS brand_name, p.unit_of_measure AS unit_symbol,
              d.name AS department_name,
              SUM(hist.qty) AS total_purchased_qty,
              COUNT(*) AS purchase_count,
              SUBSTRING_INDEX(GROUP_CONCAT(hist.unit_cost_usd ORDER BY hist.doc_date DESC SEPARATOR ','), ',', 1) AS last_cost_usd,
              MAX(hist.doc_date) AS last_purchased_at
       FROM (
         SELECT pii.product_id, pii.quantity AS qty, pii.unit_price AS unit_cost_usd, pi.invoice_date AS doc_date
         FROM purchase_invoice_items pii
         INNER JOIN purchase_invoices pi ON pii.invoice_id = pi.id
         INNER JOIN branches br ON pi.branch_id = br.id
         WHERE pi.supplier_id = ? AND br.company_id = ? AND pi.status <> 'ANNULLED' AND pii.product_id IS NOT NULL
         UNION ALL
         SELECT gri.product_id, gri.quantity_received AS qty, gri.unit_cost AS unit_cost_usd, gr.receipt_date AS doc_date
         FROM goods_receipt_items gri
         INNER JOIN goods_receipts gr ON gri.receipt_id = gr.id
         INNER JOIN branches br ON gr.branch_id = br.id
         WHERE gr.supplier_id = ? AND br.company_id = ? AND gr.status <> 'CANCELLED' AND gr.purchase_invoice_id IS NULL
       ) hist
       INNER JOIN products p ON hist.product_id = p.id
       LEFT JOIN departments d ON p.department_id = d.id
       GROUP BY p.id, p.name, p.sku, p.barcode, p.brand, p.unit_of_measure, d.name
       ORDER BY last_purchased_at DESC, p.name ASC`,
      [supplierId, companyId, supplierId, companyId]
    );

    const purchaseMap = new Map<string, any>();
    for (const pr of purchasedRows) {
      purchaseMap.set(pr.product_id, pr);
    }

    const resultMap = new Map<string, any>();

    for (const r of linkedRows) {
      const hist = purchaseMap.get(r.product_id);
      resultMap.set(r.product_id, {
        id: r.id,
        supplierId: r.supplier_id,
        productId: r.product_id,
        productName: r.product_name,
        sku: r.sku,
        barcode: r.barcode,
        brandName: r.brand_name || null,
        unitSymbol: r.unit_symbol || null,
        departmentName: r.department_name || null,
        supplierProductCode: r.supplier_product_code || null,
        costPriceUsd: Number(r.cost_price_usd || 0),
        deliveryLeadTimeDays: Number(r.delivery_lead_time_days || 0),
        isPreferred: Boolean(r.is_preferred),
        notes: r.notes || null,
        isLinked: true,
        totalPurchasedQty: hist ? Number(hist.total_purchased_qty || 0) : 0,
        purchaseCount: hist ? Number(hist.purchase_count || 0) : 0,
        lastPurchasedCostUsd: hist ? Number(hist.last_cost_usd || 0) : 0,
        lastPurchasedAt: hist?.last_purchased_at || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      });
    }

    for (const pr of purchasedRows) {
      if (resultMap.has(pr.product_id)) continue;
      const lastCost = Number(pr.last_cost_usd || 0);
      resultMap.set(pr.product_id, {
        id: `hist-${pr.product_id}`,
        supplierId,
        productId: pr.product_id,
        productName: pr.product_name,
        sku: pr.sku,
        barcode: pr.barcode,
        brandName: pr.brand_name || null,
        unitSymbol: pr.unit_symbol || null,
        departmentName: pr.department_name || null,
        supplierProductCode: null,
        costPriceUsd: lastCost,
        deliveryLeadTimeDays: 0,
        isPreferred: false,
        notes: null,
        isLinked: false,
        totalPurchasedQty: Number(pr.total_purchased_qty || 0),
        purchaseCount: Number(pr.purchase_count || 0),
        lastPurchasedCostUsd: lastCost,
        lastPurchasedAt: pr.last_purchased_at || null,
        createdAt: pr.last_purchased_at || new Date().toISOString(),
        updatedAt: pr.last_purchased_at || new Date().toISOString(),
      });
    }

    return Array.from(resultMap.values());
  }

  static async addOrUpdateSupplierProduct(supplierId: string, companyId: string, data: SupplierProductInput) {
    const id = crypto.randomUUID();

    // Si este se marca como preferido, desmarcar otros preferidos para el mismo producto en la empresa si aplica
    if (data.isPreferred) {
      await query(
        `UPDATE supplier_products SET is_preferred = 0 WHERE product_id = ? AND company_id = ?`,
        [data.productId, companyId]
      );
    }

    await query(
      `INSERT INTO supplier_products (
        id, company_id, supplier_id, product_id, supplier_product_code,
        cost_price_usd, delivery_lead_time_days, is_preferred, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        supplier_product_code = VALUES(supplier_product_code),
        cost_price_usd = VALUES(cost_price_usd),
        delivery_lead_time_days = VALUES(delivery_lead_time_days),
        is_preferred = VALUES(is_preferred),
        notes = VALUES(notes),
        updated_at = CURRENT_TIMESTAMP`,
      [
        id,
        companyId,
        supplierId,
        data.productId,
        data.supplierProductCode ? data.supplierProductCode.trim() : null,
        data.costPriceUsd || 0,
        data.deliveryLeadTimeDays || 0,
        data.isPreferred ? 1 : 0,
        data.notes ? data.notes.trim() : null,
      ]
    );

    return this.getSupplierProducts(supplierId, companyId);
  }

  static async removeSupplierProduct(supplierId: string, productId: string, companyId: string) {
    await query(
      `DELETE FROM supplier_products WHERE supplier_id = ? AND product_id = ? AND company_id = ?`,
      [supplierId, productId, companyId]
    );
    return { success: true };
  }

  // --- HISTÓRICO DEL PROVEEDOR ---
  static async getSupplierHistory(supplierId: string, companyId: string) {
    const supplier = await this.getSupplierById(supplierId, companyId);

    // 1. Órdenes de compra
    const orders = await query<any>(
      `SELECT po.id, 'PURCHASE_ORDER' AS type, po.order_number AS reference,
              po.order_date AS date, po.total_amount, po.currency, po.status,
              po.notes, b.name AS branch_name
       FROM purchase_orders po
       INNER JOIN branches b ON po.branch_id = b.id
       WHERE po.supplier_id = ? AND po.company_id = ?
       ORDER BY po.order_date DESC`,
      [supplierId, companyId]
    );

    // 2. Recepciones de mercancía
    const receipts = await query<any>(
      `SELECT gr.id, 'GOODS_RECEIPT' AS type, gr.receipt_number AS reference,
              gr.receipt_date AS date, gr.total_cost AS total_amount, gr.currency,
              gr.status, gr.supplier_delivery_note AS notes, b.name AS branch_name
       FROM goods_receipts gr
       INNER JOIN branches b ON gr.branch_id = b.id
       WHERE gr.supplier_id = ? AND gr.company_id = ?
       ORDER BY gr.receipt_date DESC`,
      [supplierId, companyId]
    );

    // 3. Facturas de compra
    const invoices = await query<any>(
      `SELECT pi.id, 'PURCHASE_INVOICE' AS type, pi.invoice_number AS reference,
              pi.invoice_date AS date, pi.total_amount, pi.currency, pi.status,
              pi.control_number AS notes, b.name AS branch_name
       FROM purchase_invoices pi
       INNER JOIN branches b ON pi.branch_id = b.id
       WHERE pi.supplier_id = ? AND b.company_id = ?
       ORDER BY pi.invoice_date DESC`,
      [supplierId, companyId]
    );

    // 4. Pagos y abonos realizados
    const payments = await query<any>(
      `SELECT pp.id, 'PAYMENT' AS type, pp.reference_number AS reference,
              pp.created_at AS date, pp.amount_usd AS total_amount, 'USD' AS currency,
              'PAID' AS status, CONCAT(pp.method, IF(pp.notes IS NOT NULL, CONCAT(' - ', pp.notes), '')) AS notes,
              b.name AS branch_name
       FROM purchase_payments pp
       INNER JOIN purchase_invoices pi ON pp.invoice_id = pi.id
       INNER JOIN branches b ON pi.branch_id = b.id
       WHERE pi.supplier_id = ? AND b.company_id = ?
       ORDER BY pp.created_at DESC`,
      [supplierId, companyId]
    );

    // 5. Notas de Crédito y Débito del proveedor
    const notes = await query<any>(
      `SELECT sn.id,
              IF(sn.type = 'CREDIT', 'CREDIT_NOTE', 'DEBIT_NOTE') AS type,
              sn.note_number AS reference,
              sn.note_date AS date,
              sn.total_amount,
              sn.currency,
              sn.status,
              CONCAT(
                IF(sn.type = 'CREDIT', 'Nota de Crédito', 'Nota de Débito'),
                IF(sn.reason_description IS NOT NULL, CONCAT(' - ', sn.reason_description), '')
              ) AS notes,
              b.name AS branch_name
       FROM supplier_notes sn
       INNER JOIN branches b ON sn.branch_id = b.id
       WHERE sn.supplier_id = ? AND sn.company_id = ?
       ORDER BY sn.note_date DESC`,
      [supplierId, companyId]
    );

    // Unificar y ordenar por fecha descendente
    const history = [...orders, ...receipts, ...invoices, ...payments, ...notes].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    return {
      supplier,
      history: history.map((h) => ({
        id: h.id,
        type: h.type,
        reference: h.reference,
        date: h.date,
        totalAmount: Number(h.total_amount || 0),
        currency: h.currency,
        status: h.status,
        notes: h.notes || null,
        branchName: h.branch_name,
      })),
    };
  }

  // --- ESTADO DE CUENTA ---
  static async getSupplierStatement(id: string, companyId: string) {
    const supplier = await this.getSupplierById(id, companyId);

    const invoices = await query<any>(
      `SELECT pi.id, pi.invoice_number, pi.control_number, pi.invoice_date,
              pi.total_amount, pi.status, pi.is_credit,
              b.name as branch_name,
              p.id as payable_id, p.amount_paid, p.amount_balance, p.due_date,
              p.is_verified, p.verified_at, p.verified_by,
              DATEDIFF(CURRENT_DATE(), p.due_date) as days_overdue
       FROM purchase_invoices pi
       INNER JOIN branches b ON pi.branch_id = b.id
       LEFT JOIN payables p ON pi.id = p.invoice_id
       WHERE pi.supplier_id = ? AND b.company_id = ?
       ORDER BY pi.invoice_date DESC`,
      [id, companyId]
    );

    const payments = await query<any>(
      `SELECT pp.id, pp.method, pp.amount_ves, pp.amount_usd, pp.exchange_rate,
              pp.reference_number, pp.notes, pp.created_at,
              pi.invoice_number
       FROM purchase_payments pp
       INNER JOIN purchase_invoices pi ON pp.invoice_id = pi.id
       INNER JOIN branches b ON pi.branch_id = b.id
       WHERE pi.supplier_id = ? AND b.company_id = ?
       ORDER BY pp.created_at DESC`,
      [id, companyId]
    );

    return {
      supplier,
      invoices: invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        controlNumber: inv.control_number,
        invoiceDate: inv.invoice_date,
        totalAmount: Number(inv.total_amount),
        status: inv.status,
        isCredit: Boolean(inv.is_credit),
        branchName: inv.branch_name,
        payableId: inv.payable_id,
        amountPaid: inv.amount_paid ? Number(inv.amount_paid) : 0,
        amountBalance: inv.amount_balance !== null ? Number(inv.amount_balance) : 0,
        dueDate: inv.due_date,
        daysOverdue: inv.days_overdue ? Number(inv.days_overdue) : 0,
        isVerified: Boolean(inv.is_verified),
        verifiedAt: inv.verified_at || undefined,
        verifiedBy: inv.verified_by || undefined,
      })),
      payments: payments.map((p) => ({
        id: p.id,
        method: p.method,
        amountVes: Number(p.amount_ves),
        amountUsd: Number(p.amount_usd),
        exchangeRate: Number(p.exchange_rate),
        referenceNumber: p.reference_number,
        notes: p.notes,
        createdAt: p.created_at,
        invoiceNumber: p.invoice_number,
      })),
    };
  }

  /**
   * Consulta inteligente de RIF:
   * 1. Valida el formato y calcula el dígito verificador oficial SENIAT (Módulo 11).
   * 2. Determina condición tributaria preliminar (Persona Natural vs Jurídica, Domiciliado).
   * 3. Busca coincidencias en la base de datos local (proveedores existentes, clientes o histórico).
   * 4. Si existe una API externa de consulta RIF configurada en .env, la consulta como fallback enriquecedor.
   * 5. Retorna la información estructurada y la URL directa de verificación en el portal del SENIAT.
   */
  static async lookupRif(companyId: string, rawRif: string) {
    const analysis = analyzeRif(rawRif);

    const result = {
      ...analysis,
      foundInDatabase: false,
      source: 'algorithmic' as 'existing_supplier' | 'existing_customer' | 'existing_company' | 'external_api' | 'algorithmic',
      supplier: {
        rif: analysis.formattedRif || rawRif,
        name: '',
        commercialName: '',
        fiscalAddress: '',
        contactName: '',
        phone: '',
        email: '',
        isPersonNatural: analysis.isPersonNatural,
        isResident: analysis.isResident,
        islrConceptCode: analysis.isPersonNatural ? 'HON_PROF' : 'SERV_GEN',
        creditLimit: 0,
        paymentTermsDays: 0,
        isSpecialTaxpayer: analysis.prefix === 'G',
        suggestedVatRetention: analysis.prefix === 'G' ? 100 : 75,
      },
    };

    if (!analysis.cleanRif || analysis.cleanRif.length < 5) {
      return result;
    }

    const clean = analysis.cleanRif;
    const variants = [clean, analysis.formattedRif, rawRif.trim().toUpperCase()];

    // 1. Buscar en proveedores existentes
    try {
      const supRows = await query<any>(
        `SELECT id, rif, name, commercial_name, fiscal_address, contact_name, phone, email,
                is_person_natural, is_resident, islr_concept_code, credit_limit, payment_terms_days
         FROM suppliers
         WHERE company_id = ? AND (
           rif IN (?, ?, ?) OR
           REPLACE(REPLACE(rif, '-', ''), ' ', '') = ?
         )
         LIMIT 1`,
        [companyId, variants[0], variants[1], variants[2], clean]
      );

      if (supRows.length > 0) {
        const s = supRows[0];
        result.foundInDatabase = true;
        result.source = 'existing_supplier';
        result.supplier = {
          rif: s.rif,
          name: s.name,
          commercialName: s.commercial_name || s.name,
          fiscalAddress: s.fiscal_address || '',
          contactName: s.contact_name || '',
          phone: s.phone || '',
          email: s.email || '',
          isPersonNatural: Boolean(s.is_person_natural),
          isResident: Boolean(s.is_resident),
          islrConceptCode: s.islr_concept_code || (analysis.isPersonNatural ? 'HON_PROF' : 'SERV_GEN'),
          creditLimit: Number(s.credit_limit || 0),
          paymentTermsDays: Number(s.payment_terms_days || 0),
          isSpecialTaxpayer: analysis.prefix === 'G',
          suggestedVatRetention: analysis.prefix === 'G' ? 100 : 75,
        };
        return result;
      }
    } catch (e: any) {
      console.warn('[SuppliersService] lookupRif error al buscar en suppliers:', e.message);
    }

    // 2. Buscar en clientes existentes (cruce comercial de RIFs)
    try {
      const prefix = analysis.prefix;
      const numVariants = [
        analysis.number,
        clean.slice(1),
        clean.slice(1, -1),
        rawRif.replace(/[^0-9]/g, ''),
      ].filter(Boolean);

      const custRows = await query<any>(
        `SELECT id, doc_type, doc_number, name, address, phone, email, is_special_taxpayer,
                credit_limit, payment_terms_days
         FROM customers
         WHERE company_id = ? AND doc_type = ? AND (
           doc_number IN (?, ?, ?, ?) OR
           doc_number = ?
         )
         LIMIT 1`,
        [companyId, prefix, numVariants[0] || '', numVariants[1] || '', numVariants[2] || '', numVariants[3] || '', clean]
      );

      if (custRows.length > 0) {
        const c = custRows[0];
        result.foundInDatabase = true;
        result.source = 'existing_customer';
        result.supplier = {
          rif: analysis.formattedRif,
          name: c.name,
          commercialName: c.name,
          fiscalAddress: c.address || '',
          contactName: '',
          phone: c.phone || '',
          email: c.email || '',
          isPersonNatural: analysis.isPersonNatural,
          isResident: analysis.isResident,
          islrConceptCode: analysis.isPersonNatural ? 'HON_PROF' : 'SERV_GEN',
          creditLimit: Number(c.credit_limit || 0),
          paymentTermsDays: Number(c.payment_terms_days || 0),
          isSpecialTaxpayer: Boolean(c.is_special_taxpayer) || analysis.prefix === 'G',
          suggestedVatRetention: c.is_special_taxpayer || analysis.prefix === 'G' ? 100 : 75,
        };
        return result;
      }
    } catch (e: any) {
      console.warn('[SuppliersService] lookupRif error al buscar en customers:', e.message);
    }

    // 3. Fallback a API externa de consulta RIF si está configurada en .env
    const externalApiUrl = process.env.SENIAT_RIF_API_URL;
    if (externalApiUrl) {
      try {
        const targetUrl = externalApiUrl.replace('{rif}', clean);
        const headers: Record<string, string> = { 'Accept': 'application/json' };
        if (process.env.SENIAT_RIF_API_KEY) {
          headers['Authorization'] = `Bearer ${process.env.SENIAT_RIF_API_KEY}`;
        }
        const extRes = await fetch(targetUrl, { headers, signal: AbortSignal.timeout(3000) });
        if (extRes.ok) {
          const extJson = await extRes.json();
          if (extJson && (extJson.name || extJson.razonSocial || extJson.razon_social)) {
            const extName = extJson.name || extJson.razonSocial || extJson.razon_social;
            const isSpecial = Boolean(extJson.isSpecialTaxpayer || extJson.contribuyenteEspecial || extJson.agenteRetencion);
            result.foundInDatabase = true;
            result.source = 'external_api';
            result.supplier = {
              rif: extJson.rif || analysis.formattedRif,
              name: extName,
              commercialName: extJson.commercialName || extJson.nombreComercial || extName,
              fiscalAddress: extJson.fiscalAddress || extJson.direccion || '',
              contactName: extJson.contactName || '',
              phone: extJson.phone || extJson.telefono || '',
              email: extJson.email || '',
              isPersonNatural: analysis.isPersonNatural,
              isResident: analysis.isResident,
              islrConceptCode: analysis.isPersonNatural ? 'HON_PROF' : 'SERV_GEN',
              creditLimit: 0,
              paymentTermsDays: 0,
              isSpecialTaxpayer: isSpecial || analysis.prefix === 'G',
              suggestedVatRetention: isSpecial || analysis.prefix === 'G' ? 100 : 75,
            };
          }
        }
      } catch (extErr: any) {
        console.warn('[SuppliersService] lookupRif error consultando API externa RIF:', extErr.message);
      }
    }

    return result;
  }
}
