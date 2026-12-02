# eng-coach

An English coach for Claude Code. After you send an English prompt, a Haiku side call
checks it and the band above the prompt shows a word diff, red for removed words and
green for added ones, plus a one-line tip and a `copy` button for the corrected text.
A clean prompt adds to a streak instead.

- The main conversation never sees any of it: the main model's context and cost don't change.
- Cost when on: one Haiku call per checked prompt, a ~150-token system prompt plus your text.
  A clean prompt is answered `OK` (about 2 output tokens).
- Skipped without a call: slash commands, prompts under 4 words or over 1500 characters,
  Italian prompts, and prompts not typed by you.
- Code, URLs and paths are masked as `[#n]` before sending and put back on copy.

| Command | Effect |
| --- | --- |
| `/eng` | toggle on/off (remembered across sessions) |
| `/eng off` | no model calls, nothing drawn: zero tokens |
| `/eng stats` | clean rate overall and per ISO week (last 8 shown, 12 kept), streak, top slips per week and all time |
| `/eng review` | drill 5 past mistakes from your notebook (frequent ones come up more): reveal, next |
| `/eng quiz` | toggle quiz mode: wrong words are marked, the fix hidden until you press reveal |

Learning aids, all local (no tokens):
- **watch line**: with no correction up, the band shows your two most frequent recent slips.
- **mistake notebook**: each correction adds wrong -> right snippets (100 kept, repeats counted).
- **repeat counter**: a tip shows how often that kind of slip has come up, e.g. `(article ×5)`.
- **weekly summary**: the first check of a new week toasts last week's clean rate and top slip.
