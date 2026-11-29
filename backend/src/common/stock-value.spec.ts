import { Prisma } from '@prisma/client';
import { computeStockValue } from './stock-value';

const D = (v: string | number) => new Prisma.Decimal(v);

/**
 * C3 : tests unitaires de computeStockValue(products).
 * Preuve rouge : remplacer le corps par l'ancien calcul
 *   sum + Number(priceBuy) * qty  (Number(null) = 0, sans flag ni compteur, float JS)
 * fait échouer ces tests.
 */
describe('computeStockValue (C3 unit)', () => {
  it('tous les coûts connus : somme Decimal, productsWithoutCost=0, incomplete=false', () => {
    const r = computeStockValue([
      { priceBuy: D('1.5'), qty: 2 }, // 3
      { priceBuy: D('2.25'), qty: 4 }, // 9
    ]);
    expect(r.value.toFixed(3)).toBe('12.000');
    expect(r.productsWithoutCost).toBe(0);
    expect(r.incomplete).toBe(false);
  });

  it('un produit sans coût : exclu de la somme, incomplete=true, compteur=1', () => {
    const r = computeStockValue([
      { priceBuy: D('10'), qty: 1 }, // 10
      { priceBuy: null, qty: 7 }, // exclu
    ]);
    expect(r.value.toFixed(3)).toBe('10.000');
    expect(r.productsWithoutCost).toBe(1);
    expect(r.incomplete).toBe(true);
  });

  it('tous sans coût : value=0, incomplete=true, compteur = nombre de produits', () => {
    const r = computeStockValue([
      { priceBuy: null, qty: 3 },
      { priceBuy: null, qty: 5 },
    ]);
    expect(r.value.toFixed(3)).toBe('0.000');
    expect(r.productsWithoutCost).toBe(2);
    expect(r.incomplete).toBe(true);
  });

  it('liste vide : value=0, productsWithoutCost=0, incomplete=false', () => {
    const r = computeStockValue([]);
    expect(r.value.toFixed(3)).toBe('0.000');
    expect(r.productsWithoutCost).toBe(0);
    expect(r.incomplete).toBe(false);
  });

  it('précision Decimal : pas de dérive float (0.1+0.2=0.3 ; 1.005*3=3.015 ; 0.001*3=0.003)', () => {
    expect(computeStockValue([{ priceBuy: D('0.1'), qty: 1 }, { priceBuy: D('0.2'), qty: 1 }]).value.toFixed(3)).toBe('0.300');
    expect(computeStockValue([{ priceBuy: D('1.005'), qty: 3 }]).value.toFixed(3)).toBe('3.015');
    expect(computeStockValue([{ priceBuy: D('0.001'), qty: 3 }]).value.toFixed(3)).toBe('0.003');
    // l'ancien calcul float donnerait 0.30000000000000004
    expect(computeStockValue([{ priceBuy: D('0.1'), qty: 1 }, { priceBuy: D('0.2'), qty: 1 }]).value.toString()).toBe('0.3');
  });

  it('retourne un Prisma.Decimal', () => {
    const r = computeStockValue([{ priceBuy: D('1.25'), qty: 4 }]);
    expect(r.value).toBeInstanceOf(Prisma.Decimal);
    expect(r.value.toFixed(3)).toBe('5.000');
  });
});
