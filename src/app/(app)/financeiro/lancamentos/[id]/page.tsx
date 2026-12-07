import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Campo, Cartao, Info, Selo } from '@/components/ui';
import { AbasFinanceiro } from '@/components/AbasFinanceiro';
import { FormBaixa, FormBoleto, FormComprovante } from '@/components/FormLancamento';
import { Botao, FormAcao } from '@/components/formulario';
import { CATEGORIAS_FIN, ORIGEM_LANC, codBM, codLanc, codOC, reais, situacaoLanc } from '@/lib/dominio';
import { data, dataHora, hojeISO } from '@/lib/formato';
import { cancelarLancamento, reprogramarLancamento, salvarJurosLancamento, salvarPixLancamento } from '../../acoes';

export const metadata = { title: 'Lançamento' };

export default async function Lancamento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await exigirPapel('admin', 'financeiro');
  const { data: l } = await supabase.from('lancamentos').select('*, obras(id, codigo, nome), fornecedores(nome, pix), ordens_compra(numero), boletins_medicao(numero), folhas(competencia), pagamentos(titulo), criador:criado_por(nome)').eq('id', id).maybeSingle();
  if (!l) notFound();
  const hoje = hojeISO();
  const s = situacaoLanc(l, hoje);
  const obra = l.obras as unknown as { id: string; codigo: string; nome: string } | null;
  const url = l.caminho ? (await supabase.storage.from('anexos').createSignedUrl(l.caminho, 3600)).data?.signedUrl : null;
  const urlComp = l.comprovante_caminho ? (await supabase.storage.from('anexos').createSignedUrl(l.comprovante_caminho, 3600)).data?.signedUrl : null;
  const urlBoleto = l.boleto_caminho ? (await supabase.storage.from('anexos').createSignedUrl(l.boleto_caminho, 3600)).data?.signedUrl : null;
  const oc = l.ordens_compra as unknown as { numero: number } | null, bm = l.boletins_medicao as unknown as { numero: number } | null, fol = l.folhas as unknown as { competencia: string } | null;

  return (
    <>
      <Cabecalho titulo={`${codLanc(l.numero)} — ${l.descricao}`} sub={<Selo cor={s.cor}>{s.rotulo}</Selo>} />
      <AbasFinanceiro atual="lanc" />
      <div className="grid gap-5 lg:grid-cols-3">
        <Cartao titulo="Dados" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            <Info rotulo="Tipo">{l.tipo === 'receita' ? 'A receber' : 'A pagar'}</Info>
            <Info rotulo="Categoria">{CATEGORIAS_FIN[l.categoria]}</Info>
            <Info rotulo="Valor">
              {Number(l.juros ?? 0) > 0 ? (
                <div className="space-y-0.5 leading-tight">
                  <div className={`font-mono text-sm text-concreto-600`}>Original: {reais(l.valor)}</div>
                  <div className="font-mono text-sm text-atencao-800">Juros: + {reais(l.juros)}</div>
                  <div className={`font-mono text-lg font-bold ${l.tipo === 'receita' ? 'text-ok-700' : 'text-atraso-700'}`}>Total: {reais(Number(l.valor) + Number(l.juros))}</div>
                </div>
              ) : (
                <span className={`font-mono text-lg font-bold ${l.tipo === 'receita' ? 'text-ok-700' : 'text-atraso-700'}`}>{reais(l.valor)}</span>
              )}
            </Info>
            <Info rotulo="Obra">{obra ? <Link className="link" href={`/obras/${obra.id}/financeiro`}>{obra.codigo} — {obra.nome}</Link> : 'Administração central'}</Info>
            <Info rotulo={l.tipo === 'receita' ? 'Pagador' : 'Fornecedor'}>{(l.fornecedores as unknown as { nome: string } | null)?.nome ?? l.favorecido ?? '—'}</Info>
            <Info rotulo="Documento">{l.documento_numero ?? '—'}</Info>
            <Info rotulo="Competência">{data(l.competencia)}</Info>
            <Info rotulo="Vencimento">{data(l.vencimento)}</Info>
            <Info rotulo="Origem">{ORIGEM_LANC[l.origem]}{oc && <> — <Link className="link" href={`/suprimentos/ordens/${l.oc_id}`}>{codOC(oc.numero)}</Link></>}{bm && <> — <Link className="link" href={`/financeiro/medicoes/${l.bm_id}`}>{codBM(bm.numero)}</Link></>}{l.pagamento_id && <> — <Link className="link" href={`/dp/pagamentos/${l.pagamento_id}`}>{(l.pagamentos as unknown as { titulo: string } | null)?.titulo ?? 'pagamento'}</Link></>}{fol && <> — <Link className="link" href={`/dp/folha?mes=${fol.competencia.slice(0, 7)}`}>folha {fol.competencia.slice(5, 7)}/{fol.competencia.slice(0, 4)}</Link></>}</Info>
            {l.status === 'liquidado' && <>
              <Info rotulo={l.tipo === 'receita' ? 'Recebido em' : 'Pago em'}>{data(l.liquidado_em)}</Info>
              <Info rotulo="Valor baixado"><span className="font-mono">{reais(l.valor_liquidado)}</span></Info>
              <Info rotulo="Forma">{l.forma_pagamento ?? '—'}</Info></>}
            {l.status === 'cancelado' && <Info rotulo="Motivo do cancelamento">{l.motivo_cancelamento}</Info>}
            <Info rotulo="Lançado">{dataHora(l.criado_em)}{(l.criador as unknown as { nome: string } | null)?.nome ? ` por ${(l.criador as unknown as { nome: string }).nome}` : ' automaticamente'}</Info>
            {url && <Info rotulo="Documento / comprovante"><a className="link" href={url} target="_blank">Abrir arquivo</a></Info>}
            {urlBoleto && <Info rotulo="Boleto"><a className="link" href={urlBoleto} target="_blank">Abrir boleto</a>
              <div className="text-xs text-concreto-500">anexado em {dataHora(l.boleto_em)}</div></Info>}
            {urlComp && <Info rotulo="Comprovante de pagamento"><a className="link" href={urlComp} target="_blank">Abrir comprovante</a>
              <div className="text-xs text-concreto-500">anexado em {dataHora(l.comprovante_em)}</div></Info>}
          </div>
          {Array.isArray(l.itens) && l.itens.length > 0 && (
            <div className="mt-5 border-t border-concreto-200 pt-4">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-concreto-500">O que compõe este valor — {l.itens.length} ite{l.itens.length === 1 ? 'm' : 'ns'}</div>
              <div className="overflow-x-auto rounded-md border border-concreto-200">
                <table className="tabela text-sm">
                  <thead><tr>
                    <th>Data</th><th>Item</th><th className="text-right">Qtd</th>
                    <th className="text-right">Valor</th><th>Forma</th><th>Recebedor</th>
                  </tr></thead>
                  <tbody>
                    {(l.itens as Array<{ data?: string; item?: string; quantidade?: number; valor?: number; forma?: string; recebedor?: string | null }>).map((it, i) => (
                      <tr key={i}>
                        <td className="whitespace-nowrap text-xs">{it.data ? data(it.data) : '—'}</td>
                        <td>{it.item ?? '—'}</td>
                        <td className="text-right font-mono text-xs">{it.quantidade ?? '—'}</td>
                        <td className="text-right font-mono">{reais(Number(it.valor ?? 0))}</td>
                        <td className="text-xs">{it.forma ?? '—'}</td>
                        <td className="text-xs">{it.recebedor ?? '—'}</td>
                      </tr>))}
                    <tr className="bg-concreto-50 font-semibold">
                      <td colSpan={3}>Total</td>
                      <td className="text-right font-mono">{reais((l.itens as Array<{ valor?: number }>).reduce((s, it) => s + Number(it.valor ?? 0), 0))}</td>
                      <td colSpan={2}></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>)}
          {l.observacoes && !(Array.isArray(l.itens) && l.itens.length > 0) && (
            <div className="mt-5 border-t border-concreto-200 pt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-concreto-500">Detalhes do lançamento</div>
              <div className="whitespace-pre-wrap text-sm text-concreto-800">{l.observacoes}</div>
            </div>)}
        </Cartao>
        {l.status === 'liquidado' && (
          <Cartao titulo={l.comprovante_caminho ? 'Trocar comprovante de pagamento' : 'Anexar comprovante de pagamento'} className={`h-fit ${l.comprovante_caminho ? '' : 'border-2 border-sinal-500'}`}>
            <FormComprovante id={l.id} temComprovante={!!l.comprovante_caminho} />
          </Cartao>)}
        {l.status === 'aberto' && (
          <div className="space-y-5">
            <Cartao titulo={l.boleto_caminho ? 'Trocar boleto' : 'Anexar boleto'} className={`h-fit ${l.boleto_caminho ? '' : l.tipo === 'despesa' ? 'border-2 border-atencao-400' : ''}`}>
              <FormBoleto id={l.id} temBoleto={!!l.boleto_caminho} />
            </Cartao>
            <Cartao titulo="Juros / multa por atraso" className={Number(l.juros ?? 0) > 0 ? 'border-2 border-atencao-400' : ''}>
              <FormAcao acao={salvarJurosLancamento} className="space-y-3"><input type="hidden" name="id" value={l.id} />
                <Campo rotulo="Valor dos juros ou multa" dica={Number(l.juros ?? 0) > 0
                  ? `Total a pagar: ${reais(Number(l.valor) + Number(l.juros))} (original ${reais(l.valor)} + juros ${reais(l.juros)})`
                  : 'Pagou atrasado e teve multa ou juros? Informe aqui. O sistema soma ao valor original.'}>
                  <input name="juros" inputMode="decimal" defaultValue={Number(l.juros ?? 0) > 0 ? String(l.juros).replace('.', ',') : ''}
                    placeholder="0,00 (deixe em branco para remover)" className="entrada" />
                </Campo>
                <Botao variante="secundario">{Number(l.juros ?? 0) > 0 ? 'Atualizar juros' : 'Registrar juros / multa'}</Botao>
              </FormAcao>
            </Cartao>
            {l.tipo === 'despesa' && (
              <Cartao titulo="Chave Pix (para a planilha do C6)">
                <FormAcao acao={salvarPixLancamento} className="space-y-3"><input type="hidden" name="id" value={l.id} />
                  <Campo rotulo="Chave Pix" dica={(l.fornecedores as unknown as { pix: string | null } | null)?.pix && !l.pix ? `Sem chave própria — usa a do fornecedor: ${(l.fornecedores as unknown as { pix: string }).pix}` : 'CPF/CNPJ, celular, e-mail ou chave aleatória. Usada ao exportar esta conta para o C6.'}>
                    <input name="pix" defaultValue={l.pix ?? ''} className="entrada" placeholder="chave Pix do favorecido" /></Campo>
                  <Botao variante="secundario">Salvar chave Pix</Botao></FormAcao>
              </Cartao>)}
            <Cartao titulo={l.tipo === 'receita' ? 'Registrar recebimento' : 'Registrar pagamento'}><FormBaixa id={l.id} tipo={l.tipo} valor={Number(l.valor) + Number(l.juros ?? 0)} hoje={hoje} /></Cartao>
            <Cartao titulo="Alterar vencimento">
              <FormAcao acao={reprogramarLancamento} className="space-y-3"><input type="hidden" name="id" value={l.id} />
                <Campo rotulo="Novo vencimento"><input type="date" name="vencimento" required className="entrada" /></Campo>
                <Campo rotulo="Motivo"><input name="motivo" required minLength={5} className="entrada" /></Campo>
                <Botao variante="secundario">Alterar</Botao></FormAcao>
            </Cartao>
            {l.origem !== 'oc' && l.origem !== 'bm' && (
              <Cartao titulo="Cancelar">
                <FormAcao acao={cancelarLancamento} className="space-y-3"><input type="hidden" name="id" value={l.id} />
                  <Campo rotulo="Motivo"><input name="motivo" required minLength={5} className="entrada" /></Campo>
                  <Botao variante="perigo">Cancelar lançamento</Botao></FormAcao>
              </Cartao>)}
          </div>)}
      </div>
    </>
  );
}
