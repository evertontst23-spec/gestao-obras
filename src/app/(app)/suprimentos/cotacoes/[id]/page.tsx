import { SeloLocacao } from '@/components/Locacao';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { obterSessao } from '@/lib/sessao';
import { Cabecalho, Cartao, Campo, Info, Selo } from '@/components/ui';
import { FormAcao, Botao } from '@/components/formulario';
import { EnvioWhatsApp } from '@/components/EnvioWhatsApp';
import { LeitorProposta } from '@/components/LeitorProposta';
import { PrecosItens } from '@/components/PrecosItens';
import { UploadArquivo } from '@/components/UploadArquivo';
import { anexarArquivoProposta, tirarItensCotacao, cancelarCotacao, decidirCotacao, enviarAprovacao, excluirCotacao, excluirProposta, reabrirCotacao, salvarProposta, voltarCorrecao, apagarCotacaoDeVez } from '../../acoes';
import { FORMA_PAGAMENTO, STATUS_COTACAO, codCot, reais } from '@/lib/dominio';
import { data, dataHora, num } from '@/lib/formato';

export default async function DetalheCotacao({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, perfil } = await obterSessao();
  const { data: c } = await supabase.from('v_cotacoes').select('*').eq('id', id).maybeSingle();
  if (!c) notFound();
  const [{ data: itens }, { data: props }, { data: precos }, { data: forns }] = await Promise.all([
    supabase.from('cotacao_itens').select('*, solicitacao_itens!cotacao_itens_solicitacao_item_id_fkey(modalidade, locacao_inicio, locacao_fim, data_necessidade)').eq('cotacao_id', id).is('removido_em', null).order('descricao'),
    supabase.from('cotacao_propostas').select('*, fornecedores(nome, telefone)').eq('cotacao_id', id).order('valor_total'),
    supabase.from('cotacao_precos').select('*, cotacao_propostas!inner(cotacao_id)').eq('cotacao_propostas.cotacao_id', id),
    supabase.from('fornecedores').select('id, nome, categoria, telefone').eq('ativo', true).order('nome'),
  ]);
  const ps = props ?? [];
  const { data: retirados } = await supabase.from('cotacao_itens').select('id, descricao, quantidade, unidade, removido_em').eq('cotacao_id', id).not('removido_em', 'is', null).order('removido_em');
  const { data: envios } = await supabase.from('cotacao_envios').select('id, telefone, enviado_em, fornecedores(nome), perfis(nome)').eq('cotacao_id', id).order('enviado_em', { ascending: false });
  const anexos = ps.map((p) => p.anexo_caminho).filter(Boolean) as string[];
  const { data: urlsAnexo } = anexos.length ? await supabase.storage.from('anexos').createSignedUrls(anexos, 3600) : { data: [] };
  const urlAnexo = new Map((urlsAnexo ?? []).map((u) => [u.path, u.signedUrl]));
  const necessidades = (itens ?? []).map((i) => (i.solicitacao_itens as unknown as { data_necessidade?: string } | null)?.data_necessidade).filter(Boolean) as string[];
  const prazoObra = necessidades.length ? data(necessidades.sort()[0]) : null;
  const SelForma = ({ v }: { v?: string | null }) => (
    <select name="forma" required defaultValue={v ?? ''} className="entrada"><option value="">Escolher…</option>
      {Object.entries(FORMA_PAGAMENTO).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select>);
  const preco = new Map((precos ?? []).map((p) => [`${p.proposta_id}:${p.cotacao_item_id}`, Number(p.preco_unitario)]));
  const menorItem = new Map<string, number>();
  (itens ?? []).forEach((i) => { const vs = ps.map((p) => preco.get(`${p.id}:${i.id}`)).filter((v): v is number => v !== undefined); if (vs.length) menorItem.set(i.id, Math.min(...vs)); });
  const comprador = perfil.papel === 'compras' || perfil.papel === 'admin';
  const { data: par } = await supabase.from('compras_parametros').select('limite_coordenador').maybeSingle();
  const limite = Number(par?.limite_coordenador ?? 0);
  const dentroLimite = Number(c.valor_escolhido ?? 0) <= limite;
  const podeAprovar = perfil.papel === 'admin' || (!!perfil.coordenador_compras && dentroLimite);
  const { data: exc } = await supabase.from('cotacoes_excluidas').select('motivo, excluida_em, perfis(nome)').eq('cotacao_id', id).maybeSingle();
  const aberta = c.status === 'em_cotacao' && !exc;
  const nomeForn = (p: (typeof ps)[number]) => (p.fornecedores as unknown as { nome: string })?.nome;

  return (
    <>
      <Cabecalho titulo={`Cotação ${codCot(c.numero)}`}
        sub={<span className="flex flex-wrap items-center gap-2">{c.obra_codigo ? `${c.obra_codigo} — ${c.obra_nome}` : 'Reposição do depósito central'}
          <Selo cor={STATUS_COTACAO[c.status].cor}>{STATUS_COTACAO[c.status].rotulo}</Selo>
          {c.oc_id && <Link href={`/suprimentos/ordens/${c.oc_id}`} className="link">ver ordem de compra →</Link>}</span>} />

      {exc && <p className="mb-4 rounded-md border-2 border-atraso-500 bg-atraso-50 px-4 py-3 text-sm text-atraso-700"><b>Cotação excluída</b> por {(exc.perfis as unknown as { nome: string })?.nome ?? '—'} em {dataHora(exc.excluida_em)} — motivo: {exc.motivo}. Os itens voltaram para a fila de cotação; este registro fica só no histórico.</p>}

      {c.justificativa_estoque && <p className="mb-4 rounded-md bg-atencao-50 px-4 py-2 text-sm text-atencao-700"><b>Compra com estoque existente — justificativa:</b> {c.justificativa_estoque}</p>}

      <Cartao titulo="Mapa de cotação" className="mb-5">
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead><tr><th>Item</th><th className="text-right">Qtd.</th>
              {ps.map((p) => <th key={p.id} className={`text-right ${p.id === c.proposta_escolhida_id ? 'bg-ok-50' : ''}`}>{nomeForn(p)}<div className="font-normal normal-case">{p.prazo_entrega_dias} dia(s) • {p.forma_pagamento ? FORMA_PAGAMENTO[p.forma_pagamento] : 'forma ?'}{p.condicao_pagamento ? ` • ${p.condicao_pagamento}` : ''}</div>
                {p.anexo_caminho && urlAnexo.get(p.anexo_caminho) && <a href={urlAnexo.get(p.anexo_caminho) ?? undefined} target="_blank" rel="noreferrer" className="font-normal normal-case text-sinal-700 underline">📎 proposta do fornecedor</a>}</th>)}</tr></thead>
            <tbody>
              {(itens ?? []).map((i) => (
                <tr key={i.id}>
                  <td>{i.descricao}<SeloLocacao i={(i.solicitacao_itens ?? {}) as { modalidade?: string }} />{Number(i.estoque_no_momento) > 0 && <div className="text-[11px] font-semibold text-atencao-700">estoque no momento: {num(i.estoque_no_momento)}</div>}</td>
                  <td className="whitespace-nowrap text-right font-mono">{num(i.quantidade, 3)} {i.unidade}</td>
                  {ps.map((p) => { const v = preco.get(`${p.id}:${i.id}`); const melhor = v !== undefined && v === menorItem.get(i.id) && ps.length > 1;
                    return <td key={p.id} className={`whitespace-nowrap text-right font-mono ${melhor ? 'font-bold text-ok-700' : ''}`}>{v === undefined ? '—' : <>{reais(v)}<div className="text-[11px] text-concreto-500">{reais(v * Number(i.quantidade))}</div></>}</td>; })}
                </tr>))}
              {ps.length > 0 && <tr className="bg-concreto-50"><td colSpan={2} className="font-semibold">Frete</td>{ps.map((p) => <td key={p.id} className="text-right font-mono">{reais(p.frete)}</td>)}</tr>}
              {ps.length > 0 && ps.some((p) => Number(p.desconto) > 0) && <tr className="bg-concreto-50"><td colSpan={2} className="font-semibold text-ok-700">Desconto</td>{ps.map((p) => <td key={p.id} className="text-right font-mono text-ok-700">{Number(p.desconto) > 0 ? `−${reais(p.desconto)}` : '—'}</td>)}</tr>}
              {ps.length > 0 && <tr className="bg-concreto-50 font-bold"><td colSpan={2}>TOTAL</td>{ps.map((p) => <td key={p.id} className={`text-right font-mono ${Number(p.valor_total) === Number(c.menor_valor) ? 'text-ok-700' : ''}`}>{reais(p.valor_total)}</td>)}</tr>}
            </tbody>
          </table>
          {!ps.length && <p className="mt-2 text-sm text-concreto-500">Nenhuma proposta registrada ainda.</p>}
        </div>
      </Cartao>

      {comprador && aberta && (
        <Cartao titulo="📲 Pedir cotação ao fornecedor pelo WhatsApp" className="mb-5">
          <EnvioWhatsApp cotacao={id} codigo={codCot(c.numero)} obra={c.obra_nome ?? 'Depósito central'} prazo={prazoObra}
            itens={(itens ?? []).map((i) => ({ descricao: i.descricao, quantidade: Number(i.quantidade), unidade: i.unidade }))}
            fornecedores={(forns ?? []).map((f) => ({ id: f.id, nome: f.nome, telefone: f.telefone }))} linkPdf={`/suprimentos/cotacoes/${id}/pedido`} />
          {(envios?.length ?? 0) > 0 && (
            <div className="mt-3 border-t border-concreto-100 pt-2 text-xs text-concreto-600"><b>Enviado para:</b>{' '}
              {envios!.map((e) => `${(e.fornecedores as unknown as { nome: string } | null)?.nome ?? (e.telefone ? `+${e.telefone}` : 'contato escolhido no WhatsApp')} (${dataHora(e.enviado_em)})`).join(' • ')}</div>)}
          <p className="mt-2 text-xs text-concreto-500">Quando o fornecedor responder, envie o PDF ou a foto do orçamento no quadro de leitura automática abaixo — ou lance à mão.</p>
        </Cartao>)}

      {comprador && aberta && (
        <Cartao titulo="📄 Proposta do fornecedor por PDF ou foto (leitura automática)" className="mb-5 border-2 border-sinal-400">
          <LeitorProposta cotacao={id} itens={(itens ?? []).map((i) => ({ id: i.id, descricao: i.descricao, quantidade: Number(i.quantidade), unidade: i.unidade }))}
            fornecedores={(forns ?? []).map((f) => ({ id: f.id, nome: f.nome }))} />
        </Cartao>)}

      <div className="grid gap-5 lg:grid-cols-2">
        {comprador && aberta && (
          <Cartao titulo="Registrar proposta de fornecedor (manual)">
            <FormAcao acao={salvarProposta} limparAoConcluir className="space-y-3">
              <input type="hidden" name="cotacao_id" value={id} />
              <Campo rotulo="Fornecedor"><select name="fornecedor_id" required className="entrada"><option value="">Selecionar…</option>
                {forns?.map((f) => <option key={f.id} value={f.id}>{f.nome}{f.categoria ? ` — ${f.categoria}` : ''}</option>)}</select></Campo>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Campo rotulo="Prazo (dias)"><input name="prazo" required inputMode="numeric" className="entrada" /></Campo>
                <Campo rotulo="Frete (R$)"><input name="frete" inputMode="decimal" defaultValue="0" className="entrada" /></Campo>
                <Campo rotulo="Desconto (R$)"><input name="desconto" inputMode="decimal" defaultValue="0" className="entrada" /></Campo>
                <Campo rotulo="Forma de pagamento *"><SelForma /></Campo>
                <Campo rotulo="Condição / parcelas"><input name="condicao" className="entrada" placeholder="à vista, 28 dias, 3x" /></Campo>
              </div>
              <PrecosItens itens={(itens ?? []).map((i) => ({ id: i.id, descricao: i.descricao, quantidade: Number(i.quantidade), unidade: i.unidade }))} />
              <Campo rotulo="Observações"><input name="observacoes" className="entrada" /></Campo>
              <Botao>Salvar proposta</Botao>
              <p className="text-xs text-concreto-500">Fornecedor novo? <Link href="/cadastros/fornecedores" className="link">Cadastre aqui</Link>.</p>
            </FormAcao>
          </Cartao>
        )}

        {comprador && aberta && ps.length > 0 && (
          <Cartao titulo="Propostas registradas — corrigir ou excluir" className="lg:col-span-2">
            <div className="space-y-2">{ps.map((p) => (
              <details key={p.id} className="rounded-md border border-concreto-200">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-3 py-2">
                  <b className="flex-1">{nomeForn(p)}</b><span className="font-mono font-bold">{reais(p.valor_total)}</span>
                  {p.anexo_caminho ? <span className="text-xs text-ok-700">📎 com PDF/foto</span> : <span className="text-xs text-atencao-800">sem PDF/foto</span>}
                  <span className="text-xs font-semibold text-sinal-700">✎ corrigir / anexar</span>
                </summary>
                <div className="space-y-3 border-t border-concreto-100 p-3">
                  <FormAcao acao={salvarProposta} className="space-y-2">
                    <input type="hidden" name="cotacao_id" value={id} /><input type="hidden" name="fornecedor_id" value={p.fornecedor_id} />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      <Campo rotulo="Prazo (dias)"><input name="prazo" required inputMode="numeric" defaultValue={p.prazo_entrega_dias} className="entrada" /></Campo>
                      <Campo rotulo="Frete (R$)"><input name="frete" inputMode="decimal" defaultValue={Number(p.frete).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} className="entrada" /></Campo>
                      <Campo rotulo="Desconto (R$)"><input name="desconto" inputMode="decimal" defaultValue={Number(p.desconto ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} className="entrada" /></Campo>
                      <Campo rotulo="Forma de pagamento *"><SelForma v={p.forma_pagamento} /></Campo>
                      <Campo rotulo="Condição / parcelas"><input name="condicao" defaultValue={p.condicao_pagamento ?? ''} className="entrada" /></Campo>
                    </div>
                    <PrecosItens itens={(itens ?? []).map((i) => ({ id: i.id, descricao: i.descricao, quantidade: Number(i.quantidade), unidade: i.unidade }))}
                      iniciais={Object.fromEntries((itens ?? []).filter((i) => preco.has(`${p.id}:${i.id}`)).map((i) => [i.id, String(preco.get(`${p.id}:${i.id}`)).replace('.', ',')]))} />
                    <input type="hidden" name="observacoes" value={p.observacoes ?? ''} />
                    <Botao variante="secundario">Salvar correção</Botao>
                  </FormAcao>
                  <div className="rounded-md bg-concreto-50 p-2">
                    <div className="mb-1 text-xs font-bold uppercase tracking-wide text-concreto-600">📎 PDF ou foto do orçamento do fornecedor</div>
                    {p.anexo_caminho && urlAnexo.get(p.anexo_caminho) && <a href={urlAnexo.get(p.anexo_caminho) ?? undefined} target="_blank" rel="noreferrer" className="link mb-2 block text-sm">Abrir o arquivo anexado</a>}
                    <UploadArquivo pasta={`sup/cot/${id}`} acao={anexarArquivoProposta} rotuloBotao={p.anexo_caminho ? 'Trocar arquivo' : 'Anexar arquivo'}>
                      <input type="hidden" name="proposta_id" value={p.id} /><input type="hidden" name="cotacao_id" value={id} />
                    </UploadArquivo>
                  </div>
                  <FormAcao acao={excluirProposta}>
                    <input type="hidden" name="cotacao_id" value={id} /><input type="hidden" name="proposta_id" value={p.id} />
                    <Botao variante="perigo">Excluir esta proposta</Botao>
                  </FormAcao>
                </div>
              </details>))}</div>
          </Cartao>
        )}

        {comprador && aberta && (itens?.length ?? 0) > 1 && (
          <details className="rounded-lg border border-concreto-200 bg-superficie text-sm lg:col-span-2">
            <summary className="cursor-pointer px-4 py-3 font-semibold text-sinal-700">↩ Tirar itens desta cotação (voltam para a fila, sem cancelar a cotação)</summary>
            <FormAcao acao={tirarItensCotacao} className="space-y-2 border-t border-concreto-100 p-4">
              <input type="hidden" name="cotacao_id" value={id} />
              <p className="text-xs text-concreto-600">Marque o que entrou sem querer. Esses itens voltam para “Itens aguardando cotação” e podem entrar em outra cotação; os preços já digitados deles saem das propostas.</p>
              {(itens ?? []).map((i) => (
                <label key={i.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-concreto-50">
                  <input type="checkbox" name="itens" value={i.id} className="h-5 w-5 accent-sinal-500" />
                  <span className="flex-1">{i.descricao}</span><span className="font-mono text-xs">{num(i.quantidade, 3)} {i.unidade}</span>
                </label>))}
              <div className="flex flex-wrap gap-2"><input name="motivo" placeholder="Motivo (opcional)" className="entrada min-w-0 flex-1" /><Botao variante="secundario">Voltar marcados para a fila</Botao></div>
            </FormAcao>
          </details>)}

        {(retirados?.length ?? 0) > 0 && (
          <p className="text-xs text-concreto-500 lg:col-span-2"><b>Retirados desta cotação (voltaram para a fila):</b> {retirados!.map((r) => `${r.descricao} (${num(r.quantidade, 3)} ${r.unidade})`).join(' • ')}</p>)}

        {comprador && aberta && ps.length > 0 && (
          <Cartao titulo="Escolher a proposta e aprovar">
            <p className="mb-3 rounded bg-concreto-50 px-3 py-2 text-xs text-concreto-700">Até <b>{reais(limite)}</b> quem aprova é o <b>coordenador de compras</b> (sem passar pela diretoria). Acima disso, só a diretoria.</p>
            <FormAcao acao={enviarAprovacao} className="space-y-3">
              <input type="hidden" name="cotacao_id" value={id} />
              <div className="space-y-2">{ps.map((p, k) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-md border border-concreto-200 p-3 has-[:checked]:border-sinal-500 has-[:checked]:bg-sinal-50">
                  <input type="radio" name="proposta_id" value={p.id} defaultChecked={k === 0} className="h-5 w-5 accent-sinal-500" />
                  <span className="flex-1"><b>{nomeForn(p)}</b><span className="block text-xs text-concreto-500">{p.prazo_entrega_dias} dia(s) • {p.forma_pagamento ? FORMA_PAGAMENTO[p.forma_pagamento] : 'forma de pagamento não informada'}{p.condicao_pagamento ? ` • ${p.condicao_pagamento}` : ''}</span></span>
                  <span className="font-mono font-bold">{reais(p.valor_total)}</span>{k === 0 && <Selo cor="bg-ok-50 text-ok-700">menor</Selo>}
                </label>))}</div>
              <Campo rotulo="Justificativa (obrigatória se não for a de menor valor)"><textarea name="justificativa" rows={2} className="entrada" /></Campo>
              {(perfil.papel === 'admin' || perfil.coordenador_compras) && (
                <div className="grid grid-cols-2 gap-2 rounded-md bg-ok-50 p-2">
                  <Campo rotulo="Recebimento"><select name="modalidade" className="entrada"><option value="entrega">Fornecedor entrega na obra</option><option value="retirada">Retirada por funcionário</option></select></Campo>
                  <Campo rotulo="Quem retira (se retirada)"><input name="retirante" className="entrada" /></Campo>
                </div>)}
              <div className="flex flex-wrap gap-2">
                {(perfil.papel === 'admin' || perfil.coordenador_compras) && (
                  <Botao variante="sucesso" name="direto" value="1">{perfil.papel === 'admin' ? 'Aprovar e emitir OC' : `Aprovar e emitir OC (até ${reais(limite)})`}</Botao>)}
                <Botao variante={perfil.papel === 'admin' || perfil.coordenador_compras ? 'secundario' : undefined}>Enviar para aprovação</Botao>
              </div>
              {perfil.coordenador_compras && perfil.papel !== 'admin' && <p className="text-xs text-concreto-500">Acima de {reais(limite)}, use “Enviar para aprovação”: vai para a diretoria.</p>}
            </FormAcao>
          </Cartao>
        )}

        {c.status === 'aguardando_aprovacao' && (
          <Cartao titulo={dentroLimite ? 'Aprovação (coordenador de compras ou diretoria)' : 'Aprovação da diretoria'} className="border-2 border-sinal-500">
            <p className={`mb-3 rounded px-3 py-2 text-xs font-semibold ${dentroLimite ? 'bg-ok-50 text-ok-700' : 'bg-atencao-50 text-atencao-800'}`}>
              Limite do coordenador de compras: {reais(limite)}. {dentroLimite ? 'Esta compra está dentro do limite — o coordenador ou a diretoria podem aprovar.' : 'Esta compra está acima do limite — só a diretoria aprova.'}</p>
            <dl className="mb-3 grid grid-cols-2 gap-3">
              <Info rotulo="Fornecedor escolhido">{c.fornecedor_escolhido}</Info>
              <Info rotulo="Valor">{reais(c.valor_escolhido)}</Info>
              <Info rotulo="Menor proposta">{reais(c.menor_valor)} ({c.total_propostas} proposta(s))</Info>
              <Info rotulo="Enviado em">{dataHora(c.enviado_em)}</Info>
              {c.justificativa_escolha && <div className="col-span-2"><Info rotulo="Justificativa do comprador">{c.justificativa_escolha}</Info></div>}
            </dl>
            {podeAprovar ? (
              <FormAcao acao={decidirCotacao} className="space-y-3">
                <input type="hidden" name="cotacao_id" value={id} />
                <div className="grid grid-cols-2 gap-2">
                  <Campo rotulo="Recebimento"><select name="modalidade" className="entrada"><option value="entrega">Fornecedor entrega na obra</option><option value="retirada">Retirada por funcionário</option></select></Campo>
                  <Campo rotulo="Quem retira (se retirada)"><input name="retirante" className="entrada" /></Campo>
                </div>
                <Campo rotulo="Parecer (obrigatório para recusar)"><input name="parecer" className="entrada" /></Campo>
                <div className="flex flex-wrap gap-2">
                  <Botao variante="sucesso" name="decisao" value="aprovar">Aprovar e emitir OC</Botao>
                  <Botao variante="perigo" name="decisao" value="recusar">Recusar</Botao>
                </div>
              </FormAcao>
            ) : <p className="text-sm text-concreto-600">{dentroLimite ? 'Aguardando o coordenador de compras ou a diretoria.' : 'Aguardando decisão da diretoria.'}</p>}
          </Cartao>
        )}

        {comprador && c.status === 'aguardando_aprovacao' && (
          <Cartao titulo="Precisa corrigir algum valor?">
            <FormAcao acao={voltarCorrecao} className="flex flex-wrap gap-2">
              <input type="hidden" name="cotacao_id" value={id} />
              <input name="motivo" placeholder="O que vai corrigir (opcional)" className="entrada min-w-0 flex-1" />
              <Botao variante="secundario">Voltar para correção</Botao>
            </FormAcao>
            <p className="mt-2 text-xs text-concreto-500">A cotação sai da aprovação e volta para você corrigir as propostas. Nada é perdido.</p>
          </Cartao>)}

        {comprador && c.status === 'cancelada' && !exc && (
          <Cartao titulo="Cotação cancelada" className="border-2 border-sinal-500">
            <p className="mb-3 text-sm">Cancelou por engano ou para corrigir um valor? Reabra: os itens e as propostas digitadas voltam como estavam.</p>
            <FormAcao acao={reabrirCotacao}>
              <input type="hidden" name="cotacao_id" value={id} />
              <Botao>Reabrir cotação</Botao>
            </FormAcao>
          </Cartao>)}

        {c.parecer && <Cartao titulo="Decisão"><p className="text-sm">{c.parecer}</p><p className="text-xs text-concreto-500">{c.decidido_nome} • {dataHora(c.decidido_em)}</p></Cartao>}

        {comprador && !exc && ['em_cotacao', 'aguardando_aprovacao', 'cancelada'].includes(c.status) && (
          <details className="rounded-lg border border-atraso-200 bg-superficie text-sm lg:col-span-2">
            <summary className="cursor-pointer px-4 py-3 font-semibold text-atraso-700">🗑 Excluir cotação</summary>
            <p className="px-4 text-xs text-concreto-600">A cotação some da lista e os itens voltam para a fila de cotação. Fica guardado no histórico quem excluiu e o motivo.
              {c.status !== 'cancelada' && ' Só quer corrigir um valor? Use “corrigir valores” na proposta — não precisa excluir.'}</p>
            <FormAcao acao={excluirCotacao} className="flex flex-wrap gap-2 border-t border-concreto-100 p-4">
              <input type="hidden" name="cotacao_id" value={id} />
              <input name="motivo" required minLength={5} placeholder="Motivo da exclusão (ex.: criei duplicada)" className="entrada min-w-0 flex-1" />
              <Botao variante="perigo">Excluir</Botao>
            </FormAcao>
          </details>)}

        {comprador && !exc && ['em_cotacao', 'aguardando_aprovacao'].includes(c.status) && (
          <details className="rounded-lg border border-concreto-200 bg-superficie text-sm lg:col-span-2">
            <summary className="cursor-pointer px-4 py-3 text-atraso-700">Cancelar cotação</summary>
            <p className="px-4 text-xs text-concreto-500">Para corrigir um valor errado não precisa cancelar: use “corrigir valores” na proposta.</p>
            <FormAcao acao={cancelarCotacao} className="flex gap-2 border-t border-concreto-100 p-4">
              <input type="hidden" name="cotacao_id" value={id} />
              <input name="motivo" required minLength={5} placeholder="Motivo" className="entrada flex-1" />
              <Botao variante="perigo">Cancelar</Botao>
            </FormAcao>
          </details>)}

        {perfil.papel === 'admin' && c.status !== 'aprovada' && (
          <details className="rounded-lg border-2 border-atraso-500 bg-atraso-50 text-sm lg:col-span-2">
            <summary className="cursor-pointer px-4 py-3 font-semibold text-atraso-700">⚠ Apagar de vez (diretoria)</summary>
            <p className="px-4 pt-2 text-xs text-atraso-800">
              Remove a cotação, propostas, preços e OCs filhas <b>permanentemente</b>. Não aparece em histórico, relatório ou exportação.
              Só funciona se nenhuma OC desta cotação teve recebimento ou pagamento liquidado. Use para limpar cotações criadas por engano.
            </p>
            <FormAcao acao={apagarCotacaoDeVez} className="flex flex-wrap gap-2 border-t border-atraso-200 p-4">
              <input type="hidden" name="cotacao_id" value={id} />
              <input name="motivo" required minLength={5} placeholder="Motivo (ex.: criei por engano / duplicada)" className="entrada min-w-0 flex-1" />
              <Botao variante="perigo">Apagar de vez</Botao>
            </FormAcao>
          </details>)}
      </div>
      {c.status === 'aprovada' && comprador && <p className="mt-4 text-xs text-concreto-500">Errou algo depois da aprovação? Abra a ordem de compra e use “Desfazer OC”: ela volta como uma nova cotação para corrigir.</p>}
      {c.oc_id && <p className="mt-4 text-sm">Gerou a <Link href={`/suprimentos/ordens/${c.oc_id}`} className="link">ordem de compra</Link>.</p>}
    </>
  );
}
