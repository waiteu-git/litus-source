import { useEffect, useState } from 'react'
import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Text } from '../ui/Text'
import { useUi } from '../ui/screen'
import { COLORS } from '../theme'
import { loadAssignmentMemos, removeAssignmentMemo, saveAssignmentMemo } from '../storage/assignmentMemoStore'
import { normalizeMemoText } from '../storage/assignmentMemoSerialize'
import { useAssignmentsVersion } from './assignmentsVersion'
import AssignmentMemoField from './AssignmentMemoField'

/**
 * LETUS 課題の詳細画面に置く、自分用メモのカード（読む・書く・消す）。
 * 保存後は課題の更新通知（bump）を出し、一覧の「メモあり」の印を追随させる。文言は仮置き。
 */
export default function AssignmentMemoCard({ assignmentId }: { assignmentId: string }) {
  const ui = useUi()
  const { bump } = useAssignmentsVersion()
  const [saved, setSaved] = useState('')
  const [draft, setDraft] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    loadAssignmentMemos()
      .then((m) => {
        if (!active) return
        const t = m[assignmentId]?.text ?? ''
        setSaved(t)
        setDraft(t)
        setLoaded(true)
      })
      .catch(() => active && setLoaded(true))
    return () => {
      active = false
    }
  }, [assignmentId])

  const dirty = (normalizeMemoText(draft) ?? '') !== saved

  async function onSave() {
    const m = await saveAssignmentMemo(assignmentId, draft)
    const t = m[assignmentId]?.text ?? ''
    setSaved(t)
    setDraft(t)
    bump()
  }

  function onDelete() {
    Alert.alert('メモを消しますか？', 'この課題のメモを消します。', [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '消す',
        style: 'destructive',
        onPress: async () => {
          await removeAssignmentMemo(assignmentId)
          setSaved('')
          setDraft('')
          bump()
        },
      },
    ])
  }

  if (!loaded) return null

  return (
    <View style={[ui.card, styles.card]}>
      <AssignmentMemoField value={draft} onChange={setDraft} />
      <View style={styles.btnRow}>
        {saved ? (
          <Pressable
            onPress={onDelete}
            style={[styles.deleteBtn, { borderColor: ui.colors.danger, backgroundColor: ui.colors.dangerBg }]}
            accessibilityRole="button"
            accessibilityLabel="メモを消す"
          >
            <Text style={[styles.deleteText, { color: ui.colors.danger }]}>メモを消す</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onSave}
          disabled={!dirty}
          style={[styles.saveBtn, !dirty && styles.saveBtnDisabled]}
          accessibilityRole="button"
          accessibilityLabel="メモを保存"
          accessibilityState={{ disabled: !dirty }}
        >
          <Text style={styles.saveText}>{saved ? '保存' : 'メモを保存'}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { marginTop: 12, gap: 12 },
  btnRow: { flexDirection: 'row', gap: 10 },
  saveBtn: {
    flex: 1,
    backgroundColor: COLORS.cta,
    borderRadius: 14,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnDisabled: { opacity: 0.45 },
  saveText: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
  deleteBtn: {
    flex: 1,
    borderRadius: 14,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  deleteText: { fontSize: 15, fontWeight: '600' },
})
