import React, { useEffect, useRef, useState } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  as?: 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4';
}

/**
 * Smooth 60fps horizontal marquee that activates ONLY when text overflows
 * its container width. Short text renders statically without any animation.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  style,
  as: Tag = 'span',
}) => {
  const containerRef = useRef<HTMLElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    const measure = () => {
      const box = containerRef.current;
      const span = measureRef.current;
      if (!box || !span) return;
      const diff = Math.ceil(span.scrollWidth - box.clientWidth);
      setOverflowPx(diff > 4 ? diff : 0);
    };

    measure();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    return () => ro?.disconnect();
  }, [text]);

  const isOverflowing = overflowPx > 0;
  const durationSec = Math.min(18, Math.max(6, overflowPx / 26 + 4));

  return (
    <Tag
      ref={containerRef as React.RefObject<never>}
      className={`block overflow-hidden whitespace-nowrap ${className}`}
      style={style}
      title={text}
    >
      <span
        ref={measureRef}
        className={`inline-block whitespace-nowrap ${
          isOverflowing ? 'sounder-marquee-active' : ''
        }`}
        style={
          isOverflowing
            ? ({
                '--marquee-shift': `-${overflowPx + 12}px`,
                '--marquee-duration': `${durationSec.toFixed(1)}s`,
              } as React.CSSProperties)
            : undefined
        }
      >
        {text}
      </span>
    </Tag>
  );
};
