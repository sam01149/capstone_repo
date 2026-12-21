import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { DashboardQueryDto } from './dashboard-query.dto.js';

@Injectable()
export class DashboardsService {
  constructor(private readonly prisma: PrismaService) {}

  private period(query: DashboardQueryDto) {
    const from = query.from
      ? new Date(query.from)
      : new Date(Date.now() - 30 * 86400000);
    const to = query.to ? new Date(query.to) : new Date();
    if (from >= to || to.getTime() - from.getTime() > 366 * 86400000)
      throw new BadRequestException(
        'Periode tidak valid atau melebihi 366 hari.',
      );
    return { gte: from, lt: to };
  }

  async sales(query: DashboardQueryDto) {
    const period = this.period(query);
    const [summary] = await this.prisma.$queryRaw<
      Array<{
        orderCounts: Array<{ status: string; count: number }>;
        totalSales: string;
        bestSelling: Array<{
          productId: string;
          name: string;
          unit: string;
          quantity: string;
        }>;
      }>
    >`
      WITH operational_orders AS (
        SELECT o.id, o.status, o.created_at, o.stock_deducted_at, o.total_amount
        FROM orders o
        WHERE (
          (o.created_at >= ${period.gte} AND o.created_at < ${period.lt})
          OR (o.stock_deducted_at >= ${period.gte} AND o.stock_deducted_at < ${period.lt})
        ) AND NOT EXISTS (
          SELECT 1
          FROM order_items i
          JOIN audit_logs a ON a.target_id = i.product_id::text
            AND a.target_type = 'PRODUCT'
            AND a.action = 'LOCAL_UAT_PRODUCT_CREATED'
          WHERE i.order_id = o.id
        )
      ), fulfilled_orders AS (
        SELECT id, stock_deducted_at, total_amount
        FROM operational_orders
        WHERE status IN ('CONFIRMED', 'COMPLETED')
          AND stock_deducted_at >= ${period.gte} AND stock_deducted_at < ${period.lt}
      ), order_counts AS (
        SELECT status, COUNT(*) AS count
        FROM operational_orders
        WHERE created_at >= ${period.gte} AND created_at < ${period.lt}
        GROUP BY status
      ), best_selling AS (
        SELECT i.product_id AS "productId",
          (array_agg(i.snapshot_name ORDER BY o.stock_deducted_at DESC, i.id DESC))[1] AS name,
          i.snapshot_unit AS unit, SUM(i.quantity) AS quantity
        FROM order_items i JOIN fulfilled_orders o ON o.id = i.order_id
        GROUP BY i.product_id, i.snapshot_unit
        ORDER BY quantity DESC, i.product_id, i.snapshot_unit
        LIMIT 10
      )
      SELECT
        COALESCE((SELECT jsonb_agg(c ORDER BY c.status) FROM order_counts c), '[]'::jsonb) AS "orderCounts",
        (SELECT COALESCE(SUM(total_amount), 0)::text FROM fulfilled_orders) AS "totalSales",
        COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object('productId', b."productId", 'name', b.name, 'unit', b.unit, 'quantity', b.quantity::text)
            ORDER BY b.quantity DESC, b."productId", b.unit
          ) FROM best_selling b
        ), '[]'::jsonb) AS "bestSelling"
    `;
    return {
      period: { from: period.gte, to: period.lt },
      ...summary,
    };
  }

  async inventory(query: DashboardQueryDto) {
    const period = this.period(query);
    const [totalProducts, byUnit, low, out, movements] = await Promise.all([
      this.prisma.product.count({ where: { isActive: true } }),
      this.prisma.$queryRaw<
        Array<{
          unit: string;
          quantity: string;
          reservedQuantity: string;
          availableQuantity: string;
        }>
      >`SELECT p.stock_unit AS unit, COALESCE(SUM(b.current_stock), 0)::text AS quantity, COALESCE(SUM(b.reserved_stock), 0)::text AS "reservedQuantity", COALESCE(SUM(b.current_stock - b.reserved_stock), 0)::text AS "availableQuantity" FROM products p LEFT JOIN inventory_balances b ON b.product_id = p.id WHERE p.is_active = true GROUP BY p.stock_unit ORDER BY p.stock_unit`,
      this.prisma.$queryRaw<
        Array<{ id: string; name: string; quantity: string; unit: string }>
      >`SELECT p.id, p.name, COALESCE(b.current_stock, 0)::text AS quantity, p.stock_unit AS unit FROM products p LEFT JOIN inventory_balances b ON b.product_id = p.id WHERE p.is_active = true AND COALESCE(b.current_stock, 0) < p.minimum_stock ORDER BY p.name, p.id LIMIT 100`,
      this.prisma.$queryRaw<
        Array<{ id: string; name: string; unit: string }>
      >`SELECT p.id, p.name, p.stock_unit AS unit FROM products p LEFT JOIN inventory_balances b ON b.product_id = p.id WHERE p.is_active = true AND COALESCE(b.current_stock, 0) = 0 ORDER BY p.name, p.id LIMIT 100`,
      this.prisma.$queryRaw<
        Array<{ unit: string; direction: string; quantity: string }>
      >`SELECT p.stock_unit AS unit, CASE WHEN m.stock_after > m.stock_before THEN 'IN' ELSE 'OUT' END AS direction, SUM(ABS(m.stock_after - m.stock_before))::text AS quantity FROM stock_movements m JOIN products p ON p.id = m.product_id WHERE m.occurred_at >= ${period.gte} AND m.occurred_at < ${period.lt} GROUP BY p.stock_unit, direction ORDER BY p.stock_unit, direction`,
    ]);
    return {
      period: { from: period.gte, to: period.lt },
      totalProducts,
      stockByUnit: byUnit,
      lowStock: low,
      outOfStock: out,
      movements,
      listLimit: 100,
    };
  }
}
