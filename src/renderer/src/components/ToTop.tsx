import { ArrowUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../i18n'

/** How far down a page has to be before the button shows (about two screens of a list). */
const SHOW_AFTER = 900

/** "Back to top" for long pages (Discover's results, the Library, logs): the page's own scroll, back to its start. */
export function ToTop({ page }: { page: string }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const box = document.querySelector<HTMLElement>('.content')
    if (!box) return
    const onScroll = () => setShown(box.scrollTop > SHOW_AFTER)
    onScroll()
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => box.removeEventListener('scroll', onScroll)
  }, [page])
  if (!shown) return null
  const up = () => {
    const box = document.querySelector<HTMLElement>('.content')
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box?.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' })
  }
  return (
    <button className="to-top" onClick={up} title={t('common.toTop')} aria-label={t('common.toTop')}>
      <ArrowUp />
    </button>
  )
}
