// eng-coach: after each English prompt you type, a Haiku side call proposes a
// corrected version, drawn as a word diff in the band above the prompt.
// Nothing is added to the main conversation; `/eng off` stops every call.
import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Fix } from '../types'
import {
  SYSTEM,
  asStats,
  formatStats,
  isoWeek,
  mask,
  maxTokensFor,
  nextStats,
  parseReply,
  unmask,
  watchList,
  weeklySummary,
  whySkip,
  wordDiff,
} from './core'
import type { Masked } from './core'
import { addToNotebook, asBook, hunks, pickReview } from './notebook'

type Api = Parameters<Hook<'prompt.submit'>>[0]

const MODEL = 'haiku'
const REVIEW_CARDS = 5
const USAGE = 'Usage: /eng [on|off|stats|review|quiz]'

const last = atom({ plugin: 'eng-coach', key: 'last' } as const, null, { shape: 'fix-2' })
const isOn = atom({ plugin: 'eng-coach', key: 'isOn' } as const, true)
const isQuiz = atom({ plugin: 'eng-coach', key: 'isQuiz' } as const, false)
const isRevealed = atom({ plugin: 'eng-coach', key: 'isRevealed' } as const, false)
const watch = atom({ plugin: 'eng-coach', key: 'watch' } as const, [])
const review = atom({ plugin: 'eng-coach', key: 'review' } as const, null, { shape: 'review-1' })

// Records one checked prompt (stats, notebook, reminders) and returns what the band draws.
const record = async ($: Api, m: Masked, replyText: string): Promise<Fix> => {
  const reply = parseReply(replyText, m.text)
  const now = await $.clock.now()
  const week = isoWeek(now)
  const before = asStats(await $.store.get('stats'))
  const summary = weeklySummary(before, week)
  const stats = nextStats(before, reply, week)
  await $.store.set('stats', stats)
  if (summary) $.ui.toast(`eng-coach ${summary}`)
  await update($, watch, () => watchList(stats))

  if (reply.isClean) {
    return { isClean: true, pieces: [], corrected: '', tip: '', tags: [], seen: 0, streak: stats.streak, best: stats.best }
  }
  const pieces = wordDiff(m.text, reply.corrected)
  const tag = reply.tags[0] ?? 'other'
  const book = addToNotebook(asBook(await $.store.get('notebook')), hunks(pieces), tag, now)
  await $.store.set('notebook', book)
  return {
    isClean: false,
    pieces,
    corrected: unmask(reply.corrected, m.slots),
    tip: reply.tip,
    tags: reply.tags,
    seen: stats.tags[tag] ?? 0,
    streak: 0,
    best: stats.best,
  }
}

async function check($: Api, m: Masked, isLatest: () => boolean): Promise<void> {
  const r = await $.model.complete({
    model: MODEL,
    system: SYSTEM,
    prompt: m.text,
    maxTokens: maxTokensFor(m.text),
    thinking: false,
    timeoutMs: 20_000,
  })
  if (!r.isAnswered) {
    if (r.reason !== 'aborted') $.ui.toast(`eng-coach: check failed (${r.reason})`)
    return
  }
  if (!isLatest()) return
  const fix = await record($, m, r.text)
  if (!isLatest()) return
  await update($, isRevealed, () => false)
  await update($, last, () => fix)
}

export const register: Register = on => {
  let seq = 0 // newest prompt wins; a reload resets it, harmlessly

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'eng',
      description: 'English coach: toggle, or on | off | stats | review | quiz',
      argumentHint: 'on|off|stats|review|quiz',
      immediate: true,
    })
    const storedOn = await $.store.get('isOn')
    const storedQuiz = await $.store.get('isQuiz')
    const stats = asStats(await $.store.get('stats'))
    await update($, isOn, () => storedOn !== false)
    await update($, isQuiz, () => storedQuiz === true)
    await update($, watch, () => watchList(stats))
    return next(e)
  })

  on('command.run', { command: 'eng' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const say = (text: string) => ({ text, isTextDisplayOnly: true as const })

    if (arg === 'stats') return say(formatStats(asStats(await $.store.get('stats')), await read($, isOn)))
    if (arg === 'review') {
      const cards = pickReview(asBook(await $.store.get('notebook')), REVIEW_CARDS, Math.random)
      if (cards.length === 0) return say('The mistake notebook is empty: corrections fill it.')
      await update($, review, () => ({ cards, i: 0, isRevealed: false }))
      return say(`Review: ${cards.length} past mistakes above the prompt. Fix each in your head, then reveal.`)
    }
    if (arg === 'quiz') {
      const want = !(await read($, isQuiz))
      await update($, isQuiz, () => want)
      await $.store.set('isQuiz', want)
      return say(
        want
          ? 'Quiz on: wrong words are marked, the fix stays hidden until you reveal it.'
          : 'Quiz off: fixes are shown directly.',
      )
    }
    if (arg !== '' && arg !== 'on' && arg !== 'off') return say(USAGE)

    const want = arg === '' ? !(await read($, isOn)) : arg === 'on'
    await update($, isOn, () => want)
    await $.store.set('isOn', want)
    if (!want) {
      await update($, last, () => null)
      await update($, review, () => null)
    }
    return say(
      want
        ? 'eng-coach on: each English prompt gets a Haiku check, shown above the prompt.'
        : 'eng-coach off: no model calls, nothing drawn. /eng to turn it back on.',
    )
  })

  on('prompt.submit', async ($, e, next) => {
    const entered = await next(e)
    const isTyped = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    if (e.command || e.isMeta || !isTyped || entered.drop !== undefined) return entered
    if (!(await read($, isOn))) return entered // off: zero tokens

    await update($, last, () => null)
    const m = mask(e.text)
    if (whySkip(m) !== null) return entered
    const id = ++seq
    // Detached, so the main turn never waits for the check.
    $.clock.after(0, () => void check($, m, () => id === seq))
    return entered
  }).catch(($, e, next) => next(e)) // a failure here never holds up the prompt

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, isOn))) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const rev = await read($, review)
    const fix = await read($, last)
    const toWatch = await read($, watch)

    // 1. A review drill, while one runs.
    const card = rev?.cards[rev.i]
    if (rev && card) {
      const isLast = rev.i + 1 >= rev.cards.length
      return (
        <Box flexDirection="column">
          <Text>
            <Text dimColor>
              review {rev.i + 1}/{rev.cards.length} · fix this:{' '}
            </Text>
            {card.wrong}
          </Text>
          {rev.isRevealed ? (
            <Text>
              <Text color="success">→ {card.right}</Text>
              <Text dimColor>
                {' '}
                ({card.tag}, made {card.n}×)
              </Text>
            </Text>
          ) : (
            <Text dimColor>…</Text>
          )}
          <Box>
            <Button
              key="reveal"
              label="reveal"
              onPress={() => update($, review, r => (r ? { ...r, isRevealed: true } : r))}
            />
            <Text> </Text>
            <Button
              key="next"
              label={isLast ? 'done' : 'next'}
              onPress={() =>
                update($, review, r => (r && r.i + 1 < r.cards.length ? { ...r, i: r.i + 1, isRevealed: false } : null))
              }
            />
          </Box>
        </Box>
      )
    }

    // 2. No correction to show: the reminder, after a clean prompt with the streak.
    if (fix === null || fix.isClean) {
      const clean = fix?.isClean ? `✓ clean English · streak ${fix.streak} (best ${fix.best})` : ''
      const reminder = toWatch.length ? `watch: ${toWatch.join(' · ')}` : ''
      const line = [clean, reminder].filter(Boolean).join(' · ')
      return line ? <Text dimColor>{line}</Text> : next(e)
    }

    // 3. A correction: the diff, or in quiz mode the marked words until revealed.
    const isHidden = (await read($, isQuiz)) && !(await read($, isRevealed))
    const words = fix.pieces.flatMap((p, k) => {
      if (p.kind === 'same') return [p.text, ' ']
      if (isHidden) {
        if (p.kind === 'del') return [<Text color="warning" underline>{p.text}</Text>, ' ']
        return fix.pieces[k - 1]?.kind === 'del' ? [] : [<Text color="warning">‸</Text>, ' ']
      }
      return [
        <Text color={p.kind === 'del' ? 'error' : 'success'} strikethrough={p.kind === 'del'} bold={p.kind === 'add'}>
          {p.text}
        </Text>,
        ' ',
      ]
    })
    const tag = fix.tags[0]
    const seen = tag && fix.seen > 1 ? ` (${tag} ×${fix.seen})` : ''
    const hint = isHidden ? 'quiz: fix the marked words in your head  ' : fix.tip ? `tip: ${fix.tip}${seen}  ` : ''

    return (
      <Box flexDirection="column">
        <Text>✎ {words}</Text>
        <Box>
          <Text dimColor>{hint}</Text>
          {isHidden ? (
            <Button key="reveal" label="reveal" onPress={() => update($, isRevealed, () => true)} />
          ) : (
            <Button
              key="copy"
              label="copy"
              onPress={async () => {
                const r = await $.ui.copy({ text: fix.corrected, surface: e.surface })
                $.ui.toast(r.isCopied ? 'Corrected prompt copied' : `Copy failed (${r.reason})`)
              }}
            />
          )}
          <Text> </Text>
          <Button key="hide" label="hide" onPress={() => update($, last, () => null)} />
        </Box>
      </Box>
    )
  })
}
