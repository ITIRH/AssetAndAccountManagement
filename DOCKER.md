# Docker + noVNC Deployment Guide (WASP_WEB / IRH IT Portal)

Bu kurulum, portalı şirket içi sunucuda tek bir merkezi Docker konteyneri olarak çalıştırır.
Tüm ekip `http://<SUNUCU_IP>:3001` adresinden erişir; APAMA Microsoft SSO oturumunu yenilemek için dahili **noVNC** (`http://<SUNUCU_IP>:6080`) bulunur.

## 1. Mevcut APAMA geçmişini taşıma (İsteğe bağlı)

Sunucuda proje klasöründe `docker-data/` klasörünü oluşturup mevcut APAMA dosyalarını kopyalayın:

```bash
mkdir -p docker-data/apama-history-archive
cp apama-mailbox-details.json apama-mailbox-details.csv \
   apama-unit-accounts.json apama-unit-accounts.csv \
   apama-mailbox-history.json apama-schedule-config.json \
   docker-data/ 2>/dev/null || true
cp -r apama-history-archive/* docker-data/apama-history-archive/ 2>/dev/null || true
```

*(Not: Windows `.edge-profile` yerine Linux Chromium profili `docker-data/.browser-profile` içinde otomatik oluşturulur; ilk seferde noVNC üzerinden bir kez Microsoft SSO girişi yapmanız yeterlidir.)*

## 2. Başlatma

İsteğe bağlı olarak VNC şifresini değiştirmek için `.env` oluşturun:

```env
BACKEND_API_URL=http://10.20.103.37:3001
NEXT_PUBLIC_BACKEND_API_URL=http://10.20.103.37:3001
VNC_PASSWORD=GucluBirSifre
```

*(Varsayılan `VNC_PASSWORD`: `ITTools`)*

Ardından konteyneri derleyip başlatın:

```bash
docker compose up -d --build
```

## 3. Erişim & Kullanım

- **Ekip Portalı:** `http://<SUNUCU_IP>:3001` (Portal şifresi: `ITTools`)
- **noVNC Uzak Tarayıcı (Sadece SSO yenileme için):** `http://<SUNUCU_IP>:6080/vnc.html?autoconnect=true&resize=scale`

### APAMA Microsoft SSO girişi nasıl yenilenir?
1. Portalda **Account History** sekmesine gidin ve **Sign In (noVNC)** düğmesine tıklayın (noVNC sekmesi otomatik açılır).
2. VNC şifresini girin (`VNC_PASSWORD`).
3. Açılan Chromium penceresinde Microsoft hesabınızla giriş + MFA onayını tamamlayın (**Stay signed in → Yes**).
4. APAMA sayfası açıldığında veri otomatik çekilir, oturum `docker-data/.browser-profile/` içine kaydedilir ve tarayıcı kapanır.
5. Bundan sonraki tüm günlük (09:00) ve manuel kontroller arka planda **headless** (otomatik) çalışır.

## 4. Faydalı Komutlar

```bash
# Logları izle
docker compose logs -f

# Yeniden başlat
docker compose restart

# Kod güncellendikten sonra yeniden derle (docker-data korunur)
docker compose up -d --build
```
