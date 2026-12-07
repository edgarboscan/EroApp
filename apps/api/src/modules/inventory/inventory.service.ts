import { query, withTransaction } from '../../db';
import {
  DepartmentInput,
  UpdateDepartmentInput,
  GroupInput,
  UpdateGroupInput,
  SubgroupInput,
  UpdateSubgroupInput,
  ProductInput,
  UpdateProductInput,
  ProductLocationInput,
  WarehouseLocationInput,
  UpdateWarehouseLocationInput,
  BrandInput,
  UpdateBrandInput,
  UnitOfMeasureInput,
  UpdateUnitOfMeasureInput,
  PresentationInput,
  UpdatePresentationInput,
  ProductSkuInput,
  ProductPresentationInput,
  ProductLotInput,
  InventoryMovementInput,
  CreateInventoryAdjustmentInput,
  CreateInventoryTransferInput,
  ReceiveInventoryTransferInput,
  CreateTransferRequestInput,
  KardexFilterInput,
  SaveProductRecipeInput,
  ProductAddonInput,
  UpdateProductAddonInput,
  AssignProductAddonsInput,
  convertUnitQuantity,
  calculateWeightedAverageCost,
  determineStockStatus,
  calculateSuggestedReorderQuantity,
} from '@ero/shared';
import crypto from 'crypto';
import { ConfigService } from '../config/config.service';

export class InventoryService {
  // ==========================================
  // JERARQUÍA: DEPARTAMENTOS, GRUPOS, SUBGRUPOS
  // ==========================================

  static async getDepartments(companyId: string) {
    return await query<any>(
      `SELECT d.id, d.code, d.name, d.description, d.profit_margin as profitMargin, d.is_active as isActive,
              (SELECT COUNT(g.id) FROM \`groups\` g WHERE g.department_id = d.id) AS groupsCount,
              (SELECT COUNT(p.id) FROM products p WHERE p.department_id = d.id AND p.is_active = 1) AS productsCount
       FROM departments d
       WHERE d.company_id = ?
       ORDER BY d.name ASC`,
      [companyId]
    );
  }

  static async createDepartment(input: DepartmentInput) {
    const id = input.id || crypto.randomUUID();
    const margin = input.profitMargin !== undefined ? input.profitMargin : null;
    await query(
      `INSERT INTO departments (id, company_id, code, name, description, profit_margin, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.companyId, input.code.trim().toUpperCase(), input.name.trim(), input.description || null, margin, input.isActive ? 1 : 0]
    );
    return { id, ...input };
  }

  static async updateDepartment(id: string, input: UpdateDepartmentInput) {
    const rows = await query<any>(`SELECT * FROM departments WHERE id = ?`, [id]);
    if (rows.length === 0) throw new Error('Departamento no encontrado');
    const cur = rows[0];
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : cur.code;
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const profitMargin = input.profitMargin !== undefined ? input.profitMargin : cur.profit_margin;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE departments SET code = ?, name = ?, description = ?, profit_margin = ?, is_active = ? WHERE id = ?`,
      [code, name, description, profitMargin, isActive, id]
    );
    return { id, code, name, description, profitMargin, isActive: Boolean(isActive) };
  }

  static async deleteDepartment(id: string) {
    const [groups] = await query<any>(`SELECT COUNT(*) as cnt FROM \`groups\` WHERE department_id = ?`, [id]);
    const [products] = await query<any>(`SELECT COUNT(*) as cnt FROM products WHERE department_id = ?`, [id]);
    const hasChildren = (groups?.cnt || 0) > 0 || (products?.cnt || 0) > 0;

    if (hasChildren) {
      await query(`UPDATE departments SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'El departamento posee grupos o productos asociados. Ha sido desactivado lógicamente.',
      };
    } else {
      await query(`DELETE FROM departments WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Departamento eliminado permanentemente.',
      };
    }
  }

  static async getGroups(departmentId?: string) {
    return await query<any>(
      `SELECT g.id, g.department_id as departmentId, g.code, g.name, g.description, g.profit_margin as profitMargin, g.is_active as isActive,
              d.name as departmentName, d.code as departmentCode, d.profit_margin as departmentMargin,
              COALESCE(g.profit_margin, d.profit_margin) as effectiveMargin,
              (SELECT COUNT(sg.id) FROM subgroups sg WHERE sg.group_id = g.id) AS subgroupsCount,
              (SELECT COUNT(p.id) FROM products p WHERE p.group_id = g.id AND p.is_active = 1) AS productsCount
       FROM \`groups\` g
       INNER JOIN departments d ON g.department_id = d.id
       WHERE (? IS NULL OR g.department_id = ?)
       ORDER BY g.name ASC`,
      [departmentId || null, departmentId || null]
    );
  }

  static async createGroup(input: GroupInput) {
    const id = input.id || crypto.randomUUID();
    const margin = input.profitMargin !== undefined ? input.profitMargin : null;
    await query(
      `INSERT INTO \`groups\` (id, department_id, code, name, description, profit_margin, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.departmentId, input.code.trim().toUpperCase(), input.name.trim(), input.description || null, margin, input.isActive ? 1 : 0]
    );
    return { id, ...input };
  }

  static async updateGroup(id: string, input: UpdateGroupInput) {
    const rows = await query<any>(`SELECT * FROM \`groups\` WHERE id = ?`, [id]);
    if (rows.length === 0) throw new Error('Grupo no encontrado');
    const cur = rows[0];
    const departmentId = input.departmentId !== undefined ? input.departmentId : cur.department_id;
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : cur.code;
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const profitMargin = input.profitMargin !== undefined ? input.profitMargin : cur.profit_margin;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE \`groups\` SET department_id = ?, code = ?, name = ?, description = ?, profit_margin = ?, is_active = ? WHERE id = ?`,
      [departmentId, code, name, description, profitMargin, isActive, id]
    );
    return { id, departmentId, code, name, description, profitMargin, isActive: Boolean(isActive) };
  }

  static async deleteGroup(id: string) {
    const [subgroups] = await query<any>(`SELECT COUNT(*) as cnt FROM subgroups WHERE group_id = ?`, [id]);
    const [products] = await query<any>(`SELECT COUNT(*) as cnt FROM products WHERE group_id = ?`, [id]);
    const hasChildren = (subgroups?.cnt || 0) > 0 || (products?.cnt || 0) > 0;

    if (hasChildren) {
      await query(`UPDATE \`groups\` SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'El grupo posee subgrupos o productos asociados. Ha sido desactivado lógicamente.',
      };
    } else {
      await query(`DELETE FROM \`groups\` WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Grupo eliminado permanentemente.',
      };
    }
  }

  static async getSubgroups(groupId?: string) {
    return await query<any>(
      `SELECT sg.id, sg.group_id as groupId, sg.code, sg.name, sg.description, sg.profit_margin as profitMargin, sg.is_active as isActive,
              g.name as groupName, g.code as groupCode, g.profit_margin as groupMargin,
              d.id as departmentId, d.name as departmentName, d.code as departmentCode, d.profit_margin as departmentMargin,
              COALESCE(sg.profit_margin, g.profit_margin, d.profit_margin) as effectiveMargin,
              (SELECT COUNT(p.id) FROM products p WHERE p.subgroup_id = sg.id AND p.is_active = 1) AS productsCount
       FROM subgroups sg
       INNER JOIN \`groups\` g ON sg.group_id = g.id
       INNER JOIN departments d ON g.department_id = d.id
       WHERE (? IS NULL OR sg.group_id = ?)
       ORDER BY sg.name ASC`,
      [groupId || null, groupId || null]
    );
  }

  static async getFullHierarchy(companyId: string) {
    const [departments, groups, subgroups] = await Promise.all([
      this.getDepartments(companyId),
      this.getGroups(),
      this.getSubgroups(),
    ]);
    return { departments, groups, subgroups };
  }

  static async createSubgroup(input: SubgroupInput) {
    const id = input.id || crypto.randomUUID();
    const margin = input.profitMargin !== undefined ? input.profitMargin : null;
    await query(
      `INSERT INTO subgroups (id, group_id, code, name, description, profit_margin, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.groupId, input.code.trim().toUpperCase(), input.name.trim(), input.description || null, margin, input.isActive ? 1 : 0]
    );
    return { id, ...input };
  }

  static async updateSubgroup(id: string, input: UpdateSubgroupInput) {
    const rows = await query<any>(`SELECT * FROM subgroups WHERE id = ?`, [id]);
    if (rows.length === 0) throw new Error('Subgrupo no encontrado');
    const cur = rows[0];
    const groupId = input.groupId !== undefined ? input.groupId : cur.group_id;
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : cur.code;
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const profitMargin = input.profitMargin !== undefined ? input.profitMargin : cur.profit_margin;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE subgroups SET group_id = ?, code = ?, name = ?, description = ?, profit_margin = ?, is_active = ? WHERE id = ?`,
      [groupId, code, name, description, profitMargin, isActive, id]
    );
    return { id, groupId, code, name, description, profitMargin, isActive: Boolean(isActive) };
  }

  static async deleteSubgroup(id: string) {
    const [products] = await query<any>(`SELECT COUNT(*) as cnt FROM products WHERE subgroup_id = ?`, [id]);
    const hasChildren = (products?.cnt || 0) > 0;

    if (hasChildren) {
      await query(`UPDATE subgroups SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'El subgrupo posee productos asociados. Ha sido desactivado lógicamente.',
      };
    } else {
      await query(`DELETE FROM subgroups WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Subgrupo eliminado permanentemente.',
      };
    }
  }

  // ==========================================
  // UBICACIÓN FÍSICA (PASILLO, ESTANTE, COMPARTIMIENTO)
  // ==========================================

  static async getWarehouseLocations(companyId: string, warehouseId?: string) {
    const params: any[] = [companyId];
    let whFilter = '';
    if (warehouseId) {
      whFilter = 'AND pl.warehouse_id = ?';
      params.push(warehouseId);
    }

    return await query<any>(
      `SELECT pl.id, pl.warehouse_id as warehouseId, w.name as warehouseName, w.code as warehouseCode,
              b.id as branchId, b.name as branchName,
              pl.product_id as productId, p.sku, p.name as productName,
              pl.aisle, pl.shelf, pl.compartment, pl.notes,
              COALESCE(ps.current_stock, 0) as currentStock
       FROM product_locations pl
       INNER JOIN warehouses w ON pl.warehouse_id = w.id
       INNER JOIN branches b ON w.branch_id = b.id
       LEFT JOIN products p ON pl.product_id = p.id
       LEFT JOIN product_stocks ps ON pl.product_id = ps.product_id AND pl.warehouse_id = ps.warehouse_id
       WHERE b.company_id = ? ${whFilter}
       ORDER BY w.name ASC, pl.aisle ASC, pl.shelf ASC, pl.compartment ASC`,
      params
    );
  }

  static async createWarehouseLocation(companyId: string, input: WarehouseLocationInput) {
    const rows = await query<any>(
      `SELECT w.id FROM warehouses w INNER JOIN branches b ON w.branch_id = b.id WHERE w.id = ? AND b.company_id = ?`,
      [input.warehouseId, companyId]
    );
    if (rows.length === 0) throw new Error('El depósito seleccionado no pertenece a la empresa');

    const id = input.id || crypto.randomUUID();
    await query(
      `INSERT INTO product_locations (id, warehouse_id, product_id, aisle, shelf, compartment, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.warehouseId,
        input.productId || null,
        input.aisle.trim(),
        input.shelf?.trim() || null,
        input.compartment?.trim() || null,
        input.notes?.trim() || null,
      ]
    );

    return { id, ...input };
  }

  static async updateWarehouseLocation(companyId: string, id: string, input: UpdateWarehouseLocationInput) {
    const rows = await query<any>(
      `SELECT pl.* FROM product_locations pl
       INNER JOIN warehouses w ON pl.warehouse_id = w.id
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE pl.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) throw new Error('Ubicación no encontrada');
    const cur = rows[0];

    const warehouseId = input.warehouseId !== undefined ? input.warehouseId : cur.warehouse_id;
    const productId = input.productId !== undefined ? (input.productId || null) : cur.product_id;
    const aisle = input.aisle !== undefined ? input.aisle.trim() : cur.aisle;
    const shelf = input.shelf !== undefined ? (input.shelf?.trim() || null) : cur.shelf;
    const compartment = input.compartment !== undefined ? (input.compartment?.trim() || null) : cur.compartment;
    const notes = input.notes !== undefined ? (input.notes?.trim() || null) : cur.notes;

    await query(
      `UPDATE product_locations SET warehouse_id = ?, product_id = ?, aisle = ?, shelf = ?, compartment = ?, notes = ?
       WHERE id = ?`,
      [warehouseId, productId, aisle, shelf, compartment, notes, id]
    );

    return { id, warehouseId, productId, aisle, shelf, compartment, notes };
  }

  static async deleteWarehouseLocation(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT pl.id FROM product_locations pl
       INNER JOIN warehouses w ON pl.warehouse_id = w.id
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE pl.id = ? AND b.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) throw new Error('Ubicación no encontrada');

    await query(`DELETE FROM product_locations WHERE id = ?`, [id]);
    return { success: true, message: 'Ubicación física eliminada exitosamente' };
  }

  static async getProductLocations(productId: string) {
    return await query<any>(
      `SELECT pl.id, pl.product_id as productId, pl.warehouse_id as warehouseId,
              w.name as warehouseName, pl.aisle, pl.shelf, pl.compartment, pl.notes
       FROM product_locations pl
       INNER JOIN warehouses w ON pl.warehouse_id = w.id
       WHERE pl.product_id = ?`,
      [productId]
    );
  }

  static async setProductLocation(input: ProductLocationInput) {
    const id = input.id || crypto.randomUUID();
    await query(
      `INSERT INTO product_locations (id, product_id, warehouse_id, aisle, shelf, compartment, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE 
         aisle = VALUES(aisle),
         shelf = VALUES(shelf),
         compartment = VALUES(compartment),
         notes = VALUES(notes),
         updated_at = NOW()`,
      [id, input.productId, input.warehouseId, input.aisle || null, input.shelf || null, input.compartment || null, input.notes || null]
    );
    return { id, ...input };
  }

  static async searchLocations(params: { warehouseId?: string; aisle?: string; shelf?: string; compartment?: string }) {
    return await query<any>(
      `SELECT pl.aisle, pl.shelf, pl.compartment, pl.warehouse_id as warehouseId, w.name as warehouseName,
              p.id as productId, p.sku, p.name as productName, ps.current_stock as currentStock
       FROM product_locations pl
       LEFT JOIN products p ON pl.product_id = p.id
       INNER JOIN warehouses w ON pl.warehouse_id = w.id
       LEFT JOIN product_stocks ps ON p.id = ps.product_id AND pl.warehouse_id = ps.warehouse_id
       WHERE (? IS NULL OR pl.warehouse_id = ?)
         AND (? IS NULL OR pl.aisle LIKE CONCAT('%', ?, '%'))
         AND (? IS NULL OR pl.shelf LIKE CONCAT('%', ?, '%'))
         AND (? IS NULL OR pl.compartment LIKE CONCAT('%', ?, '%'))
       ORDER BY pl.aisle, pl.shelf, pl.compartment`,
      [
        params.warehouseId || null, params.warehouseId || null,
        params.aisle || null, params.aisle || null,
        params.shelf || null, params.shelf || null,
        params.compartment || null, params.compartment || null,
      ]
    );
  }

  // ==========================================
  // CATÁLOGO DE PRODUCTOS Y MOVIMIENTOS
  // ==========================================

  static async getDefaultWarehouse(companyId: string, branchId?: string) {
    const params: any[] = [companyId];
    let branchCondition = '';
    if (branchId) {
      branchCondition = 'AND w.branch_id = ?';
      params.push(branchId);
    }
    const rows = await query<any>(
      `SELECT w.id, w.name, w.code, w.branch_id as branchId, b.name as branchName, w.is_default, w.is_default_sales
       FROM warehouses w
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE b.company_id = ? AND w.is_active = 1 ${branchCondition}
       ORDER BY w.is_default DESC, w.name ASC
       LIMIT 1`,
      params
    );
    return rows[0] || null;
  }

  static async getSalesWarehouse(companyId: string, branchId?: string) {
    const params: any[] = [companyId];
    let branchCondition = '';
    if (branchId) {
      branchCondition = 'AND w.branch_id = ?';
      params.push(branchId);
    }
    const rows = await query<any>(
      `SELECT w.id, w.name, w.code, w.branch_id as branchId, b.name as branchName, w.is_default, w.is_default_sales
       FROM warehouses w
       INNER JOIN branches b ON w.branch_id = b.id
       WHERE b.company_id = ? AND w.is_active = 1 ${branchCondition}
       ORDER BY w.is_default_sales DESC, w.is_default DESC, w.name ASC
       LIMIT 1`,
      params
    );
    return rows[0] || null;
  }

  static async getProducts(companyId: string, filters: {
    departmentId?: string;
    groupId?: string;
    subgroupId?: string;
    search?: string;
    warehouseId?: string;
    cashRegisterId?: string;
  }) {
    let allowedDeptIds: string[] | null = null;
    if (filters.cashRegisterId) {
      const crdRows = await query<any>(
        `SELECT department_id FROM cash_register_departments WHERE cash_register_id = ?`,
        [filters.cashRegisterId]
      );
      if (crdRows.length > 0) {
        allowedDeptIds = crdRows.map((r: any) => r.department_id);
      }
    }

    let cashRegisterDeptClause = '';
    const cashRegisterDeptParams: any[] = [];
    if (allowedDeptIds && allowedDeptIds.length > 0) {
      cashRegisterDeptClause = ` AND p.department_id IN (${allowedDeptIds.map(() => '?').join(',')})`;
      cashRegisterDeptParams.push(...allowedDeptIds);
    }

    const queryParams = [
      filters.warehouseId || null, filters.warehouseId || null,
      filters.warehouseId || null,
      filters.warehouseId || null, filters.warehouseId || null,
      companyId,
      filters.departmentId || null, filters.departmentId || null,
      filters.groupId || null, filters.groupId || null,
      filters.subgroupId || null, filters.subgroupId || null,
      filters.search || null, filters.search || null, filters.search || null, filters.search || null,
      ...cashRegisterDeptParams,
    ];

    const rows = await query<any>(
      `SELECT p.id, p.sku, p.barcode, p.name, p.description, p.product_type as productType,
              p.tracks_inventory as tracksInventory,
              p.department_id as departmentId, d.name as departmentName,
              p.group_id as groupId, g.name as groupName,
              p.subgroup_id as subgroupId, sg.name as subgroupName,
              p.brand, p.unit_of_measure as unitOfMeasure,
              p.cost_price as costPrice, p.base_price as basePrice,
              p.profit_margin as profitMargin,
              COALESCE(p.profit_margin, sg.profit_margin, g.profit_margin, d.profit_margin, 0) as hierarchyMargin,
              d.profit_margin as departmentMargin,
              g.profit_margin as groupMargin,
              sg.profit_margin as subgroupMargin,
              p.currency,
              p.default_tax_rate_id as defaultTaxRateId, tr.name as taxRateName, COALESCE(tr.rate, 16.0) as taxRate,
              p.tax_inclusive as taxInclusive,
              p.min_stock as minStock, p.max_stock as maxStock, p.is_active as isActive,
              p.has_batches as hasBatches, p.has_serials as hasSerials,
              COALESCE(ps.current_stock, 0) as currentStock,
              wh.id as stockWarehouseId,
              wh.name as stockWarehouseName,
              pl.aisle, pl.shelf, pl.compartment,
              (SELECT COUNT(*) FROM product_skus WHERE product_id = p.id) as skusCount,
              (SELECT COUNT(*) FROM product_presentations WHERE product_id = p.id) as presentationsCount
       FROM products p
       LEFT JOIN departments d ON p.department_id = d.id
       LEFT JOIN \`groups\` g ON p.group_id = g.id
       LEFT JOIN subgroups sg ON p.subgroup_id = sg.id
       LEFT JOIN tax_rates tr ON p.default_tax_rate_id = tr.id
       LEFT JOIN product_stocks ps ON p.id = ps.product_id AND (? IS NULL OR ps.warehouse_id = ?)
       LEFT JOIN warehouses wh ON wh.id = ?
       LEFT JOIN product_locations pl ON p.id = pl.product_id AND (? IS NULL OR pl.warehouse_id = ?)
       WHERE p.company_id = ?
         AND (? IS NULL OR p.department_id = ?)
         AND (? IS NULL OR p.group_id = ?)
         AND (? IS NULL OR p.subgroup_id = ?)
         AND (? IS NULL OR p.name LIKE CONCAT('%', ?, '%') OR p.sku LIKE CONCAT('%', ?, '%') OR p.barcode LIKE CONCAT('%', ?, '%'))
         ${cashRegisterDeptClause}
       ORDER BY p.name ASC`,
      queryParams
    );

    const productIds = rows.map((r: any) => r.id);
    const presentationsMap: Record<string, any[]> = {};
    const addonsMap: Record<string, any[]> = {};
    const recipeCountMap: Record<string, number> = {};

    if (productIds.length > 0) {
      const placeholders = productIds.map(() => '?').join(',');
      const [presRows, addonRows, recipeCountRows] = await Promise.all([
        query<any>(
          `SELECT product_id, id, presentation_id as presentationId, name, sku, barcode, unit_of_measure as unitOfMeasure,
                  multiplier, cost_price as costPrice, base_price as basePrice, currency, is_default as isDefault,
                  requires_authorization as requiresAuthorization, is_active as isActive
           FROM product_presentations
           WHERE product_id IN (${placeholders}) AND is_active = 1
           ORDER BY is_default DESC, multiplier ASC`,
          productIds
        ),
        query<any>(
          `SELECT paa.product_id as productId, paa.addon_id as addonId,
                  paa.override_price_usd as overridePriceUsd, paa.is_required as isRequired,
                  paa.max_quantity as maxQuantity, paa.sort_order as sortOrder,
                  a.name, a.description, a.price_usd as basePriceUsd, a.currency
           FROM product_addon_assignments paa
           INNER JOIN product_addons a ON a.id = paa.addon_id
           WHERE paa.product_id IN (${placeholders}) AND a.is_active = 1
           ORDER BY paa.sort_order ASC, a.name ASC`,
          productIds
        ),
        query<any>(
          `SELECT parent_product_id as parentProductId, COUNT(*) as cnt
           FROM product_recipes
           WHERE parent_product_id IN (${placeholders})
           GROUP BY parent_product_id`,
          productIds
        ),
      ]);

      for (const pres of presRows) {
        if (!presentationsMap[pres.product_id]) {
          presentationsMap[pres.product_id] = [];
        }
        presentationsMap[pres.product_id].push({
          id: pres.id,
          presentationId: pres.presentationId,
          name: pres.name,
          sku: pres.sku,
          barcode: pres.barcode,
          unitOfMeasure: pres.unitOfMeasure,
          multiplier: Number(pres.multiplier || 1),
          costPrice: Number(pres.costPrice || 0),
          basePrice: Number(pres.basePrice || 0),
          currency: pres.currency,
          isDefault: Boolean(pres.isDefault),
          requiresAuthorization: Boolean(pres.requiresAuthorization),
          isActive: Boolean(pres.isActive),
        });
      }

      for (const ad of addonRows) {
        if (!addonsMap[ad.productId]) {
          addonsMap[ad.productId] = [];
        }
        addonsMap[ad.productId].push({
          addonId: ad.addonId,
          name: ad.name,
          description: ad.description,
          priceUsd: Number(ad.overridePriceUsd !== null ? ad.overridePriceUsd : ad.basePriceUsd || 0),
          currency: ad.currency || 'USD',
          isRequired: Boolean(ad.isRequired !== 0 && ad.isRequired !== false),
          maxQuantity: Number(ad.maxQuantity || 1),
        });
      }

      for (const rc of recipeCountRows) {
        recipeCountMap[rc.parentProductId] = Number(rc.cnt || 0);
      }
    }

    return rows.map((r: any) => ({
      ...r,
      costPrice: Number(r.costPrice || 0),
      basePrice: Number(r.basePrice || 0),
      profitMargin: r.profitMargin !== null && r.profitMargin !== undefined ? Number(r.profitMargin) : null,
      hierarchyMargin: Number(r.hierarchyMargin || 0),
      departmentMargin: r.departmentMargin !== null && r.departmentMargin !== undefined ? Number(r.departmentMargin) : null,
      groupMargin: r.groupMargin !== null && r.groupMargin !== undefined ? Number(r.groupMargin) : null,
      subgroupMargin: r.subgroupMargin !== null && r.subgroupMargin !== undefined ? Number(r.subgroupMargin) : null,
      minStock: Number(r.minStock || 0),
      maxStock: Number(r.maxStock || 0),
      currentStock: Number(r.currentStock || 0),
      availableStock: Number(r.currentStock || 0),
      stock: Number(r.currentStock || 0),
      stockWarehouseId: r.stockWarehouseId || filters.warehouseId || null,
      stockWarehouseName: r.stockWarehouseName || null,
      hasBatches: Boolean(r.hasBatches),
      hasSerials: Boolean(r.hasSerials),
      taxInclusive: Boolean(r.taxInclusive),
      isActive: Boolean(r.isActive),
      tracksInventory: Boolean(r.tracksInventory !== 0 && r.tracksInventory !== false),
      presentations: presentationsMap[r.id] || [],
      addons: addonsMap[r.id] || [],
      recipeCount: recipeCountMap[r.id] || 0,
    }));
  }

  static async createProduct(input: ProductInput) {
    return await withTransaction(async (conn) => {
      const id = input.id || crypto.randomUUID();

      const tracksInventoryValue = input.tracksInventory !== undefined
        ? (input.tracksInventory ? 1 : 0)
        : (input.productType === 'service' ? 0 : 1);

      await conn.query(
        `INSERT INTO products (
          id, company_id, sku, barcode, name, description, product_type, tracks_inventory,
          department_id, group_id, subgroup_id, supplier_id, brand, unit_of_measure,
          cost_price, base_price, profit_margin, currency, default_tax_rate_id, tax_inclusive,
          min_stock, max_stock, has_batches, has_serials, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, input.companyId, input.sku.trim().toUpperCase(), input.barcode?.trim() || null, input.name.trim(), input.description || null, input.productType, tracksInventoryValue,
          input.departmentId || null, input.groupId || null, input.subgroupId || null, input.supplierId || null,
          input.brand || null, input.unitOfMeasure, input.costPrice, input.basePrice,
          input.profitMargin !== undefined ? input.profitMargin : null, input.currency,
          input.defaultTaxRateId || null, input.taxInclusive ? 1 : 0, input.minStock, input.maxStock,
          input.hasBatches ? 1 : 0, input.hasSerials ? 1 : 0, input.isActive ? 1 : 0,
        ]
      );

      // Múltiples SKUs: registrar lista o registrar al menos el SKU primario
      if (input.skus && input.skus.length > 0) {
        for (const s of input.skus) {
          await conn.query(
            `INSERT INTO product_skus (id, product_id, sku, barcode, description, is_primary, cost_price, price, currency)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              s.id || crypto.randomUUID(),
              id,
              s.sku.trim().toUpperCase(),
              s.barcode?.trim() || null,
              s.description || null,
              s.isPrimary ? 1 : 0,
              s.costPrice !== undefined ? s.costPrice : null,
              s.price !== undefined ? s.price : null,
              s.currency || input.currency || 'USD'
            ]
          );
        }
      } else {
        // Registrar SKU maestro como primario en product_skus
        await conn.query(
          `INSERT INTO product_skus (id, product_id, sku, barcode, description, is_primary, cost_price, price, currency)
           VALUES (?, ?, ?, ?, 'SKU Principal', 1, ?, ?, ?)`,
          [crypto.randomUUID(), id, input.sku.trim().toUpperCase(), input.barcode?.trim() || null, input.costPrice, input.basePrice, input.currency || 'USD']
        );
      }

      // Presentaciones por producto: crear automáticamente la presentación de unidad y establecerla como predeterminada
      const presentationsToInsert: any[] = (input.presentations && input.presentations.length > 0)
        ? [...input.presentations]
        : [];

      const hasDefault = presentationsToInsert.some(p => Boolean(p.isDefault));
      const hasUnit = presentationsToInsert.some(p => Number(p.multiplier) === 1);

      if (presentationsToInsert.length === 0 || !hasUnit) {
        // Se asegura la presentación de unidad base y se establece como predeterminada
        presentationsToInsert.unshift({
          id: crypto.randomUUID(),
          presentationId: null,
          name: 'Unidad',
          sku: input.sku.trim().toUpperCase(),
          barcode: input.barcode?.trim() || null,
          unitOfMeasure: input.unitOfMeasure || 'UND',
          multiplier: 1,
          costPrice: input.costPrice || 0,
          basePrice: input.basePrice || 0,
          currency: input.currency || 'USD',
          isDefault: !hasDefault,
          requiresAuthorization: false,
          isActive: true
        });
      } else if (!hasDefault) {
        const unitItem = presentationsToInsert.find(p => Number(p.multiplier) === 1) || presentationsToInsert[0];
        if (unitItem) unitItem.isDefault = true;
      }

      for (const p of presentationsToInsert) {
        await conn.query(
          `INSERT INTO product_presentations (id, product_id, presentation_id, name, sku, barcode, unit_of_measure, multiplier, cost_price, base_price, currency, is_default, requires_authorization, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id || crypto.randomUUID(),
            id,
            p.presentationId || null,
            p.name.trim(),
            p.sku?.trim().toUpperCase() || null,
            p.barcode?.trim() || null,
            p.unitOfMeasure || input.unitOfMeasure || 'UND',
            p.multiplier || 1,
            p.costPrice || 0,
            p.basePrice || 0,
            p.currency || input.currency || 'USD',
            p.isDefault ? 1 : 0,
            p.requiresAuthorization ? 1 : 0,
            p.isActive !== undefined ? (p.isActive ? 1 : 0) : 1
          ]
        );
      }

      // Si se enviaron ubicaciones iniciales, registrarlas
      if (input.locations && input.locations.length > 0) {
        for (const loc of input.locations) {
          await conn.query(
            `INSERT INTO product_locations (id, product_id, warehouse_id, aisle, shelf, compartment, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [crypto.randomUUID(), id, loc.warehouseId, loc.aisle || null, loc.shelf || null, loc.compartment || null, loc.notes || null]
          );
        }
      }

      return { id, ...input };
    });
  }

  static async getProductById(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT p.id, p.sku, p.barcode, p.name, p.description, p.product_type as productType,
              p.tracks_inventory as tracksInventory,
              p.department_id as departmentId, d.name as departmentName,
              p.group_id as groupId, g.name as groupName,
              p.subgroup_id as subgroupId, sg.name as subgroupName,
              p.brand, p.unit_of_measure as unitOfMeasure,
              p.cost_price as costPrice, p.base_price as basePrice,
              p.profit_margin as profitMargin,
              COALESCE(p.profit_margin, sg.profit_margin, g.profit_margin, d.profit_margin, 0) as hierarchyMargin,
              d.profit_margin as departmentMargin,
              g.profit_margin as groupMargin,
              sg.profit_margin as subgroupMargin,
              p.currency,
              p.default_tax_rate_id as defaultTaxRateId, tr.name as taxRateName, COALESCE(tr.rate, 16.0) as taxRate,
              p.tax_inclusive as taxInclusive,
              p.min_stock as minStock, p.max_stock as maxStock, p.is_active as isActive,
              p.has_batches as hasBatches, p.has_serials as hasSerials
       FROM products p
       LEFT JOIN departments d ON p.department_id = d.id
       LEFT JOIN \`groups\` g ON p.group_id = g.id
       LEFT JOIN subgroups sg ON p.subgroup_id = sg.id
       LEFT JOIN tax_rates tr ON p.default_tax_rate_id = tr.id
       WHERE p.id = ? AND p.company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) return null;
    const product = rows[0];

    const [locations, skus, presentations] = await Promise.all([
      query<any>(
        `SELECT pl.id, pl.warehouse_id as warehouseId, w.name as warehouseName,
                pl.aisle, pl.shelf, pl.compartment, pl.notes
         FROM product_locations pl
         INNER JOIN warehouses w ON pl.warehouse_id = w.id
         WHERE pl.product_id = ?`,
        [id]
      ),
      query<any>(
        `SELECT id, sku, barcode, description, is_primary as isPrimary, cost_price as costPrice, price, currency
         FROM product_skus
         WHERE product_id = ?
         ORDER BY is_primary DESC, sku ASC`,
        [id]
      ),
      query<any>(
        `SELECT id, presentation_id as presentationId, name, sku, barcode, unit_of_measure as unitOfMeasure,
                multiplier, cost_price as costPrice, base_price as basePrice, currency, is_default as isDefault,
                requires_authorization as requiresAuthorization, is_active as isActive
         FROM product_presentations
         WHERE product_id = ?
         ORDER BY is_default DESC, multiplier ASC`,
        [id]
      ),
    ]);

    return {
      ...product,
      costPrice: Number(product.costPrice || 0),
      basePrice: Number(product.basePrice || 0),
      minStock: Number(product.minStock || 0),
      maxStock: Number(product.maxStock || 0),
      hasBatches: Boolean(product.hasBatches),
      hasSerials: Boolean(product.hasSerials),
      taxInclusive: Boolean(product.taxInclusive),
      isActive: Boolean(product.isActive),
      tracksInventory: Boolean(product.tracksInventory !== 0 && product.tracksInventory !== false),
      locations,
      skus: skus.map((s: any) => ({
        ...s,
        isPrimary: Boolean(s.isPrimary),
        costPrice: s.costPrice != null ? Number(s.costPrice) : null,
        price: s.price != null ? Number(s.price) : null,
      })),
      presentations: presentations.map((p: any) => ({
        ...p,
        multiplier: Number(p.multiplier || 1),
        costPrice: Number(p.costPrice || 0),
        basePrice: Number(p.basePrice || 0),
        isDefault: Boolean(p.isDefault),
        requiresAuthorization: Boolean(p.requiresAuthorization),
        isActive: Boolean(p.isActive),
      })),
    };
  }

  static async updateProduct(companyId: string, id: string, input: UpdateProductInput) {
    const rows = await query<any>(
      `SELECT * FROM products WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) throw new Error('Producto no encontrado');
    const cur = rows[0];

    const sku = input.sku !== undefined ? input.sku.trim().toUpperCase() : cur.sku;
    const barcode = input.barcode !== undefined ? (input.barcode?.trim() || null) : cur.barcode;
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const productType = input.productType !== undefined ? input.productType : cur.product_type;
    const departmentId = input.departmentId !== undefined ? (input.departmentId || null) : cur.department_id;
    const groupId = input.groupId !== undefined ? (input.groupId || null) : cur.group_id;
    const subgroupId = input.subgroupId !== undefined ? (input.subgroupId || null) : cur.subgroup_id;
    const supplierId = input.supplierId !== undefined ? (input.supplierId || null) : cur.supplier_id;
    const brand = input.brand !== undefined ? (input.brand || null) : cur.brand;
    const unitOfMeasure = input.unitOfMeasure !== undefined ? input.unitOfMeasure : cur.unit_of_measure;
    const costPrice = input.costPrice !== undefined ? input.costPrice : cur.cost_price;
    const basePrice = input.basePrice !== undefined ? input.basePrice : cur.base_price;
    const profitMargin = input.profitMargin !== undefined ? input.profitMargin : cur.profit_margin;
    const currency = input.currency !== undefined ? input.currency : cur.currency;
    const defaultTaxRateId = input.defaultTaxRateId !== undefined ? (input.defaultTaxRateId || null) : cur.default_tax_rate_id;
    const taxInclusive = input.taxInclusive !== undefined ? (input.taxInclusive ? 1 : 0) : cur.tax_inclusive;
    const minStock = input.minStock !== undefined ? input.minStock : cur.min_stock;
    const maxStock = input.maxStock !== undefined ? input.maxStock : cur.max_stock;
    const hasBatches = input.hasBatches !== undefined ? (input.hasBatches ? 1 : 0) : cur.has_batches;
    const hasSerials = input.hasSerials !== undefined ? (input.hasSerials ? 1 : 0) : cur.has_serials;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;
    const tracksInventory = input.tracksInventory !== undefined
      ? (input.tracksInventory ? 1 : 0)
      : (cur.tracks_inventory !== undefined ? cur.tracks_inventory : 1);

    await withTransaction(async (conn) => {
      await conn.query(
        `UPDATE products SET
           sku = ?, barcode = ?, name = ?, description = ?, product_type = ?, tracks_inventory = ?,
           department_id = ?, group_id = ?, subgroup_id = ?, supplier_id = ?, brand = ?,
           unit_of_measure = ?, cost_price = ?, base_price = ?, profit_margin = ?, currency = ?,
           default_tax_rate_id = ?, tax_inclusive = ?, min_stock = ?, max_stock = ?,
           has_batches = ?, has_serials = ?, is_active = ?, updated_at = NOW()
         WHERE id = ? AND company_id = ?`,
        [
          sku, barcode, name, description, productType, tracksInventory,
          departmentId, groupId, subgroupId, supplierId, brand,
          unitOfMeasure, costPrice, basePrice, profitMargin, currency,
          defaultTaxRateId, taxInclusive, minStock, maxStock,
          hasBatches, hasSerials, isActive,
          id, companyId
        ]
      );

      // Sincronizar SKUs si se enviaron
      if (input.skus !== undefined) {
        await conn.query(`DELETE FROM product_skus WHERE product_id = ?`, [id]);
        if (input.skus && input.skus.length > 0) {
          for (const s of input.skus) {
            await conn.query(
              `INSERT INTO product_skus (id, product_id, sku, barcode, description, is_primary, cost_price, price, currency)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                s.id || crypto.randomUUID(),
                id,
                s.sku.trim().toUpperCase(),
                s.barcode?.trim() || null,
                s.description || null,
                s.isPrimary ? 1 : 0,
                s.costPrice !== undefined ? s.costPrice : null,
                s.price !== undefined ? s.price : null,
                s.currency || currency || 'USD'
              ]
            );
          }
        }
      }

      // Sincronizar Presentaciones si se enviaron
      if (input.presentations !== undefined) {
        await conn.query(`DELETE FROM product_presentations WHERE product_id = ?`, [id]);
        if (input.presentations && input.presentations.length > 0) {
          for (const p of input.presentations) {
            await conn.query(
              `INSERT INTO product_presentations (id, product_id, presentation_id, name, sku, barcode, unit_of_measure, multiplier, cost_price, base_price, currency, is_default, requires_authorization, is_active)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                p.id || crypto.randomUUID(),
                id,
                p.presentationId || null,
                p.name.trim(),
                p.sku?.trim().toUpperCase() || null,
                p.barcode?.trim() || null,
                p.unitOfMeasure || 'UND',
                p.multiplier || 1,
                p.costPrice || 0,
                p.basePrice || 0,
                p.currency || currency || 'USD',
                p.isDefault ? 1 : 0,
                p.requiresAuthorization ? 1 : 0,
                p.isActive !== undefined ? (p.isActive ? 1 : 0) : 1
              ]
            );
          }
        }
      }

      // Si se enviaron ubicaciones, actualizarlas
      if (input.locations && input.locations.length > 0) {
        for (const loc of input.locations) {
          await conn.query(
            `INSERT INTO product_locations (id, product_id, warehouse_id, aisle, shelf, compartment, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               aisle = VALUES(aisle),
               shelf = VALUES(shelf),
               compartment = VALUES(compartment),
               notes = VALUES(notes),
               updated_at = NOW()`,
            [crypto.randomUUID(), id, loc.warehouseId, loc.aisle || null, loc.shelf || null, loc.compartment || null, loc.notes || null]
          );
        }
      }
    });

    return { id, sku, barcode, name, description, productType, basePrice, costPrice, currency, isActive: Boolean(isActive) };
  }

  static async deleteProduct(companyId: string, id: string) {
    const rows = await query<any>(
      `SELECT * FROM products WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) throw new Error('Producto no encontrado');

    const [invoices] = await query<any>(`SELECT COUNT(*) as cnt FROM sales_invoice_items WHERE product_id = ?`, [id]);
    const [movements] = await query<any>(`SELECT COUNT(*) as cnt FROM inventory_movements WHERE product_id = ?`, [id]);
    const [deliveries] = await query<any>(`SELECT COUNT(*) as cnt FROM delivery_note_items WHERE product_id = ?`, [id]);

    const hasOperationalRecords = (invoices?.cnt || 0) > 0 || (movements?.cnt || 0) > 0 || (deliveries?.cnt || 0) > 0;

    if (hasOperationalRecords) {
      await query(`UPDATE products SET is_active = 0 WHERE id = ?`, [id]);
      return {
        success: true,
        deleted: false,
        deactivated: true,
        message: 'El producto posee movimientos de inventario o ventas asociadas. Ha sido desactivado lógicamente para preservar la integridad contable.',
      };
    } else {
      await withTransaction(async (conn) => {
        await conn.query(`DELETE FROM product_skus WHERE product_id = ?`, [id]);
        await conn.query(`DELETE FROM product_presentations WHERE product_id = ?`, [id]);
        await conn.query(`DELETE FROM product_locations WHERE product_id = ?`, [id]);
        await conn.query(`DELETE FROM product_stocks WHERE product_id = ?`, [id]);
        await conn.query(`DELETE FROM products WHERE id = ?`, [id]);
      });
      return {
        success: true,
        deleted: true,
        deactivated: false,
        message: 'Producto eliminado permanentemente del sistema.',
      };
    }
  }

  // ==========================================
  // EXISTENCIAS POR ALMACÉN Y CONTROL DE LOTES
  // ==========================================

  /**
   * Obtiene el desglose de existencias de un producto en cada uno de los almacenes
   * incluyendo ubicación física, reservado, disponible y valorización monetaria.
   */
  static async getProductStockByWarehouse(companyId: string, productId: string) {
    const rows = await query<any>(
      `SELECT 
        w.id as warehouseId,
        w.code as warehouseCode,
        w.name as warehouseName,
        w.is_default_sales as isDefaultSales,
        w.is_default_purchases as isDefaultPurchases,
        b.id as branchId,
        b.name as branchName,
        COALESCE(ps.current_stock, 0) as currentStock,
        COALESCE(ps.reserved_stock, 0) as reservedStock,
        COALESCE(ps.available_stock, COALESCE(ps.current_stock, 0) - COALESCE(ps.reserved_stock, 0)) as availableStock,
        pl.aisle,
        pl.shelf,
        pl.compartment,
        pl.notes as locationNotes,
        p.cost_price as costPrice,
        p.base_price as basePrice,
        ROUND(COALESCE(ps.current_stock, 0) * p.cost_price, 2) as totalCostValuation,
        ROUND(COALESCE(ps.current_stock, 0) * p.base_price, 2) as totalSaleValuation
      FROM warehouses w
      INNER JOIN branches b ON w.branch_id = b.id
      CROSS JOIN products p ON p.id = ?
      LEFT JOIN product_stocks ps ON ps.warehouse_id = w.id AND ps.product_id = p.id
      LEFT JOIN product_locations pl ON pl.warehouse_id = w.id AND pl.product_id = p.id
      WHERE b.company_id = ? AND w.is_active = 1
      ORDER BY b.name ASC, w.is_default_sales DESC, w.name ASC`,
      [productId, companyId]
    );

    return rows.map((r) => ({
      warehouseId: r.warehouseId,
      warehouseCode: r.warehouseCode,
      warehouseName: r.warehouseName,
      isDefaultSales: Boolean(r.isDefaultSales),
      isDefaultPurchases: Boolean(r.isDefaultPurchases),
      branchId: r.branchId,
      branchName: r.branchName,
      currentStock: Number(r.currentStock || 0),
      reservedStock: Number(r.reservedStock || 0),
      availableStock: Number(r.availableStock || 0),
      aisle: r.aisle || null,
      shelf: r.shelf || null,
      compartment: r.compartment || null,
      locationNotes: r.locationNotes || null,
      costPrice: Number(r.costPrice || 0),
      basePrice: Number(r.basePrice || 0),
      totalCostValuation: Number(r.totalCostValuation || 0),
      totalSaleValuation: Number(r.totalSaleValuation || 0),
    }));
  }

  /**
   * Obtiene los lotes registrados para un producto, calculando los días de vencimiento
   * y el estado de alerta (Vigente, Por Vencer <= 30 días, Vencido).
   */
  static async getProductLots(companyId: string, productId: string, warehouseId?: string) {
    const params: any[] = [companyId, productId];
    let whFilter = '';
    if (warehouseId) {
      whFilter = 'AND pl.warehouse_id = ?';
      params.push(warehouseId);
    }

    const rows = await query<any>(
      `SELECT 
        pl.id,
        pl.company_id as companyId,
        pl.product_id as productId,
        pl.warehouse_id as warehouseId,
        w.name as warehouseName,
        w.code as warehouseCode,
        b.name as branchName,
        pl.lot_number as lotNumber,
        DATE_FORMAT(pl.manufacturing_date, '%Y-%m-%d') as manufacturingDate,
        DATE_FORMAT(pl.expiration_date, '%Y-%m-%d') as expirationDate,
        DATEDIFF(pl.expiration_date, CURDATE()) as daysToExpiration,
        pl.initial_quantity as initialQuantity,
        pl.current_quantity as currentQuantity,
        pl.reserved_quantity as reservedQuantity,
        (pl.current_quantity - pl.reserved_quantity) as availableQuantity,
        pl.cost_price as costPrice,
        pl.status,
        pl.notes,
        pl.created_at as createdAt
      FROM product_lots pl
      INNER JOIN warehouses w ON pl.warehouse_id = w.id
      INNER JOIN branches b ON w.branch_id = b.id
      WHERE pl.company_id = ? AND pl.product_id = ? ${whFilter}
      ORDER BY pl.expiration_date ASC, pl.lot_number ASC`,
      params
    );

    return rows.map((r) => {
      const days = Number(r.daysToExpiration);
      let calculatedStatus = r.status;
      if (days < 0) {
        calculatedStatus = 'EXPIRED';
      } else if (Number(r.currentQuantity) <= 0) {
        calculatedStatus = 'DEPLETED';
      }

      return {
        id: r.id,
        companyId: r.companyId,
        productId: r.productId,
        warehouseId: r.warehouseId,
        warehouseName: r.warehouseName,
        warehouseCode: r.warehouseCode,
        branchName: r.branchName,
        lotNumber: r.lotNumber,
        manufacturingDate: r.manufacturingDate || null,
        expirationDate: r.expirationDate,
        daysToExpiration: days,
        initialQuantity: Number(r.initialQuantity || 0),
        currentQuantity: Number(r.currentQuantity || 0),
        reservedQuantity: Number(r.reservedQuantity || 0),
        availableQuantity: Number(r.availableQuantity || 0),
        costPrice: Number(r.costPrice || 0),
        status: calculatedStatus,
        isExpiringSoon: days >= 0 && days <= 30,
        isExpired: days < 0,
        notes: r.notes || null,
        createdAt: r.createdAt,
      };
    });
  }

  /**
   * Crea o actualiza un lote de producto y opcionalmente sincroniza existencias en el depósito
   */
  static async createOrAdjustProductLot(companyId: string, userId: string, input: ProductLotInput) {
    return await withTransaction(async (conn) => {
      const lotId = input.id || crypto.randomUUID();

      // Verificar que el depósito pertenezca a la empresa
      const [whCheck]: any = await conn.query(
        `SELECT w.id, w.branch_id FROM warehouses w INNER JOIN branches b ON w.branch_id = b.id WHERE w.id = ? AND b.company_id = ?`,
        [input.warehouseId, companyId]
      );
      if (!whCheck || whCheck.length === 0) {
        throw new Error('El depósito seleccionado no es válido o no pertenece a la empresa');
      }
      const branchId = whCheck[0].branch_id;

      // Upsert lote
      await conn.query(
        `INSERT INTO product_lots (
          id, company_id, product_id, warehouse_id, lot_number,
          manufacturing_date, expiration_date, initial_quantity, current_quantity,
          reserved_quantity, cost_price, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          manufacturing_date = VALUES(manufacturing_date),
          expiration_date = VALUES(expiration_date),
          current_quantity = VALUES(current_quantity),
          cost_price = VALUES(cost_price),
          status = VALUES(status),
          notes = VALUES(notes),
          updated_at = NOW()`,
        [
          lotId,
          companyId,
          input.productId,
          input.warehouseId,
          input.lotNumber.trim().toUpperCase(),
          input.manufacturingDate || null,
          input.expirationDate,
          input.initialQuantity || input.currentQuantity || 0,
          input.currentQuantity || 0,
          input.reservedQuantity || 0,
          input.costPrice || 0,
          input.status || 'ACTIVE',
          input.notes || null,
        ]
      );

      // Si se indicó adjustStock, actualizar product_stocks y registrar en Kardex
      if (input.adjustStock && input.currentQuantity > 0) {
        await conn.query(
          `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, last_movement_at)
           VALUES (?, ?, ?, NOW())
           ON DUPLICATE KEY UPDATE
             current_stock = current_stock + VALUES(current_stock),
             last_movement_at = NOW()`,
          [input.productId, input.warehouseId, input.currentQuantity]
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, reference_document, reason
          ) VALUES (?, ?, ?, ?, ?, 'ADJUST_IN', ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            branchId,
            input.warehouseId,
            input.productId,
            userId,
            input.currentQuantity,
            input.costPrice || 0,
            `LOTE-${input.lotNumber.trim().toUpperCase()}`,
            `Ingreso/Ajuste de lote ${input.lotNumber}: ${input.notes || 'Registro manual de lote'}`
          ]
        );
      }

      return {
        id: lotId,
        companyId,
        ...input,
      };
    });
  }

  // ==========================================
  // MARCAS
  // ==========================================
  static async getBrands(companyId: string) {
    return await query<any>(
      `SELECT id, company_id as companyId, name, description, is_active as isActive, created_at as createdAt
       FROM brands
       WHERE company_id = ?
       ORDER BY name ASC`,
      [companyId]
    );
  }

  static async createBrand(input: BrandInput) {
    const id = input.id || crypto.randomUUID();
    await query(
      `INSERT INTO brands (id, company_id, name, description, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [id, input.companyId, input.name.trim(), input.description || null, input.isActive ? 1 : 0]
    );
    return { id, ...input };
  }

  static async updateBrand(companyId: string, id: string, input: UpdateBrandInput) {
    const rows = await query<any>(`SELECT * FROM brands WHERE id = ? AND company_id = ?`, [id, companyId]);
    if (rows.length === 0) throw new Error('Marca no encontrada');
    const cur = rows[0];
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE brands SET name = ?, description = ?, is_active = ?, updated_at = NOW()
       WHERE id = ? AND company_id = ?`,
      [name, description, isActive, id, companyId]
    );
    return { id, name, description, isActive: Boolean(isActive) };
  }

  static async deleteBrand(companyId: string, id: string) {
    const [usage] = await query<any>(`SELECT COUNT(*) as cnt FROM products WHERE brand = (SELECT name FROM brands WHERE id = ?) AND company_id = ?`, [id, companyId]);
    if ((usage?.cnt || 0) > 0) {
      await query(`UPDATE brands SET is_active = 0 WHERE id = ? AND company_id = ?`, [id, companyId]);
      return { success: true, deleted: false, deactivated: true, message: 'La marca tiene productos asociados y fue desactivada lógicamente.' };
    }
    await query(`DELETE FROM brands WHERE id = ? AND company_id = ?`, [id, companyId]);
    return { success: true, deleted: true, message: 'Marca eliminada con éxito.' };
  }

  // ==========================================
  // UNIDADES DE MEDIDA
  // ==========================================
  static async seedDefaultUnitsOfMeasure(companyId: string) {
    const defaultUnits = [
      { code: 'UND', name: 'Unidad', symbol: 'und' },
      { code: 'KG', name: 'Kilogramo', symbol: 'kg' },
      { code: 'GR', name: 'Gramo', symbol: 'g' },
      { code: 'LT', name: 'Litro', symbol: 'l' },
      { code: 'ML', name: 'Mililitro', symbol: 'ml' },
      { code: 'CAJA', name: 'Caja', symbol: 'cja' },
      { code: 'PAQ', name: 'Paquete', symbol: 'paq' },
      { code: 'BULTO', name: 'Bulto', symbol: 'blt' },
      { code: 'MTR', name: 'Metro', symbol: 'm' },
      { code: 'PZA', name: 'Pieza', symbol: 'pza' },
    ];

    for (const u of defaultUnits) {
      await query(
        `INSERT IGNORE INTO units_of_measure (id, company_id, code, name, symbol, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [crypto.randomUUID(), companyId, u.code, u.name, u.symbol]
      );
    }
  }

  static async getUnitsOfMeasure(companyId: string) {
    let rows = await query<any>(
      `SELECT id, company_id as companyId, code, name, symbol, is_active as isActive, created_at as createdAt
       FROM units_of_measure
       WHERE company_id = ?
       ORDER BY code ASC`,
      [companyId]
    );

    if (rows.length === 0) {
      await this.seedDefaultUnitsOfMeasure(companyId);
      rows = await query<any>(
        `SELECT id, company_id as companyId, code, name, symbol, is_active as isActive, created_at as createdAt
         FROM units_of_measure
         WHERE company_id = ?
         ORDER BY code ASC`,
        [companyId]
      );
    }

    return rows;
  }

  static async createUnitOfMeasure(input: UnitOfMeasureInput) {
    const id = input.id || crypto.randomUUID();
    await query(
      `INSERT INTO units_of_measure (id, company_id, code, name, symbol, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.companyId, input.code.trim().toUpperCase(), input.name.trim(), input.symbol || null, input.isActive ? 1 : 0]
    );
    return { id, ...input };
  }

  static async updateUnitOfMeasure(companyId: string, id: string, input: UpdateUnitOfMeasureInput) {
    const rows = await query<any>(`SELECT * FROM units_of_measure WHERE id = ? AND company_id = ?`, [id, companyId]);
    if (rows.length === 0) throw new Error('Unidad de medida no encontrada');
    const cur = rows[0];
    const code = input.code !== undefined ? input.code.trim().toUpperCase() : cur.code;
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const symbol = input.symbol !== undefined ? input.symbol : cur.symbol;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE units_of_measure SET code = ?, name = ?, symbol = ?, is_active = ?, updated_at = NOW()
       WHERE id = ? AND company_id = ?`,
      [code, name, symbol, isActive, id, companyId]
    );
    return { id, code, name, symbol, isActive: Boolean(isActive) };
  }

  static async deleteUnitOfMeasure(companyId: string, id: string) {
    const [usage] = await query<any>(`SELECT COUNT(*) as cnt FROM products WHERE unit_of_measure = (SELECT code FROM units_of_measure WHERE id = ?) AND company_id = ?`, [id, companyId]);
    if ((usage?.cnt || 0) > 0) {
      await query(`UPDATE units_of_measure SET is_active = 0 WHERE id = ? AND company_id = ?`, [id, companyId]);
      return { success: true, deleted: false, deactivated: true, message: 'La unidad tiene productos asociados y fue desactivada lógicamente.' };
    }
    await query(`DELETE FROM units_of_measure WHERE id = ? AND company_id = ?`, [id, companyId]);
    return { success: true, deleted: true, message: 'Unidad de medida eliminada con éxito.' };
  }

  // ==========================================
  // CATÁLOGO MAESTRO DE PLANTILLAS DE PRESENTACIONES
  // ==========================================
  static async seedDefaultPresentations(companyId: string) {
    const defaultTemplates = [
      { name: 'Unidad Individual', desc: 'Presentación individual al detal', mult: 1, unit: 'UND', auth: 0 },
      { name: 'Display x 6', desc: 'Empaque intermedio por 6 unidades', mult: 6, unit: 'UND', auth: 0 },
      { name: 'Display x 12', desc: 'Empaque por 12 unidades', mult: 12, unit: 'UND', auth: 0 },
      { name: 'Caja x 24', desc: 'Caja corrugada estándar por 24 unidades', mult: 24, unit: 'CAJA', auth: 0 },
      { name: 'Caja x 48', desc: 'Caja por 48 unidades', mult: 48, unit: 'CAJA', auth: 0 },
      { name: 'Bulto x 20Kg', desc: 'Saco o bulto por 20 kilogramos', mult: 20, unit: 'KG', auth: 0 },
      { name: 'Bulto x 50Kg', desc: 'Saco industrial por 50 kilogramos', mult: 50, unit: 'KG', auth: 0 },
      { name: 'Paquete x 10', desc: 'Paquete por 10 unidades', mult: 10, unit: 'PAQ', auth: 0 },
    ];

    for (const t of defaultTemplates) {
      await query(
        `INSERT IGNORE INTO presentations (id, company_id, name, description, default_multiplier, default_unit, requires_authorization, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [crypto.randomUUID(), companyId, t.name, t.desc, t.mult, t.unit, t.auth]
      );
    }
  }

  static async getPresentations(companyId: string) {
    let rows = await query<any>(
      `SELECT id, company_id as companyId, name, description, default_multiplier as defaultMultiplier,
              default_unit as defaultUnit, requires_authorization as requiresAuthorization,
              is_active as isActive, created_at as createdAt
       FROM presentations
       WHERE company_id = ?
       ORDER BY name ASC`,
      [companyId]
    );

    if (rows.length === 0) {
      await this.seedDefaultPresentations(companyId);
      rows = await query<any>(
        `SELECT id, company_id as companyId, name, description, default_multiplier as defaultMultiplier,
                default_unit as defaultUnit, requires_authorization as requiresAuthorization,
                is_active as isActive, created_at as createdAt
         FROM presentations
         WHERE company_id = ?
         ORDER BY name ASC`,
        [companyId]
      );
    }

    return rows;
  }

  static async createPresentation(input: PresentationInput) {
    const id = input.id || crypto.randomUUID();
    await query(
      `INSERT INTO presentations (id, company_id, name, description, default_multiplier, default_unit, requires_authorization, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.companyId,
        input.name.trim(),
        input.description || null,
        input.defaultMultiplier || 1,
        input.defaultUnit || 'UND',
        input.requiresAuthorization ? 1 : 0,
        input.isActive ? 1 : 0
      ]
    );
    return { id, ...input };
  }

  static async updatePresentation(companyId: string, id: string, input: UpdatePresentationInput) {
    const rows = await query<any>(`SELECT * FROM presentations WHERE id = ? AND company_id = ?`, [id, companyId]);
    if (rows.length === 0) throw new Error('Presentación no encontrada');
    const cur = rows[0];
    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const defaultMultiplier = input.defaultMultiplier !== undefined ? input.defaultMultiplier : cur.default_multiplier;
    const defaultUnit = input.defaultUnit !== undefined ? input.defaultUnit : cur.default_unit;
    const requiresAuthorization = input.requiresAuthorization !== undefined ? (input.requiresAuthorization ? 1 : 0) : cur.requires_authorization;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE presentations SET name = ?, description = ?, default_multiplier = ?, default_unit = ?, requires_authorization = ?, is_active = ?, updated_at = NOW()
       WHERE id = ? AND company_id = ?`,
      [name, description, defaultMultiplier, defaultUnit, requiresAuthorization, isActive, id, companyId]
    );
    return { id, name, description, defaultMultiplier, defaultUnit, requiresAuthorization: Boolean(requiresAuthorization), isActive: Boolean(isActive) };
  }

  static async deletePresentation(companyId: string, id: string) {
    await query(`DELETE FROM presentations WHERE id = ? AND company_id = ?`, [id, companyId]);
    return { success: true, deleted: true, message: 'Presentación eliminada con éxito.' };
  }

  static async recordMovement(input: InventoryMovementInput, userId: string) {
    const id = crypto.randomUUID();
    await query(
      `INSERT INTO inventory_movements (
        id, branch_id, warehouse_id, product_id, user_id, movement_type,
        quantity, unit_cost, total_cost, reference_document, reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        id, input.branchId, input.warehouseId, input.productId, userId, input.movementType,
        input.quantity, input.unitCost, (input.quantity * input.unitCost),
        input.referenceDocument || null, input.reason || null,
      ]
    );
    return { id, ...input };
  }

  /**
   * Obtiene el Kardex detallado con modelo físico o valorado, soporte multimoneda y jerarquía
   */
  static async getKardex(companyId: string, filters: KardexFilterInput) {
    const params: any[] = [companyId];
    let sql = `
      SELECT 
        im.id, im.branch_id, b.name as branch_name,
        im.warehouse_id, w.name as warehouse_name,
        im.product_id, p.sku, p.name as product_name, p.unit_of_measure,
        p.base_price, p.cost_price, p.currency as product_currency,
        p.department_id, d.name as department_name,
        p.group_id, g.name as group_name,
        p.subgroup_id, sg.name as subgroup_name,
        im.movement_type, im.quantity, im.unit_cost, im.total_cost,
        im.previous_stock, im.new_stock, im.reference_document, im.reason,
        im.created_at, u.full_name as user_name
      FROM inventory_movements im
      INNER JOIN products p ON im.product_id = p.id
      INNER JOIN warehouses w ON im.warehouse_id = w.id
      INNER JOIN branches b ON im.branch_id = b.id
      INNER JOIN users u ON im.user_id = u.id
      LEFT JOIN departments d ON p.department_id = d.id
      LEFT JOIN \`groups\` g ON p.group_id = g.id
      LEFT JOIN subgroups sg ON p.subgroup_id = sg.id
      WHERE p.company_id = ?
    `;

    if (filters.branchId) {
      sql += ` AND im.branch_id = ?`;
      params.push(filters.branchId);
    }
    if (filters.warehouseId) {
      sql += ` AND im.warehouse_id = ?`;
      params.push(filters.warehouseId);
    }
    if (filters.productId) {
      sql += ` AND im.product_id = ?`;
      params.push(filters.productId);
    }
    if (filters.departmentId) {
      sql += ` AND p.department_id = ?`;
      params.push(filters.departmentId);
    }
    if (filters.groupId) {
      sql += ` AND p.group_id = ?`;
      params.push(filters.groupId);
    }
    if (filters.subgroupId) {
      sql += ` AND p.subgroup_id = ?`;
      params.push(filters.subgroupId);
    }
    if (filters.movementType) {
      sql += ` AND im.movement_type = ?`;
      params.push(filters.movementType);
    }
    if (filters.startDate) {
      sql += ` AND im.created_at >= ?`;
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      sql += ` AND im.created_at <= ?`;
      params.push(filters.endDate);
    }

    sql += ` ORDER BY im.created_at DESC LIMIT 300`;

    const [rows, rateInfo] = await Promise.all([
      query<any>(sql, params),
      ConfigService.getExchangeRate(companyId),
    ]);

    const bcvRate = Number(rateInfo?.rate) || 1;

    let totalInQty = 0;
    let totalOutQty = 0;
    let totalInCostUSD = 0;
    let totalInCostVES = 0;
    let totalOutCostUSD = 0;
    let totalOutCostVES = 0;
    let totalInPriceUSD = 0;
    let totalInPriceVES = 0;
    let totalOutPriceUSD = 0;
    let totalOutPriceVES = 0;

    for (const r of rows) {
      const qty = Number(r.quantity) || 0;
      const unitCostUSD = Number(r.unit_cost) || 0;
      const totalCostUSD = Number(r.total_cost) || Number((unitCostUSD * qty).toFixed(2));
      const totalCostVES = Number((totalCostUSD * bcvRate).toFixed(2));

      const unitPriceUSD = Number(r.base_price) || 0;
      const totalPriceUSD = Number((unitPriceUSD * qty).toFixed(2));
      const totalPriceVES = Number((totalPriceUSD * bcvRate).toFixed(2));

      if (['IN', 'ADJUST_IN', 'TRANSFER_IN', 'PURCHASE'].includes(r.movement_type)) {
        totalInQty += qty;
        totalInCostUSD += totalCostUSD;
        totalInCostVES += totalCostVES;
        totalInPriceUSD += totalPriceUSD;
        totalInPriceVES += totalPriceVES;
      } else {
        totalOutQty += qty;
        totalOutCostUSD += totalCostUSD;
        totalOutCostVES += totalCostVES;
        totalOutPriceUSD += totalPriceUSD;
        totalOutPriceVES += totalPriceVES;
      }
    }

    return {
      movements: rows.map((r) => {
        const qty = Number(r.quantity) || 0;
        const unitCostUSD = Number(r.unit_cost) || 0;
        const totalCostUSD = Number(r.total_cost) || Number((unitCostUSD * qty).toFixed(2));
        const unitCostVES = Number((unitCostUSD * bcvRate).toFixed(2));
        const totalCostVES = Number((totalCostUSD * bcvRate).toFixed(2));

        const unitPriceUSD = Number(r.base_price) || 0;
        const totalPriceUSD = Number((unitPriceUSD * qty).toFixed(2));
        const unitPriceVES = Number((unitPriceUSD * bcvRate).toFixed(2));
        const totalPriceVES = Number((totalPriceUSD * bcvRate).toFixed(2));

        const previousStock = Number(r.previous_stock) || 0;
        const newStock = Number(r.new_stock) || 0;

        return {
          id: r.id,
          branchId: r.branch_id,
          branchName: r.branch_name,
          warehouseId: r.warehouse_id,
          warehouseName: r.warehouse_name,
          productId: r.product_id,
          sku: r.sku,
          productName: r.product_name,
          unitOfMeasure: r.unit_of_measure,
          departmentId: r.department_id,
          departmentName: r.department_name || 'Sin departamento',
          groupId: r.group_id,
          groupName: r.group_name || 'Sin grupo',
          subgroupId: r.subgroup_id,
          subgroupName: r.subgroup_name || 'Sin subgrupo',
          movementType: r.movement_type,
          quantity: qty,
          // Costos (USD y VES)
          unitCost: unitCostUSD,
          totalCost: totalCostUSD,
          unitCostUSD,
          totalCostUSD,
          unitCostVES,
          totalCostVES,
          // Precios (USD y VES)
          unitPrice: unitPriceUSD,
          totalPrice: totalPriceUSD,
          unitPriceUSD,
          totalPriceUSD,
          unitPriceVES,
          totalPriceVES,
          // Stock y Valoración de Existencia
          previousStock,
          newStock,
          stockValueUSD: Number((newStock * unitCostUSD).toFixed(2)),
          stockValueVES: Number((newStock * unitCostVES).toFixed(2)),
          referenceDocument: r.reference_document,
          reason: r.reason,
          createdAt: r.created_at,
          userName: r.user_name,
        };
      }),
      summary: {
        totalMovements: rows.length,
        bcvRate,
        model: filters.model || 'physical',
        currency: filters.currency || 'BOTH',
        totalInQty: Number(totalInQty.toFixed(2)),
        totalOutQty: Number(totalOutQty.toFixed(2)),
        netQty: Number((totalInQty - totalOutQty).toFixed(2)),
        totalInCostUSD: Number(totalInCostUSD.toFixed(2)),
        totalInCostVES: Number(totalInCostVES.toFixed(2)),
        totalOutCostUSD: Number(totalOutCostUSD.toFixed(2)),
        totalOutCostVES: Number(totalOutCostVES.toFixed(2)),
        totalInPriceUSD: Number(totalInPriceUSD.toFixed(2)),
        totalInPriceVES: Number(totalInPriceVES.toFixed(2)),
        totalOutPriceUSD: Number(totalOutPriceUSD.toFixed(2)),
        totalOutPriceVES: Number(totalOutPriceVES.toFixed(2)),
        // Para compatibilidad
        totalInValue: Number(totalInCostUSD.toFixed(2)),
        totalOutValue: Number(totalOutCostUSD.toFixed(2)),
      },
    };
  }

  /**
   * Obtiene productos con stock crítico, agotados y sobre-stock
   */
  static async getStockAlerts(companyId: string, branchId?: string, warehouseId?: string) {
    const params: any[] = [companyId];
    let sql = `
      SELECT 
        p.id as product_id, p.sku, p.name as product_name, p.unit_of_measure,
        p.min_stock, p.max_stock, p.cost_price, p.base_price,
        w.id as warehouse_id, w.name as warehouse_name,
        b.id as branch_id, b.name as branch_name,
        COALESCE(ps.current_stock, 0) as current_stock,
        COALESCE(ps.reserved_stock, 0) as reserved_stock,
        COALESCE(ps.current_stock, 0) - COALESCE(ps.reserved_stock, 0) as available_stock
      FROM products p
      CROSS JOIN warehouses w
      INNER JOIN branches b ON w.branch_id = b.id
      LEFT JOIN product_stocks ps ON p.id = ps.product_id AND w.id = ps.warehouse_id
      WHERE p.company_id = ? AND p.is_active = 1 AND p.product_type = 'physical'
    `;

    if (branchId) {
      sql += ` AND b.id = ?`;
      params.push(branchId);
    }
    if (warehouseId) {
      sql += ` AND w.id = ?`;
      params.push(warehouseId);
    }

    sql += ` ORDER BY available_stock ASC`;

    const rows = await query<any>(sql, params);

    return rows
      .map((r) => {
        const available = Number(r.available_stock);
        const minStock = Number(r.min_stock);
        const maxStock = Number(r.max_stock);
        const status = determineStockStatus(available, minStock, maxStock);
        const suggestedReorder = calculateSuggestedReorderQuantity(available, minStock, maxStock);

        return {
          productId: r.product_id,
          sku: r.sku,
          productName: r.product_name,
          unitOfMeasure: r.unit_of_measure,
          warehouseId: r.warehouse_id,
          warehouseName: r.warehouse_name,
          branchId: r.branch_id,
          branchName: r.branch_name,
          minStock,
          maxStock,
          costPrice: Number(r.cost_price),
          basePrice: Number(r.base_price),
          currentStock: Number(r.current_stock),
          reservedStock: Number(r.reserved_stock),
          availableStock: available,
          status,
          suggestedReorderQuantity: suggestedReorder,
        };
      })
      .filter((r) => r.status !== 'OPTIMAL');
  }

  /**
   * Registra un ajuste de inventario (Merma / Sobrante / Conteo físico)
   */
  static async createAdjustment(companyId: string, userId: string, data: CreateInventoryAdjustmentInput) {
    return await withTransaction(async (conn) => {
      const now = new Date();
      const prefix = `AJU-${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}`;
      const [countResult]: any = await conn.query(
        `SELECT COUNT(id) as count FROM inventory_adjustments WHERE company_id = ? AND adjustment_number LIKE CONCAT(?, '%')`,
        [companyId, prefix]
      );
      const nextNum = (countResult[0]?.count || 0) + 1;
      const adjustmentNumber = `${prefix}-${nextNum.toString().padStart(4, '0')}`;

      const adjustmentId = crypto.randomUUID();
      let totalCostImpact = 0;

      for (const item of data.items) {
        if (item.movementType === 'ADJUST_IN') {
          totalCostImpact += item.quantity * item.unitCost;
        } else {
          totalCostImpact -= item.quantity * item.unitCost;
        }
      }

      // 1. Insertar primero la cabecera en inventory_adjustments para cumplir con la FK de los items
      await conn.query(
        `INSERT INTO inventory_adjustments (
          id, company_id, branch_id, warehouse_id, user_id,
          adjustment_number, type, total_cost_impact, reason, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPLIED')`,
        [
          adjustmentId,
          companyId,
          data.branchId,
          data.warehouseId,
          userId,
          adjustmentNumber,
          data.type,
          totalCostImpact,
          data.reason,
        ]
      );

      // 2. Procesar existencias e insertar items vinculados al adjustment_id
      for (const item of data.items) {
        const [stockRows]: any = await conn.query(
          `SELECT current_stock FROM product_stocks WHERE product_id = ? AND warehouse_id = ?`,
          [item.productId, data.warehouseId]
        );
        const previousStock = Number(stockRows[0]?.current_stock || 0);
        let newStock = previousStock;

        if (item.movementType === 'ADJUST_IN') {
          newStock = previousStock + item.quantity;
        } else {
          newStock = Math.max(0, previousStock - item.quantity);
        }

        await conn.query(
          `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, last_movement_at)
           VALUES (?, ?, ?, CURRENT_TIMESTAMP())
           ON DUPLICATE KEY UPDATE current_stock = VALUES(current_stock), last_movement_at = CURRENT_TIMESTAMP()`,
          [item.productId, data.warehouseId, newStock]
        );

        const itemId = crypto.randomUUID();
        await conn.query(
          `INSERT INTO inventory_adjustment_items (
            id, adjustment_id, product_id, movement_type, previous_stock,
            quantity, new_stock, unit_cost, total_cost, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            adjustmentId,
            item.productId,
            item.movementType,
            previousStock,
            item.quantity,
            newStock,
            item.unitCost,
            item.quantity * item.unitCost,
            item.notes || null,
          ]
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, total_cost, previous_stock, new_stock,
            reference_document, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP())`,
          [
            crypto.randomUUID(),
            data.branchId,
            data.warehouseId,
            item.productId,
            userId,
            item.movementType,
            item.quantity,
            item.unitCost,
            item.quantity * item.unitCost,
            previousStock,
            newStock,
            adjustmentNumber,
            data.reason,
          ]
        );
      }

      return {
        id: adjustmentId,
        adjustmentNumber,
        type: data.type,
        totalCostImpact,
        itemsCount: data.items.length,
        status: 'APPLIED',
      };
    });
  }

  /**
   * Obtiene el listado de ajustes de inventario realizados
   */
  static async getAdjustmentsHistory(companyId: string, branchId?: string, warehouseId?: string) {
    const params: any[] = [companyId];
    let sql = `
      SELECT 
        ia.id, ia.adjustment_number, ia.type, ia.adjustment_date,
        ia.total_cost_impact, ia.reason, ia.status,
        b.name as branch_name, w.name as warehouse_name, u.full_name as user_name,
        (SELECT COUNT(iai.id) FROM inventory_adjustment_items iai WHERE iai.adjustment_id = ia.id) as items_count
      FROM inventory_adjustments ia
      INNER JOIN branches b ON ia.branch_id = b.id
      INNER JOIN warehouses w ON ia.warehouse_id = w.id
      INNER JOIN users u ON ia.user_id = u.id
      WHERE ia.company_id = ?
    `;

    if (branchId) {
      sql += ` AND ia.branch_id = ?`;
      params.push(branchId);
    }
    if (warehouseId) {
      sql += ` AND ia.warehouse_id = ?`;
      params.push(warehouseId);
    }

    sql += ` ORDER BY ia.adjustment_date DESC LIMIT 50`;

    return await query<any>(sql, params);
  }

  /**
   * Registra un traslado entre depósitos (sale en tránsito del almacén de origen)
   */
  static async createTransfer(companyId: string, userId: string, data: CreateInventoryTransferInput) {
    if (data.originWarehouseId === data.destinationWarehouseId) {
      throw new Error('El depósito de origen no puede ser igual al de destino');
    }

    return await withTransaction(async (conn) => {
      const now = new Date();
      const prefix = `TRS-${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}`;
      const [countResult]: any = await conn.query(
        `SELECT COUNT(id) as count FROM inventory_transfers WHERE company_id = ? AND transfer_number LIKE CONCAT(?, '%')`,
        [companyId, prefix]
      );
      const nextNum = (countResult[0]?.count || 0) + 1;
      const transferNumber = `${prefix}-${nextNum.toString().padStart(4, '0')}`;

      const transferId = crypto.randomUUID();
      let totalCost = 0;

      const validatedItems: {
        productId: string;
        quantity: number;
        unitCost: number;
        currentStock: number;
        newStockOrigin: number;
        notes?: string | null;
      }[] = [];

      for (const item of data.items) {
        const [stockRows]: any = await conn.query(
          `SELECT ps.current_stock, p.cost_price, p.sku, p.name 
           FROM product_stocks ps
           INNER JOIN products p ON ps.product_id = p.id
           WHERE ps.product_id = ? AND ps.warehouse_id = ?`,
          [item.productId, data.originWarehouseId]
        );

        const currentStock = Number(stockRows[0]?.current_stock || 0);
        const unitCost = Number(stockRows[0]?.cost_price || 0);
        const prodSku = stockRows[0]?.sku || '';
        const prodName = stockRows[0]?.name || item.productId;

        if (currentStock < item.quantity) {
          throw new Error(
            `Stock insuficiente para el producto ${prodSku} (${prodName}) en el depósito origen. Disponible: ${currentStock}, Solicitado: ${item.quantity}`
          );
        }

        const newStockOrigin = currentStock - item.quantity;
        totalCost += item.quantity * unitCost;

        validatedItems.push({
          productId: item.productId,
          quantity: item.quantity,
          unitCost,
          currentStock,
          newStockOrigin,
          notes: item.notes || null,
        });
      }

      const isInternal = data.originBranchId === data.destinationBranchId;
      const effectiveTransferType = data.transferType || (isInternal ? 'INTERNAL_WAREHOUSE' : 'BRANCH_TRANSFER');

      const checksumData = `${companyId}:${transferNumber}:${data.originBranchId}:${data.destinationBranchId}:${JSON.stringify(data.items)}`;
      const fileChecksum = crypto.createHash('sha256').update(checksumData).digest('hex');

      // 1. Insertar primero el registro maestro en inventory_transfers (satisface fk_tri_transfer)
      await conn.query(
        `INSERT INTO inventory_transfers (
          id, company_id, transfer_number, origin_branch_id, origin_warehouse_id,
          destination_branch_id, destination_warehouse_id, status, total_items,
          total_cost, shipped_by_user_id, shipped_at, notes,
          carrier_name, carrier_rif, driver_name, driver_id_document,
          vehicle_plate, vehicle_model, security_seal_number, shipping_guide_number,
          estimated_arrival_at, freight_cost, transfer_type, transfer_file_checksum
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'IN_TRANSIT', ?, ?, ?, CURRENT_TIMESTAMP(), ?,
                  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transferId,
          companyId,
          transferNumber,
          data.originBranchId,
          data.originWarehouseId,
          data.destinationBranchId,
          data.destinationWarehouseId,
          data.items.length,
          totalCost,
          userId,
          data.notes || null,
          data.carrierName || null,
          data.carrierRif || null,
          data.driverName || null,
          data.driverIdDocument || null,
          data.vehiclePlate || null,
          data.vehicleModel || null,
          data.securitySealNumber || null,
          data.shippingGuideNumber || null,
          data.estimatedArrivalAt ? new Date(data.estimatedArrivalAt) : null,
          data.freightCost || 0,
          effectiveTransferType,
          fileChecksum,
        ]
      );

      // 2. Insertar los items hijos, actualizar stock y registrar movimientos de salida
      for (const item of validatedItems) {
        await conn.query(
          `UPDATE product_stocks SET current_stock = ?, last_movement_at = CURRENT_TIMESTAMP()
           WHERE product_id = ? AND warehouse_id = ?`,
          [item.newStockOrigin, item.productId, data.originWarehouseId]
        );

        await conn.query(
          `INSERT INTO inventory_transfer_items (
            id, transfer_id, product_id, quantity_sent, unit_cost, notes
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), transferId, item.productId, item.quantity, item.unitCost, item.notes]
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, total_cost, previous_stock, new_stock,
            reference_document, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, 'TRANSFER_OUT', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP())`,
          [
            crypto.randomUUID(),
            data.originBranchId,
            data.originWarehouseId,
            item.productId,
            userId,
            item.quantity,
            item.unitCost,
            item.quantity * item.unitCost,
            item.currentStock,
            item.newStockOrigin,
            transferNumber,
            data.notes || 'Traslado en tránsito a otro depósito',
          ]
        );
      }

      // Si proviene de una solicitud de transferencia/traslado, marcarla como CONVERTED
      if (data.sourceRequestId) {
        await conn.query(
          `UPDATE inventory_transfer_requests
           SET status = 'CONVERTED', converted_transfer_id = ?, updated_at = CURRENT_TIMESTAMP()
           WHERE id = ? AND company_id = ? AND status IN ('PENDING', 'APPROVED')`,
          [transferId, data.sourceRequestId, companyId]
        );
      }

      return {
        id: transferId,
        transferNumber,
        status: 'IN_TRANSIT',
        totalItems: data.items.length,
        totalCost,
        transferFileChecksum: fileChecksum,
      };
    });
  }

  /**
   * Recepciona un traslado en el depósito de destino acreditando el stock y verificando discrepancias
   */
  static async receiveTransfer(companyId: string, userId: string, data: ReceiveInventoryTransferInput) {
    return await withTransaction(async (conn) => {
      const [transferRows]: any = await conn.query(
        `SELECT * FROM inventory_transfers WHERE id = ? AND company_id = ? AND status = 'IN_TRANSIT'`,
        [data.transferId, companyId]
      );

      if (!transferRows || transferRows.length === 0) {
        throw new Error('Traslado no encontrado o no se encuentra en tránsito');
      }

      const transfer = transferRows[0];

      const [items]: any = await conn.query(
        `SELECT * FROM inventory_transfer_items WHERE transfer_id = ?`,
        [transfer.id]
      );

      let totalDiscrepancies = 0;

      for (const item of items) {
        const receivedItem = data.items?.find((i) => i.productId === item.product_id);
        const qtyReceived = receivedItem ? receivedItem.quantityReceived : Number(item.quantity_sent);
        const condition = receivedItem?.conditionStatus || 'OPTIMAL';
        const discrepancy = qtyReceived - Number(item.quantity_sent);
        if (discrepancy !== 0) {
          totalDiscrepancies++;
        }

        const [destStockRows]: any = await conn.query(
          `SELECT current_stock FROM product_stocks WHERE product_id = ? AND warehouse_id = ?`,
          [item.product_id, transfer.destination_warehouse_id]
        );
        const prevDestStock = Number(destStockRows[0]?.current_stock || 0);
        const newDestStock = prevDestStock + qtyReceived;

        await conn.query(
          `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, last_movement_at)
           VALUES (?, ?, ?, CURRENT_TIMESTAMP())
           ON DUPLICATE KEY UPDATE current_stock = VALUES(current_stock), last_movement_at = CURRENT_TIMESTAMP()`,
          [item.product_id, transfer.destination_warehouse_id, newDestStock]
        );

        await conn.query(
          `UPDATE inventory_transfer_items SET 
            quantity_received = ?, 
            discrepancy_quantity = ?, 
            condition_status = ?,
            notes = COALESCE(?, notes)
           WHERE id = ?`,
          [qtyReceived, discrepancy, condition, receivedItem?.notes || null, item.id]
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, total_cost, previous_stock, new_stock,
            reference_document, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, 'TRANSFER_IN', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP())`,
          [
            crypto.randomUUID(),
            transfer.destination_branch_id,
            transfer.destination_warehouse_id,
            item.product_id,
            userId,
            qtyReceived,
            Number(item.unit_cost),
            qtyReceived * Number(item.unit_cost),
            prevDestStock,
            newDestStock,
            transfer.transfer_number,
            data.notes || (discrepancy !== 0 ? `Recepción con discrepancia (${discrepancy > 0 ? '+' : ''}${discrepancy} uds)` : 'Recepción conforme de mercancía trasladada'),
          ]
        );
      }

      const receptionNotes = [
        data.notes || '',
        data.securitySealVerified !== undefined ? `Precinto verificado: ${data.securitySealVerified ? 'CONFORME' : 'VIOLADO / NO COINCIDE'}` : '',
        totalDiscrepancies > 0 ? `Se registraron discrepancias en ${totalDiscrepancies} renglones.` : '',
      ].filter(Boolean).join(' | ');

      await conn.query(
        `UPDATE inventory_transfers SET
          status = 'RECEIVED',
          received_by_user_id = ?,
          received_at = CURRENT_TIMESTAMP(),
          notes = COALESCE(CONCAT(COALESCE(notes, ''), '\n[Recepción]: ', ?), notes)
         WHERE id = ?`,
        [userId, receptionNotes, transfer.id]
      );

      return {
        id: transfer.id,
        transferNumber: transfer.transfer_number,
        status: 'RECEIVED',
        totalDiscrepancies,
      };
    });
  }

  /**
   * Obtiene la lista de traslados entre depósitos y sucursales
   */
  static async getTransfers(
    companyId: string,
    branchId?: string,
    status?: string,
    direction: 'OUTGOING' | 'INCOMING' | 'ALL' = 'ALL'
  ) {
    const params: any[] = [companyId];
    let sql = `
      SELECT 
        it.id, it.transfer_number, it.status, it.total_items, it.total_cost,
        it.shipped_at, it.received_at, it.notes,
        it.carrier_name, it.carrier_rif, it.driver_name, it.driver_id_document,
        it.vehicle_plate, it.vehicle_model, it.security_seal_number, it.shipping_guide_number,
        it.estimated_arrival_at, it.freight_cost, it.transfer_type,
        it.transfer_file_checksum, it.transfer_file_exported_at, it.email_sent_to, it.email_sent_at,
        it.origin_branch_id, it.destination_branch_id,
        ob.name as origin_branch_name, ow.name as origin_warehouse_name,
        db.name as destination_branch_name, dw.name as destination_warehouse_name,
        su.full_name as shipped_by_name, ru.full_name as received_by_name
      FROM inventory_transfers it
      INNER JOIN branches ob ON it.origin_branch_id = ob.id
      INNER JOIN warehouses ow ON it.origin_warehouse_id = ow.id
      INNER JOIN branches db ON it.destination_branch_id = db.id
      INNER JOIN warehouses dw ON it.destination_warehouse_id = dw.id
      INNER JOIN users su ON it.shipped_by_user_id = su.id
      LEFT JOIN users ru ON it.received_by_user_id = ru.id
      WHERE it.company_id = ?
    `;

    if (branchId) {
      if (direction === 'OUTGOING') {
        sql += ` AND it.origin_branch_id = ?`;
        params.push(branchId);
      } else if (direction === 'INCOMING') {
        sql += ` AND it.destination_branch_id = ?`;
        params.push(branchId);
      } else {
        sql += ` AND (it.origin_branch_id = ? OR it.destination_branch_id = ?)`;
        params.push(branchId, branchId);
      }
    }

    if (status && status !== 'ALL') {
      sql += ` AND it.status = ?`;
      params.push(status);
    }

    sql += ` ORDER BY it.created_at DESC LIMIT 100`;

    return await query<any>(sql, params);
  }

  /**
   * Obtiene los datos detallados de un traslado de inventario
   */
  static async getTransferById(companyId: string, transferId: string) {
    const rows = await query<any>(
      `SELECT it.*,
              ob.name as origin_branch_name, ow.name as origin_warehouse_name,
              db.name as destination_branch_name, dw.name as destination_warehouse_name,
              su.full_name as shipped_by_name, ru.full_name as received_by_name
       FROM inventory_transfers it
       INNER JOIN branches ob ON it.origin_branch_id = ob.id
       INNER JOIN warehouses ow ON it.origin_warehouse_id = ow.id
       INNER JOIN branches db ON it.destination_branch_id = db.id
       INNER JOIN warehouses dw ON it.destination_warehouse_id = dw.id
       INNER JOIN users su ON it.shipped_by_user_id = su.id
       LEFT JOIN users ru ON it.received_by_user_id = ru.id
       WHERE it.id = ? AND it.company_id = ?`,
      [transferId, companyId]
    );

    if (rows.length === 0) return null;
    const tr = rows[0];

    const items = await query<any>(
      `SELECT iti.*, p.sku as product_sku, p.name as product_name, p.barcode as product_barcode, p.unit_of_measure
       FROM inventory_transfer_items iti
       INNER JOIN products p ON iti.product_id = p.id
       WHERE iti.transfer_id = ?`,
      [transferId]
    );

    return {
      id: tr.id,
      transferNumber: tr.transfer_number,
      shippedAt: tr.shipped_at ? new Date(tr.shipped_at).toISOString() : new Date().toISOString(),
      receivedAt: tr.received_at ? new Date(tr.received_at).toISOString() : undefined,
      status: tr.status,
      transferType: tr.transfer_type || 'BRANCH_TRANSFER',
      originBranchId: tr.origin_branch_id,
      originBranchName: tr.origin_branch_name,
      originWarehouseId: tr.origin_warehouse_id,
      originWarehouseName: tr.origin_warehouse_name,
      destinationBranchId: tr.destination_branch_id,
      destinationBranchName: tr.destination_branch_name,
      destinationWarehouseId: tr.destination_warehouse_id,
      destinationWarehouseName: tr.destination_warehouse_name,
      shippedByUserName: tr.shipped_by_name,
      receivedByUserName: tr.received_by_name || undefined,
      notes: tr.notes || undefined,
      carrierName: tr.carrier_name || undefined,
      carrierRif: tr.carrier_rif || undefined,
      driverName: tr.driver_name || undefined,
      driverIdDocument: tr.driver_id_document || undefined,
      vehiclePlate: tr.vehicle_plate || undefined,
      vehicleModel: tr.vehicle_model || undefined,
      securitySealNumber: tr.security_seal_number || undefined,
      shippingGuideNumber: tr.shipping_guide_number || undefined,
      estimatedArrivalAt: tr.estimated_arrival_at ? new Date(tr.estimated_arrival_at).toISOString() : undefined,
      freightCost: Number(tr.freight_cost || 0),
      transferFileChecksum: tr.transfer_file_checksum || undefined,
      transferFileExportedAt: tr.transfer_file_exported_at ? new Date(tr.transfer_file_exported_at).toISOString() : undefined,
      emailSentTo: tr.email_sent_to || undefined,
      emailSentAt: tr.email_sent_at ? new Date(tr.email_sent_at).toISOString() : undefined,
      totalItems: Number(tr.total_items || items.length),
      totalCost: Number(tr.total_cost || 0),
      items: items.map((i: any) => ({
        id: i.id,
        productId: i.product_id,
        productSku: i.product_sku,
        productBarcode: i.product_barcode,
        productName: i.product_name,
        unitOfMeasure: i.unit_of_measure || 'UND',
        quantitySent: Number(i.quantity_sent || 0),
        quantityReceived: i.quantity_received != null ? Number(i.quantity_received) : undefined,
        discrepancyQuantity: Number(i.discrepancy_quantity || 0),
        conditionStatus: i.condition_status || 'OPTIMAL',
        unitCost: Number(i.unit_cost || 0),
        notes: i.notes || undefined,
      })),
    };
  }

  /**
   * Genera el archivo/paquete de intercambio oficial (.ero / .json) para enviar a la sucursal receptora
   */
  static async exportTransferPackage(companyId: string, transferId: string) {
    const tr = await this.getTransferById(companyId, transferId);
    if (!tr) {
      throw new Error('Traslado no encontrado');
    }

    const packageData = {
      formatVersion: '1.0',
      transferNumber: tr.transferNumber,
      companyId,
      originBranch: {
        id: tr.originBranchId,
        name: tr.originBranchName,
      },
      originWarehouse: {
        id: tr.originWarehouseId,
        name: tr.originWarehouseName,
      },
      destinationBranch: {
        id: tr.destinationBranchId,
        name: tr.destinationBranchName,
      },
      destinationWarehouse: {
        id: tr.destinationWarehouseId,
        name: tr.destinationWarehouseName,
      },
      transitInfo: {
        carrierName: tr.carrierName || null,
        carrierRif: tr.carrierRif || null,
        driverName: tr.driverName || null,
        driverIdDocument: tr.driverIdDocument || null,
        vehiclePlate: tr.vehiclePlate || null,
        vehicleModel: tr.vehicleModel || null,
        securitySealNumber: tr.securitySealNumber || null,
        shippingGuideNumber: tr.shippingGuideNumber || null,
        estimatedArrivalAt: tr.estimatedArrivalAt || null,
        freightCost: tr.freightCost || 0,
      },
      items: tr.items.map((i) => ({
        sku: i.productSku,
        barcode: i.productBarcode || null,
        productName: i.productName,
        unitOfMeasure: i.unitOfMeasure,
        quantitySent: i.quantitySent,
        unitCost: i.unitCost,
        notes: i.notes || null,
      })),
      totalItems: tr.totalItems,
      totalCost: tr.totalCost,
      exportedAt: new Date().toISOString(),
    };

    const checksumContent = `${companyId}:${tr.transferNumber}:${JSON.stringify(packageData.items)}:${packageData.exportedAt}`;
    const checksum = crypto.createHash('sha256').update(checksumContent).digest('hex');

    const fullPackage = {
      ...packageData,
      checksum,
    };

    // Actualizar metadata de exportación en BD
    await query(
      `UPDATE inventory_transfers SET 
        transfer_file_checksum = ?,
        transfer_file_exported_at = CURRENT_TIMESTAMP()
       WHERE id = ?`,
      [checksum, transferId]
    );

    return fullPackage;
  }

  /**
   * Carga e importa el archivo (.ero / .json) en la sucursal receptora
   */
  static async importTransferPackage(
    companyId: string,
    userId: string,
    pkg: any,
    targetWarehouseId?: string
  ) {
    if (!pkg || !pkg.transferNumber || !Array.isArray(pkg.items) || pkg.items.length === 0) {
      throw new Error('El archivo no contiene un paquete de transferencia válido');
    }

    return await withTransaction(async (conn) => {
      // 1. Validar si ya existe este número de transferencia en la empresa
      const [existingRows]: any = await conn.query(
        `SELECT id, status, destination_branch_id, destination_warehouse_id 
         FROM inventory_transfers 
         WHERE company_id = ? AND transfer_number = ?`,
        [companyId, pkg.transferNumber]
      );

      let transferId: string;
      const destinationWarehouseId = targetWarehouseId || pkg.destinationWarehouse?.id;

      if (existingRows.length > 0) {
        const existing = existingRows[0];
        transferId = existing.id;

        if (existing.status === 'RECEIVED') {
          throw new Error(`La transferencia ${pkg.transferNumber} ya fue recibida y asentada previamente en el inventario.`);
        }

        // Si se especificó un almacén destino alternativo para la recepción, actualizarlo
        if (targetWarehouseId && targetWarehouseId !== existing.destination_warehouse_id) {
          await conn.query(
            `UPDATE inventory_transfers SET destination_warehouse_id = ? WHERE id = ?`,
            [targetWarehouseId, transferId]
          );
        }
      } else {
        // La transferencia proviene de una sucursal con BD externa o archivo fuera de línea: crear registro entrante
        transferId = crypto.randomUUID();

        // Validar y vincular productos locales por SKU o código de barras
        let totalCost = 0;
        const matchedItems: { productId: string; quantity: number; unitCost: number; notes: string | null }[] = [];

        for (const item of pkg.items) {
          const [prodRows]: any = await conn.query(
            `SELECT id, cost_price FROM products WHERE company_id = ? AND (sku = ? OR (barcode = ? AND barcode IS NOT NULL)) LIMIT 1`,
            [companyId, item.sku, item.barcode || item.sku]
          );

          if (!prodRows || prodRows.length === 0) {
            throw new Error(`El producto con SKU '${item.sku}' (${item.productName}) no existe en el catálogo de esta sucursal.`);
          }

          const localProduct = prodRows[0];
          const unitCost = Number(item.unitCost || localProduct.cost_price || 0);
          totalCost += item.quantitySent * unitCost;

          matchedItems.push({
            productId: localProduct.id,
            quantity: item.quantitySent,
            unitCost,
            notes: item.notes || null,
          });
        }

        // Insertar transferencia entrante en tránsito
        await conn.query(
          `INSERT INTO inventory_transfers (
            id, company_id, transfer_number, origin_branch_id, origin_warehouse_id,
            destination_branch_id, destination_warehouse_id, status, total_items,
            total_cost, shipped_by_user_id, shipped_at, notes,
            carrier_name, carrier_rif, driver_name, driver_id_document,
            vehicle_plate, vehicle_model, security_seal_number, shipping_guide_number,
            estimated_arrival_at, freight_cost, transfer_type, transfer_file_checksum
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'IN_TRANSIT', ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BRANCH_TRANSFER', ?)`,
          [
            transferId,
            companyId,
            pkg.transferNumber,
            pkg.originBranch?.id || null,
            pkg.originWarehouse?.id || null,
            pkg.destinationBranch?.id || null,
            destinationWarehouseId,
            matchedItems.length,
            totalCost,
            userId,
            pkg.exportedAt ? new Date(pkg.exportedAt) : new Date(),
            `Importado desde archivo ${pkg.transferNumber}`,
            pkg.transitInfo?.carrierName || null,
            pkg.transitInfo?.carrierRif || null,
            pkg.transitInfo?.driverName || null,
            pkg.transitInfo?.driverIdDocument || null,
            pkg.transitInfo?.vehiclePlate || null,
            pkg.transitInfo?.vehicleModel || null,
            pkg.transitInfo?.securitySealNumber || null,
            pkg.transitInfo?.shippingGuideNumber || null,
            pkg.transitInfo?.estimatedArrivalAt ? new Date(pkg.transitInfo.estimatedArrivalAt) : null,
            pkg.transitInfo?.freightCost || 0,
            pkg.checksum || null,
          ]
        );

        // Insertar renglones de transferencia
        for (const mi of matchedItems) {
          await conn.query(
            `INSERT INTO inventory_transfer_items (
              id, transfer_id, product_id, quantity_sent, unit_cost, notes
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [crypto.randomUUID(), transferId, mi.productId, mi.quantity, mi.unitCost, mi.notes]
          );
        }
      }

      return await this.getTransferById(companyId, transferId);
    });
  }

  /**
   * Registra el envío por correo electrónico de la transferencia a la sucursal destino
   */
  static async sendTransferEmail(
    companyId: string,
    transferId: string,
    recipientEmail: string,
    notes?: string
  ) {
    const tr = await this.getTransferById(companyId, transferId);
    if (!tr) throw new Error('Traslado no encontrado');

    await query(
      `UPDATE inventory_transfers SET 
        email_sent_to = ?,
        email_sent_at = CURRENT_TIMESTAMP()
       WHERE id = ?`,
      [recipientEmail, transferId]
    );

    return {
      success: true,
      transferNumber: tr.transferNumber,
      recipientEmail,
      sentAt: new Date().toISOString(),
      message: `Paquete de transferencia ${tr.transferNumber} enviado a ${recipientEmail}`,
    };
  }

  /**
   * Obtiene los datos detallados de un ajuste de inventario para comprobante PDF
   */
  static async getAdjustmentById(companyId: string, adjustmentId: string) {
    const rows = await query<any>(
      `SELECT ia.*, b.name as branch_name, w.name as warehouse_name, u.full_name as user_name
       FROM inventory_adjustments ia
       INNER JOIN branches b ON ia.branch_id = b.id
       INNER JOIN warehouses w ON ia.warehouse_id = w.id
       INNER JOIN users u ON ia.user_id = u.id
       WHERE ia.id = ? AND ia.company_id = ?`,
      [adjustmentId, companyId]
    );

    if (rows.length === 0) return null;
    const adj = rows[0];

    const items = await query<any>(
      `SELECT iai.*, p.sku as product_sku, p.name as product_name
       FROM inventory_adjustment_items iai
       INNER JOIN products p ON iai.product_id = p.id
       WHERE iai.adjustment_id = ?`,
      [adjustmentId]
    );

    return {
      adjustmentNumber: adj.adjustment_number,
      adjustmentDate: adj.adjustment_date ? new Date(adj.adjustment_date).toISOString() : new Date().toISOString(),
      type: adj.type,
      reason: adj.reason,
      status: adj.status,
      branchName: adj.branch_name,
      warehouseName: adj.warehouse_name,
      userName: adj.user_name,
      totalCostImpact: Number(adj.total_cost_impact || 0),
      items: items.map((i: any) => ({
        productSku: i.product_sku,
        productName: i.product_name,
        movementType: i.movement_type,
        previousStock: Number(i.previous_stock || 0),
        quantity: Number(i.quantity || 0),
        newStock: Number(i.new_stock || 0),
        unitCost: Number(i.unit_cost || 0),
        totalCost: Number(i.total_cost || 0),
        notes: i.notes || undefined,
      })),
    };
  }

  // ==========================================
  // SOLICITUDES DE TRASLADO Y TRANSFERENCIA
  // ==========================================

  static async getTransferRequests(
    companyId: string,
    filters: { status?: string; requestType?: string } = {}
  ) {
    const params: any[] = [companyId];
    let where = `WHERE r.company_id = ?`;

    if (filters.status && filters.status !== 'ALL') {
      where += ` AND r.status = ?`;
      params.push(filters.status);
    }
    if (filters.requestType && filters.requestType !== 'ALL') {
      where += ` AND r.request_type = ?`;
      params.push(filters.requestType);
    }

    const rows = await query<any>(
      `SELECT r.id, r.request_number as requestNumber, r.request_type as requestType,
              r.origin_branch_id as originBranchId, ob.name as originBranchName,
              r.origin_warehouse_id as originWarehouseId, ow.name as originWarehouseName,
              r.destination_branch_id as destinationBranchId, db.name as destinationBranchName,
              r.destination_warehouse_id as destinationWarehouseId, dw.name as destinationWarehouseName,
              r.priority, r.status, r.converted_transfer_id as convertedTransferId,
              t.transfer_number as convertedTransferNumber,
              r.notes, r.created_at as createdAt, u.full_name as requestedByName
       FROM inventory_transfer_requests r
       INNER JOIN branches ob ON r.origin_branch_id = ob.id
       INNER JOIN warehouses ow ON r.origin_warehouse_id = ow.id
       INNER JOIN branches db ON r.destination_branch_id = db.id
       INNER JOIN warehouses dw ON r.destination_warehouse_id = dw.id
       INNER JOIN users u ON r.requested_by_user_id = u.id
       LEFT JOIN inventory_transfers t ON r.converted_transfer_id = t.id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT 150`,
      params
    );

    if (rows.length === 0) return [];

    const reqIds = rows.map((r: any) => r.id);
    const placeholders = reqIds.map(() => '?').join(',');
    const itemRows = await query<any>(
      `SELECT ri.id, ri.request_id as requestId, ri.product_id as productId,
              p.sku as productSku, p.name as productName, p.unit_of_measure as unitOfMeasure,
              ri.quantity_requested as quantityRequested, ri.notes,
              COALESCE(ps.current_stock, 0) as originAvailableStock
       FROM inventory_transfer_request_items ri
       INNER JOIN inventory_transfer_requests r ON ri.request_id = r.id
       INNER JOIN products p ON ri.product_id = p.id
       LEFT JOIN product_stocks ps ON ps.product_id = ri.product_id AND ps.warehouse_id = r.origin_warehouse_id
       WHERE ri.request_id IN (${placeholders})`,
      reqIds
    );

    const itemsByReq = new Map<string, any[]>();
    for (const item of itemRows) {
      const list = itemsByReq.get(item.requestId) || [];
      list.push({
        ...item,
        quantityRequested: Number(item.quantityRequested),
        originAvailableStock: Number(item.originAvailableStock || 0),
      });
      itemsByReq.set(item.requestId, list);
    }

    return rows.map((r: any) => ({
      ...r,
      items: itemsByReq.get(r.id) || [],
    }));
  }

  static async createTransferRequest(
    companyId: string,
    userId: string,
    data: CreateTransferRequestInput
  ) {
    if (data.originWarehouseId === data.destinationWarehouseId) {
      throw new Error('El depósito origen y el depósito destino no pueden ser iguales');
    }

    return await withTransaction(async (conn) => {
      const isInternal = data.originBranchId === data.destinationBranchId;
      const requestType = data.requestType || (isInternal ? 'INTERNAL_WAREHOUSE' : 'BRANCH_TRANSFER');
      const prefix = requestType === 'INTERNAL_WAREHOUSE' ? 'SOL-DEP' : 'SOL-SUC';

      const [countRows]: any = await conn.query(
        `SELECT COUNT(id) as cnt FROM inventory_transfer_requests WHERE company_id = ? AND request_number LIKE CONCAT(?, '%')`,
        [companyId, prefix]
      );
      const nextNum = Number(countRows[0]?.cnt || 0) + 1;
      const requestNumber = `${prefix}-${String(nextNum).padStart(4, '0')}`;
      const requestId = crypto.randomUUID();

      await conn.query(
        `INSERT INTO inventory_transfer_requests (
          id, company_id, request_number, request_type,
          origin_branch_id, origin_warehouse_id,
          destination_branch_id, destination_warehouse_id,
          requested_by_user_id, priority, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
        [
          requestId,
          companyId,
          requestNumber,
          requestType,
          data.originBranchId,
          data.originWarehouseId,
          data.destinationBranchId,
          data.destinationWarehouseId,
          userId,
          data.priority,
          data.notes || null,
        ]
      );

      for (const item of data.items) {
        await conn.query(
          `INSERT INTO inventory_transfer_request_items (id, request_id, product_id, quantity_requested, notes)
           VALUES (?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), requestId, item.productId, item.quantityRequested, item.notes || null]
        );
      }

      return { id: requestId, requestNumber, requestType, status: 'PENDING' };
    });
  }

  static async cancelTransferRequest(companyId: string, requestId: string) {
    const rows = await query<any>(
      `SELECT id, status FROM inventory_transfer_requests WHERE id = ? AND company_id = ?`,
      [requestId, companyId]
    );
    if (rows.length === 0) throw new Error('Solicitud no encontrada');
    if (rows[0].status !== 'PENDING' && rows[0].status !== 'APPROVED') {
      throw new Error('Solo se pueden anular solicitudes pendientes');
    }

    await query(
      `UPDATE inventory_transfer_requests SET status = 'CANCELLED' WHERE id = ? AND company_id = ?`,
      [requestId, companyId]
    );
    return { id: requestId, status: 'CANCELLED' };
  }

  // ==========================================
  // PRODUCTOS COMPUESTOS (RECETAS) & ADICIONALES
  // ==========================================
  static async getProductRecipe(companyId: string, parentProductId: string) {
    const rows = await query<any>(
      `SELECT pr.id, pr.parent_product_id as parentProductId, pr.ingredient_product_id as ingredientProductId,
              pr.quantity, pr.unit_of_measure as unitOfMeasure, pr.notes, pr.sort_order as sortOrder,
              ing.sku as ingredientSku, ing.name as ingredientName,
              ing.unit_of_measure as ingredientBaseUnit, ing.cost_price as ingredientCostPrice,
              ing.base_price as ingredientBasePrice
       FROM product_recipes pr
       INNER JOIN products ing ON ing.id = pr.ingredient_product_id
       WHERE pr.company_id = ? AND pr.parent_product_id = ?
       ORDER BY pr.sort_order ASC, ing.name ASC`,
      [companyId, parentProductId]
    );

    return rows.map((r: any) => {
      const qty = Number(r.quantity);
      const convertedQty = convertUnitQuantity(qty, r.unitOfMeasure, r.ingredientBaseUnit);
      const unitCost = Number(r.ingredientCostPrice || 0);
      const unitSale = Number(r.ingredientBasePrice || 0);
      return {
        ...r,
        quantity: qty,
        ingredientCostPrice: unitCost,
        ingredientBasePrice: unitSale,
        convertedQuantity: convertedQty,
        lineCostUsd: Number((convertedQty * unitCost).toFixed(4)),
        lineSaleUsd: Number((convertedQty * unitSale).toFixed(4)),
      };
    });
  }

  static async saveProductRecipe(companyId: string, parentProductId: string, input: SaveProductRecipeInput) {
    const businessRules = await ConfigService.getBusinessRules(companyId);
    const costSource = businessRules.compositeCostSource || 'COST_PRICE';

    return withTransaction(async (conn) => {
      const [prodRows]: any = await conn.query(
        `SELECT p.id, p.product_type, p.base_price,
                COALESCE(p.profit_margin, sg.profit_margin, g.profit_margin, d.profit_margin, 0) as hierarchy_margin
         FROM products p
         LEFT JOIN departments d ON p.department_id = d.id
         LEFT JOIN \`groups\` g ON p.group_id = g.id
         LEFT JOIN subgroups sg ON p.subgroup_id = sg.id
         WHERE p.id = ? AND p.company_id = ?`,
        [parentProductId, companyId]
      );
      if (prodRows.length === 0) {
        throw new Error('Producto compuesto no encontrado');
      }

      for (const item of input.items) {
        if (item.ingredientProductId === parentProductId) {
          throw new Error('Un producto compuesto no puede incluirse a sí mismo como ingrediente');
        }
      }

      await conn.query(
        `DELETE FROM product_recipes WHERE company_id = ? AND parent_product_id = ?`,
        [companyId, parentProductId]
      );

      let totalRecipeCost = 0;
      for (let idx = 0; idx < input.items.length; idx++) {
        const item = input.items[idx];
        await conn.query(
          `INSERT INTO product_recipes (
            id, company_id, parent_product_id, ingredient_product_id, quantity, unit_of_measure, notes, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            companyId,
            parentProductId,
            item.ingredientProductId,
            item.quantity,
            item.unitOfMeasure.trim().toUpperCase(),
            item.notes || null,
            item.sortOrder ?? idx,
          ]
        );

        const [ingRows]: any = await conn.query(
          `SELECT unit_of_measure, cost_price, base_price FROM products WHERE id = ?`,
          [item.ingredientProductId]
        );
        if (ingRows.length > 0) {
          const ing = ingRows[0];
          const convQty = convertUnitQuantity(item.quantity, item.unitOfMeasure, ing.unit_of_measure);
          const unitVal = costSource === 'SALE_PRICE' ? Number(ing.base_price || 0) : Number(ing.cost_price || 0);
          totalRecipeCost += convQty * unitVal;
        }
      }

      if (input.items.length > 0) {
        const roundedCost = Number(totalRecipeCost.toFixed(4));
        const hierarchyMargin = Number(prodRows[0].hierarchy_margin || 0);
        const computedBasePrice =
          hierarchyMargin > 0
            ? Number((roundedCost * (1 + hierarchyMargin / 100)).toFixed(4))
            : Number(prodRows[0].base_price || 0) > 0
              ? Number(prodRows[0].base_price)
              : roundedCost;

        await conn.query(
          `UPDATE products SET cost_price = ?, base_price = ?, updated_at = NOW() WHERE id = ? AND company_id = ?`,
          [roundedCost, computedBasePrice, parentProductId, companyId]
        );
      }

      return this.getProductRecipe(companyId, parentProductId);
    });
  }

  static async getAddons(companyId: string, activeOnly = false) {
    const activeClause = activeOnly ? 'AND a.is_active = 1' : '';
    const rows = await query<any>(
      `SELECT a.id, a.company_id as companyId, a.name, a.description,
              a.price_usd as priceUsd, a.currency,
              a.ingredient_product_id as ingredientProductId,
              a.ingredient_quantity as ingredientQuantity,
              a.ingredient_unit_of_measure as ingredientUnitOfMeasure,
              a.is_active as isActive,
              ing.sku as ingredientSku, ing.name as ingredientName,
              ing.unit_of_measure as ingredientBaseUnit
       FROM product_addons a
       LEFT JOIN products ing ON ing.id = a.ingredient_product_id
       WHERE a.company_id = ? ${activeClause}
       ORDER BY a.name ASC`,
      [companyId]
    );

    return rows.map((r: any) => ({
      ...r,
      priceUsd: Number(r.priceUsd || 0),
      ingredientQuantity: r.ingredientQuantity !== null ? Number(r.ingredientQuantity) : null,
      isActive: Boolean(r.isActive !== 0 && r.isActive !== false),
    }));
  }

  static async createAddon(companyId: string, input: ProductAddonInput) {
    const id = crypto.randomUUID();
    await query(
      `INSERT INTO product_addons (
        id, company_id, name, description, price_usd, currency,
        ingredient_product_id, ingredient_quantity, ingredient_unit_of_measure, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        companyId,
        input.name.trim(),
        input.description || null,
        input.priceUsd ?? 0,
        input.currency || 'USD',
        input.ingredientProductId || null,
        input.ingredientQuantity ?? null,
        input.ingredientUnitOfMeasure ? input.ingredientUnitOfMeasure.trim().toUpperCase() : null,
        input.isActive !== false ? 1 : 0,
      ]
    );
    const list = await this.getAddons(companyId);
    return list.find((a: any) => a.id === id);
  }

  static async updateAddon(companyId: string, id: string, input: UpdateProductAddonInput) {
    const rows = await query<any>(
      `SELECT * FROM product_addons WHERE id = ? AND company_id = ?`,
      [id, companyId]
    );
    if (rows.length === 0) throw new Error('Adicional no encontrado');
    const cur = rows[0];

    const name = input.name !== undefined ? input.name.trim() : cur.name;
    const description = input.description !== undefined ? input.description : cur.description;
    const priceUsd = input.priceUsd !== undefined ? input.priceUsd : cur.price_usd;
    const currency = input.currency !== undefined ? input.currency : cur.currency;
    const ingredientProductId =
      input.ingredientProductId !== undefined ? input.ingredientProductId || null : cur.ingredient_product_id;
    const ingredientQuantity =
      input.ingredientQuantity !== undefined ? input.ingredientQuantity ?? null : cur.ingredient_quantity;
    const ingredientUnitOfMeasure =
      input.ingredientUnitOfMeasure !== undefined
        ? input.ingredientUnitOfMeasure
          ? input.ingredientUnitOfMeasure.trim().toUpperCase()
          : null
        : cur.ingredient_unit_of_measure;
    const isActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : cur.is_active;

    await query(
      `UPDATE product_addons
       SET name = ?, description = ?, price_usd = ?, currency = ?,
           ingredient_product_id = ?, ingredient_quantity = ?, ingredient_unit_of_measure = ?,
           is_active = ?, updated_at = NOW()
       WHERE id = ? AND company_id = ?`,
      [
        name,
        description,
        priceUsd,
        currency,
        ingredientProductId,
        ingredientQuantity,
        ingredientUnitOfMeasure,
        isActive,
        id,
        companyId,
      ]
    );
    const list = await this.getAddons(companyId);
    return list.find((a: any) => a.id === id);
  }

  static async deleteAddon(companyId: string, id: string) {
    await query(`DELETE FROM product_addon_assignments WHERE addon_id = ? AND company_id = ?`, [id, companyId]);
    await query(`DELETE FROM product_addons WHERE id = ? AND company_id = ?`, [id, companyId]);
    return { deleted: true };
  }

  static async getProductAddons(companyId: string, productId: string) {
    const rows = await query<any>(
      `SELECT paa.id as assignmentId, paa.product_id as productId, paa.addon_id as addonId,
              paa.override_price_usd as overridePriceUsd, paa.is_required as isRequired,
              paa.max_quantity as maxQuantity, paa.sort_order as sortOrder,
              a.name, a.description, a.price_usd as basePriceUsd, a.currency,
              a.ingredient_product_id as ingredientProductId,
              a.ingredient_quantity as ingredientQuantity,
              a.ingredient_unit_of_measure as ingredientUnitOfMeasure
       FROM product_addon_assignments paa
       INNER JOIN product_addons a ON a.id = paa.addon_id
       WHERE paa.company_id = ? AND paa.product_id = ? AND a.is_active = 1
       ORDER BY paa.sort_order ASC, a.name ASC`,
      [companyId, productId]
    );

    return rows.map((r: any) => ({
      ...r,
      basePriceUsd: Number(r.basePriceUsd || 0),
      overridePriceUsd: r.overridePriceUsd !== null ? Number(r.overridePriceUsd) : null,
      priceUsd: Number(r.overridePriceUsd !== null ? r.overridePriceUsd : r.basePriceUsd || 0),
      isRequired: Boolean(r.isRequired !== 0 && r.isRequired !== false),
      maxQuantity: Number(r.maxQuantity || 1),
      sortOrder: Number(r.sortOrder || 0),
    }));
  }

  static async assignProductAddons(companyId: string, productId: string, input: AssignProductAddonsInput) {
    return withTransaction(async (conn) => {
      await conn.query(
        `DELETE FROM product_addon_assignments WHERE company_id = ? AND product_id = ?`,
        [companyId, productId]
      );

      for (let idx = 0; idx < input.addons.length; idx++) {
        const item = input.addons[idx];
        await conn.query(
          `INSERT INTO product_addon_assignments (
            id, company_id, product_id, addon_id, override_price_usd, is_required, max_quantity, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            companyId,
            productId,
            item.addonId,
            item.overridePriceUsd ?? null,
            item.isRequired ? 1 : 0,
            item.maxQuantity ?? 1,
            item.sortOrder ?? idx,
          ]
        );
      }

      return this.getProductAddons(companyId, productId);
    });
  }
}
