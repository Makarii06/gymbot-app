import React, { useId } from 'react';
import type { LeafLoadSummary, MuscleLoadNode } from '../../types';
import { formatNum } from '../../utils/format';
import { L1_ZONE_CROPS } from '../muscles/bodyMapPaths';
import { BodyMapContent } from '../muscles/BodyMapSvg';

interface RadialRingsChartProps {
  groups: MuscleLoadNode[];
  leafLoads: Record<string, LeafLoadSummary>;
  maxL1Load: number;
  selectedSlug: string;
  onSelectGroup: (slug: string) => void;
}

const CX = 180;
const CY = 184;
const RING_RADII = [44, 57, 70, 83];
const RING_OPACITIES = [0.28, 0.5, 0.75, 1.0];
const RING_STROKE_WIDTH = 9;
const BADGE_ORBIT_R = 134;
const BADGE_R = 23;
const ACCENT = '#FAFAFA';
const TRACK = '#2E2E34';

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function formatLoad(v: number): string {
  if (!v) return '0';
  return formatNum(Math.round(v * 10) / 10);
}

export const RadialRingsChart: React.FC<RadialRingsChartProps> = ({
  groups,
  leafLoads,
  maxL1Load,
  selectedSlug,
  onSelectGroup,
}) => {
  const baseId = useId().replace(/:/g, '');
  const count = Math.max(groups.length, 1);
  const sectorStep = 360 / count;
  const gapDeg = 10;

  const selectedGroup = groups.find((g) => g.slug === selectedSlug) || groups[0];

  return (
    <div className="bg-surface-card border border-outline rounded-2xl p-2.5">
      <svg
        viewBox="0 0 360 378"
        className="w-full h-auto max-w-[360px] mx-auto select-none"
        role="img"
        aria-label="Радіальні кільця навантаження по групах м'язів"
      >
        <defs>
          {groups.map((g, idx) => {
            const angle = idx * sectorStep;
            const pos = polarToCartesian(CX, CY, BADGE_ORBIT_R, angle);
            return (
              <clipPath key={g.slug} id={`${baseId}-clip-${g.slug}`}>
                <circle cx={pos.x} cy={pos.y} r={BADGE_R - 1.5} />
              </clipPath>
            );
          })}
        </defs>

        {/* Тонке фонове кільце */}
        <circle
          cx={CX}
          cy={CY}
          r={96}
          fill="none"
          stroke="#26262C"
          strokeWidth="0.8"
          strokeDasharray="2 4"
        />

        {/* 7 секторів L1 × 4 концентричні дуги */}
        {groups.map((g, idx) => {
          const centerAngle = idx * sectorStep;
          const startAngle = centerAngle - sectorStep / 2 + gapDeg / 2;
          const endAngle = centerAngle + sectorStep / 2 - gapDeg / 2;
          const isSelected = g.slug === selectedGroup?.slug;
          const ratio = maxL1Load > 0 ? g.total / maxL1Load : 0;
          const litRings = ratio > 0 ? Math.min(4, Math.ceil(ratio * 4)) : 0;

          return (
            <g
              key={g.slug}
              onClick={() => onSelectGroup(g.slug)}
              className="cursor-pointer"
            >
              {/* Невидима зона кліку */}
              <path
                d={describeArc(CX, CY, 63, startAngle, endAngle)}
                fill="none"
                stroke="transparent"
                strokeWidth="56"
              />
              {RING_RADII.map((r, ringIdx) => {
                const isLit = ringIdx < litRings;
                const d = describeArc(CX, CY, r, startAngle, endAngle);
                return (
                  <path
                    key={ringIdx}
                    d={d}
                    fill="none"
                    stroke={isLit ? ACCENT : TRACK}
                    strokeOpacity={
                      isLit
                        ? isSelected
                          ? RING_OPACITIES[ringIdx]
                          : RING_OPACITIES[ringIdx] * 0.68
                        : isSelected
                        ? 0.95
                        : 0.55
                    }
                    strokeWidth={RING_STROKE_WIDTH}
                    strokeLinecap="round"
                  />
                );
              })}
              {/* Підсвічування обраного сектора */}
              {isSelected && (
                <path
                  d={describeArc(CX, CY, 96, startAngle + 2, endAngle - 2)}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={0.95}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}

        {/* Центральний показник обраної групи */}
        {selectedGroup && (
          <g style={{ pointerEvents: 'none' }}>
            <text
              x={CX}
              y={CY - 10}
              textAnchor="middle"
              fill="#8A8A95"
              fontSize="10"
              fontWeight="500"
            >
              {selectedGroup.name}
            </text>
            <text
              x={CX}
              y={CY + 14}
              textAnchor="middle"
              fill="#FAFAFA"
              fontSize="24"
              fontWeight="600"
              fontFamily="var(--font-mono)"
            >
              {formatLoad(selectedGroup.total)}
            </text>
            <text
              x={CX}
              y={CY + 27}
              textAnchor="middle"
              fill="#52525B"
              fontSize="9"
              fontWeight="500"
            >
              підх.
            </text>
          </g>
        )}

        {/* 7 круглих міні-беджів зі збільшеним фрагментом зони тіла */}
        {groups.map((g, idx) => {
          const angle = idx * sectorStep;
          const pos = polarToCartesian(CX, CY, BADGE_ORBIT_R, angle);
          const crop = L1_ZONE_CROPS[g.slug];
          const isSelected = g.slug === selectedGroup?.slug;
          const ratio = maxL1Load > 0 ? g.total / maxL1Load : 0;

          // Підсвічуємо листки цієї зони відносно максимуму L1
          const badgeHighlights: Record<string, number> = {};
          if (crop) {
            for (const slug of crop.leafSlugs) {
              const leafTotal = leafLoads[slug]?.total || 0;
              if (leafTotal > 0 && maxL1Load > 0) {
                badgeHighlights[slug] = Math.max(0.28, Math.min(1, leafTotal / maxL1Load));
              } else if (ratio > 0) {
                badgeHighlights[slug] = Math.max(0.26, ratio * 0.55);
              } else {
                badgeHighlights[slug] = isSelected ? 0.28 : 0.14;
              }
            }
          }

          return (
            <g
              key={`badge-${g.slug}`}
              onClick={() => onSelectGroup(g.slug)}
              className="cursor-pointer"
            >
              {/* Фонове коло */}
              <circle
                cx={pos.x}
                cy={pos.y}
                r={BADGE_R}
                fill="#121215"
                stroke={isSelected ? '#FFFFFF' : ratio > 0 ? '#52525B' : '#26262C'}
                strokeWidth={isSelected ? 2 : 1.1}
              />

              {/* Збільшений фрагмент мапи тіла всередині кола */}
              {crop && (
                <g clipPath={`url(#${baseId}-clip-${g.slug})`}>
                  <svg
                    x={pos.x - BADGE_R}
                    y={pos.y - BADGE_R}
                    width={BADGE_R * 2}
                    height={BADGE_R * 2}
                    viewBox={crop.viewBox}
                    preserveAspectRatio="xMidYMid meet"
                  >
                    <BodyMapContent
                      highlights={badgeHighlights}
                      accentColor={ACCENT}
                      views="both"
                    />
                  </svg>
                </g>
              )}

              {/* Підкладка для читабельності підпису */}
              <rect
                x={pos.x - 32}
                y={pos.y + BADGE_R - 4}
                width={64}
                height={22}
                rx={6}
                fill="#121215"
                fillOpacity="0.95"
                stroke={isSelected ? '#FFFFFF' : '#26262C'}
                strokeWidth="0.8"
              />
              <text
                x={pos.x}
                y={pos.y + BADGE_R + 5.5}
                textAnchor="middle"
                fill={isSelected ? '#FAFAFA' : '#A1A1AA'}
                fontSize="8"
                fontWeight="600"
              >
                {g.name}
              </text>
              <text
                x={pos.x}
                y={pos.y + BADGE_R + 14}
                textAnchor="middle"
                fill={g.total > 0 ? '#FAFAFA' : '#52525B'}
                fontSize="7.5"
                fontWeight="600"
                fontFamily="var(--font-mono)"
              >
                {formatLoad(g.total)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
