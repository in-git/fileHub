import * as React from 'react';
import { ArrowDownAZ, ArrowUpZA, Code2, Plus, TableProperties, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { parseCsv, serializeCsv } from '@/src/utils/fileParsers';

interface CsvTableEditorProps {
  content: string;
  onChange: (next: string) => void;
}

export const CsvTableEditor: React.FC<CsvTableEditorProps> = ({ content, onChange }) => {
  const [rawMode, setRawMode] = React.useState(false);
  const [sortCol, setSortCol] = React.useState<{ idx: number; asc: boolean } | null>(null);

  const rows = React.useMemo(() => parseCsv(content), [content]);
  const headers = rows[0] || [];
  const bodyRows = rows.slice(1);

  const commitRows = (nextRows: string[][]) => {
    onChange(serializeCsv(nextRows));
  };

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const next = rows.map((r, rI) =>
      rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? value : c)) : r
    );
    commitRows(next);
  };

  const addRow = () => {
    const empty = new Array(headers.length).fill('');
    commitRows([...rows, empty]);
  };

  const deleteRow = (bodyIdx: number) => {
    const next = [headers, ...bodyRows.filter((_, idx) => idx !== bodyIdx)];
    commitRows(next);
  };

  const addColumn = () => {
    const next = rows.map((r, idx) => [...r, idx === 0 ? `列 ${headers.length + 1}` : '']);
    commitRows(next);
  };

  const handleSortColumn = (colIdx: number) => {
    const asc = sortCol?.idx === colIdx ? !sortCol.asc : true;
    const sorted = [...bodyRows].sort((a, b) => {
      const av = a[colIdx] ?? '';
      const bv = b[colIdx] ?? '';
      return asc
        ? av.localeCompare(bv, 'zh-CN', { numeric: true })
        : bv.localeCompare(av, 'zh-CN', { numeric: true });
    });
    setSortCol({ idx: colIdx, asc });
    commitRows([headers, ...sorted]);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
          <span>{bodyRows.length} 行数据</span>
          <span aria-hidden="true">·</span>
          <span>{headers.length} 列</span>
        </div>
        <div className="flex items-center gap-1.5">
          {!rawMode && (
            <>
              <Button type="button" variant="ghost" size="xs" onClick={addRow} className="gap-1">
                <Plus className="size-3.5" />
                新增行
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={addColumn} className="gap-1">
                <Plus className="size-3.5" />
                新增列
              </Button>
            </>
          )}
          <Button
            type="button"
            variant={rawMode ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setRawMode((v) => !v)}
            className="gap-1"
          >
            {rawMode ? <TableProperties className="size-3.5" /> : <Code2 className="size-3.5" />}
            {rawMode ? '表格视图' : 'CSV 源码'}
          </Button>
        </div>
      </div>

      {rawMode ? (
        <textarea
          value={content}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className="flex-1 w-full resize-none bg-background p-4 font-mono text-[13px] leading-6 outline-none"
        />
      ) : (
        <div className="flex-1 overflow-auto bg-background">
          <Table>
            <TableHeader className="bg-muted/50 sticky top-0 z-10">
              <TableRow>
                <TableHead className="w-10 text-center text-xs text-muted-foreground font-mono">
                  #
                </TableHead>
                {headers.map((head, cIdx) => (
                  <TableHead key={cIdx} className="min-w-[140px] p-1.5">
                    <div className="flex items-center gap-1">
                      <input
                        value={head}
                        onChange={(e) => updateCell(0, cIdx, e.target.value)}
                        className="w-full bg-transparent px-1.5 py-1 text-xs font-semibold text-foreground rounded hover:bg-muted/80 focus:bg-background focus:ring-1 focus:ring-ring outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSortColumn(cIdx)}
                        title="按此列排序"
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                      >
                        {sortCol?.idx === cIdx && !sortCol.asc ? (
                          <ArrowUpZA className="size-3.5" />
                        ) : (
                          <ArrowDownAZ className="size-3.5" />
                        )}
                      </button>
                    </div>
                  </TableHead>
                ))}
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {bodyRows.map((row, rIdx) => (
                <TableRow key={rIdx} className="group hover:bg-muted/30">
                  <TableCell className="text-center text-xs font-mono text-muted-foreground tabular-nums">
                    {rIdx + 1}
                  </TableCell>
                  {row.map((cell, cIdx) => (
                    <TableCell key={cIdx} className="p-1">
                      <input
                        value={cell}
                        onChange={(e) => updateCell(rIdx + 1, cIdx, e.target.value)}
                        className="w-full bg-transparent px-2 py-1 text-xs text-foreground rounded hover:bg-muted/60 focus:bg-background focus:ring-1 focus:ring-ring outline-none"
                      />
                    </TableCell>
                  ))}
                  <TableCell className="p-1 text-center">
                    <button
                      type="button"
                      onClick={() => deleteRow(rIdx)}
                      title="删除此行"
                      className="p-1 rounded opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
};
