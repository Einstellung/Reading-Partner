import { useT } from "../../../i18n";

export type AudiobookTextFn = (
  key: string,
  fallback: string,
  params?: Record<string, string | number>,
) => string;

export function useAudiobookText(): AudiobookTextFn {
  const t = useT();
  const raw = t as unknown as (key: string, params?: Record<string, string | number>) => string;
  return (key, fallback, params) => {
    const direct = raw(key, params);
    if (direct !== key) return direct;
    if (!key.startsWith("reader.")) {
      const namespacedKey = `reader.${key}`;
      const namespaced = raw(namespacedKey, params);
      if (namespaced !== namespacedKey) return namespaced;
    }
    return fallback;
  };
}
