// Текст игры пишется обычным дефисом «-», а не знаком минус «−» (U+2212): шрифт и вёрстка одинаково читают оба,
// но в тексте для игрока держим один знак. Единственное исключение - ChoiceModal: он узнаёт старые сохранённые
// тексты с «−» и красит их, поэтому символ нужен в его коде.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const MINUS = '−';
const SRC_DIR = join(__dirname, '..');
const ALLOWED = new Set(['ui/ChoiceModal.tsx']);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx|css)$/.test(name) && !name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

describe('текст без знака минус U+2212', () => {
  it('в src нет «−» вне ChoiceModal.tsx: везде обычный дефис', () => {
    const offenders = sourceFiles(SRC_DIR)
      .map((p) => relative(SRC_DIR, p).split(sep).join('/'))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => readFileSync(join(SRC_DIR, rel), 'utf8').includes(MINUS));
    expect(offenders, `файлы с «−» (U+2212): ${offenders.join(', ')}`).toEqual([]);
  });
});
