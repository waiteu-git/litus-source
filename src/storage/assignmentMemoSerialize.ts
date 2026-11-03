/**
 * 課題ごとの「自分用のメモ」の保存表現（端末の中だけ・大学へは送らない）。
 *
 * 課題の記録（assignmentsSerialize.ts / letus.assignments.v1）には混ぜず、別キーに置く。
 * 同期で課題の記録が書き換わっても、LETUS 側の失敗で課題が一時的に消えても、メモは残す。
 * 消えるのは本人が消した時（空で保存・削除）と、設定の「すべてのデータをリセット」の時だけ。
 *
 * key は課題 id（課題ページURL・手動課題は manual:// の id）。壊れたエントリは読み飛ばす。
 */

export type AssignmentMemo = {
  text: string
  updatedAt: string
}

export type AssignmentMemoMap = Record<string, AssignmentMemo>

/** メモの上限（TextInput の maxLength と同じ UTF-16 の長さで数える）。 */
export const MEMO_MAX_LENGTH = 1000

/** 上限で切る。切り口がサロゲートペアの前半なら、壊れた1文字を残さないよう落とす。 */
export function clampMemoText(text: string): string {
  if (text.length <= MEMO_MAX_LENGTH) return text
  let out = text.slice(0, MEMO_MAX_LENGTH)
  const last = out.charCodeAt(out.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1)
  return out
}

/** 保存する本文に整える（前後の空白を落とし上限で切る）。空なら null＝メモを消す扱い。 */
export function normalizeMemoText(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  return clampMemoText(t)
}

export function serializeAssignmentMemos(map: AssignmentMemoMap): string {
  return JSON.stringify(map)
}

/** null/壊れJSON/配列は {}。text と updatedAt が文字列で、text が空でないエントリのみ採用。 */
export function deserializeAssignmentMemos(raw: string | null): AssignmentMemoMap {
  if (!raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
  const out: AssignmentMemoMap = {}
  for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (!id) continue
    if (typeof v !== 'object' || v === null || Array.isArray(v)) continue
    const e = v as Record<string, unknown>
    if (typeof e.text !== 'string' || typeof e.updatedAt !== 'string') continue
    const text = normalizeMemoText(e.text)
    if (!text) continue
    out[id] = { text, updatedAt: e.updatedAt }
  }
  return out
}

/**
 * 1件を書き込んだ新しい表を返す（純粋）。空（空白のみ含む）なら、その id のメモを消す。
 * 元の表は変えない。
 */
export function applyAssignmentMemo(
  map: AssignmentMemoMap,
  id: string,
  text: string,
  nowIso: string,
): AssignmentMemoMap {
  const normalized = normalizeMemoText(text)
  if (!normalized) {
    if (!(id in map)) return map
    const next = { ...map }
    delete next[id]
    return next
  }
  return { ...map, [id]: { text: normalized, updatedAt: nowIso } }
}
