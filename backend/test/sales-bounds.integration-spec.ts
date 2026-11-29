import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * C1 complement 2 : bornes sur qty et total.
 *
 * qty : entier positif >= 1 (déjà dans le DTO, vérifié ici au niveau service).
 * total : doit être strictement inférieur à 10 000 000 (DECIMAL(10,3) max 9 999 999.999).
 *   Sans cette vérification, Prisma lève une erreur interne (P2007 / overflow)
 *   au lieu d'une BadRequestException propre.
 */
describe('Sales Create - qty and total bounds (C1 complement 2)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant C1c');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-c1c@test.com');
    userId = user.id;
  });

  afterAll(async () => { await helper.disconnect(); });

  // ─── qty ─────────────────────────────────────────────────────────────────────

  it('should reject qty = 0', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 0, priceSell: 10 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject qty = -1', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: -1, priceSell: 10 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject qty = 1.5 (non-integer)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1.5 as any, priceSell: 10 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  // ─── total ───────────────────────────────────────────────────────────────────

  it('should reject when total >= 10_000_000 (DECIMAL(10,3) overflow)', async () => {
    const category = await helper.createTestCategory(tenantId);
    // qty=1, priceSell=9_999_999.999 -> total = 9_999_999.999 (accepted)
    // qty=1, priceSell=10_000_000 -> total = 10_000_000 (must be rejected)
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 1, priceSell: 10_000_000 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject when total >= 10_000_000 from multiple items', async () => {
    const category = await helper.createTestCategory(tenantId);
    const p1 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P1', reference: 'REF-B1', qty: 50,
    });
    const p2 = await helper.createTestProduct(tenantId, category.id, {
      name: 'P2', reference: 'REF-B2', qty: 50,
    });
    // 5_000_000 + 5_000_000 = 10_000_000 -> rejected
    await expect(
      helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [
          { productId: p1.id, qty: 1, priceSell: 5_000_000 },
          { productId: p2.id, qty: 1, priceSell: 5_000_000 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should accept total = 9_999_999.999 (maximum valid)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 9_999_999.999 }],
    });
    expect(sale.id).toBeDefined();
  });

  it('should accept qty = 1 (minimum valid)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, { qty: 50 });
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 1, priceSell: 10 }],
    });
    expect(sale.id).toBeDefined();
  });
});