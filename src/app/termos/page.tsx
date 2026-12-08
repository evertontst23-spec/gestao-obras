export const metadata = { title: 'Termos de uso — CAD Gestão de Obras' };

// Versao: 2026-12-01
// IMPORTANTE: este e um template operacional, nao substitui revisao juridica.
// Antes do primeiro cliente pagante externo, faca passar por um advogado
// especializado em tecnologia + LGPD (ver secao 17 do doc de auditoria).
export default function Termos() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-concreto-800">
      <a href="/" className="text-sm text-sinal-700 hover:underline">← voltar</a>
      <h1 className="mt-4 text-3xl font-extrabold">Termos de uso</h1>
      <p className="mt-1 text-xs text-concreto-500">Versão vigente: 2026-12-01</p>

      <div className="prose mt-8 max-w-none space-y-4 text-sm leading-6">
        <h2 className="text-xl font-bold">1. Objeto</h2>
        <p>
          Este documento rege o uso do sistema <b>CAD Gestão de Obras</b>, software de gestão para construtoras disponibilizado pela <b>PROART Construções e Serviços de Engenharia LTDA</b>. Ao se cadastrar, você aceita integralmente estas condições.
        </p>

        <h2 className="text-xl font-bold">2. Conta e responsabilidade</h2>
        <p>
          Cada construtora (tenant) é uma conta independente, com seus próprios usuários, obras, funcionários e dados financeiros. O administrador do tenant é responsável por convidar sua equipe, atribuir perfis adequados e manter seus dados atualizados.
        </p>
        <p>
          Senhas são pessoais e intransferíveis. A proteção do acesso é responsabilidade do titular; recomendamos ativar a verificação em duas etapas em <code>/seguranca</code>.
        </p>

        <h2 className="text-xl font-bold">3. Assinatura e pagamento</h2>
        <p>
          Oferecemos 14 dias de teste gratuito ao criar a conta. Após esse período, para continuar usando o sistema, é necessário escolher um plano e cadastrar forma de pagamento. A cobrança é recorrente (mensal ou anual) via gateway Asaas, com emissão de nota fiscal.
        </p>
        <p>
          Em caso de atraso, o acesso passa a modo somente leitura por 15 dias; após esse prazo a conta é suspensa. Os dados permanecem recuperáveis por 60 dias.
        </p>

        <h2 className="text-xl font-bold">4. Uso apropriado</h2>
        <p>
          Você concorda em não usar o sistema para fins ilegais, não tentar burlar a segurança ou obter acesso indevido a dados de outros tenants. Tentativas de exploração podem levar à suspensão imediata da conta.
        </p>

        <h2 className="text-xl font-bold">5. Disponibilidade</h2>
        <p>
          Nos esforçamos para manter o sistema disponível 24x7, mas não garantimos ausência total de indisponibilidades. Interrupções programadas são comunicadas com antecedência.
        </p>

        <h2 className="text-xl font-bold">6. Dados</h2>
        <p>
          Os dados cadastrados no tenant pertencem à construtora assinante. Fazemos backup diário e mantemos cópias por pelo menos 7 dias. A construtora pode solicitar export completo a qualquer momento.
        </p>

        <h2 className="text-xl font-bold">7. Cancelamento</h2>
        <p>
          Você pode cancelar a assinatura a qualquer momento em <code>/conta/assinatura</code>. O acesso continua até o fim do período já pago. Após cancelamento, os dados ficam em modo readonly por 60 dias, depois são removidos em definitivo (salvo exigência legal).
        </p>

        <h2 className="text-xl font-bold">8. Alterações</h2>
        <p>
          Podemos atualizar estes termos. Alterações relevantes são comunicadas por e-mail com 30 dias de antecedência. Continuar usando o sistema após esse prazo significa aceitação da nova versão.
        </p>

        <h2 className="text-xl font-bold">9. Foro</h2>
        <p>
          Fica eleito o foro da Comarca de Recife/PE para dirimir quaisquer controvérsias oriundas deste contrato.
        </p>

        <p className="mt-10 border-t border-concreto-200 pt-4 text-xs text-concreto-500">
          Dúvidas? Fale conosco em <a href="mailto:contato@cad.eng.br" className="underline">contato@cad.eng.br</a>.
        </p>
      </div>
    </article>
  );
}
