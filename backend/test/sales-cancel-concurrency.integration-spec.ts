import { IntegrationTestHelper } from './helpers/integration-test.helper';

/**
 * Phase 0 - Test de concurrence : returns.create() vs sales.cancel()
 * 
 * Race condition : Un utilisateur crée un retour pendant qu un autre annule la vente.
 * Sans verrou FOR UPDATE, la race condition permet :
 * - returns.create() vérifie que sale.status = COMPLETED ✓
 * - sales.cancel() change status à CANCELLED
 * - returns.create() crée le retour (sur une vente annulée !)
 * 
 * Avec FOR UPDATE dans sales.cancel(), le verrou bloque returns.create()
 * jusqu à ce que cancel() se termine, garantissant que :
 * - Soit cancel() réussit → create() échoue (vente annulée)
 * - Soit create() réussit → cancel() échoue (retour actif)
 */
describe('Sales Cancel - Concurrency with Returns Create (FOR UPDATE)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant Concurrency');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-concurrency@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should handle concurrent returns.create() vs sales.cancel() with row lock (20 trials)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Concurrency Test',
      qty: 1000,
    });

    let cancelWins = 0;
    let createWins = 0;
    let bothFailed = 0;
    let bothSucceeded = 0;

    const trials = 20;

    for (let i = 0; i < trials; i++) {
      // Créer une nouvelle vente pour chaque essai
      const sale = await helper.salesService.create(tenantId, userId, {
        paymentMethod: 'CASH',
        items: [{ productId: product.id, qty: 5, priceSell: 20 }],
      });

      // Lancer returns.create() et sales.cancel() en parallèle
      const createPromise = helper.returnsService.create(tenantId, userId, {
        saleId: sale.id,
        items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
      });

      const cancelPromise = helper.salesService.cancel(tenantId, userId, sale.id, {
        reason: 'Test cancellation',
      });

      const results = await Promise.allSettled([createPromise, cancelPromise]);

      const createResult = results[0];
      const cancelResult = results[1];

      if (createResult.status === 'fulfilled' && cancelResult.status === 'rejected') {
        createWins++;
      } else if (createResult.status === 'rejected' && cancelResult.status === 'fulfilled') {
        cancelWins++;
      } else if (createResult.status === 'rejected' && cancelResult.status === 'rejected') {
        bothFailed++;
      } else if (createResult.status === 'fulfilled' && cancelResult.status === 'fulfilled') {
        bothSucceeded++;
      }
    }

    // Avec FOR UPDATE, les deux ne doivent JAMAIS réussir simultanément
    expect(bothSucceeded).toBe(0);

    // Au moins un des deux doit réussir dans la majorité des cas
    expect(createWins + cancelWins).toBeGreaterThan(trials * 0.8);

    console.log(`\n🔒 Test de concurrence sur ${trials} essais:`);
    console.log(`   ✅ returns.create() gagne: ${createWins}/${trials}`);
    console.log(`   ✅ sales.cancel() gagne: ${cancelWins}/${trials}`);
    console.log(`   ❌ Les deux échouent: ${bothFailed}/${trials}`);
    console.log(`   🚨 Les deux réussissent: ${bothSucceeded}/${trials} (DOIT être 0)\n`);
  });
});