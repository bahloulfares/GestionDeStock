import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityLogsService } from '../activity-logs/activity-logs.service';
import { CreateReturnDto } from './dto/return.dto';

@Injectable()
export class ReturnsService {
  constructor(
    private prisma: PrismaService,
    private activityLogs: ActivityLogsService,
  ) {}

  async create(tenantId: string, userId: string, dto: CreateReturnDto) {
    // B2.a avec verrou FOR UPDATE pour gérer la concurrence
    const saleReturn = await this.prisma.$transaction(async (tx) => {
      // Verrou de ligne sur la vente pour éviter les conditions de course
      const saleRows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status FROM sales
        WHERE id = ${dto.saleId} AND tenant_id = ${tenantId}
        FOR UPDATE
      `;

      if (saleRows.length === 0) {
        throw new NotFoundException('Vente non trouvée');
      }

      const saleStatus = saleRows[0].status;
      if (saleStatus !== 'COMPLETED') {
        throw new BadRequestException('La vente doit être complétée');
      }

      // Récupérer les items de la vente
      const sale = await tx.sale.findUnique({
        where: { id: dto.saleId, tenantId },
        include: { items: true },
      });
      if (!sale) throw new NotFoundException('Vente non trouvée');

      // B2.a : Calculer les quantités vendues par produit (agréger si même produit sur plusieurs lignes)
      const soldQtyByProduct = new Map<string, number>();
      for (const item of sale.items) {
        const current = soldQtyByProduct.get(item.productId) || 0;
        soldQtyByProduct.set(item.productId, current + item.qty);
      }

      // Calculer les quantités demandées par produit (gérer le cas où le même produit apparaît plusieurs fois)
      const requestedQtyByProduct = new Map<string, number>();
      for (const item of dto.items) {
        const current = requestedQtyByProduct.get(item.productId) || 0;
        requestedQtyByProduct.set(item.productId, current + item.qty);
      }

      // Récupérer tous les retours existants (PENDING + COMPLETED) pour cette vente
      const existingReturns = await tx.saleReturn.findMany({
        where: {
          saleId: dto.saleId,
          tenantId,
          status: { in: ['PENDING', 'COMPLETED'] },
        },
        include: { items: true },
      });

      // Calculer les quantités déjà retournées par produit
      const alreadyReturnedQty = new Map<string, number>();
      for (const ret of existingReturns) {
        for (const item of ret.items) {
          const current = alreadyReturnedQty.get(item.productId) || 0;
          alreadyReturnedQty.set(item.productId, current + item.qty);
        }
      }

      // Vérifier les quantités : requested + alreadyReturned <= sold
      for (const [productId, requestedQty] of requestedQtyByProduct.entries()) {
        const soldQty = soldQtyByProduct.get(productId);
        if (!soldQty) {
          throw new BadRequestException(
            `Le produit ${productId} ne fait pas partie de cette vente`,
          );
        }

        const alreadyReturned = alreadyReturnedQty.get(productId) || 0;
        const totalReturned = alreadyReturned + requestedQty;

        if (totalReturned > soldQty) {
          throw new BadRequestException(
            `Quantité retournée cumulée (${totalReturned}) dépasse la quantité vendue (${soldQty}) pour le produit ${productId}`,
          );
        }
      }

      // Créer le retour
      const newReturn = await tx.saleReturn.create({
        data: {
          tenantId,
          saleId: dto.saleId,
          createdBy: userId,
          notes: dto.notes,
          items: {
            create: dto.items.map((i) => ({
              productId: i.productId,
              qty: i.qty,
              reason: i.reason,
              returnToStock: i.returnToStock,
            })),
          },
        },
        include: { items: true },
      });

      return newReturn;
    });

    await this.activityLogs.log(
      tenantId,
      userId,
      'CREATE',
      'sale_return',
      saleReturn.id,
    );
    return saleReturn;
  }

  async validate(tenantId: string, userId: string, id: string) {
    let returnItems: any[];

    await this.prisma.$transaction(async (tx) => {
      // B2.b : Vérifier que la vente est COMPLETED avant de valider le retour
      const saleReturn = await tx.saleReturn.findFirst({
        where: { id, tenantId },
        include: { sale: true },
      });

      if (!saleReturn) {
        throw new NotFoundException('Retour non trouvé');
      }

      if (saleReturn.sale.status !== 'COMPLETED') {
        throw new BadRequestException(
          'Impossible de valider un retour dont la vente est annulée',
        );
      }

      // Transition atomique: PENDING -> COMPLETED
      const result = await tx.saleReturn.updateMany({
        where: { id, tenantId, status: 'PENDING' },
        data: { status: 'COMPLETED' },
      });

      if (result.count === 0) {
        // Check if return exists
        const existingReturn = await tx.saleReturn.findFirst({
          where: { id, tenantId },
        });
        if (!existingReturn) {
          throw new NotFoundException('Retour non trouvé');
        }
        throw new ConflictException(
          'Ce retour ne peut pas être validé (déjà validé ou rejeté)',
        );
      }

      // Get items after successful transition
      const updatedReturn = await tx.saleReturn.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!updatedReturn)
        throw new NotFoundException('Retour introuvable après transition');
      returnItems = updatedReturn.items;

      // Apply stock updates only after atomic status transition succeeded
      for (const item of returnItems) {
        if (item.returnToStock) {
          await tx.product.update({
            where: { id: item.productId },
            data: { qty: { increment: item.qty } },
          });
        }
      }
    });

    await this.activityLogs.log(
      tenantId,
      userId,
      'VALIDATE',
      'sale_return',
      id,
    );
    return { success: true };
  }

  async reject(tenantId: string, userId: string, id: string) {
    // Transition atomique: PENDING -> REJECTED
    const result = await this.prisma.saleReturn.updateMany({
      where: { id, tenantId, status: 'PENDING' },
      data: { status: 'REJECTED' },
    });

    if (result.count === 0) {
      const saleReturn = await this.prisma.saleReturn.findFirst({
        where: { id, tenantId },
      });
      if (!saleReturn) {
        throw new NotFoundException('Retour non trouvé');
      }
      throw new ConflictException(
        'Ce retour ne peut pas être rejeté (déjà validé ou rejeté)',
      );
    }

    await this.activityLogs.log(tenantId, userId, 'REJECT', 'sale_return', id);
    return { success: true };
  }

  async findAll(tenantId: string, page = 1, limit = 50) {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.saleReturn.findMany({
        where: { tenantId },
        include: {
          items: {
            include: { product: { select: { name: true, reference: true } } },
          },
          createdByUser: { select: { email: true } },
          sale: { select: { id: true, date: true, total: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.saleReturn.count({ where: { tenantId } }),
    ]);

    return { data, total, page, limit };
  }

  async findOne(tenantId: string, id: string) {
    const saleReturn = await this.prisma.saleReturn.findUnique({
      where: { id, tenantId },
      include: {
        items: {
          include: { product: { select: { name: true, reference: true } } },
        },
        createdByUser: { select: { email: true } },
        sale: { select: { id: true, date: true, total: true } },
      },
    });
    if (!saleReturn) throw new NotFoundException('Retour non trouvé');
    return saleReturn;
  }
}