# Snagthat

Windows için ekran yakalama, açıklama ekleme, kaydırmalı yakalama ve ekran kaydı uygulaması.

## Kurulum

[Son sürümü indirin](https://github.com/ozyalemdar/snagthat/releases/latest) → `Snagthat-Setup-x.y.z.exe` dosyasını çalıştırın.

- Yönetici yetkisi gerekmez; kullanıcı klasörüne kurulur, masaüstüne ve Başlat menüsüne kısayol ekler.
- Uygulama imzasız olduğu için Windows ilk açılışta uyarı gösterebilir: **Ek bilgi → Yine de çalıştır**.
- Güncellemeler otomatik gelir: açılışta ve her 4 saatte bir denetlenir, arka planda indirilir.

## Kısayollar

| Kısayol | İşlev |
|---|---|
| `PrtSc` / `Ctrl+Shift+X` | Bölge yakala |
| `Ctrl+Shift+F` | Tam ekran yakala |
| `Ctrl+Alt+S` | Kaydırmalı yakala (tekrar basınca biter) |
| `Ctrl+Shift+R` | Video kaydı başlat / durdur |

Yakalamalar `Resimler\Snagthat` klasörüne kaydedilir ve panoya kopyalanır.

## Geliştirme

```powershell
npm install
npm start          # uygulamayı geliştirme modunda çalıştırır
npm test           # kaydırmalı yakalama birleştirici testleri
npm run dist       # dist\ altında kurulum dosyası üretir (yayınlamaz)
```

## Yeni sürüm yayınlama

GitHub CLI ile giriş yapılmış olmalı (`gh auth login`).

```powershell
npm run release -- patch   # 1.0.0 -> 1.0.1, derler ve GitHub'da yayınlar
```

Kurulu tüm bilgisayarlar yeni sürümü bir sonraki denetimde indirir.
