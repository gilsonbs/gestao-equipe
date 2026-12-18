/**
 * Regras do painel de ocorrências, transferências, notas de devolução e
 * comunicações. Tudo aqui é puro, para poder ser testado sem banco.
 *
 * As mesmas regras importantes (papéis, "indisponível" sem texto) também
 * estão no banco (migration 017): a tela só evita erros, quem garante é a RLS.
 */
import { lerValor } from './format';

export type TipoOcorrencia =
  | 'falta' | 'atraso' | 'saida_antecipada' | 'indisponivel' | 'orientacao' | 'elogio'
  | 'problema' | 'transferencia' | 'devolucao' | 'comunicacao' | 'outro';

export type SituacaoOcorrencia = 'aberta' | 'andamento' | 'feito' | 'devolvida';

export type ItemTransferido = { produto: string; quantidade: number };

export type Ocorrencia = {
  id: string;
  tipo: TipoOcorrencia;
  situacao: SituacaoOcorrencia;
  funcionario_id: string | null;
  data: string;
  horario: string | null;
  descricao: string | null;
  providencia: string | null;
  loja_origem: string | null;
  loja_destino: string | null;
  documento: string | null;
  fornecedor: string | null;
  valor: number | null;
  contato: string | null;
  meio: string | null;
  itens: ItemTransferido[];
  criado_por: string | null;
  criado_por_nome: string | null;
  criado_em: string;
  funcionarios?: { nome: string } | null;
};

/** O que o formulário envia ao banco (autor e datas de registro são do banco). */
export type DadosOcorrencia = Omit<
  Ocorrencia, 'id' | 'criado_por' | 'criado_por_nome' | 'criado_em' | 'funcionarios'
>;

export const TIPOS: Record<TipoOcorrencia, string> = {
  falta: 'Falta',
  atraso: 'Atraso',
  saida_antecipada: 'Saída antecipada',
  indisponivel: 'Indisponível',
  orientacao: 'Orientação / advertência',
  elogio: 'Elogio',
  problema: 'Problema operacional',
  transferencia: 'Transferência',
  devolucao: 'Nota de devolução',
  comunicacao: 'Comunicação',
  outro: 'Outro',
};

export const SITUACOES: Record<SituacaoOcorrencia, { rotulo: string; badge: string }> = {
  aberta:    { rotulo: 'Aberta',       badge: 'badge-warning' },
  andamento: { rotulo: 'Em andamento', badge: 'badge-info' },
  feito:     { rotulo: 'Feito',        badge: 'badge-success' },
  devolvida: { rotulo: 'Devolvida',    badge: 'badge-neutral' },
};

export const LIMITE_TEXTO = 500;

const TIPOS_DE_PESSOA: readonly TipoOcorrencia[] = [
  'falta', 'atraso', 'saida_antecipada', 'indisponivel', 'orientacao', 'elogio',
];
const SO_GESTOR: readonly TipoOcorrencia[] = ['orientacao'];
const OPERADOR_ATUALIZA: readonly TipoOcorrencia[] = ['transferencia', 'devolucao', 'comunicacao'];

export const exigeColaborador = (tipo: TipoOcorrencia) => TIPOS_DE_PESSOA.includes(tipo);

export function tiposPermitidos(gestor: boolean): TipoOcorrencia[] {
  return (Object.keys(TIPOS) as TipoOcorrencia[]).filter(t => gestor || !SO_GESTOR.includes(t));
}

/** O gestor altera tudo; o operador só o andamento destes três tipos. */
export function podeAtualizarSituacao(tipo: TipoOcorrencia, gestor: boolean): boolean {
  return gestor || OPERADOR_ATUALIZA.includes(tipo);
}

/** Uma linha por produto: "2x Dipirona", "2 Dipirona" ou "Dipirona; 2". */
export function lerItens(texto: string): { itens: ItemTransferido[]; erros: string[] } {
  const itens: ItemTransferido[] = [];
  const erros: string[] = [];
  for (const linha of texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const antes = /^(\d+)\s*(?:x\s+|x(?=\D)|\s)\s*(.+)$/i.exec(linha);
    const depois = /^(.+?)\s*;\s*(\d+)$/.exec(linha);
    const produto = (depois?.[1] ?? antes?.[2] ?? '').trim();
    const quantidade = Number(depois?.[2] ?? antes?.[1]);
    if (!produto || !(quantidade > 0)) erros.push(linha);
    else itens.push({ produto, quantidade });
  }
  return { itens, erros };
}

export function textoItens(itens: ItemTransferido[] | null | undefined): string {
  return (itens ?? []).map(i => `${i.quantidade}x ${i.produto}`).join('\n');
}

/** Campos como saem do formulário: tudo texto. */
export type FormOcorrencia = Partial<Record<
  'tipo' | 'situacao' | 'funcionario_id' | 'data' | 'horario' | 'descricao' | 'providencia'
  | 'loja_origem' | 'loja_destino' | 'documento' | 'fornecedor' | 'valor' | 'contato' | 'meio'
  | 'itens',
  string
>>;

/**
 * Confere o formulário e devolve o registro pronto para o banco. Campos que
 * não pertencem ao tipo escolhido vão como null, mesmo que tenham sido
 * digitados antes de trocar o tipo.
 */
export function montarOcorrencia(
  form: FormOcorrencia,
): { dados: DadosOcorrencia; erro: null } | { dados: null; erro: string } {
  const falha = (erro: string) => ({ dados: null, erro });
  const t = (v: string | undefined) => v?.trim() || null;

  const tipo = form.tipo as TipoOcorrencia;
  if (!TIPOS[tipo]) return falha('Escolha o tipo.');
  const situacao = (form.situacao || 'aberta') as SituacaoOcorrencia;
  if (!SITUACOES[situacao]) return falha('Situação inválida.');
  const data = t(form.data);
  if (!data) return falha('Informe a data.');

  const dados: DadosOcorrencia = {
    tipo,
    situacao,
    data,
    funcionario_id: t(form.funcionario_id),
    horario: t(form.horario),
    descricao: t(form.descricao),
    providencia: t(form.providencia),
    loja_origem: null,
    loja_destino: null,
    documento: null,
    fornecedor: null,
    valor: null,
    contato: null,
    meio: null,
    itens: [],
  };

  if (exigeColaborador(tipo) && !dados.funcionario_id) return falha('Selecione o colaborador.');

  // LGPD: indisponibilidade é só o fato, sem motivo.
  if (tipo === 'indisponivel') {
    dados.descricao = null;
    dados.providencia = null;
    return { dados, erro: null };
  }

  if ((dados.descricao?.length ?? 0) > LIMITE_TEXTO || (dados.providencia?.length ?? 0) > LIMITE_TEXTO) {
    return falha(`Use no máximo ${LIMITE_TEXTO} caracteres por campo de texto.`);
  }

  if (tipo === 'transferencia') {
    dados.loja_origem = t(form.loja_origem);
    dados.loja_destino = t(form.loja_destino);
    dados.documento = t(form.documento);
    if (!dados.loja_origem || !dados.loja_destino) return falha('Informe a loja de origem e a de destino.');
    const { itens, erros } = lerItens(form.itens ?? '');
    if (erros.length) return falha(`Não entendi a linha "${erros[0]}". Use, por exemplo, "2x Nome do produto".`);
    if (!itens.length) return falha('Informe pelo menos um produto com quantidade.');
    dados.itens = itens;
  } else if (tipo === 'devolucao') {
    dados.documento = t(form.documento);
    dados.fornecedor = t(form.fornecedor);
    if (!dados.documento || !dados.fornecedor) return falha('Informe o número da nota e o fornecedor.');
    if (!dados.descricao) return falha('Informe o motivo da devolução.');
    if (t(form.valor)) {
      const valor = lerValor(form.valor);
      if (valor === null || valor < 0) return falha('Valor inválido.');
      dados.valor = valor;
    }
  } else if (tipo === 'comunicacao') {
    dados.contato = t(form.contato);
    dados.meio = t(form.meio);
    if (!dados.contato || !dados.meio) return falha('Informe com quem foi e por qual meio.');
    if (!dados.descricao) return falha('Descreva a comunicação.');
  } else if (!dados.descricao) {
    return falha('Escreva a descrição.');
  }

  return { dados, erro: null };
}

export type FiltroOcorrencias = {
  tipo?: string;
  situacao?: string;
  /** Intervalo de datas (YYYY-MM-DD), inclusive. */
  de?: string;
  ate?: string;
  busca?: string;
};

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function filtrarOcorrencias(lista: Ocorrencia[], f: FiltroOcorrencias): Ocorrencia[] {
  const busca = semAcento(f.busca?.trim() ?? '');
  return lista.filter(o =>
    (!f.tipo || o.tipo === f.tipo) &&
    (!f.situacao || o.situacao === f.situacao) &&
    (!f.de || o.data >= f.de) &&
    (!f.ate || o.data <= f.ate) &&
    (!busca || semAcento([
      o.funcionarios?.nome, o.descricao, o.providencia, o.loja_origem, o.loja_destino,
      o.documento, o.fornecedor, o.contato, o.meio, textoItens(o.itens),
    ].filter(Boolean).join(' ')).includes(busca)),
  );
}

export function contarPorSituacao(lista: Ocorrencia[]): Record<SituacaoOcorrencia, number> {
  const total: Record<SituacaoOcorrencia, number> = { aberta: 0, andamento: 0, feito: 0, devolvida: 0 };
  for (const o of lista) total[o.situacao]++;
  return total;
}
