import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * C1 : priceSell doit être strictement positif (> 0)
 *
 * Le DTO accepte actuellement @Min(0), ce qui permet priceSell = 0.
 * La règle : toute ligne de vente avec priceSell <= 0 doit lever BadRequestException.
 */
describe('Sales Create - priceSell must be strictly positive (C1)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant C1');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-c1@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should reject sale when priceSell is 0', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 0 }],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 0 }],
      }),
    ).rejects.toThrow('priceSell doit être strictement positif');
  });

  it('should reject sale when priceSell is negative', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: -5 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject sale when any item has priceSell = 0 (mixed items)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const p1 = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product A',
      reference: 'REF-C1-A',
      qty: 50,
    });
    const p2 = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product B',
      reference: 'REF-C1-B',
      qty: 50,
    });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [
          { productId: p1.id, qty: 2, priceSell: 10 },
          { productId: p2.id, qty: 1, priceSell: 0 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should accept sale when all priceSell are strictly positive', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 2, priceSell: 0.001 }],
    });

    expect(sale.id).toBeDefined();
  });
});