import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * C1 : priceSell doit être un nombre fini >= 0.001
 *
 * Contrainte : colonne DECIMAL(10,3) — 0.0004 serait stocké 0.000 (prix nul).
 * NaN et Infinity ne sont pas des prix valides.
 * Seuil minimum : 0.001 (1 millime, plus petite unité TND stockable).
 */
describe('Sales Create - priceSell validation (C1)', () => {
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

  // ─── Cas rejetés ─────────────────────────────────────────────────────────────

  it('should reject priceSell = 0', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 0 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell negative', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: -1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell = NaN', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: NaN }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell = Infinity', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: Infinity }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell = -Infinity', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: -Infinity }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject priceSell = 0.0004 (would be stored as 0.000 in DECIMAL(10,3))', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 0.0004 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject any item with invalid priceSell in a mixed list', async () => {
    const category = await helper.createTestCategory(tenantId);
    const p1 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P1', reference: 'REF-C1-MIX-1', qty: 50,
    });
    const p2 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P2', reference: 'REF-C1-MIX-2', qty: 50,
    });

    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [
          { productId: p1.id, qty: 2, priceSell: 10 },
          { productId: p2.id, qty: 1, priceSell: NaN },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  // ─── Cas acceptés ────────────────────────────────────────────────────────────

  it('should accept priceSell = 0.001 (minimum valid price)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 0.001 }],
    });

    expect(sale.id).toBeDefined();
    // Total = 1 * 0.001 = 0.001, stocké comme 0.001 en DECIMAL(10,3)
    expect(sale.total).toBe(0.001);
  });

  it('should accept all items with valid priceSell', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 3, priceSell: 12.5 }],
    });

    expect(sale.id).toBeDefined();
  });
});