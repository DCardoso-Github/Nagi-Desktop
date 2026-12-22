import { useId, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Minus, Plus } from 'lucide-react'

export function Segments<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string; icon: ReactNode }[]
  onChange: (next: T) => void
}) {
  const id = useId()
  return <div className="n-segments" role="group" aria-label={label}>
    {options.map(o => <button key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
      {o.value === value && <motion.i layoutId={id} transition={{ duration: 0.18, ease: 'easeOut' }}/>}
      {o.icon}{o.label}
    </button>)}
  </div>
}

export function Scale({ label, unit, min, max, step = 1, value, change }: {
  label: string; unit: string; min: number; max: number; step?: number; value: number; change: (next: number) => void
}) {
  const id = useId()
  const readout = value.toLocaleString('pt-BR') + unit
  const move = (delta: number) => change(Math.min(max, Math.max(min, +(value + delta * step).toFixed(2))))
  return <div className="n-scale">
    <label htmlFor={id}>{label}</label>
    <div>
      <button disabled={value <= min} aria-label={'Diminuir ' + label} onClick={() => move(-1)}><Minus/></button>
      <output htmlFor={id}>{readout}</output>
      <button disabled={value >= max} aria-label={'Aumentar ' + label} onClick={() => move(1)}><Plus/></button>
    </div>
    <input id={id} type="range" min={min} max={max} step={step} value={value}
      style={{ backgroundSize: (value-min)*100/(max-min) + '% 100%' }}
      aria-valuetext={readout} onChange={e => change(e.target.valueAsNumber)} />
  </div>
}
