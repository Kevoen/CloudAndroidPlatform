import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

interface NativeDialogProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  widthClass?: string
  children: React.ReactNode
}

/**
 * Accessible modal dialog built on the native HTML <dialog> element (showModal),
 * using closedby="any" with a pointer-bounds fallback when unsupported.
 */
export const NativeDialog: React.FC<NativeDialogProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'w-[min(92vw,680px)]',
  children,
}) => {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return

    const handleClose = () => {
      dialog.returnValue = ''
      onClose()
    }
    dialog.addEventListener('close', handleClose)

    // Light-dismiss fallback when closedby="any" is not natively supported
    let pressedOutside = false
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close()
      pressedOutside = false
    }
    const needsFallback = !('closedBy' in HTMLDialogElement.prototype)
    if (needsFallback) {
      dialog.addEventListener('pointerdown', onDown)
      dialog.addEventListener('pointerup', onUp)
    }
    return () => {
      dialog.removeEventListener('close', handleClose)
      if (needsFallback) {
        dialog.removeEventListener('pointerdown', onDown)
        dialog.removeEventListener('pointerup', onUp)
      }
    }
  }, [onClose])

  if (!open) {
    return <dialog ref={ref} aria-labelledby={titleId} {...({ closedby: 'any' } as any)} />
  }

  return (
    <dialog ref={ref} aria-labelledby={titleId} {...({ closedby: 'any' } as any)}>
      <div
        className={`${widthClass} max-h-[92vh] flex flex-col rounded-2xl bg-[#11192b] border border-slate-700/80 shadow-2xl overflow-hidden text-slate-100`}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-800 bg-[#0d1424]">
          <div>
            <h1 id={titleId} className="text-base font-semibold text-slate-50">
              {title}
            </h1>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="关闭弹窗"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto p-5 flex-1">{children}</div>
      </div>
    </dialog>
  )
}
