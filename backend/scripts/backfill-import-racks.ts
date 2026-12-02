/**
 * One-off preview backfill: place existing central productStock into racks.
 * IGDERP-324 import follow-up — import confirm never touched racks, so
 * central stock predates R1-R4. Idempotent: delta = stock - alreadyPlaced.
 *
 * Usage (from worktree root):
 *   npx esbuild backend/scripts/backfill-import-racks.ts --bundle --platform=node --format=cjs \
 *     --external:@prisma/client --external:bcrypt --outfile=/tmp/backfill-import-racks.cjs
 *   scp /tmp/backfill-import-racks.cjs igd-vm:/tmp/
 *   ssh igd-vm "docker cp /tmp/backfill-import-racks.cjs igd-orbit-backend:/tmp/backfill-import-racks.cjs"
 *   ssh igd-vm "docker exec -e NODE_PATH=/app/node_modules igd-orbit-backend node /tmp/backfill-import-racks.cjs"
 */
import { PrismaClient } from '@prisma/client';
import { placeIntoRacks, removeFromRacks, rackDefaultCapacity } from '../src/modules/warehouses/rack-codegen';

const prisma = new PrismaClient();

async function main() {
  const warehouses: any[] = await prisma.warehouse.findMany({
    where: { scope: 'SYSTEM' },
  });
  console.log(`SYSTEM warehouses: ${warehouses.map((w) => `${w.name}(${w.type})`).join(', ')}`);
  const capacity = await rackDefaultCapacity(prisma as any);
  console.log(`rack capacity: ${capacity}`);
  const cache = new Map();
  let placed = 0;
  let removed = 0;
  let skipped = 0;
  for (const wh of warehouses) {
    const stocks: any[] = await prisma.productStock.findMany({
      where: { warehouseId: wh.id },
      include: { product: { select: { id: true, categoryId: true, grade: true, gradeId: true, name: true } } },
    });
    for (const s of stocks) {
      const stockQty = Number(s.quantityAvailable ?? 0);
      if (!Number.isFinite(stockQty) || stockQty <= 0) {
        skipped++;
        continue;
      }
      const pid = s.productId;
      // Already placed for this product in this warehouse.
      const rows: any[] = await (prisma as any).$queryRaw`
        SELECT COALESCE(SUM(rs.quantity), 0) AS placed
        FROM rack_stocks rs JOIN racks r ON r.id = rs.rack_id
        WHERE r.warehouse_id = ${wh.id} AND rs.product_id = ${pid}
          AND ${wh.type === 'BAD' ? 'r.code LIKE \'%-B\'' : 'r.code NOT LIKE \'%-B\''}
      `.catch(() => [{ placed: 0 }]);
      const already = Number(rows?.[0]?.placed ?? 0);
      const delta = stockQty - already;
      if (delta === 0) {
        skipped++;
        continue;
      }
      const product = s.product ?? (await prisma.product.findUnique({ where: { id: pid } }));
      if (delta > 0) {
        await placeIntoRacks(prisma as any, {
          warehouseId: wh.id,
          product: {
            productId: pid,
            categoryId: (product as any)?.categoryId ?? null,
            gradeText: (product as any)?.grade ?? null,
            gradeId: (product as any)?.gradeId ?? null,
          },
          quantity: delta,
          capacity,
          isBad: wh.type === 'BAD',
          cache: cache as any,
        });
        placed += delta;
        console.log(`+${delta} ${product?.name ?? pid} @ ${wh.name} (stock ${stockQty}, was ${already})`);
      } else {
        await removeFromRacks(prisma as any, {
          warehouseId: wh.id,
          productId: pid,
          quantity: -delta,
          isBad: wh.type === 'BAD',
        });
        removed += -delta;
        console.log(`${delta} ${product?.name ?? pid} @ ${wh.name} (stock ${stockQty}, was ${already})`);
      }
    }
  }
  console.log(`done: placed=${placed} removed=${removed} skipped=${skipped}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
