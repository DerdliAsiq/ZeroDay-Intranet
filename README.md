# ZeroDay Intranet

Öğrenci kulübü intraneti: tapşırıqlar, təhvil/qiymətləndirmə, dərs cədvəli və admin paneli.
Tek servis (Express + statik frontend), Supabase Postgres, email+şifrə girişi.

## Stack

- Frontend: React 19 + Vite 7 + Tailwind 4 + shadcn/ui + tRPC + React Query
- Backend: Express 4 + tRPC 11 + Drizzle ORM + Postgres (`pg`)
- Auth: email+şifrə (`bcryptjs`), JWT cookie (`jose`)
- Deploy: Render (tek Web Service, `render.yaml`) + Supabase Postgres (veri saklama)

## Kurulum

```bash
pnpm install
cp .env.example .env   # DATABASE_URL (Supabase connection string), JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD doldur
pnpm db:migrate        # tabloları kur
pnpm dev               # http://localhost:3000
```

## Komutlar

| Komut            | Açıklama                              |
| ---------------- | ------------------------------------- |
| `pnpm dev`       | Vite + Express geliştirme sunucusu    |
| `pnpm build`     | Prod build (`dist/public` + `dist`)   |
| `pnpm start`     | Prod sunucu (`node dist/index.js`)    |
| `pnpm check`     | TypeScript kontrolü                   |
| `pnpm test`      | Vitest                                |
| `pnpm db:generate` | Schema'dan migration üret           |
| `pnpm db:migrate`  | Migration'ları çalıştır             |

## Ortam değişkenleri

| Değişken         | Açıklama                                        |
| ---------------- | ----------------------------------------------- |
| `DATABASE_URL`   | Supabase Postgres connection string (Session pooler, port 5432) |
| `JWT_SECRET`     | Session imzalama anahtarı (uzun, rastgele)      |
| `ADMIN_EMAIL`    | İlk admin hesabı (boot'ta seed'lenir)           |
| `ADMIN_PASSWORD` | İlk admin şifresi                               |
| `PORT`           | Sunucu portu (Render otomatik verir)            |
| `NODE_ENV`       | `production` (Render) / `development` (local)   |

## Roller ve akış

- **Admin:** hər şey + kullanıcı ekler/siler, şifre belirler/sıfırlar, rol dəyişir (öz rolu hariç).
- **Mentor:** tapşırıq ve dərs yaradır, arxivləyir, bərpa edir, silir; təhvilləri qəbul edir, 10 üzerinden qiymət + rəy verir, təhvil dosyasını endirir. Kullanıcı yönetimi yapamaz.
- **Tələbə:** tapşırıqlara baxır (ümumi + özünə təyin olunan xüsusi task'lar; deadline keçmiş təhvilsiz task gizlənir), hər task'a bir dəfə fayl (max 100 MB, DB'de saklanır) ilə təhvil verir, şifrəsini dəyişir, qiymətini ve rəyini görür.

Tapşırıq yaradarkən icazəli fayl tipleri ve təyinli tələbələr aramalı siyahıdan seçilir (boş = hamıya); `.exe` türevleri her durumda yasaktır. Son tarix keçmişdə ola bilməz; dərsdə bitiş başlanğıcdan sonra olmalıdır. Son tarix keçən task'a təhvil bağlanır. Siyahılar 200 kayıtla sınırlıdır. Qiymət verilən təhvilin dosya içeriği DB'den otomatik silinir (yer açılır). Dashboard sayaçları role göredir (tələbə öz kapsamını görür). `/robots.txt` arama motorlarına kapalıdır. İdarəetmə cədvəlində tələbə ad-soyadı görünür; Hamısı/Gözləyən/Baxılan filtri ve axtarış vardır. Qiymətləndirilməmiş təhvili olan tapşırıq silinemez (əvvəlcə hamısını qiymətləndir — qiymət 0-10 məcburidir, qiymətsiz `Qəbul` yoxdur); hamısı qiymətləndirilibsə silinəndə təhvillər də silinir. İstifadəçi silinəndə task/təhvil/dərsləri ilə birlikdə silinir (öz hesabı bloklanır). Arxivlənən taskın qiymət+rəyi tələbədə `Arxiv və bitmiş qiymətlərim` yerində qalır. Deadline keçmiş təhvilsiz task tələbədən gizlənir (staff görməyə davam edir).

## İxtisas bazlı ayırma

- Admin **İstifadəçilər** sekmesinde ixtisasları yaradır/adlandırır/silər (istifadəçi, tapşırıq və ya dərs bağlıdırsa silinmez) və hər istifadəçiyə ixtisas atar.
- **Mentor** tek ixtisasa bağlanır; **tələbə** birden çox ixtisasa bağlana bilər. Admin ixtisas atanmaz və hamısını görür.
- Mentorun yaradığı tapşırıq/dərs avtomatik onun ixtisasına bağlanır. Admin `Hamıya (ümumi)` seçeneğiyle `specialtyId = null` tapşırıq/dərs oluşturabilir.
- Mentor yalnız **öz ixtisası + ümumi** tapşırıqları/təhvilləri/dərsləri görür, qiymətləndirir və fayl endirir. Başqa ixtisasın təhvilini qiymətləndirə bilməz (`FORBIDDEN`).
- Tələbə öz ixtisaslarının + ümumi tapşırıqları görür; atanmamış mentora heçbir tapşırıq/təhvil açılmaz.
- Yanlış ixtisaslı tələbə başqa ixtisasın tapşırığına təhvil verə bilməz.

## Öz-hesab açma (self-registration)

- Tələbələr giriş ekranından **Kayıt ol** ilə Ad Soyad + İstifadəçi adı + Şifrə (+ opsiyonel email) göndərir; hesab `pending` olur və session açılmaz.
- İstifadəçi adı 3–30 simvol, `a-z0-9_.'-` qəbul edir, kiçik hərfə normalize edilir və unikaldır. Email verilərsə o da unikal olmalıdır.
- Giriş **email və ya istifadəçi adı** ilə yapılır. Onaylanmamış (`pending`) və reddedilmiş (`rejected`) hesaplar girişte ilgili mesajla bloklanır; şifre yanlışsa genel hata mesajı korunur.
- Admin "İstifadəçilər" sekmesindeki **Onay bekleyen hesablar** listesinden **Onayla / Reddet** yapar. Onaylanan hesap sistemə daxil ola bilər.
- Admin tərəfindən yaradılan kullanıcılar doğrudan `approved` olur; mentor/admin rolleri yalnız admin tərəfindən atanır (self-registration həmişə `student`).
- Email həm self-registration, həm də admin elle yaratma akışında **opsiyoneldir**; boş email/istifadəçi adı `null` olur, giriş istifadəçi adı ilə yapılır. Girdi doğrulama hataları anlaşılır mesajla gösterilir.
- Kayıt için ayrı rate-limit: IP + istifadəçi adı bazında 10 dəqiqədə 5 deneme.

## Güvenlik

- Parola politikası: min 10 karakter + küçük/büyük harf + rakam + özel karakter (`@#$%&`).
- Session JWT ömrü 7 gün; parola değişince veya hesab durumu (onay/red) değişince tüm oturumlar iptal olur (`sessionVersion`); yalnız `approved` hesapların JWT'si doğrulanır.
- Login rate-limit: IP + email bazında 10 dakikada 10 deneme (sonrası 429).
- Güvenlik başlıkları: HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`; `x-powered-by` kapalı; cookie `SameSite=Lax`.
- `/api/ready`: DB bağlantısını kontrol eden readiness probu (DB yoksa 503).

## Render deploy

1. Dashboard → New → Blueprint → bu repo (`render.yaml` web servisini kurar).
2. `ADMIN_EMAIL`, `ADMIN_PASSWORD` ve `DATABASE_URL` gir. `DATABASE_URL` için Supabase → Project Settings → Database → Connection string → **Session pooler (port 5432)** adresini kullan; `JWT_SECRET` Render tarafından otomatik üretilir.

> Not: `Direct connection` (`db.[project-ref].supabase.co`) host'u yalnızca IPv6 kaydına sahiptir; Render'ın IPv6 çıkışı olmadığı için bu host `ENETUNREACH` verir. Direct kullanmak için Supabase'de IPv4 add-on gerekir.
3. Start komutu migration'ı otomatik çalıştırır (`pnpm db:migrate && node dist/index.js`). Şema Supabase'de hazır olduğu için Drizzle zaten uygulanmış migration'ları atlar.
4. `/api/health` → `{"ok":true}` ile doğrula, log'da `[Seed] admin ready` satırını gör.

> Not: Supabase free plan projeyi bir süre inactivity sonrası uyutabilir. Uygulama açılışta DB'ye bağlanamazsa `/api/ready` 503 döndürür; projeyi uyandırıp tekrar dene.

Manuel kurulumda (Blueprint'siz) DB'yi bir kez hazırla: `DATABASE_URL=... pnpm db:migrate`.
