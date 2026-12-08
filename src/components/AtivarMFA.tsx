'use client';
import { useEffect, useState } from 'react';
import { criarClienteNavegador } from '@/lib/supabase/client';

type Estado = 'carregando' | 'ativa' | 'inativa' | 'enrolling' | 'verificando' | 'erro';

// Componente de enrollment MFA via Supabase Auth TOTP.
// Usa a API nativa do @supabase/supabase-js (auth.mfa.enroll / verify / unenroll).
// Precisa ter MFA habilitado no Supabase Dashboard (Auth -> Providers -> MFA).
// Se a tela aparecer so com 'carregando' -> significa que o projeto nao tem
// MFA habilitado; o botao exibe mensagem explicando.
export function AtivarMFA() {
  const sb = criarClienteNavegador();
  const [estado, setEstado] = useState<Estado>('carregando');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [segredo, setSegredo] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => { void checarEstado(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function checarEstado() {
    setErro(null);
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) { setEstado('erro'); setErro(error.message); return; }
    const totp = (data?.totp ?? []).find((f: { status: string }) => f.status === 'verified');
    setEstado(totp ? 'ativa' : 'inativa');
  }

  async function iniciar() {
    setErro(null); setEstado('enrolling');
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'App autenticador' });
    if (error || !data) { setEstado('inativa'); setErro(error?.message ?? 'nao foi possivel iniciar MFA'); return; }
    setFactorId(data.id);
    setQr(data.totp.qr_code);
    setSegredo(data.totp.secret);
  }

  async function verificar() {
    if (!factorId) return;
    setErro(null); setEstado('verificando');
    const { data: desafio, error: eC } = await sb.auth.mfa.challenge({ factorId });
    if (eC || !desafio) { setEstado('enrolling'); setErro(eC?.message ?? 'nao foi possivel criar desafio'); return; }
    const { error } = await sb.auth.mfa.verify({ factorId, challengeId: desafio.id, code: codigo.trim() });
    if (error) { setEstado('enrolling'); setErro(error.message); return; }
    setFactorId(null); setQr(null); setSegredo(null); setCodigo('');
    await checarEstado();
  }

  async function desativar() {
    if (!confirm('Tem certeza? Voce ficara sem a protecao extra de 2FA.')) return;
    setErro(null);
    const { data } = await sb.auth.mfa.listFactors();
    const totp = (data?.totp ?? []).find((f: { status: string; id: string }) => f.status === 'verified');
    if (!totp) { await checarEstado(); return; }
    const { error } = await sb.auth.mfa.unenroll({ factorId: totp.id });
    if (error) { setErro(error.message); return; }
    await checarEstado();
  }

  if (estado === 'carregando') return <div className="text-sm text-concreto-500">Verificando...</div>;

  if (estado === 'erro') return (
    <div className="rounded-md bg-atraso-50 px-3 py-2 text-sm text-atraso-700">
      <b>Nao foi possivel verificar MFA:</b> {erro}
      <div className="mt-1 text-xs">Se a mensagem fala em "MFA not enabled", o administrador precisa habilitar MFA no painel do Supabase (Auth &gt; Providers &gt; MFA).</div>
    </div>
  );

  if (estado === 'ativa') return (
    <div className="space-y-2">
      <div className="rounded-md bg-sinal-50 px-3 py-2 text-sm text-sinal-800">
        <b>Protecao em duas etapas ativa.</b> Voce vai precisar do app autenticador ao fazer login.
      </div>
      <button onClick={desativar} className="text-xs text-atraso-700 underline">
        Desativar (nao recomendado)
      </button>
    </div>
  );

  if (estado === 'inativa') return (
    <div className="space-y-3">
      <button onClick={iniciar} className="rounded-md bg-sinal-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sinal-600">
        Ativar verificacao em duas etapas
      </button>
      {erro && <div className="text-sm text-atraso-700">{erro}</div>}
    </div>
  );

  // estado === 'enrolling' ou 'verificando'
  return (
    <div className="space-y-4">
      <p className="text-sm text-concreto-700">
        <b>Passo 1:</b> abra seu app autenticador (Google Authenticator, Authy, 1Password, Bitwarden) e escaneie o QR Code abaixo:
      </p>
      {qr && <img src={qr} alt="QR Code" className="mx-auto h-48 w-48 rounded border border-concreto-200 bg-white p-2" />}
      {segredo && (
        <details className="text-xs text-concreto-600">
          <summary className="cursor-pointer">Nao consegue escanear? Digite o codigo manualmente</summary>
          <code className="mt-1 block break-all rounded bg-concreto-100 p-2">{segredo}</code>
        </details>
      )}
      <p className="text-sm text-concreto-700">
        <b>Passo 2:</b> digite o codigo de 6 digitos que o app mostrou:
      </p>
      <div className="flex gap-2">
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="000000"
          className="w-32 rounded-md border border-concreto-300 bg-superficie px-3 py-2 text-center font-mono text-lg"
        />
        <button
          onClick={verificar}
          disabled={codigo.length !== 6 || estado === 'verificando'}
          className="rounded-md bg-sinal-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sinal-600 disabled:opacity-50"
        >
          {estado === 'verificando' ? 'Verificando...' : 'Confirmar'}
        </button>
      </div>
      {erro && <div className="text-sm text-atraso-700">{erro}</div>}
    </div>
  );
}
