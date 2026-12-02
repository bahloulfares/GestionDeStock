import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto';
import { Prisma } from '@prisma/client';

function priceBuyEqual(a: Prisma.Decimal | null, b: Prisma.Decimal | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.eq(b);
}

const productInclude = {
  category: {
    select: { id: true, name: true },
  },
};

function mapProduct(p: any) {
  return {
    id: p.id,
    tenantId: p.tenantId,
    name: p.name,
    reference: p.reference,
    categoryId: p.categoryId,
    categoryName: p.category?.name ?? null,
    priceBuy: p.priceBuy != null ? Number(p.priceBuy) : null,
    priceSell: Number(p.priceSell),
    qty: p.qty,
    minStock: p.minStock,
    isActive: p.isActive,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService) {}

  // ─── GET /api/products ───────────────────────────────────────────────────────
  async findAll(
    tenantId: string,
    categoryId?: string,
    lowStock?: boolean,
    search?: string,
    page = 1,
    limit = 20,
  ) {
    const where: any = { tenantId, isActive: true };

    if (categoryId) where.categoryId = categoryId;
    // lowStock filter is handled in JS after fetching (Prisma doesn't support column-to-column comparisons)
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { reference: { contains: search, mode: 'insensitive' } },
      ];
    }

    const skip = (page - 1) * limit;

    let products: any[];
    let total: number;

    if (lowStock) {
      // Get products where qty <= minStock
      const allWhere = { ...where };
      // We need a raw-like approach via Prisma filter
      // qty <= minStock: Prisma doesn't support column comparison directly
      // Workaround: fetch all with active filter then filter in JS, or use findRaw
      // Better: use $queryRaw for this specific case
      const allProducts = await this.prisma.product.findMany({
        where: allWhere,
        include: productInclude,
        orderBy: { name: 'asc' },
      });
      const filtered = allProducts.filter((p) => p.qty <= p.minStock);
      total = filtered.length;
      products = filtered.slice(skip, skip + limit);
    } else {
      [products, total] = await Promise.all([
        this.prisma.product.findMany({
          where,
          include: productInclude,
          skip,
          take: limit,
          orderBy: { name: 'asc' },
        }),
        this.prisma.product.count({ where }),
      ]);
    }

    return {
      data: products.map(mapProduct),
      total,
      page,
      limit,
    };
  }

  // ─── GET /api/products/alerts ────────────────────────────────────────────────
  async getLowStockAlerts(tenantId: string) {
    const products = await this.prisma.product.findMany({
      where: { tenantId, isActive: true },
      include: productInclude,
    });
    return products.filter((p) => p.qty <= p.minStock).map(mapProduct);
  }

  // ─── POST /api/products ──────────────────────────────────────────────────────
  // E7.3 : transaction + SELECT ... FOR UPDATE ; historique si priceBuy renseigné ; utilisateur authentifié.
  async create(tenantId: string, dto: CreateProductDto, userId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          tenantId,
          name: dto.name,
          reference: dto.reference ?? null,
          categoryId: dto.categoryId ?? null,
          priceBuy: dto.priceBuy ?? null,
          priceSell: dto.priceSell,
          qty: dto.qty ?? 0,
          minStock: dto.minStock ?? 5,
          isActive: true,
        },
        include: productInclude,
      });

      // verrouille le produit avant de lire l'ancien coût (ici : nouveau produit, oldCost=null)
      await tx.$queryRawUnsafe(`SELECT id FROM products WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, product.id, tenantId);

      const newCost = dto.priceBuy ?? null;
      if (newCost !== null && userId) {
        await tx.productCostHistory.create({
          data: {
            tenantId,
            productId: product.id,
            oldCost: null,
            newCost: new Prisma.Decimal(newCost.toString()),
            source: 'CREATE',
            userId,
          },
        });
      }

      return mapProduct(product);
    });
  }

  // ─── PUT /api/products/:id ───────────────────────────────────────────────────
  // E7.3 : transaction + SELECT ... FOR UPDATE sur le produit avant de lire l'ancien coût ;
  // historique seulement si priceBuy change réellement (autre valeur OU null) ; utilisateur authentifié.
  async update(tenantId: string, id: string, dto: UpdateProductDto, userId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // ownership + verrou + ancien coût
      const locked = await tx.$queryRawUnsafe<Array<{ price_buy: string | null }>>(
        `SELECT price_buy FROM products WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        id,
        tenantId,
      );
      if (!locked || locked.length === 0) {
        throw new NotFoundException('Produit non trouvé');
      }
      const oldCost =
        locked[0].price_buy !== null && locked[0].price_buy !== undefined
          ? new Prisma.Decimal(locked[0].price_buy.toString())
          : null;

      const product = await tx.product.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.reference !== undefined && { reference: dto.reference }),
          ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
          ...(dto.priceBuy !== undefined && { priceBuy: dto.priceBuy }),
          ...(dto.priceSell !== undefined && { priceSell: dto.priceSell }),
          ...(dto.qty !== undefined && { qty: dto.qty }),
          ...(dto.minStock !== undefined && { minStock: dto.minStock }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
        include: productInclude,
      });

      if (dto.priceBuy !== undefined) {
        const newCost = dto.priceBuy ?? null;
        const newCostDec = newCost !== null ? new Prisma.Decimal(newCost.toString()) : null;
        if (!priceBuyEqual(oldCost, newCostDec) && userId) {
          await tx.productCostHistory.create({
            data: {
              tenantId,
              productId: id,
              oldCost,
              newCost: newCostDec,
              source: 'MANUAL_EDIT',
              userId,
            },
          });
        }
      }

      return mapProduct(product);
    });
  }

  // ─── DELETE /api/products/:id (soft delete) ──────────────────────────────────
  async remove(tenantId: string, id: string) {
    await this.ensureOwnership(tenantId, id);

    await this.prisma.product.update({
      where: { id },
      data: { isActive: false },
    });
    return { message: 'Produit désactivé avec succès' };
  }

  // ─── Helper ──────────────────────────────────────────────────────────────────
  private async ensureOwnership(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
    });
    if (!product) {
      throw new NotFoundException('Produit non trouvé');
    }
    return product;
  }

  // E7.4 : historique du coût d'achat, ADMIN, filtré par tenant, paginé.
  async getCostHistory(tenantId: string, productId: string, page = 1, limit = 20) {
    const where = { tenantId, productId };
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.productCostHistory.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.productCostHistory.count({ where }),
    ]);
    return {
      data: data.map((h) => ({
        id: h.id,
        productId: h.productId,
        oldCost: h.oldCost !== null ? Number(h.oldCost) : null,
        newCost: h.newCost !== null ? Number(h.newCost) : null,
        source: h.source,
        purchaseId: h.purchaseId,
        purchaseItemId: h.purchaseItemId,
        lineQty: h.lineQty,
        stockBefore: h.stockBefore,
        userId: h.userId,
        createdAt: h.createdAt,
      })),
      total,
      page,
      limit,
    };
  }

  async findByIdOrFail(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId, isActive: true },
    });
    if (!product) throw new NotFoundException('Produit non trouvé');
    return product;
  }
}
