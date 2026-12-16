// Site-wide motion, wired once in the Layout:
//   · spotlight  — cards glow softly under the mouse
//   · reveal     — cards below the fold rise in as they scroll into view
//   · tickers    — big numbers count up the first time they're seen
//   · transitions — route changes crossfade, and a tapped avatar or matchup card flies into the next page's header
// Everything stands still for people who ask their system for reduced motion.
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const GLOW = '.card, .stat, .rb-entry, .game, .cat-card, .lm-board'
const REVEAL = '.card, .stat, .rb-entry, .cat-card, .story-strip, .home-result, .preview'
const TICK = '.stat-value, .rb-holder-value, .legacy-score, .vs-score, .tape-num, .home-countdown-num, .elo-big, [data-tick]'

/** Count every number inside `el` up from zero, keeping its formatting (commas, decimals, signs). */
function tick(el: Element) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\d/.test(n.nodeValue ?? '')) nodes.push(n as Text)
  for (const node of nodes) {
    const final = node.nodeValue!
    const parts = final.split(/(\d[\d,]*(?:\.\d+)?)/)
    // Leave years (2023) and anything that isn't a plain number alone.
    if (parts.length < 2 || parts.filter((_, i) => i % 2).every((p) => /^(19|20)\d\d$/.test(p))) continue
    const nums = parts.map((p, i) => (i % 2 && !/^(19|20)\d\d$/.test(p) ? { v: Number(p.replace(/,/g, '')), dec: p.split('.')[1]?.length ?? 0, comma: p.includes(',') } : null))
    const render = (k: number) => parts.map((p, i) => {
      const n = nums[i]
      if (!n) return p
      const v = n.v * k
      return n.comma ? v.toLocaleString(undefined, { minimumFractionDigits: n.dec, maximumFractionDigits: n.dec }) : v.toFixed(n.dec)
    }).join('')
    const start = performance.now(), ms = 900
    let written = render(0)
    node.nodeValue = written
    const step = (now: number) => {
      if (node.nodeValue !== written) return // React re-rendered it: let the new value stand
      const t = Math.min(1, (now - start) / ms)
      written = t < 1 ? render(1 - (1 - t) ** 3) : final
      node.nodeValue = written
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    setTimeout(() => { if (node.nodeValue === written) node.nodeValue = final }, ms + 200) // background tabs pause frames
  }
}

export function useEffects() {
  const loc = useLocation()
  const nav = useNavigate()

  // Spotlight: track the pointer inside whichever card it's over.
  useEffect(() => {
    if (reduced() || !window.matchMedia('(hover: hover)').matches) return
    const move = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(GLOW) as HTMLElement | null
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    document.addEventListener('pointermove', move, { passive: true })
    return () => document.removeEventListener('pointermove', move)
  }, [])

  // Reveal and tickers: watch every card and number the page renders, including ones added later.
  useEffect(() => {
    if (reduced() || !('IntersectionObserver' in window)) return
    const seen = new WeakSet<Element>()
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue
        const el = en.target
        io.unobserve(el)
        if (el.matches(REVEAL)) el.classList.add('rv-in')
        if (el.matches(TICK)) tick(el)
        el.querySelectorAll(TICK).forEach((n) => { if (!seen.has(n)) { seen.add(n); tick(n) } })
      }
    }, { rootMargin: '0px 0px -8% 0px' })
    const scan = (root: ParentNode) => {
      const vh = window.innerHeight
      root.querySelectorAll(`${REVEAL}, ${TICK}`).forEach((el) => {
        if (seen.has(el) || el.closest('.modal, .search-palette')) return
        seen.add(el)
        // Nested cards ride along with their parent.
        if (el.matches(REVEAL) && !el.parentElement?.closest(REVEAL) && el.getBoundingClientRect().top > vh) el.classList.add('rv')
        io.observe(el)
      })
    }
    const main = document.querySelector('main.content')
    if (!main) return
    scan(main)
    const mo = new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach((n) => { if (n instanceof Element) scan(n.parentElement ?? n) }) })
    mo.observe(main, { childList: true, subtree: true })
    return () => { io.disconnect(); mo.disconnect() }
  }, [])

  // Page transitions: crossfade every route change; a tapped avatar or matchup card morphs into the next page's header.
  useEffect(() => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }
    if (!doc.startViewTransition) return
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || reduced()) return
      const a = (e.target as Element | null)?.closest?.('a[href^="#/"]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank') return
      const to = a.getAttribute('href')!.slice(1)
      if (to === loc.pathname) return
      e.preventDefault()
      const avatar = a.querySelector('.avatar') as HTMLElement | null
      const card = a.closest('.preview, .game') as HTMLElement | null
      const morph = to.startsWith('/versus/') && card ? card : to.startsWith('/member/') && avatar ? avatar : null
      if (morph) morph.style.viewTransitionName = to.startsWith('/versus/') ? 'vt-head' : 'vt-avatar'
      const t = doc.startViewTransition!(() => {
        if (morph) morph.style.viewTransitionName = ''
        flushSync(() => nav(to))
        window.scrollTo(0, 0)
        const target = document.querySelector(to.startsWith('/versus/') ? '.tape' : '.title-row > .avatar') as HTMLElement | null
        if (morph && target) target.style.viewTransitionName = to.startsWith('/versus/') ? 'vt-head' : 'vt-avatar'
      })
      t.finished.finally(() => document.querySelectorAll<HTMLElement>('.tape, .title-row > .avatar').forEach((x) => { x.style.viewTransitionName = '' }))
    }
    document.addEventListener('click', click)
    return () => document.removeEventListener('click', click)
  }, [loc.pathname, nav])
}
