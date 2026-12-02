export type Piece = { text: string; kind: 'same' | 'del' | 'add' }

export type Fix = {
  isClean: boolean
  pieces: Piece[]
  corrected: string
  tip: string
  tags: string[]
  seen: number // how often the first tag has come up, this one included
  streak: number
  best: number
}

export type Card = { wrong: string; right: string; tag: string; n: number }

export type Review = { cards: Card[]; i: number; isRevealed: boolean }

declare module 'claude-code' {
  interface PluginState {
    'eng-coach': {
      last: Shaped<Fix | null>
      isOn: boolean
      isQuiz: boolean
      isRevealed: boolean
      watch: string[]
      review: Shaped<Review | null>
    }
  }
}
