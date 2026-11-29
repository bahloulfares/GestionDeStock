import { Prisma } from '@prisma/client';
import { computeSaleTotal } from './sales.service';

/**
 * C2 : Test unitaire de computeSaleTotal()
 *
 * Ces cas déclenchent une dérive visible en float JS :
 *   3 * 0.1  = 0.30000000000000004  (float) vs  '0.3'   (Decimal)
 *   3*1.1 + 7*2.2 = 18.700000000000003 (float) vs '18.7' (Decimal)
 *   10000 * 0.001 = 9.999999999999897  (float) vs '10'   (Decimal)
 *
 * Preuve rouge : remplacer le corps par le reduce flottant fait échouer les tests.
 */
describe('computeSaleTotal (C2 unit)', () => {
  it('3 x 0.1 = "0.3" (float JS gives 0.30000000000000004)', () => {
    const result = computeSaleTotal([{ qty: 3, priceSell: 0.1 }]);
    expect(result.toString()).toBe('0.3');
  });

  it('3x1.1 + 7x2.2 = "18.7" (float JS gives 18.700000000000003)', () => {
    const result = computeSaleTotal([
      { qty: 3, priceSell: 1.1 },
      { qty: 7, priceSell: 2.2 },
    ]);
    expect(result.toString()).toBe('18.7');
  });

  it('10000 x 0.001 = "10" (float JS gives 9.999999999999897)', () => {
    const result = computeSaleTotal(
      Array.from({ length: 10000 }, () => ({ qty: 1, priceSell: 0.001 })),
    );
    expect(result.toString()).toBe('10');
  });

  it('1 x 0.1 + 1 x 0.2 = "0.3" (float JS gives 0.30000000000000004)', () => {
    const result = computeSaleTotal([
      { qty: 1, priceSell: 0.1 },
      { qty: 1, priceSell: 0.2 },
    ]);
    expect(result.toString()).toBe('0.3');
  });

  it('empty items = "0"', () => {
    const result = computeSaleTotal([]);
    expect(result.toString()).toBe('0');
  });
});