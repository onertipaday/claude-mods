import { expect, test } from 'claude-code/testing'

import { wordDiff } from './core'
import { NOTEBOOK_MAX, addToNotebook, hunks, pickReview } from './notebook'
import type { Entry } from './notebook'

test('hunks: nearby changes form one snippet with context', () => {
  expect(hunks(wordDiff('so I want that you fix it now please', 'so I want you to fix it now please'))).toEqual([
    { key: 'that you→you to', wrong: 'so I want that you fix it now', right: 'so I want you to fix it now' },
  ])
})

test('hunks: distant changes are separate; masked tokens are skipped', () => {
  const h = hunks(wordDiff('how I can run [#1] on the server and after wait the results', 'how can I run [#1] on the server and then wait for the results'))
  expect(h.map(x => x.key)).toEqual(['i can→can i', 'after wait→then wait for'])
  expect(hunks(wordDiff('use [#1] now', 'use [#2] now'))).toEqual([])
})

test('addToNotebook counts a repeated mistake and caps the size', () => {
  const h = { key: 'a→b', wrong: 'x a', right: 'x b' }
  const once = addToNotebook([], [h], 'article', 1)
  const twice = addToNotebook(once, [h], 'article', 2)
  expect(twice).toEqual([{ ...h, tag: 'article', n: 2, lastSeen: 2 }])

  const many = Array.from({ length: NOTEBOOK_MAX + 5 }, (_, i) => ({ key: `k${i}`, wrong: 'w', right: 'r' }))
  const book = many.reduce<Entry[]>((b, x, i) => addToNotebook(b, [x], 't', i), [])
  expect(book).toHaveLength(NOTEBOOK_MAX)
  expect(book.some(e => e.key === 'k0')).toBe(false)
})

test('pickReview favours frequent mistakes and returns at most k', () => {
  const book: Entry[] = [
    { key: 'a', wrong: 'a', right: 'A', tag: 't', n: 1, lastSeen: 0 },
    { key: 'b', wrong: 'b', right: 'B', tag: 't', n: 9, lastSeen: 0 },
  ]
  // Same random draw for both: the weight decides.
  expect(pickReview(book, 1, () => 0.5)[0]?.wrong).toBe('b')
  expect(pickReview(book, 5, Math.random)).toHaveLength(2)
})
