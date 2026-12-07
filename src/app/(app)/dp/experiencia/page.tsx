import Link from 'next/link';
import { exigirPapel } from '@/lib/sessao';
import { Cabecalho, Cartao, Indicador, Selo, Vazio } from '@/components/ui';
import { AbasDP } from '@/components/AbasDP';
import { BotaoImprimir } from '@/components/BotaoImprimir';
import { BaixarCSV } from '@/components/BaixarCSV';
import { data as fmtData, hojeISO, somarDias } from '@/lib/formato';

export const metadata = { title: 'Contrato de experiência — CLT' };

type Filtro = { obra?: string; foco?: string };

// Primeiro bloco do contrato de experiencia (padrao CLT): ate 45 dias.
// Prorrogacao obrigatoria antes dos 45 para estender para mais 45 (total 90).
// Depois de 90 dias, vira contrato por prazo indeterminado — demissao exige
// multa de 40% do FGTS + aviso previo.
const BLOCO1 = 45;
const BLOCO2 = 45;
const TOTAL = BLOCO1 + BLOCO2;
const ALERTA_DIAS = 7; // destaca quem esta a 7 dias do fim de cada bloco

type FuncExp = {
  id: string; nome: string; matricula: string | null;
  data_admissao: string;
  funcao_nome: string | null;
  obra_codigo: string | null;
  obra_id: string | null;
  obra_nome: string | null;
  encarregado_nome: string | null;
};

export default async function Experiencia({ searchParams }: { searchParams: Promise<Filtro> }) {
  const sp = await searchParams;
  const { supabase } = await exigirPapel('admin', 'rh', 'financeiro');
  const hoje = hojeISO();
  const foco = sp.foco ?? 'ativos';

  const { data: raw } = await supabase.from('funcionarios')
    .select('id, nome, matricula, data_admissao, funcoes(nome), obras(id, codigo, nome)')
    .eq('ativo', true)
    .eq('vinculo', 'clt')
    .not('data_admissao', 'is', null)
    .order('data_admissao', { ascending: true });

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const todos: FuncExp[] = (raw ?? []).map((f: any) => ({
    id: f.id, nome: f.nome, matricula: f.matricula,
    data_admissao: f.data_admissao,
    funcao_nome: f.funcoes?.nome ?? null,
    obra_codigo: f.obras?.codigo ?? null,
    obra_id: f.obras?.id ?? null,
    obra_nome: f.obras?.nome ?? null,
    encarregado_nome: null,
  }));
  /* eslint-enable @typescript-eslint/no-explicit-any */

  // Filtra por obra
  let lista = todos;
  if (sp.obra === 'adm') lista = lista.filter((f) => !f.obra_id);
  else if (sp.obra) lista = lista.filter((f) => f.obra_id === sp.obra);

  const { data: obras } = await supabase.from('obras').select('id, codigo, nome').order('codigo');

  const diasEntre = (ini: string, fim: string) => {
    const a = new Date(ini + 'T00:00:00Z'); const b = new Date(fim + 'T00:00:00Z');
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  };

  type Estado = 'bloco1' | 'bloco2' | 'efetivado';
  type Linha = FuncExp & {
    dias_desde_admissao: number;
    estado: Estado;
    dias_no_bloco: number;
    dias_restantes_bloco: number;
    data_fim_bloco1: string; // dia 45
    data_fim_bloco2: string; // dia 90
    data_alerta_bloco1: string; // dia 38 (45 - 7)
    data_alerta_bloco2: string; // dia 83 (90 - 7)
    alerta: 'ok' | 'perto' | 'passou';
    rotulo: string;
    cor: string;
  };
  const linhas: Linha[] = lista.map((f) => {
    const dias = diasEntre(f.data_admissao, hoje);
    const dataFim1 = somarDias(f.data_admissao, BLOCO1);
    const dataFim2 = somarDias(f.data_admissao, TOTAL);
    const dataAl1 = somarDias(f.data_admissao, BLOCO1 - ALERTA_DIAS);
    const dataAl2 = somarDias(f.data_admissao, TOTAL - ALERTA_DIAS);

    let estado: Estado, diasNoBloco: number, diasRestantesBloco: number, alerta: 'ok' | 'perto' | 'passou', rotulo: string, cor: string;
    if (dias < BLOCO1) {
      estado = 'bloco1';
      diasNoBloco = dias;
      diasRestantesBloco = BLOCO1 - dias;
      alerta = diasRestantesBloco <= ALERTA_DIAS ? 'perto' : 'ok';
      rotulo = `1ª experiência · ${diasRestantesBloco}d para prorrogar`;
      cor = alerta === 'perto' ? 'bg-atencao-100 text-atencao-800' : 'bg-sinal-100 text-sinal-800';
    } else if (dias < TOTAL) {
      estado = 'bloco2';
      diasNoBloco = dias - BLOCO1;
      diasRestantesBloco = TOTAL - dias;
      alerta = diasRestantesBloco <= ALERTA_DIAS ? 'perto' : 'ok';
      rotulo = `2ª experiência · ${diasRestantesBloco}d para efetivar/desligar`;
      cor = alerta === 'perto' ? 'bg-atraso-100 text-atraso-800' : 'bg-sinal-100 text-sinal-800';
    } else {
      estado = 'efetivado';
      diasNoBloco = dias - TOTAL;
      diasRestantesBloco = 0;
      alerta = 'passou';
      rotulo = `Efetivado há ${diasNoBloco}d (contrato indeterminado)`;
      cor = 'bg-ok-50 text-ok-700';
    }
    return {
      ...f, dias_desde_admissao: dias, estado, dias_no_bloco: diasNoBloco, dias_restantes_bloco: diasRestantesBloco,
      data_fim_bloco1: dataFim1, data_fim_bloco2: dataFim2, data_alerta_bloco1: dataAl1, data_alerta_bloco2: dataAl2,
      alerta, rotulo, cor,
    };
  });

  // Totais por estado (ignora o filtro de obra para visao geral? Nao: respeita, para alinhar com a lista)
  const noBloco1 = linhas.filter((l) => l.estado === 'bloco1');
  const noBloco2 = linhas.filter((l) => l.estado === 'bloco2');
  const efetivados = linhas.filter((l) => l.estado === 'efetivado');
  const alertaPerto = linhas.filter((l) => l.alerta === 'perto');

  // Aplica foco (quais mostrar na tabela)
  const porFoco: Record<string, Linha[]> = {
    ativos: linhas.filter((l) => l.estado !== 'efetivado'),
    bloco1: noBloco1,
    bloco2: noBloco2,
    alerta: alertaPerto,
    efetivados,
    todos: linhas,
  };
  const exibidos = (porFoco[foco] ?? porFoco.ativos)
    .sort((a, b) => (a.estado === 'efetivado' ? 1 : 0) - (b.estado === 'efetivado' ? 1 : 0)
      || a.dias_restantes_bloco - b.dias_restantes_bloco);

  // CSV
  const csv = exibidos.map((l) => [
    l.matricula ?? '', l.nome, l.funcao_nome ?? '', l.obra_codigo ?? 'ADM',
    fmtData(l.data_admissao), l.dias_desde_admissao,
    l.estado === 'bloco1' ? '1ª experiência' : l.estado === 'bloco2' ? '2ª experiência' : 'Efetivado',
    l.estado === 'bloco1' ? `Prorrogar até ${fmtData(l.data_fim_bloco1)}` : l.estado === 'bloco2' ? `Decidir até ${fmtData(l.data_fim_bloco2)}` : '—',
    l.dias_restantes_bloco,
  ]);

  const qp = (over: Partial<Filtro>) => {
    const q = new URLSearchParams();
    const merged = { foco, obra: sp.obra, ...over };
    Object.entries(merged).forEach(([k, v]) => { if (typeof v === 'string' && v) q.set(k, v); });
    const s = q.toString();
    return s ? `/dp/experiencia?${s}` : '/dp/experiencia';
  };

  const sinaisFoco: { chave: string; rotulo: string; qtd: number }[] = [
    { chave: 'ativos', rotulo: 'Em experiência', qtd: noBloco1.length + noBloco2.length },
    { chave: 'alerta', rotulo: 'A 7 dias ou menos', qtd: alertaPerto.length },
    { chave: 'bloco1', rotulo: '1ª experiência (0–45d)', qtd: noBloco1.length },
    { chave: 'bloco2', rotulo: '2ª experiência (45–90d)', qtd: noBloco2.length },
    { chave: 'efetivados', rotulo: 'Efetivados (> 90d)', qtd: efetivados.length },
    { chave: 'todos', rotulo: 'Todos', qtd: linhas.length },
  ];

  return (
    <>
      <Cabecalho titulo="Contrato de experiência — CLT da CAD"
        sub="Controle dos prazos do contrato de experiência. 1ª etapa até 45 dias, 2ª etapa até 90 dias; depois de 90 dias, contrato por prazo indeterminado."
        acoes={<div className="flex gap-2">
          <BaixarCSV nome={`experiencia-clt-${hoje}`}
            cabecalho={['Matrícula', 'Nome', 'Função', 'Obra', 'Admissão', 'Dias desde admissão', 'Fase', 'Prazo da decisão', 'Dias restantes']}
            linhas={csv} />
          <BotaoImprimir rotulo="Imprimir / PDF" />
        </div>} />
      <AbasDP atual="exp" />

      {/* Indicadores */}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Indicador rotulo="Em 1ª experiência" valor={noBloco1.length} tom="sinal" detalhe="0 a 45 dias" href={qp({ foco: 'bloco1' })} />
        <Indicador rotulo="Em 2ª experiência" valor={noBloco2.length} tom="atencao" detalhe="45 a 90 dias" href={qp({ foco: 'bloco2' })} />
        <Indicador rotulo="A decidir em 7 dias" valor={alertaPerto.length} tom={alertaPerto.length ? 'atraso' : 'neutro'} detalhe="prazo chegando" href={qp({ foco: 'alerta' })} />
        <Indicador rotulo="Efetivados" valor={efetivados.length} tom="ok" detalhe="passaram de 90 dias" href={qp({ foco: 'efetivados' })} />
        <Indicador rotulo="Total CLT CAD" valor={todos.length} detalhe={sp.obra ? 'na obra filtrada' : 'todos ativos'} href={qp({ foco: 'todos' })} />
      </div>

      {/* Filtros */}
      <div className="nao-imprimir mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-concreto-600">Mostrar:</span>
        {sinaisFoco.map((f) => (
          <Link key={f.chave} href={qp({ foco: f.chave })}
            className={`rounded-md border px-3 py-1.5 font-semibold ${foco === f.chave ? 'border-sinal-500 bg-sinal-500 text-white' : 'border-concreto-300 bg-superficie text-concreto-700 hover:border-sinal-400'}`}>
            {f.rotulo} <span className="text-xs text-concreto-400">({f.qtd})</span>
          </Link>))}
        <span className="mx-2 self-center text-concreto-300">|</span>
        <form className="flex items-center gap-1">
          <input type="hidden" name="foco" value={foco} />
          <select name="obra" defaultValue={sp.obra ?? ''} className="entrada w-auto py-1.5">
            <option value="">Todas as obras</option>
            <option value="adm">Administração central</option>
            {obras?.map((o) => <option key={o.id} value={o.id}>{o.codigo}</option>)}
          </select>
          <button className="rounded-md border border-concreto-300 bg-superficie px-2 py-1.5 font-semibold">ir</button>
        </form>
      </div>

      {/* Explicação curta */}
      <Cartao titulo="Como ler esta tela" className="mb-5 bg-concreto-50">
        <ul className="list-disc space-y-1 pl-5 text-sm text-concreto-700">
          <li><b>1ª experiência (0 a 45 dias)</b>: funcionário está no primeiro contrato. Decida até o <b>45º dia</b> se prorroga por mais 45 dias ou desliga.</li>
          <li><b>2ª experiência (45 a 90 dias)</b>: contrato foi prorrogado. Decida até o <b>90º dia</b> se efetiva ou desliga.</li>
          <li><b>Efetivado</b>: passou dos 90 dias. Contrato vira por prazo indeterminado — para desligar, a empresa paga aviso prévio + multa de 40% do FGTS.</li>
          <li>Em <b>amarelo/vermelho</b>: faltam 7 dias ou menos para a decisão. Em <b>vermelho</b>: já passou do prazo.</li>
        </ul>
      </Cartao>

      {/* Lista */}
      {exibidos.length === 0
        ? <Vazio>Nenhum funcionário com esse filtro.</Vazio>
        : (
          <div className="overflow-x-auto rounded-lg border border-concreto-200 bg-superficie"><table className="tabela whitespace-nowrap text-sm">
            <thead><tr>
              <th>Funcionário</th>
              <th>Função</th>
              <th>Obra</th>
              <th className="text-right">Admissão</th>
              <th className="text-right">Dias</th>
              <th>Fase</th>
              <th>Prazo da decisão</th>
            </tr></thead>
            <tbody>
              {exibidos.map((l) => {
                const corLinha = l.alerta === 'perto'
                  ? (l.estado === 'bloco2' ? 'bg-atraso-50/40' : 'bg-atencao-50/40')
                  : '';
                const dataDecisao = l.estado === 'bloco1' ? l.data_fim_bloco1 : l.estado === 'bloco2' ? l.data_fim_bloco2 : null;
                return (
                  <tr key={l.id} className={corLinha}>
                    <td>
                      <Link href={`/cadastros/funcionarios/${l.id}`} className="link font-semibold">{l.nome}</Link>
                      {l.matricula && <div className="text-xs text-concreto-500">mat. {l.matricula}</div>}
                    </td>
                    <td className="text-xs">{l.funcao_nome ?? '—'}</td>
                    <td className="text-xs">{l.obra_codigo ?? 'ADM'}</td>
                    <td className="text-right font-mono text-xs">{fmtData(l.data_admissao)}</td>
                    <td className="text-right font-mono font-semibold">{l.dias_desde_admissao}</td>
                    <td><Selo cor={l.cor}>{l.rotulo}</Selo></td>
                    <td className="text-xs">
                      {dataDecisao ? (<>
                        <div className="font-mono font-semibold">{fmtData(dataDecisao)}</div>
                        <div className={l.alerta === 'perto' ? 'text-atraso-700' : 'text-concreto-500'}>
                          {l.estado === 'bloco1' ? 'prorrogar ou desligar' : 'efetivar ou desligar'}
                        </div>
                      </>) : <span className="text-concreto-400">—</span>}
                    </td>
                  </tr>);
              })}
            </tbody>
          </table></div>)}
    </>
  );
}
