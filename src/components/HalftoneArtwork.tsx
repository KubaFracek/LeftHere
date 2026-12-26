import React from 'react';

/**
 * Minimalist halftone sphere inspired by the NT 08-A / NT 08-B reference aesthetic.
 */
export const HalftoneOrb: React.FC<{ size?: number; className?: string }> = ({
  size = 32,
  className = '',
}) => {
  const dots: Array<{ cx: number; cy: number; r: number }> = [];
  const grid = 9;
  const center = (grid - 1) / 2;

  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const dx = col - center;
      const dy = row - center;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= center + 0.25) {
        // Light comes from top-left, dense Night Ink shadow toward bottom-right
        const shade = (dx + dy) / (grid * 1.15) + 0.55;
        const r = Math.max(0.28, Math.min(0.92, shade * 0.92));
        dots.push({
          cx: col * 2.6 + 2.2,
          cy: row * 2.6 + 2.2,
          r,
        });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 26 26"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {dots.map((d, i) => (
        <rect
          key={i}
          x={d.cx - d.r}
          y={d.cy - d.r}
          width={d.r * 2}
          height={d.r * 2}
          fill="#121212"
        />
      ))}
    </svg>
  );
};

export const HalftoneEmptyIllustration: React.FC = () => {
  const dots: Array<{ x: number; y: number; s: number }> = [];
  const cols = 19;
  const rows = 11;
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dx = (c - cx) / 5.2;
      const dy = (r - cy) / 4.2;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= 1.05) {
        const wave = Math.sin(c * 0.45 + r * 0.35) * 0.35 + (c / cols) * 0.55 + 0.25;
        const s = Math.max(1.2, Math.min(4.2, wave * 4.2));
        dots.push({ x: c * 6 + (5 - s) / 2, y: r * 6 + (5 - s) / 2, s });
      }
    }
  }

  return (
    <svg width="118" height="70" viewBox="0 0 118 70" fill="none" aria-hidden="true">
      {dots.map((d, idx) => (
        <rect key={idx} x={d.x} y={d.y} width={d.s} height={d.s} fill="#121212" />
      ))}
    </svg>
  );
};
