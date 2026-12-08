import { obterSessao } from '@/lib/sessao';
import { Cabecalho, Cartao } from '@/components/ui';
import { AtivarMFA } from '@/components/AtivarMFA';

export const metadata = { title: 'Segurança da conta' };

// Pagina do PROPRIO usuario sobre a conta dele. Nao e so admin: todo usuario
// loga aqui para ativar MFA se quiser (ou exigencia para admin, ver RPC
// _mfa_exigido_para_papel).
export default async function Seguranca() {
  const { perfil } = await obterSessao();
  const exigido = perfil.papel === 'admin';

  return (
    <div className="mx-auto max-w-2xl">
      <Cabecalho
        titulo="Segurança da conta"
        sub={`Logado como ${perfil.nome ?? perfil.email} (${perfil.papel}).`}
      />

      <Cartao titulo="Verificação em duas etapas (MFA)" className="mb-4">
        {exigido && (
          <p className="mb-3 rounded-md bg-atencao-50 px-3 py-2 text-sm text-atencao-800">
            <b>Recomendado para administradores.</b> Conta de admin tem acesso a folha de pagamento, lançamentos financeiros e cadastros — vale a proteção extra. Use um app autenticador (Google Authenticator, Authy, 1Password, Bitwarden).
          </p>
        )}
        <AtivarMFA />
      </Cartao>

      <Cartao titulo="Dica" className="text-sm text-concreto-600">
        A verificação em duas etapas pede, além da senha, um código de 6 dígitos que muda a cada 30 segundos no seu celular. Se alguém descobrir sua senha, ainda assim não entra sem o celular.
      </Cartao>
    </div>
  );
}
