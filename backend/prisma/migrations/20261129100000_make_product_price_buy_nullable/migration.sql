-- Ecart 1 / E1 : prix d'achat optionnel. Un produit peut exister sans cout connu.
ALTER TABLE "products" ALTER COLUMN "price_buy" DROP NOT NULL;
