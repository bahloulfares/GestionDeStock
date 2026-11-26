import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * B2.c : Refus d annuler une vente avec retours PENDING ou COMPLETED
 * 
 * Règle : Une vente ne peut être annulée que si elle n a aucun retour en statut
 * PENDING ou COMPLETED. Les retours REJECTED sont autorisés.
 */
describe('Sales - Reject Cancellation with Active Returns (B2.c)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant Cancel Returns');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-cancel@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should reject sale cancellation when return is PENDING', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Cancel Test 1',
      qty: 100,
    });

    // Créer une vente
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Créer un retour PENDING
    await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
    });

    // Tenter d annuler la vente (devrait échouer)
    await expect(
      helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' }),
    ).rejects.toThrow(BadRequestException);

    // Vérifier le message (avec le statut entre parenthèses)
    try {
      await helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' });
      fail('Should have thrown');
    } catch (error) {
      expect(error.message).toMatch(/Impossible d.annuler une vente avec des retours en cours ou validés/);
    }
  });

  it('should reject sale cancellation when return is COMPLETED', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Cancel Test 2',
      qty: 100,
    });

    // Créer une vente
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Créer et valider un retour
    const saleReturn = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
    });

    await helper.returnsService.validate(tenantId, userId, saleReturn.id);

    // Vérifier que le retour est COMPLETED
    const completedReturn = await helper.prisma.saleReturn.findUnique({
      where: { id: saleReturn.id },
    });
    expect(completedReturn?.status).toBe('COMPLETED');

    // Tenter d annuler la vente (devrait échouer)
    await expect(
      helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' }),
    ).rejects.toThrow(BadRequestException);

    // Vérifier le message (avec le statut entre parenthèses)
    try {
      await helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' });
      fail('Should have thrown');
    } catch (error) {
      expect(error.message).toMatch(/Impossible d.annuler une vente avec des retours en cours ou validés/);
    }
  });

  it('should allow sale cancellation when all returns are REJECTED', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Cancel Test 3',
      qty: 100,
    });

    // Créer une vente
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Créer et rejeter un retour
    const saleReturn = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
    });

    await helper.returnsService.reject(tenantId, userId, saleReturn.id);

    // Vérifier que le retour est REJECTED
    const rejectedReturn = await helper.prisma.saleReturn.findUnique({
      where: { id: saleReturn.id },
    });
    expect(rejectedReturn?.status).toBe('REJECTED');

    // Annuler la vente (devrait réussir)
    const result = await helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' });

    expect(result.status).toBe('CANCELLED');
  });

  it('should allow sale cancellation when no returns exist', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Cancel Test 4',
      qty: 100,
    });

    // Créer une vente sans retour
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Annuler la vente (devrait réussir)
    const result = await helper.salesService.cancel(tenantId, userId, sale.id, { reason: 'Test cancellation' });

    expect(result.status).toBe('CANCELLED');
  });
});