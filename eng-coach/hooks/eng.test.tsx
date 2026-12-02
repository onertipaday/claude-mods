import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { EMPTY_STATS, SYSTEM, formatStats, isoWeek, mask, nextStats, parseReply, unmask, watchList, weeklySummary, whySkip, wordDiff } from './core'

test('mask hides code, URLs and paths, and unmask restores them', () => {
  const m = mask('please run `ls -la` on /mnt/nfs3/x and see https://a.b/c and/or more')
  expect(m.text).toBe('please run [#1] on [#2] and see [#3] and/or more')
  expect(unmask(m.text, m.slots)).toBe('please run `ls -la` on /mnt/nfs3/x and see https://a.b/c and/or more')
})

test('whySkip: short, Italian and long prompts are skipped', () => {
  expect(whySkip(mask('go'))).toBe('short')
  expect(whySkip(mask('puoi fare una mail per il collega che non risponde'))).toBe('not-english')
  expect(whySkip(mask('the '.repeat(400)))).toBe('long')
  expect(whySkip(mask('can you make a mod that correct my english'))).toBe(null)
})

test('parseReply reads OK, a correction, and an echo of the original', () => {
  expect(parseReply('OK', 'x y').isClean).toBe(true)
  expect(parseReply('the same text.', 'The same text').isClean).toBe(true)
  const r = parseReply('Can you create a mod?\nTIP: "create", not "creating"\nTAGS: tense, bogus', 'Can you creating a mod')
  expect(r).toEqual({ isClean: false, corrected: 'Can you create a mod?', tip: '"create", not "creating"', tags: ['tense'] })
})

test('wordDiff marks deleted and added words', () => {
  expect(wordDiff('I want that you fix it', 'I want you to fix it')).toEqual([
    { kind: 'same', text: 'I want' },
    { kind: 'del', text: 'that' },
    { kind: 'same', text: 'you' },
    { kind: 'add', text: 'to' },
    { kind: 'same', text: 'fix it' },
  ])
})

test('nextStats tracks streak, best and slip tags, overall and per week', () => {
  const a = nextStats(EMPTY_STATS, { isClean: true }, '2026-W48')
  const b = nextStats(a, { isClean: true }, '2026-W49')
  const c = nextStats(b, { isClean: false, corrected: 'x', tip: '', tags: ['article', 'article'] }, '2026-W49')
  expect(b.streak).toBe(2)
  expect(c).toEqual({
    checked: 3,
    clean: 2,
    streak: 0,
    best: 2,
    tags: { article: 2 },
    weeks: {
      '2026-W48': { checked: 1, clean: 1, tags: {} },
      '2026-W49': { checked: 2, clean: 1, tags: { article: 2 } },
    },
  })
})

test('a capitalisation-only fix of a proper noun is a correction', () => {
  // Bug: "english" -> "English" was counted as clean, and the model was told to ignore capitals.
  expect(parseReply('How long until my English improves?', 'how long until my english improves').isClean).toBe(false)
  expect(parseReply('Can you fix it', 'can you fix it').isClean).toBe(true)
  expect(SYSTEM).not.toMatch(/Ignore capitalisation,/)
  expect(SYSTEM).toMatch(/English, Italian/)
})

test('isoWeek follows ISO 8601, including a 53-week year', () => {
  expect(isoWeek(Date.UTC(2026, 11, 2))).toBe('2026-W49')
  expect(isoWeek(Date.UTC(2027, 0, 1))).toBe('2026-W53')
  expect(isoWeek(Date.UTC(2027, 0, 4))).toBe('2027-W01')
  expect(isoWeek(Date.UTC(2025, 11, 29))).toBe('2026-W01')
})

test('only the last 12 weeks are kept', () => {
  const s = Array.from({ length: 14 }, (_, i) => `2026-W${String(i + 1).padStart(2, '0')}`)
    .reduce((acc, w) => nextStats(acc, { isClean: true }, w), EMPTY_STATS)
  expect(Object.keys(s.weeks)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-W${String(i + 3).padStart(2, '0')}`))
})

test('formatStats prints the weekly trend with top slips', () => {
  const s = [
    ['2026-W48', false], ['2026-W48', true], ['2026-W49', true], ['2026-W49', true],
  ].reduce(
    (acc, [w, ok]) => nextStats(acc, ok ? { isClean: true } : { isClean: false, corrected: 'x', tip: '', tags: ['preposition'] }, w as string),
    EMPTY_STATS,
  )
  const out = formatStats(s, true)
  expect(out).toContain('Weekly clean rate:')
  expect(out).toMatch(/2026-W48 .* 50% +2 prompts · preposition 1/)
  expect(out).toMatch(/2026-W49 .* 100% +2 prompts$/m)
})

const BAND = {
  plugin: 'eng-coach',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 80 },
} as const

test('a correction is drawn as a diff in the band; /eng off clears it', async ($, on) => {
  on('command.register', () => ({ value: { command: 'eng' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const clock = mock.clock(on)
  mock.store(on)
  on('model.complete', () => ({
    value: {
      isAnswered: true,
      text: 'Can you create a mod that corrects my English?\nTIP: third person takes -s\nTAGS: agreement',
      usage: { input_tokens: 90, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'can you create a mod that correct my english', origin: { kind: 'composer' }, wait: false })
  await clock.advance(1)

  const ui = await $.ui.mount(BAND as never)
  expect((await ui.find({ type: 'Text', text: /corrects/ }))?.text).toContain('corrects')
  expect((await ui.find({ type: 'Text', text: /tip:/ }))?.text).toContain('third person')
  await ui.unmount()

  const off = await $.command.run({ command: 'eng', args: 'off' } as never)
  expect(off.text).toContain('off')
  const ui2 = await $.ui.mount(BAND as never)
  expect(await ui2.find({ type: 'Text', text: /corrects/ })).toBe(undefined)
  await ui2.unmount()
})

test('off: no model call at all; Italian and slash commands are never sent', async ($, on) => {
  let calls = 0
  on('command.register', () => ({ value: { command: 'eng' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const clock = mock.clock(on)
  mock.store(on, { isOn: false })
  on('model.complete', () => {
    calls += 1
    return { value: { isAnswered: true, text: 'OK', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'can you create a mod that correct my english', origin: { kind: 'composer' }, wait: false })
  await clock.advance(1)
  expect(calls).toBe(0)

  await $.command.run({ command: 'eng', args: 'on' } as never)
  await $.prompt.submit({ text: 'puoi scrivere una mail per il collega che non risponde', origin: { kind: 'composer' }, wait: false })
  await clock.advance(1)
  expect(calls).toBe(0)

  await $.prompt.submit({ text: 'can you create a mod that correct my english', origin: { kind: 'composer' }, wait: false })
  await clock.advance(1)
  expect(calls).toBe(1)
})

const slip = (tag: string) => ({ isClean: false as const, corrected: 'x', tip: '', tags: [tag] })

test('watchList: top two recent slips seen at least twice', () => {
  const s = [slip('article'), slip('article'), slip('article'), slip('preposition'), slip('preposition'), slip('tense')]
    .reduce((acc, r) => nextStats(acc, r, '2026-W49'), EMPTY_STATS)
  expect(watchList(s)).toEqual(['article', 'preposition'])
  expect(watchList(nextStats(EMPTY_STATS, slip('tense'), '2026-W49'))).toEqual([])
})

test('weeklySummary: only at the first check of a new week', () => {
  const s = [['2026-W48', true], ['2026-W48', false], ['2026-W49', true]]
    .reduce((acc, [w, ok]) => nextStats(acc, ok ? { isClean: true } : slip('article'), w as string), EMPTY_STATS)
  expect(weeklySummary(s, '2026-W49')).toBe(null)
  expect(weeklySummary(s, '2026-W50')).toBe('2026-W49: 100% clean over 1 prompts (week before: 50%)')
  expect(weeklySummary(EMPTY_STATS, '2026-W50')).toBe(null)
})

const MODEL_FIX = {
  value: {
    isAnswered: true as const,
    text: 'Can you create a mod that corrects my English?\nTIP: third person takes -s\nTAGS: 3rd-person-s, capitalisation',
    usage: { input_tokens: 90, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  },
}

const engine = (on: On, store: Record<string, unknown> = {}) => {
  on('command.register', () => ({ value: { command: 'eng' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('model.complete', () => MODEL_FIX)
  mock.store(on, store)
  return mock.clock(on, { now: Date.UTC(2026, 11, 2) })
}

const typed = { text: 'can you create a mod that correct my english', origin: { kind: 'composer' }, wait: false } as const

test('quiz mode hides the fix until reveal; the notebook fills', async ($, on) => {
  const clock = engine(on, { isQuiz: true })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit(typed)
  await clock.advance(1)

  const ui = await $.ui.mount(BAND as never)
  expect(await ui.find({ type: 'Text', text: /quiz:/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^corrects$/ })).toBe(undefined)
  await ui.press({ key: 'reveal' })
  expect((await ui.find({ type: 'Text', text: /^corrects$/ }))?.text).toBe('corrects')
  await ui.unmount()
})

test('/eng review drills notebook cards with reveal and next', async ($, on) => {
  const notebook = [
    { key: 'a', wrong: 'how I can run', right: 'how can I run', tag: 'question-order', n: 3, lastSeen: 0 },
    { key: 'b', wrong: 'is possible to', right: 'it is possible to', tag: 'missing-subject', n: 1, lastSeen: 0 },
  ]
  engine(on, { notebook })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'eng', args: 'review' } as never)
  expect(r.text).toContain('2 past mistakes')

  const ui = await $.ui.mount(BAND as never)
  expect(await ui.find({ type: 'Text', text: /review 1\/2/ })).toBeDefined()
  await ui.press({ key: 'reveal' })
  expect(await ui.find({ type: 'Text', text: /^→ / })).toBeDefined()
  await ui.press({ key: 'next' })
  expect(await ui.find({ type: 'Text', text: /review 2\/2/ })).toBeDefined()
  await ui.press({ key: 'next' })
  expect(await ui.find({ type: 'Text', text: /review/ })).toBe(undefined)
  await ui.unmount()
})

test('the reminder line shows recurring slips when no fix is up', async ($, on) => {
  const s = [slip('article'), slip('article'), slip('preposition'), slip('preposition')]
    .reduce((acc, x) => nextStats(acc, x, '2026-W49'), EMPTY_STATS)
  engine(on, { stats: s })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount(BAND as never)
  expect((await ui.find({ type: 'Text', text: /watch:/ }))?.text).toBe('watch: article · preposition')
  await ui.unmount()
})
