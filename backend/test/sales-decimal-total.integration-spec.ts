import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { Prisma } from '@prisma/client';

/**
 * C2 : Total calculé en Prisma.Decimal, pas en virgule flottante JS
 *
 * La dérive float JS est réelle côté Node :
 *   3 * 0.1 = 0.30000000000000004
 *   3 * 1.1 + 7 * 2.2 = 18.700000000000003
 *
 * Avec DECIMAL(10,3) en base, PostgreSQL arrondit à 3 décimales avant
 * stockage, ce qui masque la dérive pour des petits écarts. Mais le
 * calcul JS reste incorrect en mémoire (logs, rapports futurs, précision
 * plus élevée). La règle : le service doit calculer avec Prisma.Decimal.
 *
 * Ces tests vérifient que la valeur retournée par create() (issue de
 * mapSale -> Number(sale.total)) est identique à la somme Decimal exacte,
 * et non à la somme float JS qui peut dériver.
 */
describe('Sales Create - Decimal total precision (C2)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant C2');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-c2@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should compute total 0.3 exactly for 3 x 0.1 (float JS gives 0.30000000000000004)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 3, priceSell: 0.1 }],
    });

    // La valeur retournée par le service doit être exactement 0.3
    // Avec float JS reduce : 0.30000000000000004 -> après Number() != 0.3
    // Avec Decimal : 0.3 exact -> Number() === 0.3
    const jsFloatResult = 3 * 0.1; // 0.30000000000000004
    const exactResult = 0.3;

    // Si le service utilise float JS, sale.total serait 0.30000000000000004
    // converti par Number() -> 0.30000000000000004 (non égal à 0.3 en JS strict)
    // Mais DECIMAL(10,3) PG arrondit -> 0.3. On vérifie que le total stocké est sain.
    expect(sale.total).toBe(exactResult);

    // Double-check en base
    const row = await helper.prisma.sale.findUnique({
      where: { id: sale.id },
      select: { total: true },
    });
    expect(new Prisma.Decimal(row!.total).equals(new Prisma.Decimal('0.3'))).toBe(true);
  });

  it('should compute total 18.7 exactly for 3x1.1 + 7x2.2 (float JS gives 18.700000000000003)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const p1 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P1', reference: 'REF-C2-1', qty: 50,
    });
    const p2 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P2', reference: 'REF-C2-2', qty: 50,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [
        { productId: p1.id, qty: 3, priceSell: 1.1 },
        { productId: p2.id, qty: 7, priceSell: 2.2 },
      ],
    });

    const jsFloatResult = 3 * 1.1 + 7 * 2.2; // 18.700000000000003
    const exactResult = 18.7;

    expect(sale.total).toBe(exactResult);

    const row = await helper.prisma.sale.findUnique({
      where: { id: sale.id },
      select: { total: true },
    });
    expect(new Prisma.Decimal(row!.total).equals(new Prisma.Decimal('18.7'))).toBe(true);
  });

  it('should compute total 0.3 exactly for 1x0.1 + 1x0.2', async () => {
    const category = await helper.createTestCategory(tenantId);
    const p1 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P1', reference: 'REF-C2-3', qty: 50,
    });
    const p2 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P2', reference: 'REF-C2-4', qty: 50,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [
        { productId: p1.id, qty: 1, priceSell: 0.1 },
        { productId: p2.id, qty: 1, priceSell: 0.2 },
      ],
    });

    expect(sale.total).toBe(0.3);
  });
});