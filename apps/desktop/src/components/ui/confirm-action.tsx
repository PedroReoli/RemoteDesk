import { useEffect, useId, useRef, useState } from 'react'
import { Button, type ButtonProps } from './button'

type Props = Omit<ButtonProps, 'onClick' | 'type'> & {
  heading: string
  consequence: string
  onConfirm: () => void
}

export function ConfirmAction({ heading, consequence, onConfirm, children, disabled, ...trigger }: Props) {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const title = useId()
  const description = useId()
  const open = step !== 0

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open && dialog.current?.open) dialog.current.close()
  }, [open])

  useEffect(() => {
    if (step) cancel.current?.focus()
  }, [step])

  return <>
    <Button type="button" {...trigger} disabled={disabled} onClick={() => setStep(1)}>{children}</Button>
    <dialog ref={dialog} className="domus-confirmation" aria-labelledby={title} aria-describedby={description}
      onCancel={event => { event.preventDefault(); setStep(0) }} onClose={() => setStep(0)}>
      {open && <>
        <p className="text-xs font-semibold text-domus-muted">Confirmação {step} de 2</p>
        <h2 id={title} className="mt-1 text-base font-semibold">{heading}</h2>
        <p id={description} className="mt-2 text-sm leading-6 text-domus-muted">{consequence}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button ref={cancel} type="button" variant="ghost" onClick={() => setStep(0)}>Voltar sem aplicar</Button>
          {step === 1 ? <Button type="button" variant="outline" disabled={disabled} onClick={() => setStep(2)}>Continuar</Button> :
            <Button type="button" variant="danger" disabled={disabled} onClick={() => {
              setStep(0)
              if (!disabled) onConfirm()
            }}>Confirmar ação</Button>}
        </div>
      </>}
    </dialog>
  </>
}
