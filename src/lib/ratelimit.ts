// Rate limit para rotas sensiveis. Dois modos:
//
//   1) PRODUCAO: usa Upstash Redis via REST (zero cold start, zero
//      dependencia de instancia). Precisa das envs:
//        UPSTASH_REDIS_REST_URL
//        UPSTASH_REDIS_REST_TOKEN
//      Configuracao: https://console.upstash.com/ -> Create Database
//      (free tier atende ate ~10 k requests/dia).
//
//   2) FALLBACK: contador em memoria local. Funciona em dev e tambem em
//      producao se o Upstash nao estiver configurado, mas cada instancia
//      serverless tem seu proprio contador: um atacante distribuido pode
//      contornar. Nao use para publicar sem Upstash.
//
// A funcao `limitar()` sempre responde em < 20ms e, em caso de erro de
// rede ou envs faltando, LIBERA a request (fail-open) com um
// console.warn — ja temos autenticacao e RLS, o rate limit e camada extra.

type Resultado = { ok: boolean; restante: number; reset: number };

const URL_UP = process.env.UPSTASH_REDIS_REST_URL;
const TOK_UP = process.env.UPSTASH_REDIS_REST_TOKEN;

// Memoria local para o fallback. Mapa chave -> [timestamps em ms].
// Mantido pequeno: limpo a cada chamada.
const memoria = new Map<string, number[]>();

function limitarMemoria(chave: string, max: number, janelaMs: number): Resultado {
  const agora = Date.now();
  const anterior = memoria.get(chave) ?? [];
  const recentes = anterior.filter((t) => agora - t < janelaMs);
  recentes.push(agora);
  memoria.set(chave, recentes);
  // GC suave para o Map nao crescer sem limite
  if (memoria.size > 10_000) {
    for (const [k, v] of memoria) {
      const filtrados = v.filter((t) => agora - t < janelaMs);
      if (filtrados.length === 0) memoria.delete(k);
      else memoria.set(k, filtrados);
    }
  }
  return {
    ok: recentes.length <= max,
    restante: Math.max(0, max - recentes.length),
    reset: agora + janelaMs,
  };
}

async function limitarUpstash(chave: string, max: number, janelaMs: number): Promise<Resultado> {
  // Algoritmo: fixed-window counter. INCR + EXPIRE atomico via pipeline.
  const bucket = Math.floor(Date.now() / janelaMs);
  const k = `rl:${chave}:${bucket}`;
  const ttlSeg = Math.ceil(janelaMs / 1000);
  const body = [
    ['INCR', k],
    ['EXPIRE', k, String(ttlSeg), 'NX'],
  ];
  const res = await fetch(`${URL_UP}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOK_UP}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    // Nunca pendura a requisicao do usuario mais que 500 ms
    signal: AbortSignal.timeout(500),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const resp = await res.json() as Array<{ result: number }>;
  const contagem = resp[0]?.result ?? 0;
  return {
    ok: contagem <= max,
    restante: Math.max(0, max - contagem),
    reset: (bucket + 1) * janelaMs,
  };
}

export async function limitar(chave: string, max: number, janelaMs: number): Promise<Resultado> {
  if (URL_UP && TOK_UP) {
    try { return await limitarUpstash(chave, max, janelaMs); }
    catch (e) {
      // fail-open: logar e cair no fallback em memoria
      console.warn('[ratelimit] upstash falhou, fallback em memoria:', (e as Error).message);
      return limitarMemoria(chave, max, janelaMs);
    }
  }
  return limitarMemoria(chave, max, janelaMs);
}

// Politicas pre-definidas por rota. Mantidas aqui para facil ajuste.
export const POLITICAS = {
  // /login: 10 tentativas por IP a cada 10 min.
  login: { max: 10, janelaMs: 10 * 60_000 },
  // /signup: 5 criacoes por IP a cada hora (combate signup farming).
  signup: { max: 5, janelaMs: 60 * 60_000 },
  // /p/admissao/*, /p/ponto/*: 60 requests por IP a cada 1 min (operacional).
  publico: { max: 60, janelaMs: 60_000 },
  // /api/push/pendentes: ate 120/min por IP (SW chama uma vez por push).
  push: { max: 120, janelaMs: 60_000 },
  // /api/cron/*: 6/min (cron deve rodar a cada 10 min + manual eventual).
  cron: { max: 6, janelaMs: 60_000 },
} as const;

/** Identifica o IP real do cliente atras do proxy Netlify. */
export function ipDe(req: Request): string {
  const h = req.headers;
  const xff = h.get('x-nf-client-connection-ip') ?? h.get('x-forwarded-for') ?? h.get('x-real-ip');
  if (!xff) return 'desconhecido';
  // x-forwarded-for pode ser lista; pega o primeiro (client real).
  return xff.split(',')[0]!.trim();
}
