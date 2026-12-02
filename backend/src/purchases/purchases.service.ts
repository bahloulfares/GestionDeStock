import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityLogsService } from '../activity-logs/activity-logs.service';
import { PdfService } from '../pdf/pdf.service';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { CreatePurchaseOrderDto } from './dto/purchase.dto';
import { Prisma } from '@prisma/client';

function mapOrder(order: any) {
  const total = order.items
    ? order.items.reduce(
        (sum: number, item: any) => sum + Number(item.priceBuy) * item.qty,
        0,
      )
    : 0;

  return {
    id: order.id,
    tenantId: order.tenantId,
    supplierId: order.supplierId,
    supplierName: order.supplier?.name,
    date: order.date,
    invoiceNumber: order.invoiceNumber,
    status: order.status,
    notes: order.notes,
    createdBy: order.createdBy,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    total,
    items: order.items?.map((item: any) => ({
      id: item.id,
      productId: item.productId,
      productName: item.product?.name,
      qty: item.qty,
      priceBuy: Number(item.priceBuy),
    })),
  };
}

@Injectable()
export class PurchasesService {
  constructor(
    private prisma: PrismaService,
    private activityLogs: ActivityLogsService,
    private readonly pdfService: PdfService,
  ) {}

  // ─── GET /api/purchase-orders ────────────────────────────────────────────────
  async findAll(
    tenantId: string,
    supplierId?: string,
    status?: string,
    startDate?: string,
    endDate?: string,
    page = 1,
    limit = 20,
  ) {
    const where: any = { tenantId };

    if (supplierId) where.supplierId = supplierId;
    if (status) where.status = status;
    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate);
      if (endDate) where.date.lte = new Date(endDate);
    }

    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          supplier: { select: { name: true } },
          items: {
            include: { product: { select: { name: true } } },
          },
        },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);

    return {
      data: orders.map(mapOrder),
      total,
      page,
      limit,
    };
  }

  // ─── GET /api/purchase-orders/:id ────────────────────────────────────────────
  async findOne(tenantId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
      include: {
        supplier: { select: { name: true } },
        items: {
          include: { product: { select: { name: true } } },
        },
      },
    });
    if (!order) throw new NotFoundException('Bon de commande non trouvé');
    return mapOrder(order);
  }

  // ─── POST /api/purchase-orders ───────────────────────────────────────────────
  async create(tenantId: string, userId: string, dto: CreatePurchaseOrderDto) {
    // Vérifier ownership du fournisseur
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: dto.supplierId, tenantId },
    });
    if (!supplier) throw new NotFoundException('Fournisseur non trouvé');

    // Vérifier que tous les produits appartiennent au tenant
    for (const item of dto.items) {
      const product = await this.prisma.product.findFirst({
        where: { id: item.productId, tenantId },
      });
      if (!product) {
        throw new NotFoundException(`Produit ${item.productId} non trouvé`);
      }
    }

    const order = await this.prisma.purchaseOrder.create({
      data: {
        tenantId,
        supplierId: dto.supplierId,
        date: dto.date ? new Date(dto.date) : new Date(),
        invoiceNumber: dto.invoiceNumber ?? null,
        status: 'DRAFT',
        notes: dto.notes ?? null,
        createdBy: userId,
        items: {
          create: dto.items.map((item) => ({
            productId: item.productId,
            qty: item.qty,
            priceBuy: item.priceBuy,
          })),
        },
      },
      include: {
        supplier: { select: { name: true } },
        items: {
          include: { product: { select: { name: true } } },
        },
      },
    });

    await this.activityLogs.log(
      tenantId,
      userId,
      'CREATE',
      'purchase_order',
      order.id,
    );

    return mapOrder(order);
  }

  // ─── PUT /api/purchase-orders/:id/validate ───────────────────────────────────
  async validate(tenantId: string, userId: string, id: string) {
        let orderItems: any[];

    await this.prisma.$transaction(async (tx) => {
      // Transition atomique: DRAFT -> VALIDATED
      const result = await tx.purchaseOrder.updateMany({
        where: { id, tenantId, status: 'DRAFT' },
        data: { status: 'VALIDATED' },
      });

      if (result.count === 0) {
        const order = await tx.purchaseOrder.findFirst({ 
          where: { id, tenantId } 
        });
        if (!order) {
          throw new NotFoundException('Bon de commande non trouvé');
        }
        throw new ConflictException(
          'Ce bon de commande ne peut pas être validé (déjà validé ou annulé)',
        );
      }

      // Get items after successful transition
      const order = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Bon de commande introuvable après transition');
      orderItems = order.items;

      // E7.2 : UNE seule boucle par ligne, ordre creation, dans la transaction existante.
      // - transition atomique DRAFT->VALIDATED ci-dessus, INCHANGEE, premiere operation.
      // - verrouille d'abord TOUS les produits concernes, ordre CROISSANT des id, SELECT ... FOR UPDATE.
      // - par ligne : lit stock + cout actuels, augmente le stock, change le cout si prix ligne > 0,
      //   ecrit UNE ligne d'historique PAR CHANGEMENT, stock_before lu juste avant CET increment.
      // - prix lu en base (purchase_items.price_buy NOT NULL), JAMAIS une valeur client.
      // - meme produit multi-lignes : ordre creation, DERNIERE GAGNE ; prix ligne 0 : rien ; remplace regle E6 seulement si NULL.
      // - cancel() ne remet jamais le cout a NULL. produits existants sans historique retroactif.
      const productIds = [...new Set(orderItems.map((i: any) => i.productId))].sort() as string[];
      for (const pid of productIds) {
        await tx.$queryRawUnsafe(`SELECT id FROM products WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, pid, tenantId);
      }

      for (const item of orderItems) {
        const linePrice = new Prisma.Decimal(item.priceBuy.toString());
        const lineQty = item.qty as number;

        const rows = await tx.$queryRawUnsafe<Array<{ qty: number; price_buy: string | null }>>(
          `SELECT qty, price_buy FROM products WHERE id = $1 AND tenant_id = $2`,
          item.productId,
          tenantId,
        );
        const current = rows[0];
        const stockBefore = current?.qty ?? 0;
        const currentPriceBuy =
          current && current.price_buy !== null && current.price_buy !== undefined
            ? new Prisma.Decimal(current.price_buy.toString())
            : null;

        await tx.$executeRaw`UPDATE products SET qty = qty + ${lineQty} WHERE id = ${item.productId} AND tenant_id = ${tenantId}`;

        if (linePrice.gt(0)) {
          const costChanged = currentPriceBuy === null || !currentPriceBuy.eq(linePrice);
          if (costChanged) {
            await tx.$executeRaw`UPDATE products SET price_buy = ${linePrice} WHERE id = ${item.productId} AND tenant_id = ${tenantId}`;
            await tx.productCostHistory.create({
              data: {
                tenantId,
                productId: item.productId,
                oldCost: currentPriceBuy,
                newCost: linePrice,
                source: 'PURCHASE_VALIDATE',
                purchaseId: order.id,
                purchaseItemId: item.id,
                lineQty,
                stockBefore,
                userId,
              },
            });
          }
        }
      }

    });

    await this.activityLogs.log(
      tenantId,
      userId,
      'VALIDATE',
      'purchase_order',
      id,
    );

    return this.findOne(tenantId, id);
  }

  // ─── PUT /api/purchase-orders/:id/cancel ────────────────────────────────────
  async cancel(tenantId: string, userId: string, id: string) {
    // Transition atomique: DRAFT -> CANCELLED
    const result = await this.prisma.purchaseOrder.updateMany({
      where: { id, tenantId, status: 'DRAFT' },
      data: { status: 'CANCELLED' },
    });

    if (result.count === 0) {
      const order = await this.prisma.purchaseOrder.findFirst({
        where: { id, tenantId }
      });
      if (!order) {
        throw new NotFoundException('Bon de commande non trouvé');
      }
      if (order.status === 'VALIDATED') {
        throw new BadRequestException(
          "Impossible d'annuler un bon de commande déjà validé",
        );
      }
      throw new ConflictException(
        'Ce bon de commande ne peut pas être annulé (conflit de statut)',
      );
    }

    await this.activityLogs.log(
      tenantId,
      userId,
      'CANCEL',
      'purchase_order',
      id,
    );

    return { message: 'Bon de commande annulé avec succès' };
  }

  // ─── DELETE /api/purchase-orders/:id ────────────────────────────────────────
  async remove(tenantId: string, userId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
    });
    if (!order) throw new NotFoundException('Bon de commande non trouvé');
    if (order.status !== 'DRAFT') {
      throw new BadRequestException(
        'Seul un bon de commande en statut DRAFT peut être supprimé',
      );
    }

    await this.prisma.purchaseOrder.delete({ where: { id } });

    await this.activityLogs.log(
      tenantId,
      userId,
      'DELETE',
      'purchase_order',
      id,
    );

    return { message: 'Bon de commande supprimé avec succès' };
  }

  async generateOrderPdf(tenantId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
      include: {
        items: { include: { product: true } },
        supplier: true,
        tenant: true,
      },
    });
    if (!order) throw new NotFoundException('Bon de commande non trouvé');

    const total = order.items.reduce(
      (acc, item) => acc + item.qty * Number(item.priceBuy),
      0,
    );

    // Construction du document : nom boutique, titre BON DE COMMANDE,
    // fournisseur, référence, date, tableau articles (désignation, qté,
    // prix unitaire, montant) et total estimé. Document sans colonne TVA.
    const docDefinition: TDocumentDefinitions = {
      defaultStyle: { font: 'Helvetica' },
      content: [
        {
          text: order.tenant.name,
          fontSize: 20,
          bold: true,
          margin: [0, 0, 0, 5],
        },
        {
          text: 'BON DE COMMANDE',
          fontSize: 16,
          bold: true,
          alignment: 'right',
          margin: [0, -25, 0, 20],
        },

        { text: `Fournisseur : ${order.supplier.name}`, margin: [0, 5, 0, 2] },
        {
          text: `Réf : #${order.id.slice(-8).toUpperCase()}`,
          margin: [0, 5, 0, 2],
        },
        {
          text: `Date : ${order.date.toLocaleDateString()}`,
          margin: [0, 0, 0, 20],
        },

        {
          table: {
            headerRows: 1,
            widths: ['*', 'auto', 'auto', 'auto'],
            body: [
              [
                { text: 'Désignation', bold: true },
                { text: 'Qté', bold: true },
                { text: 'Prix Unitaire', bold: true },
                { text: 'Montant', bold: true },
              ],
              ...order.items.map((item) => [
                item.product.name,
                item.qty.toString(),
                Number(item.priceBuy).toFixed(3),
                (item.qty * Number(item.priceBuy)).toFixed(3),
              ]),
              [
                {
                  text: 'TOTAL ESTIMÉ (TND)',
                  colSpan: 3,
                  alignment: 'right',
                  bold: true,
                },
                {},
                {},
                { text: total.toFixed(3), bold: true },
              ],
            ],
          },
          layout: 'lightHorizontalLines',
        },
      ],
    };

    return await this.pdfService.generateBuffer(docDefinition);
  }
}

