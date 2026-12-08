import * as React from "react";
import { cn } from "@/lib/cn";

export interface StatStripProps {
  children: React.ReactNode;
  columns?: number | string;
  className?: string;
  style?: React.CSSProperties;
}

function responsiveGridClasses(columns: number | string): {
  gridClass: string;
  customColsVar?: string;
} {
  if (typeof columns === "string") {
    const trimmed = columns.trim();
    const count = trimmed.split(/\s+/).filter(Boolean).length;
    if (count <= 1) {
      return { gridClass: "grid-cols-1" };
    }
    if (count === 2) {
      return {
        gridClass: "grid-cols-1 sm:grid-cols-[var(--stat-cols)]",
        customColsVar: trimmed,
      };
    }
    if (count === 3) {
      return {
        gridClass: "grid-cols-1 md:grid-cols-[var(--stat-cols)]",
        customColsVar: trimmed,
      };
    }
    if (count === 4) {
      return {
        gridClass: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-[var(--stat-cols)]",
        customColsVar: trimmed,
      };
    }
    return {
      gridClass:
        "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[var(--stat-cols)]",
      customColsVar: trimmed,
    };
  }

  switch (columns) {
    case 1:
      return { gridClass: "grid-cols-1" };
    case 2:
      return { gridClass: "grid-cols-1 sm:grid-cols-2" };
    case 3:
      return { gridClass: "grid-cols-1 md:grid-cols-3" };
    case 4:
      return { gridClass: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" };
    case 5:
      return { gridClass: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" };
    default:
      return {
        gridClass:
          "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[var(--stat-cols)]",
        customColsVar: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))`,
      };
  }
}

export function StatStrip({ children, columns = 4, className, style }: StatStripProps) {
  const hasGridColsClass = Boolean(className && /\bgrid-cols-/.test(className));
  const { gridClass, customColsVar } = hasGridColsClass
    ? { gridClass: "", customColsVar: undefined }
    : responsiveGridClasses(columns);

  const innerStyle = customColsVar
    ? ({ "--stat-cols": customColsVar } as React.CSSProperties)
    : undefined;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
        !hasGridColsClass && className,
      )}
      style={style}
    >
      <div
        data-stat-strip-grid=""
        className={cn(
          "-mt-px -ml-px grid w-[calc(100%+1px)]",
          gridClass,
          hasGridColsClass && className,
        )}
        style={innerStyle}
      >
        {children}
      </div>
    </div>
  );
}

export interface StatCellProps {
  label: React.ReactNode;
  rightLabel?: React.ReactNode;
  value: React.ReactNode;
  prefixRs?: boolean;
  suffix?: React.ReactNode;
  size?: "big" | "medium";
  subLine?: React.ReactNode;
  progress?: number | { percent: number; color?: string }[];
  className?: string;
  valueClassName?: string;
}

export function StatCell({
  label,
  rightLabel,
  value,
  prefixRs = false,
  suffix,
  size = "big",
  subLine,
  progress,
  className,
  valueClassName,
}: StatCellProps) {
  let isNegativePrefixed = false;
  let displayValue: React.ReactNode = value;
  if (prefixRs && typeof value === "string") {
    const trimmed = value.trim();
    if (/^-\s*Rs\s+/i.test(trimmed)) {
      isNegativePrefixed = true;
      displayValue = trimmed.replace(/^-\s*Rs\s+/i, "");
    } else if (/^Rs\s+/i.test(trimmed)) {
      displayValue = trimmed.replace(/^Rs\s+/i, "");
    } else if (trimmed.startsWith("-")) {
      isNegativePrefixed = true;
      displayValue = trimmed.slice(1).trimStart();
    }
  }

  return (
    <div
      className={cn(
        "min-w-0 border-t border-l border-line p-[14px_14px_15px] xl:p-[16px_20px_17px]",
        className,
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px] font-medium whitespace-nowrap text-muted">
        <span className="truncate">{label}</span>
        {rightLabel && <span className="shrink-0">{rightLabel}</span>}
      </div>

      <div
        className={cn(
          "truncate leading-none font-semibold tracking-tight whitespace-nowrap text-ink tabular-nums",
          size === "big"
            ? "text-[20px] tracking-[-0.025em] lg:text-[22px] xl:text-[25px]"
            : "text-[18px] tracking-[-0.02em] lg:text-[19px] xl:text-[21px]",
          valueClassName,
        )}
        title={typeof value === "string" ? value : undefined}
      >
        {isNegativePrefixed && <span>-</span>}
        {prefixRs && (
          <span className="mr-1 text-[0.6em] font-medium tracking-normal text-muted">
            Rs
          </span>
        )}
        <span>{displayValue}</span>
        {suffix && (
          <span className="ml-1 text-[0.6em] font-medium tracking-normal text-muted">
            {suffix}
          </span>
        )}
      </div>

      {subLine && <div className="mt-1.5 truncate text-[12px] text-muted">{subLine}</div>}

      {progress !== undefined && (
        <div
          className="mt-2.5 flex h-1 w-full overflow-hidden rounded-[2px] bg-[#EDF0F3]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {typeof progress === "number" ? (
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          ) : (
            progress.map((seg, i) => {
              const isRawColor =
                typeof seg.color === "string" &&
                /^(#|rgb|hsl|var\()/i.test(seg.color.trim());
              return (
                <div
                  key={i}
                  className={cn(
                    "h-full transition-all duration-300",
                    !isRawColor && (seg.color || "bg-primary"),
                  )}
                  style={{
                    width: `${Math.min(100, Math.max(0, seg.percent))}%`,
                    ...(isRawColor ? { backgroundColor: seg.color } : {}),
                  }}
                />
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
