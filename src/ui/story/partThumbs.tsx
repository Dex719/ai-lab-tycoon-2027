// Маленькие картинки деталей для панели замены: видеокарты в стиле 3D-моделей (GTX 10xx FE, RTX 20xx FE, Titan, Tesla),
// планка ОЗУ, плата, блок питания, кулеры, вентилятор. Рисунки плоские, вид сбоку, без градиентов-украшений.

import type { ReactNode } from 'react';
import { CARD_MODELS, type CardModelId } from '../../data/story/hardware';
import type { PartId } from '../../data/story/parts';

const W = 120;
const H = 56;

function Frame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg className="part-thumb" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {children}
    </svg>
  );
}

function Blades({ cx, cy, r, n, color }: { cx: number; cy: number; r: number; n: number; color: string }) {
  return (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 360;
        return <path key={i} d={`M ${cx} ${cy - r * 0.28} Q ${cx + r * 0.55} ${cy - r * 0.6} ${cx + r * 0.25} ${cy - r * 0.95} L ${cx - r * 0.12} ${cy - r * 0.9} Q ${cx + r * 0.15} ${cy - r * 0.6} ${cx - r * 0.12} ${cy - r * 0.3} Z`} fill={color} transform={`rotate(${a} ${cx} ${cy})`} />;
      })}
      <circle cx={cx} cy={cy} r={r * 0.3} fill="#2a2c30" />
    </g>
  );
}

/** Видеокарта: лицевая сторона кожуха. */
export function GpuThumb({ model }: { model: CardModelId }) {
  const m = CARD_MODELS[model];
  const label = m.name;
  if (m.server) {
    return (
      <Frame label={label}>
        <rect x="4" y="8" width="112" height="40" rx="2" fill="#a4a8ad" />
        <rect x="10" y="14" width="70" height="8" rx="1" fill="#3a3e44" />
        <text x="12" y="20.5" fontSize="6" fontWeight="700" fill="#e6e7e9" fontFamily="Arial, sans-serif">
          TESLA
        </text>
        {Array.from({ length: 6 }, (_, i) => (
          <rect key={i} x={104} y={12 + i * 6} width="9" height="3" fill="#2a2c30" />
        ))}
        <rect x="2" y="6" width="3" height="44" fill="#b8bdc2" />
      </Frame>
    );
  }
  if (model.startsWith('rtx') || model === 'titanrtx') {
    const frame = model === 'titanrtx' ? '#c9ab6c' : '#b9bcc0';
    return (
      <Frame label={label}>
        <rect x="4" y="8" width="112" height="40" rx="3" fill={frame} />
        <rect x="52" y="22" width="16" height="12" fill="#1c1e21" />
        {[30, 90].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy={28} r={17} fill="#1c1e21" />
            <Blades cx={cx} cy={28} r={16} n={13} color="#3a3d42" />
          </g>
        ))}
        <rect x="2" y="6" width="3" height="44" fill="#b8bdc2" />
      </Frame>
    );
  }
  // GTX 10xx Founders Edition: гранёный серебристый кожух, окно с рёбрами, турбина справа.
  return (
    <Frame label={label}>
      <rect x="4" y="8" width="112" height="40" rx="1.5" fill="#a9aeb4" />
      <path d="M 9 13 L 70 13 L 77 20 L 77 36 L 70 43 L 9 43 Z" fill="#3a3e44" />
      <path d="M 11 16 L 68 16 L 73 21 L 73 35 L 68 40 L 11 40 Z" fill="#0d0e10" />
      {Array.from({ length: 20 }, (_, i) => (
        <rect key={i} x={13 + i * 3} y={18} width="0.8" height="20" fill="#4c5157" />
      ))}
      <path d="M 77 20 L 82 16 L 88 8 L 92 8 L 84 20 Z M 77 36 L 82 40 L 88 48 L 92 48 L 84 36 Z" fill="#1c1e21" />
      <circle cx={97} cy={28} r={15} fill="#3a3e44" />
      <circle cx={97} cy={28} r={13} fill="#0d0e10" />
      <Blades cx={97} cy={28} r={12} n={11} color="#2a2c30" />
      <circle cx={97} cy={28} r={3} fill="#c9ced3" />
      <rect x="14" y="8" width="44" height="2" fill="#76b900" />
      <rect x="2" y="6" width="3" height="44" fill="#b8bdc2" />
    </Frame>
  );
}

export function PartThumb({ id }: { id: PartId }) {
  if (id === 'ram8' || id === 'ram16') {
    return (
      <Frame label="Планка ОЗУ">
        <rect x="8" y="34" width="104" height="10" fill="#1d3a2a" />
        {Array.from({ length: 34 }, (_, i) => (
          <rect key={i} x={10 + i * 3} y={44} width="1.8" height="4" fill="#d9ac4a" />
        ))}
        <path d="M 6 14 L 114 14 L 114 36 L 6 36 Z" fill="#a3241f" />
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} d={`M ${6 + i * 12} 14 L ${10 + i * 12} 9 L ${16 + i * 12} 9 L ${18 + i * 12} 14 Z`} fill="#a3241f" />
        ))}
        <rect x="16" y="20" width="56" height="10" fill="#16171a" />
        <text x="19" y="27.5" fontSize="6.5" fontWeight="700" fill="#d9dbde" fontFamily="Arial, sans-serif">
          VENDETTA {id === 'ram16' ? '16GB' : '8GB'}
        </text>
      </Frame>
    );
  }
  if (id.startsWith('mb_')) {
    const pcb = id === 'mb_mining' ? '#13223a' : '#16181b';
    const slots = id === 'mb_mining' ? 6 : id === 'mb_h310' ? 2 : id === 'mb_x399' ? 4 : 3;
    const dimms = id === 'mb_x399' ? 8 : id === 'mb_b450' ? 4 : 2;
    return (
      <Frame label="Материнская плата">
        <rect x="30" y="2" width={id === 'mb_h310' ? 52 : 60} height="52" rx="1" fill={pcb} />
        <rect x="30" y="2" width="8" height="22" fill="#3a3d43" />
        <rect x="44" y="8" width="14" height="14" fill="#d9d4c6" />
        <rect x="41" y="5" width="20" height="4" fill="#5c6066" />
        {Array.from({ length: dimms }, (_, i) => (
          <rect key={i} x={id === 'mb_x399' && i >= 4 ? 66 + (i - 4) * 3 : 64 + i * 3} y={4} width="1.6" height="22" fill="#a3a7ad" />
        ))}
        {Array.from({ length: slots }, (_, i) => (
          <rect key={i} x="34" y={30 + i * (slots > 4 ? 3.8 : 7)} width={id === 'mb_mining' ? 8 : 26} height="2.2" fill="#0a0a0b" />
        ))}
        <rect x="70" y="36" width="10" height="8" fill="#8d9298" />
      </Frame>
    );
  }
  if (id.startsWith('psu')) {
    const big = id === 'psu1200' || id === 'psu1600';
    return (
      <Frame label="Блок питания">
        <rect x="18" y="6" width="84" height="44" rx="2" fill="#18191c" />
        <rect x="18" y="38" width="84" height="12" fill="#222428" />
        <text x="24" y="22" fontSize="7" fontWeight="700" fill="#e9eaec" fontFamily="Arial, sans-serif">
          {id === 'psu650' ? 'AEROKUL' : id === 'psu850' ? 'CORSAR' : id === 'psu1200' ? 'SEASONIX' : 'EVGO'}
        </text>
        <text x="24" y="34" fontSize="11" fontWeight="900" fill="#f2f2f0" fontFamily="Arial Black, Arial, sans-serif">
          {id.replace('psu', '')} W
        </text>
        <rect x="86" y="10" width="10" height="10" fill={big ? '#d9dde3' : '#c9a046'} />
      </Frame>
    );
  }
  if (id === 'cool_box') {
    return (
      <Frame label="Боксовый кулер">
        <rect x="34" y="40" width="52" height="10" fill="#b4b9bf" />
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={36 + i * 4.2} y={40} width="1.4" height="10" fill="#7d8288" />
        ))}
        <ellipse cx="60" cy="34" rx="30" ry="8" fill="#141517" />
        <ellipse cx="60" cy="31" rx="26" ry="6" fill="#2a2c30" />
        <circle cx="60" cy="31" r="3" fill="#8d9298" />
      </Frame>
    );
  }
  if (id === 'cool_212' || id === 'cool_d15') {
    const d15 = id === 'cool_d15';
    return (
      <Frame label="Башенный кулер">
        {(d15 ? [26, 66] : [40]).map((x) => (
          <g key={x}>
            {Array.from({ length: 16 }, (_, i) => (
              <rect key={i} x={x} y={6 + i * 2.6} width={d15 ? 26 : 30} height="1.2" fill="#b4b9bf" />
            ))}
          </g>
        ))}
        {(d15 ? [30, 36, 42, 70, 76, 82] : [45, 51, 57, 63]).map((x) => (
          <rect key={x} x={x} y={3} width="2.4" height="50" fill={d15 ? '#d4d6d9' : '#c47a4c'} />
        ))}
        {(d15 ? [52, 92] : [70]).map((x) => (
          <rect key={x} x={x} y={4} width={d15 ? 12 : 10} height="46" rx="1.5" fill={d15 ? '#c9b79a' : '#141517'} />
        ))}
        <rect x={d15 ? 30 : 44} y={50} width={d15 ? 56 : 22} height="5" fill="#b4b9bf" />
      </Frame>
    );
  }
  return (
    <Frame label="Вентилятор">
      <rect x="34" y="2" width="52" height="52" rx="4" fill="#141517" />
      <circle cx="60" cy="28" r="23" fill="#0a0a0b" />
      <Blades cx={60} cy={28} r={22} n={7} color="#2a2c30" />
    </Frame>
  );
}

/** Пустое место (свободный слот). */
export function EmptyThumb() {
  return (
    <svg className="part-thumb" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Свободно">
      <rect x="4" y="8" width="112" height="40" rx="2" fill="none" stroke="#55585f" strokeDasharray="4 3" />
    </svg>
  );
}
