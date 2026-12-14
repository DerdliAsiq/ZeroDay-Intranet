# Arayüz iyileştirme planı (14 Aralık 2026)

## Amaç

Mevcut görünüm kalır: koyu yan menü, yeşil vurgu, kart düzeni, iki tema. Sıfırdan tasarım yapılmaz. Yeni özellikler gelmeden önce "AI slop" hissi veren yerler temizlenir ve küçük hatalar düzeltilir.

## Yaklaşımlar

Üç yeni görünüm taslağı gösterildi (zaman sırası, iş listesi, sıradaki iş). Karar: hiçbiri uygulanmayacak, mevcut görünüm korunup geliştirilecek.

## Sınırlar

- Backend, veritabanı ve bağımlılıklar değişmez.
- Arayüz dili Azerbaycanca kalır.
- shadcn'e geçiş yapılmaz. Sayfa adresleri, erişilebilirlik ve telefondaki kart görünümü korunur.
- Yeni renk eklenirse `client/src/index.css` içindeki `html.dark` karşılığı da eklenir.

## Adımlar

Yollar `client/src/` altındadır.

### 1. Metinler

- `pages/Home.tsx:113` "INTRANET / 01" yerine "İntranet".
- `pages/Home.tsx:118` "Current member" etiketi kaldırılır.
- `pages/Home.tsx:153` "Zero Day / Workspace" üst etiketi kaldırılır.
- `pages/Login.tsx:36` "STUDENT INTRANET" yerine "Tələbə intraneti".
- `pages/Login.tsx:41` "Secure access / New member" etiketi kaldırılır.
- `pages/app/Overview.tsx:179` "Focus / practice / ship" kaldırılır.
- `components/exams/ExamsStudent.tsx:19`, `components/exams/ExamsStaff.tsx:283`, `pages/app/Manage.tsx:402`: emojiler kaldırılır, metin kalır.
- `pages/app/Manage.tsx:113-139`, `components/exams/ExamsStaff.tsx:273`: büyük harfli küçük etiketler normal yazıya döner.

### 2. Geçmiş dersler (yalnız istemci)

- İcmal'deki "Növbəti sessiyalar" listesi ve "Dərs sessiyası" sayısı yalnız bitmemiş dersleri (`endsAt > şimdi`) alır. Devam eden ders görünür.
- Dərs cədvəlinde biten dersler ayrı bir "Keçmiş dərslər" bölümüne iner.
- Bilinen sınır: sunucu en fazla 200 aktif dersi eskiden yeniye gönderir. 200'e yaklaşılırsa süzme sunucuya taşınmalı.

### 3. Tutarlılık

- `index.css` içine `.primary` yanında `.secondary` ve `.danger` sınıfları eklenir. Tapşırıqlar, Cədvəl, İdarəetmə ve İstifadəçilər ekranlarındaki tekrar eden uzun düğme sınıfları bunları kullanır.
- Aynı düzeydeki kutuların köşe yuvarlaklığı eşitlenir.

### 4. Küçük hata

- `components/exams/ExamsStudent.tsx:126`: sınav üst çubuğu telefonda başlığın 16px altında asılı kalıyor (`top-20`, başlık `h-16`). `top-16 md:top-20` olur.

### 5. Onaylanan iki değişiklik

- `pages/app/Overview.tsx`: koyu afiş kalır. Slogan ve alt yazı yerine sıradaki ders veya en yakın son tarih yazar. İkisi de yoksa bunu söyleyen kısa bir satır görünür.
- `components/AdminUsers.tsx`: "Yeni istifadəçi" formu, derslerdeki gibi bir düğmeyle pencerede açılır.

## Doğrulama

Her adımdan sonra `pnpm check`, `pnpm test`, `pnpm build`. Depoda `.env` olmadığı için uygulama yerelde veriyle açılamıyor. Ekran görüntüsü için yerel veya test amaçlı bir `DATABASE_URL` gerekir. Canlı siteye giriş yapılmaz.

## Başlama

Kod, kullanıcı "START" yazınca başlar.
