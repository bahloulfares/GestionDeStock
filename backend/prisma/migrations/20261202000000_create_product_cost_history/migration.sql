-- E7.1 : cree SEULEMENT la table product_cost_history + enum ProductCostSource. Aucune donnee touchee.
-- NOTE : les produits existants n'ont aucune ligne retroactive ; aucune ligne d'historique generee.

CREATE TYPE "ProductCostSource" AS ENUM ('CREATE', 'MANUAL_EDIT', 'PURCHASE_VALIDATE');

CREATE TABLE "product_cost_history" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "old_cost" DECIMAL(10,3),
    "new_cost" DECIMAL(10,3),
    "source" "ProductCostSource" NOT NULL,
    "purchase_id" TEXT,
    "purchase_item_id" TEXT,
    "line_qty" INTEGER,
    "stock_before" INTEGER,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_cost_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "product_cost_history_tenant_id_product_id_created_at_idx" ON "product_cost_history"("tenant_id", "product_id", "created_at");

ALTER TABLE "product_cost_history" ADD CONSTRAINT "product_cost_history_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_cost_history" ADD CONSTRAINT "product_cost_history_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_cost_history" ADD CONSTRAINT "product_cost_history_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "product_cost_history" ADD CONSTRAINT "product_cost_history_purchase_item_id_fkey" FOREIGN KEY ("purchase_item_id") REFERENCES "purchase_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "product_cost_history" ADD CONSTRAINT "product_cost_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

