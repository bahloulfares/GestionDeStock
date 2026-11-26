import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { BadRequestException } from '@nestjs/common';

/**
 * B2.b : Refus de valider un retour si la vente est CANCELLED
 * 
 * Règle : Un retour ne peut être validé que si la vente associée est COMPLETED.
 * Si la vente est CANCELLED, la validation du retour doit échouer.
 */
describe('Returns - Reject Validation if Sale Cancelled (B2.b)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant Cancelled Sale');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-cancelled@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should reject validation of return when sale is CANCELLED', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Cancelled Test',
      qty: 100,
    });

    // Créer une vente
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Créer un retour (PENDING)
    const saleReturn = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
    });

    // Annuler la vente directement dans la base (car B2.c empêche salesService.cancel avec retours actifs)
    await helper.prisma.sale.update({
      where: { id: sale.id },
      data: { status: 'CANCELLED', cancelReason: 'Test cancellation' },
    });

    // Vérifier que la vente est CANCELLED
    const cancelledSale = await helper.prisma.sale.findUnique({
      where: { id: sale.id },
    });
    expect(cancelledSale?.status).toBe('CANCELLED');

    // Tenter de valider le retour (devrait échouer)
    await expect(
      helper.returnsService.validate(tenantId, userId, saleReturn.id),
    ).rejects.toThrow(BadRequestException);

    await expect(
      helper.returnsService.validate(tenantId, userId, saleReturn.id),
    ).rejects.toThrow('Impossible de valider un retour dont la vente est annulée');
  });

  it('should allow validation of return when sale is COMPLETED', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Completed Test',
      qty: 100,
    });

    // Créer une vente (COMPLETED par défaut)
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 5, priceSell: 20 }],
    });

    // Créer un retour
    const saleReturn = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
    });

    // Valider le retour (devrait réussir)
    const result = await helper.returnsService.validate(tenantId, userId, saleReturn.id);

    expect(result.success).toBe(true);

    // Vérifier que le retour est COMPLETED
    const completedReturn = await helper.prisma.saleReturn.findUnique({
      where: { id: saleReturn.id },
    });
    expect(completedReturn?.status).toBe('COMPLETED');
  });
});