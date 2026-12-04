import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { criarClienteServidor } from '@/lib/supabase/server';
import { CATEGORIAS_FIN } from '@/lib/dominio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Excel enxuto para o Wellington: só as contas a pagar em aberto, com vencimento,
// descrição, favorecido e valor. Formatação limpa, total no fim.

const JANELA_DIAS: Record<string, number | null> = {
  tudo: null, vencidos: 0, hoje: 0, '7': 7, '15': 15, '30': 30,
};

function somarDias(iso: string, n: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const quando = u.searchParams.get('quando') ?? 'tudo';
  const obraId = u.searchParams.get('obra');

  const supabase = await criarClienteServidor();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return NextResponse.redirect(new URL('/login', req.url));
  const { data: perfil } = await supabase.from('perfis').select('papel, ativo').eq('id', uid).single();
  if (!perfil?.ativo || !['admin', 'financeiro'].includes(perfil.papel)) {
    return NextResponse.json({ erro: 'sem permissão' }, { status: 403 });
  }

  const hoje = new Date().toISOString().slice(0, 10);
  const { data: lancs } = await supabase.from('lancamentos')
    .select('id, numero, categoria, descricao, favorecido, valor, vencimento, obra_id, fornecedores(nome), obras(codigo, nome), pagamentos(titulo)')
    .eq('status', 'aberto').eq('restrito', false).eq('tipo', 'despesa')
    .order('vencimento');

  type L = {
    id: string; numero: number; categoria: string; descricao: string;
    favorecido: string | null; valor: number; vencimento: string; obra_id: string | null;
    fornecedores: { nome: string } | null;
    obras: { codigo: string; nome: string } | null;
    pagamentos: { titulo: string } | null;
  };
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let todos = (lancs ?? []).map((l: any) => ({
    ...l, valor: Number(l.valor),
    fornecedores: l.fornecedores, obras: l.obras, pagamentos: l.pagamentos,
  })) as L[];
  /* eslint-enable @typescript-eslint/no-explicit-any */

  if (obraId === 'adm') todos = todos.filter((l) => l.obra_id === null);
  else if (obraId) todos = todos.filter((l) => l.obra_id === obraId);
  const dias = JANELA_DIAS[quando] ?? null;
  if (dias !== null) todos = todos.filter((l) => l.vencimento <= somarDias(hoje, dias));
  if (quando === 'vencidos') todos = todos.filter((l) => l.vencimento < hoje);

  const nomeFav = (l: L) => l.pagamentos?.titulo ?? l.fornecedores?.nome ?? l.favorecido ?? '—';
  const total = todos.reduce((s, l) => s + l.valor, 0);

  // Monta a planilha
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sistema CAD — Gestão de Obras';
  wb.created = new Date();
  const ws = wb.addWorksheet('Contas a pagar', {
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  });

  const rotJanela: Record<string, string> = {
    tudo: 'Tudo em aberto', vencidos: 'Só os vencidos', hoje: 'Vencidos + hoje',
    '7': 'Próximos 7 dias', '15': 'Próximos 15 dias', '30': 'Próximos 30 dias',
  };

  // Linha 1: título grande
  ws.mergeCells('A1:F1');
  ws.getCell('A1').value = 'CAD — Contas a pagar';
  ws.getCell('A1').font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  ws.getRow(1).height = 32;

  // Linha 2: subtítulo
  ws.mergeCells('A2:F2');
  ws.getCell('A2').value = `${rotJanela[quando] ?? 'Tudo em aberto'}  ·  ${todos.length} título${todos.length === 1 ? '' : 's'}  ·  Gerado em ${new Date(hoje).toLocaleDateString('pt-BR')}`;
  ws.getCell('A2').font = { name: 'Calibri', size: 10, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8; // espaço

  // Cabeçalho
  const cab = ['Vencimento', 'Nº', 'Descrição', 'Favorecido', 'Obra', 'Valor'];
  const rCab = ws.getRow(4);
  rCab.values = cab;
  rCab.height = 22;
  rCab.eachCell((c) => {
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'left' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    c.border = { bottom: { style: 'thin', color: { argb: 'FF0F172A' } } };
  });
  rCab.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

  // Dados
  let linha = 5;
  todos.forEach((l, i) => {
    const vencido = l.vencimento < hoje;
    const r = ws.getRow(linha++);
    r.values = [
      new Date(l.vencimento + 'T12:00:00'),
      `L-${String(l.numero).padStart(5, '0')}`,
      `${l.descricao}\n${CATEGORIAS_FIN[l.categoria] ?? l.categoria}`,
      nomeFav(l),
      l.obras?.codigo ?? 'ADM',
      l.valor,
    ];
    r.height = 30;
    r.eachCell((c, col) => {
      c.font = { name: 'Calibri', size: 10 };
      c.alignment = { vertical: 'middle', horizontal: col === 6 ? 'right' : 'left', wrapText: col === 3 };
      c.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
      if (i % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      if (vencido) c.font = { ...c.font, color: { argb: 'FFB91C1C' } };
    });
    r.getCell(1).numFmt = 'dd/mm/yyyy';
    r.getCell(6).numFmt = '"R$" #,##0.00;[Red]"R$" -#,##0.00';
    r.getCell(6).font = { ...r.getCell(6).font, bold: true };
    if (vencido) {
      r.getCell(1).value = { richText: [{ text: new Date(l.vencimento + 'T12:00:00').toLocaleDateString('pt-BR') + ' ', font: { name: 'Calibri', size: 10, color: { argb: 'FFB91C1C' } } }, { text: '(vencido)', font: { name: 'Calibri', size: 9, color: { argb: 'FFB91C1C' }, italic: true } }] };
      r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  // Total
  const rTot = ws.getRow(linha);
  rTot.values = ['', '', '', '', 'TOTAL', total];
  rTot.height = 28;
  rTot.getCell(5).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  rTot.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
  rTot.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  rTot.getCell(6).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  rTot.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  rTot.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  rTot.getCell(6).numFmt = '"R$" #,##0.00';
  // pinta as 4 primeiras tbm para fechar visual
  for (let c = 1; c <= 4; c++) {
    rTot.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  }

  // Larguras
  ws.getColumn(1).width = 16;
  ws.getColumn(2).width = 10;
  ws.getColumn(3).width = 48;
  ws.getColumn(4).width = 28;
  ws.getColumn(5).width = 12;
  ws.getColumn(6).width = 16;
  // Fixa o cabeçalho e as duas primeiras linhas de resumo
  ws.views = [{ state: 'frozen', ySplit: 4 }];

  const buf = await wb.xlsx.writeBuffer();
  const data = new Date().toISOString().slice(0, 10).split('-').reverse().join('-');
  const nome = `Contas a pagar - Wellington - ${data}.xlsx`;

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(nome)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
