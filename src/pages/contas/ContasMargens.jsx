import { useState, useEffect, useMemo } from 'react'
import { format, startOfMonth, endOfMonth } from 'date-fns'
import { pt } from 'date-fns/locale'
import { useMesStore } from '@/store'
import { useEspacos } from '@/hooks/useEspacos'
import { supabase } from '@/lib/supabase'
import { formatarEuro } from '@/utils/formatacao'
import { LoadingPage } from '@/components/ui/LoadingSpinner'
import { clsx } from 'clsx'

const parseNum = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n }
const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : ''

export function ContasMargens() {
  const { anoMes } = useMesStore()
  const { espacos, loading: loadingEspacos } = useEspacos()
  const [slots, setSlots]         = useState([])
  const [agendTec, setAgendTec]   = useState([])
  const [alugueres, setAlugueres] = useState([])
  const [loading, setLoading]     = useState(true)

  const { dataInicio, dataFim, titulo } = useMemo(() => {
    const [ano, mes] = anoMes.split('-').map(Number)
    const ref = new Date(ano, mes - 1, 1)
    return {
      dataInicio: format(startOfMonth(ref), 'yyyy-MM-dd'),
      dataFim:    format(endOfMonth(ref),   'yyyy-MM-dd'),
      titulo:     cap(format(ref, 'MMMM yyyy', { locale: pt })),
    }
  }, [anoMes])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      supabase
        .from('agenda')
        .select('id, dj_id, espaco_id, valor, margem, tipo_slot, dj_nome, data, djs(nome, nome_artistico)')
        .gte('data', dataInicio)
        .lte('data', dataFim)
        .not('estado', 'in', '("cancelado","faltou","sem_efeito")'),
      supabase
        .from('agendamentos_tecnicos')
        .select('id, espaco_id, valor')
        .gte('data', dataInicio)
        .lte('data', dataFim)
        .eq('folga', false),
      supabase
        .from('alugueres')
        .select('id, valor_total')
        .gte('data_saida_prevista', dataInicio)
        .lte('data_saida_prevista', dataFim)
        .not('estado', 'in', '("cancelado")'),
    ]).then(([s, t, a]) => {
      if (cancelled) return
      setSlots(s.data ?? [])
      setAgendTec(t.data ?? [])
      setAlugueres(a.data ?? [])
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [dataInicio, dataFim])

  // ── Por Espaço ─────────────────────────────────────────────────────────────
  const porEspaco = useMemo(() => {
    return espacos.map(esp => {
      const sl   = slots.filter(s => s.espaco_id === esp.id)
      const tecs = agendTec.filter(t => t.espaco_id === esp.id)

      const margemDJs  = sl
        .filter(s => s.tipo_slot === 'convidado')
        .reduce((a, s) => a + parseNum(s.margem), 0)
      const margemTecs = tecs.reduce((a, t) => a + parseNum(t.valor), 0)
      const total      = margemDJs + margemTecs

      return { espaco: esp, margemDJs, margemTecs, total, hasData: sl.length > 0 || tecs.length > 0 }
    }).filter(r => r.hasData)
  }, [espacos, slots, agendTec])

  const margemEquip = useMemo(
    () => alugueres.reduce((a, al) => a + parseNum(al.valor_total), 0),
    [alugueres]
  )

  const totais = useMemo(() => ({
    margemDJs:  porEspaco.reduce((a, r) => a + r.margemDJs,  0),
    margemTecs: porEspaco.reduce((a, r) => a + r.margemTecs, 0),
    margemEquip,
  }), [porEspaco, margemEquip])

  if (loading || loadingEspacos) return <LoadingPage />

  return (
    <div className="p-6 flex flex-col gap-5">

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-surface-1 border border-border rounded-lg px-5 py-4">
          <p className="text-[10px] font-bold text-accent-subtle uppercase tracking-widest mb-1">Margem Técnicos</p>
          <p className={clsx('text-2xl font-bold tabular-nums', totais.margemTecs >= 0 ? 'text-status-confirmado' : 'text-status-cancelado')}>
            {formatarEuro(totais.margemTecs)}
          </p>
          <p className="text-xs text-accent-muted mt-0.5">agendamentos de técnicos</p>
        </div>
        <div className="bg-surface-1 border border-border rounded-lg px-5 py-4">
          <p className="text-[10px] font-bold text-accent-subtle uppercase tracking-widest mb-1">Margem DJs</p>
          <p className={clsx('text-2xl font-bold tabular-nums', totais.margemDJs >= 0 ? 'text-status-confirmado' : 'text-status-cancelado')}>
            {formatarEuro(totais.margemDJs)}
          </p>
          <p className="text-xs text-accent-muted mt-0.5">DJs convidados</p>
        </div>
        <div className="bg-surface-1 border border-border rounded-lg px-5 py-4">
          <p className="text-[10px] font-bold text-accent-subtle uppercase tracking-widest mb-1">Margem Equipamentos</p>
          <p className={clsx('text-2xl font-bold tabular-nums', totais.margemEquip >= 0 ? 'text-status-confirmado' : 'text-status-cancelado')}>
            {formatarEuro(totais.margemEquip)}
          </p>
          <p className="text-xs text-accent-muted mt-0.5">alugueres de equipamento</p>
        </div>
      </div>

      {/* Tabela por Cliente */}
      <div className="bg-surface-1 border border-border rounded-lg overflow-hidden">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border bg-surface-2">
              <th className="text-left px-4 py-3 font-medium text-accent-muted">Cliente</th>
              <th className="text-right px-3 py-3 font-medium text-accent-muted">Margem Técnicos</th>
              <th className="text-right px-3 py-3 font-medium text-accent-muted">Margem DJs</th>
              <th className="text-right px-4 py-3 font-medium text-accent-muted">Total</th>
            </tr>
          </thead>
          <tbody>
            {porEspaco.map((r, i) => (
              <tr
                key={r.espaco.id}
                className={clsx(
                  'border-b border-border/30 last:border-0',
                  i % 2 !== 0 ? 'bg-surface-0/40' : '',
                )}
              >
                <td className="px-4 py-3 font-semibold text-accent text-sm">{r.espaco.nome}</td>
                <td className="px-3 py-3 text-right tabular-nums">
                  <span className={r.margemTecs > 0 ? 'text-status-confirmado font-semibold' : 'text-border/50'}>
                    {r.margemTecs > 0 ? formatarEuro(r.margemTecs) : '—'}
                  </span>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  <span className={r.margemDJs > 0 ? 'text-status-confirmado font-semibold' : 'text-border/50'}>
                    {r.margemDJs > 0 ? formatarEuro(r.margemDJs) : '—'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums font-bold">
                  <span className={r.total > 0 ? 'text-accent' : 'text-border/50'}>
                    {r.total > 0 ? formatarEuro(r.total) : '—'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border bg-surface-2">
              <td className="px-4 py-3 font-bold text-accent uppercase tracking-wider text-xs">Total</td>
              <td className="px-3 py-3 text-right font-bold text-status-confirmado tabular-nums">{formatarEuro(totais.margemTecs)}</td>
              <td className="px-3 py-3 text-right font-bold text-status-confirmado tabular-nums">{formatarEuro(totais.margemDJs)}</td>
              <td className="px-4 py-3 text-right font-bold text-accent tabular-nums">
                {formatarEuro(totais.margemTecs + totais.margemDJs + totais.margemEquip)}
              </td>
            </tr>
            {totais.margemEquip > 0 && (
              <tr className="border-t border-border/40 bg-surface-2/50">
                <td className="px-4 py-2 text-xs text-accent-muted italic" colSpan={3}>
                  + Equipamentos (não desagregado por cliente): {formatarEuro(totais.margemEquip)}
                </td>
                <td />
              </tr>
            )}
          </tfoot>
        </table>
      </div>
    </div>
  )
}
