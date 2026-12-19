import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateIVARetention,
  calculateISLRRetention,
  calculateIGTF,
  generateSENIATVoucherNumber,
  analyzeRif,
} from '@ero/shared';
import { toMysqlDateTime, toMysqlDate } from '../src/db/datetime';

describe('Helpers de fechas MySQL', () => {
  it('convierte ISO string con T y Z a YYYY-MM-DD HH:MM:SS', () => {
    const out = toMysqlDateTime('2026-12-18T19:16:18.094Z');
    assert.equal(out, '2026-12-18 19:16:18');
  });

  it('extrae solo la fecha con toMysqlDate', () => {
    assert.equal(toMysqlDate('2026-12-18T19:16:18.094Z'), '2026-12-18');
  });

  it('devuelve una fecha válida si recibe un valor inválido', () => {
    const out = toMysqlDateTime('not-a-date');
    assert.match(out, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('Cálculos fiscales SENIAT', () => {
  it('calcula retención IVA al 75% (caso FACT-00003)', () => {
    assert.equal(calculateIVARetention(982.4, 75), 736.8);
  });

  it('calcula retención IVA al 100%', () => {
    assert.equal(calculateIVARetention(982.4, 100), 982.4);
  });

  it('calcula retención ISLR con sustraendo sin valores negativos', () => {
    assert.equal(calculateISLRRetention(1000, 3, 25), 5);
    assert.equal(calculateISLRRetention(100, 1, 25), 0);
  });

  it('calcula IGTF al 3%', () => {
    assert.equal(calculateIGTF(100, 3), 3);
  });

  it('genera correlativo SENIAT YYYYMM + 8 dígitos', () => {
    assert.equal(generateSENIATVoucherNumber(2026, 12, 1), '20261200000001');
  });

  it('usa la nueva URL oficial de consulta de RIF del SENIAT', () => {
    const r = analyzeRif('J-00041312-6');
    assert.equal(r.seniatPortalUrl, 'https://www.seniat.gob.ve/consultas/rif');
    assert.equal(r.prefix, 'J');
  });
});

describe('Desglose de adicionales con valor para impresión fiscal', () => {
  it('mantiene intacto el total al separar producto base y adicionales pagados', () => {
    const unitPriceWithAddons = 7.84;
    const qty = 2;
    const addons = [
      { name: 'Extra Champiñones', priceUsd: 1.0, quantity: 1 },
      { name: 'Extra Aceitunas', priceUsd: 0.77, quantity: 1 },
      { name: 'Salsa de Ajo', priceUsd: 0, quantity: 1 },
    ];
    const paidAddons = addons.filter((a) => a.priceUsd > 0);
    const paidUnitCost = paidAddons.reduce((s, a) => s + a.priceUsd * a.quantity, 0);
    const baseUnitPrice = Number((unitPriceWithAddons - paidUnitCost).toFixed(4));
    const fiscalTotal = Number(
      (
        qty * baseUnitPrice +
        paidAddons.reduce((s, a) => s + qty * a.quantity * a.priceUsd, 0)
      ).toFixed(2)
    );
    assert.equal(baseUnitPrice, 6.07);
    assert.equal(fiscalTotal, Number((qty * unitPriceWithAddons).toFixed(2)));
  });
});
