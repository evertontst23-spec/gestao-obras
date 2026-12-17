import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { reais } from '@/lib/dominio';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { calcularRescisoes } from '@/lib/rescisoes';

export const metadata = { title: 'Simulação — rescisão sem adiantamento e 13º' };

/**
 * Simulação: e se o adiantamento de 18/12 e a 2ª parcela do 13º NÃO fossem pagos antes,
 * e tudo entrasse na rescisão? O valor da rescisão sobe exatamente o que deixou de ser pago antes.
 */
export default async function SimulacaoRescisoes() {
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const lista = (await calcularRescisoes(supabase)).filter((r) => r.status === 'a_pagar');
  const linhas = lista.map((r) => ({
    r,
    atual: r.liquido,
    adto: r.adiantamentoPago,
    dec2a: r.decimo2aPago,
    sim: Math.round((r.liquido + r.adiantamentoPago + r.decimo2aPago) * 100) / 100,
    encargos: r.fgts.mes + r.fgts.multa40,
  })).sort((a, b) => b.sim - a.sim);
  const s = (k: (l: (typeof linhas)[number]) => number) => linhas.reduce((t, l) => t + k(l), 0);

  return (
    <>
      <Cabecalho titulo="Simulação: rescisão sem adiantamento e sem 2ª parcela do 13º"
        sub="Quanto cada rescisão ficaria se o adiantamento de 18/12 e a 2ª parcela do 13º NÃO fossem pagos antes, entrando tudo no acerto da rescisão. É só simulação, não muda nenhum pagamento."
        acoes={<BotaoImprimir rotulo="Imprimir / PDF" />} />
      <AbasDP atual="resc-sim" />

      {!linhas.length ? <Vazio>Nenhuma rescisão lançada.</Vazio> : (<>
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <Cartao><div className="text-xs font-semibold uppercase text-concreto-500">Rescisões como estão hoje (Pix)</div>
            <div className="font-mono text-2xl font-bold">{reais(s((l) => l.atual))}</div>
            <div className="text-xs text-concreto-500">adiantamento e 13º pagos em 18/12 e abatidos</div></Cartao>
          <Cartao><div className="text-xs font-semibold uppercase text-concreto-500">+ O que deixaria de ser pago em 18/12</div>
            <div className="font-mono text-2xl font-bold text-atencao-800">{reais(s((l) => l.adto + l.dec2a))}</div>
            <div className="text-xs text-concreto-500">adiantamento {reais(s((l) => l.adto))} + 2ª parcela do 13º {reais(s((l) => l.dec2a))}</div></Cartao>
          <Cartao className="border-2 border-sinal-500"><div className="text-xs font-semibold uppercase text-sinal-800">Rescisões na simulação (Pix)</div>
            <div className="font-mono text-3xl font-bold text-sinal-700">{reais(s((l) => l.sim))}</div>
            <div className="text-xs text-concreto-500">custo total da CAD com FGTS e multa: <b>{reais(s((l) => l.sim + l.encargos))}</b></div></Cartao>
        </div>

        <Cartao titulo="Por funcionário">
          <div className="overflow-x-auto">
            <table className="tabela text-sm">
              <thead><tr>
                <th>Funcionário</th><th className="text-right">Rescisão hoje (Pix)</th><th className="text-right">+ Adiantamento</th><th className="text-right">+ 2ª parcela 13º</th>
                <th className="text-right">= Rescisão na simulação</th><th className="text-right">FGTS mês + multa 40%</th><th className="text-right">Custo total CAD</th>
              </tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.r.id}>
                    <td><div className="font-semibold">{l.r.nome}</div><div className="text-xs text-concreto-500">{l.r.funcao ?? ''}{l.adto + l.dec2a === 0 ? ' · não recebeu adiantamento nem 13º antes: não muda' : ''}</div></td>
                    <td className="text-right font-mono">{reais(l.atual)}</td>
                    <td className="text-right font-mono">{l.adto ? reais(l.adto) : '—'}</td>
                    <td className="text-right font-mono">{l.dec2a ? reais(l.dec2a) : '—'}</td>
                    <td className="text-right font-mono font-bold text-sinal-700">{reais(l.sim)}</td>
                    <td className="text-right font-mono">{reais(l.encargos)}</td>
                    <td className="text-right font-mono font-semibold">{reais(l.sim + l.encargos)}</td>
                  </tr>
                ))}
                <tr className="bg-concreto-50 font-bold">
                  <td>Total ({linhas.length})</td>
                  <td className="text-right font-mono">{reais(s((l) => l.atual))}</td>
                  <td className="text-right font-mono">{reais(s((l) => l.adto))}</td>
                  <td className="text-right font-mono">{reais(s((l) => l.dec2a))}</td>
                  <td className="text-right font-mono text-sinal-700">{reais(s((l) => l.sim))}</td>
                  <td className="text-right font-mono">{reais(s((l) => l.encargos))}</td>
                  <td className="text-right font-mono">{reais(s((l) => l.sim + l.encargos))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-3 space-y-1 text-xs text-concreto-500">
            <p><b>Como foi feita a conta:</b> o valor de hoje já tem o adiantamento e a 2ª parcela do 13º descontados. Se eles não fossem pagos em 18/12, esse desconto some e o 13º volta para dentro da rescisão. Por isso a rescisão sobe exatamente o que deixaria de ser pago antes.</p>
            <p>O 13º entra pelo valor líquido do contracheque (13º proporcional − 1ª parcela de 20/11 − INSS). O FGTS e a multa de 40% não mudam, porque o 13º já estava na base. O custo total da CAD também não muda: o dinheiro só sai em outra data, junto com a rescisão (prazo 28/12/2026).</p>
            <p>Valores aproximados. O valor exato do termo de rescisão (TRCT) é o da contabilidade.</p>
          </div>
        </Cartao>
      </>)}
    </>
  );
}
