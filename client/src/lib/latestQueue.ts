// Hər açar üçün eyni anda tək sorğu gedir. O bitənə qədər yeni dəyərlər gəlsə, yalnız sonuncusu
// göndərilir: köhnə cavab serverə yenisindən sonra çatıb onu əvəz edə bilmir.
export function createLatestQueue<V>(
  send: (key: string, value: V) => Promise<unknown>
) {
  const next = new Map<string, V>();
  const running = new Map<string, Promise<void>>();

  async function drain(key: string) {
    while (next.has(key)) {
      const value = next.get(key) as V;
      next.delete(key);
      // Xətanı send özü göstərir; burada yalnız növbə davam etsin.
      await send(key, value).catch(() => undefined);
    }
    running.delete(key);
  }

  return {
    push(key: string, value: V) {
      next.set(key, value);
      if (!running.has(key)) running.set(key, drain(key));
    },
    // Bu açar üçün hələ göndərilməmiş yeni dəyər varmı.
    pending: (key: string) => next.has(key),
    // Hazırda gedən bütün sorğular (və arxalarındakılar) bitəndə tamamlanır.
    idle: () => Promise.all(Array.from(running.values())).then(() => undefined),
  };
}
