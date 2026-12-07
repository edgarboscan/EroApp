import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { query, withTransaction, pool } from './index';
import { convertUnitQuantity } from '@ero/shared';

const COMPANY_ID = 'c366fec3-d5ef-486a-9806-792c9629e6aa';
const DEPT_RESTAURANT_ID = '230f053f-aa42-4972-800f-78e91012f813';
const GROUP_PIZZAS_ID = '26ffad1a-4ba6-4ad9-b1e7-d0150107f40b';
const TAX_IVA_16_ID = '78a8068e-e22b-11f1-a903-d8cb8aee3803';
const SALES_WH_ID = '1e781952-43f8-4532-84de-b7aeaa535339';
const GENERAL_WH_ID = 'd3c46bb3-fc45-4462-9c84-d71e2ac6b339';
const EXISTING_NAPOLITANA_ID = 'a8c461e2-6992-4bfa-bd5f-fa7734514264';
const EXISTING_BORDE_QUESO_ID = '5c33191d-97d2-4e36-b99e-192cd0936ada';

interface IngredientSeed {
  sku: string;
  name: string;
  unitOfMeasure: string;
  costPrice: number;
  basePrice: number;
  initialStock: number;
}

interface RecipeLineSeed {
  sku: string;
  quantity: number;
  unitOfMeasure: string;
}

interface PizzaSeed {
  sku: string;
  name: string;
  description: string;
  recipe: RecipeLineSeed[];
}

interface AddonSeed {
  name: string;
  description: string;
  priceUsd: number;
  ingredientSku?: string;
  ingredientQuantity?: number;
  ingredientUnitOfMeasure?: string;
}

const INGREDIENTS: IngredientSeed[] = [
  { sku: 'PEP-001', name: 'Pepperoni Rebanado', unitOfMeasure: 'KG', costPrice: 12.0, basePrice: 15.6, initialStock: 15 },
  { sku: 'JAM-001', name: 'Jamón Cocido Superior', unitOfMeasure: 'KG', costPrice: 7.5, basePrice: 9.75, initialStock: 20 },
  { sku: 'TOC-001', name: 'Tocineta Ahumada', unitOfMeasure: 'KG', costPrice: 10.5, basePrice: 13.65, initialStock: 12 },
  { sku: 'CHA-001', name: 'Champiñones Frescos Laminados', unitOfMeasure: 'KG', costPrice: 6.0, basePrice: 7.8, initialStock: 10 },
  { sku: 'ACE-001', name: 'Aceitunas Negras Sin Semilla', unitOfMeasure: 'KG', costPrice: 8.5, basePrice: 11.05, initialStock: 8 },
  { sku: 'PIN-001', name: 'Piña en Trozos', unitOfMeasure: 'KG', costPrice: 3.2, basePrice: 4.16, initialStock: 15 },
  { sku: 'PAR-001', name: 'Queso Parmesano Rallado', unitOfMeasure: 'KG', costPrice: 14.0, basePrice: 18.2, initialStock: 8 },
  { sku: 'QAZ-001', name: 'Queso Gorgonzola / Azul', unitOfMeasure: 'KG', costPrice: 16.0, basePrice: 20.8, initialStock: 5 },
  { sku: 'ALB-001', name: 'Albahaca Fresca', unitOfMeasure: 'GR', costPrice: 0.025, basePrice: 0.0325, initialStock: 1500 },
  { sku: 'PIM-001', name: 'Pimentón y Cebolla Juliana', unitOfMeasure: 'KG', costPrice: 2.8, basePrice: 3.64, initialStock: 15 },
];

const PIZZAS: PizzaSeed[] = [
  {
    sku: 'PIZ-MAR',
    name: 'Pizza Margarita',
    description: 'Clásica pizza artesanal con salsa napolitana, queso mozzarella y albahaca fresca.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 120, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'ALB-001', quantity: 10, unitOfMeasure: 'GR' },
    ],
  },
  {
    sku: 'PIZ-PEP',
    name: 'Pizza Pepperoni',
    description: 'Masa artesanal con salsa para pizza, abundante queso mozzarella y pepperoni.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 120, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 140, unitOfMeasure: 'GR' },
      { sku: 'PEP-001', quantity: 90, unitOfMeasure: 'GR' },
    ],
  },
  {
    sku: 'PIZ-4ES',
    name: 'Pizza 4 Estaciones',
    description: 'Combinación de jamón, champiñones, aceitunas negras, pimentón y mozzarella.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 120, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 140, unitOfMeasure: 'GR' },
      { sku: 'JAM-001', quantity: 60, unitOfMeasure: 'GR' },
      { sku: 'CHA-001', quantity: 50, unitOfMeasure: 'GR' },
      { sku: 'ACE-001', quantity: 40, unitOfMeasure: 'GR' },
      { sku: 'PIM-001', quantity: 50, unitOfMeasure: 'GR' },
    ],
  },
  {
    sku: 'PIZ-HAW',
    name: 'Pizza Hawaiana',
    description: 'Equilibrio dulce y salado con jamón cocido, piña en trozos y mozzarella.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 120, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 140, unitOfMeasure: 'GR' },
      { sku: 'JAM-001', quantity: 80, unitOfMeasure: 'GR' },
      { sku: 'PIN-001', quantity: 90, unitOfMeasure: 'GR' },
    ],
  },
  {
    sku: 'PIZ-4QE',
    name: 'Pizza 4 Quesos',
    description: 'Mezcla cremosa de queso mozzarella, parmesano y gorgonzola sobre masa artesanal.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 100, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 120, unitOfMeasure: 'GR' },
      { sku: 'PAR-001', quantity: 50, unitOfMeasure: 'GR' },
      { sku: 'QAZ-001', quantity: 40, unitOfMeasure: 'GR' },
    ],
  },
  {
    sku: 'PIZ-SUP',
    name: 'Pizza Suprema',
    description: 'Especial de la casa con pepperoni, tocineta, jamón, champiñones, aceitunas y vegetales.',
    recipe: [
      { sku: 'HAR-TR-IND', quantity: 160, unitOfMeasure: 'GR' },
      { sku: 'SAL-PIZ', quantity: 130, unitOfMeasure: 'ML' },
      { sku: 'MMOT-01', quantity: 150, unitOfMeasure: 'GR' },
      { sku: 'PEP-001', quantity: 60, unitOfMeasure: 'GR' },
      { sku: 'TOC-001', quantity: 50, unitOfMeasure: 'GR' },
      { sku: 'JAM-001', quantity: 50, unitOfMeasure: 'GR' },
      { sku: 'CHA-001', quantity: 40, unitOfMeasure: 'GR' },
      { sku: 'ACE-001', quantity: 30, unitOfMeasure: 'GR' },
      { sku: 'PIM-001', quantity: 40, unitOfMeasure: 'GR' },
    ],
  },
];

const ADDONS: AddonSeed[] = [
  {
    name: 'Extra Queso Mozzarella',
    description: 'Porción adicional de queso mozzarella gratinado',
    priceUsd: 1.5,
    ingredientSku: 'MMOT-01',
    ingredientQuantity: 80,
    ingredientUnitOfMeasure: 'GR',
  },
  {
    name: 'Extra Pepperoni',
    description: 'Porción adicional de pepperoni rebanado',
    priceUsd: 1.8,
    ingredientSku: 'PEP-001',
    ingredientQuantity: 60,
    ingredientUnitOfMeasure: 'GR',
  },
  {
    name: 'Extra Tocineta',
    description: 'Tocineta ahumada crujiente adicional',
    priceUsd: 1.6,
    ingredientSku: 'TOC-001',
    ingredientQuantity: 50,
    ingredientUnitOfMeasure: 'GR',
  },
  {
    name: 'Extra Champiñones',
    description: 'Champiñones frescos laminados adicionales',
    priceUsd: 1.0,
    ingredientSku: 'CHA-001',
    ingredientQuantity: 50,
    ingredientUnitOfMeasure: 'GR',
  },
  {
    name: 'Extra Aceitunas Negras',
    description: 'Aceitunas negras sin semilla adicionales',
    priceUsd: 0.9,
    ingredientSku: 'ACE-001',
    ingredientQuantity: 40,
    ingredientUnitOfMeasure: 'GR',
  },
  {
    name: 'Salsa de Ajo de la Casa',
    description: 'Acompañante de salsa de ajo artesanal (sin costo)',
    priceUsd: 0,
  },
  {
    name: 'Orégano y Parmesano',
    description: 'Toque final de orégano y queso parmesano (sin costo)',
    priceUsd: 0,
    ingredientSku: 'PAR-001',
    ingredientQuantity: 10,
    ingredientUnitOfMeasure: 'GR',
  },
];

export async function seedPizzasCatalog() {
  return withTransaction(async (conn) => {
    const productBySku = new Map<string, { id: string; unitOfMeasure: string; costPrice: number; basePrice: number }>();

    // Cargar productos existentes de la empresa
    const [existingProds]: any = await conn.query(
      `SELECT id, sku, unit_of_measure, cost_price, base_price FROM products WHERE company_id = ?`,
      [COMPANY_ID]
    );
    for (const p of existingProds) {
      productBySku.set(p.sku, {
        id: p.id,
        unitOfMeasure: p.unit_of_measure,
        costPrice: Number(p.cost_price || 0),
        basePrice: Number(p.base_price || 0),
      });
    }

    // 1. Crear ingredientes faltantes y asegurar stock en almacén de ventas y general
    for (const ing of INGREDIENTS) {
      let existing = productBySku.get(ing.sku);
      if (!existing) {
        const id = crypto.randomUUID();
        await conn.query(
          `INSERT INTO products (
            id, company_id, sku, name, product_type, tracks_inventory,
            department_id, unit_of_measure, cost_price, base_price, profit_margin,
            currency, default_tax_rate_id, tax_inclusive, min_stock, max_stock, is_active
          ) VALUES (?, ?, ?, ?, 'raw_material', 1, ?, ?, ?, ?, 30.00, 'USD', ?, 0, 2.00, 50.00, 1)`,
          [
            id,
            COMPANY_ID,
            ing.sku,
            ing.name,
            DEPT_RESTAURANT_ID,
            ing.unitOfMeasure,
            ing.costPrice,
            ing.basePrice,
            TAX_IVA_16_ID,
          ]
        );
        existing = {
          id,
          unitOfMeasure: ing.unitOfMeasure,
          costPrice: ing.costPrice,
          basePrice: ing.basePrice,
        };
        productBySku.set(ing.sku, existing);
      }

      for (const whId of [SALES_WH_ID, GENERAL_WH_ID]) {
        await conn.query(
          `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, reserved_stock, last_movement_at)
           VALUES (?, ?, ?, 0, NOW())
           ON DUPLICATE KEY UPDATE current_stock = IF(current_stock <= 0, VALUES(current_stock), current_stock)`,
          [existing.id, whId, ing.initialStock]
        );
      }
    }

    // Asegurar stock para ingredientes ya creados por el usuario (Harina, Salsa, Mozzarella)
    for (const [sku, minQty] of [
      ['HAR-TR-IND', 25],
      ['SAL-PIZ', 20],
      ['MMOT-01', 20],
    ] as const) {
      const p = productBySku.get(sku);
      if (p) {
        await conn.query(
          `INSERT INTO product_stocks (product_id, warehouse_id, current_stock, reserved_stock, last_movement_at)
           VALUES (?, ?, ?, 0, NOW())
           ON DUPLICATE KEY UPDATE current_stock = IF(current_stock <= 0, VALUES(current_stock), current_stock)`,
          [p.id, SALES_WH_ID, minQty]
        );
      }
    }

    // 2. Obtener regla de negocio y utilidad del departamento Restaurante (30%)
    const [ruleRows]: any = await conn.query(
      `SELECT composite_cost_source FROM business_rules WHERE company_id = ? LIMIT 1`,
      [COMPANY_ID]
    );
    const costSource = ruleRows?.[0]?.composite_cost_source === 'SALE_PRICE' ? 'SALE_PRICE' : 'COST_PRICE';
    const marginPct = 30.0;

    // 3. Crear cada Pizza compuesta + su receta
    const allPizzaIds: string[] = [EXISTING_NAPOLITANA_ID];

    for (const pizza of PIZZAS) {
      let pizzaId = productBySku.get(pizza.sku)?.id;
      let totalCost = 0;

      for (const line of pizza.recipe) {
        const ing = productBySku.get(line.sku);
        if (!ing) throw new Error(`Ingrediente faltante para receta: ${line.sku}`);
        const convQty = convertUnitQuantity(line.quantity, line.unitOfMeasure, ing.unitOfMeasure);
        const unitVal = costSource === 'SALE_PRICE' ? ing.basePrice : ing.costPrice;
        totalCost += convQty * unitVal;
      }

      const roundedCost = Number(totalCost.toFixed(4));
      const basePrice = Number((roundedCost * (1 + marginPct / 100)).toFixed(2));

      if (!pizzaId) {
        pizzaId = crypto.randomUUID();
        await conn.query(
          `INSERT INTO products (
            id, company_id, sku, name, description, product_type, tracks_inventory,
            department_id, group_id, unit_of_measure, cost_price, base_price, profit_margin,
            currency, default_tax_rate_id, tax_inclusive, is_active
          ) VALUES (?, ?, ?, ?, ?, 'kit', 0, ?, ?, 'UND', ?, ?, ?, 'USD', ?, 0, 1)`,
          [
            pizzaId,
            COMPANY_ID,
            pizza.sku,
            pizza.name,
            pizza.description,
            DEPT_RESTAURANT_ID,
            GROUP_PIZZAS_ID,
            roundedCost,
            basePrice,
            marginPct,
            TAX_IVA_16_ID,
          ]
        );
      } else {
        await conn.query(
          `UPDATE products SET cost_price = ?, base_price = ?, updated_at = NOW() WHERE id = ?`,
          [roundedCost, basePrice, pizzaId]
        );
      }

      allPizzaIds.push(pizzaId);

      // Guardar receta
      await conn.query(
        `DELETE FROM product_recipes WHERE company_id = ? AND parent_product_id = ?`,
        [COMPANY_ID, pizzaId]
      );
      for (let i = 0; i < pizza.recipe.length; i++) {
        const line = pizza.recipe[i];
        const ing = productBySku.get(line.sku)!;
        await conn.query(
          `INSERT INTO product_recipes (
            id, company_id, parent_product_id, ingredient_product_id, quantity, unit_of_measure, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), COMPANY_ID, pizzaId, ing.id, line.quantity, line.unitOfMeasure, i]
        );
      }
    }

    // 4. Crear adicionales adicionales (reutilizando Borde de Queso existente)
    const addonIds: string[] = [EXISTING_BORDE_QUESO_ID];

    for (const addon of ADDONS) {
      const [existingAddon]: any = await conn.query(
        `SELECT id FROM product_addons WHERE company_id = ? AND name = ? LIMIT 1`,
        [COMPANY_ID, addon.name]
      );
      if (existingAddon.length > 0) {
        addonIds.push(existingAddon[0].id);
        continue;
      }

      const addonId = crypto.randomUUID();
      const ing = addon.ingredientSku ? productBySku.get(addon.ingredientSku) : undefined;
      await conn.query(
        `INSERT INTO product_addons (
          id, company_id, name, description, price_usd, currency,
          ingredient_product_id, ingredient_quantity, ingredient_unit_of_measure, is_active
        ) VALUES (?, ?, ?, ?, ?, 'USD', ?, ?, ?, 1)`,
        [
          addonId,
          COMPANY_ID,
          addon.name,
          addon.description,
          addon.priceUsd,
          ing ? ing.id : null,
          addon.ingredientQuantity ?? null,
          addon.ingredientUnitOfMeasure ?? null,
        ]
      );
      addonIds.push(addonId);
    }

    // 5. Asignar todos los adicionales compartidos a TODAS las pizzas (incluida Pizza Napolitana)
    for (const pizzaId of allPizzaIds) {
      for (let i = 0; i < addonIds.length; i++) {
        await conn.query(
          `INSERT INTO product_addon_assignments (
            id, company_id, product_id, addon_id, is_required, max_quantity, sort_order
          ) VALUES (?, ?, ?, ?, 0, 3, ?)
          ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order), max_quantity = VALUES(max_quantity)`,
          [crypto.randomUUID(), COMPANY_ID, pizzaId, addonIds[i], i]
        );
      }
    }

    return {
      ingredientsCreatedOrVerified: INGREDIENTS.length,
      pizzasCreated: PIZZAS.length,
      totalPizzasWithAddons: allPizzaIds.length,
      totalAddonsShared: addonIds.length,
    };
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  seedPizzasCatalog()
    .then(async (res) => {
      console.log('Seed de Pizzas completado:', JSON.stringify(res, null, 2));
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error en seed de pizzas:', err);
      await pool.end();
      process.exit(1);
    });
}
