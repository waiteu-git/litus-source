import { describe, it, expect, vi } from 'vitest'

/** 描画中に来た更新を捨てないこと。捨てると全データリセット後も消去前の内容がウィジェットに残る。 */

const loadWidgetModel = vi.fn()
const requestWidgetUpdate = vi.fn(async (_req: { widgetName: string }) => {})

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('react-native-android-widget', () => ({
  requestWidgetUpdate: (req: { widgetName: string }) => requestWidgetUpdate(req),
}))
vi.mock('./LitusWidget', () => ({ TodayWidget: null, NextWidget: null, SmallWidget: null, LargeWidget: null }))
vi.mock('./widgetData', () => ({ loadWidgetModel: () => loadWidgetModel() }))
vi.mock('../storage/asyncStorage', () => ({ isDemoNamespace: () => false }))

import { notifyWidgetDataChanged } from './updateWidget'

describe('notifyWidgetDataChanged', () => {
  it('描画中に来た更新は、終わってから1回だけ読み直して描く', async () => {
    let finishFirst: (model: unknown) => void = () => {}
    loadWidgetModel.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
    loadWidgetModel.mockResolvedValue({})

    notifyWidgetDataChanged()
    await vi.waitFor(() => expect(loadWidgetModel).toHaveBeenCalledTimes(1))
    notifyWidgetDataChanged()
    notifyWidgetDataChanged()
    expect(loadWidgetModel).toHaveBeenCalledTimes(1)

    finishFirst({})
    await vi.waitFor(() => expect(requestWidgetUpdate).toHaveBeenCalledTimes(8))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(loadWidgetModel).toHaveBeenCalledTimes(2)
  })
})
