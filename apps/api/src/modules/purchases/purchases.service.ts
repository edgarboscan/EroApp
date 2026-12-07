import { query, withTransaction } from '../../db';
import {
  CreatePurchaseOrderInput,
  CreateGoodsReceiptInput,
  ConvertReceiptToInvoiceInput,
  calculateWeightedAverageCost,
} from '@ero/shared';
import crypto from 'crypto';
import { AccountingAutoPostingService } from '../accounting/accounting-auto-posting.service';

export class PurchasesService {
  // ==========================================
  // ÓRDENES DE COMPRA (PURCHASE ORDERS)
  // ==========================================

  static async getOrders(companyId: string, branchId?: string, status?: string) {
    const orders = await query<any>(
      `SELECT po.id, po.company_id as companyId, po.branch_id as branchId,
              po.supplier_id as supplierId, po.user_id as userId,
              po.order_number as orderNumber, po.order_date as orderDate,
              po.expected_delivery_date as expectedDeliveryDate,
              po.currency, po.exchange_rate as exchangeRate,
              po.subtotal_amount as subtotalAmount, po.tax_amount as taxAmount,
              po.total_amount as totalAmount, po.status, po.notes,
              po.created_at as createdAt,
              s.name as supplierName, s.rif as supplierRif,
              b.name as branchName,
              u.full_name as createdByUserName,
              (SELECT COUNT(*) FROM purchase_order_items poi WHERE poi.order_id = po.id) as itemsCount
       FROM purchase_orders po
       INNER JOIN suppliers s ON po.supplier_id = s.id
       INNER JOIN branches b ON po.branch_id = b.id
       INNER JOIN users u ON po.user_id = u.id
       WHERE po.company_id = ?
         AND (? IS NULL OR po.branch_id = ?)
         AND (? IS NULL OR po.status = ?)
       ORDER BY po.order_date DESC, po.created_at DESC`,
      [companyId, branchId || null, branchId || null, status || null, status || null]
    );

    return orders;
  }

  static async getOrderById(companyId: string, orderId: string) {
    const orders = await query<any>(
      `SELECT po.id, po.company_id as companyId, po.branch_id as branchId,
              po.supplier_id as supplierId, po.user_id as userId,
              po.order_number as orderNumber, po.order_date as orderDate,
              po.expected_delivery_date as expectedDeliveryDate,
              po.currency, po.exchange_rate as exchangeRate,
              po.subtotal_amount as subtotalAmount, po.tax_amount as taxAmount,
              po.total_amount as totalAmount, po.status, po.notes,
              po.created_at as createdAt,
              s.name as supplierName, s.rif as supplierRif, s.phone as supplierPhone, s.email as supplierEmail,
              b.name as branchName,
              u.full_name as createdByUserName
       FROM purchase_orders po
       INNER JOIN suppliers s ON po.supplier_id = s.id
       INNER JOIN branches b ON po.branch_id = b.id
       INNER JOIN users u ON po.user_id = u.id
       WHERE po.id = ? AND po.company_id = ?`,
      [orderId, companyId]
    );

    if (orders.length === 0) return null;
    const order = orders[0];

    const items = await query<any>(
      `SELECT poi.id, poi.order_id as orderId, poi.product_id as productId,
              poi.quantity_ordered as quantityOrdered, poi.quantity_received as quantityReceived,
              poi.unit_cost as unitCost, poi.tax_rate as taxRate, poi.tax_amount as taxAmount,
              poi.subtotal, poi.total, poi.notes,
              p.sku as productSku, p.name as productName, p.unit_of_measure as unitOfMeasure
       FROM purchase_order_items poi
       INNER JOIN products p ON poi.product_id = p.id
       WHERE poi.order_id = ?`,
      [orderId]
    );

    return { ...order, items };
  }

  static async getDefaultBranchId(companyId: string): Promise<string | undefined> {
    const branches = await query<any>(
      `SELECT id FROM branches WHERE company_id = ? AND is_active = 1 ORDER BY is_main DESC, code ASC LIMIT 1`,
      [companyId]
    );
    return branches[0]?.id;
  }

  static async createOrder(companyId: string, userId: string, input: CreatePurchaseOrderInput) {
    return await withTransaction(async (conn) => {
      const orderId = crypto.randomUUID();
      const currentYear = new Date().getFullYear();

      let effectiveBranchId = input.branchId;
      if (!effectiveBranchId) {
        effectiveBranchId = await PurchasesService.getDefaultBranchId(companyId);
      }
      if (!effectiveBranchId) {
        throw new Error('No se encontró una sucursal activa para registrar la orden de compra');
      }

      // Generar correlativo OC-YYYY-0001
      const [countResult] = await conn.execute<any[]>(
        `SELECT COUNT(*) as total FROM purchase_orders WHERE company_id = ? AND YEAR(order_date) = ?`,
        [companyId, currentYear]
      );
      let seq = Number(countResult[0]?.total || 0) + 1;
      let orderNumber = `OC-${currentYear}-${String(seq).padStart(4, '0')}`;

      // Prevenir colisiones con correlativos previos
      const [existing] = await conn.execute<any[]>(
        `SELECT id FROM purchase_orders WHERE branch_id = ? AND order_number = ?`,
        [effectiveBranchId, orderNumber]
      );
      if (existing.length > 0) {
        const [maxResult] = await conn.execute<any[]>(
          `SELECT order_number FROM purchase_orders WHERE branch_id = ? AND order_number LIKE ? ORDER BY order_number DESC LIMIT 1`,
          [effectiveBranchId, `OC-${currentYear}-%`]
        );
        if (maxResult.length > 0 && maxResult[0].order_number) {
          const parts = maxResult[0].order_number.split('-');
          const lastNum = parseInt(parts[parts.length - 1] || '0', 10);
          seq = Math.max(seq, lastNum + 1);
          orderNumber = `OC-${currentYear}-${String(seq).padStart(4, '0')}`;
        }
      }

      // Calcular montos acumulados
      let subtotalAmount = 0;
      let taxAmount = 0;

      const preparedItems = input.items.map((item) => {
        const itemSubtotal = Number((item.quantityOrdered * item.unitCost).toFixed(2));
        const itemTax = Number((itemSubtotal * (item.taxRate / 100)).toFixed(2));
        const itemTotal = Number((itemSubtotal + itemTax).toFixed(2));

        subtotalAmount += itemSubtotal;
        taxAmount += itemTax;

        return {
          id: crypto.randomUUID(),
          orderId,
          productId: item.productId,
          quantityOrdered: item.quantityOrdered,
          unitCost: item.unitCost,
          taxRate: item.taxRate,
          taxAmount: itemTax,
          subtotal: itemSubtotal,
          total: itemTotal,
          notes: item.notes || null,
        };
      });

      const totalAmount = Number((subtotalAmount + taxAmount).toFixed(2));

      await conn.execute(
        `INSERT INTO purchase_orders (
          id, company_id, branch_id, supplier_id, user_id,
          order_number, expected_delivery_date, currency, exchange_rate,
          subtotal_amount, tax_amount, total_amount, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
        [
          orderId,
          companyId,
          effectiveBranchId,
          input.supplierId,
          userId,
          orderNumber,
          input.expectedDeliveryDate || null,
          input.currency,
          input.exchangeRate,
          subtotalAmount,
          taxAmount,
          totalAmount,
          input.notes || null,
        ]
      );

      for (const item of preparedItems) {
        await conn.execute(
          `INSERT INTO purchase_order_items (
            id, order_id, product_id, quantity_ordered, quantity_received,
            unit_cost, tax_rate, tax_amount, subtotal, total, notes
          ) VALUES (?, ?, ?, ?, 0.00, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.orderId,
            item.productId,
            item.quantityOrdered,
            item.unitCost,
            item.taxRate,
            item.taxAmount,
            item.subtotal,
            item.total,
            item.notes,
          ]
        );
      }

      return {
        id: orderId,
        orderNumber,
        status: 'DRAFT',
        subtotalAmount,
        taxAmount,
        totalAmount,
        itemsCount: preparedItems.length,
      };
    });
  }

  static async confirmOrder(companyId: string, orderId: string) {
    const orders = await query<any>(
      `SELECT id, status FROM purchase_orders WHERE id = ? AND company_id = ?`,
      [orderId, companyId]
    );

    if (orders.length === 0) {
      throw new Error('Orden de compra no encontrada');
    }
    if (orders[0].status !== 'DRAFT') {
      throw new Error(`No se puede confirmar una orden en estado ${orders[0].status}`);
    }

    await query(
      `UPDATE purchase_orders SET status = 'CONFIRMED' WHERE id = ?`,
      [orderId]
    );

    return { id: orderId, status: 'CONFIRMED' };
  }

  static async cancelOrder(companyId: string, orderId: string) {
    const orders = await query<any>(
      `SELECT id, status FROM purchase_orders WHERE id = ? AND company_id = ?`,
      [orderId, companyId]
    );

    if (orders.length === 0) {
      throw new Error('Orden de compra no encontrada');
    }
    if (orders[0].status === 'RECEIVED' || orders[0].status === 'PARTIALLY_RECEIVED') {
      throw new Error('No se puede cancelar una orden que ya tiene recepciones de mercancía');
    }

    await query(
      `UPDATE purchase_orders SET status = 'CANCELLED' WHERE id = ?`,
      [orderId]
    );

    return { id: orderId, status: 'CANCELLED' };
  }

  // ==========================================
  // RECEPCIÓN DE MERCANCÍAS (GOODS RECEIPTS)
  // ==========================================

  static async getReceipts(companyId: string, branchId?: string, warehouseId?: string) {
    return await query<any>(
      `SELECT gr.id, gr.company_id as companyId, gr.branch_id as branchId,
              gr.warehouse_id as warehouseId, gr.supplier_id as supplierId,
              gr.purchase_order_id as purchaseOrderId, gr.user_id as userId,
              gr.receipt_number as receiptNumber, gr.supplier_delivery_note as supplierDeliveryNote,
              gr.receipt_date as receiptDate, gr.currency, gr.exchange_rate as exchangeRate,
              gr.total_cost as totalCost, gr.status, gr.purchase_invoice_id as purchaseInvoiceId,
              gr.notes, gr.created_at as createdAt,
              s.name as supplierName, s.rif as supplierRif,
              w.name as warehouseName, b.name as branchName,
              u.full_name as receivedByUserName,
              po.order_number as purchaseOrderNumber,
              pi.invoice_number as purchaseInvoiceNumber,
              pi.control_number as purchaseControlNumber
       FROM goods_receipts gr
       INNER JOIN suppliers s ON gr.supplier_id = s.id
       INNER JOIN warehouses w ON gr.warehouse_id = w.id
       INNER JOIN branches b ON gr.branch_id = b.id
       INNER JOIN users u ON gr.user_id = u.id
       LEFT JOIN purchase_orders po ON gr.purchase_order_id = po.id
       LEFT JOIN purchase_invoices pi ON gr.purchase_invoice_id = pi.id
       WHERE gr.company_id = ?
         AND (? IS NULL OR gr.branch_id = ?)
         AND (? IS NULL OR gr.warehouse_id = ?)
       ORDER BY gr.receipt_date DESC, gr.created_at DESC`,
      [companyId, branchId || null, branchId || null, warehouseId || null, warehouseId || null]
    );
  }

  static async getReceiptById(companyId: string, receiptId: string) {
    const receipts = await query<any>(
      `SELECT gr.id, gr.company_id as companyId, gr.branch_id as branchId,
              gr.warehouse_id as warehouseId, gr.supplier_id as supplierId,
              gr.purchase_order_id as purchaseOrderId, gr.user_id as userId,
              gr.receipt_number as receiptNumber, gr.supplier_delivery_note as supplierDeliveryNote,
              gr.receipt_date as receiptDate, gr.currency, gr.exchange_rate as exchangeRate,
              gr.total_cost as totalCost, gr.status, gr.purchase_invoice_id as purchaseInvoiceId,
              gr.notes, gr.created_at as createdAt,
              s.name as supplierName, s.rif as supplierRif,
              w.name as warehouseName, b.name as branchName,
              u.full_name as receivedByUserName,
              po.order_number as purchaseOrderNumber,
              pi.invoice_number as purchaseInvoiceNumber,
              pi.control_number as purchaseControlNumber
       FROM goods_receipts gr
       INNER JOIN suppliers s ON gr.supplier_id = s.id
       INNER JOIN warehouses w ON gr.warehouse_id = w.id
       INNER JOIN branches b ON gr.branch_id = b.id
       INNER JOIN users u ON gr.user_id = u.id
       LEFT JOIN purchase_orders po ON gr.purchase_order_id = po.id
       LEFT JOIN purchase_invoices pi ON gr.purchase_invoice_id = pi.id
       WHERE gr.id = ? AND gr.company_id = ?`,
      [receiptId, companyId]
    );

    if (receipts.length === 0) return null;
    const receipt = receipts[0];

    const items = await query<any>(
      `SELECT gri.id, gri.receipt_id as receiptId, gri.purchase_order_item_id as purchaseOrderItemId,
              gri.product_id as productId, gri.quantity_received as quantityReceived,
              gri.unit_cost as unitCost, gri.total_cost as totalCost, gri.notes,
              p.sku as productSku, p.name as productName, p.unit_of_measure as unitOfMeasure
       FROM goods_receipt_items gri
       INNER JOIN products p ON gri.product_id = p.id
       WHERE gri.receipt_id = ?`,
      [receiptId]
    );

    return { ...receipt, items };
  }

  static async createReceipt(companyId: string, userId: string, input: CreateGoodsReceiptInput) {
    return await withTransaction(async (conn) => {
      const receiptId = crypto.randomUUID();
      const currentYear = new Date().getFullYear();

      let effectiveBranchId = input.branchId;
      if (!effectiveBranchId) {
        effectiveBranchId = await PurchasesService.getDefaultBranchId(companyId);
      }
      if (!effectiveBranchId) {
        throw new Error('No se encontró una sucursal activa para registrar la recepción de mercancía');
      }

      // Generar correlativo REC-YYYY-0001
      const [countResult] = await conn.execute<any[]>(
        `SELECT COUNT(*) as total FROM goods_receipts WHERE company_id = ? AND YEAR(receipt_date) = ?`,
        [companyId, currentYear]
      );
      let seq = Number(countResult[0]?.total || 0) + 1;
      let receiptNumber = `REC-${currentYear}-${String(seq).padStart(4, '0')}`;

      // Prevenir colisiones con correlativos previos
      const [existing] = await conn.execute<any[]>(
        `SELECT id FROM goods_receipts WHERE branch_id = ? AND receipt_number = ?`,
        [effectiveBranchId, receiptNumber]
      );
      if (existing.length > 0) {
        const [maxResult] = await conn.execute<any[]>(
          `SELECT receipt_number FROM goods_receipts WHERE branch_id = ? AND receipt_number LIKE ? ORDER BY receipt_number DESC LIMIT 1`,
          [effectiveBranchId, `REC-${currentYear}-%`]
        );
        if (maxResult.length > 0 && maxResult[0].receipt_number) {
          const parts = maxResult[0].receipt_number.split('-');
          const lastNum = parseInt(parts[parts.length - 1] || '0', 10);
          seq = Math.max(seq, lastNum + 1);
          receiptNumber = `REC-${currentYear}-${String(seq).padStart(4, '0')}`;
        }
      }

      let totalCost = 0;

      // 1. Guardar Cabecera de Recepción
      for (const item of input.items) {
        totalCost += Number((item.quantityReceived * item.unitCost).toFixed(4));
      }

      // Regla de negocio: Las compras siempre afectan el depósito establecido para compras (is_default_purchases = 1)
      const [purchaseWh]: any = await conn.query(
        `SELECT id FROM warehouses WHERE branch_id = ? AND is_active = 1 AND is_default_purchases = 1 LIMIT 1`,
        [effectiveBranchId]
      );
      let effectiveWarehouseId: string | undefined = purchaseWh[0]?.id;
      if (!effectiveWarehouseId) {
        const [compPurchaseWh]: any = await conn.query(
          `SELECT w.id FROM warehouses w
           INNER JOIN branches b ON w.branch_id = b.id
           WHERE b.company_id = ? AND w.is_active = 1 AND w.is_default_purchases = 1
           LIMIT 1`,
          [companyId]
        );
        effectiveWarehouseId = compPurchaseWh[0]?.id;
      }
      if (!effectiveWarehouseId) {
        effectiveWarehouseId = input.warehouseId ?? undefined;
      }
      if (!effectiveWarehouseId) {
        const [defWh]: any = await conn.query(
          `SELECT id FROM warehouses WHERE branch_id = ? AND is_active = 1 ORDER BY is_default DESC LIMIT 1`,
          [effectiveBranchId]
        );
        effectiveWarehouseId = defWh[0]?.id;
      }
      if (!effectiveWarehouseId) {
        throw new Error('No se encontró un almacén activo para registrar el ingreso de mercancía');
      }

      await conn.execute(
        `INSERT INTO goods_receipts (
          id, company_id, branch_id, warehouse_id, supplier_id,
          purchase_order_id, user_id, receipt_number, supplier_delivery_note,
          currency, exchange_rate, total_cost, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'RECEIVED', ?)`,
        [
          receiptId,
          companyId,
          effectiveBranchId,
          effectiveWarehouseId,
          input.supplierId,
          input.purchaseOrderId || null,
          userId,
          receiptNumber,
          input.supplierDeliveryNote || null,
          input.currency,
          input.exchangeRate,
          totalCost,
          input.notes || null,
        ]
      );

      // 2. Procesar cada ítem recibido: Stock, Costeo Promedio y Kardex
      for (const item of input.items) {
        const itemTotalCost = Number((item.quantityReceived * item.unitCost).toFixed(4));

        await conn.execute(
          `INSERT INTO goods_receipt_items (
            id, receipt_id, purchase_order_item_id, product_id,
            quantity_received, unit_cost, total_cost, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            receiptId,
            item.purchaseOrderItemId || null,
            item.productId,
            item.quantityReceived,
            item.unitCost,
            itemTotalCost,
            item.notes || null,
          ]
        );

        // Consultar stock global y costo anterior para recálculo ponderado
        const [productRow] = await conn.execute<any[]>(
          `SELECT cost_price FROM products WHERE id = ?`,
          [item.productId]
        );
        const currentAvgCost = Number(productRow[0]?.cost_price || 0);

        // Stock disponible actual en el depósito de destino
        const [stockRow] = await conn.execute<any[]>(
          `SELECT current_stock FROM product_stocks WHERE product_id = ? AND warehouse_id = ?`,
          [item.productId, effectiveWarehouseId]
        );
        const currentStockInWh = Number(stockRow[0]?.current_stock || 0);

        // Cálculo de nuevo Costo Promedio Ponderado
        const newWeightedCost = calculateWeightedAverageCost(
          currentStockInWh,
          currentAvgCost,
          item.quantityReceived,
          item.unitCost
        );

        // Actualizar costo del producto
        await conn.execute(
          `UPDATE products SET cost_price = ? WHERE id = ?`,
          [newWeightedCost, item.productId]
        );

        // Aumentar stock físico en el depósito
        if (stockRow.length === 0) {
          await conn.execute(
            `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, last_movement_at)
             VALUES (?, ?, ?, NOW())`,
            [item.productId, effectiveWarehouseId, item.quantityReceived]
          );
        } else {
          await conn.execute(
            `UPDATE product_stocks SET current_stock = current_stock + ?, last_movement_at = NOW() WHERE product_id = ? AND warehouse_id = ?`,
            [item.quantityReceived, item.productId, effectiveWarehouseId]
          );
        }

        // Registrar movimiento de auditoría en Kardex
        await conn.execute(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, reference_document, reason
          ) VALUES (?, ?, ?, ?, ?, 'PURCHASE', ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            effectiveBranchId,
            effectiveWarehouseId,
            item.productId,
            userId,
            item.quantityReceived,
            item.unitCost,
            receiptNumber,
            `Recepción de Mercancía: ${receiptNumber} (Doc Ref: ${input.supplierDeliveryNote || 'S/N'})`,
          ]
        );

        // Si pertenece a una orden de compra, actualizar cantidad recibida en el ítem de la orden
        if (item.purchaseOrderItemId) {
          await conn.execute(
            `UPDATE purchase_order_items
             SET quantity_received = quantity_received + ?
             WHERE id = ?`,
            [item.quantityReceived, item.purchaseOrderItemId]
          );
        }
      }

      // 2.1 Procesar ajustes o actualizaciones de precio de venta decididas por el usuario
      if (input.priceAdjustments && input.priceAdjustments.length > 0) {
        for (const adj of input.priceAdjustments) {
          if ((adj.action === 'ADJUST' || adj.action === 'CUSTOM') && adj.newPrice && Number(adj.newPrice) > 0) {
            await conn.execute(
              `UPDATE products SET base_price = ?, updated_at = NOW() WHERE id = ? AND company_id = ?`,
              [Number(adj.newPrice), adj.productId, companyId]
            );

            // Actualizar presentación principal (unidad)
            await conn.execute(
              `UPDATE product_presentations SET base_price = ? WHERE product_id = ? AND multiplier = 1`,
              [Number(adj.newPrice), adj.productId]
            );
          }
        }
      }

      // 3. Si hay orden de compra asociada, evaluar si se completó o quedó parcial
      if (input.purchaseOrderId) {
        const [orderItems] = await conn.execute<any[]>(
          `SELECT SUM(quantity_ordered) as totalOrdered, SUM(quantity_received) as totalReceived
           FROM purchase_order_items
           WHERE order_id = ?`,
          [input.purchaseOrderId]
        );

        const totalOrdered = Number(orderItems[0]?.totalOrdered || 0);
        const totalReceived = Number(orderItems[0]?.totalReceived || 0);

        let newOrderStatus = 'PARTIALLY_RECEIVED';
        if (totalReceived >= totalOrdered && totalOrdered > 0) {
          newOrderStatus = 'RECEIVED';
        }

        await conn.execute(
          `UPDATE purchase_orders SET status = ? WHERE id = ?`,
          [newOrderStatus, input.purchaseOrderId]
        );
      }

      // 4. Si se especificó factura fiscal del proveedor, registrar inmediatamente la factura en CxP
      let invoiceId: string | undefined;
      let finalStatus: 'RECEIVED' | 'INVOICED' = 'RECEIVED';

      if (input.invoiceNumber && input.autoInvoice !== false) {
        invoiceId = crypto.randomUUID();
        let baseTaxableAmount = 0;
        let taxAmount = 0;

        const preparedInvoiceItems = input.items.map((item) => {
          const itemSubtotal = Number((item.quantityReceived * item.unitCost).toFixed(2));
          const itemTax = Number((itemSubtotal * 0.16).toFixed(2));
          const itemTotal = Number((itemSubtotal + itemTax).toFixed(2));

          baseTaxableAmount += itemSubtotal;
          taxAmount += itemTax;

          return {
            id: crypto.randomUUID(),
            productId: item.productId,
            quantity: item.quantityReceived,
            unitCost: item.unitCost,
            itemTax,
            itemSubtotal,
            itemTotal,
          };
        });

        const totalInvoiceAmount = Number((baseTaxableAmount + taxAmount).toFixed(2));

        // 1. Insertar primero en la tabla padre purchase_invoices
        await conn.execute(
          `INSERT INTO purchase_invoices (
            id, branch_id, warehouse_id, supplier_id, user_id,
            invoice_number, control_number, invoice_date, currency, exchange_rate,
            base_exempt_amount, base_taxable_amount, tax_amount, igtf_amount,
            discount_amount, total_amount, is_credit, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, 0.00, ?, ?, 0.00, 0.00, ?, ?, ?)`,
          [
            invoiceId,
            effectiveBranchId,
            effectiveWarehouseId,
            input.supplierId,
            userId,
            input.invoiceNumber,
            input.controlNumber || null,
            input.currency,
            input.exchangeRate,
            baseTaxableAmount,
            taxAmount,
            totalInvoiceAmount,
            input.isCredit ? 1 : 0,
            input.isCredit ? 'PENDING' : 'PAID',
          ]
        );

        // 2. Insertar en la tabla hija purchase_invoice_items (cumpliendo fk_pii_invoice)
        for (const item of preparedInvoiceItems) {
          await conn.execute(
            `INSERT INTO purchase_invoice_items (
              id, invoice_id, product_id, quantity, unit_price,
              tax_rate, discount_percent, tax_amount, subtotal, total
            ) VALUES (?, ?, ?, ?, ?, 16.0, 0.0, ?, ?, ?)`,
            [
              item.id,
              invoiceId,
              item.productId,
              item.quantity,
              item.unitCost,
              item.itemTax,
              item.itemSubtotal,
              item.itemTotal,
            ]
          );
        }

        if (input.isCredit) {
          const payableId = crypto.randomUUID();
          const dueDate = input.dueDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
          await conn.execute(
            `INSERT INTO payables (
              id, branch_id, supplier_id, invoice_id, amount_total,
              amount_paid, due_date, status
            ) VALUES (?, ?, ?, ?, ?, 0.00, ?, 'PENDING')`,
            [payableId, effectiveBranchId, input.supplierId, invoiceId, totalInvoiceAmount, dueDate]
          );
        }

        finalStatus = 'INVOICED';
        await conn.execute(
          `UPDATE goods_receipts
           SET status = 'INVOICED', purchase_invoice_id = ?
           WHERE id = ?`,
          [invoiceId, receiptId]
        );
      }

      return {
        id: receiptId,
        receiptNumber,
        status: finalStatus,
        totalCost,
        itemsCount: input.items.length,
        invoiceId,
        invoiceNumber: input.invoiceNumber || undefined,
      };
    });
  }

  // ==========================================
  // CONVERSIÓN DE RECEPCIÓN A FACTURA DE PROVEEDOR (CXP)
  // ==========================================

  static async convertReceiptToInvoice(companyId: string, userId: string, input: ConvertReceiptToInvoiceInput) {
    return await withTransaction(async (conn) => {
      // 1. Obtener datos de la recepción
      const [receiptRows] = await conn.execute<any[]>(
        `SELECT * FROM goods_receipts WHERE id = ? AND company_id = ?`,
        [input.receiptId, companyId]
      );

      if (receiptRows.length === 0) {
        throw new Error('Recepción de mercancía no encontrada');
      }

      const receipt = receiptRows[0];
      if (receipt.status === 'INVOICED') {
        throw new Error('Esta recepción ya fue convertida a factura');
      }
      if (receipt.status === 'ANNULLED') {
        throw new Error('No se puede facturar una recepción anulada');
      }

      // 2. Obtener los ítems de la recepción
      const [items] = await conn.execute<any[]>(
        `SELECT gri.*, p.default_tax_rate_id
         FROM goods_receipt_items gri
         INNER JOIN products p ON gri.product_id = p.id
         WHERE gri.receipt_id = ?`,
        [input.receiptId]
      );

      if (items.length === 0) {
        throw new Error('La recepción no contiene ítems para facturar');
      }

      const invoiceId = crypto.randomUUID();
      let baseTaxableAmount = 0;
      let taxAmount = 0;

      const preparedInvoiceItems = items.map((item) => {
        const itemSubtotal = Number((item.quantity_received * item.unit_cost).toFixed(2));
        const itemTax = Number((itemSubtotal * 0.16).toFixed(2)); // Tasa general 16% por defecto
        const itemTotal = Number((itemSubtotal + itemTax).toFixed(2));

        baseTaxableAmount += itemSubtotal;
        taxAmount += itemTax;

        return {
          id: crypto.randomUUID(),
          invoiceId,
          productId: item.product_id,
          quantity: item.quantity_received,
          unitPrice: item.unit_cost,
          taxRate: 16.0,
          discountPercent: 0.0,
          taxAmount: itemTax,
          subtotal: itemSubtotal,
          total: itemTotal,
        };
      });

      const totalAmount = Number((baseTaxableAmount + taxAmount).toFixed(2));

      // 3. Insertar factura de compra (purchase_invoices)
      await conn.execute(
        `INSERT INTO purchase_invoices (
          id, branch_id, warehouse_id, supplier_id, user_id,
          invoice_number, control_number, invoice_date, currency, exchange_rate,
          base_exempt_amount, base_taxable_amount, tax_amount, igtf_amount,
          discount_amount, total_amount, is_credit, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, 0.00, ?, ?, 0.00, 0.00, ?, ?, ?)`,
        [
          invoiceId,
          receipt.branch_id,
          receipt.warehouse_id,
          receipt.supplier_id,
          userId,
          input.invoiceNumber,
          input.controlNumber || null,
          receipt.currency,
          receipt.exchange_rate,
          baseTaxableAmount,
          taxAmount,
          totalAmount,
          input.isCredit ? 1 : 0,
          input.isCredit ? 'PENDING' : 'PAID',
        ]
      );

      // 4. Insertar ítems de factura
      for (const item of preparedInvoiceItems) {
        await conn.execute(
          `INSERT INTO purchase_invoice_items (
            id, invoice_id, product_id, quantity, unit_price,
            tax_rate, discount_percent, tax_amount, subtotal, total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.invoiceId,
            item.productId,
            item.quantity,
            item.unitPrice,
            item.taxRate,
            item.discountPercent,
            item.taxAmount,
            item.subtotal,
            item.total,
          ]
        );
      }

      // 5. Si es a crédito, registrar automáticamente la cuenta por pagar (payables).
      // Si es de contado, registrar el pago en purchase_payments y descontar de Tesorería.
      if (input.isCredit) {
        const payableId = crypto.randomUUID();
        const dueDate = input.dueDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        await conn.execute(
          `INSERT INTO payables (
            id, branch_id, supplier_id, invoice_id, amount_total,
            amount_paid, due_date, status
          ) VALUES (?, ?, ?, ?, ?, 0.00, ?, 'PENDING')`,
          [payableId, receipt.branch_id, receipt.supplier_id, invoiceId, totalAmount, dueDate]
        );
      } else {
        const paymentId = crypto.randomUUID();
        const pMethod = input.paymentMethod || 'TRANSFER_VES';
        const pRate = Number(receipt.exchange_rate || 1);
        const amountUSD = receipt.currency === 'USD' ? totalAmount : Number((totalAmount / pRate).toFixed(2));
        const amountVES = receipt.currency === 'VES' ? totalAmount : Number((totalAmount * pRate).toFixed(2));
        const refNum = input.referenceNumber ? input.referenceNumber.trim() : `COMPRA-CONTADO-${input.invoiceNumber}`;

        await conn.execute(
          `INSERT INTO purchase_payments (
            id, invoice_id, payable_id, bank_account_id, method, amount_ves, amount_usd,
            exchange_rate, reference_number, notes
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
          [
            paymentId,
            invoiceId,
            input.bankAccountId || null,
            pMethod,
            amountVES,
            amountUSD,
            pRate,
            refNum,
            input.notes || `Pago de contado Factura de Compra ${input.invoiceNumber}`,
          ]
        );

        if (input.bankAccountId) {
          const [accRows]: any = await conn.execute(
            `SELECT id, currency, current_balance, description FROM bank_accounts WHERE id = ? FOR UPDATE`,
            [input.bankAccountId]
          );
          if (accRows && accRows.length > 0) {
            const acc = accRows[0];
            const withdrawalAmount = acc.currency === 'VES' ? amountVES : amountUSD;
            const newBal = Number((Number(acc.current_balance) - withdrawalAmount).toFixed(2));

            await conn.execute(
              `UPDATE bank_accounts SET current_balance = ?, updated_at = NOW() WHERE id = ?`,
              [newBal, acc.id]
            );

            await conn.execute(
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
                `Pago compra de contado Factura ${input.invoiceNumber} - ${receipt.supplier_name || 'Proveedor'}`,
              ]
            );
          }
        }
      }

      // 6. Actualizar recepción con estado INVOICED y enlace a la factura
      await conn.execute(
        `UPDATE goods_receipts
         SET status = 'INVOICED', purchase_invoice_id = ?
         WHERE id = ?`,
        [invoiceId, input.receiptId]
      );

      // 7. Motor de Contabilización Automática de Compras
      try {
        await AccountingAutoPostingService.postPurchaseInvoice(conn, invoiceId, userId);
      } catch (accErr: any) {
        console.error('[AutoPosting] Error contabilizando compra:', accErr.message);
      }

      return {
        invoiceId,
        invoiceNumber: input.invoiceNumber,
        totalAmount,
        isCredit: input.isCredit,
        status: input.isCredit ? 'PENDING' : 'PAID',
      };
    });
  }

  /**
   * Analiza variaciones de costos de productos recibidos en comparación con el costo registrado
   * y calcula los precios de venta sugeridos basados en la jerarquía de clasificación
   */
  static async checkCostVariations(companyId: string, items: Array<{ productId: string; unitCost: number }>) {
    if (!items || items.length === 0) return [];

    const productIds = Array.from(new Set(items.map((i) => i.productId)));
    const rows = await query<any>(
      `SELECT p.id, p.sku, p.name, p.cost_price as currentCost, p.base_price as currentPrice,
              p.department_id, p.group_id, p.subgroup_id,
              d.name as departmentName, g.name as groupName, sg.name as subgroupName,
              COALESCE(p.profit_margin, sg.profit_margin, g.profit_margin, d.profit_margin, 0) as hierarchyMargin,
              p.profit_margin as productMargin,
              sg.profit_margin as subgroupMargin,
              g.profit_margin as groupMargin,
              d.profit_margin as departmentMargin
       FROM products p
       LEFT JOIN departments d ON p.department_id = d.id
       LEFT JOIN \`groups\` g ON p.group_id = g.id
       LEFT JOIN subgroups sg ON p.subgroup_id = sg.id
       WHERE p.id IN (${productIds.map(() => '?').join(',')}) AND p.company_id = ?`,
      [...productIds, companyId]
    );

    const productMap = new Map<string, any>();
    for (const r of rows) {
      productMap.set(r.id, r);
    }

    const variations = [];
    for (const item of items) {
      const prod = productMap.get(item.productId);
      if (!prod) continue;

      const currentCost = Number(prod.currentCost || 0);
      const newCost = Number(item.unitCost || 0);
      const currentPrice = Number(prod.currentPrice || 0);
      const hierarchyMargin = Number(prod.hierarchyMargin || 0);

      // Variación de costo
      const costDifference = Number((newCost - currentCost).toFixed(4));
      const hasVariation = currentCost > 0 ? Math.abs(costDifference) > 0.001 : newCost > 0;
      const costPercentageChange = currentCost > 0 ? Number(((costDifference / currentCost) * 100).toFixed(2)) : 0;

      // Margen previo que tenía el producto respecto a su costo
      const previousMargin = currentCost > 0 && currentPrice > currentCost
        ? Number((((currentPrice - currentCost) / currentCost) * 100).toFixed(2))
        : 0;

      // Margen a aplicar: si la jerarquía tiene margen preestablecido (> 0) se usa, de lo contrario se usa el margen anterior
      const effectiveMarginToUse = hierarchyMargin > 0 ? hierarchyMargin : previousMargin;

      const suggestedPrice = effectiveMarginToUse > 0
        ? Number((newCost * (1 + effectiveMarginToUse / 100)).toFixed(2))
        : currentPrice;

      const projectedMarginIfKept = newCost > 0
        ? Number((((currentPrice - newCost) / newCost) * 100).toFixed(2))
        : 0;

      const hierarchyParts = [prod.departmentName, prod.groupName, prod.subgroupName].filter(Boolean);
      const hierarchyPath = hierarchyParts.length > 0 ? hierarchyParts.join(' > ') : 'General';

      variations.push({
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        hierarchy: hierarchyPath,
        hierarchyMargin,
        currentCost,
        newCost,
        costDifference,
        costPercentageChange,
        currentPrice,
        suggestedPrice,
        currentMargin: previousMargin,
        projectedMarginIfKept,
        hasVariation,
      });
    }

    return variations;
  }
}
