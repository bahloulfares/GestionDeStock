import { IntegrationTestHelper } from './helpers/integration-test.helper';
import { DashboardService } from '../src/dashboard/dashboard.service';
import { ReportsService } from '../src/reports/reports.service';

/**
 * C3 : valeur du stock avec produits sans coût d'achat.
 * Un produit sans priceBuy en base (NULL) est exclu de la valeur,
 * signalé via stockValueIncomplete=true et compté dans productsWithoutCost.
 * Preuve rouge : revenir au calcul `sum + Number(priceBuy) * qty` (Number(null)=0,
 * sans flag ni compteur) fait échouer ce test.
 *
 * Note : la base réelle a `price_buy NOT NULL` alors que le schéma Prisma déclare
 * `priceBuy Decimal?` (dérive schéma = Bloc E, hors périmètre, NON corrigée).
 * Pour insérer un produit sans priceBuy, on relâche la contrainte UNIQUEMENT dans
 * la base de test jetable (SQL brut, aucune migration, aucun changement de schéma).
 */
describe('C3 - valeur du stock avec produit sans priceBuy', () => {
  let helper: IntegrationTestHelper;
  let tenantId: string;
  let categoryId: string;
  let dashboard: DashboardService;
  let reports: ReportsService;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
    await helper.initializeServices();
    dashboard = new DashboardService(helper.prisma as any);
    reports = new ReportsService(helper.prisma as any);
  });

  beforeEach(async () => {
    await helper.cleanup();
    const tenant = await helper.createTestTenant('Tenant C3');
    tenantId = tenant.id;
    const category = await helper.createTestCategory(tenantId, 'Cat C3');
    categoryId = category.id;
  });

  afterAll(async () => { await helper.disconnect(); });

  it('produit sans priceBuy en base : flag stockValueIncomplete + compteur productsWithoutCost', async () => {
    // Bloc E hors périmètre : DB a price_buy NOT NULL ; relâchement local base de test uniquement.
    await helper.prisma.$executeRawUnsafe(
      'ALTER TABLE products ALTER COLUMN price_buy DROP NOT NULL',
    );
    // produit avec coût : priceBuy=10, qty=2 -> valeur 20
    await helper.prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: 'Avec coût',
        reference: 'C3-KNOWN',
        priceSell: 20,
        priceBuy: 10,
        qty: 2,
      },
    });
    // produit SANS coût : priceBuy NULL, qty=5 -> exclu, compté
    await helper.prisma.product.create({
      data: {
        tenantId,
        categoryId,
        name: 'Sans coût',
        reference: 'C3-NOCOST',
        priceSell: 15,
        qty: 5,
      },
    });

    // ─── Dashboard ───
    const dash = await dashboard.getDashboard(tenantId);
    expect(dash.stockValue).toBe(20); // 10*2 ; produit sans coût exclu
    expect(dash.stockValueIncomplete).toBe(true);
    expect(dash.productsWithoutCost).toBe(1);

    // ─── Reports ───
    const stock = await reports.getStockValue(tenantId);
    expect(stock.totalValue).toBe(20);
    expect(stock.stockValueIncomplete).toBe(true);
    expect(stock.productsWithoutCost).toBe(1);

    const cat = stock.byCategory.find((c) => c.categoryName === 'Cat C3')!;
    expect(cat).toBeDefined();
    expect(cat.value).toBe(20);
    expect(cat.productCount).toBe(2);
    expect(cat.productsWithoutCost).toBe(1); // par catégorie
  });
});
