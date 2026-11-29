-- Ecart 2 : sale_items.cost_price_at_sale nullable sans default.
-- Aucune donnee existante modifiee.
ALTER TABLE "sale_items" ALTER COLUMN "cost_price_at_sale" DROP DEFAULT;
