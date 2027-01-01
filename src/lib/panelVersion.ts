/** Versión publicada del panel: el commit que Coolify pone en SOURCE_COMMIT, acortado. Vacía si no se sabe (por ejemplo, en desarrollo). */
const VERSION = /^[0-9a-f]{12}$/;

export function panelVersion(env: Record<string, string | undefined>): string {
  const short = (env.SOURCE_COMMIT ?? '').slice(0, 12);
  return VERSION.test(short) ? short : '';
}

/** Solo avisa si conoce las dos versiones: una respuesta rara o vacía nunca pide actualizar. */
export const isNewVersion = (current: string, latest: unknown): boolean =>
  VERSION.test(current) && typeof latest === 'string' && VERSION.test(latest) && latest !== current;
