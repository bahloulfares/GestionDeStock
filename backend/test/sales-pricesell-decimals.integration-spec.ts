import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * C1 complement 1 : priceSell ne peut pas avoir plus de 3 décimales.
 *
 * Raison : la colonne est DECIMAL(10,3). Avec priceSell = 1.0004 :
 *   - chaque ligne est arrondie en base à 1.000
 *   - mais computeSaleTotal calcule sur 1.0004 (non arrondi)
 *   => total != somme des lignes stockées
 */
describe('Sales Create - priceSell max 3 decimal places (C1 complement)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant C1b');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-c1b@test.com');
    userId = user.id;
  });

  afterAll(async () => { await helper.disconnect(); });

  it('should reject priceSell = 1.0004 (4 decimal places)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 1.0004 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell = 0.0015 (4 significant decimal places)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 0.0015 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should accept priceSell = 1.001 (exactly 3 decimal places)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 1.001 }],
    });
    expect(sale.id).toBeDefined();
  });

  it('should accept priceSell = 12.5 (1 decimal place)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 12.5 }],
    });
    expect(sale.id).toBeDefined();
  });

  it('should accept priceSell = 10 (integer)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 10 }],
    });
    expect(sale.id).toBeDefined();
  });
});