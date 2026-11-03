/**
 * 評価依頼（F）を「出さなかった理由」の端末内の記録と、設定に出す1行（純粋・RN非依存・vitest対象）。
 * 設計: docs/design/2026-09-24-F-store-review-prompt.md（10/15 本人裁定で追加）
 *
 * - 記録は評価の状態（review.state.v1）とは別のキー。壊れていても読めなくても評価の判定には使わない。
 * - **端末の外へ送らない**: フィードバック・不具合報告の本文やメール本文には入れない
 *   （reviewVeto.test.ts が src/report/ から読み込まれていないことを固定している）。
 */
import {
  MAX_REQUESTS_PER_YEAR,
  MIN_DAYS_BETWEEN_REQUESTS,
  MIN_DAYS_SINCE_FAILURE,
  MIN_DAYS_SINCE_FIRST_SEEN,
  MIN_VALUE_DAYS,
  REVIEW_VETOES,
  type ReviewVeto,
} from './reviewGate'

/** 否決の理由を、設定に出す短い日本語へ直す表。Record なので理由が増えて表に無ければ tsc が止める。 */
export const REVIEW_VETO_LABELS: Record<ReviewVeto, string> = {
  not_production: '製品版ではない',
  demo: 'デモの表示中',
  status_unknown: '運用のお知らせを未確認',
  stopped: '機能の停止中',
  notice: 'お知らせの表示中',
  diagnostics: '不調のお知らせを表示中',
  maintenance: '大学のメンテナンス中',
  offline: 'オフライン',
  attendance: '出席の受付中',
  near_class: '授業の前後',
  sync_busy: '更新の途中',
  not_home: 'ホーム以外を表示中',
  app_inactive: 'アプリが背面',
  not_settled: '操作の直後',
  session_requested: 'この起動でお願い済み',
  state_unreadable: '評価の記録を読み直し中',
  build_unknown: '版を確認できない',
  too_new: `使い始めて${MIN_DAYS_SINCE_FIRST_SEEN}日未満`,
  recent_failure: `${MIN_DAYS_SINCE_FAILURE}日以内に送信・取得の不調`,
  few_value_days: `更新を使った日が${MIN_VALUE_DAYS}日未満`,
  same_build: 'この版ではお願い済み',
  recent_request: `前回から${MIN_DAYS_BETWEEN_REQUESTS}日未満`,
  yearly_limit: `1年に${MAX_REQUESTS_PER_YEAR}回の上限`,
}

export type LastReviewVeto = { at: number; reason: ReviewVeto }

export function serializeLastReviewVeto(v: LastReviewVeto): string {
  return JSON.stringify({ at: v.at, reason: v.reason })
}

/** 読めない・形が違う・知らない理由は null（表示を「まだ判定していません」へ倒すだけ）。 */
export function parseLastReviewVeto(raw: string | null): LastReviewVeto | null {
  if (raw === null) return null
  try {
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return null
    const { at, reason } = v as { at?: unknown; reason?: unknown }
    if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null
    if (typeof reason !== 'string' || !(REVIEW_VETOES as readonly string[]).includes(reason)) return null
    return { at, reason: reason as ReviewVeto }
  } catch {
    return null
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
const fmtDay = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}
const fmtDayTime = (ms: number) => {
  const d = new Date(ms)
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 設定に出す1行。
 * - `disabled`: この版・状態では評価そのものをしない理由（製品版でない・デモ中）。保存した記録より優先する。
 * - 最後の否決が最後のお願いより新しければ「出していない（理由・時刻）」、そうでなければ「最後にお願いした日」。
 */
export function formatReviewPromptLine(args: {
  disabled: 'not_production' | 'demo' | null
  lastVeto: LastReviewVeto | null
  lastRequestAt: number | null
}): string {
  const { disabled, lastVeto, lastRequestAt } = args
  const requested = lastRequestAt !== null ? `最後にお願いした日：${fmtDay(lastRequestAt)}` : null
  if (disabled) return `評価のお願い：出していない（理由：${REVIEW_VETO_LABELS[disabled]}）`
  if (lastVeto && (lastRequestAt === null || lastVeto.at > lastRequestAt)) {
    const head = `評価のお願い：出していない（理由：${REVIEW_VETO_LABELS[lastVeto.reason]}・${fmtDayTime(lastVeto.at)}）`
    return requested ? `${head}・${requested}` : head
  }
  if (requested) return `評価のお願い：${requested}`
  return '評価のお願い：まだ判定していません'
}
