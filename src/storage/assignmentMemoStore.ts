import { Storage } from './asyncStorage'
import {
  applyAssignmentMemo,
  deserializeAssignmentMemos,
  serializeAssignmentMemos,
  type AssignmentMemoMap,
} from './assignmentMemoSerialize'
import { createWriteQueue } from './writeQueue'

/**
 * 課題ごとの自分用メモ（端末の中だけ）。課題の記録（letus.assignments.v1）とは別キー。
 * ⚠ src/report/（フィードバック・不具合報告・診断）からは読まない。assignmentMemoGuard.test.ts で固定。
 */
export const ASSIGNMENT_MEMO_KEY = 'litus.assignmentMemos.v1'

const enqueueWrite = createWriteQueue()

export async function loadAssignmentMemos(): Promise<AssignmentMemoMap> {
  return deserializeAssignmentMemos(await Storage.getItem(ASSIGNMENT_MEMO_KEY))
}

/** 1件を保存（空なら消す）。直列キュー内で read-modify-write する。更新後の全件を返す。 */
export async function saveAssignmentMemo(id: string, text: string, now: Date = new Date()): Promise<AssignmentMemoMap> {
  return enqueueWrite(async () => {
    const cur = await loadAssignmentMemos()
    const next = applyAssignmentMemo(cur, id, text, now.toISOString())
    if (next !== cur) await Storage.setItem(ASSIGNMENT_MEMO_KEY, serializeAssignmentMemos(next))
    return next
  })
}

/** 1件を消す（本人がメモを消した時・本人が課題そのものを削除した時）。 */
export async function removeAssignmentMemo(id: string): Promise<AssignmentMemoMap> {
  return saveAssignmentMemo(id, '')
}
