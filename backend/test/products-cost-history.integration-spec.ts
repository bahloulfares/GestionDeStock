import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { ProductsService } from '../src/products/products.service';
import { CreateProductDto, UpdateProductDto } from '../src/products/dto/product.dto';

/**
 * E7.3 : products.create/update transaction + SELECT FOR UPDATE ; historique produit
 * si priceBuy change réellement (CREATE / MANUAL_EDIT), utilisateur authentifié ; aucune ligne si identique.
 */
describe('E7.3 - historique prix d achat create/update (integration)', () => {
  let helper: IntegrationTestHelper;
  let products: any; // 'any' pour rester compilable contre l'ancien code (preuve rouge assertion, pas erreur TS)
  let tenantId: string;
  let userId: string;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    products = new ProductsService(helper.prisma as any);
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant E7.3');
    tenantId = tenant.id;
    const admin = await helper.createTestAdmin(tenantId, 'admin@e73.test');
    userId = admin.id;
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  const baseCreate = (over: Partial<CreateProductDto> = {}): CreateProductDto => ({
    name: 'P', priceSell: 100, ...over,
  });

  it('création avec valeur -> historique CREATE old=null + utilisateur', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: 7 }), userId);
    const hist = await helper.prisma.productCostHistory.findMany({ where: { tenantId, productId: p.id } });
    expect(hist.length).toBe(1);
    expect(hist[0].source).toBe('CREATE');
    expect(hist[0].oldCost).toBeNull();
    expect(Number(hist[0].newCost)).toBe(7);
    expect(hist[0].userId).toBe(userId);
  });

  it('création sans coût -> aucune ligne', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: null }), userId);
    expect(await helper.prisma.productCostHistory.count({ where: { productId: p.id } })).toBe(0);
  });

  it('modification vers une autre valeur -> MANUAL_EDIT old/new', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: 5 }), userId);
    await products.update(tenantId, p.id, { priceBuy: 9 } as UpdateProductDto, userId);
    const hist = await helper.prisma.productCostHistory.findMany({ where: { productId: p.id }, orderBy: { createdAt: 'asc' } });
    const last = hist[hist.length - 1];
    expect(last.source).toBe('MANUAL_EDIT');
    expect(Number(last.oldCost)).toBe(5);
    expect(Number(last.newCost)).toBe(9);
    expect(last.userId).toBe(userId);
  });

  it('modification vers null -> MANUAL_EDIT new=null', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: 5 }), userId);
    await products.update(tenantId, p.id, { priceBuy: null } as UpdateProductDto, userId);
    const hist = await helper.prisma.productCostHistory.findMany({ where: { productId: p.id }, orderBy: { createdAt: 'asc' } });
    const last = hist[hist.length - 1];
    expect(last.source).toBe('MANUAL_EDIT');
    expect(Number(last.oldCost)).toBe(5);
    expect(last.newCost).toBeNull();
  });

  it('valeur identique -> aucune nouvelle ligne', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: 5 }), userId);
    const before = await helper.prisma.productCostHistory.count({ where: { productId: p.id } });
    await products.update(tenantId, p.id, { priceBuy: 5 } as UpdateProductDto, userId);
    expect(await helper.prisma.productCostHistory.count({ where: { productId: p.id } })).toBe(before);
  });

  it('autre champ modifié / priceBuy omis -> aucune ligne', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: 5 }), userId);
    const before = await helper.prisma.productCostHistory.count({ where: { productId: p.id } });
    await products.update(tenantId, p.id, { name: 'P2' } as UpdateProductDto, userId);
    await products.update(tenantId, p.id, { priceSell: 120 } as UpdateProductDto, userId);
    expect(await helper.prisma.productCostHistory.count({ where: { productId: p.id } })).toBe(before);
  });

  it('null -> null (reste inconnu) -> aucune ligne', async () => {
    const p = await products.create(tenantId, baseCreate({ priceBuy: null }), userId);
    await products.update(tenantId, p.id, { priceBuy: null } as UpdateProductDto, userId);
    expect(await helper.prisma.productCostHistory.count({ where: { productId: p.id } })).toBe(0);
  });
});
