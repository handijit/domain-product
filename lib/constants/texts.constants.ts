// Every sentence a user reads, in Turkish, in one place (data contract §3.1). A program passes
// `texts` to replace any of them; `{name}` marks a value filled in.

const PRODUCT_TEXTS = {
  units: {
    symbolTaken:
      "Bu kısaltma başka bir birimde kullanılıyor. Başka bir kısaltma yazın.",
    nameRequired: "Birimin adını yazın.",
    symbolRequired: "Birimin kısaltmasını yazın.",
    systemSymbol:
      "Programın hazır birimlerinin kısaltması değiştirilemez. Başka kısaltma için yeni birim ekleyin.",
    systemSymbolField: "Hazır birimin kısaltması değiştirilemez.",
    systemKind:
      "Programın hazır birimlerinin türü değiştirilemez. Başka türde birim için yeni birim ekleyin.",
    systemKindField: "Hazır birimin türü değiştirilemez.",
    notFound:
      "Birim bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    systemRemove: "Programın hazır birimleri silinemez.",
    inUse: "Ürünlerde kullanılan birim silinemez.",
  },
  groups: {
    nameRequired: "Grubun adını yazın.",
    cycle: "Bir grup kendi alt grubunun altına taşınamaz.",
    parentMissing:
      "Üst grup bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    notFound:
      "Grup bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    vatInvalid: "KDV oranı %0 ile %100 arasında olmalı.",
    exemptionInvalid: "İstisna kodu üç rakamdır (301, 350 gibi).",
    separator: " › ",
  },
  axes: {
    nameRequired: "Seçenek ekseninin adını yazın.",
    nameTaken: "Bu adla bir seçenek ekseni var. Başka bir ad yazın.",
    valueRequired: "Seçenek değerinin adını yazın.",
    valueTwice: '"{value}" değeri iki kez yazılmış.',
    valueInUse: "Ürünlerde kullanılan bir seçenek değeri silinemez.",
    notFound:
      "Seçenek ekseni bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    valueNotFound:
      "Seçenek değeri bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    labelSeparator: " / ",
  },
  products: {
    saveFailed: "Ürün kaydedilemedi.",
    notFound: "Ürün bulunamadı.",
    changed:
      "Kayıt siz açtıktan sonra değişmiş; yeniden açıp değişikliğinizi tekrar yapın.",
    codeRequired: "Ürün kodunu yazın.",
    nameRequired: "Ürünün adını yazın.",
    codeTaken: "Bu ürün kodu başka bir üründe kullanılıyor.",
    baseUnitMissing: "Ana birim seçin.",
    groupMissing: "Grup bulunamadı; silinmiş olabilir. Listeden yeniden seçin.",
    axisMissing: "Seçenek ekseni bulunamadı; listeden yeniden seçin.",
    axisTwice: "Aynı seçenek ekseni iki kez eklenmiş.",
    tooManyAxes: "Bir ürün en çok {max} seçenek ekseniyle tanımlanır.",
    tooManyVariants: "Bir ürünün en çok {max} seçeneği olabilir.",
    noVariant: "Ürünün en az bir seçeneği olmalı.",
    variantKeyTwice: "Bir seçenek iki kez gönderilmiş.",
    variantValue:
      "{sku} seçeneğinin değerleri ürünün seçenek eksenlerine uymuyor.",
    variantMissing:
      "{sku} seçeneği bu ürünün değil; kartı yenileyip yeniden açın.",
    skuRequired: "Seçeneğin stok kodunu yazın.",
    skuTwice: "{sku} stok kodu iki kez yazılmış.",
    scalePluInvalid:
      "Terazi kodu (PLU) 1 ile 9.999.999.999 arasında tam sayı olmalı.",
    scalePluTwice: "{plu} terazi kodu iki kez yazılmış.",
    scalePluTaken: '{plu} terazi kodu "{name}" ürününde kayıtlı.',
    skuTaken: "{sku} stok kodu başka bir üründe kullanılıyor.",
    priceNegative: "Fiyat eksi olamaz.",
    barcodeTaken: '{code} barkodu artık "{name}" ürününde kayıtlı.',
    notRestorable:
      "Bu ürün programın eski bir sürümünde silinmiş; geri getirilemez. Yeniden ekleyin.",
    baseUnitRepeated: "Ana birim ek birimlerde tekrar yazılamaz.",
    unitTwice: "Aynı birim iki kez eklenmiş.",
    unitMissing: "Birim bulunamadı; listeden yeniden seçin.",
    factorInvalid: "Birim çarpanı sıfırdan büyük olmalı.",
    unitUsed: "Belgelerde kullanılan bir birim kaldırılamaz.",
    variantUsed: "{sku} seçeneğinin hareketi var; silmek yerine pasif yapın.",
    used: "Hareketi ya da belgesi var; pasif yapın.",
    vatInvalid: "KDV oranı %0 ile %100 arasında olmalı.",
    shelfLifeInvalid: "Raf ömrü sıfır ya da daha büyük bir gün sayısı olmalı.",
    weightInvalid: "Ağırlık sıfır ya da daha büyük olmalı.",
    customInvalid: "Özel alan değerleri okunamadı.",
    currencyInvalid:
      "Para birimini üç harfli kodla yazın (TRY, USD, EUR gibi).",
    serviceStock: "Hizmet için stok tutulmaz.",
    laborStock: "İşçilik için stok tutulmaz.",
    supportDaysInvalid:
      "Destek süresi sıfır ya da daha büyük bir gün sayısı olmalı.",
    workTypeInvalid: "İş türü en çok 64 karakter olabilir.",
    workHoursInvalid: "Süre 1 ile 999 arasında tam saat olmalı.",
    componentMissing:
      "Parça bulunamadı; silinmiş ya da hiç eklenmemiş olabilir.",
    componentNotGoods:
      "Yalnız stoklu bir parça eklenir; hizmet ya da işçilik eklenmez.",
    componentSelf: "Bir kart kendi parçası olamaz.",
    componentTwice: "Aynı parça bir kez eklenir.",
    componentQuantity: "Parçanın adedi sıfırdan büyük olmalı.",
    otvRateInvalid: "ÖTV oranı sıfır ya da daha büyük olmalı.",
    otvAmountInvalid: "ÖTV tutarı sıfır ya da daha büyük olmalı.",
    otvCodeInvalid: "ÖTV vergi türü kodu dört rakam olmalı (0071 gibi).",
    withholdingCodeInvalid: "Tevkifat kodu üç rakam olmalı (601 gibi).",
    exemptionCodeInvalid: "İstisna kodu üç rakam olmalı (301 gibi).",
    withholdingTaxRateInvalid: "Stopaj oranı %0 ile %100 arasında olmalı.",
  },
  priceLists: {
    saveFailed: "Fiyat listesi kaydedilemedi.",
    nameRequired: "Fiyat listesinin adını yazın.",
    nameTooLong: "Fiyat listesinin adı en çok 80 karakter olabilir.",
    nameTaken: "Bu adla bir fiyat listesi var. Başka bir ad yazın.",
    currencyInvalid:
      "Para birimini üç harfli kodla yazın (TRY, USD, EUR gibi).",
    currencyLocked:
      "Satırı olan listenin para birimi değiştirilemez. Yeni para birimi için yeni liste açın.",
    dateInvalid: "Tarihi GG.AA.YYYY biçiminde geçerli bir gün olarak seçin.",
    rangeInvalid: "Bitiş tarihi başlangıç tarihinden önce olamaz.",
    notFound:
      "Fiyat listesi bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
    lineNotFound:
      "Fiyat satırı bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden açın.",
    productMissing:
      "Ürün bulunamadı; silinmiş olabilir. Listeden yeniden seçin.",
    priceInvalid: "Fiyat sıfır ya da daha büyük olmalı.",
    minQuantityInvalid: "En az miktar sıfır ya da daha büyük olmalı.",
    discountInvalid: "İskonto oranı %0 ile %100 arasında olmalı.",
    lineOverlap:
      "Bu ürünün aynı en az miktarla, tarihleri çakışan bir fiyatı listede var. Tarihleri ayırın ya da o satırı düzeltin.",
  },
  barcodes: {
    required: "Barkodu yazın.",
    tooLong: "Barkod en çok 64 karakter olabilir.",
    orphan: "{code} barkodu silinen bir seçeneğe bağlı.",
    twice: "{code} barkodu iki kez yazılmış.",
    taken: '{code} barkodu "{name}" ürününde kayıtlı.',
    unit: "{code} barkodunun birimi üründe tanımlı değil.",
    linkTaken: "{code} zaten “{name}” ürününün {what}.",
    linkWhatBarcode: "barkodu",
    linkWhatCode: "kodu",
    linkUnit: "Bu birim üründe tanımlı değil.",
    variantNotFound: "Ürün bulunamadı.",
  },
  barcodeRules: {
    saveFailed: "Tartı etiketi kuralı kaydedilemedi.",
    nameRequired: "Kuralın adını yazın.",
    prefixInvalid: "Önek 2 ile başlayan en çok 10 rakam olmalı (27 gibi).",
    prefixTaken: "Bu önekle bir kural var. O kuralı düzeltin.",
    digitsInvalid:
      "Önek, terazi kodu ve değer hanelerinin toplamı 12 olmalı; 13. hane kontrol hanesidir.",
    decimalsInvalid: "Ondalık hane sayısı değer hanesinden çok olamaz.",
    notFound:
      "Kural bulunamadı; silinmiş olabilir. Listeyi yenileyip yeniden seçin.",
  },
  codes: {
    required: "Kodu yazın.",
    notFound:
      "Kod bulunamadı; silinmiş olabilir. Kartı yenileyip yeniden deneyin.",
  },
  aliases: {
    codeRequired: "Kodu yazın.",
    variantMissing: "Ürün bulunamadı.",
    unitMissing: "Birim bulunamadı; listeden yeniden seçin.",
    productUnitMismatch: "Bu birim seçilen ürünün değil.",
  },
} as const;

/** The module's sentences. */
type ProductTexts = {
  readonly [Group in keyof typeof PRODUCT_TEXTS]: {
    readonly [Key in keyof (typeof PRODUCT_TEXTS)[Group]]: string;
  };
};

/** Any of the sentences replaced, group by group. */
type ProductTextOverrides = {
  readonly [Group in keyof ProductTexts]?: Partial<ProductTexts[Group]>;
};

export { PRODUCT_TEXTS };
export type { ProductTextOverrides, ProductTexts };
