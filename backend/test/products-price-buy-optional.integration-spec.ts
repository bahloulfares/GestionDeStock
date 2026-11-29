import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { ProductsService } from '../src/products/products.service';
import { CreateProductDto, UpdateProductDto } from '../src/products/dto/product.dto';

/**
 * E5 : prix d'achat (products.price_buy) OPTIONNEL, backend + frontend.
 * - creation sans coût -> NULL en base, API renvoie null
 * - creation avec '' -> null
 * - update priceBuy:null -> efface ; update champ omis -> inchangé
 * - coût négatif / NaN / texte non numérique -> refusé (ValidationPipe réel)
 * Passe sur mvp_test recréée depuis les migrations.
 */
describe('E5 - priceBuy optionnel (integration + DTO validation)', () => {
  let helper: IntegrationTestHelper;
  let products: ProductsService;
  let tenantId: string;

  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });

  const toCreateDto = (body: unknown): Promise<CreateProductDto> =>
    pipe.transform(body, { type: 'body', metatype: CreateProductDto });
  const toUpdateDto = (body: unknown): Promise<UpdateProductDto> =>
    pipe.transform(body, { type: 'body', metatype: UpdateProductDto });

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    products = new ProductsService(helper.prisma as any);
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant E5');
    tenantId = tenant.id;
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  async function rawPriceBuy(id: string): Promise<string | null> {
    const rows = await helper.prisma.$queryRawUnsafe<Array<{ price_buy: string | null }>>(
      'SELECT price_buy FROM products WHERE id = $1',
      id,
    );
    return rows[0].price_buy;
  }

  it('creation sans coût : NULL en base + API renvoie null', async () => {
    const dto = await toCreateDto({ name: 'Sans cout', priceSell: 100 });
    const created = await products.create(tenantId, dto);

    expect(created.priceBuy).toBeNull();
    expect(await rawPriceBuy(created.id)).toBeNull();

    // mapProduct : p.priceBuy != null ? Number(...) : null (API renvoie null, pas 0)
    const listed = await products.findAll(tenantId);
    expect(listed.data.find((p: any) => p.id === created.id)!.priceBuy).toBeNull();
  });

  it("creation avec '' : null", async () => {
    const dto = await toCreateDto({ name: 'Vide', priceSell: 100, priceBuy: '' });
    const created = await products.create(tenantId, dto);

    expect(created.priceBuy).toBeNull();
    expect(await rawPriceBuy(created.id)).toBeNull();
  });

  it('mise à jour avec null : efface le coût', async () => {
    const created = await products.create(
      tenantId,
      await toCreateDto({ name: 'P', priceSell: 100, priceBuy: 10 }),
    );
    expect(created.priceBuy).toBe(10);

    const dto = await toUpdateDto({ priceBuy: null });
    const updated = await products.update(tenantId, created.id, dto);

    expect(updated.priceBuy).toBeNull();
    expect(await rawPriceBuy(created.id)).toBeNull();
  });

  it('mise à jour sans le champ : inchangé', async () => {
    const created = await products.create(
      tenantId,
      await toCreateDto({ name: 'P', priceSell: 100, priceBuy: 10 }),
    );

    const dto = await toUpdateDto({ name: 'P2' });
    const updated = await products.update(tenantId, created.id, dto);

    expect(updated.name).toBe('P2');
    expect(updated.priceBuy).toBe(10);
    expect(await rawPriceBuy(created.id)).not.toBeNull();
  });

  it('coût négatif refusé (création + mise à jour)', async () => {
    await expect(toCreateDto({ name: 'Neg', priceSell: 100, priceBuy: -1 })).rejects.toThrow(BadRequestException);
    const created = await products.create(tenantId, await toCreateDto({ name: 'P', priceSell: 100, priceBuy: 10 }));
    await expect(toUpdateDto({ priceBuy: -5 })).rejects.toThrow(BadRequestException);
    // inchangé après refus
    expect(await rawPriceBuy(created.id)).not.toBeNull();
  });

  it('NaN ou texte non numérique refusé', async () => {
    await expect(toCreateDto({ name: 'NaN', priceSell: 100, priceBuy: NaN })).rejects.toThrow(BadRequestException);
    await expect(toCreateDto({ name: 'Txt', priceSell: 100, priceBuy: 'abc' })).rejects.toThrow(BadRequestException);
    await expect(toUpdateDto({ priceBuy: 'abc' })).rejects.toThrow(BadRequestException);
    await expect(toUpdateDto({ priceBuy: NaN })).rejects.toThrow(BadRequestException);
  });
});
