import { Storage } from './asyncStorage'
import { parseLastReviewVeto, serializeLastReviewVeto, type LastReviewVeto } from '../review/reviewVeto'
import type { ReviewVeto } from '../review/reviewGate'

/**
 * 評価依頼（F）を出さなかった最後の理由と時刻（端末内だけ）。評価の状態（review.state.v1）とは別のキー。
 * 書き手はホームの useStoreReviewPrompt、読み手は設定画面だけ。判定はこの記録を読まない
 * （壊れていても・書けなくても評価の判定は変わらない）。**端末の外へ送らない**（reviewVeto.test.ts が固定）。
 */
export const REVIEW_VETO_KEY = 'review.lastVeto.v1'

export async function saveLastReviewVeto(at: number, reason: ReviewVeto): Promise<void> {
  await Storage.setItem(REVIEW_VETO_KEY, serializeLastReviewVeto({ at, reason }))
}

/** 読めない時は null（表示を「まだ判定していません」へ倒すだけ）。 */
export async function loadLastReviewVeto(): Promise<LastReviewVeto | null> {
  try {
    return parseLastReviewVeto(await Storage.getItem(REVIEW_VETO_KEY))
  } catch {
    return null
  }
}
