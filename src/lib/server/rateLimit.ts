export interface RateLimiter {
  hit(key: string, now?: number): { ok: boolean; retryAfter: number };
}

/**
 * Límite por clave en ventana deslizante, en memoria.
 * Cada instancia del servidor lleva su propia cuenta: frena el abuso simple, pero no reemplaza
 * una regla de límite en el borde (Firewall de Vercel o Cloudflare). La memoria queda acotada:
 * como mucho `maxKeys` claves con `max` marcas de tiempo cada una.
 */
export function createRateLimiter({ windowMs, max, maxKeys = 5000 }: { windowMs: number; max: number; maxKeys?: number }): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    hit(key, now = Date.now()) {
      const recent = (hits.get(key) || []).filter((t) => t > now - windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return { ok: false, retryAfter: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
      }
      recent.push(now);
      hits.delete(key); // vuelve a ponerla al final: la clave menos usada queda primera
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      return { ok: true, retryAfter: 0 };
    },
  };
}
