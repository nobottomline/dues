import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Облік усіх підписок, за які ви платите.",
  "nav.more": "Ще",
  "nav.primary": "Головна навігація",
  "nav.settingsSections": "Розділи налаштувань",
  "nav.skipToContent": "Перейти до вмісту",
  "nav.toggleSidebar": "Перемкнути бічну панель",
  "nav.sidebar": "Бічна панель",
  "nav.sidebarDescription": "Показує мобільну бічну панель.",
  "app.owner": "Власник",
  "nav.overview": "Огляд",
  "nav.spending": "Витрати",
  "spending.subtitle": "Усі ваші витрати, а підписки й перекази — окремо.",
  "spending.prevMonth": "Попередній місяць",
  "spending.nextMonth": "Наступний місяць",
  "spending.prevYear": "Попередній рік",
  "spending.nextYear": "Наступний рік",
  "spending.import": "Імпортувати виписку",
  "spending.importHint":
    "Файл CSV, XLSX або PDF із застосунку банку. Під час повторного імпорту додаються лише нові рядки.",
  "spending.emptyTitle": "Додайте банківські виписки",
  "spending.emptyBody":
    "Імпортуйте виписки з T-Bank або Alfa-Bank. Dues розпізнає перекази між вашими рахунками та зіставить списання за підписки.",
  "spending.everyday": "Щоденні витрати",
  "spending.subscriptions": "Підписки",
  "spending.income": "Дохід",
  "spending.transfers": "Між своїми рахунками",
  "spending.transfersHint": "Не зараховуються до витрат",
  "spending.needsReview":
    "Без категорії: {count, plural, one {# операція} few {# операції} many {# операцій} other {# операції}}",
  "spending.byMonth": "За місяцями",
  "spending.categories": "Категорії",
  "spending.noSpending": "Цього місяця немає щоденних витрат.",
  "spending.operations": "Операції",
  "spending.search": "Пошук операцій",
  "spending.repeatDays": "Інтервал нагадувань у днях",
  "spending.repeatOff": "Залиште поле порожнім, щоб вимкнути нагадування.",
  "spending.noOperations": "Тут поки нічого немає.",
  "spending.filter.all": "Усі",
  "spending.filter.spend": "Витрати",
  "spending.filter.subscription": "Підписки",
  "spending.filter.transfer": "Перекази",
  "spending.filter.income": "Доходи",
  "spending.filter.unsorted": "Без категорії",
  "spending.uncategorized": "Без категорії",
  "spending.pending": "в обробці",
  "spending.void": "відхилено",
  "spending.whatIsIt": "Що це?",
  "spending.who": "Хто",
  "spending.nobody": "Ніхто",
  "spending.remember": "Застосовувати до схожих",
  "spending.rememberHint":
    "До всіх операцій із назвою «{name}», наявних і майбутніх",
  "spending.chooseFile": "Перетягніть виписку сюди або виберіть файл",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB та інші банки у форматі CSV або XLSX",
  "spending.alreadyImported": "Цей файл уже імпортовано для цього рахунку.",
  "spending.rows":
    "{rows, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "spending.rowsNew": "Нових: {n}",
  "spending.rowsHand":
    "Зіставлено з доданими вручну: {n, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "spending.rowsKnown": "Уже в Dues: {n}",
  "spending.importedMerged": "Зіставлено з доданими вручну: {n}",
  "spending.newAccount": "Новий рахунок: {name}",
  "spending.importNow": "Імпортувати",
  "spending.imported":
    "{rows, plural, one {# нова операція} few {# нові операції} many {# нових операцій} other {# нової операції}} · Переказів зіставлено: {transfers, plural, one {#} few {#} many {#} other {#}} · Списань за підписки зіставлено: {payments, plural, one {#} few {#} many {#} other {#}}",
  "budget.title": "Бюджети",
  "budget.idle": "Не діють цього місяця:",
  "budget.add": "Додати бюджет",
  "budget.new": "Новий бюджет",
  "budget.hint":
    "Гроші, які щомісяця виділяють на певні витрати, наприклад від батьків.",
  "budget.setUp": "Задати бюджет на місяць (наприклад, гроші від батьків)",
  "budget.noneThisMonth": "Цього місяця бюджетів немає. Додати",
  "budget.name": "Назва",
  "budget.funder": "Хто дає",
  "budget.counts": "Що враховується",
  "budget.scope.everyday": "Повсякденні витрати",
  "budget.scope.subscriptions": "Підписки",
  "budget.scope.all": "Усі витрати",
  "budget.scope.manual": "Лише позначені вручну",
  "budget.scopeHint.everyday": "Витрати карткою та готівкою, крім підписок.",
  "budget.scopeHint.subscriptions":
    "Платежі за підписки та операції, позначені як підписка.",
  "budget.scopeHint.all": "Повсякденні витрати й підписки разом.",
  "budget.scopeHint.manual": "Лише платежі й операції, де ви його вибрали.",
  "budget.ruleInCurrencies": "{rule}, у {currencies}",
  "budget.ruleLocked":
    "Цей бюджет уже враховував минулі місяці, тож що він рахує, не змінюється. Щоб рахувати інакше, зупиніть його й додайте новий.",
  "budget.chargeCurrency": "Валюта списання",
  "budget.anyCurrency": "Будь-яка валюта",
  "budget.onlyIn": "Лише в {currency}",
  "budget.amountFrom": "Сума",
  "budget.from": "Початок",
  "budget.to": "Кінець",
  "budget.toOpen": "До початку наступного",
  "budget.endOutside":
    "Кінець має бути між початком і днем перед початком наступного місяця.",
  "budget.fromHint":
    "Попередній місяць триває до дня перед цим, наступні почнуться того ж дня. Залиште кінець відкритим, щоб місяць тривав до початку наступного.",
  "budget.history": "Суми",
  "budget.since": "З {date}",
  "budget.paused": "Зупинено",
  "budget.stopFrom": "Зупинити з {date}",
  "budget.stopped": "Бюджет зупинено",
  "budget.deleted": "Бюджет видалено",
  "budget.left": "Залишилося",
  "budget.over": "Перевитрата",
  "budget.received": "Отримано від {party}",
  "budget.leftOutCount": "Виключено з бюджетів · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# повертають окремо} few {# повертають окремо} many {# повертають окремо} other {# повертають окремо}}",
  "budget.missingRates":
    "{count, plural, one {Для # списання} few {Для # списань} many {Для # списань} other {Для # списання}} ще немає курсу",
  "budget.outside":
    "{count, plural, one {# списання не входить} few {# списання не входять} many {# списань не входять} other {# списання не входять}} у жоден бюджет",
  "budget.maybeRenewal": "Схоже на поновлення {service}",
  "budget.untitled": "Без назви",
  "budget.field": "Бюджет",
  "budget.auto": "Авто",
  "budget.autoTo": "Авто · {budget}",
  "budget.autoOutside": "Авто · поза бюджетами",
  "budget.leftOut": "Не враховувати в бюджетах",
  "budget.inactive": "{budget} (не діє цього дня)",
  "budget.paidBackHint":
    "Це повернуть окремо, тож жоден бюджет за це не платить.",
  "budget.viaPayment":
    "Рядок зіставлено з платежем: бюджет зберігається в платежі.",
  "purpose.spend": "Витрати",
  "purpose.subscription": "Підписка",
  "purpose.transfer": "Між своїми рахунками",
  "purpose.income": "Дохід",
  "purpose.reimbursement": "Мені відшкодували",
  "purpose.receivable": "Позичено або сплачено за когось",
  "purpose.refund": "Повернення коштів або частка друга",
  "purpose.fee": "Банківська комісія",
  "purpose.adjustment": "Коригування",
  "purpose.hint.spend": "Ураховується як щоденні витрати у вибраній категорії.",
  "purpose.hint.subscription":
    "Ураховується в підписках, а не в щоденних витратах.",
  "purpose.hint.transfer":
    "Переказ між вашими рахунками. Не враховується у витратах.",
  "purpose.hint.income": "Гроші, які ви отримали.",
  "purpose.hint.reimbursement": "Вам відшкодували витрати. Це не дохід.",
  "purpose.hint.receivable":
    "Ви сплатили за когось, а вам ще мають повернути гроші. Це не ваші витрати.",
  "purpose.hint.refund":
    "Магазин повернув гроші або друг сплатив свою частку рахунку. Це зменшує витрати, а не збільшує дохід.",
  "purpose.hint.fee": "Банківські комісії враховуються в щоденних витратах.",
  "purpose.hint.adjustment": "Виправлення. Не враховується в підсумках.",
  "category.food": "Їжа",
  "category.groceries": "Продукти",
  "category.restaurants": "Кафе й ресторани",
  "category.fast_food": "Фастфуд",
  "category.car": "Автомобіль",
  "category.electronics": "Техніка й електроніка",
  "category.home": "Дім",
  "category.utilities": "Комунальні послуги",
  "category.beauty": "Краса",
  "category.travel": "Подорожі",
  "category.delivery": "Доставка їжі",
  "category.transport": "Транспорт",
  "category.public_transport": "Громадський транспорт",
  "category.taxi": "Таксі",
  "category.scooters": "Самокати й велосипеди",
  "category.shopping": "Покупки",
  "category.marketplaces": "Маркетплейси",
  "category.clothes": "Одяг і взуття",
  "category.digital": "Цифрові витрати",
  "category.digital_goods": "Застосунки й цифрові товари",
  "category.hosting": "Хостинг і сервери",
  "category.connectivity": "Телефон та інтернет",
  "category.health": "Здоров’я",
  "category.fun": "Дозвілля",
  "category.education": "Освіта",
  "category.services": "Послуги",
  "category.people": "Перекази іншим людям",
  "category.cash": "Готівка",
  "category.fees": "Банківські комісії",
  "category.other": "Інше",
  "category.allowance": "Щомісячні кошти",
  "category.salary": "Зарплата",
  "category.cashback": "Кешбек",
  "category.interest": "Відсотки",
  "category.gifts": "Подарунки",
  "category.other_income": "Інші доходи",
  "spending.recurring": "Можливі підписки",
  "spending.recurringHint":
    "Регулярні списання за цифрові послуги, які ви ще не відстежуєте як підписки.",
  "spending.recurringMeta":
    "{count, plural, one {# списання} few {# списання} many {# списань} other {# списання}} за {months, plural, one {# місяць} few {# місяці} many {# місяців} other {# місяця}} · останнє {date}",
  "spending.missingRates":
    "Не враховано через відсутність курсів валют на потрібні дати: {count, plural, one {# операція} few {# операції} many {# операцій} other {# операції}}.",
  "spending.range.month": "Місяць",
  "spending.range.year": "Рік",
  "spending.range.all": "За весь час",
  "spending.add": "Додати",
  "spending.showMore": "Показати ще {count}",
  "spending.sharedBill": "частка в рахунку",
  "spending.paysBack": "Відшкодує: {name}",
  "spending.reimburseBy": "Хто відшкодує",
  "spending.nobodyPays": "Ніхто, це моя витрата",
  "spending.reimburseHint":
    "Наприклад, батьки, які пообіцяли покрити витрату. Вона з’явиться в розділі «Гроші → Запити» й не відніматиметься від щомісячної суми.",
  "spending.incomeSources": "Джерела надходжень",
  "spending.expense": "Витрата",
  "spending.incomeOne": "Дохід",
  "spending.whatFor": "На що",
  "spending.whatForHint": "Кафе з друзями, готівка на ринку…",
  "spending.account": "Рахунок",
  "spending.cash": "Готівка",
  "spending.newCash": "Новий рахунок: готівка",
  "spending.sourceGone": "Більше недоступно",
  "category.from_people": "Від інших людей",
  "nav.collapse": "Згорнути бічну панель",
  "spending.totalSpent": "Усього витрачено",
  "spending.net": "Залишок",
  "spending.netHint": "Дохід мінус усі витрати",
  "spending.transfersNote": "Перекази між вашими рахунками (не витрати):",
  "spending.select": "Вибрати",
  "spending.selectDone": "Готово",
  "spending.selectAllShown": "Вибрати всі показані ({count})",
  "spending.selectUnsorted": "Вибрати без категорії",
  "spending.selectedCount": "Вибрано: {count}",
  "spending.classifySelected": "Призначити категорію",
  "spending.bulkDone": "Оновлено: {updated}, пропущено: {skipped}",
  "settings.section.statements": "Виписки",
  "settings.section.statementsHint":
    "Ваші імена, банківські рахунки й імпортовані файли.",
  "statements.names": "Ваше ім’я у виписках",
  "statements.namesHint":
    "Введіть ім’я так, як його пише банк, наприклад «Ivan Petrovich S» або «Ivan S.». Надходження від цих імен і перекази на них вважаються переказами між вашими рахунками.",
  "statements.addName": "Додати",
  "statements.namePlaceholder": "Ім’я як у виписці",
  "statements.accounts": "Банківські рахунки",
  "statements.accountsHint":
    "Створюються під час імпорту. Назви можна змінити.",
  "statements.lines":
    "{count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "statements.noAccounts":
    "Рахунків ще немає. Імпортуйте виписку на сторінці «Витрати».",
  "statements.imports": "Імпортовані файли",
  "statements.importsHint":
    "Якщо скасувати імпорт, додані з файлу рядки буде видалено.",
  "statements.undo": "Скасувати імпорт",
  "statements.undone":
    "Видалено: {count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "statements.noImports": "Ще нічого не імпортовано.",
  "statements.archived": "В архіві",
  "statements.optionsFor": "Дії для «{name}»",
  "statements.accountName": "Назва рахунку",
  "statements.rename": "Перейменувати",
  "statements.archive": "Архівувати",
  "statements.unarchive": "Відновити",
  "statements.brokenRules": "Правила, які нічого не сортують",
  "statements.brokenRulesHint":
    "Їхні шаблони можуть надовго зайняти сервер на довгому рядку, тому вони більше не працюють. Видаліть кожне й додайте натомість простіші правила.",
  "statements.ruleDeleted": "Правило видалено",
  "statements.brokenRulesHintViewer":
    "Їхні шаблони можуть надовго зайняти сервер на довгому рядку, тому вони більше не працюють. Видалити їх і додати простіші правила може той, хто редагує цей простір.",
  "statements.ruleField.text": "Перевіряє опис і контрагента",
  "statements.ruleField.description": "Перевіряє опис",
  "statements.ruleField.counterparty": "Перевіряє контрагента",
  "statements.ruleDirection.in": "Лише надходження",
  "statements.ruleDirection.out": "Лише списання",
  "statements.deleteRuleTitle": "Видалити це правило?",
  "statements.deleteRuleHint":
    "Зараз воно нічого не сортує, тож жоден рядок виписки не зміниться. Видалене правило не можна відновити.",
  "spending.shareFor": "частка за «{name}», {date}",
  "spending.yourPart": "Повернули: {back} · ваша частка: {part}",
  "automation.step1":
    "«Команди» → нова команда → «Докладніше» → «Показувати на аркуші поширення». Виберіть тип даних «Файли».",
  "automation.step2": "Додайте дію «Отримати вміст URL».",
  "automation.step4":
    "Метод POST, заголовок Authorization: Bearer <token>, у тілі запиту File = вхідні дані команди.",
  "automation.step5":
    "Експортуйте виписку в застосунку банку, натисніть «Поширити» й виберіть команду.",
  "spending.payee": "Назва",
  "review.title": "Підсумки за {month}",
  "review.compare": "Порівняно з минулим місяцем",
  "review.noCompare": "Поки немає даних за попередній місяць.",
  "review.vsLast": "проти {amount} минулого місяця",
  "review.biggest": "Найбільші витрати",
  "review.ahead": "Незабаром",
  "review.renewals":
    "У найближчі два тижні: {count, plural, one {# поновлення} few {# поновлення} many {# поновлень} other {# поновлення}}, приблизно на {amount}",
  "review.noRenewals": "У найближчі два тижні поновлень немає.",
  "review.owed": "Має відшкодувати: {name}",
  "review.renewalsCount":
    "У найближчі два тижні: {count, plural, one {# поновлення} few {# поновлення} many {# поновлень} other {# поновлення}}",
  "share.expires": "до {date}",
  "share.revoke": "Відкликати",
  "settings.section.workspace": "Простір і учасники",
  "settings.section.workspaceHint":
    "Хто має доступ до робочого простору та які дії може виконувати.",
  "settings.section.server": "Сервер",
  "settings.section.serverHint":
    "Оновлення й усі, хто має обліковий запис на цьому сервері.",
  "account.name": "Ім’я",
  "account.nameHint": "Як вас бачать інші користувачі сервера.",
  "account.username": "Ім’я користувача",
  "account.usernameHint":
    "Для входу: від 3 до 30 символів — малі літери, цифри, крапки, дефіси або підкреслення.",
  "auth.username": "Ім’я користувача",
  "auth.usernamePlaceholder": "Введіть ім’я користувача",
  "auth.passwordPlaceholder": "Введіть пароль",
  "auth.usernameHint":
    "Від 3 до 30 символів — малі літери, цифри, крапки, дефіси або підкреслення.",
  "invite.gone": "Це посилання більше не діє",
  "invite.goneHint":
    "Термін дії минув, посилання вже використали або відкликали. Попросіть нове.",
  "invite.home": "Перейти до Dues",
  "invite.joinTitle": "Приєднатися до «{workspace}»",
  "invite.joinHint": "{name} запрошує вас. Роль: {role}.",
  "invite.accountTitle": "Створення облікового запису",
  "invite.accountHint":
    "{name} запрошує вас на свій сервер Dues. Ви отримаєте окремий приватний робочий простір.",
  "invite.join": "Приєднатися",
  "invite.joined": "Ви приєдналися до «{workspace}»",
  "invite.signInToJoin": "Увійти й приєднатися",
  "invite.signedInAs": "Ви ввійшли як {name}",
  "invite.signOutHint":
    "Це посилання створює новий обліковий запис. Спочатку вийдіть зі свого.",
  "invite.create": "Створити обліковий запис",
  "invite.resetTitle": "Установіть новий пароль",
  "invite.resetHint":
    "Для облікового запису @{username}. Сеанси на інших пристроях завершаться. З Dues буде видалено всі ключі доступу цього облікового запису, а його токени автоматизації та невикористані посилання перестануть діяти.",
  "invite.again": "Повторіть пароль",
  "invite.mismatch": "Паролі не збігаються",
  "invite.setPassword": "Установити пароль",
  "invite.passwordSet": "Пароль установлено. Увійдіть як @{username}.",
  "people.link": "Посилання",
  "people.copy": "Копіювати",
  "people.copiedShort": "Скопійовано",
  "people.linkHint":
    "Посилання одноразове й діє {days, plural, one {# день} few {# дні} many {# днів} other {# дня}}. Надішліть його одержувачу напряму.",
  "people.revoked": "Посилання відкликано",
  "people.you": "ви",
  "people.kind.join": "Запрошення до простору",
  "people.kind.account": "Новий обліковий запис",
  "people.kind.reset": "Скидання пароля",
  "workspace.title": "Робочі простори",
  "workspace.switch": "Робочий простір «{name}», перемкнутися",
  "workspace.settings": "Налаштування робочого простору",
  "workspace.create": "Новий робочий простір",
  "workspace.createHint":
    "Окремий облік зі своїми витратами, підписками й налаштуваннями. До простору можна запросити інших.",
  "workspace.createAction": "Створити",
  "workspace.created": "Робочий простір створено",
  "workspace.name": "Назва",
  "workspace.nameHint": "Її бачать усі учасники в меню перемикання.",
  "workspace.namePlaceholder": "Родина, Подорож, Власний проєкт",
  "workspace.people":
    "{count, plural, one {# учасник} few {# учасники} many {# учасників} other {# учасника}}",
  "workspace.yourRole": "Ваша роль",
  "workspace.role.owner": "Власник",
  "workspace.role.editor": "Редактор",
  "workspace.role.viewer": "Спостерігач",
  "workspace.role.ownerHint":
    "Повний доступ, зокрема керування учасниками й видалення простору.",
  "workspace.role.editorHint":
    "Може додавати й змінювати фінансові записи та налаштування.",
  "workspace.role.viewerHint": "Може бачити все, але не може нічого змінювати.",
  "workspace.members": "Учасники",
  "workspace.membersHint":
    "Усі учасники бачать усі записи цього простору. У просторі завжди має бути хоча б один власник.",
  "workspace.roleOf": "Роль учасника «{name}»",
  "workspace.remove": "Вилучити",
  "workspace.removeConfirm":
    "{name} втратить доступ до цього простору, а токени автоматизації для нього перестануть діяти. Власні простори учасника не зміняться.",
  "workspace.invite": "Запросити",
  "workspace.inviteHint":
    "Одноразове посилання для того, хто вже має обліковий запис на цьому сервері.",
  "workspace.inviteHintAdmin":
    "Одноразове посилання. Поставте позначку нижче, щоб людина без облікового запису могла його створити.",
  "workspace.inviteRole": "Роль запрошеного учасника",
  "workspace.makeLink": "Створити посилання",
  "workspace.newAccount": "Дозволити створити обліковий запис за посиланням",
  "workspace.rename": "Перейменувати",
  "workspace.roleLabel": "Роль",
  "workspace.removeMember": "Вилучити з простору",
  "workspace.pending": "Невикористані запрошення",
  "workspace.pendingHint":
    "Можна ще раз скопіювати посилання або відкликати його.",
  "workspace.inviteTitle": "Запросити до «{name}»",
  "workspace.newAccountHint":
    "Інакше посилання призначатиметься для тих, хто вже має обліковий запис на сервері.",
  "workspace.leaveShort": "Вийти",
  "workspace.leaveHint":
    "Ви втратите доступ до цього простору. Для інших учасників нічого не зміниться.",
  "workspace.deleteHint":
    "Видаляє робочий простір і весь його вміст для всіх учасників.",
  "workspace.danger": "Вийти або видалити",
  "workspace.leave": "Вийти з робочого простору",
  "workspace.leaveConfirm":
    "Ви втратите доступ до «{name}». Власник може запросити вас знову.",
  "workspace.delete": "Видалити робочий простір",
  "workspace.deleteConfirm":
    "Простір «{name}» та всі його записи буде видалено для всіх учасників. Сервер зберігатиме файл у кошику 30 днів.",
  "workspace.deleteOnly":
    "Це ваш єдиний робочий простір. Перш ніж видалити його, створіть інший.",
  "server.people": "Користувачі",
  "server.peopleHint":
    "Кожен входить під власним іменем користувача й має приватний робочий простір.",
  "server.invite": "Запросити користувача",
  "server.inviteLinkHint":
    "Одноразове посилання діє 7 днів. Людина вибере ім’я користувача й пароль та отримає власний робочий простір.",
  "server.resetLinkHint":
    "Одноразове посилання діє 2 дні. Надішліть його користувачу, щоб той установив новий пароль. Усі ключі доступу облікового запису буде видалено з Dues, а його токени автоматизації та невикористані посилання перестануть діяти.",
  "server.admin": "Адміністратор сервера",
  "server.blocked": "заблоковано",
  "server.active": "активність: {date}",
  "server.neverActive": "ще не входили",
  "server.workspaces": "просторів: {count}",
  "server.actionsFor": "Дії для «{name}»",
  "server.makeAdmin": "Призначити адміністратором сервера",
  "server.removeAdmin": "Скасувати права адміністратора",
  "server.resetLink": "Посилання для скидання пароля",
  "server.block": "Заблокувати вхід",
  "server.unblock": "Розблокувати",
  "server.delete": "Видалити обліковий запис",
  "server.deleted": "Обліковий запис видалено",
  "server.deleteConfirm":
    "{name} більше не зможе ввійти. Особисті простори цього користувача буде видалено й збережено в кошику сервера на 30 днів. Спільні простори залишаться в інших учасників.",
  "workspace.viewOnly": "Лише перегляд",
  "workspace.waitForSave": "Зачекайте, доки зміни збережуться, і перемкніться.",
  "invite.createdSignIn":
    "Обліковий запис створено. Увійдіть під своїм іменем користувача.",
  "auth.failedNoUsername":
    "Неправильний пароль. Якщо сервером користується кілька людей, введіть також ім’я користувача.",
  "form.payment.view": "Платіж",
  "workspace.readOnlyNote":
    "Ви можете переглядати цей простір, але не редагувати його. Власник може надати вам права редактора.",
  "people.copyLink": "Копіювати посилання",
  "people.linkCopied":
    "Посилання скопійовано. Воно одноразове й діє {days, plural, one {# день} few {# дні} many {# днів} other {# дня}}.",
  "people.shownOnce": "показується один раз",
  "people.shownOnceHint":
    "З міркувань безпеки посилання показується лише під час створення. Щоб скопіювати посилання, відкличте старе й створіть нове.",
  "server.resetCopied":
    "Одноразове посилання для скидання пароля скопійовано. Воно діє 2 дні. Після зміни пароля всі сеанси завершаться, Dues видалить ключі доступу облікового запису, а його токени автоматизації та невикористані посилання перестануть діяти.",
  "avatar.title": "Зображення",
  "avatar.hint":
    "Його бачать учасники ваших спільних просторів. Якщо зображення немає, відображається перша літера вашого імені.",
  "avatar.change": "Змінити своє зображення",
  "avatar.changeWorkspace": "Змінити зображення простору",
  "avatar.upload": "Завантажити зображення",
  "avatar.remove": "Видалити зображення",
  "service.noAccounts": "Облікових записів ще немає.",
  "service.noPlans": "Тарифів ще немає.",
  "people.copyFailedSecret":
    "Не вдалося скопіювати. Виділіть токен і скопіюйте його вручну.",
  "copy.ready": "Готово до копіювання",
  "spending.operationsCount":
    "{count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "spending.operationsMany":
    "Понад {count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}",
  "spending.loadMoreRetry":
    "Не вдалося завантажити наступні записи. Спробуйте ще раз",
  "spending.fileTooLarge": "Розмір файлу перевищує {mb} МБ",
  "spending.dropToImport": "Відпустіть, щоб імпортувати виписку",
  "spending.oneFileAtATime": "Імпортуйте виписки по одній",
  "spending.unsupportedFile":
    "«{name}» — не виписка у форматі CSV, XLSX або PDF",
  "statements.undoTitle": "Скасувати імпорт «{name}»?",
  "statements.undoImpact":
    "Буде видалено додані рядки ({count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}), а підсумки й зіставлення буде перераховано.",
  "statements.undoEdited":
    "Видалити також відредаговані вручну рядки ({count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}). Інакше вони залишаться.",
  "statements.undoneKept":
    "Видалено: {count, plural, one {# рядок} few {# рядки} many {# рядків} other {# рядка}}. Залишилося змінених вами: {kept}",
  "picker.search": "Пошук…",
  "currency.label": "Валюта підсумків",
  "currency.search": "Код або назва…",
  "currency.empty": "Такої валюти немає",
  "currency.yours": "Ваші валюти",
  "currency.add": "Додати валюту",
  "currency.remove": "Не показувати підсумки в {code}",
  "spending.ratesLoading":
    "Курси {currency} ще завантажуються. Підсумки оновляться самі.",
  "spending.noRates":
    "Курсів {currency} на ці дні немає, тому підсумки в цій валюті не порахувати.",
  "timeZone.search": "Місто або регіон…",
  "timeZone.empty": "Такого часового поясу немає",
  "timeZone.automatic": "Як на пристрої",
  "timeZone.autoTag": "авто",
  "spending.rangeLabel": "Період",
  "spending.filterLabel": "Показати",
  "matchReview.banner":
    "Потрібно перевірити зіставлення: {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "matchReview.title": "Перевірити зіставлення платежів",
  "matchReview.hint":
    "Ці рядки виписки відповідають кільком платежам. Виберіть потрібний. Вибір збережеться після повторного імпорту.",
  "matchReview.step": "{n} з {total}",
  "matchReview.which": "Який це платіж?",
  "matchReview.guessed": "вибрано автоматично",
  "matchReview.elsewhere": "тепер в іншому рядку",
  "matchReview.none": "Не підписка",
  "matchReview.noneHint": "Залишити як щоденну витрату й більше не зіставляти",
  "matchReview.skip": "Пропустити",
  "matchReview.confirm": "Підтвердити",
  "demo.opening": "Відкриваємо демоверсію",
  "demo.failed": "Не вдалося відкрити демоверсію",
  "demo.retry": "Спробувати ще раз",
  "demo.left": "Ви вийшли з демоверсії",
  "demo.again": "Знову відкрити демоверсію",
  "demo.title": "Демоверсія Dues",
  "demo.hint":
    "Робочий простір зі зразками даних: підписками, виписками й запитом на відшкодування. Можете все переглядати й змінювати. Дані скидаються щогодини.",
  "demo.open": "Відкрити демоверсію",
  "demo.banner": "Це демоверсія зі зразками даних. Зміни скидаються щогодини.",
  "demo.get": "Отримати Dues",
  "nav.payments": "Платежі",
  "nav.subscriptions": "Підписки",
  "nav.settings": "Налаштування",
  "nav.active": "Активні зараз",
  "nav.add": "Додати",
  "action.addPayment": "Додати платіж",
  "action.addService": "Додати сервіс",
  "action.addAccount": "Додати обліковий запис",
  "action.addPlan": "Додати тариф",
  "action.save": "Зберегти",
  "action.saveChanges": "Зберегти зміни",
  "action.cancel": "Скасувати",
  "action.delete": "Видалити",
  "action.edit": "Редагувати",
  "action.duplicate": "Дублювати",
  "action.renew": "Записати поновлення",
  "action.changePlan": "Змінити тариф",
  "action.open": "Відкрити",
  "action.more": "Більше дій",
  "action.view": "Переглянути",
  "action.close": "Закрити",
  "toast.close": "Закрити сповіщення",
  "toast.region": "Сповіщення",
  "action.signOut": "Вийти",
  "action.search": "Пошук…",
  "action.clear": "Очистити",
  "action.create": "Створити",
  "action.copyId": "Копіювати ID",
  "action.moveTo": "Перенести до облікового запису",
  "action.setPlan": "Задати тариф",
  "action.setStatus": "Задати статус",
  "action.markDuplicate": "Позначити як дублікат…",
  "action.unlinkDuplicate": "Від’єднати дублікат",
  "action.archive": "Архівувати",
  "action.unarchive": "Відновити",
  "action.viewPayments": "Переглянути платежі",
  "action.openLink": "Відкрити сторінку замовлення",
  "action.theme": "Тема",
  "action.language": "Мова",
  "action.selectAll": "Вибрати все",
  "list.more": "Показати ще {count}",
  "list.all": "Показати все",
  "list.less": "Показати менше",
  "list.count": "{shown} з {total}",
  "list.countAll": "Усі {total}",
  "payments.earlier": "Показати попередні місяці",
  "payments.shownOf":
    "{shown} з {total, plural, one {# платежу} few {# платежів} many {# платежів} other {# платежу}}",
  "action.export": "Експортувати",
  "action.import": "Імпортувати",
  "action.continue": "Продовжити",
  "action.back": "Назад",
  "theme.light": "Світла",
  "theme.dark": "Темна",
  "theme.system": "Системна",
  "kind.subscription": "Підписка",
  "kind.one_time": "Разова оплата",
  "kind.top_up": "Поповнення",
  "kind.refund": "Повернення коштів",
  "kind.subscription.hint": "Оплата доступу на певний строк із поновленням",
  "kind.one_time.hint": "Разова плата або покупка з безстроковим доступом",
  "kind.top_up.hint":
    "Передплата за послугу або поповнення балансу, наприклад +$10 в OpenRouter",
  "kind.refund.hint": "Вам повернули гроші",
  "status.paid": "Сплачено",
  "status.pending": "В обробці",
  "status.void": "Анульовано",
  "status.failed": "Не пройшов",
  "account.status.active": "Активний",
  "account.status.scheduled": "Почнеться пізніше",
  "account.status.due_soon": "Незабаром поновиться",
  "account.status.grace": "Прострочено, діє пільговий період",
  "account.status.expired": "Термін минув",
  "account.status.ended": "Завершено",
  "account.status.one_time": "Без поновлення",
  "account.status.empty": "Немає платежів",
  "account.status.banned": "Заблоковано",
  "account.kyc": "Особу підтверджено документами (KYC)",
  "account.kycHint": "Особу підтверджено за документами",
  "account.banned": "Заблоковано сервісом",
  "account.bannedOn": "Дата блокування",
  "account.bannedHint":
    "Після блокування сплачений час не зараховується як час доступу, але гроші залишаються в підсумках.",
  "action.cancelRenewal": "Скасувати підписку",
  "action.resumeRenewal": "Відновити поновлення",
  "action.markBanned": "Позначити як заблокований",
  "action.unban": "Зняти блокування",
  "account.cancelled": "Підписку скасовано. Подальших поновлень не очікується.",
  "account.resumed": "Поновлення відновлено",
  "account.bannedToast": "Обліковий запис позначено як заблокований",
  "subs.bannedOn": "Заблоковано {date}",
  "renewal.auto": "Автопоновлення",
  "renewal.manual": "Вручну",
  "renewal.off": "Скасовано",
  "interval.day": "день",
  "interval.week": "тиждень",
  "interval.month": "місяць",
  "interval.year": "рік",
  "interval.every": "Інтервал: {count} {unit}",
  "interval.monthly": "Щомісяця",
  "interval.yearly": "Щороку",
  "overview.title": "Огляд",
  "overview.subtitle": "На що йдуть ваші гроші, у {currency}.",
  "overview.thisMonth": "Цього місяця",
  "overview.lastMonth": "Минулого місяця",
  "overview.runRate": "Витрати на місяць",
  "overview.runRateHint": "Щомісячна вартість активних поновлень",
  "overview.yearToDate": "Від початку року",
  "overview.last12": "Останні 12 місяців",
  "overview.allTime": "За весь час",
  "overview.activeAccounts":
    "{count, plural, one {# активний запис} few {# активні записи} many {# активних записів} other {# активного запису}} у {services, plural, one {# сервісі} few {# сервісах} many {# сервісах} other {# сервісу}}",
  "overview.spendByMonth": "Витрати за місяцями",
  "overview.byService": "За сервісами",
  "overview.upcoming": "Найближчі поновлення",
  "overview.upcomingEmpty": "У найближчі 30 днів поновлень немає.",
  "overview.dueIn": "через {days} дн.",
  "overview.dueToday": "сьогодні",
  "overview.paidBackBy": "Відшкодує: {name}",
  "overview.overdue": "прострочено на {days} дн.",
  "overview.other": "Інше",
  "overview.recent": "Нещодавні платежі",
  "overview.incomplete":
    "Не враховано в підсумках через відсутність курсу валют: {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}.",
  "overview.range.12": "12 місяців",
  "overview.range.24": "24 місяці",
  "overview.range.all": "Усе",
  "empty.title": "У вас ще немає записів",
  "empty.body":
    "Запишіть перший платіж. Сервіс, обліковий запис і тариф можна створити просто у формі.",
  "payments.title": "Платежі",
  "payments.subtitle":
    "Усі записані списання, повернення коштів і рахунки до сплати.",
  "payments.count":
    "{count, plural, one {# запис} few {# записи} many {# записів} other {# запису}}",
  "payments.selected": "Вибрано: {count}",
  "payments.filter.service": "Сервіс",
  "payments.filter.all": "Усі",
  "payments.filter.kind": "Тип",
  "payments.filter.status": "Статус",
  "payments.filter.review": "Потребує перевірки",
  "payments.filter.reviewHint":
    "Підписка без тарифу, без курсу валют або не у валюті картки",
  "payments.filter.excluded": "Не враховано в підсумках",
  "payments.col.date": "Дата",
  "payments.col.service": "Сервіс",
  "payments.col.plan": "Тариф",
  "payments.col.amount": "Сума",
  "payments.col.converted": "У {currency}",
  "payments.col.channel": "Через",
  "payments.noResults": "Немає платежів за цими фільтрами.",
  "payments.selectRow": "Вибрати «{name}», {date}",
  "payments.duplicateOf": "Дублікат іншого запису, не враховано",
  "payments.fromBalance": "З балансу",
  "payments.fromBalanceHint":
    "Оплачено з балансу сервісу — витрата вже врахована в поповненні",
  "payments.toBalance": "На баланс",
  "payments.toBalanceHint":
    "Повернено на баланс сервісу — не враховується в підсумках",
  "payments.refundOf": "Повернення коштів за платежем",
  "payments.noRate": "Курсу на цей день ще немає",
  "payments.deleteConfirm":
    "Видалити {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}? Цю дію не можна скасувати.",
  "payments.deleted":
    "Видалено: {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "payments.updated":
    "Оновлено: {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "payments.pickDuplicate": "Виберіть основний запис",
  "payments.pickDuplicateHint":
    "Позначений платіж залишиться в історії, але більше не враховуватиметься в підсумках.",
  "payments.period": "{start} – {end}",
  "subs.title": "Підписки",
  "subs.subtitle":
    "Сервіси, облікові записи, за які ви платите, та історія їхніх тарифів.",
  "subs.accounts":
    "{count, plural, one {# обліковий запис} few {# облікові записи} many {# облікових записів} other {# облікового запису}}",
  "subs.spent": "Витрачено",
  "subs.perMonth": "/міс.",
  "subs.coveredUntil": "Сплачено до {date}",
  "subs.lapsedOn": "Термін минув {date}",
  "subs.nextDue": "Наступне: {date}",
  "subs.balance": "Баланс",
  "subs.payments":
    "{count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "subs.timeline": "Історія тарифів",
  "subs.noPlan": "Тариф не задано",
  "subs.upgrade": "Перехід на вищий тариф",
  "subs.downgrade": "Перехід на нижчий тариф",
  "subs.switch": "Зміна тарифу",
  "subs.showInactive":
    "Показати {count, plural, one {# неактивний запис} few {# неактивні записи} many {# неактивних записів} other {# неактивного запису}}",
  "subs.showArchived": "Показати архівні",
  "subs.emptyService":
    "Облікових записів ще немає. Додайте запис або внесіть платіж, щоб його було створено.",
  "subs.emptyTitle": "Підписок ще немає",
  "subs.emptyBody":
    "Додайте сервіс, за який платите, або внесіть платіж — він з’явиться тут.",
  "money.methodsEmpty":
    "Карток і рахунків ще немає. Додайте ті, якими платите, щоб бачити витрати з кожного.",
  "service.plans": "Тарифи",
  "service.plansHint":
    "Порядок тарифів допомагає визначати переходи на вищий або нижчий тариф.",
  "service.accounts": "Облікові записи",
  "service.archive": "В архіві · {count}",
  "service.archiveBanned": "Архівувати заблоковані ({count})",
  "service.archivedBanned": "Архівовано: {count}",
  "service.history": "Історія",
  "service.deleteConfirm":
    "Видалити «{name}»? Це можливо, лише якщо немає платежів.",
  "service.notFound": "Сервіс не знайдено",
  "form.payment.new": "Новий платіж",
  "form.payment.edit": "Редагувати платіж",
  "form.payment.changePlan": "Змінити тариф",
  "form.replacingHint":
    "Замість «{plan}» — період попереднього тарифу завершиться {date}",
  "form.proratedRefund": "Часткове повернення за попередній тариф",
  "form.proratedRefundHint":
    "Записати повернення за невикористані дні (залиште «Очікується», доки кошти не надійдуть)",
  "form.endRefundedPeriod": "Завершити підписку цією датою",
  "form.endRefundedPeriodHint":
    "Скоротить оплачений період до {date}, щоб підписка більше не вважалася активною",
  "form.service": "Сервіс",
  "form.servicePlaceholder": "Claude, Netflix, iCloud…",
  "form.createService": "Створити «{name}»",
  "form.account": "Обліковий запис",
  "form.accountPlaceholder": "Основний",
  "form.createAccount": "Створити обліковий запис «{name}»",
  "form.plan": "Тариф",
  "form.planPlaceholder": "Pro, Max 20x…",
  "form.createPlan": "Створити тариф «{name}»",
  "form.noPlan": "Без тарифу",
  "form.kind": "Тип",
  "form.amount": "Сума",
  "form.currency": "Валюта",
  "form.date": "Дата оплати",
  "form.status": "Статус",
  "form.fromBalance": "Оплачено з балансу сервісу",
  "form.fromBalanceHint":
    "Витрата вже врахована в поповненні — без картки, платника та бюджету",
  "form.toBalance": "Повернення на баланс сервісу",
  "form.toBalanceHint":
    "Поповнює баланс назад — не враховується як повернення на картку",
  "form.period": "Період дії",
  "form.periodAuto": "Один розрахунковий період від дати платежу",
  "form.periodStart": "Від",
  "form.periodEnd": "До",
  "form.periodMonths": "{count} міс.",
  "form.periodYears": "{count} р.",
  "form.seats": "Місця",
  "form.channel": "Сплачено через",
  "form.channelPlaceholder": "Напряму, через посередника чи друга…",
  "form.note": "Примітка",
  "form.notePlaceholder": "Усе, що варто пам’ятати",
  "form.more": "Докладніше",
  "form.credited": "Зараховано",
  "form.notCredited": "Не зараховано: {amount}",
  "form.faceValue": "Ціна постачальника",
  "form.faceValueHint":
    "Ціна в іншій валюті, якщо картка чи посередник списали в цій",
  "form.externalId": "ID замовлення або рахунку",
  "form.sourceUrl": "Посилання",
  "form.name": "Назва",
  "form.website": "Сайт",
  "form.category": "Категорія",
  "form.categoryPlaceholder": "ШІ, відео, хмара…",
  "form.color": "Колір",
  "form.graceDays": "Пільговий період, дні",
  "form.graceHint":
    "Скільки ще діє доступ після завершення сплаченого періоду. Платіж у цей час продовжує підписку. Якщо не вказано: {days, plural, one {# день} few {# дні} many {# днів} other {# дня}}.",
  "form.notes": "Примітки",
  "form.label": "Мітка",
  "form.login": "Логін або електронна пошта",
  "form.loginHint": "Зберігається лише на вашому сервері",
  "form.renewal": "Поновлення",
  "form.interval": "Розрахунковий період",
  "form.rank": "Рівень тарифу",
  "form.listPrice": "Стандартна ціна",
  "form.required": "Обов’язкове поле",
  "form.invalidAmount": "Введіть суму, наприклад 19.99",
  "form.webAddressInvalid":
    "Введіть адресу сайту, наприклад https://example.com, або очистьте поле",
  "form.webAddressTooLong": "Адреса задовга",
  "form.saved": "Збережено",
  "form.created": "Записано",
  "icon.change": "Змінити піктограму",
  "icon.title": "Піктограма",
  "icon.catalog": "Піктограми брендів",
  "icon.searchPlaceholder": "Шукати серед 3400 брендів…",
  "icon.fromWebsite": "Із сайту",
  "icon.upload": "Завантажити",
  "icon.monogram": "Використати ініціали",
  "icon.fetched": "Піктограму взято із сайту",
  "icon.uploaded": "Піктограму завантажено",
  "icon.tooLarge": "Зображення має бути меншим за 300 КБ",
  "icon.fetchFailed":
    "З цього сайту не вдалося взяти іконку. Завантажте її вручну.",
  "icon.needsWebsite": "Спочатку вкажіть сайт",
  "icon.attribution":
    "Піктограми брендів від Simple Icons (CC0). Торговельні марки належать їхнім власникам.",
  "icon.hintNew":
    "Після збереження завантажте піктограму або візьміть її із сайту.",
  "settings.section.general": "Регіон і валюта",
  "settings.section.generalHint": "Мова, часовий пояс і валюта підсумків.",
  "settings.section.appearance": "Вигляд",
  "settings.section.appearanceHint":
    "Світла й темна теми, власні теми та ефекти.",
  "settings.section.data": "Дані",
  "settings.section.dataHint": "Курси валют, резервні копії та імпорт.",
  "nav.badge.spending": "До впорядкування чи перевірки: {n}",
  "nav.badge.subscriptions": "Скоро поновлюються або в пільговому періоді: {n}",
  "nav.badge.money":
    "Можна запитати відшкодування за {n, plural, one {# списання} few {# списання} many {# списань} other {# списання}}",
  "error.updating": "Оновлюємо застосунок…",
  "error.title": "Не вдалося показати сторінку.",
  "error.retry": "Спробувати ще раз",
  "error.network":
    "Зв’язок із сервером перервався. Перевірте підключення, потім оновіть сторінку й подивіться, чи це збереглося.",
  "error.unexpected": "Щось пішло не так. Спробуйте ще раз.",
  "error.invalid":
    "Деякі дані заповнено неправильно. Перевірте їх і спробуйте ще раз.",
  "error.signedOut": "Сесія завершилася. Увійдіть знову, щоб продовжити.",
  "error.signInAgain": "Щоб це зробити, увійдіть знову.",
  "error.forbidden": "У вас немає прав на цю дію.",
  "error.viewOnly": "У цьому робочому просторі ви можете лише переглядати.",
  "error.notFound":
    "Цього вже немає. Оновіть сторінку, щоб побачити, що є зараз.",
  "error.conflict": "Не збережено: це суперечить уже записаному.",
  "error.tooLarge": "Файл завеликий.",
  "error.unreadable": "Не вдалося це прочитати. Перевірте й спробуйте ще раз.",
  "error.tooMany": "Забагато спроб. Зачекайте хвилину й спробуйте знову.",
  "error.busy": "Сервер зайнятий. Спробуйте ще раз трохи згодом.",
  "error.server":
    "Сервер не зміг це виконати. Перш ніж повторювати, оновіть сторінку й подивіться, чи це збереглося.",
  "error.demo": "У демо це недоступно.",
  "error.blocked":
    "Цей обліковий запис заблоковано. Зверніться до адміністратора сервера.",
  "error.setupToken":
    "Токен налаштування неправильний. Скопіюйте його із сервера ще раз.",
  "error.setupDone": "Цей сервер уже налаштовано. Увійдіть.",
  "error.payerNameTaken": "Платник із таким ім’ям уже є. Виберіть інше ім’я.",
  "error.serviceNameTaken":
    "Сервіс із такою назвою вже є. Виберіть іншу назву.",
  "error.planNameTaken":
    "У цього сервісу вже є тариф із такою назвою. Виберіть іншу.",
  "error.usernameTaken": "Це ім’я користувача зайняте. Виберіть інше.",
  "error.usernameRules":
    "Ім’я користувача — від 3 до 30 латинських літер, цифр, крапок, дефісів або підкреслень.",
  "error.passwordShort": "Пароль має містити щонайменше 10 символів.",
  "error.passwordLong": "Пароль задовгий.",
  "error.wrongPassword": "Поточний пароль неправильний.",
  "error.payerHasRequests":
    "У цього платника є запити, тому його не можна видалити. Спершу видаліть запити або архівуйте платника.",
  "error.payerFundsBudget":
    "Цей платник дає гроші на бюджет, тому його не можна видалити. Архівуйте його.",
  "error.serviceHasPayments":
    "У цього сервісу ще є платежі. Спершу перенесіть або видаліть їх.",
  "error.accountHasPayments":
    "У цього облікового запису ще є платежі. Спершу перенесіть або видаліть їх.",
  "error.moneyAccountHasImports":
    "Спершу видаліть або скасуйте імпорт виписок цього рахунку.",
  "error.moneyAccountCurrency":
    "Рахунок з операціями зберігає свою валюту. Для нової валюти додайте інший рахунок.",
  "error.statementLineDelete":
    "Рядки виписки не можна видалити. Скасуйте їхній імпорт.",
  "error.budgetHasCharges":
    "До цього бюджету віднесено списання. Спершу перенесіть їх або зупиніть бюджет.",
  "error.budgetPastMonths":
    "Цей бюджет уже враховував минулі місяці. Щоб змінити, що він враховує, зупиніть його й створіть новий.",
  "error.budgetPastMonthsStop":
    "Цей бюджет уже враховував минулі місяці. Натомість зупиніть його.",
  "error.inRequest":
    "Це входить до запиту на відшкодування. Спершу видаліть запит.",
  "error.importInRequest":
    "Частина рядків цього імпорту входить до запиту на відшкодування. Спершу видаліть запит.",
  "error.requestPaid":
    "За цим запитом гроші вже отримано. Спершу скасуйте отримання.",
  "error.moreThanOwed": "Це більше, ніж ще винні.",
  "error.partOfPayback":
    "Це частина більшого відшкодування. Скасуйте відшкодування повністю.",
  "error.markPaymentPaidBack":
    "Натомість позначте платіж за підписку як відшкодований.",
  "error.periodOrder": "Період не може закінчитися раніше, ніж почався.",
  "error.splitLines": "Частини розділеного рядка редагуються по одній.",
  "error.cardCurrency": "Спершу вкажіть валюту картки.",
  "error.unsafePattern":
    "Цей шаблон не можна використати. Спростіть його й спробуйте ще раз.",
  "error.onlyWorkspace":
    "Це ваш єдиний робочий простір. Перш ніж видалити його, створіть інший.",
  "error.onlyMember": "Ви єдиний учасник. Натомість видаліть робочий простір.",
  "error.lastOwner":
    "У робочого простору має бути хоча б один власник. Спершу зробіть власником когось іншого.",
  "error.theyLastOwner":
    "Це єдиний власник спільного робочого простору. Спершу зробіть власником когось іншого.",
  "error.ownAccountDelete": "Не можна видалити власний обліковий запис.",
  "error.ownAccountBlock": "Не можна заблокувати власний обліковий запис.",
  "error.lastAdmin":
    "На сервері має бути хоча б один адміністратор. Спершу призначте адміністратором когось іншого.",
  "error.themeLimit":
    "Можна зберігати до 24 власних тем. Щоб додати нову, видаліть одну з них.",
  "error.contrast":
    "Деяким кольорам бракує контрасту. Виправте їх і збережіть знову.",
  "error.calendarsOff": "Календарі на цьому сервері вимкнено.",
  "error.sessionGone": "Ця сесія вже завершилася.",
  "error.thisSession":
    "Щоб завершити сесію на цьому пристрої, вийдіть з облікового запису.",
  "error.linkExpired":
    "Посилання застаріло або вже використане. Попросіть нове.",
  "error.fileEmpty": "Файл порожній або завеликий.",
  "error.notStatement":
    "Цей файл не схожий на банківську виписку, яку Dues уміє читати.",
  "error.statementRows":
    "У виписці забагато рядків. Вивантажте коротший період.",
  "error.pdfPages":
    "У PDF забагато сторінок (не більше {count}). Вивантажте виписку за коротший період.",
  "error.statementCurrencyCode":
    "Виписка у валюті, якої Dues не знає ({currency}).",
  "error.statementEmpty": "У виписці не знайшлося операцій.",
  "error.statementAccount": "У виписці не знайшлося номера рахунку.",
  "error.statementColumns":
    "У виписці бракує стовпців, потрібних Dues. Вивантажте її знову у звичайному форматі банку.",
  "error.statementQuote": "CSV-файл пошкоджено: лапки не закрито.",
  "error.pictureType": "Підійде зображення PNG, JPEG або WebP.",
  "error.pictureSize": "Зображення завелике.",
  "error.iconType": "Підійде зображення PNG, JPEG, WebP, GIF, ICO або SVG.",
  "error.iconSize": "Зображення більше за 300 КБ.",
  "error.iconWebsite": "Спершу вкажіть сайт сервісу.",
  "error.changedMeanwhile":
    "Поки ви працювали, тут щось змінилося. Оновіть сторінку й спробуйте ще раз.",
  "error.paymentTaken":
    "Цей платіж уже підтверджено для іншого рядка виписки. Виберіть для цього рядка інший.",
  "error.accountCurrency":
    "Картка або рахунок тепер ведеться в {currency}. Перевірте суму й збережіть знову.",
  "error.applied":
    "Зміну збережено, але підтвердження загубилося. Оновіть сторінку, щоб її побачити, і не робіть її ще раз.",
  "error.noRate":
    "Курсу {currency} на {day} немає, тому суму поки не перерахувати.",
  "error.budgetOverlap":
    "З {day} два бюджети враховували б ті самі списання. Зупиніть один із них до цього дня або звузьте його валюти.",
  "error.periodEndRange":
    "Період місяця закінчується між днем, коли він почався ({day}), і кінцем наступного місяця.",
  "error.budgetRunsAgain":
    "Цей бюджет знову діє з {day}, а вже враховані дні лишаються як є. Зупиніть його з місяця, який ще не почався.",
  "error.budgetStopped":
    "Цей бюджет зупинено {day}. Запустіть його знову з цього дня або з пізнішого місяця.",
  "error.budgetStopBegun":
    "Бюджет зупиняється там, де починається один із його місяців, а цей місяць почався {day}. Зупиніть бюджет з місяця, який ще не почався.",
  "error.budgetEnds":
    "У бюджету може бути не більше {count, plural, one {# місяця} few {# місяців} many {# місяців} other {# місяця}} з достроковим кінцем.",
  "error.budgetNoPeriod":
    "У бюджету немає періоду за {month}, який можна закінчити. Спершу задайте суму на цей місяць.",
  "error.repeatDebit":
    "Нагадування можна встановити лише для списання за підписку без прив’язаного платежу.",
  "error.offBudget":
    "Списання, виключене з бюджетів, не може враховуватися в бюджеті.",
  "error.paidBackBudget":
    "Списання, яке хтось відшкодовує, не враховується в бюджетах.",
  "error.balanceTopUp":
    "Поповнення додає кошти на баланс — його не можна оплатити з балансу.",
  "error.balanceCard":
    "В оплати з балансу немає картки — карткою оплачується поповнення.",
  "error.balancePayer":
    "Оплату з балансу відшкодовують через поповнення, а не окремо.",
  "error.balanceBudget":
    "Оплата з балансу не йде в бюджет — туди йде поповнення.",
  "error.balanceLinkedLine":
    "Спочатку відв’яжіть рядок виписки, а потім позначте оплату з балансу.",
  "error.replaceNeeded":
    "Вкажіть підписку, яку замінюєте, щоб записати часткове повернення.",
  "error.replaceKind": "Замінити попередній період може лише нова підписка.",
  "error.replaceAccount":
    "Платіж, який замінюється, належить іншому обліковому запису.",
  "error.replacePaid": "Замінити можна лише оплачений період підписки.",
  "error.replaceOrder":
    "Новий тариф не може починатися раніше за початок замінюваного періоду.",
  "error.replaceEnded":
    "Замінюваний період уже завершився до початку нового тарифу.",
  "error.nothingToRequest": "Запитувати більше нічого.",
  "error.onlyPaid": "Запитати можна лише оплачені списання, які враховуються.",
  "error.nothingOwed":
    "Вибрані списання й повернення коштів нічого не лишають до відшкодування.",
  "error.paysForNothing": "Ці гроші не покривають нічого, що ще винні.",
  "error.requestTotal": "Сума запиту має бути більшою за нуль.",
  "error.statementCurrency":
    "Виписка в {statement}, а рахунок у {account}. Виберіть рахунок у {statement}.",
  "error.accountAmount": "Рахунок у {currency}: введіть лише суму.",
  "error.cardDrawsOn":
    "Ця картка прив’язана до рахунку «{name}» у {currency}, тому списання з неї йдуть у {currency}.",
  "error.cardOtherAccount": "Ця картка прив’язана до іншого рахунку.",
  "error.cardAccountCurrency":
    "З цієї картки списують у {card}, а рахунок у {account}.",
  "error.cardChargedIn":
    "З цієї картки списують у {card}: запишіть, скільки списали в {card}, а ціну в {price} вкажіть як номінал.",
  "error.twoAccounts":
    "Два рахунки з виписки не можна спрямувати в той самий рахунок.",
  "error.wholeLine": "Списанням платежу може бути лише цілий проведений рядок.",
  "error.linkHidden": "Це посилання більше не можна показати. Створіть нове.",
  "error.noPassword": "У цього облікового запису немає пароля.",
  "error.channelLimit":
    "Каналів може бути не більше {count}. Щоб додати новий, видаліть один із них.",
  "error.pushLimit":
    "Пристроїв для push-нагадувань може бути не більше {count}. Щоб додати новий, видаліть один із них.",
  "error.pictureDimensions":
    "Підійде зображення не більше 1024 × 1024 пікселів.",
  "error.stillSaving":
    "Це ще зберігається. Зачекайте трохи й спробуйте знову тут же.",
  "error.unclearSave":
    "Незрозуміло, чи це збереглося. Оновіть сторінку й перевірте, перш ніж робити ще раз.",
  "error.nothingSavedReopen":
    "Нічого не збережено. Закрийте форму й спробуйте знову.",
  "error.periodEndMismatch":
    "Період за {month} має закінчитися {end}, але він починається {start}, а наступний — {next}. Спершу перенесіть його кінець або початок наступного.",
  "error.leftover":
    "Лишається {amount} понад вибране. Виберіть, що ще покрити, або залиште залишок як округлення чи подарунок.",
  "error.nothingLeft": "Залишати нічого: залишку немає.",
  "error.notificationsOff": "Сповіщення на цьому сервері вимкнено.",
  "error.pushOff": "Push-нагадування на цьому сервері вимкнено.",
  "error.channelsOff": "Канали нагадувань на цьому сервері вимкнено.",
  "error.iconsOff": "Завантаження іконок на цьому сервері вимкнено.",
  "error.fxSyncOff": "Завантаження курсів валют на цьому сервері вимкнено.",
  "error.pushTaken": "У цьому браузері нагадування ввімкнув хтось інший.",
  "error.calendarExists":
    "У цього робочого простору вже є посилання на календар. Випустіть його заново.",
  "error.reenterCredentials":
    "Збережені облікові дані не читаються. Введіть їх ще раз.",
  "error.reenterAddress":
    "Збережену адресу не вдається прочитати. Введіть її ще раз.",
  "error.reenterToken": "Для нового сервера введіть токен доступу ще раз.",
  "error.hasDuplicates":
    "З цим платежем як дублікати пов’язані інші записи. Спершу відв’яжіть їх.",
  "error.linkPrimary": "Пов’яжіть запис з основним, а не з іншим дублікатом.",
  "error.networkRead":
    "Не вдалося з’єднатися із сервером. Перевірте підключення й спробуйте ще раз.",
  "error.serverRead": "Сервер не зміг це виконати. Спробуйте пізніше.",
  "error.statementTotals":
    "Не всі операції цієї виписки Т-Банку вдалося прочитати: підсумки не сходяться. Вивантажте CSV на сайті Т-Банку.",
  "error.sberBalances":
    "Не всі операції цієї виписки Сбера вдалося прочитати: вони не сходяться із залишками, указаними у виписці, тому нічого не імпортовано.",
  "error.sberOperation":
    "Не вдалося прочитати операцію від {day} у цій виписці Сбера (рядок {line} її тексту), тому нічого не імпортовано.",
  "error.sberOpening":
    "Суму операції від {day} у цій виписці Сбера (рядок {line} її тексту) можна прочитати двома способами, а вхідний залишок або підсумки виписки, які вирішили б це, не знайдено або вони не сходяться. Нічого не імпортовано.",
  "error.statementPdf":
    "Dues не вміє читати цю PDF-виписку. Вивантажте CSV або XLSX, якщо банк це дозволяє.",
  "error.statementFormat": "У виписці не знайшлося стовпців із датою та сумою.",
  "error.statementUnreadable":
    "Цей файл не читається. Можливо, його пошкоджено.",
  "error.crossOrigin":
    "Сервер відмовив: сторінку відкрито не за налаштованою адресою (DUES_BASE_URL). Відкрийте Dues за цією адресою.",
  "error.channelSecretSize": "Секрет підпису має від 24 до 64 байтів.",
  "error.channelSecretPrefix": "Секрет підпису починається з whsec_.",
  "error.channelAddress":
    "Введіть адресу http або https без імені користувача й пароля.",
  "error.channelTopic": "Лише латинські літери, цифри, - та _.",
  "error.channelTokenAscii":
    "У токені доступу дозволені лише латинські літери, цифри та звичайні знаки.",
  "error.channelChatId": "Чат вказується числом або @іменем.",
  "error.channelBotToken":
    "Це не схоже на токен бота від @BotFather. Скопіюйте його ще раз.",
  "error.channelServerQuery": "В адресі сервера не має бути параметрів запиту.",
  "error.channelWebhook":
    "Вкажіть адресу вебхука (…/api/webhook/<id>) або cloudhook Nabu Casa.",
  "tour.invite.title": "Вітаємо в Dues",
  "tour.invite.body":
    "Коротка прогулянка тими екранами, якими ви справді користуватиметеся. Зупинитися можна будь-коли.",
  "tour.start": "Почати огляд",
  "tour.skip": "Пропустити",
  "tour.prev": "Назад",
  "tour.finish": "Завершити огляд",
  "tour.finishShort": "Готово",
  "tour.close": "Закрити огляд",
  "tour.settings": "Огляд можливостей",
  "tour.settingsHint":
    "Коротка прогулянка головними екранами на ваших власних даних.",
  "tour.again": "Показати огляд",
  "tour.go.overview": "Відкрити «Огляд»",
  "tour.go.spending": "Відкрити «Витрати»",
  "tour.go.subscriptions": "Відкрити «Підписки»",
  "tour.go.service": "Відкрити {name}",
  "tour.go.money": "Відкрити «Гроші»",
  "tour.go.next": "Далі",
  "tour.month.title": "Що входить до суми місяця",
  "tour.month.body":
    "Сюди входять оплачені записи за вирахуванням повернень, які не повернулися на баланс сервісу. Дублікати пропускаємо. Якщо ви платили з цього балансу, у сумі вже враховано поповнення.",
  "tour.spend.title": "Витрати й те, що витратами не є",
  "tour.spend.body":
    "Тут зібрані щоденні витрати й платежі за підписки. Перекази між власними рахунками підсумок не збільшують.",
  "tour.subs.title": "Підписка місяць за місяцем",
  "tour.subs.body":
    "Кольорові відрізки показують, який тариф діяв і скільки часу ви оплатили. Розрив означає перерву в оплаті.",
  "tour.service.title": "Коли чекати наступне списання",
  "tour.service.body":
    "Подивіться на дату поруч зі статусом. Dues очікує наступне списання наприкінці оплаченого періоду.",
  "tour.service.noDueTitle": "Що зараз із цим обліковим записом",
  "tour.service.noDueBody":
    "У цього облікового запису немає очікуваної дати списання. Поруч зі статусом указано режим поновлення.",
  "tour.owed.title": "Що ще має повернутися",
  "tour.owed.body":
    "У «Ще не запитано» лежать ваші платежі за іншу людину, доки ви не надішлете запит. Після запиту сума переходить у «Запитано, не відшкодовано» і чекає на відшкодування.",
  "tour.first.title": "Усе починається із запису",
  "tour.first.body":
    "Якщо підписка вже діє, вкажіть дату останнього платежу. За нею та розрахунковим періодом Dues обчислить, до якого дня вона оплачена.",
  "tour.first.viewerBody":
    "Платежів за підписками поки немає, а ваш доступ тут — лише перегляд. Щойно редактор запише платіж, тут з’явиться сума за місяць.",
  "api.tokens": "Токени доступу",
  "api.tokensHint":
    "Токен діє від імені того, хто його створив, лише в «{workspace}» і лише з наданим доступом.",
  "api.create": "Створити токен",
  "api.none": "Токенів ще немає",
  "api.noneHint": "Створіть токен для агента, скрипту або команди iPhone.",
  "api.optionsFor": "Дії для «{name}»",
  "api.createdTitle": "Збережіть токен",
  "api.secretHint":
    "Його показано лише один раз. Скопіюйте його в надійне місце, перш ніж закрити вікно.",
  "api.editTitle": "Змінити токен",
  "api.regenerate": "Перевипустити",
  "api.regenerateTitle": "Перевипустити «{name}»?",
  "api.regenerateHint":
    "{prefix} одразу перестане працювати. Усьому, що його використовує, знадобиться новий токен.",
  "api.regenerateHintOff":
    "З новим секретом токен знову ввімкнеться. Усьому, що використовувало {prefix}, знадобиться новий токен.",
  "api.disable": "Вимкнути",
  "api.enable": "Увімкнути",
  "api.disabled": "Вимкнено",
  "api.disabledToast": "Токен «{name}» вимкнено",
  "api.enabledToast": "Токен «{name}» увімкнено",
  "api.disableTitle": "Вимкнути «{name}»?",
  "api.disableHint":
    "Токен перестане працювати, і ввімкнути його знову зможе лише {name}.",
  "api.itsMaker": "той, хто його створив",
  "api.deleted": "Токен «{name}» видалено",
  "api.deleteTitle": "Видалити «{name}»?",
  "api.deleteHint":
    "Усе, що використовує {prefix}, одразу втратить доступ. Це не можна скасувати.",
  "api.orphaned":
    "Токен «{name}» створено після вашого виходу, тому видалити його не вдалося. Видаліть його в розділі «API й агенти» того робочого простору.",
  "api.lastUsed": "останнє використання: {when}",
  "api.neverUsed": "ще не використовувався",
  "api.col.key": "Ключ",
  "api.col.lastUsed": "Використано",
  "api.col.actions": "Дії",
  "api.unused": "Не використовувався",
  "api.by": "автор: {name}",
  "api.expires": "діє до {date}",
  "api.expired": "термін дії минув {date}",
  "api.noExpiry": "безстроковий",
  "api.access": "Доступ",
  "api.access.read": "Лише читання",
  "api.access.agent": "Читання й запис",
  "api.access.statements": "Виписки",
  "api.access.readHint": "Бачить журнал, нічого не змінює.",
  "api.access.agentHint":
    "Додає й змінює записи. Нічого не видаляє й не керує простором.",
  "api.access.statementsHint":
    "Лише завантажує виписки, додає операції та бачить список рахунків.",
  "api.scope.read": "read",
  "api.scope.write": "write",
  "api.scope.statements": "statements",
  "api.expiry": "Термін дії",
  "api.expiry.30": "Через 30 днів",
  "api.expiry.90": "Через 90 днів",
  "api.expiry.365": "Через рік",
  "api.expiry.never": "Безстроково",
  "api.expiryNeverHint":
    "Безстроковий токен діє, доки його не видалять. За можливості встановлюйте термін дії.",
  "api.createTitle": "Новий токен доступу",
  "api.createHint":
    "Токен буде показано лише один раз, одразу після створення.",
  "api.name": "Назва",
  "api.namePlaceholder": "Наприклад, Claude Code на моєму ноутбуці",
  "api.createSubmit": "Створити токен",
  "api.copy": "Копіювати",
  "api.copyToken": "Копіювати токен",
  "api.done": "Готово",
  "api.connect": "Під’єднати",
  "api.client": "До чого під’єднати",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Інші клієнти MCP",
  "api.client.script": "Скрипти",
  "api.client.iphone": "iPhone",
  "api.guide.token": "Створіть токен із правами «{access}».",
  "api.guide.tokenAsk":
    "Створювати токени й підключати агентів можуть лише власник і редактори цього робочого простору.",
  "api.createFor": "Токен для {client}",
  "api.guide.claude.add": "Додайте Dues у терміналі:",
  "api.guide.claude.check":
    "У Claude Code виконайте /mcp, виберіть «dues» і увійдіть у Dues у браузері, що відкриється:",
  "api.guide.cursor.add": "Додайте Dues у ~/.cursor/mcp.json:",
  "api.guide.cursor.check":
    "У Settings → MCP натисніть Connect біля «dues» і увійдіть у Dues.",
  "api.guide.codex.add": "Додайте Dues у терміналі:",
  "api.guide.mcp.url":
    "Додайте віддалений сервер MCP (Streamable HTTP) за адресою:",
  "api.guide.mcp.header": "Решта передає токен у заголовку:",
  "api.guide.mcp.oauth":
    "Клієнти з підтримкою OAuth самі відкриють Dues у браузері для входу.",
  "api.guide.script.try": "Запишіть токен у DUES_TOKEN і спробуйте:",
  "api.guide.script.docs":
    "У файлі OpenAPI нижче описано всі виклики, доступні з токеном.",
  "api.guide.iphone.url": "URL:",
  "api.reference": "Довідка",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Усі операції, доступні з токеном, із вхідними й вихідними даними.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint":
    "Короткий посібник для агентів: як під’єднатися та яких правил дотримуватися.",
  "api.copyUrl": "Копіювати адресу",
  "api.copySnippet": "Копіювати",
  "api.client.chat": "claude.ai і ChatGPT",
  "api.guide.claude.token":
    "На машині без браузера запишіть токен у DUES_TOKEN і додайте Dues так:",
  "api.guide.codex.login": "Увійдіть у Dues у браузері, що відкриється:",
  "api.guide.codex.token":
    "На машині без браузера запишіть токен у DUES_TOKEN і додайте Dues так:",
  "api.guide.cursor.token":
    "Щоб під’єднатися токеном, запишіть його в DUES_TOKEN і додайте поруч із «url»:",
  "api.guide.chat.public":
    "claude.ai і ChatGPT під’єднуються зі своїх серверів, тому Dues має бути доступний за публічною адресою з HTTPS.",
  "api.guide.chat.notPublic":
    "claude.ai і ChatGPT під’єднуються зі своїх серверів і не дістануться до {origin}. Для них потрібна публічна адреса з HTTPS.",
  "api.guide.chat.add":
    "Додайте власний конектор із цим URL: у claude.ai — у Settings → Connectors, у ChatGPT — у Settings → Apps з увімкненим режимом розробника.",
  "api.guide.chat.signIn":
    "Увійдіть у Dues, коли попросять, і виберіть робочий простір, до якого дати доступ.",
  "api.apps": "Під’єднані застосунки",
  "api.appsHint":
    "Застосунки, що увійшли в {workspace}. Кожен діє від імені того, хто його під’єднав.",
  "api.appsNone": "Застосунків поки немає",
  "api.appsNoneHint": "Додайте Dues у MCP-клієнт за адресою та увійдіть.",
  "api.appUnnamed": "Застосунок без назви",
  "api.appBy": "під’єднав(-ла) {name}",
  "api.appByYou": "під’єднали ви",
  "api.appRevoke": "Від’єднати",
  "api.appRevokeFor": "Від’єднати {name}",
  "api.appRevokeTitle": "Від’єднати «{name}»?",
  "api.appRevokeHint":
    "Він одразу втратить доступ до цього робочого простору. Щоб користуватися ним знову, під’єднайте його заново із застосунку.",
  "api.appRevoked": "«{name}» від’єднано",
  "oauth.title": "Під’єднання застосунку",
  "oauth.subtitle":
    "Він діятиме від вашого імені в одному робочому просторі з доступом, який ви виберете.",
  "oauth.unnamed": "Застосунок без назви",
  "oauth.unverified": "назву не перевірено",
  "oauth.publishedAt": "Опубліковано на {host}",
  "oauth.returnsTo": "Поверне на",
  "oauth.workspace": "Робочий простір",
  "oauth.viewerOnly":
    "У цьому робочому просторі ви можете лише переглядати, тож застосунок зможе лише читати.",
  "oauth.noWorkspace":
    "У вас поки немає робочого простору, який можна під’єднати.",
  "oauth.noAccess":
    "Ваша роль у жодному робочому просторі не дозволяє дати те, що просить застосунок.",
  "oauth.noScopes":
    "Dues не може надати доступ, який просить цей застосунок. Натисніть «Скасувати», перевірте налаштування застосунку й підключіть його знову.",
  "oauth.deny": "Скасувати",
  "oauth.allow": "Дозволити",
  "oauth.signedInAs":
    "Ви ввійшли як {name}. Від’єднати застосунок можна будь-коли в Налаштуваннях → API й агенти.",
  "oauth.returning":
    "Повертаємо вас на {host}. Якщо нічого не відбувається, поверніться в застосунок самі.",
  "oauth.denied": "Застосунок не під’єднано. Цю вкладку можна закрити.",
  "oauth.error.title": "Не вдалося під’єднати застосунок",
  "oauth.error.invalid":
    "Застосунок надіслав запит, який Dues не може прийняти. Почніть під’єднання заново із застосунку й перевірте, що адреса закінчується на /mcp.",
  "oauth.error.expired":
    "Термін дії запиту минув. Почніть під’єднання заново із застосунку.",
  "oauth.error.switched":
    "Після відкриття цієї сторінки в цьому браузері до Dues увійшов хтось інший, тому нічого не дозволено. Почніть під’єднання заново із застосунку.",
  "oauth.error.unavailable":
    "Dues не відповів. Перевірте з’єднання й почніть заново із застосунку.",
  "oauth.error.failed":
    "Не вдалося під’єднати застосунок. Спробуйте ще раз або почніть заново із застосунку.",
  "oauth.openDues": "Відкрити Dues",
  "settings.section.api": "API й агенти",
  "settings.section.apiHint":
    "Дозвольте Claude, Codex, Cursor або скрипту читати й додавати записи в цьому просторі.",
  "agents.statementsMoved":
    "Токени для завантаження виписок із телефона або скрипту — у розділі",
  "settings.section.notifications": "Сповіщення",
  "settings.section.notificationsHint":
    "Нагадування про поновлення на телефоні й комп’ютері.",
  "notify.unavailable":
    "На цьому сервері сповіщення вимкнено. Адміністратор може їх увімкнути (DUES_PUSH).",
  "notify.thisDevice": "Цей пристрій",
  "notify.onTitle": "Нагадування ввімкнено",
  "notify.onHint": "Цей пристрій отримує нагадування про поновлення.",
  "notify.offTitle": "Нагадування вимкнено",
  "notify.offHint": "Увімкніть, щоб дізнаватися про поновлення заздалегідь.",
  "notify.turnOn": "Увімкнути",
  "notify.turnOff": "Вимкнути",
  "notify.turnedOn": "Нагадування для цього пристрою ввімкнено",
  "notify.turnedOff": "Нагадування для цього пристрою вимкнено",
  "notify.enableFailed":
    "Не вдалося ввімкнути нагадування в цьому браузері. Спробуйте ще раз.",
  "notify.test": "Надіслати тест",
  "notify.testShort": "Тест",
  "notify.testSent": "Тест надіслано. Він має надійти за кілька секунд.",
  "notify.testFailed": "Служба push-сповіщень не прийняла тест",
  "notify.testGone":
    "Цей пристрій більше не приймає сповіщень. Увімкніть їх знову на ньому.",
  "notify.insecure":
    "Для сповіщень потрібне захищене з’єднання. Відкрийте Dues за адресою https://.",
  "notify.unsupported":
    "Цей браузер не отримує сповіщень. Скористайтеся Chrome, Edge, Firefox або Safari.",
  "notify.denied":
    "Сповіщення для Dues заблоковано. Дозвольте їх у налаштуваннях браузера для цього сайту й перезавантажте сторінку.",
  "notify.deniedIos":
    "Сповіщення для Dues заблоковано. Дозвольте їх у меню «Параметри → Сповіщення → Dues».",
  "notify.install.title": "Додайте Dues на початковий екран",
  "notify.install.hint":
    "На iPhone та iPad нагадування надходять у застосунок Dues на початковому екрані.",
  "notify.install.share": "У Safari натисніть «Поширити»",
  "notify.install.add": "Виберіть «На початковий екран»",
  "notify.install.open":
    "Відкрийте Dues із початкового екрана й увімкніть нагадування",
  "notify.reminders": "Нагадування",
  "notify.remindersHint":
    "Одна добірка на день, лише коли є про що нагадати. Без повторів.",
  "notify.ahead": "Нагадувати заздалегідь",
  "notify.aheadHint": "Перед кожним поновленням.",
  "notify.ahead.none": "Не нагадувати",
  "notify.ahead.days":
    "{count, plural, one {# день} few {# дні} many {# днів} other {# дня}}",
  "notify.onTheDay": "У день поновлення",
  "notify.onTheDayHint": "Коли поновлення припадає на сьогодні.",
  "notify.overdue": "Прострочені поновлення",
  "notify.overdueHint":
    "Один раз, коли строк минув, а поновлення ще не записано.",
  "notify.time": "Час",
  "notify.timeHint":
    "Коли надходить добірка. «Як на пристрої» використовує часовий пояс останнього пристрою з нагадуваннями, на якому ви відкривали Dues.",
  "notify.details": "Назви й суми",
  "notify.detailsHint":
    "Відображаються на екрані блокування. Якщо вимкнено: «Dues · 2 поновлення незабаром».",
  "notify.workspaces": "Робочі простори",
  "notify.workspacesHint":
    "З яких робочих просторів надходитимуть нагадування.",
  "notify.devices": "Пристрої",
  "notify.devicesHint":
    "Куди надходять нагадування. Якщо вийти з Dues на пристрої, він більше їх не отримуватиме.",
  "notify.remove": "Вилучити",
  "notify.deviceRemoved": "Пристрій вилучено",
  "notify.addedOn": "Додано {date}",
  "notify.lastDelivered": "востаннє доставлено: {when}",
  "notify.failing":
    "{count, plural, =1 {Не вдалося доставити останнє сповіщення} one {Не доставлено # сповіщення} few {Не доставлено # сповіщення} many {Не доставлено # сповіщень} other {Не доставлено # сповіщення}}",
  "notify.pushOff":
    "Push-сповіщення на сервері вимкнено. Канали нижче працюють.",
  "channels.title": "Канали",
  "channels.hint":
    "Та сама щоденна добірка в ntfy, Telegram, Home Assistant або через будь-який вебхук. Працює без HTTPS та в будь-якому браузері.",
  "channels.add": "Додати канал",
  "channels.addTitle": "Додавання каналу",
  "channels.addHint":
    "Сюди Dues надсилатиме лише щоденну добірку в час, заданий у розділі «Нагадування».",
  "channels.editTitle": "Редагувати «{name}»",
  "channels.addSubmit": "Додати й надіслати тест",
  "channels.saveTurnOn": "Зберегти й увімкнути",
  "channels.kind": "Куди надсилати",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint": "Застосунок ntfy через ntfy.sh або власний сервер",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Повідомлення від вашого бота",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint": "Запустити домашню автоматизацію",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "Підписаний JSON для n8n, Zapier або вашого коду",
  "channels.name": "Назва",
  "channels.savedSecret": "Збережено. Залиште поле порожнім, щоб не змінювати.",
  "channels.privacyDetails":
    "Нагадування з назвами сервісів і сумами надходитимуть до {service}. Джерело: {count, plural, one {# робочий простір} few {# робочі простори} many {# робочих просторів} other {# робочого простору}}. Щоб надсилати лише кількість, вимкніть «Назви й суми» в розділі «Нагадування».",
  "channels.privacyQuiet":
    "До {service} надходитиме лише кількість найближчих поновлень, оскільки «Назви й суми» вимкнено.",
  "channels.test": "Тест",
  "channels.sendTest": "Надіслати тест",
  "channels.testSent": "Тест надіслано",
  "channels.testFailed": "Не вдалося надіслати тест",
  "channels.addedTested": "Канал додано. Тест надіслано.",
  "channels.addedFailed": "Канал додано, але надіслати тест не вдалося",
  "channels.toggle": "Надсилати нагадування в «{name}»",
  "channels.optionsFor": "Дії для «{name}»",
  "channels.edit": "Редагувати",
  "channels.remove": "Вилучити",
  "channels.removeTitle": "Вилучити «{name}»?",
  "channels.removeHint":
    "Нагадування більше не надходитимуть на цей канал. Його токени буде видалено.",
  "channels.removed": "Канал «{name}» вилучено",
  "channels.rotate": "Новий ключ підпису",
  "channels.rotateTitle": "Створити новий ключ підпису?",
  "channels.rotateHint":
    "Старий ключ одразу перестане діяти. Укажіть новий на стороні отримувача.",
  "channels.secretTitle": "Ключ підпису",
  "channels.secretHint":
    "Показується лише один раз. Ним отримувач перевіряє заголовок webhook-signature (Standard Webhooks).",
  "channels.copySecret": "Копіювати ключ підпису",
  "channels.reenter":
    "Сервер більше не може прочитати збережені дані цього каналу. Введіть адресу, токен або тему знову.",
  "channels.changedElsewhere":
    "Канал уже змінено. Відкрийте його знову, щоб редагувати.",
  "channels.attention": "Потребує уваги",
  "channels.off": "Вимкнено",
  "channels.lastSent": "Останнє надсилання: {when}",
  "channels.neverSent": "Ще нічого не надіслано",
  "channels.paused.failing":
    "Призупинено після кількох невдалих спроб. Виправте налаштування, а тоді ввімкніть канал.",
  "channels.paused.reset":
    "Призупинено для захисту облікового запису. Вмикайте канал, лише якщо впізнаєте отримувача й довіряєте йому.",
  "channels.paused.secrets":
    "Сервер більше не може прочитати токен. Увімкніть канал, щоб ввести токен знову.",
  "channels.error.unauthorized": "Токен або пароль відхилено",
  "channels.error.forbidden": "Немає дозволу надсилати сюди",
  "channels.error.not_found": "Не знайдено: перевірте адресу, тему або чат",
  "channels.error.rejected": "Сервіс відхилив повідомлення ({status})",
  "channels.error.rate_limited":
    "Забагато повідомлень. Спробуємо ще раз пізніше",
  "channels.error.server_error": "Помилка сервісу ({status})",
  "channels.error.network": "Не вдалося під’єднатися",
  "channels.error.timeout": "Відповідь не надійшла вчасно",
  "channels.error.private_address":
    "Адреса в приватній мережі. Адміністратор може дозволити її через DUES_CHANNEL_PRIVATE_NETWORKS",
  "channels.error.insecure": "Для адреси в інтернеті використовуйте https",
  "channels.error.redirect":
    "Адреса перенаправляє на іншу. Укажіть кінцеву адресу",
  "channels.error.secrets_unreadable": "Не вдалося прочитати збережений токен",
  "channels.error.conflict": "Бот уже використовується деінде",
  "channels.ntfy.server": "Сервер",
  "channels.ntfy.serverHint": "ntfy.sh або адреса вашого сервера ntfy.",
  "channels.ntfy.topic": "Тема",
  "channels.ntfy.topicHint": "Підпишіться на цю тему в застосунку ntfy.",
  "channels.ntfy.topicPublicHint":
    "На ntfy.sh тему може читати кожен, хто знає її назву. Залиште цю довгу випадкову назву й підпишіться на тему в застосунку ntfy.",
  "channels.ntfy.generate": "Нова назва",
  "channels.ntfy.token": "Токен доступу",
  "channels.ntfy.tokenHint":
    "Якщо сервер або тема вимагають авторизації: tk_… з вашого облікового запису ntfy або user:password.",
  "channels.ntfy.removeToken": "Вилучити",
  "channels.ntfy.priority": "Пріоритет",
  "channels.ntfy.priority.1": "Найнижчий",
  "channels.ntfy.priority.2": "Низький",
  "channels.ntfy.priority.3": "Звичайний",
  "channels.ntfy.priority.4": "Високий",
  "channels.ntfy.priority.5": "Найвищий",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Токен бота",
  "channels.telegram.tokenHint":
    "Створіть бота через @BotFather і вставте виданий токен. Він зберігається на сервері.",
  "channels.telegram.chat": "Чат",
  "channels.telegram.chatHint":
    "Надішліть боту /start або додайте його до групи, а потім натисніть «Знайти».",
  "channels.telegram.find": "Знайти",
  "channels.telegram.pick":
    "Виберіть чат, з якого нещодавно писали боту @{bot}.",
  "channels.telegram.none":
    "За останню добу бот @{bot} не отримав повідомлень. Надішліть йому /start і знову натисніть «Знайти».",
  "channels.telegram.lookupFailed": "Не вдалося отримати дані з Telegram",
  "channels.telegram.webhookSet":
    "Для цього бота налаштовано вебхук, тож його повідомлення надходять в інше місце. Створіть окремого бота для Dues.",
  "channels.telegram.type.private": "Особистий",
  "channels.telegram.type.group": "Група",
  "channels.telegram.type.supergroup": "Група",
  "channels.telegram.type.channel": "Канал",
  "channels.telegram.thread": "ID теми",
  "channels.telegram.threadHint":
    "Необов’язково. Потрібно для теми в групі-форумі.",
  "channels.ha.url": "Адреса вебхука",
  "channels.ha.urlHint":
    "Візьміть з автоматизації з тригером Webhook: …/api/webhook/<id>. Home Assistant повертає OK навіть для невідомого ID, тож після тесту перевірте, чи спрацювала автоматизація. Якщо Dues поза домашньою мережею, використайте cloudhook Nabu Casa або вимкніть «Лише доступ із локальної мережі».",
  "channels.ha.example": "Приклад автоматизації",
  "channels.webhook.url": "Адреса",
  "channels.webhook.urlHint":
    "Dues надсилає POST-запит із JSON. Адреси в інтернеті мають використовувати https.",
  "channels.webhook.secret": "Ключ підпису",
  "channels.webhook.secretHint":
    "Залиште поле порожнім, щоб створити ключ, або вставте власний ключ whsec_….",
  "channels.webhook.example": "Що надсилає Dues",
  "calendar.title": "Календар",
  "calendar.hint":
    "Поновлення в Apple Calendar, Google Calendar, Outlook чи іншому застосунку, що підтримує підписку на календар за адресою.",
  "calendar.unavailable": "Підписка на календар тут недоступна.",
  "calendar.off": "Посилання на календар відсутнє",
  "calendar.issued": "Посилання створено {date}",
  "calendar.notFetched": "ще не завантажували",
  "calendar.fetched": "останнє завантаження: {client}, {when}",
  "calendar.client.apple": "Apple Calendar",
  "calendar.client.google": "Google Calendar",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Застосунок календаря",
  "calendar.create": "Створити посилання",
  "calendar.created": "Посилання на календар створено",
  "calendar.options": "Дії з посиланням на календар",
  "calendar.reissue": "Замінити посилання",
  "calendar.reissueTitle": "Замінити посилання на календар?",
  "calendar.reissueText":
    "Чинне посилання одразу перестане діяти в усіх застосунках, які його використовують. Підпишіться знову за новим посиланням.",
  "calendar.reissued": "Нове посилання на календар створено",
  "calendar.turnOff": "Вимкнути",
  "calendar.turnOffTitle": "Вимкнути посилання на календар?",
  "calendar.turnOffText":
    "Застосунки календаря більше не отримуватимуть оновлень, але збережуть останню копію. Видаліть календар також із них.",
  "calendar.turnedOff": "Посилання на календар вимкнено",
  "calendar.amounts": "Суми",
  "calendar.amountsHint": "У заголовках і примітках до подій.",
  "calendar.language": "Мова",
  "calendar.savedLater":
    "Збережено. Зміни з’являться в застосунках календаря під час наступного оновлення.",
  "calendar.apple": "Apple Calendar",
  "calendar.google": "Google Calendar",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (робота або навчання)",
  "calendar.copy": "Копіювати посилання",
  "calendar.googleCopied": "Посилання скопійовано",
  "calendar.copyFailed":
    "Не вдалося скопіювати посилання. Скопіюйте його вручну й вставте в Google Calendar.",
  "calendar.googlePaste":
    "У Google Calendar вставте посилання в поле «URL-адреса календаря» й виберіть «Додати календар».",
  "calendar.shownOnce":
    "Показується один раз. Збережіть посилання в менеджері паролів, якщо додаватимете календар до інших застосунків. Нове посилання замінить старе всюди.",
  "calendar.done": "Готово",
  "calendar.local":
    "Google, Outlook, Fastmail та iCloud завантажують календарі зі своїх серверів і не мають доступу до {host}. Apple Calendar на Mac («На моєму Mac») або iPhone в цій мережі може під’єднатися.",
  "calendar.insecure":
    "На {host} немає https. Посилання передається незашифрованим, і Google та Outlook можуть його відхилити.",
  "calendar.howTitle": "Варто знати",
  "calendar.how.overview":
    "Це огляд, а не нагадування. Нагадування налаштовуються на цій сторінці. Для кожної підписки показано наступне поновлення. Записані поновлення залишаються у своєму дні протягом місяця.",
  "calendar.how.refresh":
    "Apple Calendar перевіряє оновлення раз на кілька годин. Google Calendar та Outlook можуть чекати добу чи довше, тому зміни там видно із затримкою.",
  "calendar.how.public":
    "Google, Outlook, Fastmail і Apple Calendar в iCloud завантажують календар зі своїх серверів, тому Dues має бути доступним з інтернету. «На моєму Mac» та iPhone також працюють у домашній мережі.",
  "calendar.how.privacy":
    "Посилання — це пароль до календаря. Застосунок календаря та його постачальник бачать вміст подій: назви, а також суми, якщо їх увімкнено.",
  "install.title": "Установіть застосунок",
  "install.hint":
    "Dues відкривається в окремому вікні й надсилає нагадування про поновлення.",
  "install.action": "Установити",
  "install.done": "Dues установлено",
  "install.ios": "У Safari натисніть «Поширити», а тоді «На початковий екран».",
  "install.macSafari": "У Safari виберіть «Файл → Додати на Dock».",
  "install.menu":
    "У меню браузера виберіть «Установити застосунок» або «Додати на початковий екран».",
  "settings.section.security": "Обліковий запис",
  "settings.section.securityHint":
    "Ваш профіль, способи входу й активні сеанси.",
  "settings.mode": "Режим",
  "settings.modeHint": "Системний режим відповідає налаштуванням пристрою.",
  "settings.effects": "Ефекти",
  "settings.effectsHint":
    "Анімований шовк і рухомий знак на сторінці огляду. Вимкніть, щоб заощадити заряд.",
  "theme.forDark": "Темна тема",
  "theme.forLight": "Світла тема",
  "theme.create": "Створити тему",
  "theme.edit": "Редагувати тему",
  "theme.import": "Імпортувати тему",
  "theme.export": "Експортувати тему",
  "theme.duplicate": "Дублювати",
  "theme.preview": "Попередній перегляд",
  "theme.contrastFailed": "Недостатній контраст",
  "theme.contrastOk": "Контраст перевірено",
  "theme.invalidFile": "Цей файл не є темою Dues",
  "theme.tooLarge": "Розмір файлу теми не може перевищувати 16 КБ",
  "theme.group.surfaces": "Поверхні",
  "theme.group.text": "Текст",
  "theme.group.accent": "Акцент",
  "theme.group.status": "Статуси",
  "theme.group.charts": "Діаграми",
  "theme.role.background": "Тло",
  "theme.role.surface": "Поверхня",
  "theme.role.raised": "Піднята поверхня",
  "theme.role.popover": "Меню",
  "theme.role.border": "Лінії",
  "theme.role.controlBorder": "Рамка елементів керування",
  "theme.role.text": "Текст",
  "theme.role.secondaryText": "Другорядний текст",
  "theme.role.mutedText": "Приглушений текст",
  "theme.role.primary": "Кнопки",
  "theme.role.onPrimary": "Текст на кнопках",
  "theme.role.accent": "Акцент",
  "theme.role.onAccent": "Текст на акценті",
  "theme.role.focus": "Контур фокуса",
  "theme.role.positive": "Позитив",
  "theme.role.negative": "Негатив",
  "theme.role.warning": "Застереження",
  "theme.role.chart1": "Діаграма 1",
  "theme.role.chart2": "Діаграма 2",
  "theme.role.chart3": "Діаграма 3",
  "theme.role.chart4": "Діаграма 4",
  "theme.role.chart5": "Діаграма 5",
  "catalog.search": "Знайти популярний сервіс…",
  "catalog.none": "Сервісу немає в каталозі. Заповніть поля нижче.",
  "catalog.group": "Популярні сервіси",
  "nav.money": "Гроші",
  "money.title": "Гроші",
  "money.subtitle":
    "Картки, якими ви платите, і витрати, які вам відшкодовують.",
  "money.tab.reimbursements": "Відшкодування",
  "money.tab.methods": "Картки й рахунки",
  "money.emptyTitle": "Ведіть облік витрат, які вам відшкодовують",
  "money.emptyBody":
    "Додайте платника, наприклад батьків, роботодавця чи партнера, і позначте підписки або разові платежі, які він покриває. Dues збере витрати для запиту й покаже, скільки вже відшкодовано.",
  "money.addParty": "Додати платника",
  "money.partyHint": "Запити в {currency}",
  "money.owed": "Запитано, не відшкодовано",
  "money.gotPayback": "Отримано відшкодування",
  "money.paybackApplied":
    "{amount} зараховано в рахунок відшкодування. Запити: {count, plural, one {#} few {#} many {#} other {#}}",
  "money.amountReceived": "Отримано",
  "money.coversTitle": "Що покривають ці гроші",
  "money.chosen": "Вибрано",
  "money.chooseAll": "Вибрати все",
  "money.openRequests": "Відкриті запити",
  "money.paysAll": "відшкодовано повністю",
  "money.paysPart": "на суму {amount}",
  "money.notReached": "суми не вистачило",
  "money.newRequest": "новий запит, відшкодовано",
  "money.newRequestPart": "новий запит, відшкодовано частково",
  "money.notReachedHint":
    "Списання, на які не вистачило грошей, залишаться в розділі «Ще не запитано».",
  "money.withRefunds": "Повернень коштів: {count}",
  "money.noRate": "немає курсу",
  "money.chooseWhat": "Виберіть, що покривають ці гроші.",
  "money.keepLeftover": "Залишити {amount} як округлення або подарунок",
  "money.keepLeftoverHint":
    "Ця сума перевищує вибрані витрати. Якщо вона покриває щось іще, виберіть це вище.",
  "money.staysOwed": "Ще до сплати:",
  "money.alreadyPaid": "Уже відшкодовано",
  "money.partOf": "{amount} загалом",
  "money.keptShort": "Залишено: {amount}",
  "money.undoPayback": "Скасувати це відшкодування",
  "money.undoPaybackBody":
    "Суму {amount}, отриману {date}, більше не буде зараховано за такі витрати:",
  "money.undoRemovesRequest":
    "Якщо на той момент створеним запитом від {date} ще не поділилися й за ним не надходили інші гроші, запит буде видалено, а його списання повернуться до розділу «Ще не запитано».",
  "money.choiceChanged":
    "Деякі вибрані витрати вже відшкодовано або додано до запиту ({count}).",
  "money.dropGone": "Вилучити з вибору",
  "money.undoKeepsShared":
    "Створений запит від {date} залишиться, бо платник може бачити його за посиланням. Він знову буде відкритим.",
  "money.undo": "Скасувати",
  "money.undoKept":
    "Разом із сумою {amount}, яку ви залишили як округлення або подарунок.",
  "money.paybackUndone": "Відшкодування скасовано",
  "money.paybackUndoneKept":
    "Відшкодування скасовано. Запит збережено, бо ним поділилися або відшкодування надійшло іншим способом.",
  "money.comingRenewals":
    "Очікується: {count, plural, one {# поновлення} few {# поновлення} many {# поновлень} other {# поновлення}}. Наступне — {date}:",
  "money.toRequest": "Ще не запитано",
  "money.requestCount": "Запросити ({count})",
  "money.nothingToRequest": "Немає нових витрат для запиту.",
  "money.requests": "Запити",
  "money.requestOf": "Запит від {date}",
  "money.items":
    "{count, plural, one {# списання} few {# списання} many {# списань} other {# списання}}",
  "money.settled": "Відшкодовано",
  "money.outstanding": "Ще до сплати",
  "money.receivedOn": "Отримано {date}",
  "money.markReceived": "Позначити як отримане",
  "money.received": "Дата отримання",
  "money.copied": "Скопійовано",
  "money.shareTotal": "Усього",
  "money.requested": "Запит створено",
  "money.notePlaceholder": "Банківський переказ, готівка…",
  "money.partyDialogHint": "Хто відшкодовує частину ваших витрат.",
  "money.partyNamePlaceholder": "Батьки",
  "money.methodPlaceholder": "Картка або рахунок",
  "money.createMethod": "Додати «{name}»",
  "money.noMethod": "Не вказано",
  "money.partyPlaceholder": "Ніхто",
  "money.createParty": "Додати платника «{name}»",
  "money.archivedParties": "В архіві",
  "money.partyArchived":
    "Платник «{name}» в архіві. Виберіть його в розділі «В архіві».",
  "money.nameArchived": "Платник «{name}» уже є в архіві.",
  "money.nameArchivedRename":
    "Платник «{name}» уже є в архіві. Виберіть інше ім’я.",
  "money.archivedPayers": "Платники в архіві · {count}",
  "money.restorePayer": "Відновити: {name}",
  "money.partyArchivedDone": "Платника «{name}» архівовано",
  "money.partyRestored": "Платника «{name}» відновлено",
  "money.partyArchivedBadge": "В архіві",
  "money.methodArchivedBadge": "В архіві",
  "money.methodArchived":
    "Ця картка або рахунок в архіві й не пропонується для нових списань.",
  "money.noParty": "Ніхто",
  "money.paidWith": "Чим сплачено",
  "money.reimbursedBy": "Хто відшкодовує",
  "money.defaultMethod": "Типова картка",
  "money.accountPartyHint":
    "Нові списання цього облікового запису буде позначено для запиту на відшкодування.",
  "money.setMethod": "Картка",
  "money.addMethod": "Додати картку або рахунок",
  "money.kindLabel": "Тип",
  "money.institution": "Банк",
  "money.last4": "Останні 4 цифри",
  "money.kind.card": "Картка",
  "money.kind.bank": "Банківський рахунок",
  "money.kind.cash": "Готівка",
  "money.kind.wallet": "Гаманець",
  "money.kind.crypto": "Криптовалюта",
  "money.kind.other": "Інше",
  "money.payments":
    "{count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "money.allTimeShort": "усі",
  "money.unknownMethod": "Картку не вказано",
  "money.unknownMethodHint":
    "Без картки: {count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
  "money.owesYou": "Має відшкодувати: {name}",
  "money.requestedShort": "запитано",
  "money.toRequestShort": "до запиту",
  "settings.title": "Налаштування",
  "settings.general": "Загальні",
  "settings.reportingCurrency": "Валюта звітів",
  "settings.reportingCurrencyHint":
    "У підсумках і діаграмах кожен платіж перераховується за курсом на дату платежу.",
  "settings.timeZone": "Часовий пояс",
  "settings.timeZoneHint": "Визначає, коли для поновлень настає «сьогодні».",
  "settings.appearance": "Вигляд",
  "settings.rates": "Курси валют",
  "settings.ratesHint":
    "Банк Росії для RUB, Європейський центральний банк для інших пар. Оновлення кожні 6 годин.",
  "settings.ratesSync": "Оновити зараз",
  "settings.ratesSynced": "Курси оновлено (нових: {count})",
  "settings.data": "Дані",
  "settings.exportHint":
    "Повна резервна копія у форматі JSON для імпорту в будь-яку інсталяцію Dues.",
  "settings.importHint":
    "Імпортуйте резервну копію Dues. Наявні записи збережуться без змін.",
  "settings.importPreview":
    "Буде додано: {payments, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}, {accounts, plural, one {# обліковий запис} few {# облікові записи} many {# облікових записів} other {# облікового запису}}, {services, plural, one {# сервіс} few {# сервіси} many {# сервісів} other {# сервісу}}. Уже є: {skipped}.",
  "settings.imported": "Імпорт завершено",
  "settings.importInvalid": "Деякі записи з цього файлу не можна імпортувати.",
  "settings.security": "Безпека",
  "settings.changePassword": "Змінити пароль",
  "settings.currentPassword": "Поточний пароль",
  "settings.newPassword": "Новий пароль",
  "settings.passwordChanged": "Пароль змінено. Інші сеанси завершено.",
  "settings.signedInAs": "Ви ввійшли як {email}",
  "auth.signIn": "Увійти",
  "auth.email": "Електронна пошта",
  "auth.password": "Пароль",
  "auth.failed": "Неправильна адреса електронної пошти або пароль",
  "auth.welcome": "Раді бачити вас знову",
  "auth.welcomeHint": "Увійдіть, щоб переглянути свої записи.",
  "auth.withPasskey": "Увійти з ключем доступу",
  "auth.withPassword": "Увійти з паролем",
  "auth.or": "або",
  "auth.passkeyFailed":
    "Ключ доступу не прийнято. Спробуйте ще раз або скористайтеся паролем.",
  "auth.tooMany": "Забагато спроб. Зачекайте хвилину й спробуйте ще раз.",
  "auth.unavailable": "Сервер не відповів. Спробуйте ще раз за мить.",
  "security.profile": "Профіль",
  "security.profileHint": "Ваше ім’я та ім’я користувача для входу.",
  "security.editProfile": "Редагувати профіль",
  "security.since": "з {date}",
  "security.signIn": "Способи входу",
  "security.signInHint":
    "Ключ доступу дає змогу ввійти через Face ID, Touch ID або ключ безпеки. Нічого не треба вводити, тож фішингом нічого не виманити. Пароль залишається запасним способом входу.",
  "security.addPasskey": "Додати ключ доступу",
  "security.passkeyAdded": "Ключ доступу додано",
  "security.passkeyRemoved": "Ключ доступу вилучено",
  "security.passkeyAddFailed": "Ключ доступу не додано. Спробуйте ще раз.",
  "security.passkeyRemoveFailed": "Ключ доступу не видалено. Спробуйте ще раз.",
  "security.passkeyRenamed": "Ключ доступу перейменовано",
  "security.noPasskeysTitle": "Вхід через Face ID або Touch ID",
  "security.noPasskeys":
    "Додайте ключ доступу, щоб входити без пароля. Менеджер паролів синхронізує ключ, тож зазвичай одного достатньо для всіх пристроїв.",
  "security.kind.synced": "Синхронізований ключ доступу",
  "security.kind.device": "Ключ доступу на пристрої",
  "security.kind.securityKey": "Ключ безпеки",
  "security.where.icloud":
    "Синхронізується між вашими пристроями Apple через iCloud",
  "security.where.syncedWith":
    "Синхронізується з вашими пристроями через {name}",
  "security.where.synced": "Синхронізується з іншими вашими пристроями",
  "security.where.device": "Залишається на пристрої, де його створено",
  "security.where.securityKey":
    "Апаратний ключ, який потрібно під’єднати або прикласти",
  "security.added": "Додано {date}",
  "security.addedOn": "Додано {date} на пристрої {device}",
  "security.lastUsed": "останнє використання: {when}",
  "security.lastUsedOn": "останнє використання: {when}, пристрій {device}",
  "security.neverUsed": "ще не використовували для входу",
  "security.justNow": "щойно",
  "security.optionsFor": "Дії для «{name}»",
  "security.rename": "Перейменувати",
  "security.renameTitle": "Перейменувати ключ доступу",
  "security.passkeyName": "Назва",
  "security.renameHint":
    "Назву бачите лише ви. Залиште поле порожнім, щоб показувати «{name}».",
  "security.remove": "Вилучити",
  "security.removeTitle": "Вилучити «{name}»?",
  "security.removeSynced":
    "Ви більше не зможете ввійти з цим ключем на жодному пристрої. Пароль та інші ключі доступу й далі діятимуть.",
  "security.removeDevice":
    "Ви більше не зможете ввійти з цим ключем. Пароль та інші ключі доступу й далі діятимуть.",
  "security.removeManager":
    "Якщо цей ключ досі є в менеджері паролів, видаліть його й там.",
  "security.password": "Пароль",
  "security.passwordChangedAt": "Змінено {when}",
  "security.noPassword": "Не встановлено",
  "security.change": "Змінити",
  "security.changePasswordHint":
    "Менеджер паролів може запропонувати надійний пароль.",
  "security.passwordRule": "Щонайменше 10 символів.",
  "security.passwordShort":
    "Залишилося ввести: {count, plural, one {# символ} few {# символи} many {# символів} other {# символу}}.",
  "security.showPassword": "Показати пароль",
  "security.hidePassword": "Приховати пароль",
  "security.signOutOthersToo": "Завершити сеанси й на інших моїх пристроях",
  "security.signOutOthersTooHint":
    "Це також призупинить канали нагадувань і відкличе посилання на календар.",
  "security.passwordChangedOnly": "Пароль змінено",
  "security.devices": "Де ви ввійшли",
  "security.devicesHint":
    "Завершіть сеанс на будь-якому пристрої, якого не впізнаєте або яким більше не користуєтеся. Пароль і ключі доступу не зміняться.",
  "security.thisDevice": "Цей пристрій",
  "security.activeNow": "Активний зараз",
  "security.active": "Остання активність: {when}",
  "security.signedInOn": "вхід: {date}",
  "security.method.password": "за паролем",
  "security.method.passkey": "з ключем доступу",
  "security.method.passkeyNamed": "з ключем «{name}»",
  "security.signOut": "Вийти",
  "security.signedOut": "Сеанс на пристрої «{device}» завершено",
  "security.signOutOthers": "Вийти на всіх інших пристроях",
  "security.signOutOthersShort": "Вийти на інших",
  "security.signOutOthersTitle": "Завершити сеанси на всіх інших пристроях?",
  "security.signOutOthersHint":
    "Буде завершено сеансів: {count}. Сеанс на цьому пристрої збережеться. Канали нагадувань буде призупинено, а посилання на календар — відкликано.",
  "security.signedOutOthers": "Сеанси на інших ваших пристроях завершено",
  "security.onlyThisDevice": "Ви ввійшли лише на цьому пристрої.",
  "security.placesApprox": "Місцезнаходження приблизне, за IP-адресою.",
  "security.unknownDevice": "Невідомий пристрій",
  "security.app": "Застосунок Dues",
  "security.recovery": "Втратили доступ?",
  "security.recoveryHint":
    "На сервері виконайте dues-cli reset-password. Ця команда встановить новий пароль, завершить усі сеанси, вилучить усі ключі доступу з Dues і вимкне токени автоматизації та невикористані посилання.",
  "security.nudge":
    "Щоб входити через Face ID або Touch ID, додайте ключ доступу",
  "security.nudgeAction": "Додати ключ доступу",
  "setup.title": "Налаштування Dues",
  "setup.subtitle":
    "Створіть обліковий запис власника. Відкрита реєстрація залишиться вимкненою.",
  "setup.token": "Токен налаштування",
  "setup.tokenWhere": "Де його знайти?",
  "setup.tokenTipTitle": "Перегляньте токен на сервері",
  "setup.tokenTipLead":
    "Під час першого запуску Dues зберіг одноразовий токен у своїй теці даних.",
  "setup.tokenLogHint":
    "Якщо вказано іншу теку DUES_DATA_DIR, токен буде в ній. Шлях до нього є в журналі сервера.",
  "setup.copyCommand": "Копіювати команду",
  "setup.name": "Ваше ім’я",
  "setup.passwordHint": "Щонайменше 10 символів",
  "setup.timeZoneHint":
    "Визначено за налаштуваннями браузера. Цей пояс задає, коли настає «сьогодні» для поновлень у всьому робочому просторі.",
  "setup.optional": "Необов’язково",
  "setup.workspace": "Робочий простір",
  "setup.workspaceShared": "Спільний для всіх учасників",
  "setup.change": "Змінити",
  "setup.doneEditing": "Готово",
  "setup.currency": "Валюта",
  "setup.create": "Створити обліковий запис",
  "setup.done": "Усе готово. Увійдіть із новим обліковим записом.",
  "command.placeholder": "Введіть команду або пошуковий запит…",
  "command.empty": "Нічого не знайдено.",
  "command.navigation": "Перейти до",
  "command.actions": "Дії",
  "command.services": "Сервіси",
  "command.recent": "Нещодавні",
  "command.preview": "Попередній перегляд",
  "command.emptyHint": "Спробуйте інше слово, суму або дату.",
  "command.searching": "Шукаємо платежі…",
  "command.searchFailed":
    "Не вдалося знайти платежі. Спробуйте ще раз трохи згодом.",
  "command.allPayments":
    "{count, plural, one {Показати # знайдений платіж} few {Показати всі # знайдені платежі} many {Показати всі # знайдених платежів} other {Показати всі # знайденого платежу}}",
  "command.findWorkspace": "Знайти робочий простір…",
  "command.findTheme": "Знайти тему…",
  "command.currentWorkspace": "Ви зараз у цьому робочому просторі.",
  "command.recordSpending": "Записати витрату",
  "command.requestPayback": "Запросити відшкодування",
  "command.switchWorkspace": "Змінити робочий простір",
  "command.changeTheme": "Змінити тему",
  "command.showPayments": "Показати платежі",
  "command.perMonth": "На місяць",
  "command.nextRenewal": "Наступне поновлення",
  "command.hint.move": "Вибір",
  "command.hint.open": "Відкрити",
  "command.hint.run": "Виконати",
  "command.hint.choose": "Вибрати",
  "command.hint.back": "Назад",
  "command.about.overview":
    "Витрати цього місяця, найближчі поновлення і хто скільки вам винен.",
  "command.about.spending":
    "Операції за картками й рахунками за категоріями, бюджети та імпорт виписок.",
  "command.about.subscriptions":
    "Усі сервіси, за які ви платите: тариф, ціна і наступне поновлення.",
  "command.about.payments": "Увесь журнал платежів із пошуком і фільтрами.",
  "command.about.money":
    "Відшкодування, які вам винні, і картки й рахунки, з яких ви платите.",
  "command.about.methods":
    "Картки й рахунки, з яких ви платите, і що через них пройшло.",
  "command.about.settings": "Регіон і валюта, сповіщення, люди, вигляд і дані.",
  "command.about.search": "Відкриє «Платежі» з пошуком «{q}».",
  "command.do.addPayment":
    "Записати оплату підписки, разову покупку, поповнення або повернення.",
  "command.do.recordSpending":
    "Додати операцію карткою, готівкою або з рахунку, якої немає в імпортованих виписках.",
  "command.do.importStatement":
    "Прочитати файл банківської виписки й додати її операції до «Витрат».",
  "command.do.addService":
    "Додати сервіс, за який ви платите: іконка, категорія і пільговий період.",
  "command.do.requestPayback":
    "Відкриє «Відшкодування»: там за кожним платником чекають списання, на які ще немає запиту.",
  "command.do.switchWorkspace": "Відкрити інший робочий простір у цій вкладці.",
  "command.do.changeTheme": "Світла, темна або як у системі.",
  "command.do.toggleSidebar": "Показати або сховати бічну панель.",
  "command.do.theme":
    "Dues завжди використовує цю тему, хоч би що було в системі.",
  "command.do.systemTheme": "Dues дотримується світлої чи темної теми системи.",
  "common.today": "Сьогодні",
  "common.none": "—",
  "common.unknown": "Невідомо",
  "common.loading": "Завантаження…",
  "common.error": "Щось пішло не так",
  "common.retry": "Спробувати ще раз",
  "common.optional": "необов’язково",
  "common.days":
    "{count, plural, one {# день} few {# дні} many {# днів} other {# дня}}",
  "action.languageUnavailable":
    "Не вдалося завантажити цю мову. Оновіть сторінку й спробуйте ще раз.",
  "action.reloadPage": "Оновити сторінку",

  "request.send": "Надіслати",
  "request.more": "Інші дії",
  "request.sendTitle": "Надіслати запит {number}",
  "request.sendHint": "{name} · залишилося {amount}",
  "request.sendSettled": "{name} · відшкодовано повністю",
  "request.language": "Мова",
  "request.languageHint":
    "Для повідомлення та PDF. Запам’ятається для «{name}».",
  "request.languageViewer": "Для повідомлення та PDF.",
  "request.link": "Посилання",
  "request.linkHint":
    "Відкривається без входу. Працює, доки запит не закрито, і ще 90 днів після відшкодування.",
  "request.linkLive": "Працює, доки запит не закрито",
  "request.linkUntil": "Працює до {date}",
  "request.createLink": "Створити посилання",
  "request.copyLink": "Скопіювати посилання",
  "request.linkCopied": "Посилання скопійовано",
  "request.revokeLink": "Відкликати посилання",
  "request.linkRevoked": "Посилання відкликано",
  "request.linkEditorsOnly":
    "Створювати посилання можуть лише ті, хто редагує цей простір.",
  "request.oldLinks":
    "{count, plural, one {# старе посилання ще працює} few {# старі посилання ще працюють} many {# старих посилань ще працюють} other {# старого посилання ще працюють}}, їх не можна скопіювати знову.",
  "request.revokeOld": "Відкликати",
  "request.message": "Повідомлення",
  "request.includeLink": "З посиланням",
  "request.linkAdded": "Посилання додасться під час копіювання.",
  "request.shareNeedsLink":
    "Щоб поділитися повідомленням, створіть посилання вище.",
  "request.copyMessage": "Скопіювати повідомлення",
  "request.shareMessage": "Поділитися",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "Завантажити PDF",
  "request.sharePdf": "Надіслати PDF",
  "request.stillToPay": "Залишилося сплатити",
  "request.notOpened": "Посилання ще не відкривали",
  "request.opened":
    "{count, plural, =1 {Відкрили один раз} one {Відкрили # раз} few {Відкрили # рази} many {Відкрили # разів} other {Відкрили # раза}}",
  "request.lastOpened": "востаннє {when}",
  "request.downloads":
    "{count, plural, one {# завантаження PDF} few {# завантаження PDF} many {# завантажень PDF} other {# завантаження PDF}}",
  "request.linkOff": "Посилання відкликано · {summary}",
  "request.activityTitle": "Історія посилання",
  "request.activityHint":
    "Відкриття та завантаження PDF людьми не з цього простору. Адреси зберігаються 30 днів, потім залишаються лише місто й країна.",
  "request.noActivity": "Посилання ще ніхто не відкривав.",
  "request.noLinkYet": "Посилання на цей запит ще немає.",
  "request.eventView": "Відкрили запит",
  "request.eventPdf": "Завантажили PDF",
  "request.inApp": "у {app}",
  "request.linkNumber": "посилання {number}",
  "request.delete": "Видалити запит",
  "money.partyLanguage": "Мова запитів",
  "money.partyLanguageAuto": "Як у застосунку",
  "money.paymentDetails": "Як відшкодувати",
  "money.paymentDetailsHint": "Показується в запитах і їхніх PDF.",
  "money.paymentDetailsPlaceholder": "Картка, IBAN або номер телефону",
  "request.linkEnded": "Термін посилання минув · {summary}",
  "request.openedAt": "Востаннє відкрили {when}",
  "form.price": "Ціна",
  "form.chargedToCard": "Списано з картки {card}",
  "form.chargedRequired": "Вкажіть суму списання",
  "form.chargedLooking": "Шукаю курс на цей день…",
  "form.chargedEstimate":
    "За курсом {source} ({date}). Якщо банк списав іншу суму, впишіть її.",
  "form.chargedNoRate": "Курсу на цей день немає. Впишіть суму з банку.",
  "form.chargedRate": "Курс: 1 {from} = {rate} {to}",
  "fx.source.ecb": "ЄЦБ",
  "fx.source.cbr": "Банку Росії",
  "money.cardCurrency": "Валюта списання",
  "money.cardCurrencyHint":
    "У цій валюті банк списує гроші з картки. Ціна в іншій валюті зберігається поруч.",
  "money.cardCurrencyLinked":
    "Картку прив’язано до рахунку «{name}», вона списує в його валюті.",
  "money.currencyPick": "Оберіть валюту",
  "money.currencyUnset": "валюту не вказано",
  "money.multiCurrency": "Кілька валют",
  "money.charges":
    "{count, plural, one {# списання} few {# списання} many {# списань} other {# списання}}",
  "money.offCurrency":
    "{count, plural, one {# платіж записано} few {# платежі записано} many {# платежів записано} other {# платежу записано}} не в {currency}, вкажіть, скільки списав банк",
  "payments.offCard":
    "Записано в {currency}, а картка списує в {card}. Вкажіть, скільки списав банк.",
  "spending.paidFrom": "Картка або рахунок",
  "spending.cards": "Картки",
  "spending.accounts": "Рахунки",
  "spending.chargedFrom": "Списано",
  "spending.creditedTo": "Зараховано",
  "payments.offCardNote": "Записано в {currency}, а картка списує в {card}.",
  "payments.enterCharge": "Вказати списання",
  "money.otherCurrencies": "Є записи не в {currency}",
  "matchReview.settles":
    "Підтвердження запише в платіж списання банку {charged} замість {recorded}.",
  "settings.section.about": "Про програму",
  "settings.section.aboutHint": "Версія, ліцензія та вихідний код.",
  "about.version": "Версія",
  "about.license": "Ліцензія",
  "about.licenseHint":
    "Вільна програма: її можна запускати, вивчати, змінювати й поширювати.",
  "about.source": "Вихідний код",
  "about.sourceHint": "Код версії, яка працює на цьому сервері.",
  "about.notices": "Сторонні компоненти",
  "about.noticesHint":
    "Ліцензії бібліотек, шрифтів і даних, що входять до Dues.",
  "about.noticesLink": "Відкрити ліцензії",
  "about.geonames":
    "Назви міст у пошуку часових поясів узято з GeoNames (CC BY 4.0).",
  "about.icons":
    "Логотипи сервісів узято з Simple Icons; вони є торговельними марками своїх власників.",
  "update.title": "Оновлення",
  "update.upToDate": "Остання версія",
  "update.checked": "Перевірено {when}",
  "update.notChecked": "Ще не перевірялося",
  "update.check": "Перевірити",
  "update.unreachable":
    "Не вдалося зв’язатися із сервером релізів. Наступна перевірка відбудеться сама.",
  "update.invalid":
    "Файл релізу не пройшов перевірку підпису й був пропущений.",
  "update.checksOff":
    "Перевірку оновлень на цьому сервері вимкнено (DUES_UPDATE_CHECK=0).",
  "update.released": "Випущено {date}",
  "update.security": "Безпека",
  "update.major": "Мажорна",
  "update.securityHint":
    "У цьому релізі виправлено вразливість. Оновіться найближчим часом.",
  "update.notesAll": "Показати всі зміни",
  "update.notesLink": "Список змін",
  "update.action": "Оновити до {version}",
  "update.blockedPath":
    "До {version} можна оновитися лише з {min} або новішої. Спершу встановіть {min} вручну, потім оновіться тут.",
  "update.blockedNode":
    "Для {version} потрібен Node.js {node} або новіший. Встановіть його на сервер, потім оновіться тут.",
  "update.manualDocker": "Щоб оновитися, виконайте це в теці з compose.yaml.",
  "update.manualSystemd":
    "Завантажте нову версію, розпакуйте її та запустіть її deploy/install.sh від root.",
  "update.manualOther":
    "Цей сервер встановлено вручну, тож і оновлюється він так само.",
  "update.manualGuide": "Як оновити",
  "update.copyCommand": "Копіювати команду",
  "update.underway": "Оновлення до {version}",
  "update.showProgress": "Показати перебіг",
  "update.problemRolledBack":
    "Оновлення до {version} не пройшло перевірку, і попередню версію повернуто.",
  "update.problemFailed":
    "Оновлення до {version} не завершилося й потребує уваги.",
  "update.problemRefused":
    "Оновлення до {version} не почалося. На сервері нічого не змінилося.",
  "update.problemTidy":
    "{version} встановлено, але програма оновлення не завершила прибирання.",
  "update.details": "Докладніше",
  "update.signal": "Доступна версія {version}",
  "update.signalSecurity": "Доступне оновлення безпеки {version}",
  "update.confirmTitle": "Оновити до {version}?",
  "update.confirmBody":
    "Dues зробить резервну копію даних, встановить нову версію й перезапуститься. Близько хвилини сервер буде недоступний, і в усіх, хто ним користується, ненадовго зникне з’єднання.",
  "update.confirmSafety":
    "Якщо нова версія не пройде перевірку, попередня версія й дані повернуться самі.",
  "update.confirmMajor": "Це нова мажорна версія. Список змін прочитано.",
  "update.start": "Оновити",
  "update.progressTitle": "Оновлення до {version}",
  "update.step.download": "Завантаження нової версії",
  "update.step.stop": "Зупинка сервера",
  "update.step.backup": "Резервна копія даних",
  "update.step.migrate": "Оновлення баз даних",
  "update.step.start": "Запуск нової версії",
  "update.step.health": "Перевірка роботи",
  "update.status.waiting": "Очікування служби оновлення…",
  "update.status.waitingHint": "Зазвичай вона починає за кілька секунд.",
  "update.status.stalled": "Служба оновлення не прийняла запит.",
  "update.status.stalledDocker":
    "Перевірте, що контейнер служби оновлення запущено: docker compose ps",
  "update.status.stalledSystemd":
    "Перевірте службу оновлення на сервері: systemctl status dues-update.path",
  "update.status.stalledOther":
    "Перевірте, що службу оновлення запущено на сервері.",
  "update.status.running": "Це триватиме близько хвилини.",
  "update.status.runningHint": "Вікно можна закрити: оновлення продовжиться.",
  "update.status.rollback": "Повертаємо попередню версію…",
  "update.status.rollbackHint":
    "Дані відновлюються з копії, зробленої перед оновленням.",
  "update.status.away": "Перезапуск…",
  "update.status.awayHint": "Сторінка перепідключиться сама.",
  "update.status.slow": "Це триває довше, ніж зазвичай.",
  "update.status.slowHint":
    "У журналі сервера видно, що робить служба оновлення.",
  "update.status.done": "Оновлено до {version}.",
  "update.status.doneHint": "Перезавантажуємо сторінку…",
  "update.status.rolledBack": "Нова версія не пройшла перевірку.",
  "update.status.rolledBackHint": "Попередню версію й дані повернуто.",
  "update.status.failed": "Оновлення потребує уваги.",
  "update.status.failedHint": "Сервер не повернувся до роботи сам.",
  "update.status.refused": "Оновлення не почалося.",
  "update.status.refusedHint": "На сервері нічого не змінилося.",
  "update.backup": "Резервна копія: {path}",
  "update.copyBackup": "Копіювати шлях до копії",
  "update.newsTitle": "Оновлено до {version}",
  "update.serverUpdating": "Сервер оновлюється. Перепідключаємося…",
  "error.adminOnly": "Це може зробити лише адміністратор сервера.",
  "error.updateGone":
    "Ця версія більше не пропонується. Перевірте оновлення ще раз.",
  "error.updateBusy": "Оновлення вже триває.",
  "error.updaterDown": "Службу оновлення на цьому сервері не запущено.",
  "error.updateBlocked": "Цю версію не можна встановити звідси.",
}

export default messages
