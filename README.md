# 🪂 XC Yarışma Takvimi

Yamaç paraşütü mesafe (XC) yarışmaları için kişisel sezon planlayıcı.

- Yarışmalar her gün **CIVL**, **AirTribune** ve **PWCA**'dan otomatik çekilir (`.github/workflows/update-competitions.yml`).
- Aynı yarışma birden fazla platformda varsa (tarih + isim/yer eşleşmesi) tek kayıt olarak gösterilir, tüm kaynak linkleri korunur.
- Türe göre filtre: PWC Superfinal, PWC, Pre-PWC, Cat 1, Cat 2, Kategorisiz. Çift tıklama "sadece bu" filtresi yapar.
- Seçilen yarışmalar ana takvime eklenir; tarihleri çakışanlar işaretlenir.
- Kendi yarışmanı ad + başlangıç + bitiş ile ekleyebilirsin.
- İki görünüm: **Aylık** (oklarla ay ay) ve **Kaydırmalı** (aylar alt alta, kaydırdıkça ay geçer); sağ üstteki düğmeyle değişir.
- TR resmi tatilleri (Nager.Date, bayram arifeleri yarım gün olarak) farklı arka planla gösterilir; onay kutusuyla gizlenebilir.
- Excel (.xlsx) olarak indir: "Takvim" sayfasında aylar alt alta, yarışmalar renkli bantlar, hafta sonu ve resmi tatiller işaretli; "Liste" sayfasında tarih, gün, gereken izin günü, çakışmalar ve linkler.
- `.ics` olarak dışa aktarıp Google/Apple takvimine alabilirsin; seçimler tarayıcıda saklanır, "Yedekle" ile başka cihaza taşınabilir.

## Yerelde çalıştırma

```sh
node scripts/fetch.mjs          # data/competitions.json üretir (Node 20+)
python3 -m http.server 8000     # http://localhost:8000
```

## GitHub Pages

1. Repo → **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main` / `(root)`.
2. Repo → **Settings → Actions → General** → Workflow permissions: *Read and write permissions*.
3. **Actions** sekmesinden "Yarışma listesini güncelle" → *Run workflow* ile ilk güncellemeyi elle tetikleyebilirsin.

## Veri kaynakları

| Kaynak | Nasıl | Not |
|---|---|---|
| CIVL | `civlcomps.org/events/paragliding-xc` JSON (XHR) | Sadece XC disiplini; Cat 1 / Cat 2 / kategorisiz |
| AirTribune | `airtribune.com/events/` içindeki gömülü JSON | Yamaç paraşütü; akro, accuracy, hike&fly ve sezonluk ligler elenir |
| PWCA | `pwca.org/events` HTML | World Cup, Superfinal, Pre-World Cup |

Bir kaynak geçici olarak çalışmazsa son başarılı verisi (`data/raw-*.json`) kullanılır.
