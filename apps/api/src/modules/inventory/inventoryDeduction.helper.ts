import crypto from 'crypto';
import { convertUnitQuantity, SelectedAddonItem } from '@ero/shared';

export interface DeductSaleStockParams {
  companyId: string;
  branchId: string;
  warehouseId: string;
  userId: string;
  productId: string;
  quantity: number;
  multiplier?: number;
  soldUnitOfMeasure?: string | null;
  addons?: SelectedAddonItem[];
  referenceDocument: string;
  reasonPrefix?: string;
  movementType?: 'SALE' | 'OUT';
  releaseReserved?: boolean;
  visitedProductIds?: Set<string>;
}

/**
 * Descuenta inventario de un producto vendido, resolviendo automáticamente:
 * 1) Recetas de productos compuestos (kit / product_recipes) con conversión de unidad de medida.
 * 2) Conversión de unidad de medida si se vende en otra unidad compatible (ej. GR -> KG, ML -> LT).
 * 3) Consumo de ingredientes vinculados a los adicionales seleccionados.
 */
export async function deductSaleStockWithRecipesAndAddons(
  conn: any,
  params: DeductSaleStockParams
): Promise<{ totalCostUsd: number }> {
  const {
    companyId,
    branchId,
    warehouseId,
    userId,
    productId,
    quantity,
    multiplier = 1,
    soldUnitOfMeasure,
    addons = [],
    referenceDocument,
    reasonPrefix = 'Venta',
    movementType = 'SALE',
    releaseReserved = false,
  } = params;

  const visited = params.visitedProductIds ? new Set(params.visitedProductIds) : new Set<string>();
  if (visited.has(productId)) {
    return { totalCostUsd: 0 };
  }
  visited.add(productId);

  const [prodRows]: any = await conn.query(
    `SELECT id, name, product_type, tracks_inventory, unit_of_measure, cost_price
     FROM products
     WHERE id = ?`,
    [productId]
  );
  if (!prodRows || prodRows.length === 0) {
    return { totalCostUsd: 0 };
  }

  const prod = prodRows[0];
  const baseQty = Number(quantity) * Number(multiplier || 1);
  let totalCostUsd = 0;

  // Verificar si tiene receta (componentes)
  const [recipeRows]: any = await conn.query(
    `SELECT pr.ingredient_product_id, pr.quantity, pr.unit_of_measure,
            ing.name as ingredient_name, ing.product_type as ingredient_type,
            ing.tracks_inventory as ingredient_tracks_inventory,
            ing.unit_of_measure as ingredient_uom, ing.cost_price as ingredient_cost_price
     FROM product_recipes pr
     INNER JOIN products ing ON ing.id = pr.ingredient_product_id
     WHERE pr.parent_product_id = ? AND pr.company_id = ?
     ORDER BY pr.sort_order ASC`,
    [productId, companyId]
  );

  if (recipeRows && recipeRows.length > 0) {
    // Producto compuesto: descontar cada ingrediente de la receta convertido a su unidad base
    for (const ing of recipeRows) {
      const recipeNeeded = Number(ing.quantity) * baseQty;
      const convertedQty = convertUnitQuantity(recipeNeeded, ing.unit_of_measure, ing.ingredient_uom);

      if (ing.ingredient_type === 'kit' && !visited.has(ing.ingredient_product_id)) {
        const subResult = await deductSaleStockWithRecipesAndAddons(conn, {
          companyId,
          branchId,
          warehouseId,
          userId,
          productId: ing.ingredient_product_id,
          quantity: convertedQty,
          multiplier: 1,
          soldUnitOfMeasure: ing.ingredient_uom,
          addons: [],
          referenceDocument,
          reasonPrefix: `${reasonPrefix} (Sub-receta ${prod.name})`,
          movementType,
          releaseReserved,
          visitedProductIds: visited,
        });
        totalCostUsd += subResult.totalCostUsd;
        continue;
      }

      const ingTracks = Boolean(
        ing.ingredient_tracks_inventory !== 0 && ing.ingredient_tracks_inventory !== false
      );
      const ingUnitCost = Number(ing.ingredient_cost_price || 0);
      totalCostUsd += convertedQty * ingUnitCost;

      if (ingTracks && warehouseId && convertedQty > 0) {
        await applyStockDeduction(
          conn,
          warehouseId,
          ing.ingredient_product_id,
          convertedQty,
          releaseReserved
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, reference_document, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            branchId,
            warehouseId,
            ing.ingredient_product_id,
            userId,
            movementType,
            convertedQty,
            ingUnitCost,
            referenceDocument,
            `${reasonPrefix}: ${referenceDocument} | Receta del producto "${prod.name}" (${recipeNeeded} ${ing.unit_of_measure} -> ${convertedQty} ${ing.ingredient_uom})`,
          ]
        );
      }
    }
  } else {
    // Producto simple / físico
    const tracksInventory = Boolean(prod.tracks_inventory !== 0 && prod.tracks_inventory !== false);
    const unitCost = Number(prod.cost_price || 0);
    const convertedQty = convertUnitQuantity(
      baseQty,
      soldUnitOfMeasure || prod.unit_of_measure,
      prod.unit_of_measure
    );
    totalCostUsd += convertedQty * unitCost;

    if (tracksInventory && warehouseId && convertedQty > 0) {
      await applyStockDeduction(conn, warehouseId, productId, convertedQty, releaseReserved);

      const uomNote =
        soldUnitOfMeasure && soldUnitOfMeasure.toUpperCase() !== String(prod.unit_of_measure).toUpperCase()
          ? ` (${baseQty} ${soldUnitOfMeasure} -> ${convertedQty} ${prod.unit_of_measure})`
          : multiplier > 1
            ? ` (${quantity} pres. x ${multiplier} un)`
            : '';

      await conn.query(
        `INSERT INTO inventory_movements (
          id, branch_id, warehouse_id, product_id, user_id, movement_type,
          quantity, unit_cost, reference_document, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          branchId,
          warehouseId,
          productId,
          userId,
          movementType,
          convertedQty,
          unitCost,
          referenceDocument,
          `${reasonPrefix}: ${referenceDocument}${uomNote}`,
        ]
      );
    }
  }

  // Descontar ingredientes vinculados a adicionales seleccionados
  if (addons && addons.length > 0 && warehouseId) {
    for (const selected of addons) {
      const [addonRows]: any = await conn.query(
        `SELECT a.id, a.name, a.ingredient_product_id, a.ingredient_quantity, a.ingredient_unit_of_measure,
                ing.tracks_inventory as ingredient_tracks_inventory,
                ing.unit_of_measure as ingredient_uom, ing.cost_price as ingredient_cost_price
         FROM product_addons a
         LEFT JOIN products ing ON ing.id = a.ingredient_product_id
         WHERE a.id = ? AND a.company_id = ?`,
        [selected.addonId, companyId]
      );
      if (!addonRows || addonRows.length === 0) continue;
      const addonRow = addonRows[0];
      if (!addonRow.ingredient_product_id || !addonRow.ingredient_quantity) continue;

      const ingTracks = Boolean(
        addonRow.ingredient_tracks_inventory !== 0 && addonRow.ingredient_tracks_inventory !== false
      );
      const rawQty = Number(addonRow.ingredient_quantity) * Number(selected.quantity || 1) * Number(quantity);
      const convertedQty = convertUnitQuantity(
        rawQty,
        addonRow.ingredient_unit_of_measure || addonRow.ingredient_uom,
        addonRow.ingredient_uom
      );
      const ingUnitCost = Number(addonRow.ingredient_cost_price || 0);
      totalCostUsd += convertedQty * ingUnitCost;

      if (ingTracks && convertedQty > 0) {
        await applyStockDeduction(
          conn,
          warehouseId,
          addonRow.ingredient_product_id,
          convertedQty,
          releaseReserved
        );

        await conn.query(
          `INSERT INTO inventory_movements (
            id, branch_id, warehouse_id, product_id, user_id, movement_type,
            quantity, unit_cost, reference_document, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            branchId,
            warehouseId,
            addonRow.ingredient_product_id,
            userId,
            movementType,
            convertedQty,
            ingUnitCost,
            referenceDocument,
            `${reasonPrefix}: ${referenceDocument} | Adicional "${addonRow.name}" del producto "${prod.name}" (${rawQty} ${addonRow.ingredient_unit_of_measure || addonRow.ingredient_uom} -> ${convertedQty} ${addonRow.ingredient_uom})`,
          ]
        );
      }
    }
  }

  return { totalCostUsd: Number(totalCostUsd.toFixed(4)) };
}

async function applyStockDeduction(
  conn: any,
  warehouseId: string,
  productId: string,
  qtyToDeduct: number,
  releaseReserved: boolean
) {
  if (releaseReserved) {
    await conn.query(
      `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, reserved_stock, last_movement_at)
       VALUES (?, ?, -?, 0, CURRENT_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         current_stock = current_stock - ?,
         reserved_stock = GREATEST(0, reserved_stock - ?),
         last_movement_at = CURRENT_TIMESTAMP()`,
      [productId, warehouseId, qtyToDeduct, qtyToDeduct, qtyToDeduct]
    );
  } else {
    await conn.query(
      `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, last_movement_at)
       VALUES (?, ?, -?, CURRENT_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         current_stock = current_stock - ?,
         last_movement_at = CURRENT_TIMESTAMP()`,
      [productId, warehouseId, qtyToDeduct, qtyToDeduct]
    );
  }
}

/**
 * Reserva o libera stock (reserved_stock) para comandas de restaurante,
 * soportando productos compuestos (recetas) y conversión de unidad de medida.
 */
export async function adjustReservedStockWithRecipes(
  conn: any,
  companyId: string,
  warehouseId: string,
  productId: string,
  quantity: number,
  direction: 1 | -1
) {
  if (!warehouseId || !productId || quantity <= 0) return;

  const [recipeRows]: any = await conn.query(
    `SELECT pr.ingredient_product_id, pr.quantity, pr.unit_of_measure,
            ing.tracks_inventory as ingredient_tracks_inventory,
            ing.unit_of_measure as ingredient_uom
     FROM product_recipes pr
     INNER JOIN products ing ON ing.id = pr.ingredient_product_id
     WHERE pr.parent_product_id = ? AND pr.company_id = ?`,
    [productId, companyId]
  );

  if (recipeRows && recipeRows.length > 0) {
    for (const ing of recipeRows) {
      const ingTracks = Boolean(
        ing.ingredient_tracks_inventory !== 0 && ing.ingredient_tracks_inventory !== false
      );
      if (!ingTracks) continue;
      const convertedQty = convertUnitQuantity(
        Number(ing.quantity) * quantity,
        ing.unit_of_measure,
        ing.ingredient_uom
      );
      if (convertedQty <= 0) continue;
      await applyReservedDelta(conn, warehouseId, ing.ingredient_product_id, convertedQty, direction);
    }
    return;
  }

  const [prodRows]: any = await conn.query(
    `SELECT tracks_inventory FROM products WHERE id = ?`,
    [productId]
  );
  const tracksInventory =
    prodRows.length > 0
      ? Boolean(prodRows[0].tracks_inventory !== 0 && prodRows[0].tracks_inventory !== false)
      : false;
  if (!tracksInventory) return;

  await applyReservedDelta(conn, warehouseId, productId, quantity, direction);
}

async function applyReservedDelta(
  conn: any,
  warehouseId: string,
  productId: string,
  qty: number,
  direction: 1 | -1
) {
  if (direction > 0) {
    await conn.query(
      `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, reserved_stock, last_movement_at)
       VALUES (?, ?, 0.00, ?, CURRENT_TIMESTAMP())
       ON DUPLICATE KEY UPDATE
         reserved_stock = reserved_stock + ?,
         last_movement_at = CURRENT_TIMESTAMP()`,
      [productId, warehouseId, qty, qty]
    );
  } else {
    await conn.query(
      `UPDATE product_stocks
       SET reserved_stock = GREATEST(0, reserved_stock - ?),
           last_movement_at = CURRENT_TIMESTAMP()
       WHERE product_id = ? AND warehouse_id = ?`,
      [qty, productId, warehouseId]
    );
  }
}
