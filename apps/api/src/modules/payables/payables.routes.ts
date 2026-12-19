import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { createPayablePaymentSchema, createPurchaseInvoiceSchema } from '@ero/shared';
import { PayablesService } from './payables.service';
import { authenticate, AppEnv } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { query } from '../../db';
import { generatePayablePaymentReceiptPDF } from '../reports/reports-pdf';
import { ReportsService } from '../reports/reports.service';

export const payablesRouter = new Hono<AppEnv>();

// GET /api/payables - Listado de cuentas por pagar
payablesRouter.get('/', authenticate, authorize('payables', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || c.get('activeBranchId');
  const supplierId = c.req.query('supplierId');
  const status = c.req.query('status');
  const isVerifiedQuery = c.req.query('isVerified');
  const isVerified = isVerifiedQuery !== undefined ? isVerifiedQuery === 'true' || isVerifiedQuery === '1' : undefined;
  const data = await PayablesService.getPayables(user.companyId, branchId, supplierId, status, isVerified);
  return c.json({ success: true, data });
});

// GET /api/payables/:id/payments - Listar pagos / abonos de una cuenta por pagar
payablesRouter.get('/:id/payments', authenticate, authorize('payables', 'read'), async (c) => {
  const user = c.get('user');
  const payableId = c.req.param('id')!;
  try {
    const data = await PayablesService.getPaymentsByPayableId(user.companyId, payableId);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYABLE_PAYMENTS_FETCH_FAILED', message: error.message } }, 404);
  }
});

// PATCH /api/payables/:id/verify - Marcar cuenta por pagar como verificada para tesorería
payablesRouter.patch('/:id/verify', authenticate, authorize(['payables.update', 'payables.read']), async (c) => {
  const user = c.get('user');
  const payableId = c.req.param('id')!;
  try {
    const data = await PayablesService.verifyPayable(user.companyId, payableId, user.sub);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'VERIFICATION_FAILED', message: error.message } }, 400);
  }
});

// GET /api/payables/aging - Reporte de Antigüedad de Saldos CxP
payablesRouter.get('/aging', authenticate, authorize('payables', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || c.get('activeBranchId');
  const data = await PayablesService.getAgingReport(user.companyId, branchId);
  return c.json({ success: true, data });
});

// POST /api/payables/payments - Registrar pago a proveedor
payablesRouter.post('/payments', authenticate, authorize('payables', 'create'), zValidator('json', createPayablePaymentSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const data = await PayablesService.registerPayment(user.companyId, user.sub, body);
  return c.json({ success: true, data }, 201);
});

// POST /api/payables/payments/:id/annul - Anular / revertir pago de CxP (restaura saldo CxP y banco)
payablesRouter.post('/payments/:id/annul', authenticate, authorize(['payables.delete', 'treasury.delete', 'payables.update']), async (c) => {
  const user = c.get('user');
  const paymentId = c.req.param('id')!;
  try {
    const body = await c.req.json().catch(() => ({}));
    const data = await PayablesService.annulPayment(user.companyId, user.sub, paymentId, String(body.reason || ''));
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PAYMENT_ANNUL_FAILED', message: error.message } }, 400);
  }
});

// GET /api/payables/payments/:id/pdf - Descarga / Visualización de Comprobante de Pago a Proveedor
payablesRouter.get('/payments/:id/pdf', authenticate, authorize('payables', 'read'), async (c) => {
  const user = c.get('user');
  const paymentId = c.req.param('id')!;

  try {
    const payment = await PayablesService.getPaymentById(user.companyId, paymentId);
    if (!payment) {
      return c.json({ success: false, error: { code: 'PAYMENT_NOT_FOUND', message: 'Comprobante de pago no encontrado' } }, 404);
    }

    const [company, userName] = await Promise.all([
      ReportsService.getCompanyPdfInfo(user.companyId),
      ReportsService.getUserFullName(user.sub),
    ]);

    const pdfBuffer = await generatePayablePaymentReceiptPDF({
      company,
      payment,
      userName,
    });

    c.header('Content-Type', 'application/pdf');
    c.header('Content-Disposition', `inline; filename="recibo_pago_${payment.receiptNumber}.pdf"`);
    return c.body(new Uint8Array(pdfBuffer));
  } catch (error: any) {
    console.error('[Payment PDF Error]', error);
    return c.json({ success: false, error: { code: 'PAYMENT_PDF_FAILED', message: error.message } }, 500);
  }
});

// POST /api/payables/purchases - Registrar factura de compra (mercancía, servicios, mobiliario, equipos o gastos)
payablesRouter.post('/purchases', authenticate, authorize(['purchases.create', 'payables.create']), zValidator('json', createPurchaseInvoiceSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  try {
    const data = await PayablesService.createPurchaseInvoice(user.companyId, user.sub, body);
    return c.json({ success: true, data }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'CREATE_PURCHASE_INVOICE_FAILED', message: error.message } }, 400);
  }
});
