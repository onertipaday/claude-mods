// Mistake notebook: wrong -> right snippets taken from corrections, kept across
// sessions and drawn back for `/eng review`. Pure: no `$`, no I/O.
import type { Card, Piece } from '../types'

export type Entry = Card & { key: string; lastSeen: number }
export type Hunk = { key: string; wrong: string; right: string }

export const NOTEBOOK_MAX = 100
const CONTEXT = 3 // words kept on each side of a change
const GAP = 2 // changes split by at most this many unchanged words form one snippet

const words = (p: Piece | undefined) => (p ? p.text.split(' ') : [])
const join = (parts: readonly string[]) => parts.filter(Boolean).join(' ')

// The pieces of one snippet: a run of changes, small unchanged gaps included.
const groupEnd = (pieces: readonly Piece[], start: number): number => {
  let end = start
  while (end < pieces.length) {
    const p = pieces[end]
    const nextIsChange = pieces[end + 1] !== undefined && pieces[end + 1]?.kind !== 'same'
    if (p?.kind !== 'same' || (words(p).length <= GAP && nextIsChange)) end++
    else break
  }
  return end
}

export const hunks = (pieces: readonly Piece[]): Hunk[] => {
  const out: Hunk[] = []
  let k = 0
  while (k < pieces.length) {
    if (pieces[k]?.kind === 'same') {
      k++
      continue
    }
    const end = groupEnd(pieces, k)
    const group = pieces.slice(k, end)
    const wrongCore = join(group.filter(p => p.kind !== 'add').map(p => p.text))
    const rightCore = join(group.filter(p => p.kind !== 'del').map(p => p.text))
    const before = words(pieces[k - 1]).slice(-CONTEXT).join(' ')
    const after = words(pieces[end]).slice(0, CONTEXT).join(' ')
    if (!/\[#\d+\]/.test(wrongCore + rightCore)) {
      out.push({
        key: `${wrongCore.toLowerCase()}→${rightCore.toLowerCase()}`,
        wrong: join([before, wrongCore, after]),
        right: join([before, rightCore, after]),
      })
    }
    k = end
  }
  return out
}

export const asBook = (v: unknown): Entry[] =>
  Array.isArray(v) ? v.filter((x): x is Entry => typeof x?.key === 'string' && typeof x?.n === 'number') : []

export const addToNotebook = (book: readonly Entry[], found: readonly Hunk[], tag: string, now: number): Entry[] => {
  const merged = found.reduce<Entry[]>((acc, h) => {
    const old = acc.find(e => e.key === h.key)
    return old
      ? acc.map(e => (e === old ? { ...e, ...h, tag, n: e.n + 1, lastSeen: now } : e))
      : [...acc, { ...h, tag, n: 1, lastSeen: now }]
  }, [...book])
  return merged.length <= NOTEBOOK_MAX
    ? merged
    : [...merged].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, NOTEBOOK_MAX)
}

// Weighted sampling without replacement (Efraimidis-Spirakis): a mistake made
// n times is n times as likely to come up. `rand` is passed in to keep this pure.
export const pickReview = (book: readonly Entry[], k: number, rand: () => number): Card[] =>
  book
    .map(e => ({ e, score: rand() ** (1 / Math.max(1, e.n)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ e }) => ({ wrong: e.wrong, right: e.right, tag: e.tag, n: e.n }))
