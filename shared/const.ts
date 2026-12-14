export const COOKIE_NAME = "app_session_id";
export const SESSION_MS = 1000 * 60 * 60 * 24 * 7;
export const UNAUTHED_ERR_MSG = "Sessiya bitib — yenidən daxil olun";
export const NOT_ADMIN_ERR_MSG = "Bu əməliyyat üçün icazəniz yoxdur";

// Təhvil faylı limiti. Fayl base64 JSON kimi göndərilir (~1.33x) və server yaddaşında bir neçə
// nüsxə yaranır; Render free (512MB RAM) və Supabase free (500MB DB) üçün 20MB təhlükəsiz həddir.
export const MAX_UPLOAD_MB = 20;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1_000_000;

// Tapşırıqda seçilə bilən fayl uzantıları və heç nə seçilməyəndə tətbiq olunan standart siyahı.
export const FILE_TYPE_PRESETS = [
  "pdf",
  "doc",
  "docx",
  "zip",
  "txt",
  "md",
  "png",
  "jpg",
  "py",
  "js",
  "ts",
];
export const DEFAULT_ALLOWED_TYPES = [
  "pdf",
  "docx",
  "zip",
  "txt",
  "md",
  "png",
  "jpg",
];
