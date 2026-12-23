// Rules. Nobody sees grams until the scale is read.
import { SHAPES } from './cups.js';
export const R = { jug: 500, near: 30, most: 700 };
const NAMES = { mountain: '山形杯', classic: '美樂杯', octagon: '八角杯', egg: '雙層杯', tall: '雙層高杯', mug: '琉璃馬克杯', diamond: '鑽底杯', mixer: '雕花大杯' };
export const CUPS = SHAPES.map(s => ({ id: s.id, cc: s.cc, name: NAMES[s.id] })).sort((a, b) => a.cc - b.cc);

export const NAME = ['路人甲', '路人乙', '路人丙', '路人丁'];
// game: 'bluff' (claim, then catch) or 'honest' (one player pours, everybody guesses). In both, whoever pours first picks the glass.
export const GUEST = ['張三', '李四', '王五', '趙六'];       // online, for whoever leaves the name empty
export const tidy = s => [...String(s ?? '').trim()].slice(0, 6).join('');
// points to show: a result that is still being weighed stays secret
export const points = G => G.score.map((s, p) => s - (G.pending ? G.pending.won ? +G.pending.won.includes(p) : G.pending.delta[p] : 0));
export const newGame = (mode, n, pick = 'mountain', game = 'bluff') => ({ v: 8, mode, game, n, names: NAME.slice(0, n), pick, score: Array(n).fill(0), round: 0, starter: 0, cupId: CUPS.some(c => c.id === pick) ? pick : 'mountain' });
export function newRound(G) {
  G.round++; G.moves = []; G.level = 0; G.now = 0; G.end = null; G.pending = null; G.join = null; G.guess = null; G.phase = 'pick';
  G.jug = Array(G.n).fill(R.jug);
  G.turn = G.game === 'honest' ? (G.round - 1) % G.n : G.starter;
  return setCup(G, G.cupId);
}
function setCup(G, id) { G.cupId = id; G.cup = CUPS.find(c => c.id === id).cc; return G; }
export const lastClaim = G => G.moves.length ? G.moves[G.moves.length - 1].c : 0;
export const canCatch = G => G.moves.length > 0 && G.now === 0;
export const honest = (level, c) => Math.abs(Math.round(level) - c) <= R.near;
export function pour(G, g) {
  g = Math.min(g, G.jug[G.turn]);
  if (G.game === 'honest') g = Math.max(0, Math.min(g, G.cup * .95 - G.level)); // nobody is caught out by a spill here
  G.now += g; G.jug[G.turn] -= g; G.level += g;
  if (G.level > G.cup) finish(G, 'spill', G.turn, G.names.map((_, p) => p).filter(p => p !== G.turn));
  return g;
}
export function claim(G, c) { G.moves.push({ p: G.turn, g: G.now, c }); G.now = 0; G.turn = (G.turn + 1) % G.n; }

// who still has to answer: join a catch, guess, or simply play
export function waiting(G) {
  const all = G.names.map((_, p) => p);
  if (G.join) return all.filter(p => p !== G.moves[G.moves.length - 1].p && !(p in G.join));
  if (G.phase === 'guess') return all.filter(p => G.guess[p] == null);
  return [G.turn];
}
// one player's decision; false if it is not theirs to make now
export function act(G, a, v, p) {
  if (G.end || G.pending || !waiting(G).includes(p)) return false;
  if (a === 'catch' && G.game === 'bluff' && !G.join && canCatch(G)) G.join = { [p]: true };
  else if (a === 'join' && G.join) G.join[p] = !!v;
  else if (a === 'cup' && G.phase === 'pick' && (v === 'mystery' || CUPS.some(c => c.id === v))) {
    const others = CUPS.filter(c => c.id !== G.cupId); G.pick = v; setCup(G, v === 'mystery' ? others[Math.random() * others.length | 0].id : v);
    G.phase = G.game === 'honest' ? 'pour' : null;
  }
  else if (a === 'poured' && G.phase === 'pour' && v > 0) { G.level = Math.min(+v, G.cup); G.phase = 'guess'; G.guess = Array(G.n).fill(null); }
  else if (a === 'guess' && G.phase === 'guess' && v > 0) G.guess[p] = Math.round(Math.min(v, R.most));
  else return false;
  return true;
}
export const ready = G => !G.end && !G.pending && !!(G.join || G.phase === 'guess') && !waiting(G).length;
export function weigh(G) {
  if (G.phase === 'guess') {
    const off = G.guess.map(c => Math.abs(Math.round(G.level) - c)), best = Math.min(...off), won = off.flatMap((d, p) => d === best ? [p] : []);
    won.forEach(p => G.score[p]++); G.end = { why: 'guess', off, won, claim: G.guess[won[0]], level: G.level }; return;
  }
  const m = G.moves[G.moves.length - 1], team = Object.keys(G.join || {}).map(Number).filter(p => G.join[p]);
  finish(G, 'catch', honest(G.level, m.c) ? G.turn : m.p, team);
}
// the one player settles with every other player involved, one point each
function finish(G, why, loser, team) {
  const one = why === 'spill' ? loser : G.moves[G.moves.length - 1].p, win = why === 'catch' && loser !== one || G.n === 1, delta = Array(G.n).fill(0);
  if (G.n > 1) for (const p of team) { delta[p] += win ? -1 : 1; delta[one] += win ? 1 : -1; }
  delta.forEach((d, p) => G.score[p] += d);
  G.end = { why, loser, one, team, win, delta, claim: lastClaim(G), level: G.level };
  G.starter = loser;
}
