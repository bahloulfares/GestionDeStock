import { ConflictException } from '@nestjs/common';
import { IntegrationTestHelper } from './helpers/integration-test.helper';

/**
 * E6.2 : purchases.validate() renseigne le coût du produit UNIQUEMENT s'il est NULL
 * et si le prix de la ligne est strictement positif, atomiquement, sans écraser,
 * sans remettre à NULL, même produit sur deux lignes = première renseigne,
 * double validation = aucun second effet, échec de transaction = rien écrit.
 * Prix lu en base (purchase_items.price_buy), jamais une valeur client.
 */
describe('E6.2 - purchases.validate renseigne le coût produit si vide (integration)', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let supplierId: string;
  let adminId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant E6.2');
    tenantId = tenant.id;
    const admin = await helper.createTestAdmin(tenantId);
    adminId = admin.id;
    const supplier = await helper.prisma.supplier.create({ data: { tenantId, name: 'Fournisseur E6' } });
    supplierId = supplier.id;
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  async function makeProduct(priceBuy: number | null, reference: string) {
    return helper.prisma.product.create({
      data: {
        tenantId,
        name: `P ${reference}`,
        reference,
        priceSell: 100,
        qty: 0,
        minStock: 5,
        ...(priceBuy === null ? {} : { priceBuy }),
      },
    });
  }

  async function makeOrder(items: Array<{ productId: string; qty: number; priceBuy: number }>) {
    return helper.prisma.purchaseOrder.create({
      data: {
        tenantId,
        supplierId,
        createdBy: adminId,
        status: 'DRAFT',
        items: { create: items },
      },
    });
  }

  async function rawPriceBuy(id: string): Promise<string | null> {
    const rows = await helper.prisma.$queryRawUnsafe<Array<{ price_buy: string | null }>>(
      'SELECT price_buy FROM products WHERE id = $1',
      id,
    );
    return rows[0].price_buy;
  }

  it('cas 1 : coût NULL puis achat validé -> devient le prix de la ligne', async () => {
    const p = await makeProduct(null, 'E6-C1');
    const order = await makeOrder([{ productId: p.id, qty: 3, priceBuy: 12.5 }]);
    expect(await rawPriceBuy(p.id)).toBeNull();

    await helper.purchasesService.validate(tenantId, adminId, order.id);

    expect(Number(await rawPriceBuy(p.id))).toBe(12.5);
  });

  it('cas 2 : coût déjà renseigné -> inchangé', async () => {
    const p = await makeProduct(5, 'E6-C2');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 9 }]);

    await helper.purchasesService.validate(tenantId, adminId, order.id);

    expect(Number(await rawPriceBuy(p.id))).toBe(5);
  });

  it('cas 3 : prix de ligne 0 -> inchangé (NULL reste NULL)', async () => {
    const p = await makeProduct(null, 'E6-C3');
    const order = await makeOrder([{ productId: p.id, qty: 2, priceBuy: 0 }]);

    await helper.purchasesService.validate(tenantId, adminId, order.id);

    expect(await rawPriceBuy(p.id)).toBeNull();
  });

  it('cas 4 : même produit sur deux lignes -> la première (création) renseigne, la seconde non', async () => {
    const p = await makeProduct(null, 'E6-C4');
    const order = await makeOrder([
      { productId: p.id, qty: 1, priceBuy: 4 }, // ligne créée en 1er
      { productId: p.id, qty: 1, priceBuy: 7 }, // ligne créée en 2e
    ]);

    await helper.purchasesService.validate(tenantId, adminId, order.id);

    expect(Number(await rawPriceBuy(p.id))).toBe(4); // première, pas 7
  });

  it('cas 5 : double validation -> aucun second effet (ConflictException, coût inchangé)', async () => {
    const p = await makeProduct(null, 'E6-C5');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 6 }]);

    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(6);
    const qtyAfterFirst = (await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty;

    await expect(helper.purchasesService.validate(tenantId, adminId, order.id)).rejects.toThrow(ConflictException);

    expect(Number(await rawPriceBuy(p.id))).toBe(6);
    expect((await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty).toBe(qtyAfterFirst); // pas de second incrément
  });

  it('cas 6 : validation qui échoue -> rien n’est écrit, le coût reste NULL', async () => {
    const p = await makeProduct(null, 'E6-C6');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 8 }]);

    // force un échec DANS la transaction, après tous les updates -> rollback complet
    const realTransaction = helper.prisma.$transaction.bind(helper.prisma);
    const spy = jest.spyOn(helper.prisma, '$transaction').mockImplementation(async (fn: any, opts: any) => {
      return realTransaction(async (tx: any) => {
        await fn(tx);
        throw new Error('forced rollback');
      }, opts);
    });

    await expect(helper.purchasesService.validate(tenantId, adminId, order.id)).rejects.toThrow('forced rollback');

    spy.mockRestore();

    expect(await rawPriceBuy(p.id)).toBeNull(); // coût reste NULL
    // rien n'est écrit : stock non incrémenté, statut reste DRAFT
    expect((await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty).toBe(0);
    expect((await helper.prisma.purchaseOrder.findUnique({ where: { id: order.id } }))!.status).toBe('DRAFT');
  });

  it('cas f : cancel() ne remet jamais le coût à NULL', async () => {
    const p = await makeProduct(null, 'E6-CF');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 10 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(10);

    // annulation d'un achat déjà validé -> refusée ; en tout cas coût non remis à NULL
    await expect(helper.purchasesService.cancel(tenantId, adminId, order.id)).rejects.toThrow();
    expect(Number(await rawPriceBuy(p.id))).toBe(10);
  });
});
