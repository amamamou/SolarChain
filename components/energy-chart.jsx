'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { IconActivity } from '@/components/icons';
import { formatKw, formatTime } from '@/lib/format';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function buildSmoothPath(points, top, bottom) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x} ${points[0].y}`;

  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] || p2;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, top, bottom);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, top, bottom);

    path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }

  return path;
}

export function EnergyChart({ data }) {
  const containerRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState(null);
  const gradientId = `chart-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });

    observer.observe(element);
    setWidth(element.getBoundingClientRect().width);

    return () => observer.disconnect();
  }, []);

  const height = width > 0 && width < 620 ? 238 : 286;
  const margin = { top: 16, right: 14, bottom: 26, left: 38 };
  const plotWidth = Math.max(1, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const count = data?.length || 0;

  const maxValue = useMemo(() => {
    if (!count) return 10;
    const observed = Math.max(
      10,
      ...data.flatMap((point) => [point.productionKw, point.consumptionKw]),
    );
    return Math.ceil((observed * 1.08) / 5) * 5;
  }, [count, data]);

  const points = useMemo(() => {
    if (!count) return { production: [], consumption: [] };

    const xFor = (index) =>
      count === 1
        ? margin.left + plotWidth / 2
        : margin.left + (index / (count - 1)) * plotWidth;
    const yFor = (value) =>
      margin.top + plotHeight - (clamp(value, 0, maxValue) / maxValue) * plotHeight;

    return {
      production: data.map((point, index) => ({
        x: xFor(index),
        y: yFor(point.productionKw),
      })),
      consumption: data.map((point, index) => ({
        x: xFor(index),
        y: yFor(point.consumptionKw),
      })),
    };
  }, [count, data, margin.left, margin.top, maxValue, plotHeight, plotWidth]);

  if (!data || data.length === 0) {
    return (
      <div className="chart-wrap" ref={containerRef}>
        <EmptyState
          icon={<IconActivity />}
          title="Waiting for a simulation run"
          description="Click Run simulation to generate one scenario. Each completed run adds one point to this chart."
        />
      </div>
    );
  }

  if (!width) {
    return (
      <div className="chart-wrap" ref={containerRef} style={{ height: 286 }}>
        <div className="skeleton" style={{ height: 250, marginTop: 16 }} />
      </div>
    );
  }

  const productionPath = buildSmoothPath(
    points.production,
    margin.top,
    margin.top + plotHeight,
  );
  const consumptionPath = buildSmoothPath(
    points.consumption,
    margin.top,
    margin.top + plotHeight,
  );

  const first = points.production[0];
  const last = points.production[points.production.length - 1];
  const baseY = margin.top + plotHeight;
  const areaPath = `${productionPath} L ${last.x} ${baseY} L ${first.x} ${baseY} Z`;

  const yTicks = Array.from({ length: 5 }, (_, index) => {
    const value = (maxValue / 4) * index;
    return {
      value,
      y: margin.top + plotHeight - (value / maxValue) * plotHeight,
    };
  });

  const labelIndexes = (() => {
    if (count <= 3) return Array.from({ length: count }, (_, index) => index);
    if (width < 680) return [0, Math.floor((count - 1) / 2), count - 1];
    return [
      0,
      Math.round((count - 1) / 3),
      Math.round(((count - 1) * 2) / 3),
      count - 1,
    ];
  })();

  const activeIndex =
    hoverIndex == null ? null : clamp(hoverIndex, 0, count - 1);
  const activePoint = activeIndex == null ? null : data[activeIndex];
  const activeProduction =
    activeIndex == null ? null : points.production[activeIndex];
  const activeConsumption =
    activeIndex == null ? null : points.consumption[activeIndex];

  const latestPoint = data[count - 1];
  const latestProduction = points.production[count - 1];
  const latestConsumption = points.consumption[count - 1];

  function indexFromPointer(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const position = clamp(
      (event.clientX - rect.left - margin.left) / plotWidth,
      0,
      1,
    );
    return Math.round(position * (count - 1));
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      setHoverIndex((current) => {
        const base = current == null ? count - 1 : current;
        return clamp(base + direction, 0, count - 1);
      });
    } else if (event.key === 'Home') {
      event.preventDefault();
      setHoverIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setHoverIndex(count - 1);
    } else if (event.key === 'Escape') {
      setHoverIndex(null);
    }
  }

  const tooltipLeft = activeProduction
    ? clamp(activeProduction.x + 4, 96, Math.max(96, width - 96))
    : 0;

  return (
    <div className="chart-wrap" ref={containerRef}>
      <svg
        className="chart-svg"
        height={height}
        viewBox={`0 0 ${Math.max(width, 1)} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`Energy flow chart. Latest production ${formatKw(
          latestPoint.productionKw,
        )} kilowatts and consumption ${formatKw(
          latestPoint.consumptionKw,
        )} kilowatts. Use the arrow keys to inspect earlier simulation runs.`}
        onPointerMove={(event) => setHoverIndex(indexFromPointer(event))}
        onPointerDown={(event) => setHoverIndex(indexFromPointer(event))}
        onPointerLeave={() => setHoverIndex(null)}
        onBlur={() => setHoverIndex(null)}
        onKeyDown={handleKeyDown}
      >
        <title>Production and consumption over time</title>

        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#c99a3d" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#c99a3d" stopOpacity="0.005" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => (
          <g key={tick.value}>
            <line
              className="chart-grid-line"
              x1={margin.left}
              x2={margin.left + plotWidth}
              y1={tick.y}
              y2={tick.y}
            />
            <text
              className="chart-axis-label y"
              x={margin.left - 8}
              y={tick.y}
              dominantBaseline="middle"
            >
              {Math.round(tick.value)}
            </text>
          </g>
        ))}

        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path d={consumptionPath} className="chart-line-consumption" />
        <path d={productionPath} className="chart-line-production" />

        {labelIndexes.map((index) => {
          const point = points.production[index];
          const anchor =
            index === 0 ? 'start' : index === count - 1 ? 'end' : 'middle';
          return (
            <text
              key={`${index}-${data[index].t}`}
              className="chart-axis-label x"
              x={point.x}
              y={height - 6}
              textAnchor={anchor}
            >
              {formatTime(data[index].t)}
            </text>
          );
        })}

        {activePoint ? (
          <>
            <line
              className="chart-hover-line"
              x1={activeProduction.x}
              x2={activeProduction.x}
              y1={margin.top}
              y2={baseY}
            />
            <circle
              className="chart-dot-production"
              cx={activeProduction.x}
              cy={activeProduction.y}
              r="4"
            />
            <circle
              className="chart-dot-consumption"
              cx={activeConsumption.x}
              cy={activeConsumption.y}
              r="4"
            />
          </>
        ) : (
          <>
            <circle
              className="chart-pulse"
              cx={latestConsumption.x}
              cy={latestConsumption.y}
              r="5"
            />
            <circle
              className="chart-dot-production"
              cx={latestProduction.x}
              cy={latestProduction.y}
              r="3.5"
            />
            <circle
              className="chart-dot-consumption"
              cx={latestConsumption.x}
              cy={latestConsumption.y}
              r="3.5"
            />
          </>
        )}
      </svg>

      {activePoint ? (
        <div
          className="chart-tooltip"
          style={{ left: tooltipLeft, top: 10 }}
          role="status"
        >
          <div className="chart-tooltip-time">
            {formatTime(activePoint.t)}
          </div>
          <div className="chart-tooltip-row">
            <span className="label">
              <span className="legend-dot production" />
              Production
            </span>
            <strong>{formatKw(activePoint.productionKw)} kW</strong>
          </div>
          <div className="chart-tooltip-row">
            <span className="label">
              <span className="legend-dot consumption" />
              Consumption
            </span>
            <strong>{formatKw(activePoint.consumptionKw)} kW</strong>
          </div>
          <div className="chart-tooltip-row chart-tooltip-net">
            <span className="label">Net</span>
            <strong
              className={
                activePoint.productionKw - activePoint.consumptionKw >= 0
                  ? 'positive'
                  : 'negative'
              }
            >
              {formatKw(activePoint.productionKw - activePoint.consumptionKw, {
                sign: true,
              })}{' '}
              kW
            </strong>
          </div>
        </div>
      ) : null}
    </div>
  );
}
