import { IntegrationTestHelper } from './helpers/integration-test.helper';

/**
 * B2.a : Validation des quantités cumulées de retour
 * 
 * Règle : La somme des quantités retournées (PENDING + COMPLETED) pour un même produit
 * ne doit jamais dépasser la quantité vendue, même si :
 * - Le produit apparaît plusieurs fois dans les items du retour
 * - La vente contient le même produit sur plusieurs lignes
 * 
 * Concurrence : Deux create() simultanés dont la somme dépasse la quantité vendue
 * → un seul doit réussir grâce au verrou de ligne (SELECT ... FOR UPDATE)
 */
describe('Returns - Cumulative Quantity Validation (B2.a)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant Cumulative');
    tenantId = tenant.id;
    const user = await helper.createTestAdmin(tenantId, 'admin-cumulative@test.com');
    userId = user.id;
  });

  afterAll(async () => {
    await helper.disconnect();
  });

  it('should reject return when cumulative quantity exceeds sold quantity (PENDING)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 1',
      qty: 100,
    });

    // Créer une vente de 10 unités
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 10, priceSell: 20 }],
    });

    // Créer un premier retour de 6 unités (PENDING)
    const return1 = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 6, reason: 'BROKEN', returnToStock: true }],
    });

    expect(return1.status).toBe('PENDING');

    // Tenter de créer un second retour de 5 unités (6 + 5 = 11 > 10 vendu)
    await expect(
      helper.returnsService.create(tenantId, userId, {
        saleId: sale.id,
        items: [{ productId: product.id, qty: 5, reason: 'BROKEN', returnToStock: true }],
      }),
    ).rejects.toThrow('Quantité retournée cumulée (11) dépasse la quantité vendue (10)');
  });

  it('should reject return when cumulative quantity exceeds sold quantity (COMPLETED)', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 2',
      qty: 100,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 10, priceSell: 20 }],
    });

    // Créer et valider un retour de 7 unités
    const return1 = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 7, reason: 'BROKEN', returnToStock: true }],
    });

    await helper.returnsService.validate(tenantId, userId, return1.id);

    // Vérifier que le statut est COMPLETED
    const completedReturn = await helper.prisma.saleReturn.findUnique({
      where: { id: return1.id },
    });
    expect(completedReturn?.status).toBe('COMPLETED');

    // Tenter de créer un second retour de 4 unités (7 COMPLETED + 4 = 11 > 10)
    await expect(
      helper.returnsService.create(tenantId, userId, {
        saleId: sale.id,
        items: [{ productId: product.id, qty: 4, reason: 'BROKEN', returnToStock: true }],
      }),
    ).rejects.toThrow('Quantité retournée cumulée (11) dépasse la quantité vendue (10)');
  });

  it('should handle same product listed twice in return items', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 3',
      qty: 100,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 10, priceSell: 20 }],
    });

    // Tenter de créer un retour avec le même produit listé deux fois (5 + 6 = 11 > 10)
    await expect(
      helper.returnsService.create(tenantId, userId, {
        saleId: sale.id,
        items: [
          { productId: product.id, qty: 5, reason: 'BROKEN', returnToStock: true },
          { productId: product.id, qty: 6, reason: 'WRONG_ITEM', returnToStock: true },
        ],
      }),
    ).rejects.toThrow('Quantité retournée cumulée (11) dépasse la quantité vendue (10)');
  });

  it('should accept return when cumulative quantity equals sold quantity', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 4',
      qty: 100,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 10, priceSell: 20 }],
    });

    // Créer un premier retour de 6 unités
    await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 6, reason: 'BROKEN', returnToStock: true }],
    });

    // Créer un second retour de 4 unités (6 + 4 = 10, exactement la quantité vendue)
    const return2 = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 4, reason: 'BROKEN', returnToStock: true }],
    });

    expect(return2.status).toBe('PENDING');
  });

  it('should handle sale with same product on multiple lines', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 5',
      qty: 100,
    });

    // Créer une vente avec le même produit sur 2 lignes (5 + 3 = 8 total)
    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [
        { productId: product.id, qty: 5, priceSell: 20 },
        { productId: product.id, qty: 3, priceSell: 20 },
      ],
    });

    // Créer un retour de 6 unités (OK car 6 <= 8)
    const return1 = await helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 6, reason: 'BROKEN', returnToStock: true }],
    });

    expect(return1.status).toBe('PENDING');

    // Tenter de créer un second retour de 3 unités (6 + 3 = 9 > 8)
    await expect(
      helper.returnsService.create(tenantId, userId, {
        saleId: sale.id,
        items: [{ productId: product.id, qty: 3, reason: 'BROKEN', returnToStock: true }],
      }),
    ).rejects.toThrow('Quantité retournée cumulée (9) dépasse la quantité vendue (8)');
  });

  it('should handle concurrent return creation with row-level locking', async () => {
    const category = await helper.createTestCategory(tenantId);
    const product = await helper.createTestProduct(tenantId, category.id, {
      name: 'Product Test 6',
      qty: 100,
    });

    const sale = await helper.salesService.create(tenantId, userId, {
      paymentMethod: 'CASH',
      items: [{ productId: product.id, qty: 10, priceSell: 20 }],
    });

    // Tenter de créer deux retours simultanés de 6 unités chacun (12 > 10)
    // Grâce au verrou FOR UPDATE, un seul doit réussir
    const promise1 = helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 6, reason: 'BROKEN', returnToStock: true }],
    });

    const promise2 = helper.returnsService.create(tenantId, userId, {
      saleId: sale.id,
      items: [{ productId: product.id, qty: 6, reason: 'BROKEN', returnToStock: true }],
    });

    const results = await Promise.allSettled([promise1, promise2]);

    const successes = results.filter((r) => r.status === 'fulfilled');
    const failures = results.filter((r) => r.status === 'rejected');

    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);

    if (failures[0].status === 'rejected') {
      expect(failures[0].reason.message).toMatch(/Quantité retournée cumulée.*dépasse/);
    }
  });
});