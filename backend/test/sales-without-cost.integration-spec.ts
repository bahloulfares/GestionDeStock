import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { PaymentMethod } from '@prisma/client';

/**
 * E3 : un produit sans prix d'achat (products.price_buy NULL) ne bloque pas la vente.
 * La ligne sale_items est creee avec cost_price_at_sale NULL (jamais 0, jamais un defaut),
 * le stock est decremente.
 */
describe('E3 - vente d un produit sans prix d achat (integration)', () => {
  let helper: IntegrationTestHelper;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
  });

  beforeEach(async () => {
    await helper.cleanup();
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  it('vente d un produit sans priceBuy reussit : costPriceAtSale NULL + stock decremente', async () => {
    const tenant = await helper.createTestTenant('Tenant E3');
    const admin = await helper.createTestAdmin(tenant.id);
    const category = await helper.createTestCategory(tenant.id, 'Cat E3');

    // produit SANS prix d'achat : priceBuy omis -> NULL en base
    const product = await helper.prisma.product.create({
      data: {
        tenantId: tenant.id,
        categoryId: category.id,
        name: 'Produit sans cout',
        reference: `E3-NOCOST-${Date.now()}`,
        priceSell: 100,
        qty: 10,
        minStock: 5,
      },
    });

    const qtyBefore = product.qty;

    const sale = await helper.salesService.create(tenant.id, admin.id, {
      paymentMethod: PaymentMethod.CASH,
      items: [{ productId: product.id, qty: 2, priceSell: 100 }],
    });

    // la vente reussit
    expect(sale).toBeDefined();

    // ligne creee avec costPriceAtSale = null (pas 0)
    const item = await helper.prisma.saleItem.findFirst({ where: { saleId: sale.id } });
    expect(item).not.toBeNull();
    expect(item!.costPriceAtSale).toBeNull();

    // preuve en SQL brut : NULL, pas 0
    const raw = await helper.prisma.$queryRawUnsafe<Array<{ cost_price_at_sale: string | null }>>(
      'SELECT cost_price_at_sale FROM sale_items WHERE product_id = $1',
      product.id,
    );
    expect(raw.length).toBe(1);
    expect(raw[0].cost_price_at_sale).toBeNull();

    // stock decremente
    const after = await helper.prisma.product.findUnique({ where: { id: product.id } });
    expect(after!.qty).toBe(qtyBefore - 2);
  });
});
