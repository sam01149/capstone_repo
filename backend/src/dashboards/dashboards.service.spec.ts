import { describe, expect, it, vi } from 'vitest';
import { DashboardsService } from './dashboards.service.js';
import type { PrismaService } from '../database/prisma.service.js';

describe('DashboardsService', () => {
  it('mengembalikan ringkasan nilai dan produk terlaris dari query penjualan', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          orderCounts: [{ status: 'COMPLETED', count: 1 }],
          totalSales: '12500',
          bestSelling: [
            { productId: 'id', name: 'Pupuk', unit: 'KG', quantity: '1.500' },
          ],
        },
      ]),
    };
    const result = await new DashboardsService(
      prisma as unknown as PrismaService,
    ).sales({ from: '2026-10-01T00:00:00Z', to: '2026-11-01T00:00:00Z' });
    expect(result).toMatchObject({
      orderCounts: [{ status: 'COMPLETED', count: 1 }],
      totalSales: '12500',
      bestSelling: [
        { productId: 'id', name: 'Pupuk', unit: 'KG', quantity: '1.500' },
      ],
    });
  });

  it('menolak periode terbalik dan rentang terlalu panjang', async () => {
    const service = new DashboardsService({} as PrismaService);
    await expect(
      service.sales({ from: '2026-11-01', to: '2026-10-01' }),
    ).rejects.toThrow();
    await expect(
      service.inventory({ from: '2020-01-01', to: '2026-01-01' }),
    ).rejects.toThrow();
  });
});
