export const metadata = { title: 'Política de privacidade — CAD Gestão de Obras' };

export default function Privacidade() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-concreto-800">
      <a href="/" className="text-sm text-sinal-700 hover:underline">← voltar</a>
      <h1 className="mt-4 text-3xl font-extrabold">Política de privacidade</h1>
      <p className="mt-1 text-xs text-concreto-500">Versão vigente: 2026-12-01 · conforme Lei Geral de Proteção de Dados (Lei 13.709/2018)</p>

      <div className="prose mt-8 max-w-none space-y-4 text-sm leading-6">
        <h2 className="text-xl font-bold">1. Quem somos</h2>
        <p>
          <b>PROART Construções e Serviços de Engenharia LTDA</b>, operadora do software CAD Gestão de Obras. Este documento informa como coletamos, usamos e protegemos os dados pessoais.
        </p>

        <h2 className="text-xl font-bold">2. Papéis</h2>
        <p>
          <b>Controlador:</b> cada construtora (tenant) é controladora dos dados dos seus funcionários, obras e parceiros. A CAD é <b>operadora</b>, armazenando e processando conforme instruções do cliente.
        </p>

        <h2 className="text-xl font-bold">3. Dados coletados</h2>
        <ul className="ml-6 list-disc">
          <li><b>Do assinante:</b> nome, e-mail, telefone, CNPJ da empresa, dados de pagamento (processados pelo Asaas; não armazenamos cartão).</li>
          <li><b>De funcionários cadastrados no tenant:</b> nome, CPF, RG, endereço, dados bancários, biometria facial (quando habilitada), registros de ponto, contracheques. Esses dados são cadastrados pelo próprio tenant.</li>
          <li><b>De uso do sistema:</b> logs de acesso, IP, user agent, tabela de auditoria com ações mutáveis.</li>
        </ul>

        <h2 className="text-xl font-bold">4. Finalidade</h2>
        <p>
          Prestação do serviço de gestão de obras, folha de pagamento, controle de ponto, suprimentos, SST e financeiro para a construtora contratante. Dados não são usados para fins de marketing fora da relação contratual.
        </p>

        <h2 className="text-xl font-bold">5. Compartilhamento</h2>
        <p>
          Compartilhamos dados apenas com subprocessadores necessários à operação:
        </p>
        <ul className="ml-6 list-disc">
          <li><b>Supabase</b> (banco de dados + autenticação, região São Paulo)</li>
          <li><b>Netlify</b> (hospedagem da aplicação)</li>
          <li><b>Asaas</b> (gateway de pagamento) — apenas dados necessários à cobrança</li>
          <li><b>Resend</b> (envio de e-mails transacionais)</li>
          <li><b>Cloudflare R2</b> (backup criptografado)</li>
        </ul>

        <h2 className="text-xl font-bold">6. Direitos do titular</h2>
        <p>Você pode, a qualquer momento:</p>
        <ul className="ml-6 list-disc">
          <li>Confirmar o tratamento, acessar e corrigir dados</li>
          <li>Pedir anonimização ou eliminação dos dados desnecessários</li>
          <li>Pedir portabilidade (export em JSON)</li>
          <li>Revogar consentimento</li>
        </ul>
        <p>Para exercer, escreva para <a href="mailto:dpo@cad.eng.br" className="underline">dpo@cad.eng.br</a>. Respondemos em até 15 dias.</p>

        <h2 className="text-xl font-bold">7. Segurança</h2>
        <p>
          Usamos HTTPS obrigatório, criptografia em repouso no Supabase (AES-256), controle de acesso por função (RLS por tenant), 2FA opcional para administradores, rate limit em login e endpoints públicos, backup criptografado diário com retenção mínima de 90 dias.
        </p>

        <h2 className="text-xl font-bold">8. Retenção</h2>
        <p>
          Enquanto a assinatura está ativa, mantemos todos os dados. Após cancelamento, mantemos readonly por 60 dias para permitir reativação. Depois, dados pessoais são eliminados, exceto obrigações legais (ex.: contracheques pela legislação trabalhista brasileira — prazo 30 anos).
        </p>

        <h2 className="text-xl font-bold">9. Incidentes</h2>
        <p>
          Em caso de incidente de segurança que afete dados pessoais, comunicamos a ANPD e os titulares afetados em até 72 horas, conforme art. 48 da LGPD.
        </p>

        <h2 className="text-xl font-bold">10. DPO</h2>
        <p>
          Encarregado de dados: <a href="mailto:dpo@cad.eng.br" className="underline">dpo@cad.eng.br</a>.
        </p>
      </div>
    </article>
  );
}
