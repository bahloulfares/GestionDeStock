import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { ProductsService } from '../src/products/products.service';
import { ProductsController } from '../src/products/products.controller';
import { RolesGuard } from '../src/common/guards/roles.guard';

/**
 * E7.5 (réécriture E6.2 `purchases-validate-cost`) : `purchases.validate()` met le coût produit
 * au DERNIER PRIX D'ACHAT (ligne strictement positive), historique `product_cost_history`.
 *
 * Mapping ancien E6.2 -> nouveau E7 (aucun cas supprimé) :
 * - cas1 (coût NULL -> prix ligne)            -> 'cas1' + 'achat 8 puis 9' (E7.5)
 * - cas2 (coût déjà renseigné INCHANGÉ E6)    -> **REECRIT 'cas2 : coût déjà renseigné... DERNIER GAGNE'**
 * - cas3 (prix ligne 0 inchangé + rien)       -> 'cas3'
 * - cas4 (2 lignes : PREMIERE renseigne E6)   -> **REECRIT 'cas4 : ... DERNIERE gagne'**
 * - cas5 (double validation sans 2e effet)    -> 'cas5' + pas de 2e ligne d'historique
 * - cas6 (échec transaction : rien écrit)     -> 'cas6' + aucune ligne d'historique
 * - cas f (cancel ne remet pas à NULL)        -> 'cas f'
 * + E7.5 : achat 8 puis 9 ; coût NULL puis achat ; même produit 2 lignes ; deux validations simultanées ;
 *   modification manuelle journalisée avec utilisateur ; EMPLOYEE refusé 403 ; autre tenant ne voit pas l'historique.
 * + E7.1 note : produits existants sans historique rétroactif.
 */
describe('E7.5 - purchases.validate dernier prix + historique (integration)', () => {
  let helper: IntegrationTestHelper;
  let products: ProductsService;
  let tenantId: string;
  let supplierId: string;
  let adminId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
    products = new ProductsService(helper.prisma as any);
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant E7.5');
    tenantId = tenant.id;
    const admin = await helper.createTestAdmin(tenantId);
    adminId = admin.id;
    const supplier = await helper.prisma.supplier.create({ data: { tenantId, name: 'Fournisseur E7' } });
    supplierId = supplier.id;
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  async function makeProduct(priceBuy: number | null, reference: string, tId = tenantId) {
    return helper.prisma.product.create({
      data: { tenantId: tId, name: `P ${reference}`, reference, priceSell: 100, qty: 0, minStock: 5, ...(priceBuy === null ? {} : { priceBuy }) },
    });
  }

  async function makeOrder(items: Array<{ productId: string; qty: number; priceBuy: number }>, tId = tenantId) {
    return helper.prisma.purchaseOrder.create({ data: { tenantId: tId, supplierId, createdBy: adminId, status: 'DRAFT', items: { create: items } } });
  }

  async function rawPriceBuy(id: string): Promise<string | null> {
    const rows = await helper.prisma.$queryRawUnsafe<Array<{ price_buy: string | null }>>('SELECT price_buy FROM products WHERE id = $1', id);
    return rows[0].price_buy;
  }

  async function history(productId: string, tId = tenantId) {
    return helper.prisma.productCostHistory.findMany({ where: { tenantId: tId, productId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  // ---- E7.5 : achat à 8 puis achat à 9 -> coût 9, deux lignes d'historique ----
  it('E7.5 achat à 8 puis achat à 9 : coût 9, deux lignes d historique', async () => {
    const p = await makeProduct(null, 'E7-8-9');
    const o1 = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 8 }]);
    await helper.purchasesService.validate(tenantId, adminId, o1.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(8);
    const o2 = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 9 }]);
    await helper.purchasesService.validate(tenantId, adminId, o2.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(9);
    const h = await history(p.id);
    expect(h.length).toBe(2);
    expect(Number(h[0].newCost)).toBe(8); expect(h[0].oldCost).toBeNull(); expect(Number(h[0].oldCost ?? NaN)).toBeNaN();
    expect(Number(h[1].newCost)).toBe(9); expect(Number(h[1].oldCost)).toBe(8);
    expect(h.every((x) => x.source === 'PURCHASE_VALIDATE')).toBe(true);
    expect(h.every((x) => x.userId === adminId)).toBe(true);
  });

  // ---- cas 1 : coût NULL puis achat validé -> devient le prix de la ligne ----
  it('cas1 : coût NULL puis achat validé -> devient le prix de la ligne', async () => {
    const p = await makeProduct(null, 'E7-C1');
    const order = await makeOrder([{ productId: p.id, qty: 3, priceBuy: 12.5 }]);
    expect(await rawPriceBuy(p.id)).toBeNull();
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(12.5);
    const h = await history(p.id);
    expect(h.length).toBe(1); expect(h[0].oldCost).toBeNull(); expect(Number(h[0].newCost)).toBe(12.5);
    expect(h[0].lineQty).toBe(3); expect(h[0].stockBefore).toBe(0); expect(h[0].purchaseId).toBe(order.id);
  });

  // ---- cas 2 (REECRIT E6) : coût déjà renseigné + achat à autre prix -> DERNIER GAGNE ----
  it('cas2 : coût déjà renseigné + achat à autre prix -> remplacé (dernier gagne) + historique', async () => {
    const p = await makeProduct(5, 'E7-C2');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 9 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(9); // E6: inchangé 5 ; E7: dernier 9
    const h = await history(p.id);
    expect(h.length).toBe(1); expect(Number(h[0].oldCost)).toBe(5); expect(Number(h[0].newCost)).toBe(9);
  });

  // ---- cas 3 : prix de ligne 0 -> inchangé + aucune ligne ----
  it('cas3 : prix de ligne 0 -> inchangé, aucune ligne', async () => {
    const p = await makeProduct(null, 'E7-C3');
    const order = await makeOrder([{ productId: p.id, qty: 2, priceBuy: 0 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(await rawPriceBuy(p.id)).toBeNull();
    expect((await history(p.id)).length).toBe(0);
  });

  // ---- cas 4 (REECRIT E6) : même produit sur deux lignes -> ordre création, DERNIERE gagne ----
  it('cas4 : même produit sur deux lignes -> ordre création, dernière gagne, une ligne par changement', async () => {
    const p = await makeProduct(null, 'E7-C4');
    const order = await makeOrder([
      { productId: p.id, qty: 1, priceBuy: 4 }, // créée 1er
      { productId: p.id, qty: 1, priceBuy: 7 }, // créée 2e
    ]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(7); // E6: 4 ; E7: dernière 7
    const h = await history(p.id);
    expect(h.length).toBe(2);
    expect(Number(h[0].newCost)).toBe(4); expect(Number(h[1].newCost)).toBe(7); expect(Number(h[1].oldCost)).toBe(4);
    // stock_before lu juste avant CET incrément : ligne1 stock0, ligne2 stock1
    expect(h[0].stockBefore).toBe(0); expect(h[1].stockBefore).toBe(1);
  });

  // ---- cas 5 : double validation -> aucun second effet ----
  it('cas5 : double validation -> ConflictException, aucun second effet, pas de 2e ligne', async () => {
    const p = await makeProduct(null, 'E7-C5');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 6 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(6);
    const histAfterFirst = (await history(p.id)).length;
    const qtyAfterFirst = (await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty;
    await expect(helper.purchasesService.validate(tenantId, adminId, order.id)).rejects.toThrow(ConflictException);
    expect(Number(await rawPriceBuy(p.id))).toBe(6);
    expect((await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty).toBe(qtyAfterFirst);
    expect((await history(p.id)).length).toBe(histAfterFirst);
  });

  // ---- E7.5 : deux validations simultanées sur le même produit ----
  it('E7.5 deux validations simultanées même produit : historique cohérent, coût final = dernier new_cost', async () => {
    const p = await makeProduct(null, 'E7-CONC');
    const o1 = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 8 }]);
    const o2 = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 9 }]);

    await Promise.all([
      helper.purchasesService.validate(tenantId, adminId, o1.id),
      helper.purchasesService.validate(tenantId, adminId, o2.id),
    ]);

    const finalPrice = Number(await rawPriceBuy(p.id));
    expect([8, 9]).toContain(finalPrice);
    const h = await history(p.id);
    // historique cohérent : 2 changements, chaînage old->new, coût final = dernier new_cost
    expect(h.length).toBe(2);
    const first = h[0]; const last = h[1];
    expect(first.oldCost).toBeNull();
    expect(Number(last.oldCost)).toBe(Number(first.newCost));
    expect(Number(last.newCost)).toBe(finalPrice);
    expect(Number((await helper.prisma.product.findUnique({ where: { id: p.id } }))!.priceBuy!)).toBe(finalPrice);
  });

  // ---- cas 6 : validation qui échoue -> rien écrit, coût reste NULL, aucune ligne ----
  it('cas6 : validation qui échoue -> rien écrit, coût reste NULL, aucune ligne d historique', async () => {
    const p = await makeProduct(null, 'E7-C6');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 8 }]);
    const realTransaction = helper.prisma.$transaction.bind(helper.prisma);
    const spy = jest.spyOn(helper.prisma, '$transaction').mockImplementation(async (fn: any, opts: any) => {
      return realTransaction(async (tx: any) => { await fn(tx); throw new Error('forced rollback'); }, opts);
    });
    await expect(helper.purchasesService.validate(tenantId, adminId, order.id)).rejects.toThrow('forced rollback');
    spy.mockRestore();
    expect(await rawPriceBuy(p.id)).toBeNull();
    expect((await helper.prisma.product.findUnique({ where: { id: p.id } }))!.qty).toBe(0);
    expect((await helper.prisma.purchaseOrder.findUnique({ where: { id: order.id } }))!.status).toBe('DRAFT');
    expect((await history(p.id)).length).toBe(0);
  });

  // ---- cas f : cancel() ne remet jamais le coût à NULL ----
  it('cas f : cancel() ne remet jamais le coût à NULL', async () => {
    const p = await makeProduct(null, 'E7-CF');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 10 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect(Number(await rawPriceBuy(p.id))).toBe(10);
    await expect(helper.purchasesService.cancel(tenantId, adminId, order.id)).rejects.toThrow();
    expect(Number(await rawPriceBuy(p.id))).toBe(10);
  });

  // ---- E7.5 : modification manuelle journalisée avec l'utilisateur ----
  it('E7.5 modification manuelle journalisée avec l utilisateur (MANUAL_EDIT)', async () => {
    const p = await makeProduct(5, 'E7-MAN');
    await products.update(tenantId, p.id, { priceBuy: 11 } as any, adminId);
    const h = await history(p.id);
    expect(h.some((x) => x.source === 'MANUAL_EDIT' && Number(x.oldCost) === 5 && Number(x.newCost) === 11 && x.userId === adminId)).toBe(true);
  });

  // ---- E7.5 : EMPLOYEE refusé 403 (GET /products/:id/cost-history @Roles ADMIN) ----
  it('E7.5 EMPLOYEE refusé 403 sur l historique', async () => {
    const guard = new RolesGuard(new Reflector());
    const ctx = {
      getHandler: () => (ProductsController.prototype as any).getCostHistory,
      getClass: () => ProductsController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role: 'EMPLOYEE', sub: adminId, tenantId } }) }),
    } as any;
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  // ---- E7.5 : un autre tenant ne voit pas l'historique ----
  it('E7.5 un autre tenant ne voit pas l historique (filtré par tenant)', async () => {
    const p = await makeProduct(null, 'E7-TENANT');
    const order = await makeOrder([{ productId: p.id, qty: 1, priceBuy: 8 }]);
    await helper.purchasesService.validate(tenantId, adminId, order.id);
    expect((await history(p.id)).length).toBeGreaterThan(0);

    const otherTenant = await helper.createTestTenant('Autre Tenant');
    // service GET cost-history filtré tenant
    const res = await products.getCostHistory(otherTenant.id, p.id, 1, 50);
    expect(res.total).toBe(0); expect(res.data.length).toBe(0);
    // et DB : pas de fuite cross-tenant
    expect((await history(p.id, otherTenant.id)).length).toBe(0);
  });
});
