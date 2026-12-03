// Word forms for search: light English and French stemming, French elision and spelling distance.
//
// Shelf does not store stems in the index. A query word is stemmed at search time and matched against the words
// the index already contains (fts5vocab), so plurals and feminine forms are found ("cheval" ↔ "chevaux",
// "grand" ↔ "grandes") without re-indexing anything. The stemmers are deliberately "light": they only remove
// inflection (plural, feminine), never derivation, so "nation" does not match "national".
//
// Every function here works on words as the index stores them: lowercase, without diacritics
// (unicode61 remove_diacritics 2).

/** Lowercases and removes diacritics, like the index tokenizer. */
export function normalizeWord(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Words the stemmers handle: Latin letters only, long enough to carry an ending. */
const STEMMABLE = /^[a-z]{4,}$/

/** English: plural "-s" (S-stemmer with the usual exceptions). */
export function stemEn(w: string): string {
  if (!STEMMABLE.test(w)) return w
  if (w.endsWith('ies') && !/[ae]ies$/.test(w)) return w.slice(0, -3) + 'y' // cities → city
  if (/(?:ss|x|ch|sh|z)es$/.test(w)) return w.slice(0, -2) // classes → class, boxes → box
  if (w.endsWith('es') && !/[aeo]es$/.test(w)) return w.slice(0, -1) // houses → house
  if (w.endsWith('s') && !/(?:us|ss|is)$/.test(w)) return w.slice(0, -1) // books → book
  return w
}

/** French: plural "-s/-x/-aux/-eaux", feminine "-e", and the spelling changes that come with them. */
export function stemFr(w: string): string {
  if (!STEMMABLE.test(w)) return w
  let s = w
  if (s.endsWith('eaux')) s = s.slice(0, -1) // bateaux → bateau
  else if (s.endsWith('aux') && s.length > 4) s = s.slice(0, -3) + 'al' // chevaux → cheval
  else if (s.endsWith('x')) s = s.slice(0, -1) // jeux → jeu, heureux → heureu
  else if (s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1) // livres → livre
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1) // grande → grand, école → ecol
  if (s.endsWith('eus')) s = s.slice(0, -1) // heureuse → heureu (= heureux)
  else if (s.endsWith('iv')) s = s.slice(0, -1) + 'f' // active → actif
  else if (/(?:nn|ll|tt)$/.test(s)) s = s.slice(0, -1) // bonne → bon, belle → bel, nette → net
  return s
}

/**
 * The shortest prefix every word sharing a stem with `word` starts with. Endings change at most the last letter
 * of a stem (cheval ↔ chevaux, city ↔ cities), so the stem minus one letter is a safe lower bound.
 */
export function stemPrefix(word: string): string {
  const stems = [stemEn(word), stemFr(word)].map((s) => s.slice(0, -1))
  let p = stems[0]
  while (!stems[1].startsWith(p)) p = p.slice(0, -1)
  return p
}

/** True when `candidate` is another form of `word` in English or French. */
export function sameWordForm(word: string, candidate: string): boolean {
  if (word === candidate) return true
  return stemEn(word) === stemEn(candidate) || stemFr(word) === stemFr(candidate)
}

/** French elided articles and pronouns: l', d', qu', jusqu'… (straight or typographic apostrophe). */
const ELISION = /^(?:l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu|quoiqu)['’](.+)$/i

/** "l'école" → "école". Other words are returned unchanged. */
export function stripElision(word: string): string {
  return ELISION.exec(word)?.[1] ?? word
}

/**
 * Edit distance (insertions, deletions, substitutions and swaps of neighbouring letters), or `max + 1` as soon as
 * it is known to exceed `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  if (a === b) return 0
  const n = b.length
  let prev2 = new Array<number>(n + 1).fill(0)
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  let cur = new Array<number>(n + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let rowMin = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      cur[j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    ;[prev2, prev, cur] = [prev, cur, prev2]
  }
  return prev[n]
}

/** How many spelling mistakes a word of this length may contain and still get a suggestion. */
export function allowedTypos(word: string): number {
  return word.length < 4 ? 0 : word.length < 8 ? 1 : 2
}
