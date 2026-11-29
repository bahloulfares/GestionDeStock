import { Prisma } from '@prisma/client';

/**
 * C3 : valeur du stock avec produits sans coût d'achat.
 * Fonction pure partagée — calcul en Prisma.Decimal, sans dérive float.
 *
 * Les produits sans priceBuy (null) sont EXCLUS de la somme et comptés
 * dans productsWithoutCost ; incomplete = true s'il en existe au moins un.
 */
export interface StockValueProduct {
  priceBuy: Prisma.Decimal | null;
  qty: number;
}

export interface StockValueResult {
  value: Prisma.Decimal;
  productsWithoutCost: number;
  incomplete: boolean;
}

export function computeStockValue(products: StockValueProduct[]): StockValueResult {
  let value = new Prisma.Decimal(0);
  let productsWithoutCost = 0;

  for (const product of products) {
    if (product.priceBuy === null) {
      productsWithoutCost += 1; // produit sans coût : exclu de la somme
      continue;
    }
    value = value.plus(product.priceBuy.times(product.qty));
  }

  return { value, productsWithoutCost, incomplete: productsWithoutCost > 0 };
}
