// Режим «История»: две новые цветные иконки рабочего стола в стиле остальных (viewBox 64x64).

import { Flat, type IconProps } from '../icons/base';

/** Магазин: бумажный пакет с ручками. */
export function IconShop({ size, className }: IconProps) {
  return (
    <Flat size={size} className={className}>
      <path d="M22 20 C22 11 42 11 42 20" fill="none" stroke="#7a4b17" strokeWidth={3.2} strokeLinecap="round" />
      <path d="M12 20 H52 L49 57 H15 Z" fill="#e3a23b" />
      <path d="M40 20 H52 L49 57 H40 Z" fill="#c9862a" />
      <rect x={19} y={30} width={14} height={3} rx={1.5} fill="#fbe2b0" />
      <rect x={19} y={36} width={9} height={3} rx={1.5} fill="#fbe2b0" />
    </Flat>
  );
}

/** Барахолка: картонная коробка с ценником. */
export function IconFlea({ size, className }: IconProps) {
  return (
    <Flat size={size} className={className}>
      <path d="M8 24 L32 16 L56 24 L32 32 Z" fill="#d2a36a" />
      <path d="M8 24 V48 L32 57 V32 Z" fill="#b98a55" />
      <path d="M56 24 V48 L32 57 V32 Z" fill="#9f7443" />
      <path d="M8 24 L2 31 L26 40 L32 32 Z" fill="#c99a62" />
      <path d="M44 6 H58 V18 L51 24 L44 18 Z" fill="#eee8da" />
      <circle cx={51} cy={11} r={2} fill="#9f7443" />
      <path d="M47 15 H55" stroke="#3a7d4a" strokeWidth={2.2} strokeLinecap="round" />
    </Flat>
  );
}
