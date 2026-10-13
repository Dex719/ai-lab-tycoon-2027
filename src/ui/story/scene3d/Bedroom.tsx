// Режим «История», глава 1: 3D-сцена спальни - фон рабочего стола. Только простая геометрия из кода
// (коробки, цилиндры), одна приглушённая палитра, тёплый свет настольной лампы. Внешних моделей нет.
// Купленные карты видны: сначала в корпусе за стеклом, потом на открытом стенде, потом в маленькой стойке.
// Вентиляторы крутятся от нагрузки, полоска подсветки мигает, когда карты считают. Выбило автомат - свет гаснет.

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RigStage } from '../../../data/story/hardware';

export interface RoomCard {
  id: string;
  on: boolean;
  server: boolean;
  fans: number;
  shroud: string;
}

export interface RoomView {
  stage: RigStage;
  cards: RoomCard[];
  busy: boolean;
  tripped: boolean;
  eco: boolean;
  fan: boolean;
  warn: boolean;
  extension: boolean;
}

// ---------- Палитра (приглушённая, ночная, тёплый акцент лампы) ----------
const C = {
  wall: '#4b5560',
  wallBack: '#46505a',
  floor: '#5a4838',
  skirting: '#3a332d',
  desk: '#7a5b40',
  deskDark: '#5e4531',
  metal: '#3a3d43',
  metalLight: '#8d939b',
  bedFrame: '#5f4f40',
  blanket: '#4f6664',
  sheet: '#b9b2a6',
  pillow: '#cfc8ba',
  rug: '#6b4a42',
  caseBody: '#24262a',
  shelf: '#6b5440',
  books: ['#7d5a4f', '#4f6070', '#8a7a55', '#5a6b4f', '#6e5470'],
  lampShade: '#c7a777',
  led: '#86c35e',
  ledServer: '#d9a441',
  night: '#1d2633',
  building: '#262b33',
  litWindow: '#e8c27a',
};

const LAMP_COLOR = '#ffc78a';
/** Сила лампы: подобрана по снимкам, чтобы стол и карты читались, а углы комнаты оставались ночными. */
const LAMP_POWER = 10;

// Общие геометрии лопастей и колец вентилятора: одни на все карты.
/** Семь лопастей одной геометрией: один вызов отрисовки на вентилятор вместо семи. */
const bladesGeo = mergeGeometries(
  [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i / 7) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.034, 0.011, 0.003);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.35, 0, a)));
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0));
    return g;
  }),
)!;
const ringGeo = new THREE.CylinderGeometry(0.047, 0.047, 0.006, 20, 1, true);
const hubGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12);
const darkMat = new THREE.MeshLambertMaterial({ color: '#15171a' });
// Лопасти и кожухи чуть светятся сами: без лишних источников света карты читаются в тёмной стойке.
const bladeMat = new THREE.MeshLambertMaterial({ color: '#4a4f57', emissive: '#22262c' });
const hubMat = new THREE.MeshLambertMaterial({ color: '#55595f' });

/** Карта: длина 0,28 м, высота 0,115 м, толщина 0,05 м; лицом (вентиляторами) к +z. */
const CARD_L = 0.28;
const CARD_H = 0.115;
const CARD_T = 0.05;

/** Общее состояние анимации на кадр: скорость вентиляторов и режим подсветки (пишет Animator). */
const animState = { fanSpeed: 0, ledMode: 'idle' as 'off' | 'idle' | 'busy', t: 0 };

function Fan({ x, on }: { x: number; on: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current && on) ref.current.rotation.z += dt * animState.fanSpeed;
  });
  return (
    <group position={[x, 0, CARD_T / 2 + 0.002]}>
      <mesh geometry={ringGeo} material={darkMat} rotation={[Math.PI / 2, 0, 0]} />
      <group ref={ref}>
        <mesh geometry={bladesGeo} material={bladeMat} />
        <mesh geometry={hubGeo} material={hubMat} rotation={[Math.PI / 2, 0, 0]} />
      </group>
    </group>
  );
}

function GpuCard({ card, position, index }: { card: RoomCard; position: [number, number, number]; index: number }) {
  const ledMat = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#202020', emissive: card.server ? C.ledServer : C.led, emissiveIntensity: 0.5 }),
    [card.server],
  );
  useEffect(() => () => ledMat.dispose(), [ledMat]);
  useFrame(() => {
    const mode = card.on ? animState.ledMode : 'off';
    ledMat.emissiveIntensity = mode === 'off' ? 0 : mode === 'idle' ? 0.35 : 0.55 + 0.45 * Math.max(0, Math.sin(animState.t * 5 + index * 1.3));
  });
  const fanXs = card.fans === 1 ? [CARD_L * 0.3] : card.fans === 3 ? [-0.09, 0, 0.09] : card.fans === 2 ? [-0.065, 0.065] : [];
  return (
    <group position={position}>
      {/* Кожух */}
      <mesh>
        <boxGeometry args={[CARD_L, CARD_H, CARD_T]} />
        <meshLambertMaterial color={card.shroud} emissive={card.shroud} emissiveIntensity={0.45} />
      </mesh>
      {/* Плата сзади */}
      <mesh position={[0, -0.004, -CARD_T / 2 - 0.004]}>
        <boxGeometry args={[CARD_L - 0.01, CARD_H - 0.01, 0.006]} />
        <meshLambertMaterial color="#2b4a35" />
      </mesh>
      {/* Планка крепления */}
      <mesh position={[-CARD_L / 2 - 0.004, 0, 0]}>
        <boxGeometry args={[0.006, CARD_H + 0.02, CARD_T]} />
        <meshLambertMaterial color={C.metalLight} />
      </mesh>
      {card.server &&
        [-0.1, -0.06, -0.02, 0.02, 0.06, 0.1].map((x) => (
          <mesh key={x} position={[x, 0, CARD_T / 2 + 0.002]}>
            <boxGeometry args={[0.012, CARD_H * 0.8, 0.004]} />
            <meshLambertMaterial color="#6f757d" />
          </mesh>
        ))}
      {fanXs.map((x, i) => (
        <Fan key={i} x={x} on={card.on} />
      ))}
      {/* Полоска подсветки по верхнему краю */}
      <mesh position={[card.server ? CARD_L * 0.36 : 0, CARD_H / 2 + 0.003, CARD_T / 2 - 0.006]} material={ledMat}>
        <boxGeometry args={[card.server ? 0.02 : CARD_L * 0.62, 0.006, 0.008]} />
      </mesh>
    </group>
  );
}

/** Места под карты в зависимости от подставки. */
function slotsFor(stage: RigStage): [number, number, number][] {
  if (stage === 'case') return [
    [0.4, 1.09, -1.5],
    [0.4, 0.93, -1.5],
  ];
  // Сверху вниз: первые карты на уровне глаз, их видно лучше.
  if (stage === 'bench') return [
    [0.98, 0.46, -1.42],
    [1.32, 0.46, -1.42],
    [0.98, 0.24, -1.42],
    [1.32, 0.24, -1.42],
  ];
  return [
    [1.0, 0.72, -1.42],
    [1.34, 0.72, -1.42],
    [1.0, 0.46, -1.42],
    [1.34, 0.46, -1.42],
    [1.0, 0.2, -1.42],
    [1.34, 0.2, -1.42],
  ];
}

function Box({ size, position, color, rotation }: { size: [number, number, number]; position: [number, number, number]; color: string; rotation?: [number, number, number] }) {
  return (
    <mesh position={position} rotation={rotation}>
      <boxGeometry args={size} />
      <meshLambertMaterial color={color} />
    </mesh>
  );
}

function Room() {
  return (
    <group>
      {/* Пол, стены, плинтус */}
      <Box size={[7, 0.02, 6]} position={[0, -0.01, 0.6]} color={C.floor} />
      <Box size={[7, 2.7, 0.06]} position={[0, 1.35, -2.03]} color={C.wallBack} />
      <Box size={[0.06, 2.7, 6]} position={[-2.63, 1.35, 0.6]} color={C.wall} />
      <Box size={[7, 0.08, 0.02]} position={[0, 0.04, -1.99]} color={C.skirting} />
      {/* Ковёр */}
      <Box size={[1.8, 0.012, 1.3]} position={[-0.3, 0.006, -0.3]} color={C.rug} />
      {/* Окно: рама, ночное небо, дом напротив */}
      <group position={[-1.75, 1.45, -2.0]}>
        <Box size={[0.95, 1.05, 0.04]} position={[0, 0, 0.0]} color="#d8d2c6" />
        <mesh position={[0, 0, 0.025]}>
          <planeGeometry args={[0.85, 0.95]} />
          <meshBasicMaterial color={C.night} />
        </mesh>
        <Box size={[0.03, 0.95, 0.03]} position={[0, 0, 0.04]} color="#d8d2c6" />
        <Box size={[0.85, 0.03, 0.03]} position={[0, 0.12, 0.04]} color="#d8d2c6" />
        {/* Дом напротив: тёмный силуэт и несколько горящих окон */}
        <mesh position={[0.05, -0.2, 0.03]}>
          <planeGeometry args={[0.6, 0.5]} />
          <meshBasicMaterial color={C.building} />
        </mesh>
        {[
          [-0.15, -0.05],
          [0.1, -0.15],
          [0.22, -0.05],
          [-0.05, -0.32],
          [0.2, -0.32],
        ].map(([x, y], i) => (
          <mesh key={i} position={[x, y, 0.032]}>
            <planeGeometry args={[0.05, 0.04]} />
            <meshBasicMaterial color={C.litWindow} />
          </mesh>
        ))}
        {/* Подоконник */}
        <Box size={[1.05, 0.04, 0.2]} position={[0, -0.54, 0.08]} color="#d8d2c6" />
      </group>
      {/* Кровать в углу */}
      <group position={[-2.0, 0, -0.4]}>
        <Box size={[1.0, 0.32, 2.0]} position={[0, 0.16, 0]} color={C.bedFrame} />
        <Box size={[0.94, 0.12, 1.92]} position={[0, 0.38, 0]} color={C.sheet} />
        <Box size={[0.98, 0.08, 1.3]} position={[0, 0.47, 0.32]} color={C.blanket} />
        <Box size={[0.6, 0.12, 0.34]} position={[0, 0.5, -0.72]} color={C.pillow} />
        <Box size={[1.0, 0.75, 0.06]} position={[0, 0.375, -1.0]} color={C.bedFrame} />
      </group>
      {/* Стол */}
      <group>
        <Box size={[2.0, 0.04, 0.72]} position={[-0.3, 0.75, -1.6]} color={C.desk} />
        <Box size={[2.0, 0.06, 0.02]} position={[-0.3, 0.72, -1.24]} color={C.deskDark} />
        {[
          [-1.26, -1.28],
          [0.66, -1.28],
          [-1.26, -1.92],
          [0.66, -1.92],
        ].map(([x, z], i) => (
          <Box key={i} size={[0.04, 0.73, 0.04]} position={[x, 0.365, z]} color={C.metal} />
        ))}
      </group>
      {/* Полка с книгами */}
      <group position={[-0.55, 1.62, -1.88]}>
        <Box size={[1.1, 0.03, 0.22]} position={[0, 0, 0]} color={C.shelf} />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
          const h = 0.16 + ((i * 37) % 7) * 0.012;
          return <Box key={i} size={[0.045, h, 0.16]} position={[-0.42 + i * 0.055, h / 2 + 0.015, 0]} color={C.books[i % C.books.length]} />;
        })}
        <Box size={[0.14, 0.12, 0.12]} position={[0.36, 0.075, 0]} color="#4a4f57" />
      </group>
      {/* Плакат: простые фигуры, без текста */}
      <group position={[0.15, 1.75, -1.995]}>
        <Box size={[0.5, 0.7, 0.01]} position={[0, 0, 0]} color="#b8ab92" />
        <Box size={[0.36, 0.06, 0.012]} position={[0, 0.22, 0]} color="#6b4a42" />
        <Box size={[0.24, 0.24, 0.012]} position={[0, -0.04, 0]} color="#4f6664" />
      </group>
      {/* Клавиатура, мышь, кружка */}
      <Box size={[0.44, 0.02, 0.15]} position={[-0.45, 0.78, -1.38]} color="#2a2c30" />
      <Box size={[0.06, 0.02, 0.1]} position={[-0.1, 0.78, -1.38]} color="#2a2c30" />
      <mesh position={[-1.0, 0.82, -1.5]}>
        <cylinderGeometry args={[0.04, 0.04, 0.1, 16]} />
        <meshLambertMaterial color="#a8553f" />
      </mesh>
      {/* Стул */}
      <group position={[-1.05, 0, -0.95]} rotation={[0, 0.8, 0]}>
        <Box size={[0.48, 0.06, 0.46]} position={[0, 0.48, 0]} color="#2e3035" />
        <Box size={[0.46, 0.55, 0.05]} position={[0, 0.8, 0.22]} color="#2e3035" />
        <mesh position={[0, 0.24, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.46, 8]} />
          <meshLambertMaterial color={C.metal} />
        </mesh>
        <Box size={[0.5, 0.03, 0.06]} position={[0, 0.03, 0]} color={C.metal} />
        <Box size={[0.06, 0.03, 0.5]} position={[0, 0.03, 0]} color={C.metal} />
      </group>
    </group>
  );
}

/** Монитор: экран с терминалом обучения (рисуется в canvas один раз на состояние). */
function Monitor({ busy, tripped }: { busy: boolean; tripped: boolean }) {
  const texture = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 160;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#10161c';
    g.fillRect(0, 0, 256, 160);
    g.font = '10px monospace';
    const lines = busy
      ? ['$ python train.py', 'epoch 3/12  loss 0.412', 'epoch 4/12  loss 0.371', 'epoch 5/12  loss 0.349', 'gpu util 98%  72C', 'eta 02:14:51']
      : ['$ nvidia-smi', 'no running processes', '', '$ _'];
    lines.forEach((l, i) => {
      g.fillStyle = i === 0 ? '#9fb3c8' : busy ? '#8fc76f' : '#7f8a94';
      g.fillText(l, 10, 20 + i * 16);
    });
    if (busy) {
      g.fillStyle = '#2c3a2a';
      g.fillRect(10, 130, 236, 8);
      g.fillStyle = '#8fc76f';
      g.fillRect(10, 130, 150, 8);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [busy]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={[-0.45, 0.77, -1.75]}>
      <Box size={[0.18, 0.015, 0.14]} position={[0, 0.008, 0]} color="#2a2c30" />
      <Box size={[0.04, 0.2, 0.03]} position={[0, 0.11, -0.02]} color="#2a2c30" />
      <Box size={[0.64, 0.4, 0.03]} position={[0, 0.38, 0]} color="#1b1d20" />
      <mesh position={[0, 0.385, 0.017]}>
        <planeGeometry args={[0.6, 0.36]} />
        {/* Разные ключи: иначе React переиспользует материал, и чёрный цвет погасшего экрана остаётся поверх картинки. */}
        {tripped ? <meshBasicMaterial key="off" color="#0b0d10" /> : <meshBasicMaterial key="on" map={texture} toneMapped={false} />}
      </mesh>
      {/* Свет всегда в сцене (число источников не меняется - шейдеры не пересобираются), при выбитом автомате - ноль. */}
      <pointLight position={[0, 0.38, 0.35]} color="#9db7d6" intensity={tripped ? 0 : 0.5} distance={1.6} decay={2} />
    </group>
  );
}

/** Настольная лампа: тёплый свет. Под нагрузкой на грани предела лампа чуть мерцает. */
function Lamp({ tripped, warn }: { tripped: boolean; warn: boolean }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (!light.current) return;
    const base = tripped ? 0 : LAMP_POWER;
    const t = clock.elapsedTime;
    const flicker = warn && !tripped ? (Math.sin(t * 23) * Math.sin(t * 1.3) > 0.9 ? 0.75 : 1) : 1;
    light.current.intensity = base * flicker;
  });
  return (
    <group position={[-0.02, 0.77, -1.8]}>
      <mesh position={[0, 0.015, 0]}>
        <cylinderGeometry args={[0.07, 0.08, 0.03, 16]} />
        <meshLambertMaterial color="#2f3236" />
      </mesh>
      <mesh position={[0.05, 0.2, 0.02]} rotation={[0, 0, -0.35]}>
        <cylinderGeometry args={[0.008, 0.008, 0.38, 6]} />
        <meshLambertMaterial color="#2f3236" />
      </mesh>
      <mesh position={[0.15, 0.36, 0.05]} rotation={[0.3, 0, 0.5]}>
        <coneGeometry args={[0.08, 0.12, 16, 1, true]} />
        <meshLambertMaterial color={C.lampShade} side={THREE.DoubleSide} emissive={LAMP_COLOR} emissiveIntensity={tripped ? 0 : 0.35} />
      </mesh>
      <pointLight ref={light} position={[0.17, 0.3, 0.12]} color={LAMP_COLOR} intensity={LAMP_POWER} distance={6} decay={1.5} />
    </group>
  );
}

/** Корпус ПК на столе: стекло спереди, внутри до двух карт. */
function PcCase() {
  return (
    <group position={[0.4, 0.77, -1.55]}>
      {/* Полый корпус: задняя стенка, бока, верх и низ; спереди стекло */}
      <mesh position={[0, 0.25, -0.13]}>
        <boxGeometry args={[0.46, 0.5, 0.02]} />
        <meshLambertMaterial color="#3a3d44" emissive="#2a3038" />
      </mesh>
      <Box size={[0.02, 0.5, 0.26]} position={[-0.22, 0.25, 0]} color={C.caseBody} />
      <Box size={[0.02, 0.5, 0.26]} position={[0.22, 0.25, 0]} color={C.caseBody} />
      <Box size={[0.46, 0.02, 0.26]} position={[0, 0.49, 0]} color={C.caseBody} />
      <Box size={[0.46, 0.02, 0.26]} position={[0, 0.01, 0]} color={C.caseBody} />
      {/* Материнская плата на задней стенке */}
      <Box size={[0.3, 0.3, 0.01]} position={[0.02, 0.3, -0.115]} color="#2c4535" />
      <mesh position={[0, 0.25, 0.122]}>
        <planeGeometry args={[0.44, 0.48]} />
        <meshLambertMaterial color="#9fb3c0" transparent opacity={0.12} depthWrite={false} />
      </mesh>
      {/* Слабая подсветка внутри корпуса: карты читаются за стеклом */}

      {/* Блок питания внизу */}
      <Box size={[0.42, 0.08, 0.2]} position={[0, 0.05, 0]} color="#1a1b1e" />
    </group>
  );
}

function Bench() {
  return (
    <group>
      {/* Рама из профиля */}
      {[
        [0.78, 0.3, -1.3],
        [1.52, 0.3, -1.3],
        [0.78, 0.3, -1.6],
        [1.52, 0.3, -1.6],
      ].map((p, i) => (
        <Box key={i} size={[0.025, 0.6, 0.025]} position={p as [number, number, number]} color={C.metalLight} />
      ))}
      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.6, -1.45]} color={C.metalLight} />

      <Box size={[0.76, 0.02, 0.32]} position={[1.15, 0.1, -1.45]} color={C.metalLight} />
      <Box size={[0.74, 0.012, 0.025]} position={[1.15, 0.35, -1.6]} color={C.metalLight} />
    </group>
  );
}

function Rack() {
  return (
    <group>
      <Box size={[0.04, 1.0, 0.5]} position={[0.77, 0.5, -1.62]} color="#3d4046" />
      <Box size={[0.04, 1.0, 0.5]} position={[1.57, 0.5, -1.62]} color="#3d4046" />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.98, -1.62]} color="#3d4046" />
      <Box size={[0.84, 0.04, 0.5]} position={[1.17, 0.02, -1.62]} color="#3d4046" />
      <mesh position={[1.17, 0.5, -1.86]}>
        <boxGeometry args={[0.8, 0.96, 0.02]} />
        <meshLambertMaterial color="#565a62" emissive="#2c3138" />
      </mesh>
      {[0.33, 0.59, 0.85].map((y) => (
        <Box key={y} size={[0.8, 0.012, 0.44]} position={[1.17, y, -1.62]} color="#6a6e76" />
      ))}

    </group>
  );
}

/** Напольный вентилятор: крутится, пока не выбило автомат. */
function FloorFan({ tripped }: { tripped: boolean }) {
  const blades = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (blades.current && !tripped) blades.current.rotation.z += dt * 14;
  });
  return (
    <group position={[1.75, 0, -0.55]} rotation={[0, -0.6, 0]}>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.16, 0.18, 0.04, 16]} />
        <meshLambertMaterial color="#d6d2ca" />
      </mesh>
      <mesh position={[0, 0.4, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.76, 8]} />
        <meshLambertMaterial color="#d6d2ca" />
      </mesh>
      <group position={[0, 0.82, 0.04]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.2, 0.008, 6, 28]} />
          <meshLambertMaterial color="#d6d2ca" />
        </mesh>
        <group ref={blades}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[0.4, 0, (i / 3) * Math.PI * 2]} position={[Math.cos((i / 3) * Math.PI * 2) * 0.08, Math.sin((i / 3) * Math.PI * 2) * 0.08, 0]}>
              <boxGeometry args={[0.15, 0.07, 0.006]} />
              <meshLambertMaterial color="#9fb6bf" />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

/** Удлинитель с кухни: провод по полу и колодка у стола. */
function Extension() {
  return (
    <group>
      <Box size={[0.24, 0.035, 0.07]} position={[0.55, 0.02, -1.15]} color="#e6e2da" />
      <Box size={[2.6, 0.012, 0.012]} position={[1.95, 0.006, -1.0]} rotation={[0, 0.12, 0]} color="#e6e2da" />
    </group>
  );
}

/** Анимация вентиляторов карт и подсветки: от нагрузки, экономного режима и автомата. */
function Animator({ view }: { view: RoomView }) {
  // Приоритет -1: состояние кадра обновляется раньше, чем его читают вентиляторы и подсветка.
  useFrame(({ clock }) => {
    animState.t = clock.elapsedTime;
    animState.fanSpeed = view.tripped ? 0 : view.busy ? (view.eco ? 13 : 20) : 3;
    animState.ledMode = view.tripped ? 'off' : view.busy ? 'busy' : 'idle';
  }, -1);
  return null;
}

/** Камера: смотрит на стол, едва заметно смещается за курсором. */
function CameraRig() {
  const { camera } = useThree();
  const target = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      target.current.x = e.clientX / window.innerWidth - 0.5;
      target.current.y = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);
  const look = useMemo(() => new THREE.Vector3(0.3, 0.78, -1.5), []);
  useFrame(() => {
    const px = 0.7 + target.current.x * 0.1;
    const py = 1.38 - target.current.y * 0.05;
    camera.position.x += (px - camera.position.x) * 0.04;
    camera.position.y += (py - camera.position.y) * 0.04;
    camera.lookAt(look);
  });
  return null;
}

function Lights({ tripped }: { tripped: boolean }) {
  return (
    <>
      <ambientLight color="#8d9bb0" intensity={tripped ? 0.3 : 0.95} />
      <hemisphereLight color="#5a6b85" groundColor="#2a2420" intensity={tripped ? 0.3 : 0.8} />
      {/* Лунный свет из окна */}
      <directionalLight position={[-2.5, 3, -4]} color="#9fb3d9" intensity={0.35} />
    </>
  );
}

const SceneContent = memo(function SceneContent({ view }: { view: RoomView }) {
  const slots = slotsFor(view.stage);
  return (
    <>
      <color attach="background" args={['#1b1f25']} />
      <Lights tripped={view.tripped} />
      <CameraRig />
      <Room />
      <Monitor busy={view.busy && !view.tripped} tripped={view.tripped} />
      <Lamp tripped={view.tripped} warn={view.warn} />
      <PcCase />
      {view.stage === 'bench' && <Bench />}
      {view.stage === 'rack' && <Rack />}
      {view.fan && <FloorFan tripped={view.tripped} />}
      {view.extension && <Extension />}
      {view.cards.slice(0, slots.length).map((c, i) => (
        <GpuCard key={c.id} card={c} position={slots[i]} index={i} />
      ))}
      <Animator view={view} />
    </>
  );
});

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

/** Сцена спальни во весь рабочий стол. Рисуется только пока вкладка видна. */
export default function Bedroom({ view }: { view: RoomView }) {
  const visible = usePageVisible();
  // Чёткость: на слабой встроенной видеокарте, если кадров меньше 50 в секунду, рисуем в разрешении 1:1.
  const [dpr, setDpr] = useState(() => Math.min(1.25, window.devicePixelRatio || 1));
  return (
    <Canvas
      className="story-canvas"
      frameloop={visible ? 'always' : 'never'}
      dpr={dpr}
      gl={{ antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false }}
      camera={{ position: [0.7, 1.38, 1.0], fov: 50, near: 0.05, far: 30 }}
    >
      <PerformanceMonitor bounds={() => [50, 70]} onDecline={() => setDpr(1)} onIncline={() => setDpr(Math.min(1.25, window.devicePixelRatio || 1))} />
      <SceneContent view={view} />
    </Canvas>
  );
}
