import type { ReactNode } from 'react';
import Link from 'next/link';
import { exigirSuperadmin } from '@/lib/sessao';

export const metadata = { title: 'Painel da plataforma' };

// Layout separado do /(app). Mostra barra propria com indicacao visual
// de que se esta em modo superadmin (banner escuro no topo).
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await exigirSuperadmin();
  return (
    <div className="min-h-screen bg-concreto-50">
      <header className="bg-concreto-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-4">
            <Link href="/admin" className="text-sm font-semibold tracking-wide">
              CAD · Painel da plataforma
            </Link>
            <nav className="flex gap-3 text-sm">
              <Link href="/admin/tenants" className="text-concreto-200 hover:text-white">Tenants</Link>
              <Link href="/admin/rpcs" className="text-concreto-200 hover:text-white">RPCs</Link>
            </nav>
          </div>
          <Link href="/" className="text-xs text-concreto-300 hover:text-white">
            ← voltar ao sistema
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
