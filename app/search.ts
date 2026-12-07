// Search matcher (UI-free): pinyin, initials, mixed CJK/pinyin and bounded fuzzy matching with relevance ranking.
// Every whitespace-separated term must match (AND) in some field; per-string keys are cached.
import { PY_DATA, PY_LO, PY_SYL } from "./pinyin-data.js";

/** frequent second readings (matching either reading is accepted in the mixed walk) */
const ALT: Record<string, string> = { 曾: "zeng", 重: "zhong", 长: "zhang", 乐: "yue", 行: "hang", 单: "dan", 都: "dou", 调: "tiao", 朝: "chao", 还: "huan", 的: "di", 和: "he", 干: "gan", 传: "zhuan", 区: "ou", 解: "xie", 查: "zha", 仇: "qiu", 种: "zhong", 参: "can", 藏: "zang", 发: "fa", 华: "hua" };

const fold = (s: string): string => {
  let o = "";
  for (const ch of s.normalize("NFKC")) o += ch.toLowerCase();
  return o;
};
const syllable = (c: number): string => (c >= PY_LO && c < PY_LO + PY_DATA.length ? PY_SYL[PY_DATA.charCodeAt(c - PY_LO) - 0x101] ?? "" : "");

interface Key {
  text: string;
  /** one unit per character: its toneless syllable (CJK) or "" */
  syl: string[];
  chars: string[];
  alt: string[];
  cjk: boolean;
  py: string; // concatenated pinyin (non-CJK chars kept)
  ini: string; // initials
}
const keys = new Map<string, Key>();
const keyOf = (raw: string): Key => {
  let k = keys.get(raw);
  if (k) return k;
  const text = fold(raw), chars: string[] = [], syl: string[] = [], alt: string[] = [];
  let py = "", ini = "", cjk = false, wordStart = true;
  for (const ch of text) {
    const s = syllable(ch.codePointAt(0) ?? 0);
    chars.push(ch); syl.push(s); alt.push(s ? ALT[ch] ?? "" : "");
    if (s) { cjk = true; py += s; ini += s[0]; wordStart = true; }
    else {
      py += ch;
      const alnum = /[a-z0-9]/.test(ch);
      if (alnum && wordStart) ini += ch;
      wordStart = !alnum;
    }
  }
  k = { text, syl, chars, alt, cjk, py, ini };
  if (keys.size > 200000) keys.clear();
  keys.set(raw, k);
  return k;
};

/** walk term[j..] against units from i: unit matches as its own char, full syllable, or initial (last unit may be a syllable prefix) */
const walk = (k: Key, i: number, t: string, j: number): boolean => {
  if (j >= t.length) return true;
  if (i >= k.chars.length) return false;
  const s = k.syl[i];
  if (!s) return k.chars[i] === t.slice(j, j + k.chars[i].length) && walk(k, i + 1, t, j + k.chars[i].length);
  if (t.startsWith(k.chars[i], j) && walk(k, i + 1, t, j + k.chars[i].length)) return true;
  for (const v of [s, k.alt[i]]) {
    if (!v) continue;
    if (t.startsWith(v, j) && walk(k, i + 1, t, j + v.length)) return true;
    if (t.length - j <= v.length && v.startsWith(t.slice(j))) return true;
    if (t[j] === v[0] && walk(k, i + 1, t, j + 1)) return true;
  }
  return false;
};

/** characters in order within a bounded window */
const subseq = (t: string, h: string): boolean => {
  const span = t.length * 2 + 2;
  for (let s = h.indexOf(t[0]); s >= 0; s = h.indexOf(t[0], s + 1)) {
    let a = 1, p = s + 1;
    while (a < t.length && p < h.length && p - s < span) if (h[p++] === t[a]) a++;
    if (a === t.length) return true;
  }
  return false;
};

/** relevance of one term in one string: 0 prefix, 1 substring, 2 pinyin/initials prefix, 3 pinyin/initials, 4 mixed, 5 fuzzy; -1 none */
const termScore = (k: Key, t: string): number => {
  const i = k.text.indexOf(t);
  if (i === 0) return 0;
  if (i > 0) return 1;
  if (k.cjk) {
    if (k.py.startsWith(t) || k.ini.startsWith(t)) return 2;
    if (k.py.includes(t) || k.ini.includes(t)) return 3;
    for (let a = 0; a < k.chars.length; a++) if (walk(k, a, t, 0)) return 4;
  } else if (k.ini.includes(t) && t.length >= 2) return 3;
  if (t.length >= 3 && (subseq(t, k.text) || (k.cjk && subseq(t, k.py)))) return 5;
  return -1;
};

const FIELD_PENALTY = [0, 0.1, 0.2, 0.3];
const keysOf = new WeakMap<object, Key[]>();
const fieldKeys = (it: object, fields: (x: never) => string[]): Key[] => {
  let ks = keysOf.get(it);
  if (!ks) keysOf.set(it, (ks = (fields as (x: object) => string[])(it).map(keyOf)));
  return ks;
};

/** items matching every term of q; relevance-ordered (stable) when `ranked`, else in source order. Empty q returns items untouched. */
export function searchItems<T extends object>(items: T[], q: string, fields: (x: T) => string[], ranked: boolean): T[] {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return items;
  const out: { it: T; sc: number; i: number }[] = [];
  for (let n = 0; n < items.length; n++) {
    const it = items[n], ks = fieldKeys(it, fields);
    let total = 0;
    for (const t of terms) {
      let best = Infinity;
      for (let f = 0; f < ks.length; f++) {
        const s = termScore(ks[f], t);
        if (s >= 0 && s + FIELD_PENALTY[Math.min(f, 3)] < best) best = s + FIELD_PENALTY[Math.min(f, 3)];
      }
      if (best === Infinity) { total = -1; break; }
      total += best;
    }
    if (total >= 0) out.push({ it, sc: total, i: n });
  }
  if (ranked) out.sort((a, b) => a.sc - b.sc || a.i - b.i);
  return out.map((o) => o.it);
}
