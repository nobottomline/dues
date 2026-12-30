import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Ödediğiniz tüm abonelikler için bir kayıt defteri.",
  "nav.more": "Diğer",
  "nav.primary": "Ana gezinme menüsü",
  "nav.settingsSections": "Ayar bölümleri",
  "nav.skipToContent": "İçeriğe geç",
  "nav.toggleSidebar": "Kenar çubuğunu aç/kapat",
  "nav.sidebar": "Kenar çubuğu",
  "nav.sidebarDescription": "Mobil kenar çubuğunu gösterir.",
  "app.owner": "Sahip",
  "nav.overview": "Genel bakış",
  "nav.spending": "Harcamalar",
  "spending.subtitle":
    "Abonelikleri ve transferleri ayrı gösteren tüm harcamalarınız.",
  "spending.prevMonth": "Önceki ay",
  "spending.nextMonth": "Sonraki ay",
  "spending.prevYear": "Önceki yıl",
  "spending.nextYear": "Sonraki yıl",
  "spending.import": "Ekstreyi içe aktar",
  "spending.importHint":
    "Banka uygulamanızdan CSV, XLSX veya PDF dosyası alın. Tekrar içe aktardığınızda yalnızca yeni satırlar eklenir.",
  "spending.emptyTitle": "Banka ekstrelerinizi ekleyin",
  "spending.emptyBody":
    "T-Bank veya Alfa-Bank’tan aldığınız dosyaları içe aktarın. Kendi hesaplarınız arasındaki transferler tanınır, abonelik tahsilatları aboneliklerinizle eşleştirilir.",
  "spending.everyday": "Günlük harcamalar",
  "spending.subscriptions": "Abonelikler",
  "spending.income": "Gelir",
  "spending.transfers": "Kendi hesaplarım arası",
  "spending.transfersHint": "Harcama değil",
  "spending.needsReview":
    "{count, plural, one {# işlem} other {# işlem}} için kategori seçin",
  "spending.byMonth": "Aya göre",
  "spending.categories": "Kategoriler",
  "spending.noSpending": "Bu ay günlük harcama yok.",
  "spending.operations": "İşlemler",
  "spending.search": "İşlemlerde ara",
  "spending.repeatDays": "Hatırlatma aralığı (gün)",
  "spending.repeatOff": "Hatırlatmaları kapatmak için boş bırakın.",
  "spending.noOperations": "Burada henüz bir şey yok.",
  "spending.filter.all": "Tümü",
  "spending.filter.spend": "Harcamalar",
  "spending.filter.subscription": "Abonelikler",
  "spending.filter.transfer": "Transferler",
  "spending.filter.income": "Gelir",
  "spending.filter.unsorted": "Kategori gerekli",
  "spending.uncategorized": "Kategori yok",
  "spending.pending": "beklemede",
  "spending.void": "reddedildi",
  "spending.whatIsIt": "İşlem türü nedir?",
  "spending.who": "Kim",
  "spending.nobody": "Hiç kimse",
  "spending.remember": "Benzer işlemlere uygula",
  "spending.rememberHint":
    "Şimdi ve sonraki aktarımlarda “{name}” içeren tüm işlemler",
  "spending.chooseFile": "Ekstreyi buraya sürükleyin veya bir dosya seçin",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB ve diğer bankalardan CSV veya XLSX",
  "spending.alreadyImported": "Bu dosya bu hesap için zaten içe aktarılmış.",
  "spending.rows": "{rows, plural, one {# satır} other {# satır}}",
  "spending.rowsNew": "{n} yeni",
  "spending.rowsHand":
    "{n, plural, one {# satır} other {# satır}} elle eklenen kayıtlarla birleştirilecek",
  "spending.rowsKnown": "{n} zaten Dues’ta",
  "spending.importedMerged": "{n} satır elle eklenen kayıtlarla birleştirildi",
  "spending.newAccount": "Yeni hesap: {name}",
  "spending.importNow": "İçe aktar",
  "spending.imported":
    "{rows, plural, one {# yeni işlem} other {# yeni işlem}} · {transfers, plural, one {# transfer eşleştirildi} other {# transfer eşleştirildi}} · {payments, plural, one {# abonelik tahsilatı eşleştirildi} other {# abonelik tahsilatı eşleştirildi}}",
  "budget.title": "Bütçeler",
  "budget.idle": "Bu ay geçerli değil:",
  "budget.add": "Bütçe ekle",
  "budget.new": "Yeni bütçe",
  "budget.hint": "Her ay bir harcama türü için ayrılan para, örneğin ailenden.",
  "budget.setUp": "Aylık bütçe belirle (örneğin ailenden gelen para)",
  "budget.noneThisMonth": "Bu ay bütçe yok. Ekle",
  "budget.name": "Ad",
  "budget.funder": "Veren",
  "budget.counts": "Neyi sayar",
  "budget.scope.everyday": "Günlük harcamalar",
  "budget.scope.subscriptions": "Abonelikler",
  "budget.scope.all": "Tüm harcamalar",
  "budget.scope.manual": "Yalnızca atadıklarım",
  "budget.scopeHint.everyday": "Abonelik olmayan kart ve nakit harcamaları.",
  "budget.scopeHint.subscriptions":
    "Abonelik ödemeleri ve abonelik olarak işaretlenen işlemler.",
  "budget.scopeHint.all": "Günlük harcamalar ve abonelikler birlikte.",
  "budget.scopeHint.manual":
    "Yalnızca bu bütçeyi seçtiğin ödemeler ve işlemler.",
  "budget.ruleInCurrencies": "{rule}, {currencies} cinsinden",
  "budget.ruleLocked":
    "Bu bütçe geçmiş ayları saydı, bu yüzden neyi saydığı değişmez. Farklı saymak için durdurup yenisini ekle.",
  "budget.chargeCurrency": "Tahsilat para birimi",
  "budget.anyCurrency": "Her para birimi",
  "budget.onlyIn": "Yalnızca {currency}",
  "budget.amountFrom": "Tutar",
  "budget.from": "Başlangıç günü",
  "budget.to": "Bitiş",
  "budget.toOpen": "Sonraki başlayana kadar",
  "budget.endOutside":
    "Bitiş, başlangıç ile sonraki ayın başlangıcından önceki gün arasında olmalı.",
  "budget.fromHint":
    "Önceki ay bu günden bir önceki güne kadar sürer, sonraki aylar da bu günde başlar. Bitişi boş bırakırsanız her ay bir sonraki başlayana kadar sürer.",
  "budget.history": "Tutarlar",
  "budget.since": "{date} itibarıyla",
  "budget.paused": "Durduruldu",
  "budget.stopFrom": "{date} itibarıyla durdur",
  "budget.stopped": "Bütçe durduruldu",
  "budget.deleted": "Bütçe silindi",
  "budget.left": "Kalan",
  "budget.over": "Aşım",
  "budget.received": "{party} tarafından alınan",
  "budget.leftOutCount": "Bütçe dışında · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# ayrıca geri ödeniyor} other {# ayrıca geri ödeniyor}}",
  "budget.missingRates":
    "{count, plural, one {# tahsilatın} other {# tahsilatın}} henüz kuru yok",
  "budget.outside":
    "{count, plural, one {# tahsilat} other {# tahsilat}} hiçbir bütçeye girmiyor",
  "budget.maybeRenewal": "{service} yenilemesi gibi görünüyor",
  "budget.untitled": "Adsız",
  "budget.field": "Bütçe",
  "budget.auto": "Otomatik",
  "budget.autoTo": "Otomatik · {budget}",
  "budget.autoOutside": "Otomatik · bütçe yok",
  "budget.leftOut": "Bütçelerin dışında tut",
  "budget.inactive": "{budget} (o gün etkin değil)",
  "budget.paidBackHint":
    "Birisi geri ödüyor, bu yüzden hiçbir bütçe bunu ödemiyor.",
  "budget.viaPayment":
    "Bu satır bir ödemeyle eşleşti: bütçe ödemede kaydedilir.",
  "purpose.spend": "Harcama",
  "purpose.subscription": "Abonelik",
  "purpose.transfer": "Kendi hesaplarım arası",
  "purpose.income": "Gelir",
  "purpose.reimbursement": "Bana geri ödendi",
  "purpose.receivable": "Borç verdim / başkası için ödedim",
  "purpose.refund": "Para iadesi veya arkadaş payı",
  "purpose.fee": "Banka ücreti",
  "purpose.adjustment": "Düzeltme",
  "purpose.hint.spend": "Seçilen kategoride günlük harcama olarak sayılır.",
  "purpose.hint.subscription":
    "Günlük harcamalara değil, aboneliklere dahil edilir.",
  "purpose.hint.transfer":
    "Kendi hesaplarınız arasında aktarılan para. Toplamlara dahil edilmez.",
  "purpose.hint.income": "Aldığınız para.",
  "purpose.hint.reimbursement": "Biri size geri ödeme yaptı. Gelir sayılmaz.",
  "purpose.hint.receivable":
    "Bir başkası için ödeme yaptınız ve bu tutarı size geri ödeyecek. Sizin harcamanız sayılmaz.",
  "purpose.hint.refund":
    "Bir mağaza para iade etti veya bir arkadaşınız harcamadaki payını gönderdi. Gelir sayılmaz, ilgili harcamadan düşülür.",
  "purpose.hint.fee": "Banka ücretleri günlük harcama sayılır.",
  "purpose.hint.adjustment": "Düzeltme kaydı. Toplamlara dahil edilmez.",
  "category.food": "Yiyecek",
  "category.groceries": "Market",
  "category.restaurants": "Kafe ve restoran",
  "category.fast_food": "Fast food",
  "category.car": "Otomobil",
  "category.electronics": "Elektronik",
  "category.home": "Ev",
  "category.utilities": "Ev faturaları",
  "category.beauty": "Güzellik",
  "category.travel": "Seyahat",
  "category.delivery": "Yemek siparişi",
  "category.transport": "Ulaşım",
  "category.public_transport": "Toplu taşıma",
  "category.taxi": "Taksi",
  "category.scooters": "Scooter ve bisiklet",
  "category.shopping": "Alışveriş",
  "category.marketplaces": "Pazaryerleri",
  "category.clothes": "Giyim ve ayakkabı",
  "category.digital": "Dijital",
  "category.digital_goods": "Uygulamalar ve dijital ürünler",
  "category.hosting": "Barındırma ve sunucular",
  "category.connectivity": "Telefon ve internet",
  "category.health": "Sağlık",
  "category.fun": "Eğlence",
  "category.education": "Eğitim",
  "category.services": "Hizmetler",
  "category.people": "Kişilere gönderilen",
  "category.cash": "Nakit",
  "category.fees": "Banka ücretleri",
  "category.other": "Diğer",
  "category.allowance": "Harçlık",
  "category.salary": "Maaş",
  "category.cashback": "Nakit ödül",
  "category.interest": "Faiz",
  "category.gifts": "Hediyeler",
  "category.other_income": "Diğer gelir",
  "spending.recurring": "Abonelik olabilecek harcamalar",
  "spending.recurringHint":
    "Henüz abonelik olarak izlemediğiniz düzenli dijital hizmet tahsilatları.",
  "spending.recurringMeta":
    "{months, plural, one {# ayda} other {# ayda}} {count, plural, one {# tahsilat} other {# tahsilat}} · Sonuncusu {date}",
  "spending.missingRates":
    "Gerekli günlük kurlar bulunamadığı için {count, plural, one {# işlem} other {# işlem}} dahil edilmedi.",
  "spending.range.month": "Ay",
  "spending.range.year": "Yıl",
  "spending.range.all": "Tüm zamanlar",
  "spending.add": "Ekle",
  "spending.showMore": "{count} tane daha göster",
  "spending.sharedBill": "hesaptaki payı",
  "spending.paysBack": "{name} geri öder",
  "spending.reimburseBy": "Kim geri ödeyecek?",
  "spending.nobodyPays": "Kimse, harcama bana ait",
  "spending.reimburseHint":
    "Örneğin, masrafı karşılamayı üstlenen ebeveynleriniz. Harcama Para → Talepler bölümünde görünür ve harçlıktan düşülmez.",
  "spending.incomeSources": "Para nereden geliyor?",
  "spending.expense": "Gider",
  "spending.incomeOne": "Gelir",
  "spending.whatFor": "Ne için?",
  "spending.whatForHint": "Arkadaşlarla kahve, pazarda nakit alışveriş…",
  "spending.account": "Hesap",
  "spending.cash": "Nakit",
  "spending.newCash": "Yeni: Nakit",
  "spending.sourceGone": "Artık kullanılamıyor",
  "category.from_people": "Kişilerden gelen",
  "nav.collapse": "Kenar çubuğunu daralt",
  "spending.totalSpent": "Toplam harcama",
  "spending.net": "Elde kalan",
  "spending.netHint": "Gelir eksi tüm harcamalar",
  "spending.transfersNote":
    "Kendi hesaplarınız arasında aktarılan tutar (harcama değil):",
  "spending.select": "Seç",
  "spending.selectDone": "Bitti",
  "spending.selectAllShown": "Görünenlerin tümünü seç ({count})",
  "spending.selectUnsorted": "Kategorisi olmayanları seç",
  "spending.selectedCount": "{count} seçildi",
  "spending.classifySelected": "Kategori belirle",
  "spending.bulkDone": "{updated} güncellendi, {skipped} atlandı",
  "settings.section.statements": "Ekstreler",
  "settings.section.statementsHint":
    "Adlarınız, banka hesaplarınız ve içe aktarılan dosyalar.",
  "statements.names": "Ekstrelerdeki adınız",
  "statements.namesHint":
    "Bankadaki yazımı aynen kullanın, ör. “Ivan Petrovich S” veya “Ivan S.”. Bu adlardan gelen veya bu adlara giden para, kendi hesaplarınız arası transfer sayılır.",
  "statements.addName": "Ekle",
  "statements.namePlaceholder": "Ekstredeki ad",
  "statements.accounts": "Banka hesapları",
  "statements.accountsHint":
    "İçe aktarma sırasında oluşturulur. İstediğiniz gibi yeniden adlandırabilirsiniz.",
  "statements.lines": "{count, plural, one {# satır} other {# satır}}",
  "statements.noAccounts":
    "Henüz hesap yok. Harcamalar sayfasından bir ekstreyi içe aktarın.",
  "statements.imports": "İçe aktarılan dosyalar",
  "statements.importsHint":
    "Geri aldığınızda dosyanın eklediği satırlar kaldırılır.",
  "statements.undo": "Geri al",
  "statements.undone":
    "{count, plural, one {# satır} other {# satır}} kaldırıldı",
  "statements.noImports": "Henüz bir şey içe aktarılmadı.",
  "statements.archived": "Arşivlendi",
  "statements.optionsFor": "{name} için seçenekler",
  "statements.accountName": "Hesap adı",
  "statements.rename": "Yeniden adlandır",
  "statements.archive": "Arşivle",
  "statements.unarchive": "Arşivden çıkar",
  "statements.brokenRules": "Hiçbir şeyi sınıflandırmayan kurallar",
  "statements.brokenRulesHint":
    "Kalıpları uzun bir satırda sunucuyu kilitleyebileceği için artık çalışmıyorlar. Her birini silin ve yerine daha basit kurallar ekleyin.",
  "statements.ruleDeleted": "Kural silindi",
  "statements.brokenRulesHintViewer":
    "Kalıpları uzun bir satırda sunucuyu kilitleyebileceği için artık çalışmıyorlar. Bu çalışma alanını düzenleyebilen biri onları silip daha basit kurallar ekleyebilir.",
  "statements.ruleField.text": "Açıklamaya ve karşı tarafa bakar",
  "statements.ruleField.description": "Açıklamaya bakar",
  "statements.ruleField.counterparty": "Karşı tarafa bakar",
  "statements.ruleDirection.in": "Yalnızca gelen para",
  "statements.ruleDirection.out": "Yalnızca giden para",
  "statements.deleteRuleTitle": "Bu kural silinsin mi?",
  "statements.deleteRuleHint":
    "Şu anda hiçbir şeyi sınıflandırmıyor, bu yüzden hiçbir ekstre satırı değişmez. Silinen kural geri getirilemez.",
  "spending.shareFor": "{name} için payı, {date}",
  "spending.yourPart": "Geri gelen {back} · Payınız {part}",
  "automation.step1":
    "Kestirmeler → Yeni kestirme → Ayrıntılar → Paylaşım Sayfasında Göster. Girdi olarak Dosyalar’ı seçin.",
  "automation.step2": "“URL’nin İçeriğini Al” eylemini ekleyin.",
  "automation.step4":
    "Yöntem POST, üstbilgi Authorization: Bearer <token>, istek gövdesi Dosya = Kestirme Girdisi.",
  "automation.step5":
    "Banka uygulamasında bir ekstreyi dışa aktarın, Paylaş’a dokunun ve kestirmeyi seçin.",
  "spending.payee": "Ad",
  "review.title": "{month} özeti",
  "review.compare": "Geçen aya göre",
  "review.noCompare": "Karşılaştırılacak önceki ay yok.",
  "review.vsLast": "geçen ayki {amount} ile karşılaştırıldığında",
  "review.biggest": "En yüksek",
  "review.ahead": "Yaklaşanlar",
  "review.renewals":
    "İki hafta içinde {count, plural, one {# yenileme} other {# yenileme}}, yaklaşık {amount}",
  "review.noRenewals": "Önümüzdeki iki hafta içinde yenileme yok.",
  "review.owed": "{name} kişisinden alacak",
  "review.renewalsCount":
    "İki hafta içinde {count, plural, one {# yenileme} other {# yenileme}}",
  "share.expires": "{date} tarihine kadar",
  "share.revoke": "İptal et",
  "settings.section.workspace": "Çalışma alanı ve üyeler",
  "settings.section.workspaceHint":
    "Bu çalışma alanına kimlerin erişebileceği ve neler yapabileceği.",
  "settings.section.server": "Sunucu",
  "settings.section.serverHint":
    "Güncellemeler ve bu sunucuda hesabı olan herkes.",
  "account.name": "Ad",
  "account.nameHint": "Bu sunucudaki diğer kişilerin sizi nasıl göreceği.",
  "account.username": "Kullanıcı adı",
  "account.usernameHint":
    "Girişte kullanılır. 3–30 küçük harf, rakam, nokta, kısa çizgi veya alt çizgi.",
  "auth.username": "Kullanıcı adı",
  "auth.usernamePlaceholder": "Kullanıcı adınızı girin",
  "auth.passwordPlaceholder": "Parolanızı girin",
  "auth.usernameHint":
    "3–30 küçük harf, rakam, nokta, kısa çizgi veya alt çizgi.",
  "invite.gone": "Bu bağlantı artık çalışmıyor",
  "invite.goneHint":
    "Bağlantının süresi dolmuş, bağlantı kullanılmış veya iptal edilmiş. Yeni bir bağlantı isteyin.",
  "invite.home": "Dues’a git",
  "invite.joinTitle": "{workspace} alanına katılın",
  "invite.joinHint": "{name} sizi {role} olarak davet ediyor.",
  "invite.accountTitle": "Hesabınızı oluşturun",
  "invite.accountHint":
    "{name} sizi kendi Dues sunucusuna davet ediyor. Size özel bir çalışma alanınız olacak.",
  "invite.join": "Katıl",
  "invite.joined": "{workspace} alanına katıldınız",
  "invite.signInToJoin": "Katılmak için giriş yap",
  "invite.signedInAs": "{name} olarak giriş yapıldı",
  "invite.signOutHint":
    "Bu bağlantı yeni hesap oluşturur. Kullanmak için önce çıkış yapın.",
  "invite.create": "Hesap oluştur",
  "invite.resetTitle": "Yeni parola belirleyin",
  "invite.resetHint":
    "@{username} hesabı için. Diğer cihazlardaki oturumlar kapatılır, hesabın tüm geçiş anahtarları Dues’tan kaldırılır, oluşturduğu otomasyon belirteçleri ve bekleyen bağlantılar artık çalışmaz.",
  "invite.again": "Parolayı tekrar yazın",
  "invite.mismatch": "Parolalar eşleşmiyor",
  "invite.setPassword": "Parola belirle",
  "invite.passwordSet": "Parola belirlendi. @{username} olarak giriş yapın.",
  "people.link": "Bağlantı",
  "people.copy": "Kopyala",
  "people.copiedShort": "Kopyalandı",
  "people.linkHint":
    "Tek kullanımlıktır ve {days, plural, one {# gün} other {# gün}} geçerlidir. Bağlantıyı doğrudan ilgili kişiye gönderin.",
  "people.revoked": "Bağlantı iptal edildi",
  "people.you": "siz",
  "people.kind.join": "Katılım daveti",
  "people.kind.account": "Yeni hesap",
  "people.kind.reset": "Parola sıfırlama",
  "workspace.title": "Çalışma alanları",
  "workspace.switch": "{name} çalışma alanı, alan değiştir",
  "workspace.settings": "Çalışma alanı ayarları",
  "workspace.create": "Yeni çalışma alanı",
  "workspace.createHint":
    "Harcamaları, abonelikleri ve ayarları ayrı tutulan bir kayıt defteri. İstediğiniz kişileri davet edebilirsiniz.",
  "workspace.createAction": "Oluştur",
  "workspace.created": "Çalışma alanı oluşturuldu",
  "workspace.name": "Ad",
  "workspace.nameHint": "Tüm üyeler bu adı çalışma alanı seçicisinde görür.",
  "workspace.namePlaceholder": "Aile, Seyahat, Yan proje",
  "workspace.people": "{count, plural, one {# kişi} other {# kişi}}",
  "workspace.yourRole": "Rolünüz",
  "workspace.role.owner": "Sahip",
  "workspace.role.editor": "Düzenleyici",
  "workspace.role.viewer": "Görüntüleyici",
  "workspace.role.ownerHint":
    "Üyeleri yönetmek ve çalışma alanını silmek dahil her şeyi yapabilir.",
  "workspace.role.editorHint":
    "Mali kayıtları ve ayarları ekleyip değiştirebilir.",
  "workspace.role.viewerHint": "Her şeyi görebilir ancak değişiklik yapamaz.",
  "workspace.members": "Üyeler",
  "workspace.membersHint":
    "Buradaki herkes çalışma alanının tüm kayıtlarını görür. Her çalışma alanında en az bir sahip bulunur.",
  "workspace.roleOf": "{name} için rol",
  "workspace.remove": "Kaldır",
  "workspace.removeConfirm":
    "{name} bu çalışma alanına erişimini kaybeder ve bu alana ait otomasyon belirteçleri artık çalışmaz. Kişinin kendi çalışma alanları etkilenmez.",
  "workspace.invite": "Davet et",
  "workspace.inviteHint":
    "Bu sunucuda hesabı olan biri için tek kullanımlık bağlantı.",
  "workspace.inviteHintAdmin":
    "Tek kullanımlık bağlantı. Hesabı olmayan birinin hesap açabilmesi için aşağıdaki kutuyu işaretleyin.",
  "workspace.inviteRole": "Davet edilen kişinin rolü",
  "workspace.makeLink": "Bağlantı oluştur",
  "workspace.newAccount":
    "Kişinin hesabı yok: Bağlantıyla hesap oluşturabilsin",
  "workspace.rename": "Yeniden adlandır",
  "workspace.roleLabel": "Rol",
  "workspace.removeMember": "Çalışma alanından çıkar",
  "workspace.pending": "Bekleyen davetler",
  "workspace.pendingHint":
    "Henüz kullanılmamış bağlantılar. Yeniden kopyalayabilir veya iptal edebilirsiniz.",
  "workspace.inviteTitle": "“{name}” alanına davet et",
  "workspace.newAccountHint":
    "Bu seçenek kapalıysa bağlantı, sunucuda zaten hesabı olan biri içindir.",
  "workspace.leaveShort": "Ayrıl",
  "workspace.leaveHint":
    "Bu çalışma alanına erişiminiz sona erer. Diğer üyeler erişmeye devam eder.",
  "workspace.deleteHint":
    "Çalışma alanını ve içindeki her şeyi tüm üyeler için siler.",
  "workspace.danger": "Ayrıl veya sil",
  "workspace.leave": "Çalışma alanından ayrıl",
  "workspace.leaveConfirm":
    "{name} alanına erişiminizi kaybedersiniz. Sahip yetkisine sahip biri sizi yeniden davet edebilir.",
  "workspace.delete": "Çalışma alanını sil",
  "workspace.deleteConfirm":
    "{name} ve tüm kayıtları, çalışma alanındaki herkes için silinir. Sunucu dosyayı 30 gün boyunca çöp kutusunda tutar.",
  "workspace.deleteOnly":
    "Bu tek çalışma alanınız. Silmeden önce bir tane daha oluşturun.",
  "server.people": "Kişiler",
  "server.peopleHint":
    "Herkes kendi kullanıcı adıyla giriş yapar ve kendine özel bir çalışma alanına sahiptir.",
  "server.invite": "Kişi davet et",
  "server.inviteLinkHint":
    "Tek kullanımlıktır ve 7 gün geçerlidir. Davet edilen kişi bir kullanıcı adı ve parola seçer, kendine özel bir çalışma alanı alır.",
  "server.resetLinkHint":
    "Tek kullanımlıktır ve 2 gün geçerlidir. Bağlantıyı ilgili kişiye gönderin. Kişi bağlantıyla yeni parola belirler, hesabının tüm geçiş anahtarları Dues’tan kaldırılır ve oluşturduğu otomasyon belirteçleri ile bekleyen bağlantıları artık çalışmaz.",
  "server.admin": "Sunucu yöneticisi",
  "server.blocked": "engellendi",
  "server.active": "Son etkinlik: {date}",
  "server.neverActive": "hiç giriş yapmadı",
  "server.workspaces": "çalışma alanı: {count}",
  "server.actionsFor": "{name} için işlemler",
  "server.makeAdmin": "Sunucu yöneticisi yap",
  "server.removeAdmin": "Yönetici yetkisini kaldır",
  "server.resetLink": "Parola sıfırlama bağlantısı",
  "server.block": "Girişi engelle",
  "server.unblock": "Engeli kaldır",
  "server.delete": "Hesabı sil",
  "server.deleted": "Hesap silindi",
  "server.deleteConfirm":
    "{name} artık giriş yapamaz. Yalnızca bu kişinin kullandığı çalışma alanları silinir ve 30 gün boyunca sunucunun çöp kutusunda tutulur. Paylaşılan çalışma alanları diğer üyelerde kalır.",
  "workspace.viewOnly": "Salt okunur",
  "workspace.waitForSave":
    "Değişiklik kaydedilince çalışma alanını değiştirin.",
  "invite.createdSignIn": "Hesap oluşturuldu. Kullanıcı adınızla giriş yapın.",
  "auth.failedNoUsername":
    "Parola yanlış. Sunucuyu birden fazla kişi kullanıyorsa kullanıcı adınızı da girin.",
  "form.payment.view": "Ödeme",
  "workspace.readOnlyNote":
    "Bu çalışma alanını görüntüleyebilir ancak değiştiremezsiniz. Bir sahip size düzenleme yetkisi verebilir.",
  "people.copyLink": "Bağlantıyı kopyala",
  "people.linkCopied":
    "Bağlantı kopyalandı. Tek kullanımlıktır ve {days, plural, one {# gün} other {# gün}} geçerlidir.",
  "people.shownOnce": "bir kez gösterilir",
  "people.shownOnceHint":
    "Güvenlik için bağlantı yalnızca oluşturulduğunda gösterilir. Tekrar kopyalamak için mevcut bağlantıyı iptal edip yeni bir tane oluşturun.",
  "server.resetCopied":
    "Sıfırlama bağlantısı kopyalandı. Tek kullanımlıktır ve 2 gün geçerlidir. Yeni parola tüm cihazlardaki oturumları kapatır, hesabın tüm geçiş anahtarlarını Dues’tan kaldırır ve kişinin oluşturduğu otomasyon belirteçlerini ve bekleyen bağlantıları geçersiz kılar.",
  "avatar.title": "Resim",
  "avatar.hint":
    "Aynı çalışma alanını paylaştığınız kişiler görür. Resim eklemezseniz adınızın ilk harfi kullanılır.",
  "avatar.change": "Profil resmini değiştir",
  "avatar.changeWorkspace": "Çalışma alanı resmini değiştir",
  "avatar.upload": "Resim yükle",
  "avatar.remove": "Resmi kaldır",
  "service.noAccounts": "Henüz hesap yok.",
  "service.noPlans": "Henüz plan yok.",
  "people.copyFailedSecret": "Kopyalanamadı. Belirteci seçip elle kopyalayın.",
  "copy.ready": "Kopyalamaya hazır",
  "spending.operationsCount": "{count, plural, one {# satır} other {# satır}}",
  "spending.operationsMany":
    "{count, plural, one {# satırdan} other {# satırdan}} fazla",
  "spending.loadMoreRetry": "Daha fazla kayıt yüklenemedi. Tekrar deneyin",
  "spending.fileTooLarge": "Dosya {mb} MB sınırını aşıyor",
  "spending.dropToImport": "Ekstreyi içe aktarmak için bırakın",
  "spending.oneFileAtATime": "Ekstreleri tek tek içe aktarın",
  "spending.unsupportedFile":
    "{name} dosyası bir CSV, XLSX veya PDF ekstresi değil",
  "statements.undoTitle": "{name} dosyasının içe aktarımı geri alınsın mı?",
  "statements.undoImpact":
    "Dosyanın eklediği {count, plural, one {# satır} other {# satır}} kaldırılır. Toplamlar ve eşleşmeler yeniden hesaplanır.",
  "statements.undoEdited":
    "Elle düzenlediğiniz {count, plural, one {satırı} other {# satırı}} da kaldır (aksi halde kalır)",
  "statements.undoneKept":
    "{count, plural, one {# satır} other {# satır}} kaldırıldı, düzenlediğiniz {kept} satır tutuldu",
  "picker.search": "Ara…",
  "currency.label": "Toplamların para birimi",
  "currency.search": "Kod veya ad…",
  "currency.empty": "Böyle bir para birimi yok",
  "currency.yours": "Para birimleriniz",
  "currency.add": "Para birimi ekle",
  "currency.remove": "Toplamları artık {code} cinsinden gösterme",
  "spending.ratesLoading":
    "{currency} için döviz kurları hâlâ indiriliyor. Toplamlar kendiliğinden güncellenecek.",
  "spending.noRates":
    "Bu günler için {currency} döviz kuru yok, bu yüzden toplamlar bu para biriminde gösterilemiyor.",
  "timeZone.search": "Şehir veya bölge…",
  "timeZone.empty": "Bu adla bir saat dilimi bulunamadı",
  "timeZone.automatic": "Cihazla aynı",
  "timeZone.autoTag": "otomatik",
  "spending.rangeLabel": "Dönem",
  "spending.filterLabel": "Göster",
  "matchReview.banner":
    "Kontrol edilecek {count, plural, one {# ödeme eşleşmesi} other {# ödeme eşleşmesi}}",
  "matchReview.title": "Ödeme eşleşmelerini kontrol edin",
  "matchReview.hint":
    "Bu ekstre satırları birden fazla ödemeyle eşleşiyor. Doğru olanı seçin. Yeniden içe aktardığınızda seçiminiz korunur.",
  "matchReview.step": "{n} / {total}",
  "matchReview.which": "Bu hangi ödeme?",
  "matchReview.guessed": "otomatik seçildi",
  "matchReview.elsewhere": "artık başka satırda",
  "matchReview.none": "Abonelik değil",
  "matchReview.noneHint": "Günlük harcama olarak tut ve artık eşleştirme",
  "matchReview.skip": "Atla",
  "matchReview.confirm": "Onayla",
  "demo.opening": "Demo açılıyor",
  "demo.failed": "Demo açılamadı",
  "demo.retry": "Tekrar dene",
  "demo.left": "Demodan çıktınız",
  "demo.again": "Demoyu yeniden aç",
  "demo.title": "Dues demosu",
  "demo.hint":
    "Abonelikler, ekstreler ve bir geri ödeme talebi içeren örnek çalışma alanı. İnceleyebilir ve değişiklik yapabilirsiniz. Demo her saat sıfırlanır.",
  "demo.open": "Demoyu aç",
  "demo.banner": "Bu bir örnek veri demosu. Değişiklikler her saat sıfırlanır.",
  "demo.get": "Dues’u edin",
  "nav.payments": "Ödemeler",
  "nav.subscriptions": "Abonelikler",
  "nav.settings": "Ayarlar",
  "nav.active": "Şu anda etkin",
  "nav.add": "Ekle",
  "action.addPayment": "Ödeme ekle",
  "action.addService": "Hizmet ekle",
  "action.addAccount": "Hesap ekle",
  "action.addPlan": "Plan ekle",
  "action.save": "Kaydet",
  "action.saveChanges": "Değişiklikleri kaydet",
  "action.cancel": "Vazgeç",
  "action.delete": "Sil",
  "action.edit": "Düzenle",
  "action.duplicate": "Çoğalt",
  "action.renew": "Yenilemeyi kaydet",
  "action.changePlan": "Planı değiştir",
  "action.open": "Aç",
  "action.more": "Diğer işlemler",
  "action.view": "Görüntüle",
  "action.close": "Kapat",
  "toast.close": "Bildirimi kapat",
  "toast.region": "Bildirimler",
  "action.signOut": "Çıkış yap",
  "action.search": "Ara…",
  "action.clear": "Temizle",
  "action.create": "Oluştur",
  "action.copyId": "Kimliği kopyala",
  "action.moveTo": "Hesaba taşı",
  "action.setPlan": "Plan seç",
  "action.setStatus": "Durumu belirle",
  "action.markDuplicate": "Şu kaydın kopyası olarak işaretle…",
  "action.unlinkDuplicate": "Kopya bağlantısını kaldır",
  "action.archive": "Arşivle",
  "action.unarchive": "Arşivden çıkar",
  "action.viewPayments": "Ödemeleri görüntüle",
  "action.openLink": "Sipariş sayfasını aç",
  "action.theme": "Tema",
  "action.language": "Dil",
  "action.selectAll": "Tümünü seç",
  "list.more": "{count} tane daha göster",
  "list.all": "Tümünü göster",
  "list.less": "Daha az göster",
  "list.count": "{shown} / {total}",
  "list.countAll": "{total} kaydın tümü",
  "payments.earlier": "Önceki ayları göster",
  "payments.shownOf":
    "{total, plural, one {# ödemeden} other {# ödemeden}} {shown} tanesi",
  "action.export": "Dışa aktar",
  "action.import": "İçe aktar",
  "action.continue": "Devam et",
  "action.back": "Geri",
  "theme.light": "Açık",
  "theme.dark": "Koyu",
  "theme.system": "Sistem",
  "kind.subscription": "Abonelik",
  "kind.one_time": "Tek seferlik",
  "kind.top_up": "Bakiye yükleme",
  "kind.refund": "Para iadesi",
  "kind.subscription.hint": "Belirli bir süre erişim sağlar ve yenilenir",
  "kind.one_time.hint":
    "Tek seferlik ücret veya ömür boyu erişim sağlayan satın alma",
  "kind.top_up.hint": "Ön ödemeli kredi veya bakiye, örneğin OpenRouter’a +$10",
  "kind.refund.hint": "Size iade edilen para",
  "status.paid": "Ödendi",
  "status.pending": "Beklemede",
  "status.void": "Geçersiz",
  "status.failed": "Başarısız",
  "account.status.active": "Etkin",
  "account.status.scheduled": "Daha sonra başlar",
  "account.status.due_soon": "Yakında yenilenir",
  "account.status.grace": "Gecikmiş, ek süre içinde",
  "account.status.expired": "Süresi geçmiş",
  "account.status.ended": "Sona erdi",
  "account.status.one_time": "Yenilenmez",
  "account.status.empty": "Ödeme yok",
  "account.status.banned": "Engellendi",
  "account.kyc": "Belgelerle doğrulandı (KYC)",
  "account.kycHint": "Kimlik belgelerle doğrulandı",
  "account.banned": "Hizmet tarafından engellendi",
  "account.bannedOn": "Engellenme tarihi",
  "account.bannedHint":
    "Engellemeden sonraki ücretli süre erişim süresinden sayılmaz. Ödenen tutar toplamda kalır.",
  "action.cancelRenewal": "Aboneliği iptal et",
  "action.resumeRenewal": "Yenilemeleri sürdür",
  "action.markBanned": "Engellendi olarak işaretle",
  "action.unban": "Engeli kaldır",
  "account.cancelled": "Abonelik iptal edildi. Yeni yenileme beklenmiyor.",
  "account.resumed": "Yenilemeler yeniden başlatıldı",
  "account.bannedToast": "Hesap engellendi olarak işaretlendi",
  "subs.bannedOn": "Engellendi: {date}",
  "renewal.auto": "Otomatik yenilenir",
  "renewal.manual": "Elle yenilenir",
  "renewal.off": "İptal edildi",
  "interval.day": "gün",
  "interval.week": "hafta",
  "interval.month": "ay",
  "interval.year": "yıl",
  "interval.every": "{count} {unit} arayla",
  "interval.monthly": "Aylık",
  "interval.yearly": "Yıllık",
  "overview.title": "Genel bakış",
  "overview.subtitle": "Paranızın nereye gittiği, {currency} cinsinden.",
  "overview.thisMonth": "Bu ay",
  "overview.lastMonth": "Geçen ay",
  "overview.runRate": "Aylık yenileme maliyeti",
  "overview.runRateHint": "Etkin yenilemelerin aylık maliyeti",
  "overview.yearToDate": "Yılbaşından bu yana",
  "overview.last12": "Son 12 ay",
  "overview.allTime": "Tüm zamanlar",
  "overview.activeAccounts":
    "{services, plural, one {# hizmette} other {# hizmette}} {count, plural, one {# etkin hesap} other {# etkin hesap}}",
  "overview.spendByMonth": "Aylara göre harcama",
  "overview.byService": "Hizmete göre",
  "overview.upcoming": "Yaklaşan yenilemeler",
  "overview.upcomingEmpty": "Önümüzdeki 30 gün içinde yenileme yok.",
  "overview.dueIn": "{days} gün sonra",
  "overview.dueToday": "bugün",
  "overview.paidBackBy": "{name} geri öder",
  "overview.overdue": "{days} gün gecikmiş",
  "overview.other": "Diğer",
  "overview.recent": "Son ödemeler",
  "overview.incomplete":
    "{count, plural, one {# ödemenin kuru henüz yok ve ödeme toplamlara dahil edilmedi.} other {# ödemenin kuru henüz yok ve ödemeler toplamlara dahil edilmedi.}}",
  "overview.range.12": "12 ay",
  "overview.range.24": "24 ay",
  "overview.range.all": "Tümü",
  "empty.title": "Kayıt defteriniz boş",
  "empty.body":
    "İlk ödemenizi kaydedin. Hizmetleri, hesapları ve planları doğrudan formdan oluşturabilirsiniz.",
  "payments.title": "Ödemeler",
  "payments.subtitle":
    "Kaydedilen tüm tahsilatlar, para iadeleri ve faturalar.",
  "payments.count": "{count, plural, one {# kayıt} other {# kayıt}}",
  "payments.selected": "{count} seçildi",
  "payments.filter.service": "Hizmet",
  "payments.filter.all": "Tümü",
  "payments.filter.kind": "Tür",
  "payments.filter.status": "Durum",
  "payments.filter.review": "Kontrol gerekli",
  "payments.filter.reviewHint":
    "Planı olmayan abonelik, eksik kur veya kartın para biriminde olmayan ödeme",
  "payments.filter.excluded": "Toplamlara dahil edilmeyenler",
  "payments.col.date": "Tarih",
  "payments.col.service": "Hizmet",
  "payments.col.plan": "Plan",
  "payments.col.amount": "Tutar",
  "payments.col.converted": "{currency} cinsinden",
  "payments.col.channel": "Ödeme kanalı",
  "payments.noResults": "Bu filtrelere uyan ödeme yok.",
  "payments.selectRow": "{name}, {date} kaydını seç",
  "payments.duplicateOf": "Başka bir kaydın kopyası, toplamlara dahil edilmez",
  "payments.fromBalance": "Bakiyeden",
  "payments.fromBalanceHint":
    "Hizmet bakiyesinden ödendi — bakiye yüklemesi üzerinden sayılır",
  "payments.toBalance": "Bakiyeye",
  "payments.toBalanceHint":
    "Hizmet bakiyesine iade edildi — toplamlara dahil edilmez",
  "payments.refundOf": "Bir ödemenin para iadesi",
  "payments.noRate": "Bu gün için henüz kur yok",
  "payments.deleteConfirm":
    "{count, plural, one {# ödeme} other {# ödeme}} silinsin mi? Bu işlem geri alınamaz.",
  "payments.deleted": "{count, plural, one {# ödeme} other {# ödeme}} silindi",
  "payments.updated":
    "{count, plural, one {# ödeme} other {# ödeme}} güncellendi",
  "payments.pickDuplicate": "Asıl kaydı seçin",
  "payments.pickDuplicateHint":
    "Seçilen ödeme geçmişte kalır ancak toplamlara dahil edilmez.",
  "payments.period": "{start} – {end}",
  "subs.title": "Abonelikler",
  "subs.subtitle":
    "Hizmetler, ödeme yaptığınız hesaplar ve bu hesapların plan geçmişi.",
  "subs.accounts": "{count, plural, one {# hesap} other {# hesap}}",
  "subs.spent": "Harcanan",
  "subs.perMonth": "/ay",
  "subs.coveredUntil": "{date} tarihine kadar ödendi",
  "subs.lapsedOn": "Süresi {date} tarihinde doldu",
  "subs.nextDue": "Sonraki: {date}",
  "subs.balance": "Bakiye",
  "subs.payments": "{count, plural, one {# ödeme} other {# ödeme}}",
  "subs.timeline": "Plan geçmişi",
  "subs.noPlan": "Plan belirlenmedi",
  "subs.upgrade": "Üst plana geçiş",
  "subs.downgrade": "Alt plana geçiş",
  "subs.switch": "Plan değişikliği",
  "subs.showInactive":
    "{count, plural, one {# etkin olmayan hesabı} other {# etkin olmayan hesabı}} göster",
  "subs.showArchived": "Arşivlenenleri göster",
  "subs.emptyService":
    "Henüz hesap yok. Hesap ekleyin veya bir ödeme kaydedin, hesap otomatik oluşturulsun.",
  "subs.emptyTitle": "Henüz abonelik yok",
  "subs.emptyBody":
    "Ödediğiniz bir hizmeti ekleyin ya da bir ödeme kaydedin; burada görünür.",
  "money.methodsEmpty":
    "Henüz kart veya hesap yok. Ödeme yaptıklarınızı ekleyin; her birinden ne kadar harcandığını görün.",
  "service.plans": "Planlar",
  "service.plansHint":
    "Seviye sırası, daha üst veya daha alt bir plana geçişi belirlemek için kullanılır.",
  "service.accounts": "Hesaplar",
  "service.archive": "Arşivlenenler · {count}",
  "service.archiveBanned": "Engellenenleri arşivle ({count})",
  "service.archivedBanned": "Arşivlendi: {count}",
  "service.history": "Geçmiş",
  "service.deleteConfirm":
    "{name} silinsin mi? Yalnızca hiç ödeme kaydı yoksa silinebilir.",
  "service.notFound": "Hizmet bulunamadı",
  "form.payment.new": "Yeni ödeme",
  "form.payment.edit": "Ödemeyi düzenle",
  "form.payment.changePlan": "Planı değiştir",
  "form.replacingHint":
    "{plan} yerine geçer — önceki dönem {date} tarihinde biter",
  "form.proratedRefund": "Eski plan için kısmi para iadesi",
  "form.proratedRefundHint":
    "Kullanılmayan günlerin iadesini kaydedin (hesaba geçene kadar bekliyor bırakabilirsiniz)",
  "form.endRefundedPeriod": "Aboneliği bu tarihte sonlandır",
  "form.endRefundedPeriodHint":
    "İade edilen dönemi {date} tarihine kısaltır, artık aktif sayılmaz",
  "form.service": "Hizmet",
  "form.servicePlaceholder": "Claude, Netflix, iCloud…",
  "form.createService": "“{name}” hizmetini oluştur",
  "form.account": "Hesap",
  "form.accountPlaceholder": "Ana hesap",
  "form.createAccount": "“{name}” hesabını oluştur",
  "form.plan": "Plan",
  "form.planPlaceholder": "Pro, Max 20x…",
  "form.createPlan": "“{name}” planını oluştur",
  "form.noPlan": "Plan yok",
  "form.kind": "Tür",
  "form.amount": "Tutar",
  "form.currency": "Para birimi",
  "form.date": "Ödeme tarihi",
  "form.status": "Durum",
  "form.fromBalance": "Hizmet bakiyesinden ödendi",
  "form.fromBalanceHint":
    "Bakiye yüklemesiyle sayılır — kart, ödeyen ve bütçe olmadan",
  "form.toBalance": "Hizmet bakiyesine iade edildi",
  "form.toBalanceHint": "Bakiyeye geri eklenir — karta iade olarak sayılmaz",
  "form.period": "Kapsadığı dönem",
  "form.periodAuto": "Ödeme tarihinden itibaren bir faturalama dönemi",
  "form.periodStart": "Başlangıç",
  "form.periodEnd": "Bitiş",
  "form.periodMonths": "{count} ay",
  "form.periodYears": "{count} yıl",
  "form.seats": "Kullanıcı sayısı",
  "form.channel": "Ödeme kanalı",
  "form.channelPlaceholder": "Doğrudan, aracı satıcı, arkadaş…",
  "form.note": "Not",
  "form.notePlaceholder": "Hatırlamaya değer bir ayrıntı",
  "form.more": "Diğer ayrıntılar",
  "form.credited": "Yüklenen",
  "form.notCredited": "{amount} yüklenmedi",
  "form.faceValue": "Asıl fiyat",
  "form.faceValueHint":
    "Bir kart veya aracı satıcı bu para biriminde çektiyse, diğer para birimindeki fiyat",
  "form.externalId": "Sipariş / fatura kimliği",
  "form.sourceUrl": "Bağlantı",
  "form.name": "Ad",
  "form.website": "Web sitesi",
  "form.category": "Kategori",
  "form.categoryPlaceholder": "Yapay zeka, Video, Bulut…",
  "form.color": "Renk",
  "form.graceDays": "Ek süre (gün)",
  "form.graceHint":
    "Dönem bittikten sonra erişimin devam ettiği süre. Bu süre içinde yapılan ödeme aboneliği sürdürür. Boş bırakılırsa {days, plural, one {# gün} other {# gün}}.",
  "form.notes": "Notlar",
  "form.label": "Etiket",
  "form.login": "Kullanıcı adı veya e-posta",
  "form.loginHint": "Yalnızca sunucunuzda saklanır",
  "form.renewal": "Yenileme",
  "form.interval": "Faturalama aralığı",
  "form.rank": "Plan seviyesi",
  "form.listPrice": "Liste fiyatı",
  "form.required": "Zorunlu",
  "form.invalidAmount": "19.99 gibi bir tutar girin",
  "form.webAddressInvalid":
    "https://example.com gibi bir web adresi girin veya alanı temizleyin",
  "form.webAddressTooLong": "Adres çok uzun",
  "form.saved": "Kaydedildi",
  "form.created": "Kayıt eklendi",
  "icon.change": "Simgeyi değiştir",
  "icon.title": "Simge",
  "icon.catalog": "Marka simgeleri",
  "icon.searchPlaceholder": "3.400 markada ara…",
  "icon.fromWebsite": "Web sitesinden",
  "icon.upload": "Yükle",
  "icon.monogram": "Baş harfleri kullan",
  "icon.fetched": "Simge web sitesinden alındı",
  "icon.uploaded": "Simge yüklendi",
  "icon.tooLarge": "Resim 300 KB’tan küçük olmalı",
  "icon.fetchFailed":
    "Bu web sitesinden simge alınamadı. Bunun yerine bir simge yükleyin.",
  "icon.needsWebsite": "Önce web sitesini girin",
  "icon.attribution":
    "Marka simgeleri Simple Icons’tan (CC0). Ticari markalar sahiplerine aittir.",
  "icon.hintNew":
    "Kaydettikten sonra bir simge yükleyin veya web sitesinden alın.",
  "settings.section.general": "Bölge ve para birimi",
  "settings.section.generalHint":
    "Dil, saat dilimi ve toplamların gösterileceği para birimi.",
  "settings.section.appearance": "Görünüm",
  "settings.section.appearanceHint":
    "Açık ve koyu temalar, kendi temalarınız ve efektler.",
  "settings.section.data": "Veriler",
  "settings.section.dataHint": "Döviz kurları, yedekler ve içe aktarma.",
  "nav.badge.spending": "{n} kayıt sınıflandırılacak veya kontrol edilecek",
  "nav.badge.subscriptions":
    "{n} hesap yakında yenilenecek veya ek süre içinde",
  "nav.badge.money":
    "Geri ödemesi istenecek {n, plural, one {# tahsilat} other {# tahsilat}}",
  "error.updating": "Uygulama yeni sürüme güncelleniyor…",
  "error.title": "Bu sayfa görüntülenemedi.",
  "error.retry": "Tekrar dene",
  "error.network":
    "Sunucuyla bağlantı kesildi. Bağlantıyı kontrol edin, ardından bunun kaydedilip kaydedilmediğini görmek için sayfayı yenileyin.",
  "error.unexpected": "Bir şeyler ters gitti. Yeniden deneyin.",
  "error.invalid": "Bazı bilgiler geçersiz. Kontrol edip yeniden deneyin.",
  "error.signedOut":
    "Oturumunuz sona erdi. Devam etmek için yeniden giriş yapın.",
  "error.signInAgain": "Bunu yapmak için yeniden giriş yapın.",
  "error.forbidden": "Bunu yapma izniniz yok.",
  "error.viewOnly": "Bu çalışma alanında yalnızca görüntüleyebilirsiniz.",
  "error.notFound":
    "Bu artık yok. Güncel durumu görmek için sayfayı yenileyin.",
  "error.conflict": "Kaydedilmedi: zaten kayıtlı olanlarla çelişiyor.",
  "error.tooLarge": "Dosya çok büyük.",
  "error.unreadable": "Dues bunu okuyamadı. Kontrol edip yeniden deneyin.",
  "error.tooMany": "Çok fazla deneme. Bir dakika bekleyip yeniden deneyin.",
  "error.busy": "Sunucu meşgul. Birazdan yeniden deneyin.",
  "error.server":
    "Sunucu bu işlemi tamamlayamadı. Yeniden denemeden önce kaydedilip kaydedilmediğini görmek için sayfayı yenileyin.",
  "error.demo": "Bu, demoda kullanılamaz.",
  "error.blocked": "Bu hesap engellendi. Bir sunucu yöneticisine danışın.",
  "error.setupToken":
    "Bu kurulum belirteci yanlış. Sunucudan yeniden kopyalayın.",
  "error.setupDone": "Bu sunucu zaten kurulu. Bunun yerine giriş yapın.",
  "error.payerNameTaken":
    "Bu adda başka bir geri ödeyen zaten var. Farklı bir ad seçin.",
  "error.serviceNameTaken":
    "Bu adda başka bir hizmet zaten var. Farklı bir ad seçin.",
  "error.planNameTaken":
    "Bu hizmette bu adda bir plan zaten var. Farklı bir ad seçin.",
  "error.usernameTaken": "Bu kullanıcı adı alınmış. Başka bir tane seçin.",
  "error.usernameRules":
    "Kullanıcı adı 3 ile 30 arasında Latin harfi, rakam, nokta, kısa çizgi veya alt çizgiden oluşur.",
  "error.passwordShort": "Parola en az 10 karakter olmalı.",
  "error.passwordLong": "Parola çok uzun.",
  "error.wrongPassword": "Mevcut parola yanlış.",
  "error.payerHasRequests":
    "Bu geri ödeyenin talepleri olduğu için silinemez. Önce talepleri silin veya geri ödeyeni arşivleyin.",
  "error.payerFundsBudget":
    "Bu geri ödeyen bir bütçeye para verdiği için silinemez. Bunun yerine arşivleyin.",
  "error.serviceHasPayments":
    "Bu hizmetin hâlâ ödemeleri var. Önce onları taşıyın veya silin.",
  "error.accountHasPayments":
    "Bu hesabın hâlâ ödemeleri var. Önce onları taşıyın veya silin.",
  "error.moneyAccountHasImports":
    "Önce bu hesabın ekstre içe aktarmalarını silin veya geri alın.",
  "error.moneyAccountCurrency":
    "İşlemleri olan bir hesap para birimini korur. Yeni para birimi için başka bir hesap ekleyin.",
  "error.statementLineDelete":
    "Ekstre satırları silinemez. Bunun yerine içe aktarmalarını geri alın.",
  "error.budgetHasCharges":
    "Bu bütçeye atanmış çekimler var. Önce onları taşıyın veya bütçeyi durdurun.",
  "error.budgetPastMonths":
    "Bu bütçe geçmiş ayları zaten saydı. Neyi saydığını değiştirmek için durdurup yeni bir bütçe oluşturun.",
  "error.budgetPastMonthsStop":
    "Bu bütçe geçmiş ayları zaten saydı. Bunun yerine durdurun.",
  "error.inRequest": "Bu bir geri ödeme talebinin parçası. Önce talebi silin.",
  "error.importInRequest":
    "Bu içe aktarmanın bazı satırları bir geri ödeme talebinin parçası. Önce talebi silin.",
  "error.requestPaid":
    "Bu talep için zaten para alındı. Önce o geri ödemeyi geri alın.",
  "error.moreThanOwed": "Bu, hâlâ borçlu olunan tutardan fazla.",
  "error.partOfPayback":
    "Bu daha büyük bir geri ödemenin parçası. Bunun yerine geri ödemenin tamamını geri alın.",
  "error.markPaymentPaidBack":
    "Bunun yerine abonelik ödemesini geri ödendi olarak işaretleyin.",
  "error.periodOrder": "Dönem, başlamadan önce bitemez.",
  "error.splitLines": "Bölünmüş satırlar tek tek düzenlenir.",
  "error.cardCurrency": "Önce kartın para birimini belirleyin.",
  "error.unsafePattern":
    "Bu desen kullanılamaz. Basitleştirip yeniden deneyin.",
  "error.onlyWorkspace":
    "Bu tek çalışma alanınız. Silmeden önce başka bir tane oluşturun.",
  "error.onlyMember": "Tek üye sizsiniz. Bunun yerine çalışma alanını silin.",
  "error.lastOwner":
    "Bir çalışma alanının en az bir sahibi olmalı. Önce başka birini sahip yapın.",
  "error.theyLastOwner":
    "Bu kişi paylaşılan bir çalışma alanının tek sahibi. Önce başka birini sahip yapın.",
  "error.ownAccountDelete": "Kendi hesabınızı silemezsiniz.",
  "error.ownAccountBlock": "Kendi hesabınızı engelleyemezsiniz.",
  "error.lastAdmin":
    "Bir sunucunun en az bir yöneticisi olmalı. Önce başka birini yönetici yapın.",
  "error.themeLimit":
    "En fazla 24 kendi temanızı tutabilirsiniz. Yenisini eklemek için birini silin.",
  "error.contrast":
    "Bazı renklerin kontrastı yetersiz. Ayarlayıp yeniden kaydedin.",
  "error.calendarsOff": "Bu sunucuda takvimler kapalı.",
  "error.sessionGone": "O oturum zaten sona erdi.",
  "error.thisSession": "Bu cihazdaki oturumu sonlandırmak için çıkış yapın.",
  "error.linkExpired":
    "Bu bağlantının süresi doldu veya zaten kullanıldı. Yenisini isteyin.",
  "error.fileEmpty": "Dosya boş veya çok büyük.",
  "error.notStatement":
    "Bu dosya, Dues’un okuyabildiği bir banka ekstresine benzemiyor.",
  "error.statementRows":
    "Ekstrede çok fazla satır var. Daha kısa bir dönemi dışa aktarın.",
  "error.pdfPages":
    "PDF’de çok fazla sayfa var (en fazla {count}). Daha kısa bir dönemi dışa aktarın.",
  "error.statementCurrencyCode":
    "Ekstre, Dues’un tanımadığı bir para biriminde ({currency}).",
  "error.statementEmpty": "Ekstrede işlem bulunamadı.",
  "error.statementAccount": "Ekstrede hesap numarası bulunamadı.",
  "error.statementColumns":
    "Ekstrede Dues’un ihtiyaç duyduğu sütunlar eksik. Bankanın olağan biçiminde yeniden dışa aktarın.",
  "error.statementQuote": "CSV dosyası bozuk: bir tırnak işareti kapatılmamış.",
  "error.pictureType": "PNG, JPEG veya WebP görüntü kullanın.",
  "error.pictureSize": "Görüntü çok büyük.",
  "error.iconType": "PNG, JPEG, WebP, GIF, ICO veya SVG görüntü kullanın.",
  "error.iconSize": "Görüntü 300 KB’tan büyük.",
  "error.iconWebsite": "Önce hizmetin web sitesini ekleyin.",
  "error.changedMeanwhile":
    "Bu arada burada bir şey değişti. Sayfayı yenileyip yeniden deneyin.",
  "error.paymentTaken":
    "Bu ödeme başka bir ekstre satırı için zaten onaylandı. Bu satır için başka bir ödeme seçin.",
  "error.accountCurrency":
    "Bu kart veya hesap artık {currency} ile tutuluyor. Tutarı kontrol edip yeniden kaydedin.",
  "error.applied":
    "Değişiklik kaydedildi, ancak onayı kayboldu. Görmek için sayfayı yenileyin ve tekrar yapmayın.",
  "error.noRate":
    "{day} için {currency} kuru yok, bu yüzden tutar henüz çevrilemiyor.",
  "error.budgetOverlap":
    "{day} tarihinden itibaren iki bütçe aynı çekimleri sayardı. Bu günden önce birini durdurun veya para birimlerini daraltın.",
  "error.periodEndRange":
    "Bir ayın dönemi, başladığı gün olan {day} ile sonraki ayın sonu arasında biter.",
  "error.budgetRunsAgain":
    "Bu bütçe {day} tarihinden itibaren yeniden geçerli; saydığı günler saydıklarını korur. Henüz başlamamış bir aydan itibaren durdurun.",
  "error.budgetStopped":
    "Bu bütçe {day} tarihinde durduruldu. O günden veya daha sonraki bir aydan itibaren yeniden başlatın.",
  "error.budgetStopBegun":
    "Bir bütçe, aylarından birinin başladığı yerde durur ve bu ay {day} tarihinde başladı. Henüz başlamamış bir aydan itibaren durdurun.",
  "error.budgetEnds":
    "Bir bütçe erken biten en fazla {count, plural, one {# ay} other {# ay}} tutar.",
  "error.budgetNoPeriod":
    "Bütçenin {month} içinde bitirilecek bir dönemi yok. Önce o aya bir tutar verin.",
  "error.repeatDebit":
    "Yalnızca bir ödemeye bağlanmamış abonelik ücretleri için hatırlatıcı ayarlayabilirsiniz.",
  "error.offBudget":
    "Bütçelerin dışında bırakılan bir çekim bir bütçeye sayılamaz.",
  "error.paidBackBudget":
    "Birinin geri ödediği bir çekim hiçbir bütçeye sayılmaz.",
  "error.balanceTopUp": "Bakiye yükleme bakiyeyi artırır, bakiyeden ödenemez.",
  "error.balanceCard":
    "Bakiyeden ödenen bir çekimin kartı olmaz — kartla bakiye yüklemesi ödenmiştir.",
  "error.balancePayer":
    "Bakiyeden ödenen bir çekim tek başına değil, bakiye yüklemesiyle geri ödenir.",
  "error.balanceBudget":
    "Bakiyeden ödenen bir çekim hiçbir bütçeye sayılmaz — bakiye yüklemesi sayılır.",
  "error.balanceLinkedLine":
    "Bu ödemeyi bakiyeden ödendi olarak işaretlemeden önce ekstre satırının bağlantısını kaldırın.",
  "error.replaceNeeded":
    "Kısmi iade kaydetmek için değiştirilen aboneliği seçin.",
  "error.replaceKind":
    "Önceki bir dönemin yerini yalnızca yeni bir abonelik alabilir.",
  "error.replaceAccount": "Değiştirilen ödeme başka bir hesaba ait.",
  "error.replacePaid": "Yalnızca ödenmiş bir abonelik dönemi değiştirilebilir.",
  "error.replaceOrder":
    "Yeni plan, değiştirilen dönemin başlangıcından önce başlayamaz.",
  "error.replaceEnded":
    "Değiştirilen dönem, yeni plan başlamadan önce zaten sona ermiş.",
  "error.nothingToRequest": "Talep edilecek bir şey kalmadı.",
  "error.onlyPaid": "Yalnızca ödenmiş ve sayılan çekimler talep edilebilir.",
  "error.nothingOwed": "Seçilen çekimler ve iadeler geriye borç bırakmıyor.",
  "error.paysForNothing":
    "Bu para, hâlâ borçlu olunan hiçbir şeyi karşılamıyor.",
  "error.requestTotal": "Talep toplamı sıfırdan büyük olmalı.",
  "error.statementCurrency":
    "Ekstre {statement}, hesap ise {account} cinsinden. {statement} cinsinden bir hesap seçin.",
  "error.accountAmount": "Hesap {currency} cinsinden: yalnızca tutarı girin.",
  "error.cardDrawsOn":
    "Bu kart {currency} cinsinden olan {name} hesabından çekiliyor, bu yüzden {currency} ile tahsil edilir.",
  "error.cardOtherAccount": "Bu kart başka bir hesaptan çekiliyor.",
  "error.cardAccountCurrency":
    "Bu kart {card} ile tahsil ediliyor, hesap ise {account} cinsinden.",
  "error.cardChargedIn":
    "Bu kart {card} ile tahsil ediliyor: {card} olarak çekilen tutarı kaydedin, {price} cinsinden fiyatı nominal değer olarak girin.",
  "error.twoAccounts": "Ekstredeki iki hesap aynı hesaba yönlendirilemez.",
  "error.wholeLine":
    "Bir ödemenin çekimi yalnızca kayda geçmiş bütün bir satır olabilir.",
  "error.linkHidden": "Bu bağlantı yeniden gösterilemez. Yenisini oluşturun.",
  "error.noPassword": "Bu hesabın parolası yok.",
  "error.channelLimit":
    "En fazla {count, plural, one {# kanal} other {# kanal}} olabilir. Yenisini eklemek için birini kaldırın.",
  "error.pushLimit":
    "Anlık bildirim için en fazla {count, plural, one {# cihaz} other {# cihaz}} olabilir. Yenisini eklemek için birini kaldırın.",
  "error.pictureDimensions":
    "En fazla 1024 × 1024 piksel boyutunda bir görüntü kullanın.",
  "error.stillSaving":
    "Bu hâlâ kaydediliyor. Biraz bekleyip burada yeniden deneyin.",
  "error.unclearSave":
    "Bunun kaydedilip kaydedilmediği belli değil. Tekrar yapmadan önce sayfayı yenileyip kontrol edin.",
  "error.nothingSavedReopen":
    "Hiçbir şey kaydedilmedi. Formu kapatıp yeniden deneyin.",
  "error.periodEndMismatch":
    "{month} dönemi {end} tarihinde bitecek şekilde ayarlı, ancak {start} tarihinde başlıyor ve sonraki dönem {next} tarihinde başlıyor. Önce bitişini veya sonrakinin başlangıcını taşıyın.",
  "error.leftover":
    "Bu paranın karşıladıklarından sonra {amount} artıyor. Karşılanacak daha fazla şey seçin veya kalanı yuvarlama ya da hediye olarak tutun.",
  "error.nothingLeft": "Tutulacak bir artan yok.",
  "error.notificationsOff": "Bu sunucuda bildirimler kapalı.",
  "error.pushOff": "Bu sunucuda anlık hatırlatmalar kapalı.",
  "error.channelsOff": "Bu sunucuda hatırlatma kanalları kapalı.",
  "error.iconsOff": "Bu sunucuda simge alma kapalı.",
  "error.fxSyncOff": "Bu sunucuda döviz kuru indirme kapalı.",
  "error.pushTaken": "Bu tarayıcıda hatırlatmaları başka biri açtı.",
  "error.calendarExists":
    "Bu çalışma alanının zaten bir takvim bağlantısı var. Bunun yerine yeniden oluşturun.",
  "error.reenterCredentials":
    "Kayıtlı kimlik bilgileri okunamıyor. Yeniden girin.",
  "error.reenterAddress": "Kayıtlı adres okunamıyor. Yeniden girin.",
  "error.reenterToken": "Yeni sunucu için erişim belirtecini yeniden girin.",
  "error.hasDuplicates":
    "Bu ödemeye yinelenen kayıt olarak başka kayıtlar bağlı. Önce bağlantılarını kaldırın.",
  "error.linkPrimary": "Başka bir yinelenen kayda değil, ana kayda bağlayın.",
  "error.networkRead":
    "Dues sunucuya ulaşamadı. Bağlantıyı kontrol edip yeniden deneyin.",
  "error.serverRead":
    "Sunucu bu işlemi tamamlayamadı. Daha sonra yeniden deneyin.",
  "error.statementTotals":
    "Bu T-Bank ekstresindeki tüm işlemler okunamadı: toplamlar tutmuyor. Bunun yerine T-Bank web sitesinden CSV dışa aktarın.",
  "error.sberBalances":
    "Bu Sber ekstresindeki tüm işlemler okunamadı: işlemler ekstrede gösterilen bakiyelerle tutmuyor, bu yüzden hiçbir şey içe aktarılmadı.",
  "error.sberOperation":
    "Bu Sber ekstresindeki {day} tarihli işlem (metnin {line}. satırı) okunamadı, bu yüzden hiçbir şey içe aktarılmadı.",
  "error.sberOpening":
    "Bu Sber ekstresindeki {day} tarihli işlemin tutarı (metnin {line}. satırı) iki şekilde okunabiliyor ve bunu belirleyecek ekstrenin açılış bakiyesi ya da toplamları bulunamadı veya tutmuyor. Hiçbir şey içe aktarılmadı.",
  "error.statementPdf":
    "Dues bu PDF ekstreyi okuyamıyor. Bankanız sunuyorsa CSV veya XLSX dışa aktarın.",
  "error.statementFormat": "Bu ekstrede tarih ve tutar sütunları bulunamadı.",
  "error.statementUnreadable": "Bu dosya okunamıyor. Hasarlı olabilir.",
  "error.crossOrigin":
    "Sayfa yapılandırılmış adresinde (DUES_BASE_URL) açık olmadığı için sunucu bunu reddetti. Dues’u o adreste açın.",
  "error.channelSecretSize": "İmzalama sırrı 24 ile 64 bayt arasındadır.",
  "error.channelSecretPrefix": "İmzalama sırrı whsec_ ile başlar.",
  "error.channelAddress":
    "Kullanıcı adı ve parola içermeyen bir http veya https adresi girin.",
  "error.channelTopic": "Yalnızca harf, rakam, - ve _ kullanın.",
  "error.channelTokenAscii":
    "Erişim belirteci yalnızca Latin harfleri, rakamlar ve basit noktalama içerebilir.",
  "error.channelChatId": "Sohbet bir sayı ya da @ad olmalıdır.",
  "error.channelBotToken":
    "Bu, @BotFather’dan alınmış bir bot belirtecine benzemiyor. Yeniden kopyalayın.",
  "error.channelServerQuery": "Sunucu adresinde sorgu olamaz.",
  "error.channelWebhook":
    "Webhook adresini (…/api/webhook/<id>) veya bir Nabu Casa cloudhook’unu kullanın.",
  "tour.invite.title": "Dues’a hoş geldiniz",
  "tour.invite.body":
    "Gerçekten kullanacağınız ekranlarda kısa bir tur. İstediğiniz an bırakabilirsiniz.",
  "tour.start": "Tura başla",
  "tour.skip": "Atla",
  "tour.prev": "Geri",
  "tour.finish": "Turu bitir",
  "tour.finishShort": "Bitir",
  "tour.close": "Turu kapat",
  "tour.settings": "Uygulama turu",
  "tour.settingsHint":
    "Kendi kayıtlarınız üzerinde, ana ekranlarda kısa bir tur.",
  "tour.again": "Turu göster",
  "tour.go.overview": "Genel bakışı aç",
  "tour.go.spending": "Harcamaları aç",
  "tour.go.subscriptions": "Abonelikleri aç",
  "tour.go.service": "{name} sayfasını aç",
  "tour.go.money": "Para sayfasını aç",
  "tour.go.next": "İleri",
  "tour.month.title": "Bu aya neler sayılıyor",
  "tour.month.body":
    "Buraya ödenmiş kayıtlar, hizmet bakiyesine dönmeyen iadeler düşülerek girer. Kopya kayıtları atlıyoruz. Bu bakiyeden ödediyseniz, bakiye yüklemesi toplama zaten girmiştir.",
  "tour.spend.title": "Harcama olan ve olmayan",
  "tour.spend.body":
    "Günlük harcamalar ile abonelik ödemeleri burada bir arada. Kendi hesaplarınız arasındaki transferler toplamı artırmaz.",
  "tour.subs.title": "Bir abonelik, ay ay",
  "tour.subs.body":
    "Renkli bölümler hangi planın geçerli olduğunu ve ne kadarlık süreyi ödediğinizi gösterir. Boşluk, ödemede bir kesinti demektir.",
  "tour.service.title": "Sıradaki tahsilat ne zaman",
  "tour.service.body":
    "Durumun yanındaki tarihe bakın. Dues sıradaki tahsilatı ödenmiş dönemin sonunda bekler.",
  "tour.service.noDueTitle": "Bu hesap nerede duruyor",
  "tour.service.noDueBody":
    "Bu hesapta beklenen bir tahsilat tarihi yok. Durumun yanında bunun yerine yenileme ayarı yazar.",
  "tour.owed.title": "Geri gelmesi gerekenler",
  "tour.owed.body":
    "“Henüz talep edilmedi” altında, talep gidene kadar başkası için ödediğiniz tutar durur. Talepten sonra tutar “Talep edildi, ödenmedi” tarafına geçer ve geri ödemeyi bekler.",
  "tour.first.title": "Her şey bir kayıtla başlar",
  "tour.first.body":
    "Abonelik zaten sürüyorsa son ödemenin tarihini girin. Dues bu tarihe ve faturalama aralığına bakarak hangi güne kadar ödendiğini hesaplar.",
  "tour.first.viewerBody":
    "Henüz hiçbir abonelik ödemesi kaydedilmedi ve buradaki erişiminiz yalnızca görüntüleme. Düzenleme yetkisi olan biri bir ödeme kaydettiğinde ayın toplamı burada görünür.",
  "api.tokens": "Erişim belirteçleri",
  "api.tokensHint":
    "Belirteç, oluşturan kişinin adına, yalnızca “{workspace}” alanında ve yalnızca verilen erişimle çalışır.",
  "api.create": "Belirteç oluştur",
  "api.none": "Henüz belirteç yok",
  "api.noneHint":
    "Ajan, betik veya iPhone kestirmesi bağlamak için bir belirteç oluşturun.",
  "api.optionsFor": "{name} için seçenekler",
  "api.createdTitle": "Belirtecinizi kaydedin",
  "api.secretHint": "Yalnızca bir kez gösterilir. Kapatmadan önce kaydedin.",
  "api.editTitle": "Belirteci düzenle",
  "api.regenerate": "Yeniden oluştur",
  "api.regenerateTitle": "“{name}” yeniden oluşturulsun mu?",
  "api.regenerateHint":
    "{prefix} hemen çalışmayı durdurur. Onu kullanan her şeyin yeni belirtece ihtiyacı olur.",
  "api.regenerateHintOff":
    "Yeni bir gizli anahtarla belirteç yeniden etkinleşir. {prefix} kullanan her şeyin yeni belirtece ihtiyacı olur.",
  "api.disable": "Devre dışı bırak",
  "api.enable": "Etkinleştir",
  "api.disabled": "Devre dışı",
  "api.disabledToast": "“{name}” devre dışı bırakıldı",
  "api.enabledToast": "“{name}” etkinleştirildi",
  "api.disableTitle": "“{name}” devre dışı bırakılsın mı?",
  "api.disableHint":
    "Belirteç çalışmayı durdurur ve onu yalnızca {name} yeniden etkinleştirebilir.",
  "api.itsMaker": "onu oluşturan kişi",
  "api.deleted": "“{name}” silindi",
  "api.deleteTitle": "“{name}” silinsin mi?",
  "api.deleteHint":
    "{prefix} kullanan her şey erişimini hemen kaybeder. Bu işlem geri alınamaz.",
  "api.orphaned":
    "Siz ayrıldıktan sonra “{name}” oluşturuldu ve silinemedi. Belirteci ilgili çalışma alanındaki API ve ajanlar bölümünden silin.",
  "api.lastUsed": "Son kullanım: {when}",
  "api.neverUsed": "henüz kullanılmadı",
  "api.col.key": "Anahtar",
  "api.col.lastUsed": "Son kullanım",
  "api.col.actions": "İşlemler",
  "api.unused": "Hiç",
  "api.by": "{name} oluşturdu",
  "api.expires": "{date} tarihinde sona erer",
  "api.expired": "{date} tarihinde sona erdi",
  "api.noExpiry": "süresiz",
  "api.access": "Erişim",
  "api.access.read": "Salt okunur",
  "api.access.agent": "Okuma ve yazma",
  "api.access.statements": "Ekstreler",
  "api.access.readHint": "Defteri görebilir ancak değişiklik yapamaz.",
  "api.access.agentHint":
    "Kayıt ekleyip düzenleyebilir. Silemez ve çalışma alanını yönetemez.",
  "api.access.statementsHint":
    "Yalnızca ekstre yükleyebilir, işlem ekleyebilir ve hesapları listeleyebilir.",
  "api.scope.read": "read",
  "api.scope.write": "write",
  "api.scope.statements": "statements",
  "api.expiry": "Geçerlilik süresi",
  "api.expiry.30": "30 gün",
  "api.expiry.90": "90 gün",
  "api.expiry.365": "1 yıl",
  "api.expiry.never": "Süresiz",
  "api.expiryNeverHint":
    "Süresiz belirteçler silinene kadar çalışır. Mümkünse bir bitiş tarihi seçin.",
  "api.createTitle": "Yeni erişim belirteci",
  "api.createHint":
    "Belirteç yalnızca bir kez, oluşturulduktan hemen sonra gösterilir.",
  "api.name": "Ad",
  "api.namePlaceholder": "ör. Dizüstü bilgisayarımdaki Claude Code",
  "api.createSubmit": "Belirteç oluştur",
  "api.copy": "Kopyala",
  "api.copyToken": "Belirteci kopyala",
  "api.done": "Bitti",
  "api.connect": "Bağlan",
  "api.client": "Bağlanılacak istemci",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Diğer MCP istemcileri",
  "api.client.script": "Betikler",
  "api.client.iphone": "iPhone",
  "api.guide.token": "“{access}” izniyle bir belirteç oluşturun.",
  "api.guide.tokenAsk":
    "Belirteç oluşturup ajan bağlayabilenler yalnızca bu çalışma alanının sahibi ve düzenleyicileridir.",
  "api.createFor": "{client} için belirteç",
  "api.guide.claude.add": "Dues’u terminalde ekleyin:",
  "api.guide.claude.check":
    "Claude Code’da /mcp çalıştırın, “dues”u seçin ve açılan tarayıcıda Dues’a giriş yapın:",
  "api.guide.cursor.add": "Dues’u ~/.cursor/mcp.json dosyasına ekleyin:",
  "api.guide.cursor.check":
    "Settings → MCP’de “dues” yanındaki Connect’e tıklayın ve Dues’a giriş yapın.",
  "api.guide.codex.add": "Dues’u terminalde ekleyin:",
  "api.guide.mcp.url":
    "Şu adreste uzak bir MCP sunucusu (Streamable HTTP) ekleyin:",
  "api.guide.mcp.header": "Diğerleri belirteci bir başlıkta gönderir:",
  "api.guide.mcp.oauth":
    "OAuth destekleyen istemciler giriş için Dues’u tarayıcıda açar.",
  "api.guide.script.try":
    "Belirteci DUES_TOKEN değişkenine atayıp şunu deneyin:",
  "api.guide.script.docs":
    "Bir belirteçle yapılabilecek tüm çağrılar aşağıdaki OpenAPI dosyasında açıklanır.",
  "api.guide.iphone.url": "URL:",
  "api.reference": "Başvuru belgeleri",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Belirteçle çağrılabilen tüm işlemler, girdileri ve çıktılarıyla.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint":
    "Ajanlar için kısa bir kılavuz. Bağlantı adımları ve kurallar.",
  "api.copyUrl": "Adresi kopyala",
  "api.copySnippet": "Kopyala",
  "api.client.chat": "claude.ai ve ChatGPT",
  "api.guide.claude.token":
    "Tarayıcısı olmayan bir makinede belirteci DUES_TOKEN değişkenine atayın ve Dues’u şöyle ekleyin:",
  "api.guide.codex.login": "Açılan tarayıcıda Dues’a giriş yapın:",
  "api.guide.codex.token":
    "Tarayıcısı olmayan bir makinede belirteci DUES_TOKEN değişkenine atayın ve Dues’u şöyle ekleyin:",
  "api.guide.cursor.token":
    "Belirteçle bağlanmak için belirteci DUES_TOKEN değişkenine atayın ve “url” satırının yanına şunu ekleyin:",
  "api.guide.chat.public":
    "claude.ai ve ChatGPT kendi sunucularından bağlanır, bu yüzden Dues’un HTTPS kullanan herkese açık bir adreste olması gerekir.",
  "api.guide.chat.notPublic":
    "claude.ai ve ChatGPT kendi sunucularından bağlanır ve {origin} adresine ulaşamaz. Bunun için Dues’un HTTPS kullanan herkese açık bir adresi olmalı.",
  "api.guide.chat.add":
    "Bu URL ile özel bir bağlayıcı ekleyin: claude.ai’da Settings → Connectors altında, ChatGPT’de geliştirici modu açıkken Settings → Apps altında.",
  "api.guide.chat.signIn":
    "İstendiğinde Dues’a giriş yapın ve kullanabileceği çalışma alanını seçin.",
  "api.apps": "Bağlı uygulamalar",
  "api.appsHint":
    "{workspace} alanına giriş yapmış uygulamalar. Her biri onu bağlayan kişi adına çalışır.",
  "api.appsNone": "Bağlı uygulama yok",
  "api.appsNoneHint":
    "Dues’u adresiyle bir MCP istemcisine ekleyin ve giriş yapın.",
  "api.appUnnamed": "Adsız uygulama",
  "api.appBy": "bağlayan: {name}",
  "api.appByYou": "siz bağladınız",
  "api.appRevoke": "Bağlantıyı kes",
  "api.appRevokeFor": "{name} bağlantısını kes",
  "api.appRevokeTitle": "“{name}” bağlantısı kesilsin mi?",
  "api.appRevokeHint":
    "Bu çalışma alanına erişimini hemen kaybeder. Yeniden kullanmak için uygulamadan tekrar bağlayın.",
  "api.appRevoked": "“{name}” bağlantısı kesildi",
  "oauth.title": "Uygulama bağla",
  "oauth.subtitle":
    "Tek bir çalışma alanında, seçtiğiniz erişimle sizin adınıza çalışır.",
  "oauth.unnamed": "Adsız uygulama",
  "oauth.unverified": "ad doğrulanmadı",
  "oauth.publishedAt": "{host} üzerinde yayımlandı",
  "oauth.returnsTo": "Dönüş adresi",
  "oauth.workspace": "Çalışma alanı",
  "oauth.viewerOnly":
    "Bu çalışma alanını yalnızca görüntüleyebilirsiniz, bu yüzden uygulama yalnızca okuyabilir.",
  "oauth.noWorkspace": "Henüz bağlanacak bir çalışma alanınız yok.",
  "oauth.noAccess":
    "Rolünüz, bu uygulamanın istediğine çalışma alanlarınızın hiçbirinde izin vermiyor.",
  "oauth.noScopes":
    "Dues bu uygulamanın istediği erişimi sunamıyor. Vazgeçin, uygulamanın ayarlarını kontrol edip yeniden bağlayın.",
  "oauth.deny": "Vazgeç",
  "oauth.allow": "İzin ver",
  "oauth.signedInAs":
    "{name} olarak giriş yapıldı. Uygulamanın bağlantısını istediğiniz zaman Ayarlar → API ve ajanlar bölümünden kesebilirsiniz.",
  "oauth.returning":
    "{host} adresine geri yönlendiriliyorsunuz. Bir şey olmazsa uygulamaya kendiniz dönün.",
  "oauth.denied": "Uygulama bağlanmadı. Bu sekmeyi kapatabilirsiniz.",
  "oauth.error.title": "Uygulama bağlanamıyor",
  "oauth.error.invalid":
    "Uygulama, Dues’un kabul edemeyeceği bir istek gönderdi. Bağlanmayı uygulamadan yeniden başlatın ve /mcp ile biten adresi kullandığını kontrol edin.",
  "oauth.error.expired":
    "Bu isteğin süresi doldu. Bağlanmayı uygulamadan yeniden başlatın.",
  "oauth.error.switched":
    "Bu sayfa açıldıktan sonra bu tarayıcıda başka biri Dues’a giriş yaptı, bu yüzden hiçbir izin verilmedi. Bağlanmayı uygulamadan yeniden başlatın.",
  "oauth.error.unavailable":
    "Dues yanıt vermedi. Bağlantınızı kontrol edin ve uygulamadan yeniden başlayın.",
  "oauth.error.failed":
    "Uygulama bağlanamadı. Tekrar deneyin veya uygulamadan yeniden başlayın.",
  "oauth.openDues": "Dues’u aç",
  "settings.section.api": "API ve ajanlar",
  "settings.section.apiHint":
    "Claude, Codex, Cursor veya bir betiğin bu çalışma alanındaki kayıtları okumasına ve yeni kayıt eklemesine izin verin.",
  "agents.statementsMoved":
    "Telefondan veya betikten ekstre yükleme belirteçlerinin bulunduğu bölüm:",
  "settings.section.notifications": "Bildirimler",
  "settings.section.notificationsHint":
    "Telefon ve bilgisayarınızda yenileme hatırlatmaları.",
  "notify.unavailable":
    "Bu sunucuda bildirimler kapalı. Sunucu yöneticisi bunları açabilir (DUES_PUSH).",
  "notify.thisDevice": "Bu cihaz",
  "notify.onTitle": "Hatırlatmalar açık",
  "notify.onHint": "Yenileme hatırlatmaları bu cihaza geliyor.",
  "notify.offTitle": "Hatırlatmalar kapalı",
  "notify.offHint":
    "Yenilemelerden önceden haberdar olmak için hatırlatmaları açın.",
  "notify.turnOn": "Aç",
  "notify.turnOff": "Kapat",
  "notify.turnedOn": "Bu cihazda hatırlatmalar açık",
  "notify.turnedOff": "Bu cihazda hatırlatmalar kapalı",
  "notify.enableFailed":
    "Hatırlatmalar bu tarayıcıda açılamadı. Yeniden deneyin.",
  "notify.test": "Test gönder",
  "notify.testShort": "Test",
  "notify.testSent": "Test gönderildi. Birkaç saniye içinde gelmesi gerekir.",
  "notify.testFailed": "Anlık bildirim hizmeti test bildirimini kabul etmedi",
  "notify.testGone":
    "Bu cihaz artık bildirim kabul etmiyor. Cihazda bildirimleri yeniden açın.",
  "notify.insecure":
    "Bildirimler güvenli bağlantı gerektirir. Dues’u https:// adresinden açın.",
  "notify.unsupported":
    "Bu tarayıcı bildirim alamıyor. Chrome, Edge, Firefox ve Safari bildirimleri destekler.",
  "notify.denied":
    "Dues bildirimleri engellenmiş. Tarayıcınızda bu site için bildirimlere izin verip sayfayı yeniden yükleyin.",
  "notify.deniedIos":
    "Dues bildirimleri engellenmiş. Ayarlar → Bildirimler → Dues bölümünden izin verin.",
  "notify.install.title": "Dues’u Ana Ekrana ekleyin",
  "notify.install.hint":
    "iPhone ve iPad’de hatırlatmalar Ana Ekrandaki Dues uygulamasına gelir.",
  "notify.install.share": "Safari’de Paylaş düğmesine dokunun",
  "notify.install.add": "Ana Ekrana Ekle’yi seçin",
  "notify.install.open":
    "Dues’u Ana Ekrandan açın ve hatırlatmaları etkinleştirin",
  "notify.reminders": "Hatırlatmalar",
  "notify.remindersHint":
    "Yalnızca vadesi gelen bir şey varsa günde bir özet gönderilir. Aynı hatırlatma iki kez gönderilmez.",
  "notify.ahead": "Önceden hatırlat",
  "notify.aheadHint": "Her yenilemeden önce.",
  "notify.ahead.none": "Kapalı",
  "notify.ahead.days": "{count, plural, one {# gün} other {# gün}}",
  "notify.onTheDay": "Yenileme günü",
  "notify.onTheDayHint": "Yenileme tarihi bugünse hatırlatır.",
  "notify.overdue": "Geciken yenilemeler",
  "notify.overdueHint":
    "Dönem sona erdiğinde ve henüz yenileme kaydı yoksa bir kez hatırlatır.",
  "notify.time": "Saat",
  "notify.timeHint":
    "Özetin gönderileceği saat. “Cihazla aynı”, hatırlatmaların açık olduğu ve Dues’u en son açtığınız telefonun veya bilgisayarın saat dilimini kullanır.",
  "notify.details": "Adlar ve tutarlar",
  "notify.detailsHint":
    "Kilit ekranında görünür. Kapalıyken: “Dues · Yaklaşan 2 yenileme”.",
  "notify.workspaces": "Çalışma alanları",
  "notify.workspacesHint": "Hangi çalışma alanları için hatırlatma alacağınız.",
  "notify.devices": "Cihazlar",
  "notify.devicesHint":
    "Hatırlatmaların gönderileceği cihazlar. Cihazdan çıkış yaptığınızda oraya hatırlatma gönderilmez.",
  "notify.remove": "Kaldır",
  "notify.deviceRemoved": "Cihaz kaldırıldı",
  "notify.addedOn": "Eklendi: {date}",
  "notify.lastDelivered": "Son teslim: {when}",
  "notify.failing":
    "{count, plural, =1 {Son bildirim teslim edilemedi} one {# bildirim teslim edilemedi} other {# bildirim teslim edilemedi}}",
  "notify.pushOff":
    "Anlık bildirimler bu sunucuda kapalı. Aşağıdaki kanallar çalışmaya devam eder.",
  "channels.title": "Kanallar",
  "channels.hint":
    "Aynı günlük özet ntfy, Telegram, Home Assistant veya herhangi bir webhook üzerinden gelir. HTTPS olmadan ve her tarayıcıda çalışır.",
  "channels.add": "Kanal ekle",
  "channels.addTitle": "Kanal ekle",
  "channels.addHint":
    "Dues buraya yalnızca günlük özeti, Hatırlatmalar bölümünde belirlenen saatte gönderir.",
  "channels.editTitle": "{name} kanalını düzenle",
  "channels.addSubmit": "Ekle ve test gönder",
  "channels.saveTurnOn": "Kaydet ve aç",
  "channels.kind": "Gönderilecek yer",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint": "ntfy uygulaması, ntfy.sh veya kendi sunucunuzda",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Kendi botunuzdan bir mesaj",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint": "Evdeki bir otomasyonu tetikleyin",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "n8n, Zapier veya kendi kodunuz için imzalı JSON",
  "channels.name": "Ad",
  "channels.savedSecret": "Kaydedildi. Değiştirmemek için boş bırakın.",
  "channels.privacyDetails":
    "{count, plural, one {# çalışma alanının hatırlatmaları} other {# çalışma alanının hatırlatmaları}}, hizmet adları ve tutarlarla birlikte {service} hizmetine gönderilir. Yalnızca sayı göndermek için Hatırlatmalar bölümünde “Adlar ve tutarlar” seçeneğini kapatın.",
  "channels.privacyQuiet":
    "“Adlar ve tutarlar” kapalı. {service} hizmetine yalnızca kaç yenilemenin vadesi geldiği gönderilir.",
  "channels.test": "Test",
  "channels.sendTest": "Test gönder",
  "channels.testSent": "Test gönderildi",
  "channels.testFailed": "Test gönderilemedi",
  "channels.addedTested": "Kanal eklendi. Test yolda.",
  "channels.addedFailed": "Kanal eklendi ancak test gönderilemedi",
  "channels.toggle": "{name} kanalına hatırlatma gönder",
  "channels.optionsFor": "{name} için seçenekler",
  "channels.edit": "Düzenle",
  "channels.remove": "Kaldır",
  "channels.removeTitle": "{name} kaldırılsın mı?",
  "channels.removeHint":
    "Bu kanala artık hatırlatma gönderilmez. Kanalın belirteçleri silinir.",
  "channels.removed": "{name} kaldırıldı",
  "channels.rotate": "Yeni imzalama anahtarı",
  "channels.rotateTitle": "Yeni imzalama anahtarı oluşturulsun mu?",
  "channels.rotateHint":
    "Eski anahtar anında geçersiz olur. Alıcıda yeni anahtarı kullanın.",
  "channels.secretTitle": "İmzalama anahtarı",
  "channels.secretHint":
    "Yalnızca bir kez gösterilir. Alıcı bu anahtarla webhook-signature üstbilgisini doğrular (Standard Webhooks).",
  "channels.copySecret": "İmzalama anahtarını kopyala",
  "channels.reenter":
    "Sunucu, bu kanal için kaydedilen bilgileri artık okuyamıyor. Adresi, belirteci veya konuyu yeniden girin.",
  "channels.changedElsewhere":
    "Bu kanal siz düzenlerken değiştirildi. Düzenlemek için yeniden açın.",
  "channels.attention": "Kontrol gerekli",
  "channels.off": "Kapalı",
  "channels.lastSent": "Son gönderim: {when}",
  "channels.neverSent": "Henüz bir şey gönderilmedi",
  "channels.paused.failing":
    "Tekrarlanan hatalar nedeniyle duraklatıldı. Ayarları düzeltip kanalı yeniden açın.",
  "channels.paused.reset":
    "Hesap güvenliği için duraklatıldı. Bu hedefi tanıyorsanız ve güvenilir buluyorsanız kanalı açın.",
  "channels.paused.secrets":
    "Belirteç sunucuda artık okunamıyor. Yeniden girmek için kanalı açın.",
  "channels.error.unauthorized": "Belirteç veya parola reddedildi",
  "channels.error.forbidden": "Buraya gönderme izni yok",
  "channels.error.not_found":
    "Bulunamadı. Adresi, konuyu veya sohbeti kontrol edin",
  "channels.error.rejected": "Hizmet mesajı reddetti ({status})",
  "channels.error.rate_limited":
    "Çok fazla mesaj gönderildi. Daha sonra yeniden denenecek",
  "channels.error.server_error": "Hizmette bir sorun oluştu ({status})",
  "channels.error.network": "Bağlantı kurulamadı",
  "channels.error.timeout": "Yanıt zamanında gelmedi",
  "channels.error.private_address":
    "Adres özel bir ağda. Sunucu yöneticisi DUES_CHANNEL_PRIVATE_NETWORKS ile izin verebilir",
  "channels.error.insecure": "İnternet üzerindeki adresler için https kullanın",
  "channels.error.redirect":
    "Adres başka bir yere yönlendiriyor. Son adresi kullanın",
  "channels.error.secrets_unreadable": "Kaydedilen belirteç okunamıyor",
  "channels.error.conflict": "Bot başka bir yerde kullanılıyor",
  "channels.ntfy.server": "Sunucu",
  "channels.ntfy.serverHint": "ntfy.sh veya kendi ntfy sunucunuzun adresi.",
  "channels.ntfy.topic": "Konu",
  "channels.ntfy.topicHint": "ntfy uygulamasında bu konuya abone olun.",
  "channels.ntfy.topicPublicHint":
    "ntfy.sh’de konunun adını bilen herkes mesajları okuyabilir. Bu uzun ve rastgele adı kullanın. ntfy uygulamasında konuya abone olun.",
  "channels.ntfy.generate": "Yeni ad",
  "channels.ntfy.token": "Erişim belirteci",
  "channels.ntfy.tokenHint":
    "Yalnızca sunucu veya konu gerektiriyorsa girin. ntfy hesabınızdaki tk_… belirtecini veya user:password biçimini kullanın.",
  "channels.ntfy.removeToken": "Kaldır",
  "channels.ntfy.priority": "Öncelik",
  "channels.ntfy.priority.1": "En düşük",
  "channels.ntfy.priority.2": "Düşük",
  "channels.ntfy.priority.3": "Varsayılan",
  "channels.ntfy.priority.4": "Yüksek",
  "channels.ntfy.priority.5": "En yüksek",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Bot belirteci",
  "channels.telegram.tokenHint":
    "@BotFather ile bir bot oluşturun ve size verdiği belirteci yapıştırın. Belirteç sunucuda kalır.",
  "channels.telegram.chat": "Sohbet",
  "channels.telegram.chatHint":
    "Botunuza /start gönderin veya botu bir gruba ekleyin. Ardından Bul’a basın.",
  "channels.telegram.find": "Bul",
  "channels.telegram.pick":
    "Son zamanlarda @{bot} botuna yazan sohbetlerden birini seçin.",
  "channels.telegram.none":
    "@{bot} son 24 saatte mesaj almamış. Bota /start gönderin ve yeniden Bul’a basın.",
  "channels.telegram.lookupFailed": "Telegram’a sorgu gönderilemedi",
  "channels.telegram.webhookSet":
    "Bu bot için webhook ayarlanmış. Mesajları başka bir yere gidiyor. Dues için ayrı bir bot kullanın.",
  "channels.telegram.type.private": "Özel",
  "channels.telegram.type.group": "Grup",
  "channels.telegram.type.supergroup": "Grup",
  "channels.telegram.type.channel": "Kanal",
  "channels.telegram.thread": "Konu kimliği",
  "channels.telegram.threadHint":
    "Forum grubundaki bir konu için isteğe bağlı.",
  "channels.ha.url": "Webhook adresi",
  "channels.ha.urlHint":
    "Webhook tetikleyicisi olan bir otomasyondan alın: …/api/webhook/<id>. Home Assistant bilinmeyen bir kimlik için de OK yanıtı verir. Testten sonra otomasyonun çalıştığını kontrol edin. Dues ev ağınızda değilse bir Nabu Casa cloudhook’u kullanın veya “Yalnızca yerel ağdan erişilebilir” seçeneğini kapatın.",
  "channels.ha.example": "Otomasyon örneği",
  "channels.webhook.url": "Adres",
  "channels.webhook.urlHint":
    "Dues, JSON içeren bir POST isteği gönderir. İnternet üzerindeki adresler https kullanmalıdır.",
  "channels.webhook.secret": "İmzalama anahtarı",
  "channels.webhook.secretHint":
    "Otomatik oluşturmak için boş bırakın veya kendi whsec_… anahtarınızı yapıştırın.",
  "channels.webhook.example": "Dues’un gönderdiği veri",
  "calendar.title": "Takvim",
  "calendar.hint":
    "Yenilemeleri Apple Calendar, Google Calendar, Outlook veya adres üzerinden takvime abone olabilen herhangi bir uygulamada görün.",
  "calendar.unavailable": "Takvim abonelikleri burada kullanılamıyor.",
  "calendar.off": "Takvim bağlantısı yok",
  "calendar.issued": "Bağlantı oluşturuldu: {date}",
  "calendar.notFetched": "henüz alınmadı",
  "calendar.fetched": "Son güncelleme: {client}, {when}",
  "calendar.client.apple": "Apple Calendar",
  "calendar.client.google": "Google Calendar",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Bir takvim uygulaması",
  "calendar.create": "Bağlantı oluştur",
  "calendar.created": "Takvim bağlantısı oluşturuldu",
  "calendar.options": "Takvim bağlantısı seçenekleri",
  "calendar.reissue": "Yeni bağlantı oluştur",
  "calendar.reissueTitle": "Yeni bir takvim bağlantısı oluşturulsun mu?",
  "calendar.reissueText":
    "Mevcut bağlantı, onu kullanan tüm takvim uygulamalarında anında geçersiz olur. Yeni bağlantıyla yeniden abone olun.",
  "calendar.reissued": "Yeni takvim bağlantısı oluşturuldu",
  "calendar.turnOff": "Kapat",
  "calendar.turnOffTitle": "Takvim bağlantısı kapatılsın mı?",
  "calendar.turnOffText":
    "Takvim uygulamaları güncelleme almaz ancak son kopyayı tutar. Takvimi o uygulamalardan da kaldırın.",
  "calendar.turnedOff": "Takvim bağlantısı kapatıldı",
  "calendar.amounts": "Tutarlar",
  "calendar.amountsHint": "Etkinlik başlıklarında ve notlarında.",
  "calendar.language": "Dil",
  "calendar.savedLater":
    "Kaydedildi. Takvim uygulamaları sonraki yenilemede değişikliği alır.",
  "calendar.apple": "Apple Calendar",
  "calendar.google": "Google Calendar",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (iş veya okul)",
  "calendar.copy": "Bağlantıyı kopyala",
  "calendar.googleCopied": "Bağlantı kopyalandı",
  "calendar.copyFailed":
    "Bağlantı kopyalanamadı. Elle kopyalayıp Google Calendar’a yapıştırın.",
  "calendar.googlePaste":
    "Google Calendar’da “Takvimin URL’si” alanına yapıştırın ve Takvim ekle’yi seçin.",
  "calendar.shownOnce":
    "Bağlantı bir kez gösterilir. Başka uygulamalara da ekleyecekseniz parola yöneticinizde saklayın. Yeni bağlantı eskisini her yerde geçersiz kılar.",
  "calendar.done": "Bitti",
  "calendar.local":
    "Google, Outlook, Fastmail ve iCloud takvimleri kendi sunucularından alır ve {host} adresine erişemez. Bu ağa bağlı bir Mac’teki (Mac’imde) veya iPhone’daki Apple Calendar erişebilir.",
  "calendar.insecure":
    "{host} https kullanmıyor. Bağlantı şifrelenmeden iletilir ve Google ile Outlook bağlantıyı reddedebilir.",
  "calendar.howTitle": "Bilmenizde fayda var",
  "calendar.how.overview":
    "Bu takvim hatırlatma göndermez. Hatırlatmalar bu sayfadan ayarlanır. Her abonelik için sıradaki yenileme görünür. Kaydedilen yenilemeler bir ay boyunca kendi tarihlerinde kalır.",
  "calendar.how.refresh":
    "Apple Calendar birkaç saatte bir kontrol eder. Google Calendar ve Outlook bir gün veya daha uzun sürebilir, bu yüzden değişiklikler orada daha geç görünür.",
  "calendar.how.public":
    "Google, Outlook, Fastmail ve iCloud’daki Apple Calendar bağlantıyı kendi sunucularından açar. Dues’a internetten erişilebilmelidir. Mac’imde seçeneği ve iPhone ev ağında da çalışır.",
  "calendar.how.privacy":
    "Bağlantı bu takvimin parolası gibidir. Takvim uygulaması ve sağlayıcısı etkinlik içeriklerini görür. Buna adlar ve açarsanız tutarlar da dahildir.",
  "install.title": "Uygulamayı yükle",
  "install.hint":
    "Dues kendi penceresinde açılır ve yenileme hatırlatmaları gönderir.",
  "install.action": "Yükle",
  "install.done": "Dues yüklü",
  "install.ios": "Safari’de Paylaş’a, ardından Ana Ekrana Ekle’ye dokunun.",
  "install.macSafari": "Safari’de Dosya → Dock’a Ekle’yi seçin.",
  "install.menu":
    "Tarayıcı menüsünden Uygulamayı yükle veya Ana ekrana ekle’yi seçin.",
  "settings.section.security": "Hesap",
  "settings.section.securityHint":
    "Profiliniz, nasıl ve nereden giriş yaptığınız.",
  "settings.mode": "Mod",
  "settings.modeHint": "Sistem modu, cihaz ayarını kullanır.",
  "settings.effects": "Efektler",
  "settings.effectsHint":
    "Genel bakıştaki hareketli ipek efekti ve süzülen simge. Kapatmak pil tasarrufu sağlar.",
  "theme.forDark": "Koyu tema",
  "theme.forLight": "Açık tema",
  "theme.create": "Tema oluştur",
  "theme.edit": "Temayı düzenle",
  "theme.import": "Temayı içe aktar",
  "theme.export": "Dışa aktar",
  "theme.duplicate": "Çoğalt",
  "theme.preview": "Önizleme",
  "theme.contrastFailed": "Kontrast yetersiz",
  "theme.contrastOk": "Kontrast kontrolleri başarılı",
  "theme.invalidFile": "Bu geçerli bir Dues tema dosyası değil",
  "theme.tooLarge": "Tema dosyaları en fazla 16 KB olabilir",
  "theme.group.surfaces": "Yüzeyler",
  "theme.group.text": "Metin",
  "theme.group.accent": "Vurgu",
  "theme.group.status": "Durum",
  "theme.group.charts": "Grafikler",
  "theme.role.background": "Arka plan",
  "theme.role.surface": "Yüzey",
  "theme.role.raised": "Yükseltilmiş yüzey",
  "theme.role.popover": "Menüler",
  "theme.role.border": "Çizgiler",
  "theme.role.controlBorder": "Denetim kenarlığı",
  "theme.role.text": "Metin",
  "theme.role.secondaryText": "İkincil metin",
  "theme.role.mutedText": "Soluk metin",
  "theme.role.primary": "Düğmeler",
  "theme.role.onPrimary": "Düğme üzeri",
  "theme.role.accent": "Vurgu",
  "theme.role.onAccent": "Vurgu üzeri",
  "theme.role.focus": "Odak çerçevesi",
  "theme.role.positive": "Olumlu",
  "theme.role.negative": "Olumsuz",
  "theme.role.warning": "Uyarı",
  "theme.role.chart1": "Grafik 1",
  "theme.role.chart2": "Grafik 2",
  "theme.role.chart3": "Grafik 3",
  "theme.role.chart4": "Grafik 4",
  "theme.role.chart5": "Grafik 5",
  "catalog.search": "Popüler bir hizmet seçerek başlayın…",
  "catalog.none": "Katalogda yok. Aşağıdaki alanları doldurun.",
  "catalog.group": "Popüler hizmetler",
  "nav.money": "Para",
  "money.title": "Para",
  "money.subtitle":
    "Ödeme yaptığınız kartlar ve başkalarının karşılayacağı harcamalar.",
  "money.tab.reimbursements": "Geri ödemeler",
  "money.tab.methods": "Kartlar ve hesaplar",
  "money.emptyTitle": "Başkalarının karşılayacağı harcamaları izleyin",
  "money.emptyBody":
    "Ödemeyi karşılayacak kişiyi veya kurumu ekleyin (ebeveyn, işveren, partner gibi). Ardından abonelikleri veya tekil ödemeleri o kişinin karşılayacağı şekilde işaretleyin. Dues geri isteyeceğiniz tutarları toplar ve gelen ödemeleri izler.",
  "money.addParty": "Geri ödeyen ekle",
  "money.partyHint": "Talepler {currency} cinsinden",
  "money.owed": "Talep edildi, ödenmedi",
  "money.gotPayback": "Geri ödeme aldım",
  "money.paybackApplied":
    "{amount}, {count, plural, one {# talebe} other {# talebe}} işlendi",
  "money.amountReceived": "Alınan",
  "money.coversTitle": "Karşıladığı harcamalar",
  "money.chosen": "Seçilenler",
  "money.chooseAll": "Tümünü seç",
  "money.openRequests": "Açık talepler",
  "money.paysAll": "tamamı ödendi",
  "money.paysPart": "{amount} karşılandı",
  "money.notReached": "karşılanmadı",
  "money.newRequest": "yeni talep, ödendi",
  "money.newRequestPart": "yeni talep, kısmen ödendi",
  "money.notReachedHint":
    "Bu ödemenin karşılamadığı tahsilatlar “Henüz talep edilmedi” bölümünde kalır.",
  "money.withRefunds": "para iadesi içeren: {count}",
  "money.noRate": "kur yok",
  "money.chooseWhat": "Bu tutarın hangi harcamaları karşıladığını seçin.",
  "money.keepLeftover":
    "Kalan {amount} sizde kalsın (yuvarlama farkı veya hediye)",
  "money.keepLeftoverHint":
    "Alınan tutar, seçtiklerinizin toplamından yüksek. Başka bir harcamayı da karşılıyorsa yukarıdan seçin.",
  "money.staysOwed": "Kalan alacak:",
  "money.alreadyPaid": "Zaten geri ödendi",
  "money.partOf": "Toplam {amount}",
  "money.keptShort": "{amount} sizde kaldı",
  "money.undoPayback": "Bu geri ödemeyi geri al",
  "money.undoPaybackBody":
    "{date} tarihinde alınan {amount} artık şunlar için sayılmayacak:",
  "money.undoRemovesRequest":
    "Bu ödemenin oluşturduğu {date} tarihli talep henüz paylaşılmadıysa ve talebe başka bir ödeme gelmediyse, talep de kaldırılır ve tahsilatları “Henüz talep edilmedi” bölümüne döner.",
  "money.choiceChanged":
    "Seçilen kayıtlardan bazıları bu sırada ödendi veya talep edildi ({count}).",
  "money.dropGone": "Seçimden çıkar",
  "money.undoKeepsShared":
    "Bu ödemenin oluşturduğu {date} tarihli talep bir bağlantıyla ödeyene gösterildiğinden silinmez. Talep yeniden açılır.",
  "money.undo": "Geri al",
  "money.undoKept":
    "Yuvarlama farkı veya hediye olarak sizde kalan {amount} dahil.",
  "money.paybackUndone": "Geri ödeme geri alındı",
  "money.paybackUndoneKept":
    "Geri ödeme geri alındı. Oluşturduğu talep paylaşıldığı veya başka bir ödeme aldığı için silinmedi.",
  "money.comingRenewals":
    "Yaklaşan {count, plural, one {# yenileme} other {# yenileme}} · Sıradaki: {date}",
  "money.toRequest": "Henüz talep edilmedi",
  "money.requestCount": "{count} kayıt için talep oluştur",
  "money.nothingToRequest": "Talep edilecek yeni harcama yok.",
  "money.requests": "Talepler",
  "money.requestOf": "{date} tarihli talep",
  "money.items": "{count, plural, one {# tahsilat} other {# tahsilat}}",
  "money.settled": "Geri ödendi",
  "money.outstanding": "Kalan alacak",
  "money.receivedOn": "Alındı: {date}",
  "money.markReceived": "Alındı olarak işaretle",
  "money.received": "Alınma tarihi",
  "money.copied": "Kopyalandı",
  "money.shareTotal": "Toplam",
  "money.requested": "Talep oluşturuldu",
  "money.notePlaceholder": "Banka transferi, nakit…",
  "money.partyDialogHint":
    "Hangi kişi veya kurum harcamalarınızın bir kısmını karşılıyor?",
  "money.partyNamePlaceholder": "Ebeveynler",
  "money.methodPlaceholder": "Kart veya hesap",
  "money.createMethod": "“{name}” ekle",
  "money.noMethod": "Belirlenmedi",
  "money.partyPlaceholder": "Hiç kimse",
  "money.createParty": "Geri ödeyen ekle: “{name}”",
  "money.archivedParties": "Arşivdekiler",
  "money.partyArchived":
    "“{name}” adlı geri ödeyen arşivde. “Arşivdekiler” altından seçin.",
  "money.nameArchived": "Arşivde zaten “{name}” adlı bir geri ödeyen var.",
  "money.nameArchivedRename":
    "Arşivde zaten “{name}” adlı bir geri ödeyen var. Farklı bir ad seçin.",
  "money.archivedPayers": "Arşivdeki geri ödeyenler · {count}",
  "money.restorePayer": "{name} arşivden çıkar",
  "money.partyArchivedDone": "“{name}” arşivlendi",
  "money.partyRestored": "“{name}” arşivden çıkarıldı",
  "money.partyArchivedBadge": "Arşivlendi",
  "money.methodArchivedBadge": "Arşivlendi",
  "money.methodArchived":
    "Bu kart veya hesap arşivde ve yeni çekimler için önerilmiyor.",
  "money.noParty": "Hiç kimse",
  "money.paidWith": "Ödeme aracı",
  "money.reimbursedBy": "Geri ödeyen",
  "money.defaultMethod": "Varsayılan kart",
  "money.accountPartyHint":
    "Bu hesaptaki yeni tahsilatlar, geri ödeme talep edilecekler arasında işaretlenir.",
  "money.setMethod": "Kart",
  "money.addMethod": "Kart veya hesap ekle",
  "money.kindLabel": "Tür",
  "money.institution": "Banka",
  "money.last4": "Son 4 hane",
  "money.kind.card": "Kart",
  "money.kind.bank": "Banka hesabı",
  "money.kind.cash": "Nakit",
  "money.kind.wallet": "Cüzdan",
  "money.kind.crypto": "Kripto",
  "money.kind.other": "Diğer",
  "money.payments": "{count, plural, one {# ödeme} other {# ödeme}}",
  "money.allTimeShort": "tümü",
  "money.unknownMethod": "Kart belirlenmedi",
  "money.unknownMethodHint":
    "{count, plural, one {# ödeme} other {# ödeme}} için kart belirlenmedi",
  "money.owesYou": "{name} kişisinden alacak",
  "money.requestedShort": "talep edildi",
  "money.toRequestShort": "talep edilecek",
  "settings.title": "Ayarlar",
  "settings.general": "Genel",
  "settings.reportingCurrency": "Raporlama para birimi",
  "settings.reportingCurrencyHint":
    "Toplam ve grafiklerde her ödeme, yapıldığı günün kuru üzerinden çevrilir.",
  "settings.timeZone": "Saat dilimi",
  "settings.timeZoneHint":
    "Yenilemeler için “bugün”ün hangi gün olduğunu belirler.",
  "settings.appearance": "Görünüm",
  "settings.rates": "Döviz kurları",
  "settings.ratesHint":
    "RUB için Rusya Merkez Bankası, diğer döviz çiftleri için Avrupa Merkez Bankası. 6 saatte bir güncellenir.",
  "settings.ratesSync": "Şimdi güncelle",
  "settings.ratesSynced": "Kurlar güncellendi ({count} yeni)",
  "settings.data": "Veriler",
  "settings.exportHint":
    "Herhangi bir Dues kurulumuna aktarabileceğiniz tam bir JSON yedeği.",
  "settings.importHint":
    "Bir Dues yedeğini içe aktarın. Mevcut kayıtlar korunur, hiçbirinin üzerine yazılmaz.",
  "settings.importPreview":
    "{payments, plural, one {# ödeme} other {# ödeme}}, {accounts, plural, one {# hesap} other {# hesap}} ve {services, plural, one {# hizmet} other {# hizmet}} eklenecek. {skipped} kayıt zaten mevcut.",
  "settings.imported": "İçe aktarma tamamlandı",
  "settings.importInvalid": "Bu dosyadaki bazı kayıtlar içe aktarılamıyor.",
  "settings.security": "Güvenlik",
  "settings.changePassword": "Parolayı değiştir",
  "settings.currentPassword": "Mevcut parola",
  "settings.newPassword": "Yeni parola",
  "settings.passwordChanged": "Parola değiştirildi. Diğer oturumlar kapatıldı.",
  "settings.signedInAs": "{email} olarak giriş yapıldı",
  "auth.signIn": "Giriş yap",
  "auth.email": "E-posta",
  "auth.password": "Parola",
  "auth.failed": "E-posta veya parola yanlış",
  "auth.welcome": "Tekrar hoş geldiniz",
  "auth.welcomeHint": "Kayıt defterinize giriş yapın.",
  "auth.withPasskey": "Geçiş anahtarıyla giriş yap",
  "auth.withPassword": "Parolayla giriş yap",
  "auth.or": "veya",
  "auth.passkeyFailed":
    "Geçiş anahtarı kabul edilmedi. Tekrar deneyin veya parolanızı kullanın.",
  "auth.tooMany":
    "Çok fazla deneme yapıldı. Bir dakika bekleyip tekrar deneyin.",
  "auth.unavailable": "Sunucu yanıt vermedi. Birazdan tekrar deneyin.",
  "security.profile": "Profil",
  "security.profileHint": "Adınız ve girişte kullandığınız kullanıcı adı.",
  "security.editProfile": "Profili düzenle",
  "security.since": "{date} tarihinden beri",
  "security.signIn": "Giriş yöntemleri",
  "security.signInHint":
    "Geçiş anahtarıyla Face ID, Touch ID veya güvenlik anahtarı kullanarak giriş yapın. Parola girmeniz gerekmez ve kimlik avına karşı korunursunuz. Parolanız yedek giriş yöntemi olarak kalır.",
  "security.addPasskey": "Geçiş anahtarı ekle",
  "security.passkeyAdded": "Geçiş anahtarı eklendi",
  "security.passkeyRemoved": "Geçiş anahtarı kaldırıldı",
  "security.passkeyAddFailed": "Geçiş anahtarı eklenmedi. Yeniden deneyin.",
  "security.passkeyRemoveFailed":
    "Geçiş anahtarı kaldırılmadı. Yeniden deneyin.",
  "security.passkeyRenamed": "Geçiş anahtarı yeniden adlandırıldı",
  "security.noPasskeysTitle": "Face ID veya Touch ID ile giriş yapın",
  "security.noPasskeys":
    "Parola girmeden oturum açmak için geçiş anahtarı ekleyin. Parola yöneticiniz anahtarı eşzamanladığından çoğu zaman tüm cihazlarınız için tek anahtar yeterlidir.",
  "security.kind.synced": "Eşzamanlanan geçiş anahtarı",
  "security.kind.device": "Cihaza özel geçiş anahtarı",
  "security.kind.securityKey": "Güvenlik anahtarı",
  "security.where.icloud": "iCloud üzerinden Apple cihazlarınızda eşzamanlanır",
  "security.where.syncedWith": "{name} üzerinden cihazlarınızda eşzamanlanır",
  "security.where.synced": "Diğer cihazlarınızda eşzamanlanır",
  "security.where.device": "Oluşturulduğu cihazda kalır",
  "security.where.securityKey": "Takılan veya dokundurulan fiziksel anahtar",
  "security.added": "Eklendi: {date}",
  "security.addedOn": "{date} tarihinde {device} cihazında eklendi",
  "security.lastUsed": "Son kullanım: {when}",
  "security.lastUsedOn": "Son kullanım: {when}, {device}",
  "security.neverUsed": "giriş yapmak için henüz kullanılmadı",
  "security.justNow": "az önce",
  "security.optionsFor": "{name} için seçenekler",
  "security.rename": "Yeniden adlandır",
  "security.renameTitle": "Geçiş anahtarını yeniden adlandır",
  "security.passkeyName": "Ad",
  "security.renameHint":
    "Yalnızca siz görürsünüz. Boş bırakırsanız “{name}” görünür.",
  "security.remove": "Kaldır",
  "security.removeTitle": "“{name}” kaldırılsın mı?",
  "security.removeSynced":
    "Artık bu anahtarla hiçbir cihazınızda giriş yapamazsınız. Parolanız ve diğer geçiş anahtarlarınız çalışmaya devam eder.",
  "security.removeDevice":
    "Artık bu anahtarla giriş yapamazsınız. Parolanız ve diğer geçiş anahtarlarınız çalışmaya devam eder.",
  "security.removeManager":
    "Parola yöneticinizde hâlâ görünüyorsa oradan da silin.",
  "security.password": "Parola",
  "security.passwordChangedAt": "Değiştirildi: {when}",
  "security.noPassword": "Belirlenmedi",
  "security.change": "Değiştir",
  "security.changePasswordHint":
    "Parola yöneticiniz güçlü bir parola önerebilir.",
  "security.passwordRule": "En az 10 karakter.",
  "security.passwordShort":
    "{count, plural, one {# karakter} other {# karakter}} daha gerekli.",
  "security.showPassword": "Parolayı göster",
  "security.hidePassword": "Parolayı gizle",
  "security.signOutOthersToo": "Diğer cihazlarımdan çıkış yap",
  "security.signOutOthersTooHint":
    "Bu işlem hatırlatma kanallarını da duraklatır ve takvim bağlantılarını iptal eder.",
  "security.passwordChangedOnly": "Parola değiştirildi",
  "security.devices": "Oturum açtığınız cihazlar",
  "security.devicesHint":
    "Tanımadığınız veya artık kullanmadığınız cihazlardan çıkış yapın. Parolanız ve geçiş anahtarlarınız değişmez.",
  "security.thisDevice": "Bu cihaz",
  "security.activeNow": "Şu anda etkin",
  "security.active": "Son etkinlik: {when}",
  "security.signedInOn": "Oturum açıldı: {date}",
  "security.method.password": "parolayla",
  "security.method.passkey": "geçiş anahtarıyla",
  "security.method.passkeyNamed": "{name} ile",
  "security.signOut": "Çıkış yap",
  "security.signedOut": "{device} cihazındaki oturum kapatıldı",
  "security.signOutOthers": "Diğer tüm cihazlardan çıkış yap",
  "security.signOutOthersShort": "Diğer oturumları kapat",
  "security.signOutOthersTitle":
    "Diğer tüm cihazlardaki oturumlar kapatılsın mı?",
  "security.signOutOthersHint":
    "Kapatılacak oturum: {count}. Bu cihazdaki oturumunuz açık kalır. Hatırlatma kanalları duraklatılır ve takvim bağlantıları iptal edilir.",
  "security.signedOutOthers": "Diğer cihazlarınızdaki oturumlar kapatıldı",
  "security.onlyThisDevice": "Yalnızca bu cihazda oturumunuz açık.",
  "security.placesApprox": "Konumlar IP adresinden tahmin edilir.",
  "security.unknownDevice": "Bilinmeyen cihaz",
  "security.app": "Dues uygulaması",
  "security.recovery": "Erişiminizi mi kaybettiniz?",
  "security.recoveryHint":
    "Sunucuda dues-cli reset-password komutunu çalıştırın. Komut yeni bir parola belirler, tüm oturumları kapatır, hesabın tüm geçiş anahtarlarını Dues’tan kaldırır ve otomasyon belirteçlerinizi ve bekleyen bağlantılarınızı geçersiz kılar.",
  "security.nudge":
    "Face ID veya Touch ID ile giriş yapmak için geçiş anahtarı ekleyin",
  "security.nudgeAction": "Geçiş anahtarı ekle",
  "setup.title": "Dues’u kurun",
  "setup.subtitle":
    "Sahip hesabını oluşturun. Herkese açık kayıt kapalı kalır.",
  "setup.token": "Kurulum belirteci",
  "setup.tokenWhere": "Nerede?",
  "setup.tokenTipTitle": "Sunucuda ekrana yazdırın",
  "setup.tokenTipLead":
    "Dues ilk çalıştırıldığında veri klasörüne tek kullanımlık bir belirteç kaydetti.",
  "setup.tokenLogHint":
    "Farklı bir DUES_DATA_DIR ayarladıysanız belirteç o klasördedir. Sunucu günlüğünde dosyanın yolu gösterilir.",
  "setup.copyCommand": "Komutu kopyala",
  "setup.name": "Adınız",
  "setup.passwordHint": "En az 10 karakter",
  "setup.timeZoneHint":
    "Bu tarayıcıdan algılandı. Çalışma alanındaki yenilemeler için “bugün”ün ne zaman başladığını belirler.",
  "setup.optional": "İsteğe bağlı",
  "setup.workspace": "Çalışma alanı",
  "setup.workspaceShared": "Tüm üyelerle paylaşılır",
  "setup.change": "Değiştir",
  "setup.doneEditing": "Bitti",
  "setup.currency": "Para birimi",
  "setup.create": "Hesap oluştur",
  "setup.done": "Kurulum tamamlandı. Yeni hesabınızla giriş yapın.",
  "command.placeholder": "Komut yazın veya arayın…",
  "command.empty": "Sonuç yok.",
  "command.navigation": "Git",
  "command.actions": "İşlemler",
  "command.services": "Hizmetler",
  "command.recent": "Son kullanılanlar",
  "command.preview": "Önizleme",
  "command.emptyHint": "Başka bir kelime, tutar ya da tarih deneyin.",
  "command.searching": "Ödemeler aranıyor…",
  "command.searchFailed": "Ödemeler aranamadı. Birazdan tekrar deneyin.",
  "command.allPayments":
    "{count, plural, one {Eşleşen ödemeyi göster} other {Eşleşen # ödemenin tümünü göster}}",
  "command.findWorkspace": "Çalışma alanı bul…",
  "command.findTheme": "Tema bul…",
  "command.currentWorkspace": "Şu an bu çalışma alanındasınız.",
  "command.recordSpending": "Harcama kaydet",
  "command.requestPayback": "Geri ödeme iste",
  "command.switchWorkspace": "Çalışma alanını değiştir",
  "command.changeTheme": "Temayı değiştir",
  "command.showPayments": "Ödemeleri göster",
  "command.perMonth": "Aylık",
  "command.nextRenewal": "Sonraki yenileme",
  "command.hint.move": "Gezin",
  "command.hint.open": "Aç",
  "command.hint.run": "Çalıştır",
  "command.hint.choose": "Seç",
  "command.hint.back": "Geri",
  "command.about.overview":
    "Bu ayın harcamaları, yaklaşan yenilemeler ve size borçlu olunanlar.",
  "command.about.spending":
    "Kart ve hesap hareketleri kategoriye göre; bütçeler ve ekstre aktarımlarıyla.",
  "command.about.subscriptions":
    "Ödediğiniz her hizmet; planı, fiyatı ve sonraki yenilemesiyle.",
  "command.about.payments": "Ödemelerin tam kaydı; arama ve filtrelerle.",
  "command.about.money":
    "Size borçlu olunan geri ödemeler ve ödeme yaptığınız kartlar ve hesaplar.",
  "command.about.methods":
    "Ödeme yaptığınız kartlar ve hesaplar ve her birinden geçenler.",
  "command.about.settings":
    "Bölge ve para birimi, bildirimler, kişiler, görünüm ve veriler.",
  "command.about.search": "Ödemeler'i “{q}” aramasıyla açar.",
  "command.do.addPayment":
    "Bir abonelik ödemesi, tek seferlik bir alım, bakiye yüklemesi ya da para iadesi kaydedin.",
  "command.do.recordSpending":
    "İçe aktarılan hiçbir ekstrede olmayan bir kart, nakit ya da hesap hareketi ekleyin.",
  "command.do.importStatement":
    "Bir banka ekstresi dosyasını okuyup hareketlerini Harcamalar'a ekleyin.",
  "command.do.addService":
    "Ödediğiniz bir hizmeti simgesi, kategorisi ve ek süresiyle ekleyin.",
  "command.do.requestPayback":
    "Geri ödemeler'i açar; henüz istenmemiş tahsilatlar orada ödeyene göre bekler.",
  "command.do.switchWorkspace": "Bu sekmede başka bir çalışma alanı açın.",
  "command.do.changeTheme": "Açık, koyu ya da sistemin kullandığı.",
  "command.do.toggleSidebar": "Kenar çubuğunu gösterin ya da gizleyin.",
  "command.do.theme": "Dues, sistem ayarı ne olursa olsun bu temayı kullanır.",
  "command.do.systemTheme": "Dues, sisteminizin açık ya da koyu ayarını izler.",
  "common.today": "Bugün",
  "common.none": "—",
  "common.unknown": "Bilinmiyor",
  "common.loading": "Yükleniyor…",
  "common.error": "Bir sorun oluştu",
  "common.retry": "Tekrar dene",
  "common.optional": "isteğe bağlı",
  "common.days": "{count, plural, one {# gün} other {# gün}}",
  "action.languageUnavailable":
    "Bu dil yüklenemedi. Yeniden denemek için sayfayı yenile.",
  "action.reloadPage": "Sayfayı yenile",

  "request.send": "Gönder",
  "request.more": "Diğer işlemler",
  "request.sendTitle": "{number} talebini gönder",
  "request.sendHint": "{name} · kalan {amount}",
  "request.sendSettled": "{name} · tamamen geri ödendi",
  "request.language": "Dil",
  "request.languageHint": "Mesaj ve PDF için. {name} için hatırlanır.",
  "request.languageViewer": "Mesaj ve PDF için.",
  "request.link": "Bağlantı",
  "request.linkHint":
    "Oturum açmadan açılır. Talep açık olduğu sürece ve geri ödemeden sonra 90 gün çalışır.",
  "request.linkLive": "Talep açık olduğu sürece çalışır",
  "request.linkUntil": "{date} tarihine kadar çalışır",
  "request.createLink": "Bağlantı oluştur",
  "request.copyLink": "Bağlantıyı kopyala",
  "request.linkCopied": "Bağlantı kopyalandı",
  "request.revokeLink": "Bağlantıyı iptal et",
  "request.linkRevoked": "Bağlantı iptal edildi",
  "request.linkEditorsOnly":
    "Bağlantıyı yalnızca bu çalışma alanını düzenleyebilenler oluşturabilir.",
  "request.oldLinks":
    "{count, plural, one {# eski bağlantı hâlâ çalışıyor} other {# eski bağlantı hâlâ çalışıyor}} ve tekrar kopyalanamaz.",
  "request.revokeOld": "İptal et",
  "request.message": "Mesaj",
  "request.includeLink": "Bağlantıyla",
  "request.linkAdded": "Bağlantı kopyalanırken eklenir.",
  "request.shareNeedsLink":
    "Mesajı paylaşmak için yukarıda bağlantıyı oluşturun.",
  "request.copyMessage": "Mesajı kopyala",
  "request.shareMessage": "Paylaş",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "PDF indir",
  "request.sharePdf": "PDF paylaş",
  "request.stillToPay": "Kalan ödeme",
  "request.notOpened": "Bağlantı henüz açılmadı",
  "request.opened": "{count, plural, one {# kez açıldı} other {# kez açıldı}}",
  "request.lastOpened": "son: {when}",
  "request.downloads":
    "{count, plural, one {# PDF indirme} other {# PDF indirme}}",
  "request.linkOff": "Bağlantı iptal edildi · {summary}",
  "request.activityTitle": "Bağlantı geçmişi",
  "request.activityHint":
    "Bu çalışma alanı dışındaki kişilerin açmaları ve PDF indirmeleri. Adresler 30 gün saklanır, sonra yalnızca şehir ve ülke kalır.",
  "request.noActivity": "Bağlantıyı henüz kimse açmadı.",
  "request.noLinkYet": "Bu talebin henüz bağlantısı yok.",
  "request.eventView": "Talebi açtı",
  "request.eventPdf": "PDF’i indirdi",
  "request.inApp": "{app} içinde",
  "request.linkNumber": "bağlantı {number}",
  "request.delete": "Talebi sil",
  "money.partyLanguage": "Talep dili",
  "money.partyLanguageAuto": "Uygulamayla aynı",
  "money.paymentDetails": "Nasıl geri ödenir",
  "money.paymentDetailsHint": "Taleplerde ve PDF’lerinde gösterilir.",
  "money.paymentDetailsPlaceholder": "IBAN, kart veya telefon numarası",
  "request.linkEnded": "Bağlantının süresi doldu · {summary}",
  "request.openedAt": "Son açılış: {when}",
  "form.price": "Fiyat",
  "form.chargedToCard": "{card} kartından çekilen",
  "form.chargedRequired": "Çekilen tutarı girin",
  "form.chargedLooking": "Günün kuru aranıyor…",
  "form.chargedEstimate":
    "{source} kuruyla ({date}) hesaplandı. Banka farklı bir tutar çektiyse onu girin.",
  "form.chargedNoRate": "Bu gün için kur yok. Bankadaki tutarı girin.",
  "form.chargedRate": "Kur: 1 {from} = {rate} {to}",
  "fx.source.ecb": "Avrupa Merkez Bankası",
  "fx.source.cbr": "Rusya Merkez Bankası",
  "money.cardCurrency": "Çekim para birimi",
  "money.cardCurrencyHint":
    "Bankanın bu karttan para çektiği para birimi. Başka para birimindeki fiyat ayrıca saklanır.",
  "money.cardCurrencyLinked":
    "Kart “{name}” hesabına bağlı ve onun para biriminde çekim yapar.",
  "money.currencyPick": "Para birimi seçin",
  "money.currencyUnset": "para birimi yok",
  "money.multiCurrency": "Birden fazla para birimi",
  "money.charges": "{count, plural, one {# çekim} other {# çekim}}",
  "money.offCurrency":
    "{count, plural, one {# ödeme} other {# ödeme}} {currency} cinsinden değil, bankanın çektiği tutarı girin",
  "payments.offCard":
    "{currency} olarak kaydedildi, ancak kart {card} cinsinden çekim yapar. Bankanın çektiği tutarı girin.",
  "spending.paidFrom": "Kart veya hesap",
  "spending.cards": "Kartlar",
  "spending.accounts": "Hesaplar",
  "spending.chargedFrom": "Çekilen tutar",
  "spending.creditedTo": "Yatırılan tutar",
  "payments.offCardNote":
    "{currency} olarak kaydedildi, ancak kart {card} cinsinden çekim yapar.",
  "payments.enterCharge": "Çekilen tutarı gir",
  "money.otherCurrencies":
    "{currency} dışındaki para birimlerinde de kayıtlar var",
  "matchReview.settles":
    "Kaydedildiğinde ödemeye {recorded} yerine bankanın çektiği {charged} yazılır.",
  "settings.section.about": "Hakkında",
  "settings.section.aboutHint": "Sürüm, lisans ve kaynak kodu.",
  "about.version": "Sürüm",
  "about.license": "Lisans",
  "about.licenseHint":
    "Özgür yazılım: çalıştırabilir, inceleyebilir, değiştirebilir ve paylaşabilirsiniz.",
  "about.source": "Kaynak kodu",
  "about.sourceHint": "Bu sunucuda çalışan sürümün kaynak kodu.",
  "about.notices": "Üçüncü taraf yazılımlar",
  "about.noticesHint":
    "Dues’un içerdiği kitaplıkların, yazı tiplerinin ve verilerin lisansları.",
  "about.noticesLink": "Lisansları görüntüle",
  "about.geonames":
    "Saat dilimi aramasındaki şehir adları GeoNames’ten alınmıştır (CC BY 4.0).",
  "about.icons":
    "Hizmet logoları Simple Icons’tan alınmıştır ve sahiplerinin ticari markalarıdır.",
  "update.title": "Güncellemeler",
  "update.upToDate": "Güncel",
  "update.checked": "Son kontrol: {when}",
  "update.notChecked": "Henüz kontrol edilmedi",
  "update.check": "Şimdi kontrol et",
  "update.unreachable":
    "Sürüm sunucusuna ulaşılamadı. Sonraki kontrol kendiliğinden yapılır.",
  "update.invalid": "Sürüm dosyası imza kontrolünü geçemedi ve yok sayıldı.",
  "update.checksOff":
    "Bu sunucuda güncelleme kontrolü kapalı (DUES_UPDATE_CHECK=0).",
  "update.released": "Yayın tarihi: {date}",
  "update.security": "Güvenlik",
  "update.major": "Ana sürüm",
  "update.securityHint":
    "Bu sürüm bir güvenlik sorununu düzeltiyor. Yakında güncelleyin.",
  "update.notesAll": "Tüm notları göster",
  "update.notesLink": "Sürüm notları",
  "update.action": "{version} sürümüne güncelle",
  "update.blockedPath":
    "{version} sürümüne yalnızca {min} veya sonrasından güncellenebilir. Önce {min} sürümünü elle kurun, sonra buradan güncelleyin.",
  "update.blockedNode":
    "{version} için Node.js {node} veya sonrası gerekiyor. Sunucuya kurun, sonra buradan güncelleyin.",
  "update.manualDocker":
    "Güncellemek için bunu compose.yaml dosyasının olduğu klasörde çalıştırın.",
  "update.manualSystemd":
    "Yeni sürümü indirin, açın ve içindeki deploy/install.sh dosyasını root olarak çalıştırın.",
  "update.manualOther":
    "Bu sunucu elle kuruldu, bu yüzden aynı şekilde güncellenir.",
  "update.manualGuide": "Nasıl güncellenir",
  "update.copyCommand": "Komutu kopyala",
  "update.underway": "{version} sürümüne güncelleniyor",
  "update.showProgress": "İlerlemeyi göster",
  "update.problemRolledBack":
    "{version} güncellemesi kontrolü geçemedi ve önceki sürüme geri dönüldü.",
  "update.problemFailed":
    "{version} güncellemesi tamamlanmadı ve ilgi bekliyor.",
  "update.problemRefused":
    "{version} güncellemesi başlamadı. Sunucuda hiçbir şey değişmedi.",
  "update.problemTidy":
    "{version} kuruldu, ancak güncelleyici toparlamayı bitiremedi.",
  "update.details": "Ayrıntılar",
  "update.signal": "{version} kullanılabilir",
  "update.signalSecurity": "{version} güvenlik güncellemesi kullanılabilir",
  "update.confirmTitle": "{version} sürümüne güncellensin mi?",
  "update.confirmBody":
    "Dues verileri yedekler, yeni sürümü kurar ve yeniden başlar. Sunucu yaklaşık bir dakika kullanılamaz ve onu kullanan herkesin bağlantısı kısa süreliğine kesilir.",
  "update.confirmSafety":
    "Yeni sürüm kontrolü geçemezse önceki sürüm ve veriler kendiliğinden geri gelir.",
  "update.confirmMajor":
    "Bu yeni bir ana sürüm. Sürüm notlarında nelerin değiştiğini okudum.",
  "update.start": "Şimdi güncelle",
  "update.progressTitle": "{version} sürümüne güncelleme",
  "update.step.download": "Yeni sürümü indir",
  "update.step.stop": "Sunucuyu durdur",
  "update.step.backup": "Verileri yedekle",
  "update.step.migrate": "Veritabanlarını güncelle",
  "update.step.start": "Yeni sürümü başlat",
  "update.step.health": "Çalıştığını kontrol et",
  "update.status.waiting": "Güncelleyici bekleniyor…",
  "update.status.waitingHint": "Genellikle birkaç saniye içinde başlar.",
  "update.status.stalled": "Güncelleyici bu isteği almadı.",
  "update.status.stalledDocker":
    "Güncelleyici kapsayıcısının çalıştığını kontrol edin: docker compose ps",
  "update.status.stalledSystemd":
    "Sunucudaki güncelleyiciyi kontrol edin: systemctl status dues-update.path",
  "update.status.stalledOther":
    "Güncelleyicinin sunucuda çalıştığını kontrol edin.",
  "update.status.running": "Bu yaklaşık bir dakika sürer.",
  "update.status.runningHint":
    "Bu pencereyi kapatabilirsiniz. Güncelleme sürer.",
  "update.status.rollback": "Önceki sürüme geri dönülüyor…",
  "update.status.rollbackHint":
    "Veriler güncellemeden önce alınan yedekten geri gelir.",
  "update.status.away": "Yeniden başlatılıyor…",
  "update.status.awayHint": "Bu sayfa kendiliğinden yeniden bağlanır.",
  "update.status.slow": "Bu her zamankinden uzun sürüyor.",
  "update.status.slowHint":
    "Sunucu günlüğü güncelleyicinin ne yaptığını gösterir.",
  "update.status.done": "{version} sürümüne güncellendi.",
  "update.status.doneHint": "Sayfa yeniden yükleniyor…",
  "update.status.rolledBack": "Yeni sürüm kontrolü geçemedi.",
  "update.status.rolledBackHint": "Önceki sürüm ve veriler geri geldi.",
  "update.status.failed": "Güncelleme ilgi bekliyor.",
  "update.status.failedHint": "Sunucu kendiliğinden geri gelmedi.",
  "update.status.refused": "Güncelleme başlamadı.",
  "update.status.refusedHint": "Sunucuda hiçbir şey değişmedi.",
  "update.backup": "Yedek: {path}",
  "update.copyBackup": "Yedeğin yolunu kopyala",
  "update.newsTitle": "{version} sürümüne güncellendi",
  "update.serverUpdating": "Sunucu güncelleniyor. Yeniden bağlanılıyor…",
  "error.adminOnly": "Bunu yalnızca bir sunucu yöneticisi yapabilir.",
  "error.updateGone":
    "Bu sürüm artık sunulmuyor. Güncellemeleri yeniden kontrol edin.",
  "error.updateBusy": "Zaten bir güncelleme sürüyor.",
  "error.updaterDown": "Güncelleyici bu sunucuda çalışmıyor.",
  "error.updateBlocked": "Bu sürüm buradan kurulamaz.",
}

export default messages
