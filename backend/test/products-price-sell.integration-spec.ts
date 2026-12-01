import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { ProductsService } from '../src/products/products.service';
import { CreateProductDto, UpdateProductDto } from '../src/products/dto/product.dto';

/**
 * J1.1 : prix de vente produit requis, nombre fini, >= 0.001, <= 3 décimales, < 10 000 000,
 * création ET mise à jour, via le VRAI ValidationPipe. Champ vide refusé, jamais converti en 0.
 * Même plafond + 3 décimales pour priceBuy quand renseigné -> 400 propre, pas 500.
 */
describe('J1.1 - priceSell produit requis/bornes + priceBuy plafond (integration + vrai ValidationPipe)', () => {
  let helper: IntegrationTestHelper;
  let products: ProductsService;
  let tenantId: string;

  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });

  const toCreate = (body: unknown): Promise<CreateProductDto> => pipe.transform(body, { type: 'body', metatype: CreateProductDto });
  const toUpdate = (body: unknown): Promise<UpdateProductDto> => pipe.transform(body, { type: 'body', metatype: UpdateProductDto });

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    products = new ProductsService(helper.prisma as any);
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant J1.1');
    tenantId = tenant.id;
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  async function rawPriceSell(id: string): Promise<string | null> {
    const rows = await helper.prisma.$queryRawUnsafe<Array<{ price_sell: string | null }>>('SELECT price_sell FROM products WHERE id = $1', id);
    return rows[0].price_sell;
  }

  // ---------- prix de vente REFUSÉ ----------
  const rejectedSell = ['', '   ', 0, -1, -0.001, 1.0004, 0.0001, 10000000, NaN, 'abc', null];
  for (const bad of rejectedSell) {
    it(`prix de vente refusé à la création : ${JSON.stringify(bad) ?? 'null'}`, async () => {
      await expect(toCreate({ name: 'X', priceSell: bad })).rejects.toThrow(BadRequestException);
    });
  }

  it('prix de vente manquant refusé à la création', async () => {
    await expect(toCreate({ name: 'X' })).rejects.toThrow(BadRequestException);
  });

  // ---------- prix de vente ACCEPTÉ ----------
  it('0.001 accepté', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 0.001 }));
    expect(Number(await rawPriceSell(p.id))).toBe(0.001);
  });

  it('12.5 accepté', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 12.5 }));
    expect(Number(await rawPriceSell(p.id))).toBe(12.5);
  });

  it('9999999.999 accepté (< 10 000 000, 3 décimales)', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 9999999.999 }));
    expect(Number(await rawPriceSell(p.id))).toBe(9999999.999);
  });

  it('10000.000 accepté (3 décimales, 0 trailing)', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 10000 }));
    expect(Number(await rawPriceSell(p.id))).toBe(10000);
  });

  // ---------- mise à jour ----------
  it('mise à jour avec prix vide refusée et valeur inchangée', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 50 }));
    await expect(toUpdate({ priceSell: '' })).rejects.toThrow(BadRequestException);
    expect(Number(await rawPriceSell(p.id))).toBe(50); // inchangé
  });

  it('mise à jour avec priceSell:null refusée (non nullable)', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 50 }));
    await expect(toUpdate({ priceSell: null })).rejects.toThrow(BadRequestException);
    expect(Number(await rawPriceSell(p.id))).toBe(50);
  });

  it('mise à jour avec prix 0 / négatif / 1.0004 / 10000000 refusée, inchangé', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 50 }));
    for (const bad of [0, -1, 1.0004, 10000000, NaN, 'abc']) {
      await expect(toUpdate({ priceSell: bad })).rejects.toThrow(BadRequestException);
    }
    expect(Number(await rawPriceSell(p.id))).toBe(50);
  });

  it('mise à jour champ omis = inchangé', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 50 }));
    const dto = await toUpdate({ name: 'Y' });
    const updated = await products.update(tenantId, p.id, dto);
    expect(updated.priceSell).toBe(50);
  });

  it('mise à jour avec 0.001 accepté', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 50 }));
    const updated = await products.update(tenantId, p.id, await toUpdate({ priceSell: 0.001 }));
    expect(updated.priceSell).toBe(0.001);
  });

  // ---------- priceBuy : même plafond + 3 décimales quand renseigné, null autorisé, 400 pas 500 ----------
  it('priceBuy 1.0004 refusé 400', async () => {
    await expect(toCreate({ name: 'X', priceSell: 100, priceBuy: 1.0004 })).rejects.toThrow(BadRequestException);
  });

  it('priceBuy >3 décimales refusé 400', async () => {
    await expect(toCreate({ name: 'X', priceSell: 100, priceBuy: 0.0001 })).rejects.toThrow(BadRequestException);
  });

  it('priceBuy 10000000 refusé 400 (< 10 000 000)', async () => {
    await expect(toCreate({ name: 'X', priceSell: 100, priceBuy: 10000000 })).rejects.toThrow(BadRequestException);
  });

  it('priceBuy négatif refusé 400', async () => {
    await expect(toCreate({ name: 'X', priceSell: 100, priceBuy: -1 })).rejects.toThrow(BadRequestException);
  });

  it('priceBuy null autorisé + pas de 500 DB', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 100, priceBuy: null }));
    expect(p.priceBuy).toBeNull();
  });

  it('priceBuy 9999999.999 accepté', async () => {
    const p = await products.create(tenantId, await toCreate({ name: 'X', priceSell: 100, priceBuy: 9999999.999 }));
    expect(Number(p.priceBuy)).toBe(9999999.999);
  });
});
