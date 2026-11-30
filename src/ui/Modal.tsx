import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export function Modal({ title, className = '', close, returnFocus, children }: {
  title: string; className?: string; close: () => void; returnFocus?: HTMLElement | SVGElement | null; children: ReactNode
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, setExpanded] = useState(false)
  const gripStart = useRef<number | null>(null)
  const swiped = useRef(false)
  const sheet = className === 'sheet'

  useLayoutEffect(() => {
    const node = dialog.current!
    const opener = returnFocus ?? document.activeElement
    const viewport = window.visualViewport
    function resize() {
      node.style.setProperty('--visible-height', `${viewport?.height ?? window.innerHeight}px`)
      node.style.setProperty('--visible-top', `${viewport?.offsetTop ?? 0}px`)
    }
    resize()
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    node.showModal()
    node.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      viewport?.removeEventListener('resize', resize)
      viewport?.removeEventListener('scroll', resize)
      node.close()
      if ((opener instanceof HTMLElement || opener instanceof SVGElement) && opener.isConnected) opener.focus()
    }
  }, [])

  return <dialog ref={dialog} className={`modal ${className}`} aria-labelledby={id} data-expanded={expanded}
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDownCapture={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
    }}>
    {sheet && <button type="button" className="sheet-grip" aria-expanded={expanded}
      aria-label={expanded ? 'Inspektor verkleinern' : 'Inspektor vergrößern'} onClick={() => {
        if (!swiped.current) setExpanded(value => !value)
        swiped.current = false
      }}
      onPointerDown={event => {
        swiped.current = false
        gripStart.current = event.clientY
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerUp={event => {
        if (gripStart.current !== null && Math.abs(event.clientY - gripStart.current) > 24) {
          setExpanded(event.clientY < gripStart.current)
          swiped.current = true
        }
        gripStart.current = null
      }} />}
    <header className="modal-heading">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon" onClick={close} aria-label={`${title} schließen`}>×</button>
    </header>
    {children}
  </dialog>
}
