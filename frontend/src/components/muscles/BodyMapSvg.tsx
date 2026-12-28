import React from 'react';
import {
  BACK_GUIDES,
  BACK_MUSCLES,
  BODY_SILHOUETTE_PATH,
  FRONT_GUIDES,
  FRONT_KNEE_ELLIPSES,
  FRONT_MUSCLES,
  MusclePathDef,
} from './bodyMapPaths';

export interface BodyMapSvgProps {
  /** Мапа slug листка -> інтенсивність 0..1 */
  highlights: Record<string, number>;
  /** Акцентний колір (двоколірна мінімалістична схема) */
  accentColor?: string;
  /** Який вид рендерити: обидва (580x550), тільки спереду, тільки ззаду */
  views?: 'both' | 'front' | 'back';
  /** Кастомний viewBox (наприклад для збільшених фрагментів) */
  viewBox?: string;
  className?: string;
  showLabels?: boolean;
}

const DEFAULT_BASE_FILL = '#16181D';
const DEFAULT_BASE_STROKE = '#475569';
const DEFAULT_MUSCLE_FILL = '#232730';
const DEFAULT_MUSCLE_STROKE = '#475569';
const DEFAULT_GUIDE_STROKE = '#334155';

const renderMuscleGroup = (
  def: MusclePathDef,
  intensity: number,
  accentColor: string,
  prefix: string
) => {
  const clamped = Math.max(0, Math.min(1, intensity));
  const isActive = clamped > 0.01;

  if (def.deep) {
    return (
      <g key={`${prefix}-${def.slug}`} style={{ pointerEvents: 'none' }}>
        <path
          d={def.d}
          fill={isActive ? accentColor : 'none'}
          fillOpacity={isActive ? Math.max(0.1, clamped * 0.45) : 0}
          stroke={isActive ? accentColor : '#64748b'}
          strokeOpacity={isActive ? Math.max(0.45, clamped) : 0.45}
          strokeWidth={isActive ? 1.1 : 0.85}
          strokeDasharray="3 3"
        />
      </g>
    );
  }

  const fill = isActive ? accentColor : DEFAULT_MUSCLE_FILL;
  const fillOpacity = isActive ? Math.max(0.18, clamped * 0.92) : 1;
  const stroke = isActive ? accentColor : DEFAULT_MUSCLE_STROKE;
  const strokeOpacity = isActive ? Math.max(0.55, clamped) : 0.65;
  const strokeWidth = isActive ? 1.0 : 0.75;

  return (
    <g key={`${prefix}-${def.slug}`} style={{ pointerEvents: 'none' }}>
      <path
        d={def.d}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={stroke}
        strokeOpacity={strokeOpacity}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {def.symmetric && (
        <path
          d={def.d}
          transform="translate(270,0) scale(-1,1)"
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={stroke}
          strokeOpacity={strokeOpacity}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </g>
  );
};

export const BodyMapContent: React.FC<{
  highlights: Record<string, number>;
  accentColor?: string;
  views?: 'both' | 'front' | 'back';
  showLabels?: boolean;
}> = ({ highlights, accentColor = '#14b8a6', views = 'both', showLabels = false }) => {
  const showFront = views === 'both' || views === 'front';
  const showBack = views === 'both' || views === 'back';
  const frontTx = views === 'front' ? 'translate(0, 0)' : 'translate(10, 0)';
  const backTx = views === 'back' ? 'translate(0, 0)' : 'translate(300, 0)';

  return (
    <>
      {showFront && (
        <g transform={frontTx}>
          <path
            d={BODY_SILHOUETTE_PATH}
            fill={DEFAULT_BASE_FILL}
            stroke={DEFAULT_BASE_STROKE}
            strokeWidth="1.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <g
            fill="none"
            stroke={DEFAULT_GUIDE_STROKE}
            strokeWidth="0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          >
            {FRONT_GUIDES.map((d, i) => (
              <path key={i} d={d} />
            ))}
            {FRONT_KNEE_ELLIPSES.map((e, i) => (
              <ellipse key={i} cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} />
            ))}
          </g>
          {FRONT_MUSCLES.map((def) =>
            renderMuscleGroup(def, highlights[def.slug] || 0, accentColor, 'f')
          )}
          {showLabels && (
            <text
              x="135"
              y="540"
              textAnchor="middle"
              fill="#64748b"
              fontSize="14"
              fontWeight="600"
              letterSpacing="1.5"
            >
              ПЕРЕД
            </text>
          )}
        </g>
      )}

      {showBack && (
        <g transform={backTx}>
          <path
            d={BODY_SILHOUETTE_PATH}
            fill={DEFAULT_BASE_FILL}
            stroke={DEFAULT_BASE_STROKE}
            strokeWidth="1.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <g
            fill="none"
            stroke={DEFAULT_GUIDE_STROKE}
            strokeWidth="0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          >
            {BACK_GUIDES.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
          {BACK_MUSCLES.map((def) =>
            renderMuscleGroup(def, highlights[def.slug] || 0, accentColor, 'b')
          )}
          {showLabels && (
            <text
              x="135"
              y="540"
              textAnchor="middle"
              fill="#64748b"
              fontSize="14"
              fontWeight="600"
              letterSpacing="1.5"
            >
              ЗАД
            </text>
          )}
        </g>
      )}
    </>
  );
};

export const BodyMapSvg: React.FC<BodyMapSvgProps> = ({
  highlights,
  accentColor = '#14b8a6',
  views = 'both',
  viewBox,
  className = 'w-full h-auto',
  showLabels = false,
}) => {
  const computedViewBox =
    viewBox || (views === 'both' ? '0 0 580 550' : '0 0 270 550');

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={computedViewBox}
      className={className}
      role="img"
      aria-label="Мапа м'язів тіла"
    >
      <BodyMapContent
        highlights={highlights}
        accentColor={accentColor}
        views={views}
        showLabels={showLabels}
      />
    </svg>
  );
};
