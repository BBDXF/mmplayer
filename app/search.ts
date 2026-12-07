// Search matcher (UI-free). Every whitespace-separated term must match (AND) in some field. Tiers (lower = better):
//  0 prefix / 1 substring of the text; 2 full pinyin aligned to syllables (last may be a prefix, >=2 letters);
//  3 initials (>=2 letters, contiguous, aligned to a character / word start); 4 mixed CJK + pinyin/initials aligned to characters;
//  5 fuzzy (Latin text only, >=5 chars, one edit against a word). Pinyin is never fuzzy-matched. Keys are built lazily and cached;
//  a query extending the previous one only re-filters the previous result.
import { PY_DATA, PY_LO, PY_SYL } from "./pinyin-data.js";

/** frequent second readings (matching either reading is accepted in the mixed walk) */
const ALT: Record<string, string> = { 曾: "zeng", 重: "zhong", 长: "zhang", 乐: "yue", 行: "hang", 单: "dan", 都: "dou", 调: "tiao", 朝: "chao", 还: "huan", 的: "di", 和: "he", 干: "gan", 传: "zhuan", 区: "ou", 解: "xie", 查: "zha", 仇: "qiu", 种: "zhong", 参: "can", 藏: "zang", 发: "fa", 华: "hua" };

const ASCII = /^[\x00-\x7f]*$/;
const fold = (s: string): string => (ASCII.test(s) ? s.toLowerCase() : s.normalize("NFKC").toLowerCase());
const syllable = (c: number): string => (c >= PY_LO && c < PY_LO + PY_DATA.length ? PY_SYL[PY_DATA.charCodeAt(c - PY_LO) - 0x101] ?? "" : "");

interface Key {
  text: string;
  cjk: boolean;
  built: boolean;
  chars: string[]; // one unit per character
  syl: string[]; // toneless syllable of CJK chars, "" otherwise
  alt: string[];
  ini: string; // initial of every CJK char + first letter of every Latin/digit word
  words: string[]; // Latin words (for fuzzy)
}
const CJK = /[\u3400-\u9fff]/;
const keys = new Map<string, Key>();
const keyOf = (raw: string): Key => {
  let k = keys.get(raw);
  if (k) return k;
  const text = fold(raw);
  k = { text, cjk: CJK.test(text), built: false, chars: [], syl: [], alt: [], ini: "", words: [] };
  if (keys.size > 200000) keys.clear();
  keys.set(raw, k);
  return k;
};
const build = (k: Key) => {
  k.built = true;
  let wordStart = true, w = "";
  for (const ch of k.text) {
    const s = syllable(ch.codePointAt(0) ?? 0);
    k.chars.push(ch); k.syl.push(s); k.alt.push(s ? ALT[ch] ?? "" : "");
    if (s) { k.ini += s[0]; wordStart = true; if (w) (k.words.push(w), (w = "")); }
    else {
      const alnum = /[a-z0-9]/.test(ch);
      if (alnum) { if (wordStart) k.ini += ch; w += ch; }
      else if (w) (k.words.push(w), (w = ""));
      wordStart = !alnum;
    }
  }
  if (w) k.words.push(w);
};

/** term[j..] against units from i; pinyin: units match as a whole syllable (last may be a prefix), mixed: also own char / initial */
const walk = (k: Key, i: number, t: string, j: number, mixed: boolean, b: { n: number }): boolean => {
  if (j >= t.length) return true;
  if (i >= k.chars.length || ++b.n > 4000) return false;
  const c = k.chars[i], s = k.syl[i];
  if (!s) return t.startsWith(c, j) && walk(k, i + 1, t, j + c.length, mixed, b);
  if (mixed && t.startsWith(c, j) && walk(k, i + 1, t, j + c.length, mixed, b)) return true;
  for (const v of [s, k.alt[i]]) {
    if (!v) continue;
    if (t.startsWith(v, j) && walk(k, i + 1, t, j + v.length, mixed, b)) return true;
    if (t.length - j < v.length && v.startsWith(t.slice(j))) return true; // syllable prefix, last part of the term
    if (mixed && t[j] === v[0] && walk(k, i + 1, t, j + 1, mixed, b)) return true;
  }
  return false;
};

/** Levenshtein distance <= 1 */
const near = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return true;
  const x = a.slice(i + 1), y = b.slice(i + 1);
  return x === y || a.slice(i) === y || x === b.slice(i);
};

const LATIN = /^[a-z0-9]+$/;
/** relevance of one term in one string: 0 prefix, 1 substring, 2 pinyin, 3 initials, 4 mixed, 5 fuzzy; -1 none */
const termScore = (k: Key, t: string, tCjk: boolean, latin: boolean): number => {
  const i = k.text.indexOf(t);
  if (i === 0) return 0;
  if (i > 0) return 1;
  if (!k.built) build(k);
  if (k.cjk) {
    if (latin && t.length >= 2) {
      const b = { n: 0 };
      for (let a = 0; a < k.chars.length; a++) if (k.syl[a] && (k.syl[a][0] === t[0] || k.alt[a][0] === t[0]) && walk(k, a, t, 0, false, b)) return 2;
      if (k.ini.includes(t)) return 3; // initials of the characters
    }
    if (tCjk) {
      const b = { n: 0 };
      for (let a = 0; a < k.chars.length; a++) if (k.syl[a] && walk(k, a, t, 0, true, b)) return 4;
    }
    return -1;
  }
  if (latin && t.length >= 2 && k.ini.includes(t)) return 3;
  if (latin && t.length >= 5) for (const w of k.words) if (near(t, w) || (w.length > t.length && near(t, w.slice(0, t.length)))) return 5;
  return -1;
};

const FIELD_PENALTY = [0, 0.1, 0.2, 0.3];
const keysOf = new WeakMap<object, Key[]>();
const fieldKeys = (it: object, fields: (x: never) => string[]): Key[] => {
  let ks = keysOf.get(it);
  if (!ks) keysOf.set(it, (ks = (fields as (x: object) => string[])(it).map(keyOf)));
  return ks;
};

const lasts = new WeakMap<object[], { len: number; terms: string[]; out: object[] }>();
const extendsPrev = (terms: string[], prev: string[]): boolean =>
  terms.length === prev.length && terms.every((t, i) => t.startsWith(prev[i]));

/** items matching every term of q; relevance-ordered (stable) when `ranked`, else in source order. Empty q returns items untouched. */
export function searchItems<T extends object>(items: T[], q: string, fields: (x: T) => string[], ranked: boolean): T[] {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return items;
  const info = terms.map((t) => [CJK.test(t) && /[a-z0-9]/.test(t), LATIN.test(t)] as const); // [mixed CJK+Latin, pure Latin]
  const last = lasts.get(items), useLast = !!last && last.len === items.length && extendsPrev(terms, last.terms) && (last.out.length > 0 || terms.every((t) => t.length < 5)); // an empty result may be a typo awaiting fuzzy
  // narrowing works on the (relevance-ordered) previous result; restore source order via index
  const pool = useLast ? (last!.out as T[]) : items;
  const hit: T[] = [], sc: number[] = [];
  for (let n = 0; n < pool.length; n++) {
    const it = pool[n], ks = fieldKeys(it, fields);
    let total = 0;
    for (let x = 0; x < terms.length; x++) {
      let best = Infinity;
      for (let f = 0; f < ks.length; f++) {
        const s = termScore(ks[f], terms[x], info[x][0], info[x][1]);
        if (s >= 0 && s + FIELD_PENALTY[Math.min(f, 3)] < best) best = s + FIELD_PENALTY[Math.min(f, 3)];
      }
      if (best === Infinity) { total = -1; break; }
      total += best;
    }
    if (total >= 0) (hit.push(it), sc.push(total));
  }
  lasts.set(items, { len: items.length, terms, out: hit });
  if (!ranked) return hit;
  const idx = hit.map((_, i) => i).sort((a, b) => sc[a] - sc[b] || a - b);
  return idx.map((i) => hit[i]);
}

/** build the per-item keys in small idle chunks so the first keystroke does not pay for 20k tracks */
let warmTok = 0;
export function warmItems<T extends object>(items: T[], fields: (x: T) => string[]): void {
  const tok = ++warmTok;
  let n = 0;
  const step = () => {
    if (tok !== warmTok) return;
    const end = Math.min(items.length, n + 1000);
    for (; n < end; n++) for (const k of fieldKeys(items[n], fields as never)) if (!k.built && k.cjk) build(k);
    if (n < items.length) setTimeout(step, 4);
  };
  setTimeout(step, 4);
}
