'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Paperclip, X } from 'lucide-react'
import { askProofs, attach, kindOf, proofImage, reloadProofs, removeProof, subscribe } from '@/lib/proofs'

/** Botón de cada movimiento: enseña el renglón del estado de cuenta o la foto, y deja adjuntarla. */
export default function Proof({ id, label }: { id: string; label: string }) {
  const kind = useSyncExternalStore(subscribe, () => kindOf(id), () => undefined)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [image, setImage] = useState('')
  useEffect(askProofs, [])
  useEffect(() => {
    if (!open || !kind) return
    let on = true, url = ''
    proofImage(id).then(u => { url = u; if (on) setImage(u); else URL.revokeObjectURL(u) }, e => on && setError(e.message))
    return () => { on = false; setImage(''); if (url) URL.revokeObjectURL(url) }
  }, [open, kind, id, version])

  async function change(run: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await run(); await reloadProofs(); setVersion(v => v + 1) } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.') }
    setBusy(false)
  }
  const upload = (file: File) => change(() => { return attach(id, file) })

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setError('') }} title={kind ? 'Ver comprobante' : 'Sin comprobante'}
        aria-label={`${kind ? 'Ver comprobante' : 'Adjuntar comprobante'} de ${label}`}
        className={`p-2 rounded-lg hover:bg-white/10 ${kind ? 'text-emerald-400' : 'text-slate-600 hover:text-white'}`}><Paperclip size={14} /></button>
      {open && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 whitespace-normal text-left" onClick={() => setOpen(false)}>
          <div role="dialog" aria-label="Comprobante" onClick={e => e.stopPropagation()} className="bg-[#0f1923] border border-white/10 rounded-2xl p-5 w-full max-w-3xl max-h-[90vh] overflow-y-auto space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <h3 className="text-white font-semibold text-sm">Comprobante</h3>
                <p className="text-slate-400 text-sm break-words">{label}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="text-slate-400 hover:text-white p-1"><X size={18} /></button>
            </div>
            {kind ? <>
              {image ? <a href={image} target="_blank" rel="noreferrer" title="Abrir en grande">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt={`Comprobante de ${label}`} className="w-full rounded-lg bg-white" />
              </a> : !error && <p className="text-slate-400 text-sm">Cargando...</p>}
              <p className="text-slate-500 text-xs">{kind === 'statement' ? 'Renglón del estado de cuenta del banco, marcado en amarillo. Toca la imagen para verla grande.' : 'Archivo que se adjuntó a mano.'}</p>
            </> : <p className="text-slate-400 text-sm">Todavía no tiene. Sube una foto o PDF aquí, o sube el estado de cuenta en Cuentas → Conciliación y se pone solo.</p>}
            {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
            <div className="flex flex-wrap gap-4 items-center">
              <label className="bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer">
                {busy ? 'Guardando...' : kind ? 'Cambiar por otra foto' : 'Subir foto'}
                <input type="file" accept="image/*,application/pdf" disabled={busy} className="sr-only" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
              </label>
              {kind && <button type="button" disabled={busy} onClick={() => change(() => removeProof(id))} className="text-red-400 hover:underline text-sm">Quitar comprobante</button>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
