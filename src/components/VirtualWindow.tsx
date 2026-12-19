import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

function findScrollContainer(el: HTMLElement | null): HTMLElement | Window {
  let cur: HTMLElement | null = el?.parentElement ?? null;
  while (cur) {
    const style = window.getComputedStyle(cur);
    const ov = style.overflowY;
    if (ov === 'auto' || ov === 'scroll' || ov === 'overlay') {
      return cur;
    }
    cur = cur.parentElement;
  }
  return window;
}

interface VisibleRange {
  start: number;
  end: number;
}

function useVirtualRange(
  containerRef: React.RefObject<HTMLDivElement | null>,
  itemCount: number,
  stridePx: number,
  overscan: number
): VisibleRange {
  const safeStride = Math.max(1, stridePx);
  const lastMeasuredHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight || 820 : 820
  );

  const [range, setRange] = useState<VisibleRange>(() => ({
    start: 0,
    end: Math.min(itemCount - 1, Math.ceil(820 / safeStride) + overscan * 2),
  }));

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || itemCount <= 0) {
      setRange({ start: 0, end: -1 });
      return;
    }

    const scrollParent = findScrollContainer(container);
    let rafId = 0;

    const computeRange = () => {
      const el = containerRef.current;
      if (!el || itemCount <= 0) return;

      const containerRect = el.getBoundingClientRect();
      let parentTop = 0;
      let parentHeight = window.innerHeight || 820;

      if (scrollParent !== window) {
        const spRect = (scrollParent as HTMLElement).getBoundingClientRect();
        parentTop = spRect.top;
        parentHeight = spRect.height;
      }

      // If parent keep-alive tab is currently hidden (display: none -> height 0),
      // keep the last known viewport height and avoid collapsing DOM to empty
      if (parentHeight <= 0) {
        parentHeight = lastMeasuredHeightRef.current;
        if (containerRect.height === 0 && containerRect.top === 0) {
          return;
        }
      } else {
        lastMeasuredHeightRef.current = parentHeight;
      }

      const visibleTop = Math.max(0, parentTop - containerRect.top);
      const visibleBottom = Math.min(
        itemCount * safeStride,
        parentTop + parentHeight - containerRect.top
      );

      const start = Math.max(0, Math.floor(visibleTop / safeStride) - overscan);
      const end = Math.min(
        itemCount - 1,
        Math.max(start, Math.ceil(Math.max(visibleBottom, parentHeight) / safeStride) + overscan)
      );

      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const scheduleCompute = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        computeRange();
      });
    };

    computeRange();

    scrollParent.addEventListener('scroll', scheduleCompute, { passive: true });
    window.addEventListener('resize', scheduleCompute, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleCompute);
      if (scrollParent !== window) ro.observe(scrollParent as HTMLElement);
      ro.observe(container);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      scrollParent.removeEventListener('scroll', scheduleCompute);
      window.removeEventListener('resize', scheduleCompute);
      ro?.disconnect();
    };
  }, [containerRef, itemCount, safeStride, overscan]);

  return range;
}

export interface VirtualListProps<T> {
  items: readonly T[];
  itemHeight: number;
  gap?: number;
  overscan?: number;
  getItemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
}

export function VirtualList<T>({
  items,
  itemHeight,
  gap = 8,
  overscan = 6,
  getItemKey,
  renderItem,
  className = '',
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stride = itemHeight + gap;
  const totalHeight = items.length > 0 ? items.length * stride - gap : 0;
  const range = useVirtualRange(containerRef, items.length, stride, overscan);

  const visibleSlice = useMemo(() => {
    if (items.length === 0 || range.end < range.start) return [];
    const safeStart = Math.max(0, Math.min(range.start, items.length - 1));
    const safeEnd = Math.max(safeStart, Math.min(range.end, items.length - 1));
    const rows: Array<{ item: T; index: number }> = [];
    for (let i = safeStart; i <= safeEnd; i += 1) {
      rows.push({ item: items[i], index: i });
    }
    return rows;
  }, [items, range.start, range.end]);

  return (
    <div
      ref={containerRef}
      style={{ height: totalHeight, position: 'relative' }}
      className={className}
      data-virtual-list=""
    >
      {visibleSlice.map(({ item, index }) => (
        <div
          key={getItemKey(item, index)}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: itemHeight,
            transform: `translate3d(0px, ${index * stride}px, 0px)`,
          }}
        >
          {renderItem(item, index)}
        </div>
      ))}
    </div>
  );
}

export interface VirtualGridProps<T> {
  items: readonly T[];
  columns?: number;
  gapPx?: number;
  rowGapPx?: number;
  /** Given container pixel width, returns the exact fixed height of 1 grid row in px. */
  computeRowHeight: (containerWidth: number) => number;
  overscanRows?: number;
  getItemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
}

export function VirtualGrid<T>({
  items,
  columns = 2,
  gapPx = 16,
  rowGapPx = 16,
  computeRowHeight,
  overscanRows = 3,
  getItemKey,
  renderItem,
  className = '',
}: VirtualGridProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(412, window.innerWidth) - 32 : 340
  );

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth((prev) => (Math.abs(prev - w) >= 2 ? w : prev));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    return () => ro?.disconnect();
  }, []);

  const rowCount = Math.ceil(items.length / columns);
  const rowHeight = Math.max(100, Math.round(computeRowHeight(containerWidth)));
  const stride = rowHeight + rowGapPx;
  const totalHeight = rowCount > 0 ? rowCount * stride - rowGapPx : 0;
  const range = useVirtualRange(containerRef, rowCount, stride, overscanRows);

  const visibleRows = useMemo(() => {
    if (rowCount === 0 || range.end < range.start) return [];
    const safeStart = Math.max(0, Math.min(range.start, rowCount - 1));
    const safeEnd = Math.max(safeStart, Math.min(range.end, rowCount - 1));
    const out: Array<{ rowIdx: number; cells: Array<{ item: T; index: number }> }> = [];
    for (let r = safeStart; r <= safeEnd; r += 1) {
      const cells: Array<{ item: T; index: number }> = [];
      for (let c = 0; c < columns; c += 1) {
        const idx = r * columns + c;
        if (idx < items.length) {
          cells.push({ item: items[idx], index: idx });
        }
      }
      out.push({ rowIdx: r, cells });
    }
    return out;
  }, [items, columns, rowCount, range.start, range.end]);

  return (
    <div
      ref={containerRef}
      style={{ height: totalHeight, position: 'relative' }}
      className={className}
      data-virtual-list=""
    >
      {visibleRows.map(({ rowIdx, cells }) => (
        <div
          key={`vrow-${rowIdx}-${cells.map((c) => getItemKey(c.item, c.index)).join('|')}`}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: rowHeight,
            transform: `translate3d(0px, ${rowIdx * stride}px, 0px)`,
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            columnGap: `${gapPx}px`,
          }}
        >
          {cells.map(({ item, index }) => (
            <div key={getItemKey(item, index)} className="min-w-0">
              {renderItem(item, index)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
