// Cliente minimo para a API do Asaas (gateway brasileiro).
// Docs: https://docs.asaas.com/
//
// Funcionalidades cobertas (minimo viavel para a Fase 2.2):
//   - criar cliente (customer)
//   - criar assinatura recorrente mensal/anual
//   - cancelar assinatura
//   - buscar fatura (charge) por id
//   - verificar assinatura HMAC em webhooks
//
// Envs:
//   ASAAS_API_KEY             - access token (production ou sandbox)
//   ASAAS_BASE_URL            - https://www.asaas.com/api/v3 (prod)
//                               https://sandbox.asaas.com/api/v3 (sandbox)
//   ASAAS_WEBHOOK_TOKEN       - segredo compartilhado para autenticar webhooks
//
// Sem envs, o modulo lanca erro na primeira chamada (fail-fast no setup).

import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE = process.env.ASAAS_BASE_URL ?? 'https://sandbox.asaas.com/api/v3';
const KEY = process.env.ASAAS_API_KEY ?? '';

export type AsaasCustomer = {
  id: string;
  name: string;
  email: string;
  cpfCnpj?: string;
  phone?: string;
};

export type AsaasAssinatura = {
  id: string;
  customer: string;
  value: number;
  nextDueDate: string;
  cycle: 'MONTHLY' | 'YEARLY';
  status: 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
  billingType: 'BOLETO' | 'CREDIT_CARD' | 'PIX' | 'UNDEFINED';
};

export type AsaasCharge = {
  id: string;
  subscription?: string;
  customer: string;
  status: 'PENDING' | 'RECEIVED' | 'CONFIRMED' | 'OVERDUE' | 'REFUNDED' | 'DELETED';
  value: number;
  netValue: number;
  dueDate: string;
  paymentDate?: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
  transactionReceiptUrl?: string;
};

async function chamar<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!KEY) throw new Error('ASAAS_API_KEY nao configurada');
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      'Content-Type': 'application/json',
      'access_token': KEY,
    },
    // Asaas e lento ocasionalmente; 10s e o maximo que esperamos sincronamente
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const corpo = await res.text().catch(() => '');
    throw new Error(`Asaas ${res.status} em ${path}: ${corpo.slice(0, 400)}`);
  }
  return res.json() as Promise<T>;
}

export async function criarCustomer(dados: {
  name: string;
  email: string;
  cpfCnpj?: string | null;
  phone?: string | null;
  externalReference?: string;
}): Promise<AsaasCustomer> {
  return chamar<AsaasCustomer>('/customers', {
    method: 'POST',
    body: JSON.stringify({
      name: dados.name,
      email: dados.email,
      cpfCnpj: dados.cpfCnpj ?? undefined,
      phone: dados.phone ?? undefined,
      externalReference: dados.externalReference,
      notificationDisabled: false,
    }),
  });
}

export async function criarAssinatura(dados: {
  customer: string;
  valorCentavos: number;
  ciclo: 'mensal' | 'anual';
  primeiraCobranca: string; // yyyy-mm-dd
  descricao: string;
  externalReference?: string;
}): Promise<AsaasAssinatura> {
  return chamar<AsaasAssinatura>('/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      customer: dados.customer,
      billingType: 'UNDEFINED', // cliente escolhe (boleto/cartao/pix) na 1a fatura
      value: dados.valorCentavos / 100,
      nextDueDate: dados.primeiraCobranca,
      cycle: dados.ciclo === 'anual' ? 'YEARLY' : 'MONTHLY',
      description: dados.descricao,
      externalReference: dados.externalReference,
    }),
  });
}

export async function cancelarAssinatura(subscriptionId: string): Promise<{ deleted: boolean }> {
  return chamar<{ deleted: boolean }>(`/subscriptions/${subscriptionId}`, { method: 'DELETE' });
}

export async function obterCharge(id: string): Promise<AsaasCharge> {
  return chamar<AsaasCharge>(`/payments/${id}`);
}

/** Verifica se o header `asaas-access-token` bate com o segredo compartilhado. */
export function verificarWebhookToken(headerToken: string | null): boolean {
  const esperado = process.env.ASAAS_WEBHOOK_TOKEN ?? '';
  if (!esperado || !headerToken) return false;
  const a = Buffer.from(headerToken);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Alternativa: verifica assinatura HMAC-SHA256 do body (caso o Asaas suporte). */
export function verificarWebhookHmac(assinaturaHex: string | null, corpo: string): boolean {
  const seg = process.env.ASAAS_WEBHOOK_TOKEN ?? '';
  if (!seg || !assinaturaHex) return false;
  const esperado = createHmac('sha256', seg).update(corpo).digest('hex');
  const a = Buffer.from(assinaturaHex);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
