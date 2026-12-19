/**
 * 掲示の可視 WebView（BulletinWebScreen）が学外サイトを OS に渡すことを止めるラチェット（監査 I-1）。
 *
 * この WebView は CLASS/LETUS のクッキー入れ物を共有している。掲示本文のリンクから第三者サイトを
 * アプリ内で読ませると、学内セッションと同じ入れ物で学外ページが動く。WebViewerScreen と同じく
 * classifyLinkTarget で 'external' を判定して Linking.openURL へ渡し、アプリ内では読ませない。
 * 判定そのもの（学内・SSO・iframe は in-app）は externalLink.test.ts が見ているので、ここは配線だけ見る。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync('src/screens/BulletinWebScreen.tsx', 'utf8')

describe('🔴 掲示の WebView は学外サイトをアプリ内で開かない', () => {
  it('onShouldStartLoadWithRequest で classifyLinkTarget を通し、external は読ませず OS に渡す', () => {
    const handler = src.slice(src.indexOf('onShouldStartLoadWithRequest={'))
    expect(src.indexOf('onShouldStartLoadWithRequest={')).toBeGreaterThan(0)
    const classify = handler.indexOf("classifyLinkTarget({ url: req.url, isTopFrame: req.isTopFrame }) === 'external'")
    const open = handler.indexOf('openExternally(req.url)')
    const block = handler.indexOf('return false')
    const allow = handler.indexOf('return true')
    expect(classify).toBeGreaterThan(0)
    expect(open).toBeGreaterThan(classify)
    expect(block).toBeGreaterThan(open)
    expect(allow).toBeGreaterThan(block)
  })
  it('外部へ渡すのは Linking.openURL（失敗は黙らず知らせる）', () => {
    expect(src).toMatch(/Linking\.openURL\(target\)/)
    expect(src).toMatch(/\.catch\(\(\) => setNotice\(/)
  })
})
