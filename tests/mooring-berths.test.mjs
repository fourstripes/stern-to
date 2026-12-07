import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function placeYacht(h, { level, x, y, heading, stage = 0 }) {
  h.run(`
    setShip('super');
    pick(${level});
    state = 'play';
    S.stage = ${stage};
    if (stops) setStop(S.stage);
    S.x = slip.x + ${x};
    S.y = slip.y + ${y};
    S.psi = slip.h + ${heading};
    for (const line of lines) {
      line.fx = S.x + line.a * Math.cos(S.psi) - line.b * Math.sin(S.psi);
      line.fy = S.y + line.a * Math.sin(S.psi) + line.b * Math.cos(S.psi);
    }
  `);
  h.click('linesT');
}

function castLine(h, index) {
  h.click(`#lnBody .ln[data-i="${index}"]`);
  return h.read(`(() => {
    const line = lines[${index}];
    if (!line.bol) return { state: line.state };
    const from = [line.fx, line.fy], to = [line.bol.x, line.bol.y];
    const dock = obstacles.find(o => o.kind === 'pier' && inside(to, o.p));
    const obstructions = obstacles.filter(o => o !== dock && !segmentClear(from, to, [o.p]));
    return { state: line.state, pierX: dock?.cx, obstructions: obstructions.map(o => o.kind) };
  })()`);
}

test('a stern line at the Inner Basin entrance uses the near finger without crossing a neighbour', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 2, x: 1, y: 36, heading: .35 });
  assert.deepEqual(castLine(h, 3), { state: 'throw', pierX: 126, obstructions: [] });
});

test('a spring across the Owner berth entrance lands on the first finger in its path', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 3, x: 1, y: -16, heading: Math.PI / 2, stage: 2 });
  assert.deepEqual(castLine(h, 4), { state: 'throw', pierX: 8, obstructions: [] });
});

test('two bow lines stay in the Owner berth even if a farther finger is visible past the pier tips', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 3, x: 0, y: 0, heading: Math.PI / 15, stage: 2 });
  assert.deepEqual(castLine(h, 0), { state: 'throw', pierX: -8, obstructions: [] });
  assert.deepEqual(castLine(h, 1), { state: 'throw', pierX: 8, obstructions: [] });
});
