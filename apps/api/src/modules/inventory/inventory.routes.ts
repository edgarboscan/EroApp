import { Hono } from 'hono';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { zValidator } from '@hono/zod-validator';
import {
  departmentSchema,
  updateDepartmentSchema,
  groupSchema,
  updateGroupSchema,
  subgroupSchema,
  updateSubgroupSchema,
  productSchema,
  updateProductSchema,
  brandSchema,
  updateBrandSchema,
  unitOfMeasureSchema,
  updateUnitOfMeasureSchema,
  presentationSchema,
  updatePresentationSchema,
  productLocationSchema,
  warehouseLocationSchema,
  updateWarehouseLocationSchema,
  inventoryMovementSchema,
  createInventoryAdjustmentSchema,
  createInventoryTransferSchema,
  receiveInventoryTransferSchema,
  createTransferRequestSchema,
  importTransferFileSchema,
  sendTransferEmailSchema,
  kardexFilterSchema,
  productLotSchema,
  saveProductRecipeSchema,
  productAddonSchema,
  updateProductAddonSchema,
  assignProductAddonsSchema,
} from '@ero/shared';
import { InventoryService } from './inventory.service';
import { authenticate, AppEnv } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { query } from '../../db';
import {
  generateKardexReportPDF,
  generateInventoryAdjustmentPDF,
  generateInventoryTransferPDF,
  generateProductsReportPDF,
} from '../reports/reports-pdf';
import { ReportsService } from '../reports/reports.service';
import { inventoryCountRouter } from './inventoryCount.routes';

export const inventoryRouter = new Hono<AppEnv>();

// Módulo de conteo y auditoría física de productos por depósito
inventoryRouter.route('/counts', inventoryCountRouter);

// ==========================================
// Rutas de Jerarquía: Departamentos, Grupos, Subgrupos
// ==========================================

inventoryRouter.get('/hierarchy', authenticate, async (c) => {
  const user = c.get('user');
  const result = await InventoryService.getFullHierarchy(user.companyId);
  return c.json({ success: true, data: result });
});

inventoryRouter.get('/departments', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const result = await InventoryService.getDepartments(user.companyId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/departments', authenticate, authorize('inventory', 'create'), zValidator('json', departmentSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const result = await InventoryService.createDepartment({
    ...body,
    companyId: body.companyId || user.companyId,
  });
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/departments/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateDepartmentSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateDepartment(id!, body);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'DEPARTMENT_UPDATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.delete('/departments/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const id = c.req.param('id');
  try {
    const result = await InventoryService.deleteDepartment(id!);
    return c.json(result);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'DEPARTMENT_DELETE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.get('/groups', authenticate, authorize('inventory', 'read'), async (c) => {
  const departmentId = c.req.query('departmentId');
  const result = await InventoryService.getGroups(departmentId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/groups', authenticate, authorize('inventory', 'create'), zValidator('json', groupSchema), async (c) => {
  const body = c.req.valid('json');
  const result = await InventoryService.createGroup(body);
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/groups/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateGroupSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateGroup(id!, body);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'GROUP_UPDATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.delete('/groups/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const id = c.req.param('id');
  try {
    const result = await InventoryService.deleteGroup(id!);
    return c.json(result);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'GROUP_DELETE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.get('/subgroups', authenticate, authorize('inventory', 'read'), async (c) => {
  const groupId = c.req.query('groupId');
  const result = await InventoryService.getSubgroups(groupId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/subgroups', authenticate, authorize('inventory', 'create'), zValidator('json', subgroupSchema), async (c) => {
  const body = c.req.valid('json');
  const result = await InventoryService.createSubgroup(body);
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/subgroups/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateSubgroupSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateSubgroup(id!, body);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'SUBGROUP_UPDATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.delete('/subgroups/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const id = c.req.param('id');
  try {
    const result = await InventoryService.deleteSubgroup(id!);
    return c.json(result);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'SUBGROUP_DELETE_ERROR', message: error.message } }, 400);
  }
});

// ==========================================
// Rutas de Ubicación Física (Pasillo, Estante, Compartimiento)
// ==========================================

inventoryRouter.get('/warehouse-locations', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const warehouseId = c.req.query('warehouseId');
  const result = await InventoryService.getWarehouseLocations(user.companyId, warehouseId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/warehouse-locations', authenticate, authorize('inventory', 'create'), zValidator('json', warehouseLocationSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.createWarehouseLocation(user.companyId, body);
    return c.json({ success: true, data: result }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'LOCATION_CREATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.put('/warehouse-locations/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateWarehouseLocationSchema), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateWarehouseLocation(user.companyId, id, body);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'LOCATION_UPDATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.delete('/warehouse-locations/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const result = await InventoryService.deleteWarehouseLocation(user.companyId, id);
    return c.json(result);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'LOCATION_DELETE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.get('/products/:id/locations', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const productId = c.req.param('id');
  const result = await InventoryService.getProductLocations(productId!);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/products/:id/locations', authenticate, authorize('inventory', 'update'), zValidator('json', productLocationSchema), async (c) => {
  const body = c.req.valid('json');
  const result = await InventoryService.setProductLocation(body);
  return c.json({ success: true, data: result });
});

inventoryRouter.get('/locations/search', authenticate, authorize('inventory', 'read'), async (c) => {
  const warehouseId = c.req.query('warehouse_id');
  const aisle = c.req.query('aisle');
  const shelf = c.req.query('shelf');
  const compartment = c.req.query('compartment');
  const result = await InventoryService.searchLocations({ warehouseId, aisle, shelf, compartment });
  return c.json({ success: true, data: result });
});

// ==========================================
// Rutas de Catálogo de Productos y Kardex
// ==========================================

inventoryRouter.get('/products', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read', 'purchases.read', 'purchases.create']), async (c) => {
  const user = c.get('user');
  const departmentId = c.req.query('departmentId');
  const groupId = c.req.query('groupId');
  const subgroupId = c.req.query('subgroupId');
  const search = c.req.query('search');
  const cashRegisterId = c.req.query('cashRegisterId');
  const branchId = c.req.query('branchId') || c.req.header('X-Branch-Id') || c.get('activeBranchId') || user.branchId;
  const warehouseScope = c.req.query('warehouseScope') || c.req.query('mode'); // 'pos' | 'sales' | 'transfer' | 'default'
  let warehouseId = c.req.query('warehouseId');

  // Si no se especifica depósito: en POS buscar en almacén de ventas, en cualquier otra búsqueda en el almacén predefinido
  if (!warehouseId) {
    if (warehouseScope === 'pos' || warehouseScope === 'sales') {
      const salesWh = await InventoryService.getSalesWarehouse(user.companyId, branchId);
      warehouseId = salesWh?.id || c.get('activeWarehouseId');
    } else {
      const defaultWh = await InventoryService.getDefaultWarehouse(user.companyId, branchId);
      warehouseId = defaultWh?.id || c.get('activeWarehouseId');
    }
  }

  const result = await InventoryService.getProducts(user.companyId, { departmentId, groupId, subgroupId, search, warehouseId, cashRegisterId });
  return c.json({ success: true, data: result });
});

inventoryRouter.get('/products/pdf', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const departmentId = c.req.query('departmentId');
  const groupId = c.req.query('groupId');
  const subgroupId = c.req.query('subgroupId');
  const search = c.req.query('search');
  const branchId = c.req.query('branchId') || c.req.header('X-Branch-Id') || c.get('activeBranchId') || user.branchId;
  const warehouseScope = c.req.query('warehouseScope') || c.req.query('mode');
  let warehouseId = c.req.query('warehouseId');

  if (!warehouseId) {
    if (warehouseScope === 'pos' || warehouseScope === 'sales') {
      const salesWh = await InventoryService.getSalesWarehouse(user.companyId, branchId);
      warehouseId = salesWh?.id || c.get('activeWarehouseId');
    } else {
      const defaultWh = await InventoryService.getDefaultWarehouse(user.companyId, branchId);
      warehouseId = defaultWh?.id || c.get('activeWarehouseId');
    }
  }

  try {
    const [products, company, userName] = await Promise.all([
      InventoryService.getProducts(user.companyId, { departmentId, groupId, subgroupId, search, warehouseId }),
      ReportsService.getCompanyPdfInfo(user.companyId),
      ReportsService.getUserFullName(user.sub),
    ]);

    const pdfBuffer = await generateProductsReportPDF({
      company,
      products,
      userName,
      options: {
        filterSummary: search ? `Búsqueda: "${search}"` : undefined,
      },
    });

    c.header('Content-Type', 'application/pdf');
    c.header('Content-Disposition', 'inline; filename="catalogo_productos.pdf"');
    return c.body(new Uint8Array(pdfBuffer));
  } catch (error: any) {
    console.error('[Products PDF Error]', error);
    return c.json({ success: false, error: { code: 'PRODUCTS_PDF_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.get('/products/:id', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const result = await InventoryService.getProductById(user.companyId, id);
  if (!result) {
    return c.json({ success: false, error: { code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado' } }, 404);
  }
  return c.json({ success: true, data: result });
});

// GET /api/inventory/products/:id/stock-by-warehouse - Existencias desglosadas por depósito
inventoryRouter.get('/products/:id/stock-by-warehouse', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const productId = c.req.param('id')!;
  try {
    const data = await InventoryService.getProductStockByWarehouse(user.companyId, productId);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_STOCK_FETCH_ERROR', message: error.message } }, 400);
  }
});

// GET /api/inventory/products/:id/lots - Lotes y vencimientos de un producto
inventoryRouter.get('/products/:id/lots', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const productId = c.req.param('id')!;
  const warehouseId = c.req.query('warehouseId') || undefined;
  try {
    const data = await InventoryService.getProductLots(user.companyId, productId, warehouseId);
    return c.json({ success: true, data });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_LOTS_FETCH_ERROR', message: error.message } }, 400);
  }
});

// POST /api/inventory/products/:id/lots - Registrar o ajustar lote de producto
inventoryRouter.post('/products/:id/lots', authenticate, authorize('inventory', 'update'), zValidator('json', productLotSchema, (result, c) => {
  if (!result.success) {
    const errorMsg = result.error.errors.map(e => `${e.path.join('.') || 'campo'}: ${e.message}`).join(' | ');
    return c.json({ success: false, error: { code: 'VALIDATION_ERROR', message: errorMsg, details: result.error.errors } }, 400);
  }
}), async (c) => {
  const user = c.get('user');
  const productId = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const data = await InventoryService.createOrAdjustProductLot(user.companyId, user.sub, {
      ...body,
      productId,
    });
    return c.json({ success: true, data }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_LOT_CREATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.post('/products', authenticate, authorize('inventory', 'create'), zValidator('json', productSchema, (result, c) => {
  if (!result.success) {
    const errorMsg = result.error.errors.map(e => `${e.path.join('.') || 'campo'}: ${e.message}`).join(' | ');
    return c.json({ success: false, error: { code: 'VALIDATION_ERROR', message: errorMsg, details: result.error.errors } }, 400);
  }
}), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.createProduct({
      ...body,
      companyId: user.companyId,
    });
    return c.json({ success: true, data: result }, 201);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_CREATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.put('/products/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateProductSchema, (result, c) => {
  if (!result.success) {
    const errorMsg = result.error.errors.map(e => `${e.path.join('.') || 'campo'}: ${e.message}`).join(' | ');
    return c.json({ success: false, error: { code: 'VALIDATION_ERROR', message: errorMsg, details: result.error.errors } }, 400);
  }
}), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateProduct(user.companyId, id, body);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_UPDATE_ERROR', message: error.message } }, 400);
  }
});

inventoryRouter.delete('/products/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const result = await InventoryService.deleteProduct(user.companyId, id);
    return c.json(result);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_DELETE_ERROR', message: error.message } }, 400);
  }
});

// ==========================================
// Rutas de Marcas de Productos
// ==========================================
inventoryRouter.get('/brands', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const result = await InventoryService.getBrands(user.companyId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/brands', authenticate, authorize('inventory', 'create'), zValidator('json', brandSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const result = await InventoryService.createBrand({ ...body, companyId: user.companyId });
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/brands/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateBrandSchema), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateBrand(user.companyId, id, body);
    return c.json({ success: true, data: result });
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'BRAND_UPDATE_ERROR', message: err.message } }, 400);
  }
});

inventoryRouter.delete('/brands/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const result = await InventoryService.deleteBrand(user.companyId, id);
    return c.json(result);
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'BRAND_DELETE_ERROR', message: err.message } }, 400);
  }
});

// ==========================================
// Rutas de Unidades de Medida
// ==========================================
inventoryRouter.get('/units', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const result = await InventoryService.getUnitsOfMeasure(user.companyId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/units', authenticate, authorize('inventory', 'create'), zValidator('json', unitOfMeasureSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const result = await InventoryService.createUnitOfMeasure({ ...body, companyId: user.companyId });
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/units/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updateUnitOfMeasureSchema), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updateUnitOfMeasure(user.companyId, id, body);
    return c.json({ success: true, data: result });
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'UNIT_UPDATE_ERROR', message: err.message } }, 400);
  }
});

inventoryRouter.delete('/units/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const result = await InventoryService.deleteUnitOfMeasure(user.companyId, id);
    return c.json(result);
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'UNIT_DELETE_ERROR', message: err.message } }, 400);
  }
});

// ==========================================
// Rutas de Catálogo de Presentaciones
// ==========================================
inventoryRouter.get('/presentations', authenticate, authorize(['inventory.read', 'pos.read', 'sales.read']), async (c) => {
  const user = c.get('user');
  const result = await InventoryService.getPresentations(user.companyId);
  return c.json({ success: true, data: result });
});

inventoryRouter.post('/presentations', authenticate, authorize('inventory', 'create'), zValidator('json', presentationSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const result = await InventoryService.createPresentation({ ...body, companyId: user.companyId });
  return c.json({ success: true, data: result }, 201);
});

inventoryRouter.put('/presentations/:id', authenticate, authorize('inventory', 'update'), zValidator('json', updatePresentationSchema), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  const body = c.req.valid('json');
  try {
    const result = await InventoryService.updatePresentation(user.companyId, id, body);
    return c.json({ success: true, data: result });
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'PRESENTATION_UPDATE_ERROR', message: err.message } }, 400);
  }
});

inventoryRouter.delete('/presentations/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const result = await InventoryService.deletePresentation(user.companyId, id);
    return c.json(result);
  } catch (err: any) {
    return c.json({ success: false, error: { code: 'PRESENTATION_DELETE_ERROR', message: err.message } }, 400);
  }
});

inventoryRouter.post('/movements', authenticate, authorize('inventory', 'adjust'), zValidator('json', inventoryMovementSchema), async (c) => {
  const user = c.get('user');
  const body = c.req.valid('json');
  const result = await InventoryService.recordMovement(body, user.sub);
  return c.json({ success: true, data: result }, 201);
});

// ==========================================
// Kardex Valorizado Detallado
// ==========================================
inventoryRouter.get('/kardex', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || user.branchId;
  const warehouseId = c.req.query('warehouseId');
  const productId = c.req.query('productId');
  const departmentId = c.req.query('departmentId');
  const groupId = c.req.query('groupId');
  const subgroupId = c.req.query('subgroupId');
  const movementType = c.req.query('movementType') as any;
  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');
  const model = (c.req.query('model') || 'physical') as 'physical' | 'valued';
  const currency = (c.req.query('currency') || 'BOTH') as 'VES' | 'USD' | 'BOTH';
  const format = c.req.query('format');

  try {
    const result = await InventoryService.getKardex(user.companyId, {
      branchId,
      warehouseId,
      productId,
      departmentId,
      groupId,
      subgroupId,
      movementType,
      startDate,
      endDate,
      model,
      currency,
    });

    if (format === 'pdf') {
      const [company, userName] = await Promise.all([
        ReportsService.getCompanyPdfInfo(user.companyId),
        ReportsService.getUserFullName(user.sub),
      ]);

      const movementList = result.movements || [];
      const pdfBuffer = await generateKardexReportPDF({
        company,
        filter: {
          startDate,
          endDate,
          warehouseName: warehouseId ? movementList[0]?.warehouseName : undefined,
          branchName: branchId ? movementList[0]?.branchName : undefined,
          productName: productId ? movementList[0]?.productName : undefined,
          departmentName: departmentId ? movementList[0]?.departmentName : undefined,
          groupName: groupId ? movementList[0]?.groupName : undefined,
          subgroupName: subgroupId ? movementList[0]?.subgroupName : undefined,
          movementType,
          model,
          currency,
          bcvRate: result.summary?.bcvRate,
        },
        movements: movementList.map((m: any) => ({
          date: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
          productSku: m.sku || 'N/A',
          productName: m.productName,
          warehouseName: m.warehouseName,
          departmentName: m.departmentName,
          groupName: m.groupName,
          subgroupName: m.subgroupName,
          movementType: m.movementType,
          quantity: Number(m.quantity || 0),
          unitOfMeasure: m.unitOfMeasure,
          unitCost: Number(m.unitCost || 0),
          totalCost: Number(m.totalCost || 0),
          unitCostUSD: Number(m.unitCostUSD || 0),
          totalCostUSD: Number(m.totalCostUSD || 0),
          unitCostVES: Number(m.unitCostVES || 0),
          totalCostVES: Number(m.totalCostVES || 0),
          unitPrice: Number(m.unitPrice || 0),
          totalPrice: Number(m.totalPrice || 0),
          unitPriceUSD: Number(m.unitPriceUSD || 0),
          totalPriceUSD: Number(m.totalPriceUSD || 0),
          unitPriceVES: Number(m.unitPriceVES || 0),
          totalPriceVES: Number(m.totalPriceVES || 0),
          previousStock: Number(m.previousStock || 0),
          newStock: Number(m.newStock || 0),
          stockValueUSD: Number(m.stockValueUSD || 0),
          stockValueVES: Number(m.stockValueVES || 0),
          referenceDocument: m.referenceDocument || undefined,
          reason: m.reason || undefined,
          userName: m.userName || undefined,
        })),
        userName,
      });

      c.header('Content-Type', 'application/pdf');
      c.header('Content-Disposition', `inline; filename="kardex_${model}_${new Date().toISOString().slice(0, 10)}.pdf"`);
      return c.body(new Uint8Array(pdfBuffer));
    }

    return c.json({ success: true, data: result });
  } catch (error: any) {
    console.error('[Kardex PDF Error]', error);
    return c.json({ success: false, error: { code: 'KARDEX_FETCH_FAILED', message: error.message } }, 500);
  }
});

// ==========================================
// Alertas de Stock Crítico y Reorden
// ==========================================
inventoryRouter.get('/stock-alerts', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || user.branchId;
  const warehouseId = c.req.query('warehouseId');

  try {
    const alerts = await InventoryService.getStockAlerts(user.companyId, branchId, warehouseId);
    return c.json({ success: true, data: alerts });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'STOCK_ALERTS_FETCH_FAILED', message: error.message } }, 500);
  }
});

// ==========================================
// Ajustes de Inventario (Merma / Sobrante / Conteo)
// ==========================================
inventoryRouter.get('/adjustments', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || user.branchId;
  const warehouseId = c.req.query('warehouseId');

  try {
    const list = await InventoryService.getAdjustmentsHistory(user.companyId, branchId, warehouseId);
    return c.json({ success: true, data: list });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ADJUSTMENTS_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.post(
  '/adjustments',
  authenticate,
  authorize('inventory', 'adjust'),
  zValidator('json', createInventoryAdjustmentSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.createAdjustment(user.companyId, user.sub, body);
      return c.json({ success: true, data: result }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'ADJUSTMENT_CREATION_FAILED', message: error.message } }, 400);
    }
  }
);

// ==========================================
// Traslados entre Depósitos y Sucursales
// ==========================================
inventoryRouter.get('/transfers', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const branchId = c.req.query('branchId') || user.branchId;
  const status = c.req.query('status');
  const direction = (c.req.query('direction') as 'OUTGOING' | 'INCOMING' | 'ALL') || 'ALL';

  try {
    const list = await InventoryService.getTransfers(user.companyId, branchId, status, direction);
    return c.json({ success: true, data: list });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'TRANSFERS_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.get('/transfer-requests', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const status = c.req.query('status');
  const requestType = c.req.query('requestType');

  try {
    const list = await InventoryService.getTransferRequests(user.companyId, { status, requestType });
    return c.json({ success: true, data: list });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'TRANSFER_REQUESTS_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.post(
  '/transfer-requests',
  authenticate,
  authorize('inventory', 'read'),
  zValidator('json', createTransferRequestSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.createTransferRequest(user.companyId, user.sub, body);
      return c.json({ success: true, data: result }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'TRANSFER_REQUEST_CREATION_FAILED', message: error.message } }, 400);
    }
  }
);

inventoryRouter.post('/transfer-requests/:id/cancel', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const requestId = c.req.param('id')!;

  try {
    const result = await InventoryService.cancelTransferRequest(user.companyId, requestId);
    return c.json({ success: true, data: result });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'TRANSFER_REQUEST_CANCEL_FAILED', message: error.message } }, 400);
  }
});

inventoryRouter.get('/transfers/:id', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const transferId = c.req.param('id')!;

  try {
    const transfer = await InventoryService.getTransferById(user.companyId, transferId);
    if (!transfer) {
      return c.json({ success: false, error: { code: 'TRANSFER_NOT_FOUND', message: 'Traslado no encontrado' } }, 404);
    }
    return c.json({ success: true, data: transfer });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'TRANSFER_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.post(
  '/transfers',
  authenticate,
  authorize('inventory', 'transfer'),
  zValidator('json', createInventoryTransferSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.createTransfer(user.companyId, user.sub, body);
      return c.json({ success: true, data: result }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'TRANSFER_CREATION_FAILED', message: error.message } }, 400);
    }
  }
);

inventoryRouter.post(
  '/transfers/receive',
  authenticate,
  authorize('inventory', 'transfer'),
  zValidator('json', receiveInventoryTransferSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.receiveTransfer(user.companyId, user.sub, body);
      return c.json({ success: true, data: result });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'TRANSFER_RECEIVE_FAILED', message: error.message } }, 400);
    }
  }
);

// GET /api/inventory/transfers/:id/export-package - Genera y descarga el archivo oficial de intercambio (.ero / .json)
inventoryRouter.get('/transfers/:id/export-package', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const transferId = c.req.param('id')!;

  try {
    const pkg = await InventoryService.exportTransferPackage(user.companyId, transferId);
    c.header('Content-Type', 'application/json');
    c.header('Content-Disposition', `attachment; filename="transferencia_${pkg.transferNumber}.ero"`);
    return c.json(pkg);
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'TRANSFER_EXPORT_FAILED', message: error.message } }, 400);
  }
});

// POST /api/inventory/transfers/import-package - Carga automática de transferencia recibida desde archivo
inventoryRouter.post(
  '/transfers/import-package',
  authenticate,
  authorize('inventory', 'transfer'),
  zValidator('json', importTransferFileSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.importTransferPackage(
        user.companyId,
        user.sub,
        body.transferPackage,
        body.targetDestinationWarehouseId || undefined
      );
      return c.json({ success: true, data: result, message: 'Transferencia importada con éxito' });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'TRANSFER_IMPORT_FAILED', message: error.message } }, 400);
    }
  }
);

// POST /api/inventory/transfers/:id/send-email - Envía por correo el paquete y notificación de la transferencia
inventoryRouter.post(
  '/transfers/:id/send-email',
  authenticate,
  authorize('inventory', 'transfer'),
  zValidator('json', sendTransferEmailSchema),
  async (c) => {
    const user = c.get('user');
    const transferId = c.req.param('id')!;
    const body = c.req.valid('json');

    try {
      const result = await InventoryService.sendTransferEmail(
        user.companyId,
        transferId,
        body.recipientEmail,
        body.notes || undefined
      );
      return c.json({ success: true, data: result, message: 'Correo enviado con éxito' });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'TRANSFER_EMAIL_FAILED', message: error.message } }, 400);
    }
  }
);

// GET /api/inventory/adjustments/:id/pdf - Descarga / Visualización de Comprobante de Ajuste de Inventario
inventoryRouter.get('/adjustments/:id/pdf', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const adjustmentId = c.req.param('id')!;

  try {
    const adjustment = await InventoryService.getAdjustmentById(user.companyId, adjustmentId);
    if (!adjustment) {
      return c.json({ success: false, error: { code: 'ADJUSTMENT_NOT_FOUND', message: 'Ajuste de inventario no encontrado' } }, 404);
    }

    const [company, userName] = await Promise.all([
      ReportsService.getCompanyPdfInfo(user.companyId),
      ReportsService.getUserFullName(user.sub),
    ]);

    const pdfBuffer = await generateInventoryAdjustmentPDF({
      company,
      adjustment,
      userName,
    });

    c.header('Content-Type', 'application/pdf');
    c.header('Content-Disposition', `inline; filename="ajuste_inventario_${adjustment.adjustmentNumber}.pdf"`);
    return c.body(new Uint8Array(pdfBuffer));
  } catch (error: any) {
    console.error('[Adjustment PDF Error]', error);
    return c.json({ success: false, error: { code: 'ADJUSTMENT_PDF_FAILED', message: error.message } }, 500);
  }
});

// GET /api/inventory/transfers/:id/pdf - Descarga / Visualización de Guía de Traslado de Mercancía
inventoryRouter.get('/transfers/:id/pdf', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const transferId = c.req.param('id')!;

  try {
    const transfer = await InventoryService.getTransferById(user.companyId, transferId);
    if (!transfer) {
      return c.json({ success: false, error: { code: 'TRANSFER_NOT_FOUND', message: 'Traslado no encontrado' } }, 404);
    }

    const [company, userName] = await Promise.all([
      ReportsService.getCompanyPdfInfo(user.companyId),
      ReportsService.getUserFullName(user.sub),
    ]);

    const pdfBuffer = await generateInventoryTransferPDF({
      company,
      transfer,
      userName,
    });

    c.header('Content-Type', 'application/pdf');
    c.header('Content-Disposition', `inline; filename="guia_traslado_${transfer.transferNumber}.pdf"`);
    return c.body(new Uint8Array(pdfBuffer));
  } catch (error: any) {
    console.error('[Transfer PDF Error]', error);
    return c.json({ success: false, error: { code: 'TRANSFER_PDF_FAILED', message: error.message } }, 500);
  }
});

const execAsync = promisify(exec);

// POST /api/inventory/print-raw - Envío de comandos crudos (ZPL / TSPL / ESC-POS) directo a impresora
inventoryRouter.post('/print-raw', authenticate, authorize('inventory', 'read'), async (c) => {
  try {
    const body = await c.req.json();
    const { data, host, port = 9100, printerName } = body;

    if (!data || typeof data !== 'string') {
      return c.json({ success: false, error: { code: 'INVALID_DATA', message: 'No se suministraron los comandos a imprimir.' } }, 400);
    }

    // 1. Envío por Red (Socket TCP RAW puerto 9100 u otro)
    if (host && host.trim()) {
      const cleanHost = host.trim();
      const targetPort = Number(port) || 9100;

      await new Promise<void>((resolve, reject) => {
        const socket = new net.Socket();
        socket.setTimeout(4000);

        socket.connect(targetPort, cleanHost, () => {
          socket.write(data, 'utf-8', () => {
            socket.end();
            resolve();
          });
        });

        socket.on('error', (err) => {
          socket.destroy();
          reject(new Error(`Error de red al conectar a ${cleanHost}:${targetPort} - ${err.message}`));
        });

        socket.on('timeout', () => {
          socket.destroy();
          reject(new Error(`Tiempo de espera agotado al conectar a la impresora ${cleanHost}:${targetPort}`));
        });
      });

      return c.json({
        success: true,
        message: `Comandos enviados exitosamente a la impresora en red ${cleanHost}:${targetPort}`,
      });
    }

    // 2. Envío a Impresora de Windows local (por spool o comando)
    if (printerName && printerName.trim()) {
      const cleanPrinter = printerName.trim().replace(/["';`$]/g, '');
      const tempFile = path.join(os.tmpdir(), `ero_raw_${Date.now()}_${Math.random().toString(36).substring(7)}.raw`);
      await fs.promises.writeFile(tempFile, data, 'utf-8');

      try {
        if (os.platform() === 'win32') {
          // Usar cmd copy /b a la impresora compartida o PowerShell Out-Printer
          const psCommand = `powershell -NoProfile -Command "Get-Content -Path '${tempFile}' -Raw | Out-Printer -Name '${cleanPrinter}'"`;
          await execAsync(psCommand, { timeout: 6000 });
        } else {
          await execAsync(`lpr -P "${cleanPrinter}" "${tempFile}"`, { timeout: 6000 });
        }
      } finally {
        try {
          await fs.promises.unlink(tempFile);
        } catch {}
      }

      return c.json({
        success: true,
        message: `Comandos enviados a la impresora local "${cleanPrinter}"`,
      });
    }

    return c.json({
      success: false,
      error: { code: 'TARGET_REQUIRED', message: 'Especifique la dirección IP de la impresora o el nombre de la impresora local.' },
    }, 400);
  } catch (error: any) {
    console.error('[Print RAW Error]', error);
    return c.json({
      success: false,
      error: { code: 'PRINT_RAW_FAILED', message: error?.message || 'Fallo al transmitir los comandos a la impresora.' },
    }, 500);
  }
});

// ==========================================
// Productos Compuestos (Recetas) & Adicionales
// ==========================================
inventoryRouter.get('/products/:id/recipe', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const productId = c.req.param('id')!;
  try {
    const items = await InventoryService.getProductRecipe(user.companyId, productId);
    return c.json({ success: true, data: items });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'RECIPE_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.put(
  '/products/:id/recipe',
  authenticate,
  authorize('inventory', 'update'),
  zValidator('json', saveProductRecipeSchema),
  async (c) => {
    const user = c.get('user');
    const productId = c.req.param('id')!;
    const body = c.req.valid('json');
    try {
      const items = await InventoryService.saveProductRecipe(user.companyId, productId, body);
      return c.json({ success: true, data: items });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'RECIPE_SAVE_FAILED', message: error.message } }, 400);
    }
  }
);

inventoryRouter.get('/addons', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const activeOnly = c.req.query('activeOnly') === 'true';
  try {
    const addons = await InventoryService.getAddons(user.companyId, activeOnly);
    return c.json({ success: true, data: addons });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ADDONS_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.post(
  '/addons',
  authenticate,
  authorize('inventory', 'create'),
  zValidator('json', productAddonSchema),
  async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    try {
      const addon = await InventoryService.createAddon(user.companyId, body);
      return c.json({ success: true, data: addon }, 201);
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'ADDON_CREATE_FAILED', message: error.message } }, 400);
    }
  }
);

inventoryRouter.put(
  '/addons/:id',
  authenticate,
  authorize('inventory', 'update'),
  zValidator('json', updateProductAddonSchema),
  async (c) => {
    const user = c.get('user');
    const id = c.req.param('id')!;
    const body = c.req.valid('json');
    try {
      const addon = await InventoryService.updateAddon(user.companyId, id, body);
      return c.json({ success: true, data: addon });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'ADDON_UPDATE_FAILED', message: error.message } }, 400);
    }
  }
);

inventoryRouter.delete('/addons/:id', authenticate, authorize('inventory', 'delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id')!;
  try {
    const res = await InventoryService.deleteAddon(user.companyId, id);
    return c.json({ success: true, data: res });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'ADDON_DELETE_FAILED', message: error.message } }, 400);
  }
});

inventoryRouter.get('/products/:id/addons', authenticate, authorize('inventory', 'read'), async (c) => {
  const user = c.get('user');
  const productId = c.req.param('id')!;
  try {
    const addons = await InventoryService.getProductAddons(user.companyId, productId);
    return c.json({ success: true, data: addons });
  } catch (error: any) {
    return c.json({ success: false, error: { code: 'PRODUCT_ADDONS_FETCH_FAILED', message: error.message } }, 500);
  }
});

inventoryRouter.put(
  '/products/:id/addons',
  authenticate,
  authorize('inventory', 'update'),
  zValidator('json', assignProductAddonsSchema),
  async (c) => {
    const user = c.get('user');
    const productId = c.req.param('id')!;
    const body = c.req.valid('json');
    try {
      const addons = await InventoryService.assignProductAddons(user.companyId, productId, body);
      return c.json({ success: true, data: addons });
    } catch (error: any) {
      return c.json({ success: false, error: { code: 'PRODUCT_ADDONS_SAVE_FAILED', message: error.message } }, 400);
    }
  }
);

