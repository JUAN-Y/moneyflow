'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, Landmark, TrendingUp, CreditCard,
  HandCoins, Wallet, PiggyBank, Target, History,
  Bot, Check, Settings, HandHeart, ChevronLeft, ChevronDown, Tags, Upload
} from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

const navItems = [
  { href: '/dashboard',      label: 'Dashboard',     icon: LayoutDashboard },
  { href: '/cuentas',        label: 'Cuentas',       icon: Landmark },
  { href: '/conciliacion',   label: 'Reportes y conciliaciones', icon: Check },
  { href: '/ingresos',       label: 'Ingresos',      icon: TrendingUp },
  { href: '/gastos',         label: 'Gastos',        icon: CreditCard },
  { href: '/prestamos',      label: 'Préstamos',     icon: HandCoins },
  { href: '/deudas',         label: 'Deudas',        icon: Wallet },
  { href: '/por-cobrar',     label: 'Por cobrar',    icon: HandHeart },
  { href: '/presupuesto',    label: 'Presupuesto',   icon: PiggyBank },
  { href: '/metas',          label: 'Metas',         icon: Target },
  { href: '/historial',      label: 'Historial',     icon: History },
  { href: '/importar',       label: 'Importar',      icon: Upload },
  { href: '/moneyflow-ai',   label: 'MoneyFlow AI',  icon: Bot },
  { href: '/ajustes',        label: 'Ajustes',       icon: Settings },
]

const IN_ACCOUNTS = ['/conciliacion', '/ingresos', '/gastos', '/por-cobrar', '/prestamos', '/deudas']

export default function Sidebar() {
  const pathname = usePathname()
  const [choice, setCollapsed] = useState<boolean | null>(null)
  // En el celular empieza encogido
  const small = useSyncExternalStore(() => () => {}, () => window.innerWidth < 768, () => false)
  const collapsed = choice ?? small
  const inAccounts = pathname.startsWith('/cuentas')
  const [accountsOpen, setAccountsOpen] = useState(true)
  const onCategories = pathname === '/cuentas/categorias'

  return (
    <aside className={`relative flex flex-col bg-[#0f1923] border-r border-white/5 transition-all duration-300 ${collapsed ? 'w-12 md:w-16' : 'w-64'}`}>
      <div className="flex items-center gap-3 px-2 md:px-4 py-5 border-b border-white/5">
        <div className="w-8 h-8 rounded-lg bg-emerald-500 flex items-center justify-center font-bold text-white text-sm flex-shrink-0">M</div>
        {!collapsed && (
          <div>
            <p className="text-white font-bold text-sm leading-none">MoneyFlow</p>
            <p className="text-emerald-400 text-xs">DR</p>
          </div>
        )}
      </div>

      <nav className="flex-1 py-4 space-y-0.5 px-1 md:px-2 overflow-y-auto">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = (pathname === href || pathname.startsWith(href + '/')) && !(href === '/cuentas' && onCategories)
          const link = (
            <Link key={href} href={href}
              className={`flex items-center gap-3 px-2.5 md:px-3 py-2.5 rounded-lg text-sm transition-colors ${
                active ? 'bg-emerald-500/10 text-emerald-400 font-medium' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}>
              <Icon size={18} className="flex-shrink-0" />
              {!collapsed && <span>{label}</span>}
            </Link>
          )
          if (!collapsed && IN_ACCOUNTS.includes(href)) return null
          if (href !== '/cuentas') return link
          return (
            <div key={href}>
              <div className="relative">
                {link}
                {!collapsed && (
                  <button type="button" aria-label="Desplegar Cuentas" aria-expanded={accountsOpen} onClick={() => setAccountsOpen(!accountsOpen)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-white">
                    <ChevronDown size={16} className={`transition-transform ${accountsOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>
              {accountsOpen && !collapsed && IN_ACCOUNTS.map(h => {
                const { label, icon: SubIcon } = navItems.find(n => n.href === h)!
                return (
                  <Link key={h} href={h} className={`flex items-center gap-3 ml-6 mt-0.5 px-3 py-2 rounded-lg text-sm transition-colors ${pathname === h || pathname.startsWith(h + '/') ? 'bg-emerald-500/10 text-emerald-400 font-medium' : 'text-slate-400 hover:bg-white/5 hover:text-white'}`}>
                    <SubIcon size={16} className="flex-shrink-0" /> {label}
                  </Link>
                )
              })}
              {accountsOpen && !collapsed && (
                <Link href="/cuentas/categorias" className={`flex items-center gap-3 ml-6 mt-0.5 px-3 py-2 rounded-lg text-sm transition-colors ${onCategories ? 'bg-emerald-500/10 text-emerald-400 font-medium' : 'text-slate-400 hover:bg-white/5 hover:text-white'}`}>
                  <Tags size={16} className="flex-shrink-0" /> Categorías
                </Link>
              )}
            </div>
          )
        })}
      </nav>

      <button onClick={() => setCollapsed(!collapsed)}
        className="absolute -right-3 top-20 w-6 h-6 rounded-full bg-[#0f1923] border border-white/10 flex items-center justify-center text-slate-400 hover:text-white">
        <ChevronLeft size={12} className={`transition-transform ${collapsed ? 'rotate-180' : ''}`} />
      </button>
    </aside>
  )
}
