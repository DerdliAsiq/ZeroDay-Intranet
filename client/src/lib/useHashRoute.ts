import { useCallback, useEffect, useState } from "react";

// Sadə hash marşrutu: "#/imtahanlar/5" → { slug: "imtahanlar", param: "5" }.
// Hash istifadə olunur ki, server tərəfində heç nə dəyişməsin; hər keçid brauzer
// tarixçəsinə düşür, ona görə "Geri" düyməsi və səhifəni yeniləmək işləyir.
type Route = { slug: string; param: string | null };

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [slug = "", param] = raw.split("/");
  const safe = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
  return { slug: safe(slug), param: param ? safe(param) : null };
}

export function useHashRoute() {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const navigate = useCallback((slug: string, param?: string | number | null) => {
    const next = `#/${encodeURIComponent(slug)}${param !== undefined && param !== null ? `/${encodeURIComponent(String(param))}` : ""}`;
    if (window.location.hash !== next) window.location.hash = next;
  }, []);
  return { ...route, navigate };
}
