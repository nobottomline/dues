import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Ein Kassenbuch für jedes Abo, das du bezahlst.",
  "nav.more": "Mehr",
  "nav.primary": "Hauptnavigation",
  "nav.settingsSections": "Einstellungsbereiche",
  "nav.skipToContent": "Zum Inhalt springen",
  "nav.toggleSidebar": "Seitenleiste umschalten",
  "nav.sidebar": "Seitenleiste",
  "nav.sidebarDescription": "Zeigt die mobile Seitenleiste an.",
  "app.owner": "Inhaber",
  "nav.overview": "Übersicht",
  "nav.spending": "Ausgaben",
  "spending.subtitle":
    "Alles, was du ausgibst – Abos und Umbuchungen getrennt.",
  "spending.prevMonth": "Vorheriger Monat",
  "spending.nextMonth": "Nächster Monat",
  "spending.prevYear": "Vorheriges Jahr",
  "spending.nextYear": "Nächstes Jahr",
  "spending.import": "Kontoauszug importieren",
  "spending.importHint":
    "CSV, XLSX oder PDF aus deiner Banking-App. Ein erneuter Import fügt nur neue Zeilen hinzu.",
  "spending.emptyTitle": "Kontoauszüge importieren",
  "spending.emptyBody":
    "Importiere Exporte von T-Bank oder Alfa-Bank. Umbuchungen zwischen deinen Konten werden erkannt, Abo-Abbuchungen deinen Abos zugeordnet.",
  "spending.everyday": "Alltag",
  "spending.subscriptions": "Abos",
  "spending.income": "Einnahmen",
  "spending.transfers": "Zwischen eigenen Konten",
  "spending.transfersHint": "Keine Ausgaben",
  "spending.needsReview":
    "{count, plural, one {# Umsatz braucht} other {# Umsätze brauchen}} eine Kategorie",
  "spending.byMonth": "Nach Monat",
  "spending.categories": "Kategorien",
  "spending.noSpending": "Diesen Monat keine Alltagsausgaben.",
  "spending.operations": "Umsätze",
  "spending.search": "Umsätze durchsuchen",
  "spending.repeatDays": "Erinnerungsintervall in Tagen",
  "spending.repeatOff": "Leer lassen, um Erinnerungen auszuschalten.",
  "spending.noOperations": "Hier ist nichts.",
  "spending.filter.all": "Alle",
  "spending.filter.spend": "Ausgaben",
  "spending.filter.subscription": "Abos",
  "spending.filter.transfer": "Umbuchungen",
  "spending.filter.income": "Einnahmen",
  "spending.filter.unsorted": "Ohne Kategorie",
  "spending.uncategorized": "Keine Kategorie",
  "spending.pending": "vorgemerkt",
  "spending.void": "abgelehnt",
  "spending.whatIsIt": "Was ist das?",
  "spending.who": "Wer",
  "spending.nobody": "Niemand",
  "spending.remember": "Für ähnliche merken",
  "spending.rememberHint":
    "Jeder Umsatz mit „{name}“, jetzt und bei künftigen Importen",
  "spending.chooseFile": "Kontoauszug hierher ziehen oder Datei auswählen",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB und CSV oder XLSX anderer Banken",
  "spending.alreadyImported":
    "Diese Datei wurde für dieses Konto bereits importiert.",
  "spending.rows": "{rows, plural, one {# Zeile} other {# Zeilen}}",
  "spending.rowsNew": "{n} neu",
  "spending.rowsHand":
    "{n, plural, one {# wird mit einer manuell erfassten Zeile zusammengeführt} other {# werden mit manuell erfassten Zeilen zusammengeführt}}",
  "spending.rowsKnown": "{n} schon in Dues",
  "spending.importedMerged": "{n} mit manuell erfassten Zeilen zusammengeführt",
  "spending.newAccount": "Neues Konto: {name}",
  "spending.importNow": "Importieren",
  "spending.imported":
    "{rows, plural, one {# neuer Umsatz} other {# neue Umsätze}} · {transfers, plural, one {# Umbuchung verknüpft} other {# Umbuchungen verknüpft}} · {payments, plural, one {# Abo-Abbuchung zugeordnet} other {# Abo-Abbuchungen zugeordnet}}",
  "budget.title": "Budgets",
  "budget.idle": "Diesen Monat nicht aktiv:",
  "budget.add": "Budget hinzufügen",
  "budget.new": "Neues Budget",
  "budget.hint":
    "Geld, das jeden Monat für bestimmte Ausgaben bereitsteht, zum Beispiel von den Eltern.",
  "budget.setUp": "Monatsbudget festlegen (zum Beispiel Geld von den Eltern)",
  "budget.noneThisMonth": "Diesen Monat keine Budgets. Hinzufügen",
  "budget.name": "Name",
  "budget.funder": "Gegeben von",
  "budget.counts": "Was es zählt",
  "budget.scope.everyday": "Alltagsausgaben",
  "budget.scope.subscriptions": "Abos",
  "budget.scope.all": "Alle Ausgaben",
  "budget.scope.manual": "Nur manuell zugeordnete",
  "budget.scopeHint.everyday": "Karten- und Barausgaben, die kein Abo sind.",
  "budget.scopeHint.subscriptions":
    "Abo-Zahlungen und Umsätze, die als Abo markiert sind.",
  "budget.scopeHint.all": "Alltagsausgaben und Abos zusammen.",
  "budget.scopeHint.manual": "Nur Zahlungen und Umsätze, denen du es zuweist.",
  "budget.ruleInCurrencies": "{rule}, in {currencies}",
  "budget.ruleLocked":
    "Dieses Budget hat schon vergangene Monate gezählt, daher bleibt, was es zählt. Um anders zu zählen, beende es und lege ein neues an.",
  "budget.chargeCurrency": "Abbuchungswährung",
  "budget.anyCurrency": "Jede Währung",
  "budget.onlyIn": "Nur in {currency}",
  "budget.amountFrom": "Betrag",
  "budget.from": "Beginnt am",
  "budget.to": "Endet am",
  "budget.toOpen": "Bis zum nächsten Beginn",
  "budget.endOutside":
    "Das Ende liegt zwischen dem Beginn und dem Tag vor dem Beginn des nächsten Monats.",
  "budget.fromHint":
    "Der Vormonat läuft bis zum Tag davor, die folgenden Monate beginnen ebenfalls an diesem Tag. Ohne Ende läuft jeder Monat bis zum Beginn des nächsten.",
  "budget.history": "Beträge",
  "budget.since": "Ab {date}",
  "budget.paused": "Beendet",
  "budget.stopFrom": "Ab {date} beenden",
  "budget.stopped": "Budget beendet",
  "budget.deleted": "Budget gelöscht",
  "budget.left": "Übrig",
  "budget.over": "Überzogen um",
  "budget.received": "Erhalten von {party}",
  "budget.leftOutCount": "Aus Budgets ausgeschlossen · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# wird separat erstattet} other {# werden separat erstattet}}",
  "budget.missingRates":
    "{count, plural, one {Für # Abbuchung fehlt} other {Für # Abbuchungen fehlt}} noch ein Kurs",
  "budget.outside":
    "{count, plural, one {# Abbuchung zählt} other {# Abbuchungen zählen}} zu keinem Budget",
  "budget.maybeRenewal": "Sieht nach einer Verlängerung von {service} aus",
  "budget.untitled": "Ohne Titel",
  "budget.field": "Budget",
  "budget.auto": "Automatisch",
  "budget.autoTo": "Automatisch · {budget}",
  "budget.autoOutside": "Automatisch · kein Budget",
  "budget.leftOut": "Aus Budgets herausnehmen",
  "budget.inactive": "{budget} (an diesem Tag nicht aktiv)",
  "budget.paidBackHint": "Jemand erstattet es, daher zahlt kein Budget dafür.",
  "budget.viaPayment":
    "Dieser Umsatz ist einer Zahlung zugeordnet: Das Budget wird an der Zahlung gespeichert.",
  "purpose.spend": "Ausgabe",
  "purpose.subscription": "Abo",
  "purpose.transfer": "Zwischen eigenen Konten",
  "purpose.income": "Einnahme",
  "purpose.reimbursement": "An mich zurückgezahlt",
  "purpose.receivable": "Verliehen / für jemanden bezahlt",
  "purpose.refund": "Rückerstattung oder Anteil eines Freundes",
  "purpose.fee": "Bankgebühr",
  "purpose.adjustment": "Korrektur",
  "purpose.hint.spend": "Zählt als Alltagsausgabe in der gewählten Kategorie.",
  "purpose.hint.subscription":
    "Zählt zu den Abos, nicht zu den Alltagsausgaben.",
  "purpose.hint.transfer":
    "Geld zwischen deinen eigenen Konten. Wird nie mitgezählt.",
  "purpose.hint.income": "Geld, das du erhalten hast.",
  "purpose.hint.reimbursement":
    "Jemand hat dir Geld zurückgezahlt. Keine Einnahme.",
  "purpose.hint.receivable":
    "Du hast für jemanden bezahlt, der es dir zurückzahlt. Nicht deine Ausgabe.",
  "purpose.hint.refund":
    "Ein Händler hat Geld zurückerstattet oder ein Freund hat seinen Anteil an einer Rechnung geschickt: Das senkt die Ausgabe, statt als Einnahme zu zählen.",
  "purpose.hint.fee": "Bankgebühren zählen als Alltagsausgaben.",
  "purpose.hint.adjustment": "Eine Korrektur. Wird nie mitgezählt.",
  "category.food": "Essen",
  "category.groceries": "Lebensmittel",
  "category.restaurants": "Cafés und Restaurants",
  "category.fast_food": "Fast Food",
  "category.car": "Auto",
  "category.electronics": "Elektronik",
  "category.home": "Haus und Wohnen",
  "category.utilities": "Nebenkosten",
  "category.beauty": "Beauty und Pflege",
  "category.travel": "Reisen",
  "category.delivery": "Essenslieferung",
  "category.transport": "Mobilität",
  "category.public_transport": "Öffentliche Verkehrsmittel",
  "category.taxi": "Taxi",
  "category.scooters": "E-Scooter und Leihräder",
  "category.shopping": "Einkäufe",
  "category.marketplaces": "Marktplätze",
  "category.clothes": "Kleidung und Schuhe",
  "category.digital": "Digitales",
  "category.digital_goods": "Apps und digitale Güter",
  "category.hosting": "Hosting und Server",
  "category.connectivity": "Telefon und Internet",
  "category.health": "Gesundheit",
  "category.fun": "Freizeit",
  "category.education": "Bildung",
  "category.services": "Dienstleistungen",
  "category.people": "An Personen gesendet",
  "category.cash": "Bargeld",
  "category.fees": "Bankgebühren",
  "category.other": "Sonstiges",
  "category.allowance": "Budget",
  "category.salary": "Gehalt",
  "category.cashback": "Cashback",
  "category.interest": "Zinsen",
  "category.gifts": "Geschenke",
  "category.other_income": "Sonstige Einnahmen",
  "spending.recurring": "Sieht nach Abos aus",
  "spending.recurringHint":
    "Regelmäßige digitale Abbuchungen, die du noch nicht als Abo erfasst.",
  "spending.recurringMeta":
    "{count, plural, one {# Abbuchung} other {# Abbuchungen}} in {months, plural, one {# Monat} other {# Monaten}} · zuletzt {date}",
  "spending.missingRates":
    "{count, plural, one {# Umsatz wird nicht berücksichtigt} other {# Umsätze werden nicht berücksichtigt}}, weil die nötigen Tageskurse fehlen.",
  "spending.range.month": "Monat",
  "spending.range.year": "Jahr",
  "spending.range.all": "Gesamt",
  "spending.add": "Hinzufügen",
  "spending.showMore": "{count} weitere anzeigen",
  "spending.sharedBill": "ihr Anteil an einer Rechnung",
  "spending.paysBack": "Rückzahlung durch {name}",
  "spending.reimburseBy": "Wer zahlt es zurück?",
  "spending.nobodyPays": "Niemand, das ist meins",
  "spending.reimburseHint":
    "Zum Beispiel Eltern, die versprochen haben, es zu übernehmen. Es erscheint unter Geld → Anfragen und wird nicht vom Budget abgezogen.",
  "spending.incomeSources": "Woher das Geld kommt",
  "spending.expense": "Ausgabe",
  "spending.incomeOne": "Einnahme",
  "spending.whatFor": "Wofür",
  "spending.whatForHint": "Café mit Freunden, bar auf dem Markt …",
  "spending.account": "Konto",
  "spending.cash": "Bargeld",
  "spending.newCash": "Neu: Bargeld",
  "spending.sourceGone": "Nicht mehr verfügbar",
  "category.from_people": "Von Personen",
  "nav.collapse": "Seitenleiste einklappen",
  "spending.totalSpent": "Insgesamt ausgegeben",
  "spending.net": "Übrig",
  "spending.netHint": "Einnahmen minus alle Ausgaben",
  "spending.transfersNote":
    "Zwischen deinen eigenen Konten bewegt (keine Ausgaben):",
  "spending.select": "Auswählen",
  "spending.selectDone": "Fertig",
  "spending.selectAllShown": "Alle angezeigten auswählen ({count})",
  "spending.selectUnsorted": "Alle ohne Kategorie auswählen",
  "spending.selectedCount": "{count} ausgewählt",
  "spending.classifySelected": "Kategorie festlegen",
  "spending.bulkDone": "{updated} aktualisiert, {skipped} übersprungen",
  "settings.section.statements": "Kontoauszüge",
  "settings.section.statementsHint":
    "Deine Namen, Bankkonten und importierten Dateien.",
  "statements.names": "Dein Name in Kontoauszügen",
  "statements.namesHint":
    "Genau so, wie Banken ihn schreiben, z. B. „Ivan Petrovich S“ oder „Ivan S.“. Geld an diese und von diesen Namen ist eine Umbuchung zwischen deinen eigenen Konten.",
  "statements.addName": "Hinzufügen",
  "statements.namePlaceholder": "Name wie im Kontoauszug",
  "statements.accounts": "Bankkonten",
  "statements.accountsHint":
    "Werden beim Import angelegt. Benenne sie nach Belieben um.",
  "statements.lines": "{count, plural, one {# Zeile} other {# Zeilen}}",
  "statements.noAccounts":
    "Noch keine Konten. Importiere einen Kontoauszug auf der Seite Ausgaben.",
  "statements.imports": "Importierte Dateien",
  "statements.importsHint":
    "Rückgängig entfernt die Zeilen, die eine Datei hinzugefügt hat.",
  "statements.undo": "Rückgängig",
  "statements.undone":
    "{count, plural, one {# Zeile} other {# Zeilen}} entfernt",
  "statements.noImports": "Noch nichts importiert.",
  "statements.archived": "Archiviert",
  "statements.optionsFor": "Optionen für {name}",
  "statements.accountName": "Kontoname",
  "statements.rename": "Umbenennen",
  "statements.archive": "Archivieren",
  "statements.unarchive": "Wiederherstellen",
  "statements.brokenRules": "Regeln, die nichts zuordnen",
  "statements.brokenRulesHint":
    "Ihre Muster könnten den Server bei einer langen Zeile blockieren, deshalb laufen sie nicht mehr. Lösche jede und lege stattdessen einfachere Regeln an.",
  "statements.ruleDeleted": "Regel gelöscht",
  "statements.brokenRulesHintViewer":
    "Ihre Muster könnten den Server bei einer langen Zeile blockieren, deshalb laufen sie nicht mehr. Wer diesen Arbeitsbereich bearbeiten darf, kann sie löschen und einfachere Regeln anlegen.",
  "statements.ruleField.text": "Prüft die Beschreibung und die Gegenseite",
  "statements.ruleField.description": "Prüft die Beschreibung",
  "statements.ruleField.counterparty": "Prüft die Gegenseite",
  "statements.ruleDirection.in": "Nur Eingänge",
  "statements.ruleDirection.out": "Nur Ausgänge",
  "statements.deleteRuleTitle": "Diese Regel löschen?",
  "statements.deleteRuleHint":
    "Sie ordnet derzeit nichts zu, daher ändert sich keine Kontoauszugszeile. Eine gelöschte Regel lässt sich nicht wiederherstellen.",
  "spending.shareFor": "ihr Anteil an {name}, {date}",
  "spending.yourPart": "{back} zurück · dein Anteil {part}",
  "automation.step1":
    "Kurzbefehle → neuer Kurzbefehl → Details → Im Share-Sheet anzeigen, Dateien akzeptieren.",
  "automation.step2": "Füge „Inhalte von URL abrufen“ hinzu.",
  "automation.step4":
    "Methode POST, Header Authorization: Bearer <token>, Anfrageinhalt Datei = Kurzbefehleingabe.",
  "automation.step5":
    "Exportiere in der Banking-App einen Kontoauszug, tippe auf Teilen und wähle den Kurzbefehl.",
  "spending.payee": "Name",
  "review.title": "{month} im Rückblick",
  "review.compare": "Im Vergleich zum Vormonat",
  "review.noCompare": "Noch kein Vormonat.",
  "review.vsLast": "gegenüber {amount} im Vormonat",
  "review.biggest": "Größte",
  "review.ahead": "Demnächst",
  "review.renewals":
    "{count, plural, one {# Verlängerung} other {# Verlängerungen}} in zwei Wochen, etwa {amount}",
  "review.noRenewals": "Keine Verlängerungen in den nächsten zwei Wochen.",
  "review.owed": "Offen bei {name}",
  "review.renewalsCount":
    "{count, plural, one {# Verlängerung} other {# Verlängerungen}} in zwei Wochen",
  "share.expires": "bis {date}",
  "share.revoke": "Widerrufen",
  "settings.section.workspace": "Arbeitsbereich & Personen",
  "settings.section.workspaceHint":
    "Wer diesen Arbeitsbereich öffnen kann und was er darf.",
  "settings.section.server": "Server",
  "settings.section.serverHint":
    "Updates und alle mit einem Konto auf diesem Server.",
  "account.name": "Name",
  "account.nameHint": "So sehen dich andere auf diesem Server.",
  "account.username": "Benutzername",
  "account.usernameHint":
    "Damit meldest du dich an: 3–30 Kleinbuchstaben, Ziffern, Punkte, Bindestriche oder Unterstriche.",
  "auth.username": "Benutzername",
  "auth.usernamePlaceholder": "Benutzernamen eingeben",
  "auth.passwordPlaceholder": "Passwort eingeben",
  "auth.usernameHint":
    "3–30 Kleinbuchstaben, Ziffern, Punkte, Bindestriche oder Unterstriche.",
  "invite.gone": "Dieser Link funktioniert nicht mehr",
  "invite.goneHint":
    "Er ist abgelaufen, wurde bereits verwendet oder widerrufen. Bitte um einen neuen.",
  "invite.home": "Zu Dues",
  "invite.joinTitle": "{workspace} beitreten",
  "invite.joinHint": "{name} lädt dich als {role} ein.",
  "invite.accountTitle": "Konto erstellen",
  "invite.accountHint":
    "{name} lädt dich auf den eigenen Dues-Server ein. Du bekommst einen eigenen privaten Arbeitsbereich.",
  "invite.join": "Beitreten",
  "invite.joined": "Du bist {workspace} beigetreten",
  "invite.signInToJoin": "Zum Beitreten anmelden",
  "invite.signedInAs": "Angemeldet als {name}",
  "invite.signOutHint":
    "Dieser Link erstellt ein neues Konto. Melde dich zuerst ab, um ihn zu verwenden.",
  "invite.create": "Konto erstellen",
  "invite.resetTitle": "Neues Passwort festlegen",
  "invite.resetHint":
    "Für das Konto @{username}. Andere Geräte werden abgemeldet, alle Passkeys des Kontos aus Dues entfernt, und die von ihm erstellten Automatisierungstokens und offenen Links funktionieren nicht mehr.",
  "invite.again": "Passwort wiederholen",
  "invite.mismatch": "Die Passwörter stimmen nicht überein",
  "invite.setPassword": "Passwort festlegen",
  "invite.passwordSet": "Passwort festgelegt. Melde dich als @{username} an.",
  "people.link": "Link",
  "people.copy": "Kopieren",
  "people.copiedShort": "Kopiert",
  "people.linkHint":
    "Einmal nutzbar, {days, plural, one {# Tag} other {# Tage}} lang. Schick ihn der Person direkt.",
  "people.revoked": "Link widerrufen",
  "people.you": "du",
  "people.kind.join": "Einladung zum Beitritt",
  "people.kind.account": "Neues Konto",
  "people.kind.reset": "Passwort zurücksetzen",
  "workspace.title": "Arbeitsbereiche",
  "workspace.switch": "Arbeitsbereich {name}, wechseln",
  "workspace.settings": "Einstellungen des Arbeitsbereichs",
  "workspace.create": "Neuer Arbeitsbereich",
  "workspace.createHint":
    "Ein eigenes Kassenbuch: mit eigenen Ausgaben, Abos und Einstellungen. Du kannst Personen dazu einladen.",
  "workspace.createAction": "Erstellen",
  "workspace.created": "Arbeitsbereich erstellt",
  "workspace.name": "Name",
  "workspace.nameHint": "Wird allen Mitgliedern in der Auswahl angezeigt.",
  "workspace.namePlaceholder": "Familie, Reise, Nebenprojekt",
  "workspace.people": "{count, plural, one {# Person} other {# Personen}}",
  "workspace.yourRole": "Deine Rolle",
  "workspace.role.owner": "Inhaber",
  "workspace.role.editor": "Bearbeiter",
  "workspace.role.viewer": "Betrachter",
  "workspace.role.ownerHint":
    "Alles, auch Personen verwalten und den Arbeitsbereich löschen.",
  "workspace.role.editorHint":
    "Erfasst und ändert Geldeinträge und Einstellungen.",
  "workspace.role.viewerHint": "Sieht alles, ändert nichts.",
  "workspace.members": "Personen",
  "workspace.membersHint":
    "Alle hier sehen das gesamte Kassenbuch dieses Arbeitsbereichs. Ein Arbeitsbereich hat immer mindestens einen Inhaber.",
  "workspace.roleOf": "Rolle von {name}",
  "workspace.remove": "Entfernen",
  "workspace.removeConfirm":
    "{name} verliert den Zugriff auf diesen Arbeitsbereich, und die zugehörigen Automatisierungstokens funktionieren nicht mehr. Eigene Arbeitsbereiche der Person sind nicht betroffen.",
  "workspace.invite": "Einladen",
  "workspace.inviteHint":
    "Ein einmaliger Link für jemanden, der schon ein Konto auf diesem Server hat.",
  "workspace.inviteHintAdmin":
    "Ein einmaliger Link. Setze unten das Häkchen, damit jemand ohne Konto eines erstellen kann.",
  "workspace.inviteRole": "Rolle der eingeladenen Person",
  "workspace.makeLink": "Link erstellen",
  "workspace.newAccount":
    "Die Person hat noch kein Konto: Der Link soll eines erstellen",
  "workspace.rename": "Umbenennen",
  "workspace.roleLabel": "Rolle",
  "workspace.removeMember": "Aus Arbeitsbereich entfernen",
  "workspace.pending": "Offene Einladungen",
  "workspace.pendingHint":
    "Noch nicht verwendete Links. Kopiere einen erneut oder widerrufe ihn.",
  "workspace.inviteTitle": "Zu „{name}“ einladen",
  "workspace.newAccountHint":
    "Sonst ist der Link für jemanden, der schon ein Konto auf diesem Server hat.",
  "workspace.leaveShort": "Verlassen",
  "workspace.leaveHint":
    "Du verlierst den Zugriff auf diesen Arbeitsbereich, die anderen behalten ihn.",
  "workspace.deleteHint":
    "Löscht den Arbeitsbereich mit allen Inhalten für alle Mitglieder.",
  "workspace.danger": "Verlassen oder löschen",
  "workspace.leave": "Arbeitsbereich verlassen",
  "workspace.leaveConfirm":
    "Du verlierst den Zugriff auf {name}. Jemand mit Inhaberrechten kann dich wieder einladen.",
  "workspace.delete": "Arbeitsbereich löschen",
  "workspace.deleteConfirm":
    "{name} und das gesamte Kassenbuch werden für alle Mitglieder gelöscht. Der Server behält die Datei 30 Tage lang im Papierkorb.",
  "workspace.deleteOnly":
    "Das ist dein einziger Arbeitsbereich. Erstelle zuerst einen weiteren, bevor du ihn löschst.",
  "server.people": "Personen",
  "server.peopleHint":
    "Jede Person meldet sich mit eigenem Benutzernamen an und hat einen privaten Arbeitsbereich.",
  "server.invite": "Person einladen",
  "server.inviteLinkHint":
    "Einmal nutzbar, 7 Tage lang. Die Person wählt Benutzername und Passwort und bekommt einen eigenen Arbeitsbereich.",
  "server.resetLinkHint":
    "Einmal nutzbar, 2 Tage lang. Schick ihn der Person: Damit legt sie ein neues Passwort fest, alle Passkeys ihres Kontos werden aus Dues entfernt, und die von ihr erstellten Automatisierungstokens und offenen Links funktionieren nicht mehr.",
  "server.admin": "Server-Admin",
  "server.blocked": "gesperrt",
  "server.active": "aktiv {date}",
  "server.neverActive": "nie angemeldet",
  "server.workspaces": "Arbeitsbereiche: {count}",
  "server.actionsFor": "Aktionen für {name}",
  "server.makeAdmin": "Zum Server-Admin machen",
  "server.removeAdmin": "Adminrechte entziehen",
  "server.resetLink": "Link zum Zurücksetzen des Passworts",
  "server.block": "Anmeldung sperren",
  "server.unblock": "Entsperren",
  "server.delete": "Konto löschen",
  "server.deleted": "Konto gelöscht",
  "server.deleteConfirm":
    "{name} kann sich nicht mehr anmelden. Arbeitsbereiche, die nur diese Person nutzt, werden gelöscht (30 Tage im Server-Papierkorb); geteilte Arbeitsbereiche bleiben bei den anderen Mitgliedern.",
  "workspace.viewOnly": "Nur ansehen",
  "workspace.waitForSave":
    "Warte, bis die Änderung gespeichert ist, und wechsle dann.",
  "invite.createdSignIn":
    "Konto erstellt. Melde dich mit deinem Benutzernamen an.",
  "auth.failedNoUsername":
    "Falsches Passwort. Wenn mehrere Personen diesen Server nutzen, gib auch deinen Benutzernamen ein.",
  "form.payment.view": "Zahlung",
  "workspace.readOnlyNote":
    "Du kannst diesen Arbeitsbereich ansehen, aber nicht ändern. Ein Inhaber kann dich zum Bearbeiter machen.",
  "people.copyLink": "Link kopieren",
  "people.linkCopied":
    "Link kopiert. Er ist einmal nutzbar, {days, plural, one {# Tag} other {# Tage}} lang.",
  "people.shownOnce": "nur einmal angezeigt",
  "people.shownOnceHint":
    "Aus Sicherheitsgründen wird ein Link nur beim Erstellen angezeigt. Widerrufe ihn und erstelle einen neuen, um ihn erneut zu kopieren.",
  "server.resetCopied":
    "Link zum Zurücksetzen kopiert. Er ist einmal nutzbar, 2 Tage lang; das neue Passwort meldet alle Geräte ab, entfernt alle Passkeys des Kontos aus Dues und deaktiviert die von der Person erstellten Automatisierungstokens und offenen Links.",
  "avatar.title": "Bild",
  "avatar.hint":
    "Wird Personen angezeigt, mit denen du einen Arbeitsbereich teilst. Ohne Bild wird dein Anfangsbuchstabe verwendet.",
  "avatar.change": "Dein Bild ändern",
  "avatar.changeWorkspace": "Bild des Arbeitsbereichs ändern",
  "avatar.upload": "Bild hochladen",
  "avatar.remove": "Bild entfernen",
  "service.noAccounts": "Noch keine Zugänge.",
  "service.noPlans": "Noch keine Tarife.",
  "people.copyFailedSecret":
    "Kopieren fehlgeschlagen. Markiere den Token und kopiere ihn manuell.",
  "copy.ready": "Bereit zum Kopieren",
  "spending.operationsCount": "{count, plural, one {# Zeile} other {# Zeilen}}",
  "spending.operationsMany":
    "Mehr als {count, plural, one {# Zeile} other {# Zeilen}}",
  "spending.loadMoreRetry":
    "Weitere konnten nicht geladen werden. Erneut versuchen",
  "spending.fileTooLarge": "Die Datei ist größer als {mb} MB",
  "spending.dropToImport": "Loslassen, um den Kontoauszug zu importieren",
  "spending.oneFileAtATime": "Importiere jeweils nur einen Kontoauszug",
  "spending.unsupportedFile":
    "{name} ist kein Kontoauszug im CSV-, XLSX- oder PDF-Format",
  "statements.undoTitle": "Import von {name} rückgängig machen?",
  "statements.undoImpact":
    "{count, plural, one {# hinzugefügte Zeile wird} other {# hinzugefügte Zeilen werden}} entfernt. Summen und Zuordnungen werden neu berechnet.",
  "statements.undoEdited":
    "Auch {count, plural, one {die manuell bearbeitete Zeile} other {die # manuell bearbeiteten Zeilen}} entfernen (sonst bleiben sie erhalten)",
  "statements.undoneKept":
    "{count, plural, one {# Zeile} other {# Zeilen}} entfernt, {kept} manuell bearbeitete behalten",
  "picker.search": "Suchen …",
  "currency.label": "Währung der Summen",
  "currency.search": "Code oder Name …",
  "currency.empty": "Keine solche Währung",
  "currency.yours": "Deine Währungen",
  "currency.add": "Währung hinzufügen",
  "currency.remove": "Summen nicht mehr in {code} zeigen",
  "spending.ratesLoading":
    "Die Wechselkurse für {currency} werden noch geladen. Die Summen aktualisieren sich von selbst.",
  "spending.noRates":
    "Für diese Tage gibt es keine Wechselkurse für {currency}, daher lassen sich die Summen darin nicht zeigen.",
  "timeZone.search": "Stadt oder Region …",
  "timeZone.empty": "Keine solche Zeitzone",
  "timeZone.automatic": "Wie Gerät",
  "timeZone.autoTag": "auto",
  "spending.rangeLabel": "Zeitraum",
  "spending.filterLabel": "Anzeigen",
  "matchReview.banner":
    "{count, plural, one {# Zahlungszuordnung} other {# Zahlungszuordnungen}} zu prüfen",
  "matchReview.title": "Zahlungszuordnungen prüfen",
  "matchReview.hint":
    "Diese Auszugszeilen passen zu mehr als einer Zahlung. Wähle die richtige; deine Wahl bleibt auch bei erneuten Importen erhalten.",
  "matchReview.step": "{n} von {total}",
  "matchReview.which": "Welche Zahlung ist das?",
  "matchReview.guessed": "automatisch gewählt",
  "matchReview.elsewhere": "jetzt auf einer anderen Zeile",
  "matchReview.none": "Kein Abo",
  "matchReview.noneHint": "Als Alltagsausgabe behalten und nicht mehr zuordnen",
  "matchReview.skip": "Überspringen",
  "matchReview.confirm": "Bestätigen",
  "demo.opening": "Demo wird geöffnet",
  "demo.failed": "Die Demo ließ sich nicht öffnen",
  "demo.retry": "Erneut versuchen",
  "demo.left": "Du hast die Demo verlassen",
  "demo.again": "Demo erneut öffnen",
  "demo.title": "Dues-Demo",
  "demo.hint":
    "Ein Arbeitsbereich mit Beispieldaten: Abos, Kontoauszüge, eine Rückzahlungsanfrage. Klick dich durch, ändere etwas; er wird stündlich zurückgesetzt.",
  "demo.open": "Demo öffnen",
  "demo.banner":
    "Das ist eine Demo mit Beispieldaten. Änderungen werden stündlich zurückgesetzt.",
  "demo.get": "Dues holen",
  "nav.payments": "Zahlungen",
  "nav.subscriptions": "Abos",
  "nav.settings": "Einstellungen",
  "nav.active": "Jetzt aktiv",
  "nav.add": "Hinzufügen",
  "action.addPayment": "Zahlung erfassen",
  "action.addService": "Dienst hinzufügen",
  "action.addAccount": "Zugang hinzufügen",
  "action.addPlan": "Tarif hinzufügen",
  "action.save": "Speichern",
  "action.saveChanges": "Änderungen speichern",
  "action.cancel": "Abbrechen",
  "action.delete": "Löschen",
  "action.edit": "Bearbeiten",
  "action.duplicate": "Duplizieren",
  "action.renew": "Verlängerung erfassen",
  "action.changePlan": "Tarif wechseln",
  "action.open": "Öffnen",
  "action.more": "Weitere Aktionen",
  "action.view": "Ansehen",
  "action.close": "Schließen",
  "toast.close": "Benachrichtigung schließen",
  "toast.region": "Benachrichtigungen",
  "action.signOut": "Abmelden",
  "action.search": "Suchen …",
  "action.clear": "Leeren",
  "action.create": "Erstellen",
  "action.copyId": "ID kopieren",
  "action.moveTo": "Zu Zugang verschieben",
  "action.setPlan": "Tarif festlegen",
  "action.setStatus": "Status festlegen",
  "action.markDuplicate": "Als Duplikat markieren von …",
  "action.unlinkDuplicate": "Duplikat lösen",
  "action.archive": "Archivieren",
  "action.unarchive": "Wiederherstellen",
  "action.viewPayments": "Zahlungen ansehen",
  "action.openLink": "Bestellseite öffnen",
  "action.theme": "Design",
  "action.language": "Sprache",
  "action.selectAll": "Alle auswählen",
  "list.more": "{count} weitere anzeigen",
  "list.all": "Alle anzeigen",
  "list.less": "Weniger anzeigen",
  "list.count": "{shown} von {total}",
  "list.countAll": "Alle {total}",
  "payments.earlier": "Frühere Monate anzeigen",
  "payments.shownOf":
    "{shown} von {total, plural, one {# Zahlung} other {# Zahlungen}}",
  "action.export": "Exportieren",
  "action.import": "Importieren",
  "action.continue": "Weiter",
  "action.back": "Zurück",
  "theme.light": "Hell",
  "theme.dark": "Dunkel",
  "theme.system": "System",
  "kind.subscription": "Abo",
  "kind.one_time": "Einmalig",
  "kind.top_up": "Aufladung",
  "kind.refund": "Rückerstattung",
  "kind.subscription.hint": "Bezahlt einen Zugangszeitraum und verlängert sich",
  "kind.one_time.hint": "Eine Gebühr oder ein Kauf auf Lebenszeit",
  "kind.top_up.hint": "Vorausbezahltes Guthaben, etwa +$10 bei OpenRouter",
  "kind.refund.hint": "Geld, das du zurückbekommen hast",
  "status.paid": "Bezahlt",
  "status.pending": "Ausstehend",
  "status.void": "Storniert",
  "status.failed": "Fehlgeschlagen",
  "account.status.active": "Aktiv",
  "account.status.scheduled": "Beginnt später",
  "account.status.due_soon": "Verlängert sich bald",
  "account.status.grace": "Überfällig, in Kulanzfrist",
  "account.status.expired": "Abgelaufen",
  "account.status.ended": "Beendet",
  "account.status.one_time": "Keine Verlängerung",
  "account.status.empty": "Keine Zahlungen",
  "account.status.banned": "Gesperrt",
  "account.kyc": "Mit Dokumenten verifiziert (KYC)",
  "account.kycHint": "Identität mit Dokumenten verifiziert",
  "account.banned": "Vom Dienst gesperrt",
  "account.bannedOn": "Gesperrt am",
  "account.bannedHint":
    "Bezahlte Zeit nach der Sperre zählt nicht als Zugang; das Geld bleibt in den Summen.",
  "action.cancelRenewal": "Abo kündigen",
  "action.resumeRenewal": "Verlängerung fortsetzen",
  "action.markBanned": "Als gesperrt markieren",
  "action.unban": "Sperre aufheben",
  "account.cancelled": "Abo gekündigt: keine weiteren Verlängerungen erwartet",
  "account.resumed": "Verlängerung fortgesetzt",
  "account.bannedToast": "Zugang als gesperrt markiert",
  "subs.bannedOn": "Gesperrt am {date}",
  "renewal.auto": "Verlängert sich automatisch",
  "renewal.manual": "Manuell verlängert",
  "renewal.off": "Gekündigt",
  "interval.day": "Tag",
  "interval.week": "Woche",
  "interval.month": "Monat",
  "interval.year": "Jahr",
  "interval.every": "Intervall: {count} × {unit}",
  "interval.monthly": "Monatlich",
  "interval.yearly": "Jährlich",
  "overview.title": "Übersicht",
  "overview.subtitle": "Wohin dein Geld fließt, in {currency}.",
  "overview.thisMonth": "Dieser Monat",
  "overview.lastMonth": "Letzter Monat",
  "overview.runRate": "Laufende Kosten pro Monat",
  "overview.runRateHint": "Was aktive Verlängerungen pro Monat kosten",
  "overview.yearToDate": "Seit Jahresbeginn",
  "overview.last12": "Letzte 12 Monate",
  "overview.allTime": "Gesamter Zeitraum",
  "overview.activeAccounts":
    "{count, plural, one {# aktiver Zugang} other {# aktive Zugänge}} bei {services, plural, one {# Dienst} other {# Diensten}}",
  "overview.spendByMonth": "Ausgaben nach Monat",
  "overview.byService": "Nach Dienst",
  "overview.upcoming": "Anstehende Verlängerungen",
  "overview.upcomingEmpty": "In den nächsten 30 Tagen verlängert sich nichts.",
  "overview.dueIn": "in {days} Tg.",
  "overview.dueToday": "heute",
  "overview.paidBackBy": "Rückzahlung durch {name}",
  "overview.overdue": "{days} Tg. überfällig",
  "overview.other": "Sonstiges",
  "overview.recent": "Letzte Zahlungen",
  "overview.incomplete":
    "{count, plural, one {# Zahlung hat noch keinen Wechselkurs und ist nicht in den Summen enthalten.} other {# Zahlungen haben noch keinen Wechselkurs und sind nicht in den Summen enthalten.}}",
  "overview.range.12": "12 Monate",
  "overview.range.24": "24 Monate",
  "overview.range.all": "Alle",
  "empty.title": "Dein Kassenbuch ist leer",
  "empty.body":
    "Erfasse die erste Zahlung. Dienste, Zugänge und Tarife kannst du direkt im Formular anlegen.",
  "payments.title": "Zahlungen",
  "payments.subtitle":
    "Jede Abbuchung, Rückerstattung und Rechnung, wie erfasst.",
  "payments.count": "{count, plural, one {# Eintrag} other {# Einträge}}",
  "payments.selected": "{count} ausgewählt",
  "payments.filter.service": "Dienst",
  "payments.filter.all": "Alle",
  "payments.filter.kind": "Art",
  "payments.filter.status": "Status",
  "payments.filter.review": "Zu prüfen",
  "payments.filter.reviewHint":
    "Abo ohne Tarif, ohne Wechselkurs oder nicht in der Währung der Karte",
  "payments.filter.excluded": "Nicht in Summen",
  "payments.col.date": "Datum",
  "payments.col.service": "Dienst",
  "payments.col.plan": "Tarif",
  "payments.col.amount": "Betrag",
  "payments.col.converted": "In {currency}",
  "payments.col.channel": "Über",
  "payments.noResults": "Keine Zahlungen passen zu diesen Filtern.",
  "payments.selectRow": "{name}, {date} auswählen",
  "payments.duplicateOf":
    "Duplikat eines anderen Eintrags – wird nicht gezählt",
  "payments.fromBalance": "Aus Guthaben",
  "payments.fromBalanceHint":
    "Aus dem Guthaben des Dienstes bezahlt – zählt über die Aufladung",
  "payments.toBalance": "Auf Guthaben",
  "payments.toBalanceHint":
    "Auf das Guthaben des Dienstes zurückerstattet – zählt nicht in Summen",
  "payments.refundOf": "Rückerstattung einer Zahlung",
  "payments.noRate": "Für diesen Tag gibt es noch keinen Wechselkurs",
  "payments.deleteConfirm":
    "{count, plural, one {# Zahlung} other {# Zahlungen}} löschen? Das lässt sich nicht rückgängig machen.",
  "payments.deleted":
    "{count, plural, one {# Zahlung gelöscht} other {# Zahlungen gelöscht}}",
  "payments.updated":
    "{count, plural, one {# Zahlung aktualisiert} other {# Zahlungen aktualisiert}}",
  "payments.pickDuplicate": "Haupteintrag wählen",
  "payments.pickDuplicateHint":
    "Die ausgewählte Zahlung bleibt im Verlauf, zählt aber nicht mehr zu den Summen.",
  "payments.period": "{start} – {end}",
  "subs.title": "Abos",
  "subs.subtitle":
    "Dienste, die Zugänge, für die du zahlst, und wie sich ihre Tarife verändert haben.",
  "subs.accounts": "{count, plural, one {# Zugang} other {# Zugänge}}",
  "subs.spent": "Ausgegeben",
  "subs.perMonth": "/Mon.",
  "subs.coveredUntil": "Bezahlt bis {date}",
  "subs.lapsedOn": "Abgelaufen am {date}",
  "subs.nextDue": "Nächste am {date}",
  "subs.balance": "Guthaben",
  "subs.payments": "{count, plural, one {# Zahlung} other {# Zahlungen}}",
  "subs.timeline": "Tarifverlauf",
  "subs.noPlan": "Kein Tarif festgelegt",
  "subs.upgrade": "Upgrade",
  "subs.downgrade": "Downgrade",
  "subs.switch": "Tarifwechsel",
  "subs.showInactive":
    "{count, plural, one {# inaktiven Zugang} other {# inaktive Zugänge}} anzeigen",
  "subs.showArchived": "Archivierte anzeigen",
  "subs.emptyService":
    "Noch keine Zugänge. Füge einen hinzu oder erfasse eine Zahlung, dann wird er angelegt.",
  "subs.emptyTitle": "Noch keine Abos",
  "subs.emptyBody":
    "Füge einen Dienst hinzu, für den du zahlst, oder erfasse eine Zahlung – dann erscheint er hier.",
  "money.methodsEmpty":
    "Noch keine Karten oder Konten. Füge die hinzu, mit denen du zahlst, um zu sehen, was über jede läuft.",
  "service.plans": "Tarife",
  "service.plansHint":
    "Der Rang ordnet die Stufen, damit Upgrades und Downgrades erkannt werden.",
  "service.accounts": "Zugänge",
  "service.archive": "Archiviert · {count}",
  "service.archiveBanned": "Gesperrte archivieren ({count})",
  "service.archivedBanned": "Archiviert: {count}",
  "service.history": "Verlauf",
  "service.deleteConfirm":
    "{name} löschen? Nur möglich, wenn es keine Zahlungen gibt.",
  "service.notFound": "Dienst nicht gefunden",
  "form.payment.new": "Neue Zahlung",
  "form.payment.edit": "Zahlung bearbeiten",
  "form.payment.changePlan": "Tarif wechseln",
  "form.replacingHint": "Ersetzt {plan} – der alte Zeitraum endet am {date}",
  "form.proratedRefund": "Anteilige Rückerstattung für den alten Tarif",
  "form.proratedRefundHint":
    "Erstattung für ungenutzte Tage erfassen (auf ausstehend lassen, bis sie eingeht)",
  "form.endRefundedPeriod": "Abo zu diesem Datum beenden",
  "form.endRefundedPeriodHint":
    "Verkürzt den erstatteten Zeitraum auf den {date}, damit er nicht mehr aktiv zählt",
  "form.service": "Dienst",
  "form.servicePlaceholder": "Claude, Netflix, iCloud …",
  "form.createService": "„{name}“ erstellen",
  "form.account": "Zugang",
  "form.accountPlaceholder": "Haupt",
  "form.createAccount": "Zugang „{name}“ erstellen",
  "form.plan": "Tarif",
  "form.planPlaceholder": "Pro, Max 20x …",
  "form.createPlan": "Tarif „{name}“ erstellen",
  "form.noPlan": "Kein Tarif",
  "form.kind": "Art",
  "form.amount": "Betrag",
  "form.currency": "Währung",
  "form.date": "Bezahlt am",
  "form.status": "Status",
  "form.fromBalance": "Aus Guthaben des Dienstes bezahlt",
  "form.fromBalanceHint":
    "Wird über die Aufladung gezählt – ohne Karte, Zahler und Budget",
  "form.toBalance": "Auf Guthaben des Dienstes erstattet",
  "form.toBalanceHint":
    "Wird dem Guthaben wieder gutgeschrieben – zählt nicht als Rückerstattung auf eine Karte",
  "form.period": "Deckt ab",
  "form.periodAuto": "Ein Abrechnungsintervall ab dem Zahlungsdatum",
  "form.periodStart": "Von",
  "form.periodEnd": "Bis",
  "form.periodMonths": "{count} Mon.",
  "form.periodYears": "{count} J.",
  "form.seats": "Plätze",
  "form.channel": "Bezahlt über",
  "form.channelPlaceholder": "Direkt, Wiederverkäufer, ein Freund …",
  "form.note": "Notiz",
  "form.notePlaceholder": "Alles, was du dir merken willst",
  "form.more": "Weitere Details",
  "form.credited": "Gutgeschrieben",
  "form.notCredited": "{amount} nicht gutgeschrieben",
  "form.faceValue": "Nennwert",
  "form.faceValueHint":
    "Der Preis in einer anderen Währung, wenn eine Karte oder ein Wiederverkäufer in dieser abgebucht hat",
  "form.externalId": "Bestell- / Rechnungsnummer",
  "form.sourceUrl": "Link",
  "form.name": "Name",
  "form.website": "Website",
  "form.category": "Kategorie",
  "form.categoryPlaceholder": "KI, Video, Cloud …",
  "form.color": "Farbe",
  "form.graceDays": "Kulanzfrist in Tagen",
  "form.graceHint":
    "Wie lange der Zugang nach Ende eines Zeitraums bestehen bleibt. Eine Zahlung innerhalb dieser Frist setzt das Abo fort. Leer: {days, plural, one {# Tag} other {# Tage}}.",
  "form.notes": "Notizen",
  "form.label": "Bezeichnung",
  "form.login": "Login oder E-Mail",
  "form.loginHint": "Wird nur auf deinem Server gespeichert",
  "form.renewal": "Verlängerung",
  "form.interval": "Abrechnungsintervall",
  "form.rank": "Stufenrang",
  "form.listPrice": "Listenpreis",
  "form.required": "Pflichtfeld",
  "form.invalidAmount": "Gib einen Betrag wie 19,99 ein",
  "form.webAddressInvalid":
    "Gib eine Webadresse wie https://example.com ein oder leere das Feld",
  "form.webAddressTooLong": "Die Adresse ist zu lang",
  "form.saved": "Gespeichert",
  "form.created": "Erfasst",
  "icon.change": "Symbol ändern",
  "icon.title": "Symbol",
  "icon.catalog": "Markensymbole",
  "icon.searchPlaceholder": "3.400 Marken durchsuchen …",
  "icon.fromWebsite": "Von der Website",
  "icon.upload": "Hochladen",
  "icon.monogram": "Initialen verwenden",
  "icon.fetched": "Symbol von der Website übernommen",
  "icon.uploaded": "Symbol hochgeladen",
  "icon.tooLarge": "Das Bild muss kleiner als 300 KB sein",
  "icon.fetchFailed":
    "Von dieser Website ließ sich kein Icon übernehmen. Lade stattdessen eins hoch.",
  "icon.needsWebsite": "Lege zuerst die Website fest",
  "icon.attribution":
    "Markensymbole von Simple Icons (CC0). Marken gehören ihren Inhabern.",
  "icon.hintNew": "Nach dem Speichern hochladen oder von der Website abrufen.",
  "settings.section.general": "Region & Währung",
  "settings.section.generalHint":
    "Sprache, Zeitzone und die Währung, in der Summen angezeigt werden.",
  "settings.section.appearance": "Darstellung",
  "settings.section.appearanceHint":
    "Helle und dunkle Designs, eigene Designs und Effekte.",
  "settings.section.data": "Daten",
  "settings.section.dataHint": "Wechselkurse, Backups und Importe.",
  "nav.badge.spending": "{n} zu sortieren oder zu prüfen",
  "nav.badge.subscriptions": "{n} verlängern sich bald oder in Kulanzfrist",
  "nav.badge.money":
    "{n, plural, one {# Abbuchung} other {# Abbuchungen}} zum Anfragen",
  "error.updating": "App wird auf die neue Version aktualisiert …",
  "error.title": "Diese Seite konnte nicht angezeigt werden.",
  "error.retry": "Erneut versuchen",
  "error.network":
    "Die Verbindung zum Server ist abgebrochen. Prüfe sie und lade dann die Seite neu, um zu sehen, ob das gespeichert wurde.",
  "error.unexpected": "Etwas ist schiefgelaufen. Versuche es erneut.",
  "error.invalid":
    "Einige Angaben sind ungültig. Prüfe sie und versuche es erneut.",
  "error.signedOut":
    "Deine Sitzung ist abgelaufen. Melde dich erneut an, um weiterzumachen.",
  "error.signInAgain": "Melde dich erneut an, um das zu tun.",
  "error.forbidden": "Dafür hast du keine Berechtigung.",
  "error.viewOnly": "In diesem Arbeitsbereich kannst du nur ansehen.",
  "error.notFound":
    "Das gibt es nicht mehr. Lade die Seite neu, um den aktuellen Stand zu sehen.",
  "error.conflict":
    "Nicht gespeichert: Das widerspricht dem, was schon erfasst ist.",
  "error.tooLarge": "Die Datei ist zu groß.",
  "error.unreadable":
    "Dues konnte das nicht lesen. Prüfe es und versuche es erneut.",
  "error.tooMany":
    "Zu viele Versuche. Warte eine Minute und versuche es erneut.",
  "error.busy": "Der Server ist ausgelastet. Versuche es gleich noch einmal.",
  "error.server":
    "Der Server konnte das nicht abschließen. Lade die Seite neu und prüfe, ob es gespeichert wurde, bevor du es erneut versuchst.",
  "error.demo": "In der Demo ist das nicht verfügbar.",
  "error.blocked":
    "Dieses Konto ist gesperrt. Wende dich an einen Server-Admin.",
  "error.setupToken":
    "Dieser Einrichtungstoken ist falsch. Kopiere ihn erneut vom Server.",
  "error.setupDone":
    "Dieser Server ist bereits eingerichtet. Melde dich stattdessen an.",
  "error.payerNameTaken":
    "Ein anderer Zahler hat schon diesen Namen. Wähle einen anderen.",
  "error.serviceNameTaken":
    "Ein anderer Dienst hat schon diesen Namen. Wähle einen anderen.",
  "error.planNameTaken":
    "Dieser Dienst hat schon einen Tarif mit diesem Namen. Wähle einen anderen.",
  "error.usernameTaken":
    "Dieser Benutzername ist vergeben. Wähle einen anderen.",
  "error.usernameRules":
    "Ein Benutzername besteht aus 3 bis 30 lateinischen Buchstaben, Ziffern, Punkten, Bindestrichen oder Unterstrichen.",
  "error.passwordShort": "Das Passwort braucht mindestens 10 Zeichen.",
  "error.passwordLong": "Das Passwort ist zu lang.",
  "error.wrongPassword": "Das aktuelle Passwort ist falsch.",
  "error.payerHasRequests":
    "Dieser Zahler hat Anfragen und kann deshalb nicht gelöscht werden. Lösche zuerst die Anfragen oder archiviere den Zahler.",
  "error.payerFundsBudget":
    "Dieser Zahler gibt Geld für ein Budget und kann deshalb nicht gelöscht werden. Archiviere ihn stattdessen.",
  "error.serviceHasPayments":
    "Dieser Dienst hat noch Zahlungen. Verschiebe oder lösche sie zuerst.",
  "error.accountHasPayments":
    "Dieser Zugang hat noch Zahlungen. Verschiebe oder lösche sie zuerst.",
  "error.moneyAccountHasImports":
    "Lösche zuerst die Kontoauszug-Importe dieses Kontos oder mache sie rückgängig.",
  "error.moneyAccountCurrency":
    "Ein Konto mit Umsätzen behält seine Währung. Lege für die neue ein weiteres Konto an.",
  "error.statementLineDelete":
    "Zeilen eines Kontoauszugs lassen sich nicht löschen. Mache stattdessen ihren Import rückgängig.",
  "error.budgetHasCharges":
    "Diesem Budget sind Abbuchungen zugeordnet. Verschiebe sie zuerst oder beende das Budget.",
  "error.budgetPastMonths":
    "Dieses Budget hat schon vergangene Monate gezählt. Beende es und lege ein neues an, um zu ändern, was es zählt.",
  "error.budgetPastMonthsStop":
    "Dieses Budget hat schon vergangene Monate gezählt. Beende es stattdessen.",
  "error.inRequest":
    "Das gehört zu einer Rückzahlungsanfrage. Lösche zuerst die Anfrage.",
  "error.importInRequest":
    "Einige Zeilen dieses Imports gehören zu einer Rückzahlungsanfrage. Lösche zuerst die Anfrage.",
  "error.requestPaid":
    "Für diese Anfrage ist schon Geld eingegangen. Mache diese Rückzahlung zuerst rückgängig.",
  "error.moreThanOwed": "Das ist mehr als noch offen ist.",
  "error.partOfPayback":
    "Das gehört zu einer größeren Rückzahlung. Mache stattdessen die ganze Rückzahlung rückgängig.",
  "error.markPaymentPaidBack":
    "Markiere stattdessen die Abo-Zahlung als zurückgezahlt.",
  "error.periodOrder": "Der Zeitraum kann nicht enden, bevor er beginnt.",
  "error.splitLines": "Aufgeteilte Zeilen werden einzeln bearbeitet.",
  "error.cardCurrency": "Lege zuerst die Währung der Karte fest.",
  "error.unsafePattern":
    "Dieses Muster lässt sich nicht verwenden. Vereinfache es und versuche es erneut.",
  "error.onlyWorkspace":
    "Das ist dein einziger Arbeitsbereich. Lege einen weiteren an, bevor du ihn löschst.",
  "error.onlyMember":
    "Du bist das einzige Mitglied. Lösche stattdessen den Arbeitsbereich.",
  "error.lastOwner":
    "Ein Arbeitsbereich braucht mindestens einen Inhaber. Mache zuerst jemand anderen zum Inhaber.",
  "error.theyLastOwner":
    "Diese Person ist der einzige Inhaber eines geteilten Arbeitsbereichs. Mache zuerst jemand anderen zum Inhaber.",
  "error.ownAccountDelete": "Du kannst dein eigenes Konto nicht löschen.",
  "error.ownAccountBlock": "Du kannst dein eigenes Konto nicht sperren.",
  "error.lastAdmin":
    "Ein Server braucht mindestens einen Admin. Mache zuerst jemand anderen zum Admin.",
  "error.themeLimit":
    "Du kannst bis zu 24 eigene Designs behalten. Lösche eines, um ein neues hinzuzufügen.",
  "error.contrast":
    "Einige Farben haben zu wenig Kontrast. Passe sie an und speichere erneut.",
  "error.calendarsOff": "Kalender sind auf diesem Server ausgeschaltet.",
  "error.sessionGone": "Diese Sitzung ist bereits beendet.",
  "error.thisSession":
    "Um die Sitzung auf diesem Gerät zu beenden, melde dich ab.",
  "error.linkExpired":
    "Dieser Link ist abgelaufen oder wurde schon verwendet. Bitte um einen neuen.",
  "error.fileEmpty": "Die Datei ist leer oder zu groß.",
  "error.notStatement":
    "Diese Datei sieht nicht nach einem Kontoauszug aus, den Dues lesen kann.",
  "error.statementRows":
    "Der Kontoauszug hat zu viele Zeilen. Exportiere einen kürzeren Zeitraum.",
  "error.pdfPages":
    "Die PDF-Datei hat zu viele Seiten (höchstens {count}). Exportiere einen kürzeren Zeitraum.",
  "error.statementCurrencyCode":
    "Der Kontoauszug ist in einer Währung, die Dues nicht kennt ({currency}).",
  "error.statementEmpty": "Im Kontoauszug wurden keine Umsätze gefunden.",
  "error.statementAccount": "Im Kontoauszug wurde keine Kontonummer gefunden.",
  "error.statementColumns":
    "Dem Kontoauszug fehlen Spalten, die Dues braucht. Exportiere ihn erneut im üblichen Format der Bank.",
  "error.statementQuote":
    "Die CSV-Datei ist beschädigt: Ein Anführungszeichen wird nicht geschlossen.",
  "error.pictureType": "Verwende ein PNG-, JPEG- oder WebP-Bild.",
  "error.pictureSize": "Das Bild ist zu groß.",
  "error.iconType":
    "Verwende ein PNG-, JPEG-, WebP-, GIF-, ICO- oder SVG-Bild.",
  "error.iconSize": "Das Bild ist größer als 300 KB.",
  "error.iconWebsite": "Trage zuerst die Website des Dienstes ein.",
  "error.changedMeanwhile":
    "Hier hat sich inzwischen etwas geändert. Lade die Seite neu und versuche es erneut.",
  "error.paymentTaken":
    "Diese Zahlung ist bereits für eine andere Auszugszeile bestätigt. Wähle für diese Zeile eine andere.",
  "error.accountCurrency":
    "Diese Karte bzw. dieses Konto wird jetzt in {currency} geführt. Prüfe den Betrag und speichere erneut.",
  "error.applied":
    "Die Änderung wurde gespeichert, aber die Bestätigung ging verloren. Lade die Seite neu, um sie zu sehen, und mache sie nicht noch einmal.",
  "error.noRate":
    "Für {currency} gibt es am {day} keinen Wechselkurs, daher lässt sich der Betrag noch nicht umrechnen.",
  "error.budgetOverlap":
    "Ab {day} würden zwei Budgets dieselben Abbuchungen zählen. Beende eines davon vor diesem Tag oder schränke seine Währungen ein.",
  "error.periodEndRange":
    "Der Zeitraum eines Monats endet zwischen seinem ersten Tag, dem {day}, und dem Ende des Folgemonats.",
  "error.budgetRunsAgain":
    "Dieses Budget läuft ab {day} wieder, und die gezählten Tage behalten, was sie gezählt haben. Beende es ab einem Monat, der noch nicht begonnen hat.",
  "error.budgetStopped":
    "Dieses Budget wurde am {day} beendet. Starte es ab diesem Tag oder ab einem späteren Monat neu.",
  "error.budgetStopBegun":
    "Ein Budget endet dort, wo einer seiner Monate beginnt, und dieser begann am {day}. Beende es ab einem Monat, der noch nicht begonnen hat.",
  "error.budgetEnds":
    "Ein Budget behält höchstens {count, plural, one {# Monat} other {# Monate}}, die früher enden.",
  "error.budgetNoPeriod":
    "Das Budget hat im {month} keinen Zeitraum, der enden könnte. Gib diesem Monat zuerst einen Betrag.",
  "error.repeatDebit":
    "Erinnerungen sind nur für Abo-Abbuchungen ohne verknüpfte Zahlung möglich.",
  "error.offBudget":
    "Eine Abbuchung, die von Budgets ausgenommen ist, kann nicht für eines zählen.",
  "error.paidBackBudget":
    "Eine Abbuchung, die jemand zurückzahlt, zählt für kein Budget.",
  "error.balanceTopUp":
    "Eine Aufladung erhöht das Guthaben und lässt sich nicht daraus bezahlen.",
  "error.balanceCard":
    "Eine Zahlung aus Guthaben hat keine Karte – die Aufladung wurde damit bezahlt.",
  "error.balancePayer":
    "Eine Zahlung aus Guthaben wird über die Aufladung zurückgezahlt, nicht einzeln.",
  "error.balanceBudget":
    "Eine Zahlung aus Guthaben zählt für kein Budget – die Aufladung zählt dafür.",
  "error.balanceLinkedLine":
    "Löse zuerst die Verknüpfung zur Auszugszeile, bevor du diese Zahlung als aus Guthaben bezahlt markierst.",
  "error.replaceNeeded":
    "Wähle das ersetzte Abo, um eine anteilige Rückerstattung zu erfassen.",
  "error.replaceKind":
    "Nur ein neues Abo kann einen früheren Zeitraum ersetzen.",
  "error.replaceAccount": "Die ersetzte Zahlung gehört zu einem anderen Konto.",
  "error.replacePaid": "Nur ein bezahlter Abo-Zeitraum lässt sich ersetzen.",
  "error.replaceOrder":
    "Der neue Tarif kann nicht vor Beginn des ersetzten Zeitraums starten.",
  "error.replaceEnded":
    "Der ersetzte Zeitraum ist vor Beginn des neuen Tarifs bereits abgelaufen.",
  "error.nothingToRequest": "Es gibt nichts mehr anzufragen.",
  "error.onlyPaid":
    "Nur bezahlte Abbuchungen, die zählen, können angefragt werden.",
  "error.nothingOwed":
    "Die gewählten Abbuchungen und Erstattungen lassen nichts offen.",
  "error.paysForNothing": "Dieses Geld bezahlt nichts, was noch offen ist.",
  "error.requestTotal": "Der Betrag der Anfrage muss größer als null sein.",
  "error.statementCurrency":
    "Der Kontoauszug ist in {statement}, das Konto in {account}. Wähle ein Konto in {statement}.",
  "error.accountAmount": "Das Konto ist in {currency}: Gib nur den Betrag ein.",
  "error.cardDrawsOn":
    "Diese Karte bucht von {name} in {currency} ab und wird daher in {currency} belastet.",
  "error.cardOtherAccount": "Diese Karte bucht von einem anderen Konto ab.",
  "error.cardAccountCurrency":
    "Diese Karte wird in {card} belastet, das Konto ist in {account}.",
  "error.cardChargedIn":
    "Diese Karte wird in {card} belastet: Erfasse, was in {card} abgebucht wurde, und gib den Preis in {price} als Nennwert an.",
  "error.twoAccounts":
    "Zwei Konten des Kontoauszugs können nicht in dasselbe Konto gehen.",
  "error.wholeLine":
    "Nur eine ganze gebuchte Zeile kann die Abbuchung einer Zahlung sein.",
  "error.linkHidden":
    "Dieser Link lässt sich nicht noch einmal zeigen. Erstelle einen neuen.",
  "error.noPassword": "Dieses Konto hat kein Passwort.",
  "error.channelLimit":
    "Du kannst höchstens {count, plural, one {# Kanal} other {# Kanäle}} haben. Entferne einen, um einen neuen hinzuzufügen.",
  "error.pushLimit":
    "Du kannst höchstens {count, plural, one {# Gerät} other {# Geräte}} für Push-Erinnerungen haben. Entferne eines, um ein neues hinzuzufügen.",
  "error.pictureDimensions": "Verwende ein Bild bis 1024 × 1024 Pixel.",
  "error.stillSaving":
    "Das wird noch gespeichert. Warte kurz und versuche es dann hier erneut.",
  "error.unclearSave":
    "Unklar, ob das gespeichert wurde. Lade die Seite neu und prüfe es, bevor du es noch einmal machst.",
  "error.nothingSavedReopen":
    "Nichts wurde gespeichert. Schließe das Formular und versuche es erneut.",
  "error.periodEndMismatch":
    "Der Zeitraum für {month} soll am {end} enden, beginnt aber am {start}, und der nächste beginnt am {next}. Verschiebe zuerst sein Ende oder den nächsten Beginn.",
  "error.leftover":
    "{amount} bleiben übrig, nachdem bezahlt ist, wofür das Geld reicht. Wähle mehr aus oder behalte den Rest als Rundung oder Geschenk.",
  "error.nothingLeft": "Es bleibt nichts übrig, das sich behalten ließe.",
  "error.notificationsOff":
    "Benachrichtigungen sind auf diesem Server ausgeschaltet.",
  "error.pushOff": "Push-Erinnerungen sind auf diesem Server ausgeschaltet.",
  "error.channelsOff":
    "Erinnerungskanäle sind auf diesem Server ausgeschaltet.",
  "error.iconsOff":
    "Das Abrufen von Symbolen ist auf diesem Server ausgeschaltet.",
  "error.fxSyncOff":
    "Das Herunterladen von Wechselkursen ist auf diesem Server ausgeschaltet.",
  "error.pushTaken":
    "Jemand anderes hat in diesem Browser Erinnerungen eingeschaltet.",
  "error.calendarExists":
    "Dieser Arbeitsbereich hat bereits einen Kalenderlink. Stelle ihn stattdessen neu aus.",
  "error.reenterCredentials":
    "Die gespeicherten Zugangsdaten lassen sich nicht lesen. Gib sie erneut ein.",
  "error.reenterAddress":
    "Die gespeicherte Adresse lässt sich nicht lesen. Gib sie erneut ein.",
  "error.reenterToken":
    "Gib das Zugriffstoken für den neuen Server erneut ein.",
  "error.hasDuplicates":
    "Andere Einträge sind mit dieser Zahlung als Duplikate verknüpft. Löse sie zuerst.",
  "error.linkPrimary":
    "Verknüpfe es mit dem Haupteintrag, nicht mit einem anderen Duplikat.",
  "error.networkRead":
    "Dues erreicht den Server nicht. Prüfe die Verbindung und versuche es erneut.",
  "error.serverRead":
    "Der Server konnte das nicht abschließen. Versuche es später erneut.",
  "error.statementTotals":
    "Nicht alle Umsätze dieses T-Bank-Kontoauszugs ließen sich lesen: Die Summen stimmen nicht. Exportiere stattdessen eine CSV-Datei auf der T-Bank-Website.",
  "error.sberBalances":
    "Nicht alle Umsätze dieses Sber-Kontoauszugs ließen sich lesen: Sie ergeben nicht die angegebenen Salden, daher wurde nichts importiert.",
  "error.sberOperation":
    "Der Umsatz vom {day} in diesem Sber-Kontoauszug (Zeile {line} seines Texts) ließ sich nicht lesen, daher wurde nichts importiert.",
  "error.sberOpening":
    "Der Betrag des Umsatzes vom {day} in diesem Sber-Kontoauszug (Zeile {line} seines Texts) lässt sich auf zwei Arten lesen, und der Anfangssaldo oder die Summen des Auszugs, die das klären würden, fehlen oder passen nicht. Es wurde nichts importiert.",
  "error.statementPdf":
    "Dues kann diesen PDF-Kontoauszug nicht lesen. Exportiere eine CSV- oder XLSX-Datei, wenn deine Bank das anbietet.",
  "error.statementFormat":
    "In diesem Kontoauszug wurden keine Spalten für Datum und Betrag gefunden.",
  "error.statementUnreadable":
    "Diese Datei lässt sich nicht lesen. Sie ist vielleicht beschädigt.",
  "error.crossOrigin":
    "Der Server hat das abgelehnt, weil die Seite nicht unter ihrer eingestellten Adresse (DUES_BASE_URL) geöffnet ist. Öffne Dues unter dieser Adresse.",
  "error.channelSecretSize": "Ein Signaturgeheimnis umfasst 24 bis 64 Bytes.",
  "error.channelSecretPrefix": "Ein Signaturgeheimnis beginnt mit whsec_.",
  "error.channelAddress":
    "Gib eine http- oder https-Adresse ohne Benutzernamen und Passwort ein.",
  "error.channelTopic": "Nur Buchstaben, Ziffern, - und _.",
  "error.channelTokenAscii":
    "Das Zugriffstoken darf nur lateinische Buchstaben, Ziffern und einfache Satzzeichen enthalten.",
  "error.channelChatId": "Der Chat ist eine Zahl oder ein @Name.",
  "error.channelBotToken":
    "Das sieht nicht wie ein Bot-Token von @BotFather aus. Kopiere es noch einmal.",
  "error.channelServerQuery": "Die Serveradresse darf keine Abfrage enthalten.",
  "error.channelWebhook":
    "Verwende die Webhook-Adresse (…/api/webhook/<id>) oder einen Nabu-Casa-Cloudhook.",
  "tour.invite.title": "Willkommen bei Dues",
  "tour.invite.body":
    "Ein kurzer Rundgang durch Dues, auf den Bildschirmen, die du wirklich nutzt. Du kannst jederzeit aufhören.",
  "tour.start": "Tour starten",
  "tour.skip": "Überspringen",
  "tour.prev": "Zurück",
  "tour.finish": "Tour beenden",
  "tour.finishShort": "Fertig",
  "tour.close": "Tour schließen",
  "tour.settings": "Produkttour",
  "tour.settingsHint":
    "Ein kurzer Rundgang durch die wichtigsten Bildschirme, mit deinen eigenen Daten.",
  "tour.again": "Tour anzeigen",
  "tour.go.overview": "Übersicht öffnen",
  "tour.go.spending": "Ausgaben öffnen",
  "tour.go.subscriptions": "Abos öffnen",
  "tour.go.service": "{name} öffnen",
  "tour.go.money": "Geld öffnen",
  "tour.go.next": "Weiter",
  "tour.month.title": "Was in diesem Monat zählt",
  "tour.month.body":
    "Hier zählen bezahlte Einträge, abzüglich Erstattungen, die nicht ins Guthaben eines Dienstes zurückgehen. Duplikate lassen wir weg. Was aus diesem Guthaben bezahlt wurde, steckt schon als Aufladung in der Summe.",
  "tour.spend.title": "Ausgaben – und was keine sind",
  "tour.spend.body":
    "Hier stehen Alltagsausgaben und Abo-Zahlungen beisammen. Umbuchungen zwischen deinen eigenen Konten erhöhen die Summe nicht.",
  "tour.subs.title": "Ein Abo, Monat für Monat",
  "tour.subs.body":
    "Die farbigen Abschnitte zeigen, welcher Tarif lief und wie viel Zeit du bezahlt hast. Eine Lücke steht für eine Unterbrechung in der Zahlung.",
  "tour.service.title": "Wann die nächste Abbuchung fällig ist",
  "tour.service.body":
    "Sieh dir das Datum neben dem Status an. Dues erwartet die nächste Abbuchung zum Ende des bezahlten Zeitraums.",
  "tour.service.noDueTitle": "Wie es um diesen Zugang steht",
  "tour.service.noDueBody":
    "Für diesen Zugang wird keine Abbuchung erwartet. Neben dem Status steht stattdessen seine Verlängerungsart.",
  "tour.owed.title": "Was noch zurückkommt",
  "tour.owed.body":
    "Unter „Noch nicht angefragt“ liegt, was du für jemanden bezahlt hast, solange keine Anfrage raus ist. Nach der Anfrage wandert der Betrag zu „Angefragt, nicht bezahlt“ und wartet auf die Rückzahlung.",
  "tour.first.title": "Alles beginnt mit einem Eintrag",
  "tour.first.body":
    "Läuft das Abo schon? Gib das Datum der letzten Zahlung ein. Daraus und aus dem Abrechnungsintervall berechnet Dues, bis wann es bezahlt ist.",
  "tour.first.viewerBody":
    "Es ist noch keine Abo-Zahlung erfasst, und du hast hier nur Leserechte. Sobald ein Bearbeiter eine erfasst, erscheint hier die Summe des Monats.",
  "api.tokens": "Zugriffstokens",
  "api.tokensHint":
    "Ein Token handelt im Namen der Person, die ihn erstellt hat, nur in „{workspace}“ und nur mit dem erteilten Zugriff.",
  "api.create": "Token erstellen",
  "api.none": "Noch keine Tokens",
  "api.noneHint":
    "Erstelle einen, um einen Agenten, ein Skript oder einen iPhone-Kurzbefehl zu verbinden.",
  "api.optionsFor": "Optionen für {name}",
  "api.createdTitle": "Token speichern",
  "api.secretHint":
    "Er wird nur einmal angezeigt. Speichere ihn, bevor du das Fenster schließt.",
  "api.editTitle": "Token bearbeiten",
  "api.regenerate": "Neu erzeugen",
  "api.regenerateTitle": "„{name}“ neu erzeugen?",
  "api.regenerateHint":
    "{prefix} funktioniert ab sofort nicht mehr. Alles, was ihn nutzt, braucht den neuen Token.",
  "api.regenerateHintOff":
    "Mit einem neuen Secret ist der Token wieder aktiv. Alles, was {prefix} genutzt hat, braucht den neuen Token.",
  "api.disable": "Deaktivieren",
  "api.enable": "Aktivieren",
  "api.disabled": "Deaktiviert",
  "api.disabledToast": "„{name}“ deaktiviert",
  "api.enabledToast": "„{name}“ aktiviert",
  "api.disableTitle": "„{name}“ deaktivieren?",
  "api.disableHint":
    "Der Token funktioniert dann nicht mehr, und nur {name} kann ihn wieder aktivieren.",
  "api.itsMaker": "die erstellende Person",
  "api.deleted": "„{name}“ gelöscht",
  "api.deleteTitle": "„{name}“ löschen?",
  "api.deleteHint":
    "Alles, was {prefix} nutzt, verliert sofort den Zugriff. Das lässt sich nicht rückgängig machen.",
  "api.orphaned":
    "„{name}“ wurde erstellt, nachdem du gegangen bist, und konnte nicht gelöscht werden. Lösche ihn unter API & Agenten in diesem Arbeitsbereich.",
  "api.lastUsed": "zuletzt verwendet {when}",
  "api.neverUsed": "noch nicht verwendet",
  "api.col.key": "Schlüssel",
  "api.col.lastUsed": "Zuletzt genutzt",
  "api.col.actions": "Aktionen",
  "api.unused": "Nie",
  "api.by": "von {name}",
  "api.expires": "läuft ab {date}",
  "api.expired": "abgelaufen {date}",
  "api.noExpiry": "läuft nie ab",
  "api.access": "Zugriff",
  "api.access.read": "Nur lesen",
  "api.access.agent": "Lesen und schreiben",
  "api.access.statements": "Kontoauszüge",
  "api.access.readHint": "Sieht das Kassenbuch, ändert nichts.",
  "api.access.agentHint":
    "Erfasst und ändert Einträge. Löscht nichts und verwaltet den Arbeitsbereich nicht.",
  "api.access.statementsHint":
    "Lädt nur Kontoauszüge hoch, fügt Umsätze hinzu und listet Konten auf.",
  "api.scope.read": "lesen",
  "api.scope.write": "schreiben",
  "api.scope.statements": "Kontoauszüge",
  "api.expiry": "Läuft ab",
  "api.expiry.30": "In 30 Tagen",
  "api.expiry.90": "In 90 Tagen",
  "api.expiry.365": "In einem Jahr",
  "api.expiry.never": "Nie",
  "api.expiryNeverHint":
    "Ein Token ohne Ablaufdatum funktioniert, bis er gelöscht wird. Wähle wenn möglich ein Datum.",
  "api.createTitle": "Neuer Zugriffstoken",
  "api.createHint":
    "Der Token wird nur einmal angezeigt, direkt nach dem Erstellen.",
  "api.name": "Name",
  "api.namePlaceholder": "z. B. Claude Code auf meinem Laptop",
  "api.createSubmit": "Token erstellen",
  "api.copy": "Kopieren",
  "api.copyToken": "Token kopieren",
  "api.done": "Fertig",
  "api.connect": "Verbinden",
  "api.client": "Wo verbinden",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Andere MCP-Clients",
  "api.client.script": "Skripte",
  "api.client.iphone": "iPhone",
  "api.guide.token": "Erstelle einen Token mit Zugriff „{access}“.",
  "api.guide.tokenAsk":
    "Nur Personen mit Inhaber- oder Bearbeitungsrechten in diesem Arbeitsbereich können Tokens erstellen und Agenten verbinden.",
  "api.createFor": "Token für {client}",
  "api.guide.claude.add": "Füge Dues im Terminal hinzu:",
  "api.guide.claude.check":
    "Führe in Claude Code /mcp aus, wähle „dues“ und melde dich im geöffneten Browser bei Dues an:",
  "api.guide.cursor.add": "Füge Dues zu ~/.cursor/mcp.json hinzu:",
  "api.guide.cursor.check":
    "Klicke unter Settings → MCP neben „dues“ auf Connect und melde dich bei Dues an.",
  "api.guide.codex.add": "Füge Dues im Terminal hinzu:",
  "api.guide.mcp.url":
    "Füge einen entfernten MCP-Server (Streamable HTTP) hinzu unter:",
  "api.guide.mcp.header": "Andere senden einen Token in einem Header:",
  "api.guide.mcp.oauth":
    "Clients mit OAuth-Unterstützung öffnen Dues zur Anmeldung im Browser.",
  "api.guide.script.try": "Lege den Token in DUES_TOKEN ab und probiere:",
  "api.guide.script.docs":
    "Jeder Aufruf, den ein Token machen kann, ist in der OpenAPI-Datei unten beschrieben.",
  "api.guide.iphone.url": "URL:",
  "api.reference": "Referenz",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Jede Operation, die ein Token aufrufen kann, mit Ein- und Ausgabe.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint":
    "Eine kurze Anleitung für Agenten: wie man sich verbindet, und die Regeln.",
  "api.copyUrl": "Adresse kopieren",
  "api.copySnippet": "Kopieren",
  "api.client.chat": "claude.ai und ChatGPT",
  "api.guide.claude.token":
    "Auf einem Rechner ohne Browser legst du einen Token in DUES_TOKEN ab und fügst Dues so hinzu:",
  "api.guide.codex.login": "Melde dich im geöffneten Browser bei Dues an:",
  "api.guide.codex.token":
    "Auf einem Rechner ohne Browser legst du einen Token in DUES_TOKEN ab und fügst Dues so hinzu:",
  "api.guide.cursor.token":
    "Für einen Token legst du ihn in DUES_TOKEN ab und ergänzt neben „url“:",
  "api.guide.chat.public":
    "claude.ai und ChatGPT verbinden sich von ihren eigenen Servern, deshalb muss Dues unter einer öffentlichen HTTPS-Adresse erreichbar sein.",
  "api.guide.chat.notPublic":
    "claude.ai und ChatGPT verbinden sich von ihren eigenen Servern und erreichen {origin} nicht. Dafür braucht Dues eine öffentliche HTTPS-Adresse.",
  "api.guide.chat.add":
    "Füge einen eigenen Connector mit dieser URL hinzu: in claude.ai unter Settings → Connectors, in ChatGPT unter Settings → Apps mit aktiviertem Entwicklermodus.",
  "api.guide.chat.signIn":
    "Melde dich bei Dues an, wenn du gefragt wirst, und wähle den Arbeitsbereich, den es nutzen darf.",
  "api.apps": "Verbundene Apps",
  "api.appsHint":
    "Apps, die bei {workspace} angemeldet sind. Jede handelt als die Person, die sie verbunden hat.",
  "api.appsNone": "Keine Apps verbunden",
  "api.appsNoneHint":
    "Füge Dues über seine Adresse zu einem MCP-Client hinzu und melde dich an.",
  "api.appUnnamed": "App ohne Namen",
  "api.appBy": "verbunden von {name}",
  "api.appByYou": "von dir verbunden",
  "api.appRevoke": "Trennen",
  "api.appRevokeFor": "{name} trennen",
  "api.appRevokeTitle": "„{name}“ trennen?",
  "api.appRevokeHint":
    "Sie verliert sofort den Zugriff auf diesen Arbeitsbereich. Um sie wieder zu nutzen, verbinde sie erneut aus der App.",
  "api.appRevoked": "„{name}“ getrennt",
  "oauth.title": "App verbinden",
  "oauth.subtitle":
    "Sie handelt in einem Arbeitsbereich als du, mit dem Zugriff, den du wählst.",
  "oauth.unnamed": "App ohne Namen",
  "oauth.unverified": "Name nicht geprüft",
  "oauth.publishedAt": "Veröffentlicht unter {host}",
  "oauth.returnsTo": "Zurück zu",
  "oauth.workspace": "Arbeitsbereich",
  "oauth.viewerOnly":
    "Du kannst diesen Arbeitsbereich nur ansehen, daher kann die App ihn nur lesen.",
  "oauth.noWorkspace": "Du hast noch keinen Arbeitsbereich zum Verbinden.",
  "oauth.noAccess":
    "Deine Rolle erlaubt in keinem deiner Arbeitsbereiche, was diese App anfragt.",
  "oauth.noScopes":
    "Dues kann den Zugriff, den diese App anfragt, nicht anbieten. Brich ab, prüfe die Einstellungen der App und verbinde sie erneut.",
  "oauth.deny": "Abbrechen",
  "oauth.allow": "Erlauben",
  "oauth.signedInAs":
    "Angemeldet als {name}. Du kannst die App jederzeit unter Einstellungen → API & Agenten trennen.",
  "oauth.returning":
    "Du wirst zu {host} zurückgeleitet. Wenn nichts passiert, kehre selbst zur App zurück.",
  "oauth.denied":
    "Die App wurde nicht verbunden. Du kannst diesen Tab schließen.",
  "oauth.error.title": "App kann nicht verbunden werden",
  "oauth.error.invalid":
    "Die App hat eine Anfrage gesendet, die Dues nicht annehmen kann. Starte das Verbinden erneut aus der App und prüfe, dass die Adresse auf /mcp endet.",
  "oauth.error.expired":
    "Diese Anfrage ist abgelaufen. Starte das Verbinden erneut aus der App.",
  "oauth.error.switched":
    "Seit diese Seite geöffnet wurde, hat sich in diesem Browser jemand anderes bei Dues angemeldet, daher wurde nichts erlaubt. Starte das Verbinden erneut aus der App.",
  "oauth.error.unavailable":
    "Dues hat nicht geantwortet. Prüfe deine Verbindung und starte erneut aus der App.",
  "oauth.error.failed":
    "Die App konnte nicht verbunden werden. Versuche es noch einmal oder starte erneut aus der App.",
  "oauth.openDues": "Dues öffnen",
  "settings.section.api": "API & Agenten",
  "settings.section.apiHint":
    "Lass Claude, Codex, Cursor oder ein Skript diesen Arbeitsbereich lesen und befüllen.",
  "agents.statementsMoved":
    "Tokens zum Hochladen von Kontoauszügen per Telefon oder Skript findest du unter",
  "settings.section.notifications": "Mitteilungen",
  "settings.section.notificationsHint":
    "Verlängerungserinnerungen auf Telefon und Computer.",
  "notify.unavailable":
    "Mitteilungen sind auf diesem Server deaktiviert. Die Administration kann sie aktivieren (DUES_PUSH).",
  "notify.thisDevice": "Dieses Gerät",
  "notify.onTitle": "Erinnerungen sind an",
  "notify.onHint": "Dieses Gerät erhält deine Verlängerungserinnerungen.",
  "notify.offTitle": "Erinnerungen sind aus",
  "notify.offHint":
    "Schalte sie ein, um vor Verlängerungen Bescheid zu bekommen.",
  "notify.turnOn": "Einschalten",
  "notify.turnOff": "Ausschalten",
  "notify.turnedOn": "Erinnerungen für dieses Gerät sind an",
  "notify.turnedOff": "Erinnerungen für dieses Gerät sind aus",
  "notify.enableFailed":
    "Erinnerungen ließen sich in diesem Browser nicht einschalten. Versuche es erneut.",
  "notify.test": "Test senden",
  "notify.testShort": "Test",
  "notify.testSent": "Test gesendet. Er sollte in wenigen Sekunden ankommen.",
  "notify.testFailed": "Der Push-Dienst hat den Test nicht angenommen",
  "notify.testGone":
    "Dieses Gerät nimmt keine Mitteilungen mehr an. Schalte sie dort erneut ein.",
  "notify.insecure":
    "Mitteilungen brauchen eine sichere Verbindung. Öffne Dues über die https://-Adresse.",
  "notify.unsupported":
    "Dieser Browser kann keine Mitteilungen empfangen. Chrome, Edge, Firefox und Safari können es.",
  "notify.denied":
    "Mitteilungen sind für Dues blockiert. Erlaube sie in den Browsereinstellungen für diese Website und lade dann neu.",
  "notify.deniedIos":
    "Mitteilungen sind für Dues blockiert. Erlaube sie unter Einstellungen → Mitteilungen → Dues.",
  "notify.install.title": "Dues zum Home-Bildschirm hinzufügen",
  "notify.install.hint":
    "Auf iPhone und iPad kommen Erinnerungen in der Dues-App auf dem Home-Bildschirm an.",
  "notify.install.share": "Tippe in Safari auf Teilen",
  "notify.install.add": "Wähle Zum Home-Bildschirm",
  "notify.install.open":
    "Öffne Dues vom Home-Bildschirm und schalte Erinnerungen ein",
  "notify.reminders": "Erinnerungen",
  "notify.remindersHint":
    "Eine Zusammenfassung pro Tag, nur wenn etwas fällig ist. Nichts wird doppelt gemeldet.",
  "notify.ahead": "Vorab erinnern",
  "notify.aheadHint": "Vor jeder Verlängerung.",
  "notify.ahead.none": "Nicht",
  "notify.ahead.days": "{count, plural, one {# Tag} other {# Tage}}",
  "notify.onTheDay": "Am Tag selbst",
  "notify.onTheDayHint": "Wenn heute eine Verlängerung fällig ist.",
  "notify.overdue": "Überfällige Verlängerungen",
  "notify.overdueHint":
    "Einmal, wenn ein Zeitraum geendet hat und noch keine Verlängerung erfasst ist.",
  "notify.time": "Uhrzeit",
  "notify.timeHint":
    "Wann die Zusammenfassung kommt. „Wie Gerät“ nutzt die Zeitzone des Telefons oder Computers mit Erinnerungen, auf dem du Dues zuletzt geöffnet hast.",
  "notify.details": "Namen und Beträge",
  "notify.detailsHint":
    "Auf dem Sperrbildschirm angezeigt. Aus: „Dues · 2 Verlängerungen bald“.",
  "notify.workspaces": "Arbeitsbereiche",
  "notify.workspacesHint": "Über welche Arbeitsbereiche du informiert wirst.",
  "notify.devices": "Geräte",
  "notify.devicesHint":
    "Wohin deine Erinnerungen gehen. Abmelden auf einem Gerät stoppt sie dort.",
  "notify.remove": "Entfernen",
  "notify.deviceRemoved": "Gerät entfernt",
  "notify.addedOn": "Hinzugefügt {date}",
  "notify.lastDelivered": "zuletzt zugestellt {when}",
  "notify.failing":
    "{count, plural, =1 {Letzte Zustellung fehlgeschlagen} one {# Zustellung fehlgeschlagen} other {# Zustellungen fehlgeschlagen}}",
  "notify.pushOff":
    "Push-Mitteilungen sind auf diesem Server deaktiviert. Die Kanäle unten funktionieren weiterhin.",
  "channels.title": "Kanäle",
  "channels.hint":
    "Dieselbe tägliche Zusammenfassung in ntfy, Telegram, Home Assistant oder über einen beliebigen Webhook. Funktioniert ohne HTTPS und in jedem Browser.",
  "channels.add": "Kanal hinzufügen",
  "channels.addTitle": "Kanal hinzufügen",
  "channels.addHint":
    "Dues schickt deine tägliche Zusammenfassung hierher, zu der unter Erinnerungen eingestellten Uhrzeit. Sonst nichts.",
  "channels.editTitle": "{name} bearbeiten",
  "channels.addSubmit": "Hinzufügen und Test senden",
  "channels.saveTurnOn": "Speichern und einschalten",
  "channels.kind": "Wohin",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint":
    "Die ntfy-App, auf ntfy.sh oder deinem eigenen Server",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Eine Nachricht von deinem eigenen Bot",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint": "Eine Automatisierung zu Hause auslösen",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "Signiertes JSON für n8n, Zapier oder eigenen Code",
  "channels.name": "Name",
  "channels.savedSecret": "Gespeichert. Leer lassen, um es zu behalten.",
  "channels.privacyDetails":
    "{count, plural, one {Erinnerungen aus # Arbeitsbereich} other {Erinnerungen aus # Arbeitsbereichen}} gehen mit Dienstnamen und Beträgen an {service}. Schalte „Namen und Beträge“ unter Erinnerungen aus, um nur eine Anzahl zu senden.",
  "channels.privacyQuiet":
    "An {service} geht nur, wie viele Verlängerungen fällig sind: „Namen und Beträge“ ist aus.",
  "channels.test": "Test",
  "channels.sendTest": "Test senden",
  "channels.testSent": "Test gesendet",
  "channels.testFailed": "Der Test ist nicht durchgegangen",
  "channels.addedTested": "Kanal hinzugefügt. Ein Test ist unterwegs.",
  "channels.addedFailed":
    "Kanal hinzugefügt, aber der Test ist nicht durchgegangen",
  "channels.toggle": "Erinnerungen an {name} senden",
  "channels.optionsFor": "Optionen für {name}",
  "channels.edit": "Bearbeiten",
  "channels.remove": "Entfernen",
  "channels.removeTitle": "{name} entfernen?",
  "channels.removeHint":
    "Erinnerungen gehen nicht mehr dorthin. Die zugehörigen Tokens werden gelöscht.",
  "channels.removed": "{name} entfernt",
  "channels.rotate": "Neues Signaturgeheimnis",
  "channels.rotateTitle": "Neues Signaturgeheimnis erstellen?",
  "channels.rotateHint":
    "Das alte funktioniert sofort nicht mehr: Hinterlege das neue beim Empfänger.",
  "channels.secretTitle": "Signaturgeheimnis",
  "channels.secretHint":
    "Es wird nur einmal angezeigt. Der Empfänger prüft damit den Header webhook-signature (Standard Webhooks).",
  "channels.copySecret": "Signaturgeheimnis kopieren",
  "channels.reenter":
    "Der Server kann die für diesen Kanal gespeicherten Daten nicht mehr lesen. Gib Adresse, Token oder Topic erneut ein.",
  "channels.changedElsewhere":
    "Dieser Kanal wurde inzwischen geändert. Öffne ihn erneut, um ihn zu bearbeiten.",
  "channels.attention": "Prüfen",
  "channels.off": "Aus",
  "channels.lastSent": "Zuletzt gesendet {when}",
  "channels.neverSent": "Noch nichts gesendet",
  "channels.paused.failing":
    "Nach wiederholten Fehlern pausiert. Korrigiere die Einstellungen und schalte ihn dann ein.",
  "channels.paused.reset":
    "Zur Sicherheit des Kontos pausiert. Schalte ihn nur ein, wenn du dieses Ziel kennst und ihm vertraust.",
  "channels.paused.secrets":
    "Sein Token kann auf dem Server nicht mehr gelesen werden. Schalte ihn ein, um ihn neu einzugeben.",
  "channels.error.unauthorized": "Token oder Passwort wurde abgelehnt",
  "channels.error.forbidden": "Posten dort nicht erlaubt",
  "channels.error.not_found": "Nicht gefunden: Prüfe Adresse, Topic oder Chat",
  "channels.error.rejected":
    "Der Dienst hat die Nachricht abgelehnt ({status})",
  "channels.error.rate_limited":
    "Zu viele Nachrichten: wird später erneut versucht",
  "channels.error.server_error": "Der Dienst hatte ein Problem ({status})",
  "channels.error.network": "Verbindung fehlgeschlagen",
  "channels.error.timeout": "Keine Antwort rechtzeitig",
  "channels.error.private_address":
    "In einem privaten Netzwerk: Die Server-Administration kann es mit DUES_CHANNEL_PRIVATE_NETWORKS erlauben",
  "channels.error.insecure": "Verwende https für eine Adresse im Internet",
  "channels.error.redirect":
    "Die Adresse leitet weiter: Verwende die endgültige Adresse",
  "channels.error.secrets_unreadable":
    "Der gespeicherte Token kann nicht gelesen werden",
  "channels.error.conflict": "Der Bot wird anderweitig verwendet",
  "channels.ntfy.server": "Server",
  "channels.ntfy.serverHint": "ntfy.sh oder die Adresse deines eigenen ntfy.",
  "channels.ntfy.topic": "Topic",
  "channels.ntfy.topicHint": "Abonniere dieses Topic in der ntfy-App.",
  "channels.ntfy.topicPublicHint":
    "Auf ntfy.sh kann jeder, der ein Topic kennt, es lesen: Behalte diesen langen zufälligen Namen. Abonniere es in der ntfy-App.",
  "channels.ntfy.generate": "Neuer Name",
  "channels.ntfy.token": "Zugriffstoken",
  "channels.ntfy.tokenHint":
    "Nur für einen Server oder ein Topic, das ihn verlangt: tk_… aus deinem ntfy-Konto oder user:password.",
  "channels.ntfy.removeToken": "Entfernen",
  "channels.ntfy.priority": "Priorität",
  "channels.ntfy.priority.1": "Minimal",
  "channels.ntfy.priority.2": "Niedrig",
  "channels.ntfy.priority.3": "Standard",
  "channels.ntfy.priority.4": "Hoch",
  "channels.ntfy.priority.5": "Maximal",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Bot-Token",
  "channels.telegram.tokenHint":
    "Erstelle einen Bot mit @BotFather und füge den Token ein, den du bekommst. Er bleibt auf dem Server.",
  "channels.telegram.chat": "Chat",
  "channels.telegram.chatHint":
    "Sende /start an deinen Bot (oder füge ihn zu einer Gruppe hinzu) und tippe dann auf Suchen.",
  "channels.telegram.find": "Suchen",
  "channels.telegram.pick":
    "Chats, die kürzlich an @{bot} geschrieben haben. Wähle einen.",
  "channels.telegram.none":
    "@{bot} hat seit gestern keine Nachrichten. Sende ihm /start und tippe dann erneut auf Suchen.",
  "channels.telegram.lookupFailed": "Telegram konnte nicht abgefragt werden",
  "channels.telegram.webhookSet":
    "Für diesen Bot ist ein Webhook eingerichtet, daher gehen seine Nachrichten woandershin. Verwende für Dues einen eigenen Bot.",
  "channels.telegram.type.private": "Privat",
  "channels.telegram.type.group": "Gruppe",
  "channels.telegram.type.supergroup": "Gruppe",
  "channels.telegram.type.channel": "Kanal",
  "channels.telegram.thread": "Themen-ID",
  "channels.telegram.threadHint":
    "Optional, für ein Thema in einer Forumgruppe.",
  "channels.ha.url": "Webhook-Adresse",
  "channels.ha.urlHint":
    "Aus einer Automatisierung mit Webhook-Auslöser: …/api/webhook/<id>. Home Assistant antwortet auch bei einer unbekannten ID mit OK, prüfe daher nach dem Test, ob die Automatisierung lief. Wenn Dues nicht in deinem Heimnetz ist, verwende einen Nabu-Casa-Cloudhook oder schalte „Nur aus dem lokalen Netzwerk erreichbar“ aus.",
  "channels.ha.example": "Beispiel-Automatisierung",
  "channels.webhook.url": "Adresse",
  "channels.webhook.urlHint":
    "Dues sendet einen POST mit JSON. Adressen im Internet müssen https verwenden.",
  "channels.webhook.secret": "Signaturgeheimnis",
  "channels.webhook.secretHint":
    "Leer lassen, damit eines erstellt wird. Oder füge dein eigenes whsec_…-Geheimnis ein.",
  "channels.webhook.example": "Was Dues sendet",
  "calendar.title": "Kalender",
  "calendar.hint":
    "Verlängerungen in Apple Kalender, Google Kalender, Outlook oder jeder App, die eine Kalenderadresse abonnieren kann.",
  "calendar.unavailable": "Kalenderabos sind hier nicht verfügbar.",
  "calendar.off": "Kein Kalenderlink",
  "calendar.issued": "Link erstellt {date}",
  "calendar.notFetched": "noch nicht abgerufen",
  "calendar.fetched": "zuletzt abgerufen von {client} {when}",
  "calendar.client.apple": "Apple Kalender",
  "calendar.client.google": "Google Kalender",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Eine Kalender-App",
  "calendar.create": "Link erstellen",
  "calendar.created": "Kalenderlink erstellt",
  "calendar.options": "Optionen für den Kalenderlink",
  "calendar.reissue": "Link neu ausstellen",
  "calendar.reissueTitle": "Kalenderlink neu ausstellen?",
  "calendar.reissueText":
    "Der aktuelle Link funktioniert sofort nicht mehr, in jeder Kalender-App, die ihn nutzt. Abonniere erneut mit dem neuen.",
  "calendar.reissued": "Neuer Kalenderlink erstellt",
  "calendar.turnOff": "Ausschalten",
  "calendar.turnOffTitle": "Kalenderlink ausschalten?",
  "calendar.turnOffText":
    "Kalender-Apps erhalten keine Aktualisierungen mehr, behalten aber die letzte Kopie: Entferne den Kalender auch dort.",
  "calendar.turnedOff": "Kalenderlink ausgeschaltet",
  "calendar.amounts": "Beträge",
  "calendar.amountsHint": "In Termintiteln und Notizen.",
  "calendar.language": "Sprache",
  "calendar.savedLater":
    "Gespeichert. Kalender-Apps übernehmen es bei der nächsten Aktualisierung.",
  "calendar.apple": "Apple Kalender",
  "calendar.google": "Google Kalender",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (Arbeit oder Schule)",
  "calendar.copy": "Link kopieren",
  "calendar.googleCopied": "Link kopiert",
  "calendar.copyFailed":
    "Der Link konnte nicht kopiert werden. Kopiere ihn manuell und füge ihn dann in Google Kalender ein.",
  "calendar.googlePaste":
    "Füge ihn in Google Kalender unter „URL des Kalenders“ ein und wähle Kalender hinzufügen.",
  "calendar.shownOnce":
    "Nur einmal angezeigt. Bewahre ihn in deinem Passwortmanager auf, wenn du ihn in weitere Apps einfügen willst: Neu ausstellen ersetzt ihn überall.",
  "calendar.done": "Fertig",
  "calendar.local":
    "Google, Outlook, Fastmail und iCloud rufen Kalender von ihren eigenen Servern ab und erreichen {host} nicht. Apple Kalender auf einem Mac (Auf meinem Mac) oder ein iPhone in diesem Netzwerk schon.",
  "calendar.insecure":
    "{host} nutzt kein https: Der Link wird unverschlüsselt übertragen, und Google und Outlook lehnen ihn womöglich ab.",
  "calendar.howTitle": "Gut zu wissen",
  "calendar.how.overview":
    "Eine Übersicht, kein Wecker: Erinnerungen kommen von dieser Seite. Jedes Abo zeigt seine nächste Verlängerung; erfasste bleiben einen Monat lang an ihrem Tag stehen.",
  "calendar.how.refresh":
    "Apple Kalender prüft alle paar Stunden. Google Kalender und Outlook brauchen bis zu einem Tag oder länger, daher erscheinen Änderungen dort spät.",
  "calendar.how.public":
    "Google, Outlook, Fastmail und Apple Kalender in iCloud rufen den Link von ihren Servern ab: Dues muss aus dem Internet erreichbar sein. Auf meinem Mac und ein iPhone funktionieren auch im Heimnetz.",
  "calendar.how.privacy":
    "Der Link ist ein Passwort für diesen Kalender. Die Kalender-App und ihr Anbieter sehen, was in den Terminen steht: Namen und, wenn eingeschaltet, Beträge.",
  "install.title": "App installieren",
  "install.hint":
    "Dues öffnet sich in einem eigenen Fenster, mit Verlängerungserinnerungen.",
  "install.action": "Installieren",
  "install.done": "Dues ist installiert",
  "install.ios": "Tippe in Safari auf Teilen und dann auf Zum Home-Bildschirm.",
  "install.macSafari": "Wähle in Safari Ablage → Zum Dock hinzufügen.",
  "install.menu":
    "Nutze das Menü deines Browsers: App installieren oder Zum Startbildschirm hinzufügen.",
  "settings.section.security": "Konto",
  "settings.section.securityHint":
    "Dein Profil, wie und wo du angemeldet bist.",
  "settings.mode": "Modus",
  "settings.modeHint": "System folgt deinem Gerät.",
  "settings.effects": "Effekte",
  "settings.effectsHint":
    "Animierte Seide und das schwebende Zeichen in der Übersicht. Aus spart Akku.",
  "theme.forDark": "Dunkles Design",
  "theme.forLight": "Helles Design",
  "theme.create": "Design erstellen",
  "theme.edit": "Design bearbeiten",
  "theme.import": "Design importieren",
  "theme.export": "Exportieren",
  "theme.duplicate": "Duplizieren",
  "theme.preview": "Vorschau",
  "theme.contrastFailed": "Zu wenig Kontrast",
  "theme.contrastOk": "Kontrastprüfung bestanden",
  "theme.invalidFile": "Das ist keine gültige Dues-Designdatei",
  "theme.tooLarge": "Designdateien sind auf 16 KB begrenzt",
  "theme.group.surfaces": "Flächen",
  "theme.group.text": "Text",
  "theme.group.accent": "Akzent",
  "theme.group.status": "Status",
  "theme.group.charts": "Diagramme",
  "theme.role.background": "Hintergrund",
  "theme.role.surface": "Fläche",
  "theme.role.raised": "Erhöht",
  "theme.role.popover": "Menüs",
  "theme.role.border": "Linien",
  "theme.role.controlBorder": "Rahmen von Bedienelementen",
  "theme.role.text": "Text",
  "theme.role.secondaryText": "Sekundärtext",
  "theme.role.mutedText": "Gedämpfter Text",
  "theme.role.primary": "Schaltflächen",
  "theme.role.onPrimary": "Auf Schaltflächen",
  "theme.role.accent": "Akzent",
  "theme.role.onAccent": "Auf Akzent",
  "theme.role.focus": "Fokusring",
  "theme.role.positive": "Positiv",
  "theme.role.negative": "Negativ",
  "theme.role.warning": "Warnung",
  "theme.role.chart1": "Diagramm 1",
  "theme.role.chart2": "Diagramm 2",
  "theme.role.chart3": "Diagramm 3",
  "theme.role.chart4": "Diagramm 4",
  "theme.role.chart5": "Diagramm 5",
  "catalog.search": "Mit einem beliebten Dienst beginnen …",
  "catalog.none": "Nicht im Katalog: Fülle die Felder unten aus.",
  "catalog.group": "Beliebte Dienste",
  "nav.money": "Geld",
  "money.title": "Geld",
  "money.subtitle":
    "Karten, mit denen du zahlst, und Abbuchungen, die dir jemand zurückzahlt.",
  "money.tab.reimbursements": "Rückzahlungen",
  "money.tab.methods": "Karten & Konten",
  "money.emptyTitle": "Abbuchungen verfolgen, die dir jemand zurückzahlt",
  "money.emptyBody":
    "Füge einen Zahler hinzu (Eltern, Arbeitgeber, Partner) und markiere Abos oder einzelne Zahlungen als von ihm zurückgezahlt. Dues sammelt, was anzufragen ist, und verfolgt, was zurückkam.",
  "money.addParty": "Zahler hinzufügen",
  "money.partyHint": "Anfragen in {currency}",
  "money.owed": "Angefragt, nicht bezahlt",
  "money.gotPayback": "Rückzahlung erhalten",
  "money.paybackApplied":
    "{amount} auf {count, plural, one {# Anfrage} other {# Anfragen}} angerechnet",
  "money.amountReceived": "Erhalten",
  "money.coversTitle": "Wofür es bezahlt",
  "money.chosen": "Ausgewählt",
  "money.chooseAll": "Alle auswählen",
  "money.openRequests": "Offene Anfragen",
  "money.paysAll": "vollständig bezahlt",
  "money.paysPart": "{amount} davon",
  "money.notReached": "nicht erreicht",
  "money.newRequest": "neue Anfrage, bezahlt",
  "money.newRequestPart": "neue Anfrage, teilweise bezahlt",
  "money.notReachedHint":
    "Abbuchungen, die das Geld nicht erreicht, bleiben unter „Noch nicht angefragt“.",
  "money.withRefunds": "mit Rückerstattungen: {count}",
  "money.noRate": "kein Kurs",
  "money.chooseWhat": "Wähle, wofür dieses Geld bezahlt.",
  "money.keepLeftover": "{amount} behalten – Rundung oder Geschenk",
  "money.keepLeftoverHint":
    "Es ist mehr, als du ausgewählt hast. Wähle oben mehr aus, wenn es noch etwas anderes bezahlt.",
  "money.staysOwed": "Noch offen:",
  "money.alreadyPaid": "Bereits zurückgezahlt",
  "money.partOf": "{amount} insgesamt",
  "money.keptShort": "{amount} behalten",
  "money.undoPayback": "Diese Rückzahlung rückgängig machen",
  "money.undoPaybackBody":
    "{amount}, erhalten am {date}, zählt nicht mehr für:",
  "money.undoRemovesRequest":
    "Wenn die dabei erstellte Anfrage vom {date} bis dahin nicht geteilt ist und kein anderes Geld dafür kam, wird auch sie entfernt, und ihre Abbuchungen kehren zu „Noch nicht angefragt“ zurück.",
  "money.choiceChanged":
    "Etwas Ausgewähltes wurde inzwischen bezahlt oder angefragt ({count}).",
  "money.dropGone": "Weglassen",
  "money.undoKeepsShared":
    "Die dabei erstellte Anfrage vom {date} bleibt, weil ein Link sie dem Zahler zeigt; sie ist dann wieder offen.",
  "money.undo": "Rückgängig",
  "money.undoKept":
    "Einschließlich {amount}, die du als Rundung oder Geschenk behalten hast.",
  "money.paybackUndone": "Rückzahlung rückgängig gemacht",
  "money.paybackUndoneKept":
    "Rückzahlung rückgängig gemacht; die dabei erstellte Anfrage bleibt, da sie geteilt ist oder anderweitig bezahlt wurde",
  "money.comingRenewals":
    "{count, plural, one {# Verlängerung steht an} other {# Verlängerungen stehen an}}, die nächste am {date}:",
  "money.toRequest": "Noch nicht angefragt",
  "money.requestCount": "{count} anfragen",
  "money.nothingToRequest": "Nichts Neues anzufragen.",
  "money.requests": "Anfragen",
  "money.requestOf": "Anfrage vom {date}",
  "money.items": "{count, plural, one {# Abbuchung} other {# Abbuchungen}}",
  "money.settled": "Zurückgezahlt",
  "money.outstanding": "Offen",
  "money.receivedOn": "Erhalten am {date}",
  "money.markReceived": "Als erhalten markieren",
  "money.received": "Erhalten am",
  "money.copied": "Kopiert",
  "money.shareTotal": "Summe",
  "money.requested": "Anfrage erstellt",
  "money.notePlaceholder": "Überweisung, bar …",
  "money.partyDialogHint": "Wer dir einen Teil deiner Abbuchungen zurückzahlt.",
  "money.partyNamePlaceholder": "Eltern",
  "money.methodPlaceholder": "Karte oder Konto",
  "money.createMethod": "„{name}“ hinzufügen",
  "money.noMethod": "Nicht festgelegt",
  "money.partyPlaceholder": "Niemand",
  "money.createParty": "Zahler „{name}“ hinzufügen",
  "money.archivedParties": "Archiviert",
  "money.partyArchived":
    "Der Zahler „{name}“ ist archiviert. Wähle ihn unter „Archiviert“ aus.",
  "money.nameArchived": "Ein archivierter Zahler heißt bereits „{name}“.",
  "money.nameArchivedRename":
    "Ein archivierter Zahler heißt bereits „{name}“. Wähle einen anderen Namen.",
  "money.archivedPayers": "Archivierte Zahler · {count}",
  "money.restorePayer": "{name} wiederherstellen",
  "money.partyArchivedDone": "Zahler „{name}“ archiviert",
  "money.partyRestored": "Zahler „{name}“ wiederhergestellt",
  "money.partyArchivedBadge": "Archiviert",
  "money.methodArchivedBadge": "Archiviert",
  "money.methodArchived":
    "Diese Karte oder dieses Konto ist archiviert und wird für neue Abbuchungen nicht angeboten.",
  "money.noParty": "Niemand",
  "money.paidWith": "Bezahlt mit",
  "money.reimbursedBy": "Zurückgezahlt von",
  "money.defaultMethod": "Standardkarte",
  "money.accountPartyHint":
    "Neue Abbuchungen dieses Zugangs werden zum Anfragen markiert.",
  "money.setMethod": "Karte",
  "money.addMethod": "Karte oder Konto hinzufügen",
  "money.kindLabel": "Typ",
  "money.institution": "Bank",
  "money.last4": "Letzte 4",
  "money.kind.card": "Karte",
  "money.kind.bank": "Bankkonto",
  "money.kind.cash": "Bargeld",
  "money.kind.wallet": "Wallet",
  "money.kind.crypto": "Krypto",
  "money.kind.other": "Sonstiges",
  "money.payments": "{count, plural, one {# Zahlung} other {# Zahlungen}}",
  "money.allTimeShort": "gesamt",
  "money.unknownMethod": "Keine Karte festgelegt",
  "money.unknownMethodHint":
    "{count, plural, one {# Zahlung} other {# Zahlungen}} ohne Karte",
  "money.owesYou": "Offen bei {name}",
  "money.requestedShort": "angefragt",
  "money.toRequestShort": "anzufragen",
  "settings.title": "Einstellungen",
  "settings.general": "Allgemein",
  "settings.reportingCurrency": "Berichtswährung",
  "settings.reportingCurrencyHint":
    "Summen und Diagramme rechnen jede Zahlung zum Kurs ihres Tages um.",
  "settings.timeZone": "Zeitzone",
  "settings.timeZoneHint":
    "Legt fest, was „heute“ für Verlängerungen bedeutet.",
  "settings.appearance": "Darstellung",
  "settings.rates": "Wechselkurse",
  "settings.ratesHint":
    "Bank von Russland für RUB, Europäische Zentralbank für andere Paare. Alle 6 Stunden aktualisiert.",
  "settings.ratesSync": "Jetzt aktualisieren",
  "settings.ratesSynced": "Kurse aktualisiert ({count} neu)",
  "settings.data": "Daten",
  "settings.exportHint":
    "Ein vollständiges JSON-Backup, das du in jede Dues-Instanz importieren kannst.",
  "settings.importHint":
    "Importiere ein Dues-Backup. Vorhandene Einträge bleiben erhalten; nichts wird überschrieben.",
  "settings.importPreview":
    "Fügt {payments, plural, one {# Zahlung} other {# Zahlungen}}, {accounts, plural, one {# Zugang} other {# Zugänge}}, {services, plural, one {# Dienst} other {# Dienste}} hinzu; {skipped} bereits vorhanden.",
  "settings.imported": "Import abgeschlossen",
  "settings.importInvalid":
    "Einige Einträge dieser Datei lassen sich nicht importieren.",
  "settings.security": "Sicherheit",
  "settings.changePassword": "Passwort ändern",
  "settings.currentPassword": "Aktuelles Passwort",
  "settings.newPassword": "Neues Passwort",
  "settings.passwordChanged":
    "Passwort geändert. Andere Sitzungen wurden abgemeldet.",
  "settings.signedInAs": "Angemeldet als {email}",
  "auth.signIn": "Anmelden",
  "auth.email": "E-Mail",
  "auth.password": "Passwort",
  "auth.failed": "Falsche E-Mail oder falsches Passwort",
  "auth.welcome": "Willkommen zurück",
  "auth.welcomeHint": "Melde dich bei deinem Kassenbuch an.",
  "auth.withPasskey": "Mit Passkey anmelden",
  "auth.withPassword": "Mit Passwort anmelden",
  "auth.or": "oder",
  "auth.passkeyFailed":
    "Der Passkey wurde nicht akzeptiert. Versuch es erneut oder nutze dein Passwort.",
  "auth.tooMany": "Zu viele Versuche. Warte eine Minute und versuch es erneut.",
  "auth.unavailable":
    "Der Server hat nicht geantwortet. Versuch es gleich noch einmal.",
  "security.profile": "Profil",
  "security.profileHint":
    "Dein Name und der Benutzername, mit dem du dich anmeldest.",
  "security.editProfile": "Profil bearbeiten",
  "security.since": "seit {date}",
  "security.signIn": "Anmeldemethoden",
  "security.signInHint":
    "Ein Passkey meldet dich mit Face ID, Touch ID oder einem Sicherheitsschlüssel an: nichts zu tippen, nichts zu phishen. Dein Passwort bleibt als Rückfalloption.",
  "security.addPasskey": "Passkey hinzufügen",
  "security.passkeyAdded": "Passkey hinzugefügt",
  "security.passkeyRemoved": "Passkey entfernt",
  "security.passkeyAddFailed":
    "Der Passkey wurde nicht hinzugefügt. Versuche es erneut.",
  "security.passkeyRemoveFailed":
    "Der Passkey wurde nicht entfernt. Versuche es erneut.",
  "security.passkeyRenamed": "Passkey umbenannt",
  "security.noPasskeysTitle": "Mit Face ID oder Touch ID anmelden",
  "security.noPasskeys":
    "Füge einen Passkey hinzu und spar dir das Passwort. Dein Passwortmanager synchronisiert ihn, daher reicht meist einer für alle deine Geräte.",
  "security.kind.synced": "Synchronisierter Passkey",
  "security.kind.device": "Geräte-Passkey",
  "security.kind.securityKey": "Sicherheitsschlüssel",
  "security.where.icloud":
    "Wird über iCloud auf deinen Apple-Geräten synchronisiert",
  "security.where.syncedWith":
    "Wird über {name} auf deinen Geräten synchronisiert",
  "security.where.synced": "Wird auf deinen anderen Geräten synchronisiert",
  "security.where.device": "Bleibt auf dem Gerät, auf dem er erstellt wurde",
  "security.where.securityKey":
    "Ein Hardwareschlüssel zum Einstecken oder Antippen",
  "security.added": "Hinzugefügt {date}",
  "security.addedOn": "Hinzugefügt {date} auf {device}",
  "security.lastUsed": "zuletzt verwendet {when}",
  "security.lastUsedOn": "zuletzt verwendet {when} auf {device}",
  "security.neverUsed": "noch nicht zur Anmeldung verwendet",
  "security.justNow": "gerade eben",
  "security.optionsFor": "Optionen für {name}",
  "security.rename": "Umbenennen",
  "security.renameTitle": "Passkey umbenennen",
  "security.passkeyName": "Name",
  "security.renameHint":
    "Nur du siehst ihn. Leer lassen, um „{name}“ anzuzeigen.",
  "security.remove": "Entfernen",
  "security.removeTitle": "„{name}“ entfernen?",
  "security.removeSynced":
    "Du kannst dich damit auf keinem deiner Geräte mehr anmelden. Dein Passwort und andere Passkeys funktionieren weiter.",
  "security.removeDevice":
    "Du kannst dich damit nicht mehr anmelden. Dein Passwort und andere Passkeys funktionieren weiter.",
  "security.removeManager":
    "Wenn dein Passwortmanager ihn noch anzeigt, lösche ihn auch dort.",
  "security.password": "Passwort",
  "security.passwordChangedAt": "Geändert {when}",
  "security.noPassword": "Nicht festgelegt",
  "security.change": "Ändern",
  "security.changePasswordHint":
    "Dein Passwortmanager kann ein starkes vorschlagen.",
  "security.passwordRule": "Mindestens 10 Zeichen.",
  "security.passwordShort":
    "Noch {count, plural, one {# Zeichen} other {# Zeichen}}.",
  "security.showPassword": "Passwort anzeigen",
  "security.hidePassword": "Passwort ausblenden",
  "security.signOutOthersToo": "Auf meinen anderen Geräten abmelden",
  "security.signOutOthersTooHint":
    "Das pausiert auch Erinnerungskanäle und widerruft Kalenderlinks.",
  "security.passwordChangedOnly": "Passwort geändert",
  "security.devices": "Wo du angemeldet bist",
  "security.devicesHint":
    "Melde jedes Gerät ab, das du nicht kennst oder nicht mehr nutzt. Dein Passwort und deine Passkeys bleiben unverändert.",
  "security.thisDevice": "Dieses Gerät",
  "security.activeNow": "Jetzt aktiv",
  "security.active": "Aktiv {when}",
  "security.signedInOn": "angemeldet {date}",
  "security.method.password": "mit Passwort",
  "security.method.passkey": "mit Passkey",
  "security.method.passkeyNamed": "mit {name}",
  "security.signOut": "Abmelden",
  "security.signedOut": "Abgemeldet auf {device}",
  "security.signOutOthers": "Überall sonst abmelden",
  "security.signOutOthersShort": "Andere abmelden",
  "security.signOutOthersTitle": "Auf allen anderen Geräten abmelden?",
  "security.signOutOthersHint":
    "Zu beendende Sitzungen: {count}. Dieses Gerät bleibt angemeldet. Erinnerungskanäle werden pausiert und Kalenderlinks widerrufen.",
  "security.signedOutOthers": "Auf deinen anderen Geräten abgemeldet",
  "security.onlyThisDevice": "Du bist nur auf diesem Gerät angemeldet.",
  "security.placesApprox": "Orte sind ungefähr und stammen aus der IP-Adresse.",
  "security.unknownDevice": "Unbekanntes Gerät",
  "security.app": "Dues-App",
  "security.recovery": "Zugang verloren?",
  "security.recoveryHint":
    "Führe auf dem Server aus: dues-cli reset-password. Das setzt ein neues Passwort, meldet alle Sitzungen ab, entfernt alle Passkeys des Kontos aus Dues und deaktiviert deine Automatisierungstokens und offenen Links.",
  "security.nudge": "Mit Face ID oder Touch ID anmelden: Passkey hinzufügen",
  "security.nudgeAction": "Passkey hinzufügen",
  "setup.title": "Dues einrichten",
  "setup.subtitle":
    "Erstelle das Inhaberkonto. Die öffentliche Registrierung bleibt geschlossen.",
  "setup.token": "Einrichtungstoken",
  "setup.tokenWhere": "Wo finde ich ihn?",
  "setup.tokenTipTitle": "Gib ihn auf deinem Server aus",
  "setup.tokenTipLead":
    "Dues hat beim ersten Start einen Einmal-Token in seinem Datenordner gespeichert.",
  "setup.tokenLogHint":
    "Mit einem anderen DUES_DATA_DIR liegt der Token in diesem Ordner; das Serverprotokoll zeigt seinen Pfad.",
  "setup.copyCommand": "Befehl kopieren",
  "setup.name": "Dein Name",
  "setup.passwordHint": "Mindestens 10 Zeichen",
  "setup.timeZoneHint":
    "Aus diesem Browser erkannt. Legt fest, wann „heute“ für Verlängerungen im ganzen Arbeitsbereich beginnt.",
  "setup.optional": "Optional",
  "setup.workspace": "Arbeitsbereich",
  "setup.workspaceShared": "Geteilt mit allen Mitgliedern",
  "setup.change": "Ändern",
  "setup.doneEditing": "Fertig",
  "setup.currency": "Währung",
  "setup.create": "Konto erstellen",
  "setup.done": "Alles bereit. Melde dich mit deinem neuen Konto an.",
  "command.placeholder": "Befehl eingeben oder suchen …",
  "command.empty": "Keine Ergebnisse.",
  "command.navigation": "Gehe zu",
  "command.actions": "Aktionen",
  "command.services": "Dienste",
  "command.recent": "Zuletzt",
  "command.preview": "Vorschau",
  "command.emptyHint":
    "Versuchen Sie ein anderes Wort, einen Betrag oder ein Datum.",
  "command.searching": "Zahlungen werden gesucht …",
  "command.searchFailed":
    "Zahlungen konnten nicht durchsucht werden. Versuchen Sie es gleich noch einmal.",
  "command.allPayments":
    "{count, plural, one {Passende Zahlung anzeigen} other {Alle # passenden Zahlungen anzeigen}}",
  "command.findWorkspace": "Arbeitsbereich suchen …",
  "command.findTheme": "Design suchen …",
  "command.currentWorkspace": "Sie sind gerade in diesem Arbeitsbereich.",
  "command.recordSpending": "Ausgabe erfassen",
  "command.requestPayback": "Rückzahlung anfordern",
  "command.switchWorkspace": "Arbeitsbereich wechseln",
  "command.changeTheme": "Design ändern",
  "command.showPayments": "Zahlungen anzeigen",
  "command.perMonth": "Pro Monat",
  "command.nextRenewal": "Nächste Verlängerung",
  "command.hint.move": "Bewegen",
  "command.hint.open": "Öffnen",
  "command.hint.run": "Ausführen",
  "command.hint.choose": "Auswählen",
  "command.hint.back": "Zurück",
  "command.about.overview":
    "Die Ausgaben dieses Monats, anstehende Verlängerungen und was man Ihnen schuldet.",
  "command.about.spending":
    "Karten- und Kontobuchungen nach Kategorie, mit Budgets und Kontoauszug-Importen.",
  "command.about.subscriptions":
    "Jeder Dienst, für den Sie zahlen, mit Tarif, Preis und nächster Verlängerung.",
  "command.about.payments": "Alle erfassten Zahlungen, mit Suche und Filtern.",
  "command.about.money":
    "Rückzahlungen, die man Ihnen schuldet, und die Karten und Konten, mit denen Sie zahlen.",
  "command.about.methods":
    "Die Karten und Konten, mit denen Sie zahlen, und was darüber lief.",
  "command.about.settings":
    "Region und Währung, Benachrichtigungen, Personen, Darstellung und Daten.",
  "command.about.search": "Öffnet „Zahlungen“ mit der Suche „{q}“.",
  "command.do.addPayment":
    "Eine Abozahlung, einen Einmalkauf, eine Aufladung oder eine Rückerstattung erfassen.",
  "command.do.recordSpending":
    "Eine Karten-, Bar- oder Kontobuchung hinzufügen, die in keinem importierten Kontoauszug steht.",
  "command.do.importStatement":
    "Eine Kontoauszugsdatei einlesen und ihre Buchungen zu „Ausgaben“ hinzufügen.",
  "command.do.addService":
    "Einen Dienst hinzufügen, für den Sie zahlen, mit Symbol, Kategorie und Kulanzzeit.",
  "command.do.requestPayback":
    "Öffnet „Rückzahlungen“, wo noch nicht angeforderte Abbuchungen nach Zahler warten.",
  "command.do.switchWorkspace":
    "Einen anderen Arbeitsbereich in diesem Tab öffnen.",
  "command.do.changeTheme": "Hell, dunkel oder wie im System.",
  "command.do.toggleSidebar": "Seitenleiste ein- oder ausblenden.",
  "command.do.theme":
    "Dues nutzt dieses Design unabhängig von der Systemeinstellung.",
  "command.do.systemTheme":
    "Dues folgt der hellen oder dunklen Einstellung Ihres Systems.",
  "common.today": "Heute",
  "common.none": "—",
  "common.unknown": "Unbekannt",
  "common.loading": "Wird geladen …",
  "common.error": "Etwas ist schiefgelaufen",
  "common.retry": "Erneut versuchen",
  "common.optional": "optional",
  "common.days": "{count, plural, one {# Tag} other {# Tage}}",
  "action.languageUnavailable":
    "Diese Sprache konnte nicht geladen werden. Lade die Seite neu und versuch es noch einmal.",
  "action.reloadPage": "Seite neu laden",

  "request.send": "Senden",
  "request.more": "Weitere Aktionen",
  "request.sendTitle": "Anfrage {number} senden",
  "request.sendHint": "{name} · noch {amount} offen",
  "request.sendSettled": "{name} · vollständig zurückgezahlt",
  "request.language": "Sprache",
  "request.languageHint":
    "Für die Nachricht und das PDF. Wird für {name} gemerkt.",
  "request.languageViewer": "Für die Nachricht und das PDF.",
  "request.link": "Link",
  "request.linkHint":
    "Öffnet ohne Anmeldung. Funktioniert, solange die Anfrage offen ist, und 90 Tage nach der Rückzahlung.",
  "request.linkLive": "Funktioniert, solange die Anfrage offen ist",
  "request.linkUntil": "Funktioniert bis {date}",
  "request.createLink": "Link erstellen",
  "request.copyLink": "Link kopieren",
  "request.linkCopied": "Link kopiert",
  "request.revokeLink": "Link widerrufen",
  "request.linkRevoked": "Link widerrufen",
  "request.linkEditorsOnly":
    "Nur wer diesen Arbeitsbereich bearbeiten darf, kann Links erstellen.",
  "request.oldLinks":
    "{count, plural, one {# älterer Link funktioniert noch und kann nicht erneut kopiert werden.} other {# ältere Links funktionieren noch und können nicht erneut kopiert werden.}}",
  "request.revokeOld": "Widerrufen",
  "request.message": "Nachricht",
  "request.includeLink": "Mit Link",
  "request.linkAdded": "Der Link wird beim Kopieren ergänzt.",
  "request.shareNeedsLink":
    "Erstelle oben den Link, um die Nachricht zu teilen.",
  "request.copyMessage": "Nachricht kopieren",
  "request.shareMessage": "Teilen",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "PDF herunterladen",
  "request.sharePdf": "PDF teilen",
  "request.stillToPay": "Noch zu zahlen",
  "request.notOpened": "Link noch nicht geöffnet",
  "request.opened":
    "{count, plural, one {Einmal geöffnet} other {# Mal geöffnet}}",
  "request.lastOpened": "zuletzt {when}",
  "request.downloads":
    "{count, plural, one {# PDF-Download} other {# PDF-Downloads}}",
  "request.linkOff": "Link widerrufen · {summary}",
  "request.activityTitle": "Link-Aktivität",
  "request.activityHint":
    "Aufrufe und PDF-Downloads durch Personen außerhalb dieses Arbeitsbereichs. Adressen werden 30 Tage gespeichert, danach bleiben nur Stadt und Land.",
  "request.noActivity": "Den Link hat noch niemand geöffnet.",
  "request.noLinkYet": "Für diese Anfrage gibt es noch keinen Link.",
  "request.eventView": "Anfrage geöffnet",
  "request.eventPdf": "PDF heruntergeladen",
  "request.inApp": "in {app}",
  "request.linkNumber": "Link {number}",
  "request.delete": "Anfrage löschen",
  "money.partyLanguage": "Sprache der Anfragen",
  "money.partyLanguageAuto": "Wie in der App",
  "money.paymentDetails": "So wird zurückgezahlt",
  "money.paymentDetailsHint": "Steht auf Anfragen und ihren PDFs.",
  "money.paymentDetailsPlaceholder": "IBAN, PayPal oder eine Telefonnummer",
  "request.linkEnded": "Link abgelaufen · {summary}",
  "request.openedAt": "Zuletzt geöffnet {when}",
  "form.price": "Preis",
  "form.chargedToCard": "Abgebucht von {card}",
  "form.chargedRequired": "Gib den abgebuchten Betrag an",
  "form.chargedLooking": "Tageskurs wird gesucht…",
  "form.chargedEstimate":
    "Zum Kurs der {source} ({date}). Hat die Bank einen anderen Betrag abgebucht, trag ihn ein.",
  "form.chargedNoRate":
    "Für diesen Tag gibt es keinen Kurs. Trag den Betrag der Bank ein.",
  "form.chargedRate": "Kurs: 1 {from} = {rate} {to}",
  "fx.source.ecb": "EZB",
  "fx.source.cbr": "Russischen Zentralbank",
  "money.cardCurrency": "Abbuchungswährung",
  "money.cardCurrencyHint":
    "In dieser Währung bucht die Bank von der Karte ab. Ein Preis in einer anderen Währung wird daneben gespeichert.",
  "money.cardCurrencyLinked":
    "Die Karte gehört zum Konto „{name}“ und bucht in dessen Währung ab.",
  "money.currencyPick": "Währung wählen",
  "money.currencyUnset": "Währung fehlt",
  "money.multiCurrency": "Mehrere Währungen",
  "money.charges": "{count, plural, one {# Abbuchung} other {# Abbuchungen}}",
  "money.offCurrency":
    "{count, plural, one {# Zahlung ist} other {# Zahlungen sind}} nicht in {currency}, trag die Abbuchung der Bank ein",
  "payments.offCard":
    "In {currency} erfasst, die Karte bucht aber in {card} ab. Trag die Abbuchung der Bank ein.",
  "spending.paidFrom": "Karte oder Konto",
  "spending.cards": "Karten",
  "spending.accounts": "Konten",
  "spending.chargedFrom": "Abgebucht",
  "spending.creditedTo": "Gutgeschrieben",
  "payments.offCardNote":
    "In {currency} erfasst, die Karte bucht aber in {card} ab.",
  "payments.enterCharge": "Abbuchung eintragen",
  "money.otherCurrencies": "Auch in anderen Währungen als {currency} erfasst",
  "matchReview.settles":
    "Beim Speichern wird die Abbuchung der Bank, {charged}, statt {recorded} in die Zahlung übernommen.",
  "settings.section.about": "Über",
  "settings.section.aboutHint": "Version, Lizenz und Quellcode.",
  "about.version": "Version",
  "about.license": "Lizenz",
  "about.licenseHint":
    "Freie Software: Du darfst sie ausführen, untersuchen, ändern und weitergeben.",
  "about.source": "Quellcode",
  "about.sourceHint": "Der Quellcode der Version, die auf diesem Server läuft.",
  "about.notices": "Software von Dritten",
  "about.noticesHint":
    "Lizenzen der Bibliotheken, Schriften und Daten, die Dues enthält.",
  "about.noticesLink": "Lizenzen ansehen",
  "about.geonames":
    "Die Städtenamen in der Zeitzonensuche stammen von GeoNames (CC BY 4.0).",
  "about.icons":
    "Die Logos der Dienste stammen von Simple Icons und sind Marken ihrer Inhaber.",
  "update.title": "Updates",
  "update.upToDate": "Aktuell",
  "update.checked": "Zuletzt geprüft: {when}",
  "update.notChecked": "Noch nicht geprüft",
  "update.check": "Jetzt prüfen",
  "update.unreachable":
    "Der Release-Server war nicht erreichbar. Die nächste Prüfung läuft von selbst.",
  "update.invalid":
    "Die Release-Datei hat die Signaturprüfung nicht bestanden und wurde ignoriert.",
  "update.checksOff":
    "Die Suche nach Updates ist auf diesem Server ausgeschaltet (DUES_UPDATE_CHECK=0).",
  "update.released": "Veröffentlicht am {date}",
  "update.security": "Sicherheit",
  "update.major": "Hauptversion",
  "update.securityHint":
    "Dieses Release behebt ein Sicherheitsproblem. Aktualisiere bald.",
  "update.notesAll": "Alle Hinweise zeigen",
  "update.notesLink": "Versionshinweise",
  "update.action": "Auf {version} aktualisieren",
  "update.blockedPath":
    "Auf {version} lässt sich erst ab {min} aktualisieren. Installiere zuerst {min} von Hand und aktualisiere dann hier.",
  "update.blockedNode":
    "{version} braucht Node.js {node} oder neuer. Installiere es auf dem Server und aktualisiere dann hier.",
  "update.manualDocker":
    "Führe zum Aktualisieren dies im Ordner mit compose.yaml aus.",
  "update.manualSystemd":
    "Lade die neue Version herunter, entpacke sie und führe als root ihr deploy/install.sh aus.",
  "update.manualOther":
    "Dieser Server wurde von Hand installiert und wird auch so aktualisiert.",
  "update.manualGuide": "So wird aktualisiert",
  "update.copyCommand": "Befehl kopieren",
  "update.underway": "Aktualisierung auf {version}",
  "update.showProgress": "Fortschritt zeigen",
  "update.problemRolledBack":
    "Das Update auf {version} hat seine Prüfung nicht bestanden, die vorherige Version ist wiederhergestellt.",
  "update.problemFailed":
    "Das Update auf {version} wurde nicht abgeschlossen und braucht Aufmerksamkeit.",
  "update.problemRefused":
    "Das Update auf {version} wurde nicht gestartet. Auf dem Server hat sich nichts geändert.",
  "update.problemTidy":
    "{version} ist installiert, aber der Updater konnte nicht fertig aufräumen.",
  "update.details": "Details",
  "update.signal": "{version} ist verfügbar",
  "update.signalSecurity": "Sicherheitsupdate {version} ist verfügbar",
  "update.confirmTitle": "Auf {version} aktualisieren?",
  "update.confirmBody":
    "Dues sichert die Daten, installiert die neue Version und startet neu. Der Server ist etwa eine Minute nicht erreichbar, und alle, die ihn nutzen, verlieren kurz die Verbindung.",
  "update.confirmSafety":
    "Besteht die neue Version ihre Prüfung nicht, kommen die vorherige Version und die Daten von selbst zurück.",
  "update.confirmMajor":
    "Dies ist eine neue Hauptversion. Ich habe in den Versionshinweisen gelesen, was sich ändert.",
  "update.start": "Jetzt aktualisieren",
  "update.progressTitle": "Update auf {version}",
  "update.step.download": "Neue Version herunterladen",
  "update.step.stop": "Server anhalten",
  "update.step.backup": "Daten sichern",
  "update.step.migrate": "Datenbanken aktualisieren",
  "update.step.start": "Neue Version starten",
  "update.step.health": "Funktion prüfen",
  "update.status.waiting": "Warten auf den Updater…",
  "update.status.waitingHint": "Er beginnt meist innerhalb weniger Sekunden.",
  "update.status.stalled": "Der Updater hat die Anfrage nicht übernommen.",
  "update.status.stalledDocker":
    "Prüfe, ob der Updater-Container läuft: docker compose ps",
  "update.status.stalledSystemd":
    "Prüfe den Updater auf dem Server: systemctl status dues-update.path",
  "update.status.stalledOther": "Prüfe, ob der Updater auf dem Server läuft.",
  "update.status.running": "Das dauert etwa eine Minute.",
  "update.status.runningHint":
    "Du kannst dieses Fenster schließen. Das Update läuft weiter.",
  "update.status.rollback": "Die vorherige Version wird wiederhergestellt…",
  "update.status.rollbackHint":
    "Die Daten kommen aus der Sicherung vor dem Update zurück.",
  "update.status.away": "Neustart…",
  "update.status.awayHint": "Diese Seite verbindet sich von selbst neu.",
  "update.status.slow": "Das dauert länger als üblich.",
  "update.status.slowHint":
    "Das Serverprotokoll zeigt, was der Updater gerade tut.",
  "update.status.done": "Auf {version} aktualisiert.",
  "update.status.doneHint": "Die Seite wird neu geladen…",
  "update.status.rolledBack":
    "Die neue Version hat ihre Prüfung nicht bestanden.",
  "update.status.rolledBackHint":
    "Die vorherige Version und die Daten sind zurück.",
  "update.status.failed": "Das Update braucht Aufmerksamkeit.",
  "update.status.failedHint": "Der Server ist nicht von selbst zurückgekommen.",
  "update.status.refused": "Das Update wurde nicht gestartet.",
  "update.status.refusedHint": "Auf dem Server hat sich nichts geändert.",
  "update.backup": "Sicherung: {path}",
  "update.copyBackup": "Pfad der Sicherung kopieren",
  "update.newsTitle": "Auf {version} aktualisiert",
  "update.serverUpdating":
    "Der Server wird aktualisiert. Verbindung wird wiederhergestellt…",
  "error.adminOnly": "Das kann nur ein Server-Admin.",
  "error.updateGone":
    "Diese Version wird nicht mehr angeboten. Suche erneut nach Updates.",
  "error.updateBusy": "Es läuft bereits ein Update.",
  "error.updaterDown": "Der Updater läuft auf diesem Server nicht.",
  "error.updateBlocked":
    "Diese Version lässt sich von hier aus nicht installieren.",
}

export default messages
