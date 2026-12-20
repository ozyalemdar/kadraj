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
| `Ctrl+Alt+S` | Kaydırmalı yakala: alanı seçin, sonra yönü (sola, aşağı, sağa); tekrar basınca biter |
| `Ctrl+Shift+R` | Video kaydı başlat / durdur |
| `Ctrl+Shift+G` | Adım kaydı başlat / bitir |

Yakalamalar `Resimler\Kadraj` klasörüne kaydedilir ve panoya kopyalanır. Uygulamanın eski adıyla (Snagthat) oluşmuş bir klasör varsa o kullanılmaya devam eder.

## Gecikme

Üst çubuktaki **Gecikme** anahtarı açıkken bölge, tam ekran, kaydırmalı ve pencere yakalamaları geri sayımdan sonra başlar; bu sürede menü
açmak gibi hazırlıkları yapabilirsiniz. Süre 1–60 saniye arasında seçilir, geri sayım `Esc` ile iptal edilir. Kısayollar için de geçerlidir.

## Adım adım kılavuz

**Adımlar** düğmesine basın, çubuk hazır olunca işlemi normal şekilde yapın. Her tıklamada ekran görüntüsü alınır ve adım metni yazılır.
**Bitti** deyince metinleri düzenleyebileceğiniz bir kılavuz açılır; Word, PDF, HTML ya da Markdown olarak dışa aktarılır.
Klavyeyle yazılanlar kaydedilmez.

## Akıllı karartma

Bulanıklaştır aracındaki **Hassas bilgileri karart** düğmesi e-posta, telefon, kart numarası, IBAN, T.C. kimlik no, IP adresi ve yüzleri
bulup karartır. Tarama Windows'un kendi metin tanımasıyla bilgisayarda yapılır. Her şeyi yakalayamayabilir, paylaşmadan önce sonucu kontrol edin.

## Metin tanıma

**Metin tanıma** aracı (`O`) görüntüdeki yazıları bulur. Satırları kopyalayabilir, silebilir ya da çift tıklayıp değiştirebilirsiniz;
yeni yazı eskisinin rengine ve boyutuna uydurulur. Okuma Windows'un kendi metin tanımasıyla bilgisayarda yapılır, harf hataları olabilir.

## Akıllı taşı

**Akıllı taşı** aracı (`M`) görüntüdeki düğme, yazı, simge ve kutuları algılar; sürükleyerek taşıyabilir, çoğaltabilir ya da silebilirsiniz.
Boşalan yer çevresindeki zeminle doldurulur. Bu yüzden düz zeminlerde temiz sonuç verir, fotoğraf üzerinde iz kalabilir.

## Geliştirme

```powershell
npm install
npm start          # uygulamayı geliştirme modunda çalıştırır
npm test           # birleştirici, akıllı karartma, akıllı taşıma ve metin tanıma testleri
npm run dist       # dist\ altında kurulum dosyası üretir (yayınlamaz)
```

## Yeni sürüm yayınlama

GitHub CLI ile giriş yapılmış olmalı (`gh auth login`).

```powershell
npm run release -- patch   # 1.0.0 -> 1.0.1, derler ve GitHub'da yayınlar
```

Kurulu tüm bilgisayarlar yeni sürümü bir sonraki denetimde indirir.
