import { IntegrationTestHelper } from './helpers/integration-test.helper';

/**
 * Écart 3 : `tenants.subscription_expires_at` défaut base 14 jours d'essai.
 * Schéma aligné : @default(dbgenerated("(CURRENT_TIMESTAMP + '14 days'::interval)")).
 * Un tenant créé SANS date explicite doit avoir une expiration à 14 jours (±1 min).
 */
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

describe('Ecart 3 - subscription_expires_at defaut 14 jours (integration)', () => {
  let helper: IntegrationTestHelper;

  beforeAll(async () => {
    helper = new IntegrationTestHelper();
  });

  beforeEach(async () => {
    await helper.cleanup();
  });

  afterAll(async () => {
    await helper.cleanup();
    await helper.disconnect();
  });

  it('tenant cree sans subscriptionExpiresAt explicite : expiration dans 14 jours (a une minute pres)', async () => {
    const beforeCreate = Date.now();

    const tenant = await helper.prisma.tenant.create({
      data: {
        name: 'Trial Default Tenant',
        email: `trial-default-${Date.now()}@test.com`,
      },
    });

    const afterCreate = Date.now();

    // la valeur vient du defaut base, pas du code
    expect(tenant.subscriptionExpiresAt).not.toBeNull();

    const expiresAt = new Date(tenant.subscriptionExpiresAt).getTime();

    // intervalle de 14 jours a une minute pres, a partir de la creation
    expect(expiresAt).toBeGreaterThanOrEqual(beforeCreate + FOURTEEN_DAYS_MS - ONE_MINUTE_MS);
    expect(expiresAt).toBeLessThanOrEqual(afterCreate + FOURTEEN_DAYS_MS + ONE_MINUTE_MS);

    // comparaison directe avec createdAt pose par la base : ~14 jours pile
    const createdAt = new Date(tenant.createdAt).getTime();
    const diff = expiresAt - createdAt;
    expect(Math.abs(diff - FOURTEEN_DAYS_MS)).toBeLessThanOrEqual(ONE_MINUTE_MS);
  });
});
