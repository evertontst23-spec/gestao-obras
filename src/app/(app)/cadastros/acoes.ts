'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { criarClienteServidor } from '@/lib/supabase/server';
import { TIPOS_VARIOS } from '@/lib/dossie';
import { type EstadoAcao, dinheiro, mensagemErro, numero, numerosInvalidos, txt } from '@/lib/acoes';

const lista = (f: FormData, k: string) => (txt(f, k) ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);

function erroCadastro(e: { message?: string; code?: string }) {
  if (e.code === '23505') return e.message?.includes('cpf') ? 'Já existe funcionário com este CPF.'
    : e.message?.includes('documento') ? 'Já existe fornecedor com este CNPJ/CPF.'
    : e.message?.includes('codigo') ? 'Já existe insumo com este código.'
    : e.message?.includes('nome') ? 'Já existe um cadastro com este nome.' : 'Registro duplicado.';
  return mensagemErro(e);
}

// ---------------- Funções / tabela salarial
export async function salvarFuncao(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id');
  const d = {
    nome: txt(f, 'nome'), cbo: txt(f, 'cbo'), salario_base: dinheiro(f, 'salario_base') ?? 0,
    carga_diaria_horas: numero(f, 'carga_diaria_horas') ?? 8, vale_alimentacao_dia: dinheiro(f, 'vale_alimentacao_dia') ?? 0,
    vale_transporte_dia: dinheiro(f, 'vale_transporte_dia') ?? 0, adicional_insalubridade_pct: numero(f, 'adicional_insalubridade_pct') ?? 0,
    adicional_noturno_pct: numero(f, 'adicional_noturno_pct') ?? 0,
    adicional_periculosidade: f.get('adicional_periculosidade') === 'on', epis_obrigatorios: lista(f, 'epis_obrigatorios'),
    riscos: lista(f, 'riscos'), ativo: id ? f.get('ativo') === 'on' : true,
  };
  if (!d.nome) return { erro: 'Informe o nome da função.' };
  const ruins = numerosInvalidos(f, ['salario_base', 'carga_diaria_horas', 'vale_alimentacao_dia', 'vale_transporte_dia', 'adicional_insalubridade_pct', 'adicional_noturno_pct']);
  if (ruins.length) return { erro: 'Não entendi o valor digitado. Use, por exemplo, 1.621,00 ou 1621,00.' };
  const supabase = await criarClienteServidor();
  const { error } = id ? await supabase.from('funcoes').update(d).eq('id', id) : await supabase.from('funcoes').insert(d);
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/funcoes');
  revalidatePath('/cadastros/funcionarios');
  const brl = d.salario_base.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  return { ok: id ? `Função atualizada — salário base ${brl}. Os funcionários desta função passam a usar o novo valor.` : `Função cadastrada — salário base ${brl}.` };
}

// ---------------- Funcionários
function dadosFuncionario(f: FormData) {
  return {
    nome: txt(f, 'nome'), cpf: txt(f, 'cpf'), rg: txt(f, 'rg'), data_nascimento: txt(f, 'data_nascimento'),
    telefone: txt(f, 'telefone'), endereco: txt(f, 'endereco'), funcao_id: txt(f, 'funcao_id'), obra_id: txt(f, 'obra_id'),
    salario: dinheiro(f, 'salario'), data_admissao: txt(f, 'data_admissao') ?? undefined, banco: txt(f, 'banco'),
    agencia: txt(f, 'agencia'), conta: txt(f, 'conta'), pix: txt(f, 'pix'), observacoes: txt(f, 'observacoes'),
    empregador_id: txt(f, 'empregador_id'), vinculo: txt(f, 'vinculo'), adicional_pct: numero(f, 'adicional_pct') ?? 0,
    alimentacao_dia: dinheiro(f, 'alimentacao_dia'), passagens_dia: numero(f, 'passagens_dia'), passagem_semanal: dinheiro(f, 'passagem_semanal'),
    pendencias: txt(f, 'pendencias'),
    ...(f.get('desconta_inss_campo') ? { desconta_inss: f.get('desconta_inss') === 'on' } : {}),
  };
}
export async function criarFuncionario(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const d = dadosFuncionario(f);
  if (!d.nome || !d.funcao_id) return { erro: 'Nome e função são obrigatórios.' };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from('funcionarios').insert(d).select('id').single();
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/funcionarios');
  redirect(`/cadastros/funcionarios/${data.id}`);
}
export async function atualizarFuncionario(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id')!;
  const supabase = await criarClienteServidor();
  const { error, count } = await supabase.from('funcionarios').update(dadosFuncionario(f), { count: 'exact' }).eq('id', id);
  if (error) return { erro: erroCadastro(error) };
  if (!count) return { erro: 'Sem permissão para editar este funcionário.' };
  revalidatePath(`/cadastros/funcionarios/${id}`);
  return { ok: 'Dados atualizados.' };
}
export async function desligarFuncionario(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id')!;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('funcionario_desligar', { p_func: id, p_data: txt(f, 'data'), p_motivo: txt(f, 'motivo') });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath(`/cadastros/funcionarios/${id}`); revalidatePath('/cadastros/funcionarios');
  return { ok: 'Funcionário desligado. O dossiê continua preservado.' };
}
export async function reativarFuncionario(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id')!;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('funcionario_reativar', { p_func: id });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath(`/cadastros/funcionarios/${id}`);
  return { ok: 'Funcionário reativado.' };
}
export async function registrarDocumento(c: Record<string, string | null>): Promise<EstadoAcao> {
  // Competência (YYYY-MM): grava como descrição legível (ex.: "Nov/2026") e usa como data de emissão
  const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  let descricao = c.descricao ?? null, emissao = c.emissao ?? null;
  if (c.competencia_mes && /^\d{4}-\d{2}$/.test(c.competencia_mes)) {
    const [a, m] = c.competencia_mes.split('-');
    const rot = `${MESES[Number(m)-1][0].toUpperCase()+MESES[Number(m)-1].slice(1)}/${a}`;
    descricao = descricao ? `${rot} — ${descricao}` : rot;
    emissao = emissao ?? `${c.competencia_mes}-01`;
  }
  const d = { funcionario_id: c.funcionario_id!, tipo: c.tipo ?? 'Outro', descricao, emissao,
    validade: c.validade, caminho: c.caminho, tipo_mime: c.tipo_mime };
  if (!d.funcionario_id || !d.caminho) return { erro: 'Anexe o arquivo do documento.' };
  const supabase = await criarClienteServidor();
  // documento novo do mesmo tipo substitui o anterior (histórico preservado); certificados, atestados e outros acumulam
  if (!TIPOS_VARIOS.has(d.tipo))
    await supabase.from('funcionario_documentos').update({ substituido: true }).eq('funcionario_id', d.funcionario_id).eq('tipo', d.tipo).eq('substituido', false).eq('removido', false);
  const { error } = await supabase.from('funcionario_documentos').insert(d);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath(`/cadastros/funcionarios/${d.funcionario_id}`); revalidatePath(`/cadastros/funcionarios/${d.funcionario_id}/dossie`);
  revalidatePath('/cadastros/dossies');
  return { ok: `${d.tipo} guardado na pasta.` };
}

/** Remove (logicamente) um documento enviado por engano — some do dossiê, fica guardado com motivo e pode ser restaurado. */
export async function removerDocumento(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id'), fid = txt(f, 'funcionario_id');
  if (!id) return { erro: 'Documento inválido.' };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('documento_remover', { p_id: id, p_motivo: txt(f, 'motivo') });
  if (error) return { erro: mensagemErro(error) };
  if (fid) { revalidatePath(`/cadastros/funcionarios/${fid}`); revalidatePath(`/cadastros/funcionarios/${fid}/dossie`); }
  revalidatePath('/cadastros/dossies');
  return { ok: 'Documento removido. Fica guardado no histórico e pode ser restaurado.' };
}

/** Desfaz a remoção de um documento. */
export async function restaurarDocumento(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id'), fid = txt(f, 'funcionario_id');
  if (!id) return { erro: 'Documento inválido.' };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('documento_restaurar', { p_id: id });
  if (error) return { erro: mensagemErro(error) };
  if (fid) { revalidatePath(`/cadastros/funcionarios/${fid}`); revalidatePath(`/cadastros/funcionarios/${fid}/dossie`); }
  revalidatePath('/cadastros/dossies');
  return { ok: 'Documento restaurado.' };
}

/** Foto do rosto (tirada no cadastro da biometria ou enviada pelo RH) */
export async function salvarFotoFuncionario(c: Record<string, string | null>): Promise<EstadoAcao> {
  const id = c.funcionario_id, caminho = c.caminho;
  if (!id || !caminho) return { erro: 'Tire a foto ou escolha a imagem.' };
  if (!caminho.startsWith(`rh/${id}/`)) return { erro: 'Arquivo inválido.' };
  const supabase = await criarClienteServidor();
  const { error, count } = await supabase.from('funcionarios').update({ foto_caminho: caminho }, { count: 'exact' }).eq('id', id);
  if (error) return { erro: mensagemErro(error) };
  if (!count) return { erro: 'Sem permissão para alterar a foto.' };
  revalidatePath(`/cadastros/funcionarios/${id}`); revalidatePath('/cadastros/funcionarios');
  return { ok: 'Foto do funcionário atualizada.' };
}

// ---------------- Fornecedores
export async function salvarFornecedor(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id');
  const d = { nome: txt(f, 'nome'), documento: txt(f, 'documento'), categoria: txt(f, 'categoria'), contato: txt(f, 'contato'),
    telefone: txt(f, 'telefone'), email: txt(f, 'email'), endereco: txt(f, 'endereco'), pix: txt(f, 'pix'),
    ...(id ? { ativo: f.get('ativo') === 'on' } : {}) };
  if (!d.nome) return { erro: 'Informe o nome do fornecedor.' };
  const supabase = await criarClienteServidor();
  const { error } = id ? await supabase.from('fornecedores').update(d).eq('id', id) : await supabase.from('fornecedores').insert(d);
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/fornecedores');
  return { ok: id ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.' };
}

// ---------------- Insumos
export async function salvarInsumo(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id');
  const d = { codigo: txt(f, 'codigo')?.toUpperCase(), descricao: txt(f, 'descricao'), unidade: txt(f, 'unidade'),
    categoria: txt(f, 'categoria') ?? 'Material', estoque_minimo: numero(f, 'estoque_minimo') ?? 0, ca: txt(f, 'ca'),
    ca_validade: txt(f, 'ca_validade'), vida_util_dias: numero(f, 'vida_util_dias'), ...(id ? { ativo: f.get('ativo') === 'on', revisar: false } : {}) };
  if ((id && !d.codigo) || !d.descricao || !d.unidade) return { erro: 'Descrição e unidade são obrigatórias.' };
  const supabase = await criarClienteServidor();
  // sem código no cadastro novo: o banco gera o próximo (M0044, EPI13…)
  const { data: salvo, error } = id ? await supabase.from('insumos').update(d).eq('id', id).select('codigo').single()
    : await supabase.from('insumos').insert({ ...d, codigo: d.codigo ?? '' }).select('codigo').single();
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/insumos');
  return { ok: id ? 'Insumo atualizado.' : `Insumo ${salvo?.codigo ?? d.codigo} cadastrado.` };
}

/** Exclui o insumo cadastrado errado; se já foi usado (pedido, OC, estoque…), só desativa. */
export async function excluirInsumo(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const { data: r, error } = await supabase.rpc('insumo_excluir', { p_id: txt(f, 'id') });
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/insumos');
  return { ok: r === 'excluido' ? 'Insumo excluído.' : 'Este insumo já foi usado em pedidos/estoque — foi desativado (some das listas, mas o histórico fica).' };
}

// ---------------- Empresas contratantes
export async function salvarEmpregador(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id');
  const d = {
    nome: txt(f, 'nome'), razao_social: txt(f, 'razao_social'), cnpj: txt(f, 'cnpj'), tipo: txt(f, 'tipo') ?? 'propria',
    vinculo_padrao: txt(f, 'vinculo_padrao') ?? 'clt', taxa_tipo: txt(f, 'taxa_tipo') ?? 'nenhuma', taxa_valor: numero(f, 'taxa_valor') ?? 0,
    adiantamento_pct: numero(f, 'adiantamento_pct') ?? 40, dia_adiantamento: numero(f, 'dia_adiantamento') ?? 20, dia_saldo: numero(f, 'dia_saldo') ?? 5,
    fechamento_externo: f.get('fechamento_externo') === 'on', beneficios_via_empresa: f.get('beneficios_via_empresa') === 'on', ponto_externo: f.get('ponto_externo') === 'on', ponto_externo_url: txt(f, 'ponto_externo_url'), contato: txt(f, 'contato'), telefone: txt(f, 'telefone'), observacoes: txt(f, 'observacoes'),
    ...(id ? { ativo: f.get('ativo') === 'on' } : {}),
  };
  if (!d.nome) return { erro: 'Informe o nome da empresa.' };
  const supabase = await criarClienteServidor();
  const { error } = id ? await supabase.from('empregadores').update(d).eq('id', id) : await supabase.from('empregadores').insert(d);
  if (error) return { erro: erroCadastro(error) };
  revalidatePath('/cadastros/empregadores');
  return { ok: id ? 'Empresa atualizada.' : 'Empresa cadastrada.' };
}

// ---------------- Importar documentos da ficha de inscrição (links temporários do Supabase das fichas)
const ORIGEM_FICHAS = 'https://fraqghktmzfxtvznuasx.supabase.co/storage/v1/object/sign/fichas-admissao/';
export async function importarDocumentosFicha(linhasBrutas: string[]): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const { data: papel } = await supabase.rpc('meu_papel');
  if (!['admin', 'rh'].includes(String(papel))) return { erro: 'Apenas RH ou diretoria importam documentos.' };
  const linhas = linhasBrutas.map((l) => l.trim()).filter(Boolean).slice(0, 6);
  if (!linhas.length) return { erro: 'Cole as linhas: matrícula ; tipo ; link.' };
  const { data: funcs } = await supabase.from('funcionarios').select('id, matricula');
  const porMat = new Map((funcs ?? []).map((x) => [String(x.matricula), x.id as string]));
  let ok = 0; const erros: string[] = [];
  for (const l of linhas) {
    const [mat, tipo, url] = l.split(';').map((x) => x.trim());
    const fid = porMat.get(mat ?? '');
    if (!fid || !tipo || !url?.startsWith(ORIGEM_FICHAS)) { erros.push(`${mat ?? '?'} ${tipo ?? ''}: matrícula, tipo ou link inválido`); continue; }
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`download ${r.status}`);
      const mime = (r.headers.get('content-type') ?? 'image/jpeg').split(';')[0];
      if (!/^(image\/|application\/pdf)/.test(mime)) throw new Error('arquivo não é imagem nem PDF');
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length > 15e6) throw new Error('arquivo grande demais');
      const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
      const caminho = `rh/${fid}/ficha-${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from('anexos').upload(caminho, bytes, { contentType: mime });
      if (up.error) throw new Error(up.error.message);
      const res = tipo === 'Foto'
        ? await salvarFotoFuncionario({ funcionario_id: fid, caminho })
        : await registrarDocumento({ funcionario_id: fid, tipo, descricao: 'Enviado pelo funcionário na ficha de inscrição', caminho, tipo_mime: mime, emissao: null, validade: null });
      if (res?.erro) throw new Error(res.erro);
      ok++;
    } catch (e) { erros.push(`${mat} ${tipo}: ${(e as Error).message}`); }
  }
  revalidatePath('/cadastros/dossies');
  return erros.length ? { erro: `${ok} importado(s). Problemas: ${erros.join(' | ')}` } : { ok: `${ok} documento(s) guardado(s) nas pastas.` };
}

// ---------------------------------------------------------------- banco de espera
export async function salvarEspera(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const id = txt(f, 'id');
  const d: Record<string, unknown> = {
    nome: txt(f, 'nome'), celular: txt(f, 'celular'), cpf: txt(f, 'cpf'), funcao_pretendida: txt(f, 'funcao_pretendida'),
    bairro_cidade: txt(f, 'bairro_cidade'), experiencia: txt(f, 'experiencia'), indicado_por: txt(f, 'indicado_por'),
    disponivel_em: txt(f, 'disponivel_em'), observacoes: txt(f, 'observacoes'),
  };
  if (f.has('status')) d.status = txt(f, 'status');
  if (!d.nome || String(d.nome).trim().split(/\s+/).length < 2) return { erro: 'Informe o nome completo.' };
  if (!d.celular) return { erro: 'Informe o celular com DDD.' };
  const supabase = await criarClienteServidor();
  const { error } = id ? await supabase.from('espera_candidatos').update(d).eq('id', id) : await supabase.from('espera_candidatos').insert(d);
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/cadastros/espera');
  return { ok: id ? 'Cadastro atualizado.' : `${d.nome} entrou no banco de espera.` };
}

export async function mudarSituacaoEspera(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const { error } = await supabase.from('espera_candidatos').update({ status: txt(f, 'status') }).eq('id', txt(f, 'id'));
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/cadastros/espera');
  return { ok: 'Situação atualizada.' };
}

export async function contratarEspera(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc('espera_contratar', {
    p_id: txt(f, 'id'), p_funcao: txt(f, 'funcao_id'), p_obra: txt(f, 'obra_id'), p_empregador: txt(f, 'empregador_id'), p_admissao: txt(f, 'data_admissao'),
  });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/cadastros/espera'); revalidatePath('/cadastros/funcionarios');
  redirect(`/cadastros/funcionarios/${data}`);
}

// ---------------- Link de admissão para a contabilidade
export async function gerarLinkAdmissao(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const ids = f.getAll('funcionarios').map(String).filter(Boolean);
  if (!ids.length) return { erro: 'Marque pelo menos um funcionário.' };
  const dias = numero(f, 'dias') ?? 30;
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('admissao_link_criar', {
    p_funcionarios: ids, p_dias: dias, p_titulo: txt(f, 'titulo'), p_observacao: txt(f, 'observacao'),
  });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/cadastros/admissao');
  return { ok: `Link criado com ${ids.length} funcionário(s). Copie e envie para a contabilidade.` };
}

export async function revogarLinkAdmissao(_: EstadoAcao, f: FormData): Promise<EstadoAcao> {
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc('admissao_link_revogar', { p_token: txt(f, 'token'), p_motivo: txt(f, 'motivo') });
  if (error) return { erro: mensagemErro(error) };
  revalidatePath('/cadastros/admissao');
  return { ok: 'Link desativado. Quem tiver o endereço não consegue mais abrir.' };
}
