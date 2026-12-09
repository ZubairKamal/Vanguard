import type { PipelineLine } from '@/lib/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/** Read-only line-items table shared by all pipeline documents. */
export function DocLines({ items, showItemId = true }: { items: PipelineLine[]; showItemId?: boolean }) {
  const total = items.reduce((s, l) => s + (Number(l.quantity ?? 0) * Number(l.rate ?? 0)), 0);
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {showItemId && <TableHead className="w-20">Item</TableHead>}
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Rate</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((l) => (
            <TableRow key={l.id}>
              {showItemId && <TableCell className="font-mono text-xs">#{l.item_id}</TableCell>}
              <TableCell>{l.description ?? '—'}</TableCell>
              <TableCell className="text-right font-mono">{l.quantity ?? '—'}</TableCell>
              <TableCell className="text-right font-mono">{l.rate ?? '—'}</TableCell>
              <TableCell className="text-right font-mono">
                {(Number(l.quantity ?? 0) * Number(l.rate ?? 0)).toFixed(2)}
              </TableCell>
            </TableRow>
          ))}
          {items.length === 0 && (
            <TableRow>
              <TableCell colSpan={showItemId ? 5 : 4} className="py-6 text-center text-muted-foreground">
                No lines.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
        {items.length > 0 && (
          <tfoot>
            <TableRow>
              <TableCell colSpan={showItemId ? 4 : 3} className="text-right font-medium">
                Total
              </TableCell>
              <TableCell className="text-right font-mono font-medium">{total.toFixed(2)}</TableCell>
            </TableRow>
          </tfoot>
        )}
      </Table>
    </div>
  );
}
