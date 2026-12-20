# Kadraj

Windows için ekran yakalama, açıklama ekleme, kaydırmalı yakalama ve ekran kaydı uygulaması.

## Kurulum

[Son sürümü indirin](https://github.com/ozyalemdar/kadraj/releases/latest) → `Kadraj-Setup-x.y.z.exe` dosyasını çalıştırın.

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
| `Ctrl+Shift+G` | Adım kaydı başlat / bitir |

Yakalamalar `Resimler\Kadraj` klasörüne kaydedilir ve panoya kopyalanır.

### Snagthat'tan geçiş

Uygulamanın eski adı Snagthat'tı. Kadraj ayrı bir program olarak kurulur; eski Snagthat sürümleri Kadraj'a kendiliğinden güncellenmez.
Kadraj'ı ilk kez açmadan önce Snagthat'ı sistem tepsisinden kapatın. Kadraj ilk açılışta `Resimler\Snagthat` klasörünü `Resimler\Kadraj` olarak taşır ve ayarları kopyalar, hiçbir dosya silinmez.
Taşımadan sonra Snagthat'ı **Ayarlar → Uygulamalar** üzerinden kaldırabilirsiniz.

## Adım adım kılavuz

**Adımlar** düğmesine basın, çubuk hazır olunca işlemi normal şekilde yapın. Her tıklamada ekran görüntüsü alınır ve adım metni yazılır.
**Bitti** deyince metinleri düzenleyebileceğiniz bir kılavuz açılır; Word, PDF, HTML ya da Markdown olarak dışa aktarılır.
Klavyeyle yazılanlar kaydedilmez.

## Akıllı karartma

Bulanıklaştır aracındaki **Hassas bilgileri karart** düğmesi e-posta, telefon, kart numarası, IBAN, T.C. kimlik no, IP adresi ve yüzleri
bulup karartır. Tarama Windows'un kendi metin tanımasıyla bilgisayarda yapılır. Her şeyi yakalayamayabilir, paylaşmadan önce sonucu kontrol edin.

## Geliştirme

```powershell
npm install
npm start          # uygulamayı geliştirme modunda çalıştırır
npm test           # birleştirici ve akıllı karartma testleri
npm run dist       # dist\ altında kurulum dosyası üretir (yayınlamaz)
```

## Yeni sürüm yayınlama

GitHub CLI ile giriş yapılmış olmalı (`gh auth login`).

```powershell
npm run release -- patch   # 1.0.0 -> 1.0.1, derler ve GitHub'da yayınlar
```

Kurulu tüm bilgisayarlar yeni sürümü bir sonraki denetimde indirir.
