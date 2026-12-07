export type UnitDimension = 'mass' | 'volume' | 'length' | 'discrete';

interface UnitFactor {
  dimension: UnitDimension;
  toBase: number;
}

const UNIT_MAP: Record<string, UnitFactor> = {
  // Masa (base: GR)
  KG: { dimension: 'mass', toBase: 1000 },
  KGS: { dimension: 'mass', toBase: 1000 },
  KILO: { dimension: 'mass', toBase: 1000 },
  GR: { dimension: 'mass', toBase: 1 },
  G: { dimension: 'mass', toBase: 1 },
  GRS: { dimension: 'mass', toBase: 1 },
  MG: { dimension: 'mass', toBase: 0.001 },
  LB: { dimension: 'mass', toBase: 453.59237 },
  OZ: { dimension: 'mass', toBase: 28.349523125 },

  // Volumen (base: ML)
  LT: { dimension: 'volume', toBase: 1000 },
  L: { dimension: 'volume', toBase: 1000 },
  LTS: { dimension: 'volume', toBase: 1000 },
  LITRO: { dimension: 'volume', toBase: 1000 },
  ML: { dimension: 'volume', toBase: 1 },
  CL: { dimension: 'volume', toBase: 10 },
  CC: { dimension: 'volume', toBase: 1 },
  GAL: { dimension: 'volume', toBase: 3785.411784 },

  // Longitud (base: CM)
  MTR: { dimension: 'length', toBase: 100 },
  M: { dimension: 'length', toBase: 100 },
  CM: { dimension: 'length', toBase: 1 },
  MM: { dimension: 'length', toBase: 0.1 },
};

export function normalizeUnitCode(unit?: string | null): string {
  return (unit || 'UND').trim().toUpperCase();
}

export function areUnitsCompatible(fromUnit?: string | null, toUnit?: string | null): boolean {
  const from = normalizeUnitCode(fromUnit);
  const to = normalizeUnitCode(toUnit);
  if (from === to) return true;
  const f = UNIT_MAP[from];
  const t = UNIT_MAP[to];
  if (!f || !t) return false;
  return f.dimension === t.dimension;
}

/**
 * Convierte una cantidad desde `fromUnit` hacia `toUnit` (unidad base de inventario del producto).
 * Si las unidades son iguales o no pertenecen a la misma dimensión física conocida,
 * retorna la cantidad original sin alterar para no romper unidades discretas personalizadas.
 */
export function convertUnitQuantity(
  quantity: number,
  fromUnit?: string | null,
  toUnit?: string | null
): number {
  const qty = Number(quantity || 0);
  if (!Number.isFinite(qty) || qty === 0) return 0;

  const from = normalizeUnitCode(fromUnit);
  const to = normalizeUnitCode(toUnit);
  if (from === to) return qty;

  const fromInfo = UNIT_MAP[from];
  const toInfo = UNIT_MAP[to];
  if (!fromInfo || !toInfo || fromInfo.dimension !== toInfo.dimension) {
    return qty;
  }

  const baseQty = qty * fromInfo.toBase;
  return Number((baseQty / toInfo.toBase).toFixed(6));
}
