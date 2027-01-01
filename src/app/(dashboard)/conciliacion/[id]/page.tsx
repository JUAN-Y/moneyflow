'use client'

import { useParams } from 'next/navigation'
import Conciliacion from '@/components/Conciliacion'

export default function ConciliacionDeCuenta() {
  const { id } = useParams<{ id: string }>()
  return <Conciliacion key={id} accountId={id} />
}
