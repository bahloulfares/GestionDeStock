import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreatePurchaseOrderDto } from '../src/purchases/dto/purchase.dto';

/**
 * E7.2b : PurchaseItemDto.priceBuy <=3 décimales, >=0, <=9999999.999 ; qty @Max(1000000).
 * Vrai ValidationPipe -> 400 propre, jamais 500. (Même contrôle que priceBuy produit.)
 */
describe('E7.2b - PurchaseItemDto bornes prix + quantité (vrai ValidationPipe)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });

  const base = { supplierId: 's1', items: [{ productId: 'p1', qty: 1, priceBuy: 1 }] };
  const toDto = (items: unknown): Promise<CreatePurchaseOrderDto> =>
    pipe.transform({ supplierId: 's1', items }, { type: 'body', metatype: CreatePurchaseOrderDto });

  // prix refusé
  const badPrice = [1.0004, 10000000, -1, NaN, 'abc', 9999999.9991];
  for (const p of badPrice) {
    it(`priceBuy refusé 400 : ${JSON.stringify(p) ?? 'null'}`, async () => {
      await expect(toDto([{ productId: 'p1', qty: 1, priceBuy: p }])).rejects.toThrow(BadRequestException);
    });
  }

  it('priceBuy 9999999.999 accepté', async () => {
    const dto = await toDto([{ productId: 'p1', qty: 1, priceBuy: 9999999.999 }]);
    expect(dto.items[0].priceBuy).toBe(9999999.999);
  });

  it('priceBuy 0 accepté', async () => {
    const dto = await toDto([{ productId: 'p1', qty: 1, priceBuy: 0 }]);
    expect(dto.items[0].priceBuy).toBe(0);
  });

  it('qty 1000001 refusée 400', async () => {
    await expect(toDto([{ productId: 'p1', qty: 1000001, priceBuy: 1 }])).rejects.toThrow(BadRequestException);
  });

  it('qty 1000000 acceptée', async () => {
    const dto = await toDto([{ productId: 'p1', qty: 1000000, priceBuy: 1 }]);
    expect(dto.items[0].qty).toBe(1000000);
  });

  it('base valide acceptée', async () => {
    const dto = await pipe.transform(base, { type: 'body', metatype: CreatePurchaseOrderDto });
    expect(dto.items[0].priceBuy).toBe(1);
  });
});
