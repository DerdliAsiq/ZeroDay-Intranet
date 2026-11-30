import superjson from "superjson";

// tRPC fetch ilə göndərir və yükləmə faizini bildirmir. Böyük fayllar (20MB-a qədər) üçün
// eyni tRPC mutasiyasını XMLHttpRequest ilə çağırırıq ki, yükləmə faizini göstərə bilək.
// Format tRPC-nin tək (batch olmayan) sorğusu ilə eynidir: POST /api/trpc/<path>, body = superjson.
export function trpcMutationWithProgress<T>(path: string, input: unknown, onProgress: (percent: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/trpc/${path}`);
    xhr.setRequestHeader("content-type", "application/json");
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new Error("Bağlantı xətası — yenidən cəhd edin"));
    xhr.onload = () => {
      let body: { result?: { data?: unknown }; error?: { json?: { message?: string } }; message?: string } | null = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* boş və ya HTML cavab */ }
      if (xhr.status >= 400 || body?.error) {
        reject(new Error(body?.error?.json?.message ?? body?.message ?? (xhr.status === 413 ? "Fayl çox böyükdür" : `Xəta (${xhr.status})`)));
        return;
      }
      const data = body?.result?.data as Parameters<typeof superjson.deserialize>[0] | undefined;
      resolve((data ? superjson.deserialize(data) : undefined) as T);
    };
    xhr.send(JSON.stringify(superjson.serialize(input)));
  });
}

export function readFileAsDataUrl(file: File, onProgress?: (percent: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Fayl oxunmadı"));
    reader.readAsDataURL(file);
  });
}
