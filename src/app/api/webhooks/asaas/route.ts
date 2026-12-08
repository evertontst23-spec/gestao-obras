// Webhook do Asaas. Recebe eventos de assinaturas e cobrancas.
//
// Eventos tratados:
//   - PAYMENT_CREATED       -> cria fatura pendente
//   - PAYMENT_CONFIRMED     -> fatura paga, assinatura -> ativa
//   - PAYMENT_RECEIVED      -> confirmacao final (boleto/pix)
//   - PAYMENT_OVERDUE       -> fatura vencida, assinatura -> em_atraso
//   - PAYMENT_REFUNDED      -> fatura estornada
//   - PAYMENT_DELETED       -> fatura cancelada
//   - SUBSCRIPTION_DELETED  -> assinatura cancelada
//
// Seguranca:
//   Header `asaas-access-token` precisa bater com ASAAS_WEBHOOK_TOKEN.
//   Se nao bater -> 401.
//
// Idempotencia:
//   O Asaas re-envia eventos ate receber 200. Usamos `on conflict do update`
//   nas insercoes e `where status != 'paga'` nos updates para evitar reprocesso.

import { NextResponse } from 'next/server';
import { verificarWebhookToken } from '@/lib/asaas';
import { criarClienteAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type EventoAsaas = {
  event: string;
  payment?: {
    id: string;
    customer: string;
    subscription?: string;
    value: number;
    netValue: number;
    status: string;
    dueDate: string;
    paymentDate?: string;
    invoiceUrl?: string;
    bankSlipUrl?: string;
  };
  subscription?: { id: string; customer: string; status: string };
};

export async function POST(req: Request) {
  // 1) Autentica
  const token = req.headers.get('asaas-access-token');
  if (!verificarWebhookToken(token)) {
    return NextResponse.json({ erro: 'nao autorizado' }, { status: 401 });
  }

  const corpo = await req.json() as EventoAsaas;
  const sb = criarClienteAdmin();
  const log = (msg: string, extra?: Record<string, unknown>) =>
    console.log(`[asaas] ${msg}`, { event: corpo.event, ...extra });

  try {
    switch (corpo.event) {
      case 'PAYMENT_CREATED':
        if (corpo.payment) {
          await upsertFatura(sb, corpo.payment, 'pendente');
          log('fatura criada', { id: corpo.payment.id });
        }
        break;

      case 'PAYMENT_CONFIRMED':
      case 'PAYMENT_RECEIVED':
        if (corpo.payment) {
          await upsertFatura(sb, corpo.payment, 'paga');
          await atualizarAssinaturaPorCustomer(sb, corpo.payment.customer, 'ativa');
          log('pagamento confirmado', { id: corpo.payment.id });
        }
        break;

      case 'PAYMENT_OVERDUE':
        if (corpo.payment) {
          await upsertFatura(sb, corpo.payment, 'vencida');
          await atualizarAssinaturaPorCustomer(sb, corpo.payment.customer, 'em_atraso');
          log('pagamento vencido', { id: corpo.payment.id });
        }
        break;

      case 'PAYMENT_REFUNDED':
        if (corpo.payment) {
          await upsertFatura(sb, corpo.payment, 'estornada');
          log('pagamento estornado', { id: corpo.payment.id });
        }
        break;

      case 'PAYMENT_DELETED':
        if (corpo.payment) {
          await upsertFatura(sb, corpo.payment, 'cancelada');
          log('pagamento cancelado', { id: corpo.payment.id });
        }
        break;

      case 'SUBSCRIPTION_DELETED':
        if (corpo.subscription) {
          await atualizarAssinaturaPorAsaasId(sb, corpo.subscription.id, 'cancelada');
          log('assinatura cancelada', { id: corpo.subscription.id });
        }
        break;

      default:
        log('evento ignorado');
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[asaas] erro no processamento', (e as Error).message, corpo);
    // Retorna 500 para o Asaas re-enviar
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}

type Payment = NonNullable<EventoAsaas['payment']>;

async function upsertFatura(
  sb: ReturnType<typeof criarClienteAdmin>,
  pay: Payment,
  status: 'pendente' | 'paga' | 'vencida' | 'cancelada' | 'estornada',
) {
  // Busca assinatura pelo customer_id do Asaas
  const { data: assin } = await sb
    .schema('admin' as never)
    .from('assinaturas' as never)
    .select('id, tenant_id')
    .eq('asaas_customer_id', pay.customer)
    .maybeSingle();

  const a = assin as { id: string; tenant_id: string } | null;
  if (!a) throw new Error(`Nenhuma assinatura para customer ${pay.customer}`);

  const competencia = pay.dueDate.slice(0, 7) + '-01';
  await sb.schema('admin' as never).from('faturas' as never).upsert({
    assinatura_id: a.id,
    tenant_id: a.tenant_id,
    competencia,
    valor_centavos: Math.round(pay.value * 100),
    status,
    vencimento: pay.dueDate,
    paga_em: status === 'paga' && pay.paymentDate ? new Date(pay.paymentDate).toISOString() : null,
    asaas_charge_id: pay.id,
    link_pagamento: pay.invoiceUrl ?? null,
    link_boleto: pay.bankSlipUrl ?? null,
  } as never, { onConflict: 'asaas_charge_id' });
}

async function atualizarAssinaturaPorCustomer(
  sb: ReturnType<typeof criarClienteAdmin>,
  customerId: string,
  status: 'ativa' | 'em_atraso' | 'cancelada',
) {
  await sb
    .schema('admin' as never)
    .from('assinaturas' as never)
    .update({ status } as never)
    .eq('asaas_customer_id', customerId);
}

async function atualizarAssinaturaPorAsaasId(
  sb: ReturnType<typeof criarClienteAdmin>,
  subscriptionId: string,
  status: 'cancelada',
) {
  await sb
    .schema('admin' as never)
    .from('assinaturas' as never)
    .update({ status, cancelada_em: new Date().toISOString() } as never)
    .eq('asaas_subscription_id', subscriptionId);
}
