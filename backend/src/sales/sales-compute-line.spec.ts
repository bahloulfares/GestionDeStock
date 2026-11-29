import { Prisma } from '@prisma/client';
import { computeLineAmount } from './sales.service';

/**
 * C2 (montant de ligne) : Test unitaire de computeLineAmount(qty, priceSell)
 *
 * Float JS drift sur le montant de ligne :
 *   3 * 1.1  = 3.3000000000000003  (float) vs  '3.3'   (Decimal)
 *   7 * 2.2  = 15.400000000000002  (float) vs '15.4'   (Decimal)
 *   3 * 0.1  = 0.30000000000000004 (float) vs  '0.3'   (Decimal)
 *
 * Preuve rouge : remplacer le corps par qty * Number(priceSell) fait échouer les tests.
 */
describe('computeLineAmount (C2 (montant de ligne) unit)', () => {
  it('3 x 1.1 = "3.3" (float JS gives 3.3000000000000003)', () => {
    expect(computeLineAmount(3, 1.1).toString()).toBe('3.3');
  });

  it('7 x 2.2 = "15.4" (float JS gives 15.400000000000002)', () => {
    expect(computeLineAmount(7, 2.2).toString()).toBe('15.4');
  });

  it('3 x 0.1 = "0.3" (float JS gives 0.30000000000000004)', () => {
    expect(computeLineAmount(3, 0.1).toString()).toBe('0.3');
  });

  it('1 x 9_999_999.999 = "9999999.999"', () => {
    expect(computeLineAmount(1, 9_999_999.999).toString()).toBe('9999999.999');
  });

  it('2 x 1.005 = "2.01" (Decimal supprime les zéros de fin ; .toFixed(3) donnerait "2.010")', () => {
    expect(computeLineAmount(2, 1.005).toString()).toBe('2.01');
  });
});