import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Un registre pour chaque abonnement que vous payez.",
  "nav.more": "Plus",
  "nav.primary": "Navigation principale",
  "nav.settingsSections": "Sections des réglages",
  "nav.skipToContent": "Aller au contenu",
  "nav.toggleSidebar": "Afficher ou masquer la barre latérale",
  "nav.sidebar": "Barre latérale",
  "nav.sidebarDescription": "Affiche la barre latérale mobile.",
  "app.owner": "Propriétaire",
  "nav.overview": "Aperçu",
  "nav.spending": "Dépenses",
  "spending.subtitle":
    "Toutes vos dépenses, abonnements et virements internes à part.",
  "spending.prevMonth": "Mois précédent",
  "spending.nextMonth": "Mois suivant",
  "spending.prevYear": "Année précédente",
  "spending.nextYear": "Année suivante",
  "spending.import": "Importer un relevé",
  "spending.importHint":
    "CSV, XLSX ou PDF depuis l’app de votre banque. Un nouvel import n’ajoute que les nouvelles lignes.",
  "spending.emptyTitle": "Importez vos relevés bancaires",
  "spending.emptyBody":
    "Importez les exports de T-Bank ou d’Alfa-Bank. Les virements entre vos comptes sont reconnus, et les prélèvements d’abonnements sont rapprochés de vos abonnements.",
  "spending.everyday": "Courant",
  "spending.subscriptions": "Abonnements",
  "spending.income": "Revenus",
  "spending.transfers": "Entre mes comptes",
  "spending.transfersHint": "Pas une dépense",
  "spending.needsReview":
    "{count, plural, one {# opération à catégoriser} many {# opérations à catégoriser} other {# opérations à catégoriser}}",
  "spending.byMonth": "Par mois",
  "spending.categories": "Catégories",
  "spending.noSpending": "Aucune dépense courante ce mois-ci.",
  "spending.operations": "Opérations",
  "spending.search": "Rechercher des opérations",
  "spending.repeatDays": "Intervalle des rappels en jours",
  "spending.repeatOff": "Laissez vide pour désactiver les rappels.",
  "spending.noOperations": "Rien ici.",
  "spending.filter.all": "Tout",
  "spending.filter.spend": "Dépenses",
  "spending.filter.subscription": "Abonnements",
  "spending.filter.transfer": "Virements",
  "spending.filter.income": "Revenus",
  "spending.filter.unsorted": "À catégoriser",
  "spending.uncategorized": "Sans catégorie",
  "spending.pending": "en attente",
  "spending.void": "refusée",
  "spending.whatIsIt": "Qu’est-ce que c’est ?",
  "spending.who": "Qui",
  "spending.nobody": "Personne",
  "spending.remember": "Retenir pour les opérations similaires",
  "spending.rememberHint":
    "Toutes les opérations « {name} », actuelles et futures",
  "spending.chooseFile": "Déposez un relevé ici ou choisissez un fichier",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB et CSV ou XLSX d’autres banques",
  "spending.alreadyImported": "Ce fichier a déjà été importé pour ce compte.",
  "spending.rows":
    "{rows, plural, one {# ligne} many {# lignes} other {# lignes}}",
  "spending.rowsNew": "{n} nouvelles",
  "spending.rowsHand":
    "{n, plural, one {# rejoint une ligne saisie} many {# rejoignent des lignes saisies} other {# rejoignent des lignes saisies}} à la main",
  "spending.rowsKnown": "{n} déjà dans Dues",
  "spending.importedMerged": "{n} fusionnées avec des lignes saisies à la main",
  "spending.newAccount": "Nouveau compte : {name}",
  "spending.importNow": "Importer",
  "spending.imported":
    "{rows, plural, one {# nouvelle opération} many {# nouvelles opérations} other {# nouvelles opérations}} · {transfers, plural, one {# virement apparié} many {# virements appariés} other {# virements appariés}} · {payments, plural, one {# prélèvement d’abonnement rapproché} many {# prélèvements d’abonnement rapprochés} other {# prélèvements d’abonnement rapprochés}}",
  "budget.title": "Budgets",
  "budget.idle": "Inactifs ce mois-ci :",
  "budget.add": "Ajouter un budget",
  "budget.new": "Nouveau budget",
  "budget.hint":
    "Argent mis de côté chaque mois pour un type de dépense, par exemple par vos parents.",
  "budget.setUp":
    "Définir un budget mensuel (par exemple, l'argent de vos parents)",
  "budget.noneThisMonth": "Aucun budget ce mois-ci. Ajouter",
  "budget.name": "Nom",
  "budget.funder": "Donné par",
  "budget.counts": "Ce qu'il compte",
  "budget.scope.everyday": "Dépenses courantes",
  "budget.scope.subscriptions": "Abonnements",
  "budget.scope.all": "Toutes les dépenses",
  "budget.scope.manual": "Seulement ce que j'attribue",
  "budget.scopeHint.everyday":
    "Dépenses par carte et en espèces hors abonnements.",
  "budget.scopeHint.subscriptions":
    "Paiements d’abonnements et opérations marquées comme abonnement.",
  "budget.scopeHint.all": "Dépenses courantes et abonnements ensemble.",
  "budget.scopeHint.manual":
    "Seulement les paiements et opérations auxquels vous l’attribuez.",
  "budget.ruleInCurrencies": "{rule}, en {currencies}",
  "budget.ruleLocked":
    "Ce budget a déjà compté des mois passés : ce qu'il compte ne change plus. Pour compter autrement, arrêtez-le et ajoutez-en un nouveau.",
  "budget.chargeCurrency": "Devise du débit",
  "budget.anyCurrency": "Toute devise",
  "budget.onlyIn": "Seulement en {currency}",
  "budget.amountFrom": "Montant",
  "budget.from": "Commence le",
  "budget.to": "Se termine le",
  "budget.toOpen": "Jusqu’au début du suivant",
  "budget.endOutside":
    "La fin se situe entre le début et la veille du début du mois suivant.",
  "budget.fromHint":
    "Le mois précédent court jusqu’à la veille, et les suivants commencent aussi ce jour-là. Laissez la fin ouverte pour que chaque mois coure jusqu’au début du suivant.",
  "budget.history": "Montants",
  "budget.since": "Depuis le {date}",
  "budget.paused": "Arrêté",
  "budget.stopFrom": "Arrêter à partir du {date}",
  "budget.stopped": "Budget arrêté",
  "budget.deleted": "Budget supprimé",
  "budget.left": "Reste",
  "budget.over": "Dépassé de",
  "budget.received": "Reçu de {party}",
  "budget.leftOutCount": "Hors budgets · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# remboursé à part} many {# remboursés à part} other {# remboursés à part}}",
  "budget.missingRates":
    "{count, plural, one {# débit n'a} many {# débits n'ont} other {# débits n'ont}} pas encore de taux de change",
  "budget.outside":
    "{count, plural, one {# débit ne compte} many {# débits ne comptent} other {# débits ne comptent}} dans aucun budget",
  "budget.maybeRenewal": "Ressemble à un renouvellement de {service}",
  "budget.untitled": "Sans titre",
  "budget.field": "Budget",
  "budget.auto": "Auto",
  "budget.autoTo": "Auto · {budget}",
  "budget.autoOutside": "Auto · aucun budget",
  "budget.leftOut": "Exclure des budgets",
  "budget.inactive": "{budget} (inactif ce jour-là)",
  "budget.paidBackHint":
    "Quelqu'un le rembourse, donc aucun budget ne le paie.",
  "budget.viaPayment":
    "Cette ligne est associée à un paiement : le budget est enregistré sur le paiement.",
  "purpose.spend": "Dépense",
  "purpose.subscription": "Abonnement",
  "purpose.transfer": "Entre mes comptes",
  "purpose.income": "Revenu",
  "purpose.reimbursement": "On m’a remboursé",
  "purpose.receivable": "Prêté / payé pour quelqu’un",
  "purpose.refund": "Remboursement marchand ou part d’un ami",
  "purpose.fee": "Frais bancaires",
  "purpose.adjustment": "Correction",
  "purpose.hint.spend":
    "Compte comme dépense courante dans la catégorie choisie.",
  "purpose.hint.subscription":
    "Compte avec les abonnements, pas dans les dépenses courantes.",
  "purpose.hint.transfer":
    "Argent déplacé entre vos propres comptes. Jamais compté.",
  "purpose.hint.income": "Argent que vous avez reçu.",
  "purpose.hint.reimbursement":
    "Quelqu’un vous a remboursé. Ce n’est pas un revenu.",
  "purpose.hint.receivable":
    "Vous avez payé pour quelqu’un qui doit vous rembourser. Ce n’est pas votre dépense.",
  "purpose.hint.refund":
    "Un commerçant vous a remboursé ou un ami a envoyé sa part d’une addition : cela réduit la dépense au lieu de compter comme revenu.",
  "purpose.hint.fee": "Les frais bancaires comptent comme dépenses courantes.",
  "purpose.hint.adjustment": "Une correction. Jamais comptée.",
  "category.food": "Alimentation",
  "category.groceries": "Courses",
  "category.restaurants": "Cafés et restaurants",
  "category.fast_food": "Restauration rapide",
  "category.car": "Voiture",
  "category.electronics": "Électronique",
  "category.home": "Maison",
  "category.utilities": "Énergie et charges",
  "category.beauty": "Beauté",
  "category.travel": "Voyages",
  "category.delivery": "Livraison de repas",
  "category.transport": "Transport",
  "category.public_transport": "Transports en commun",
  "category.taxi": "Taxi",
  "category.scooters": "Trottinettes et vélos",
  "category.shopping": "Achats",
  "category.marketplaces": "Places de marché",
  "category.clothes": "Vêtements et chaussures",
  "category.digital": "Numérique",
  "category.digital_goods": "Apps et contenus numériques",
  "category.hosting": "Hébergement et serveurs",
  "category.connectivity": "Téléphone et internet",
  "category.health": "Santé",
  "category.fun": "Loisirs",
  "category.education": "Éducation",
  "category.services": "Services",
  "category.people": "Envoyé à des proches",
  "category.cash": "Espèces",
  "category.fees": "Frais bancaires",
  "category.other": "Autre",
  "category.allowance": "Budget mensuel",
  "category.salary": "Salaire",
  "category.cashback": "Cashback",
  "category.interest": "Intérêts",
  "category.gifts": "Cadeaux",
  "category.other_income": "Autres revenus",
  "spending.recurring": "Ressemble à des abonnements",
  "spending.recurringHint":
    "Prélèvements numériques réguliers que vous ne suivez pas encore comme abonnements.",
  "spending.recurringMeta":
    "{count, plural, one {# prélèvement} many {# prélèvements} other {# prélèvements}} sur {months, plural, one {# mois} many {# mois} other {# mois}} · dernier le {date}",
  "spending.missingRates":
    "{count, plural, one {# opération est exclue} many {# opérations sont exclues} other {# opérations sont exclues}} faute de taux de change journaliers disponibles.",
  "spending.range.month": "Mois",
  "spending.range.year": "Année",
  "spending.range.all": "Tout",
  "spending.add": "Ajouter",
  "spending.showMore": "Afficher {count} de plus",
  "spending.sharedBill": "sa part d’une addition",
  "spending.paysBack": "Remboursé par {name}",
  "spending.reimburseBy": "Qui rembourse",
  "spending.nobodyPays": "Personne, c’est pour moi",
  "spending.reimburseHint":
    "Par exemple des parents qui ont promis de le prendre en charge. Cela apparaît dans Argent → demandes et n’est pas déduit du budget.",
  "spending.incomeSources": "D’où vient l’argent",
  "spending.expense": "Dépense",
  "spending.incomeOne": "Revenu",
  "spending.whatFor": "Pour quoi",
  "spending.whatForHint": "Café entre amis, espèces au marché…",
  "spending.account": "Compte",
  "spending.cash": "Espèces",
  "spending.newCash": "Nouveau : Espèces",
  "spending.sourceGone": "N’est plus disponible",
  "category.from_people": "De proches",
  "nav.collapse": "Réduire la barre latérale",
  "spending.totalSpent": "Total dépensé",
  "spending.net": "Reste",
  "spending.netHint": "Revenus moins tout ce qui a été dépensé",
  "spending.transfersNote":
    "Déplacé entre vos propres comptes (pas une dépense) :",
  "spending.select": "Sélectionner",
  "spending.selectDone": "OK",
  "spending.selectAllShown": "Tout sélectionner ({count})",
  "spending.selectUnsorted": "Sélectionner les opérations sans catégorie",
  "spending.selectedCount": "{count} sélectionnées",
  "spending.classifySelected": "Définir la catégorie",
  "spending.bulkDone": "{updated} mises à jour, {skipped} ignorées",
  "settings.section.statements": "Relevés",
  "settings.section.statementsHint":
    "Vos noms, comptes bancaires et fichiers importés.",
  "statements.names": "Votre nom dans les relevés",
  "statements.namesHint":
    "Exactement comme les banques l’écrivent, p. ex. « Ivan Petrovich S » ou « Ivan S. ». L’argent envoyé à ces noms ou reçu d’eux est un virement entre vos propres comptes.",
  "statements.addName": "Ajouter",
  "statements.namePlaceholder": "Nom tel qu’il figure sur le relevé",
  "statements.accounts": "Comptes bancaires",
  "statements.accountsHint":
    "Créés par les imports. Renommez-les comme vous voulez.",
  "statements.lines":
    "{count, plural, one {# ligne} many {# lignes} other {# lignes}}",
  "statements.noAccounts":
    "Aucun compte pour l’instant. Importez un relevé depuis la page Dépenses.",
  "statements.imports": "Fichiers importés",
  "statements.importsHint":
    "Annuler supprime les lignes ajoutées par un fichier.",
  "statements.undo": "Annuler",
  "statements.undone":
    "{count, plural, one {# ligne supprimée} many {# lignes supprimées} other {# lignes supprimées}}",
  "statements.noImports": "Rien d’importé pour l’instant.",
  "statements.archived": "Archivés",
  "statements.optionsFor": "Options pour {name}",
  "statements.accountName": "Nom du compte",
  "statements.rename": "Renommer",
  "statements.archive": "Archiver",
  "statements.unarchive": "Restaurer",
  "statements.brokenRules": "Règles qui ne classent plus rien",
  "statements.brokenRulesHint":
    "Leurs motifs pourraient bloquer le serveur sur une longue ligne : elles ne s’appliquent donc plus. Supprimez chacune et ajoutez à sa place des règles plus simples.",
  "statements.ruleDeleted": "Règle supprimée",
  "statements.brokenRulesHintViewer":
    "Leurs motifs pourraient bloquer le serveur sur une longue ligne : elles ne s’appliquent donc plus. Une personne qui peut modifier cet espace peut les supprimer et ajouter des règles plus simples.",
  "statements.ruleField.text": "Regarde le libellé et la contrepartie",
  "statements.ruleField.description": "Regarde le libellé",
  "statements.ruleField.counterparty": "Regarde la contrepartie",
  "statements.ruleDirection.in": "Entrées uniquement",
  "statements.ruleDirection.out": "Sorties uniquement",
  "statements.deleteRuleTitle": "Supprimer cette règle ?",
  "statements.deleteRuleHint":
    "Elle ne classe plus rien, donc aucune ligne de relevé ne change. Une règle supprimée ne peut pas être restaurée.",
  "spending.shareFor": "sa part de {name}, {date}",
  "spending.yourPart": "{back} remboursés · votre part {part}",
  "automation.step1":
    "Raccourcis → nouveau raccourci → Détails → Afficher dans la feuille de partage, en acceptant Fichiers.",
  "automation.step2": "Ajoutez « Obtenir le contenu de l’URL ».",
  "automation.step4":
    "Méthode POST, en-tête Authorization: Bearer <token>, corps de la requête Fichier = Entrée du raccourci.",
  "automation.step5":
    "Dans l’app de la banque, exportez un relevé, touchez Partager et choisissez le raccourci.",
  "spending.payee": "Nom",
  "review.title": "Bilan de {month}",
  "review.compare": "Par rapport au mois dernier",
  "review.noCompare": "Pas encore de mois précédent.",
  "review.vsLast": "contre {amount} le mois dernier",
  "review.biggest": "Les plus gros",
  "review.ahead": "À venir",
  "review.renewals":
    "{count, plural, one {# renouvellement} many {# renouvellements} other {# renouvellements}} dans les deux semaines, environ {amount}",
  "review.noRenewals":
    "Aucun renouvellement dans les deux prochaines semaines.",
  "review.owed": "Dû par {name}",
  "review.renewalsCount":
    "{count, plural, one {# renouvellement} many {# renouvellements} other {# renouvellements}} dans les deux semaines",
  "share.expires": "jusqu’au {date}",
  "share.revoke": "Révoquer",
  "settings.section.workspace": "Espace et membres",
  "settings.section.workspaceHint":
    "Qui peut ouvrir cet espace de travail, et ce qu’ils peuvent faire.",
  "settings.section.server": "Serveur",
  "settings.section.serverHint":
    "Les mises à jour et toutes les personnes ayant un compte sur ce serveur.",
  "account.name": "Nom",
  "account.nameHint": "Comment les autres personnes de ce serveur vous voient.",
  "account.username": "Identifiant",
  "account.usernameHint":
    "Ce que vous saisissez pour vous connecter : 3 à 30 lettres minuscules, chiffres, points, tirets ou tirets bas.",
  "auth.username": "Identifiant",
  "auth.usernamePlaceholder": "Saisissez votre identifiant",
  "auth.passwordPlaceholder": "Saisissez votre mot de passe",
  "auth.usernameHint":
    "3 à 30 lettres minuscules, chiffres, points, tirets ou tirets bas.",
  "invite.gone": "Ce lien ne fonctionne plus",
  "invite.goneHint":
    "Il a expiré, a déjà été utilisé ou a été révoqué. Demandez-en un nouveau.",
  "invite.home": "Aller sur Dues",
  "invite.joinTitle": "Rejoindre {workspace}",
  "invite.joinHint": "{name} vous invite en tant que {role}.",
  "invite.accountTitle": "Créez votre compte",
  "invite.accountHint":
    "{name} vous invite sur son serveur Dues. Vous aurez votre propre espace de travail privé.",
  "invite.join": "Rejoindre",
  "invite.joined": "Vous avez rejoint {workspace}",
  "invite.signInToJoin": "Se connecter pour rejoindre",
  "invite.signedInAs": "Connecté en tant que {name}",
  "invite.signOutHint":
    "Ce lien crée un nouveau compte. Déconnectez-vous d’abord pour l’utiliser.",
  "invite.create": "Créer le compte",
  "invite.resetTitle": "Définir un nouveau mot de passe",
  "invite.resetHint":
    "Pour le compte @{username}. Les autres appareils seront déconnectés, toutes les clés d’accès du compte seront retirées de Dues, et les jetons d’automatisation et liens en attente qu’il a créés cesseront de fonctionner.",
  "invite.again": "Répétez le mot de passe",
  "invite.mismatch": "Les mots de passe ne correspondent pas",
  "invite.setPassword": "Définir le mot de passe",
  "invite.passwordSet":
    "Mot de passe défini. Connectez-vous en tant que @{username}.",
  "people.link": "Lien",
  "people.copy": "Copier",
  "people.copiedShort": "Copié",
  "people.linkHint":
    "Utilisable une seule fois, pendant {days, plural, one {# jour} many {# jours} other {# jours}}. Envoyez-le directement à la personne.",
  "people.revoked": "Lien révoqué",
  "people.you": "vous",
  "people.kind.join": "Invitation à rejoindre",
  "people.kind.account": "Nouveau compte",
  "people.kind.reset": "Réinitialisation du mot de passe",
  "workspace.title": "Espaces de travail",
  "workspace.switch": "Espace {name}, changer",
  "workspace.settings": "Réglages de l’espace",
  "workspace.create": "Nouvel espace",
  "workspace.createHint":
    "Un registre séparé : ses propres dépenses, abonnements et réglages. Vous pouvez y inviter des personnes.",
  "workspace.createAction": "Créer",
  "workspace.created": "Espace créé",
  "workspace.name": "Nom",
  "workspace.nameHint": "Affiché dans le sélecteur pour tous ses membres.",
  "workspace.namePlaceholder": "Famille, Voyage, Projet perso",
  "workspace.people":
    "{count, plural, one {# personne} many {# personnes} other {# personnes}}",
  "workspace.yourRole": "Votre rôle",
  "workspace.role.owner": "Propriétaire",
  "workspace.role.editor": "Éditeur",
  "workspace.role.viewer": "Lecteur",
  "workspace.role.ownerHint":
    "Tout, y compris gérer les membres et supprimer l’espace.",
  "workspace.role.editorHint":
    "Ajoute et modifie les écritures et les réglages.",
  "workspace.role.viewerHint": "Voit tout, ne modifie rien.",
  "workspace.members": "Membres",
  "workspace.membersHint":
    "Chaque membre voit tout le registre de cet espace. Un espace garde toujours au moins un propriétaire.",
  "workspace.roleOf": "Rôle de {name}",
  "workspace.remove": "Retirer",
  "workspace.removeConfirm":
    "{name} perd l’accès à cet espace et ses jetons d’automatisation cessent de fonctionner. Ses propres espaces ne sont pas touchés.",
  "workspace.invite": "Inviter",
  "workspace.inviteHint":
    "Un lien à usage unique pour une personne qui a déjà un compte sur ce serveur.",
  "workspace.inviteHintAdmin":
    "Un lien à usage unique. Cochez la case ci-dessous pour permettre à une personne sans compte d’en créer un.",
  "workspace.inviteRole": "Rôle de la personne invitée",
  "workspace.makeLink": "Créer le lien",
  "workspace.newAccount":
    "La personne n’a pas encore de compte : le lien en créera un",
  "workspace.rename": "Renommer",
  "workspace.roleLabel": "Rôle",
  "workspace.removeMember": "Retirer de l’espace",
  "workspace.pending": "Invitations en attente",
  "workspace.pendingHint":
    "Liens pas encore utilisés. Copiez-en un à nouveau ou révoquez-le.",
  "workspace.inviteTitle": "Inviter dans « {name} »",
  "workspace.newAccountHint":
    "Sinon, le lien est destiné à une personne qui a déjà un compte sur ce serveur.",
  "workspace.leaveShort": "Quitter",
  "workspace.leaveHint":
    "Vous perdez l’accès à cet espace ; les autres le conservent.",
  "workspace.deleteHint":
    "Supprime l’espace et tout son contenu pour tous les membres.",
  "workspace.danger": "Quitter ou supprimer",
  "workspace.leave": "Quitter l’espace",
  "workspace.leaveConfirm":
    "Vous perdrez l’accès à {name}. Un propriétaire pourra vous réinviter.",
  "workspace.delete": "Supprimer l’espace",
  "workspace.deleteConfirm":
    "{name} et tout son registre seront supprimés pour tous ses membres. Le serveur garde le fichier dans sa corbeille pendant 30 jours.",
  "workspace.deleteOnly":
    "C’est votre seul espace. Créez-en un autre avant de le supprimer.",
  "server.people": "Utilisateurs",
  "server.peopleHint":
    "Chaque personne se connecte avec son propre identifiant et dispose d’un espace privé.",
  "server.invite": "Inviter une personne",
  "server.inviteLinkHint":
    "Utilisable une seule fois, pendant 7 jours. La personne choisit un identifiant et un mot de passe et obtient son propre espace.",
  "server.resetLinkHint":
    "Utilisable une seule fois, pendant 2 jours. Envoyez-le à la personne : elle s’en sert pour définir un nouveau mot de passe, toutes les clés d’accès de son compte sont retirées de Dues, et les jetons d’automatisation et liens en attente qu’elle a créés cessent de fonctionner.",
  "server.admin": "Admin du serveur",
  "server.blocked": "bloqué",
  "server.active": "actif le {date}",
  "server.neverActive": "jamais connecté",
  "server.workspaces": "espaces : {count}",
  "server.actionsFor": "Actions pour {name}",
  "server.makeAdmin": "Nommer admin du serveur",
  "server.removeAdmin": "Retirer les droits d’admin",
  "server.resetLink": "Lien de réinitialisation",
  "server.block": "Bloquer la connexion",
  "server.unblock": "Débloquer",
  "server.delete": "Supprimer le compte",
  "server.deleted": "Compte supprimé",
  "server.deleteConfirm":
    "{name} ne pourra plus se connecter. Les espaces que cette personne est seule à utiliser sont supprimés (gardés 30 jours dans la corbeille du serveur) ; les espaces partagés restent à leurs autres membres.",
  "workspace.viewOnly": "Lecture seule",
  "workspace.waitForSave":
    "Attendez que la modification soit enregistrée, puis changez d’espace.",
  "invite.createdSignIn": "Compte créé. Connectez-vous avec votre identifiant.",
  "auth.failedNoUsername":
    "Mot de passe incorrect. Si plusieurs personnes utilisent ce serveur, saisissez aussi votre identifiant.",
  "form.payment.view": "Paiement",
  "workspace.readOnlyNote":
    "Vous pouvez consulter cet espace mais pas le modifier. Un propriétaire peut vous nommer éditeur.",
  "people.copyLink": "Copier le lien",
  "people.linkCopied":
    "Lien copié. Utilisable une seule fois, pendant {days, plural, one {# jour} many {# jours} other {# jours}}.",
  "people.shownOnce": "affiché une fois",
  "people.shownOnceHint":
    "Par sécurité, un lien n’est affiché qu’à sa création. Révoquez-le et créez-en un nouveau pour le copier à nouveau.",
  "server.resetCopied":
    "Lien de réinitialisation copié. Utilisable une seule fois, pendant 2 jours ; le nouveau mot de passe déconnecte tous les appareils, retire de Dues toutes les clés d’accès du compte et désactive les jetons d’automatisation et liens en attente créés par la personne.",
  "avatar.title": "Photo",
  "avatar.hint":
    "Visible par les personnes avec qui vous partagez un espace. Sans photo, votre initiale est utilisée.",
  "avatar.change": "Changer votre photo",
  "avatar.changeWorkspace": "Changer la photo de l’espace",
  "avatar.upload": "Importer une photo",
  "avatar.remove": "Supprimer la photo",
  "service.noAccounts": "Aucun compte pour l’instant.",
  "service.noPlans": "Aucune formule pour l’instant.",
  "people.copyFailedSecret":
    "Copie impossible. Sélectionnez le jeton et copiez-le à la main.",
  "copy.ready": "Prêt à copier",
  "spending.operationsCount":
    "{count, plural, one {# ligne} many {# lignes} other {# lignes}}",
  "spending.operationsMany":
    "Plus de {count, plural, one {# ligne} many {# lignes} other {# lignes}}",
  "spending.loadMoreRetry": "Impossible d’en charger plus. Réessayer",
  "spending.fileTooLarge": "Le fichier dépasse {mb} Mo",
  "spending.dropToImport": "Relâchez pour importer le relevé",
  "spending.oneFileAtATime": "Importez un relevé à la fois",
  "spending.unsupportedFile": "{name} n’est pas un relevé CSV, XLSX ou PDF",
  "statements.undoTitle": "Annuler l’import de {name} ?",
  "statements.undoImpact":
    "{count, plural, one {# ligne ajoutée par cet import sera supprimée} many {# lignes ajoutées par cet import seront supprimées} other {# lignes ajoutées par cet import seront supprimées}}. Les totaux et les rapprochements sont recalculés.",
  "statements.undoEdited":
    "Supprimer aussi {count, plural, one {# ligne modifiée à la main} many {# lignes modifiées à la main} other {# lignes modifiées à la main}} (conservées sinon)",
  "statements.undoneKept":
    "{count, plural, one {# ligne supprimée} many {# lignes supprimées} other {# lignes supprimées}}, {kept} modifiées par vous conservées",
  "picker.search": "Rechercher…",
  "currency.label": "Devise des totaux",
  "currency.search": "Code ou nom…",
  "currency.empty": "Devise introuvable",
  "currency.yours": "Vos devises",
  "currency.add": "Ajouter une devise",
  "currency.remove": "Ne plus afficher les totaux en {code}",
  "spending.ratesLoading":
    "Les taux de change de {currency} sont encore en cours de téléchargement. Les totaux se mettront à jour d’eux-mêmes.",
  "spending.noRates":
    "Il n’y a pas de taux de change pour {currency} à ces dates, les totaux ne peuvent donc pas être affichés dans cette devise.",
  "timeZone.search": "Ville ou région…",
  "timeZone.empty": "Fuseau horaire introuvable",
  "timeZone.automatic": "Comme l’appareil",
  "timeZone.autoTag": "auto",
  "spending.rangeLabel": "Période",
  "spending.filterLabel": "Afficher",
  "matchReview.banner":
    "{count, plural, one {# rapprochement de paiement} many {# rapprochements de paiement} other {# rapprochements de paiement}} à vérifier",
  "matchReview.title": "Vérifier les rapprochements",
  "matchReview.hint":
    "Ces lignes de relevé correspondent à plusieurs paiements. Choisissez le bon ; votre choix est conservé lors des nouveaux imports.",
  "matchReview.step": "{n} sur {total}",
  "matchReview.which": "De quel paiement s’agit-il ?",
  "matchReview.guessed": "choisi automatiquement",
  "matchReview.elsewhere": "désormais sur une autre ligne",
  "matchReview.none": "Pas un abonnement",
  "matchReview.noneHint":
    "Le garder en dépense courante et ne plus le rapprocher",
  "matchReview.skip": "Passer",
  "matchReview.confirm": "Confirmer",
  "demo.opening": "Ouverture de la démo",
  "demo.failed": "La démo ne s’est pas ouverte",
  "demo.retry": "Réessayer",
  "demo.left": "Vous avez quitté la démo",
  "demo.again": "Rouvrir la démo",
  "demo.title": "Démo de Dues",
  "demo.hint":
    "Un espace avec des données d’exemple : abonnements, relevés, une demande de remboursement. Explorez, modifiez ; tout est réinitialisé chaque heure.",
  "demo.open": "Ouvrir la démo",
  "demo.banner":
    "Ceci est une démo avec des données d’exemple. Les modifications sont réinitialisées chaque heure.",
  "demo.get": "Obtenir Dues",
  "nav.payments": "Paiements",
  "nav.subscriptions": "Abonnements",
  "nav.settings": "Réglages",
  "nav.active": "Actifs",
  "nav.add": "Ajouter",
  "action.addPayment": "Ajouter un paiement",
  "action.addService": "Ajouter un service",
  "action.addAccount": "Ajouter un compte",
  "action.addPlan": "Ajouter une formule",
  "action.save": "Enregistrer",
  "action.saveChanges": "Enregistrer les modifications",
  "action.cancel": "Annuler",
  "action.delete": "Supprimer",
  "action.edit": "Modifier",
  "action.duplicate": "Dupliquer",
  "action.renew": "Noter le renouvellement",
  "action.changePlan": "Changer de formule",
  "action.open": "Ouvrir",
  "action.more": "Plus d’actions",
  "action.view": "Voir",
  "action.close": "Fermer",
  "toast.close": "Fermer la notification",
  "toast.region": "Notifications",
  "action.signOut": "Se déconnecter",
  "action.search": "Rechercher…",
  "action.clear": "Effacer",
  "action.create": "Créer",
  "action.copyId": "Copier l’ID",
  "action.moveTo": "Déplacer vers un compte",
  "action.setPlan": "Définir la formule",
  "action.setStatus": "Définir le statut",
  "action.markDuplicate": "Marquer comme doublon de…",
  "action.unlinkDuplicate": "Dissocier le doublon",
  "action.archive": "Archiver",
  "action.unarchive": "Restaurer",
  "action.viewPayments": "Voir les paiements",
  "action.openLink": "Ouvrir la page de commande",
  "action.theme": "Thème",
  "action.language": "Langue",
  "action.selectAll": "Tout sélectionner",
  "list.more": "Afficher {count} de plus",
  "list.all": "Tout afficher",
  "list.less": "Afficher moins",
  "list.count": "{shown} sur {total}",
  "list.countAll": "Les {total}",
  "payments.earlier": "Afficher les mois précédents",
  "payments.shownOf":
    "{shown} sur {total, plural, one {# paiement} many {# paiements} other {# paiements}}",
  "action.export": "Exporter",
  "action.import": "Importer",
  "action.continue": "Continuer",
  "action.back": "Retour",
  "theme.light": "Clair",
  "theme.dark": "Sombre",
  "theme.system": "Système",
  "kind.subscription": "Abonnement",
  "kind.one_time": "Ponctuel",
  "kind.top_up": "Recharge",
  "kind.refund": "Remboursement marchand",
  "kind.subscription.hint": "Paie une période d’accès et se renouvelle",
  "kind.one_time.hint": "Des frais ou un achat à vie",
  "kind.top_up.hint": "Crédits ou solde prépayés, comme +10 $ sur OpenRouter",
  "kind.refund.hint": "Argent que le service vous a rendu",
  "status.paid": "Payé",
  "status.pending": "En attente",
  "status.void": "Annulé",
  "status.failed": "Échoué",
  "account.status.active": "Actif",
  "account.status.scheduled": "Commence plus tard",
  "account.status.due_soon": "Renouvellement proche",
  "account.status.grace": "En retard, délai de grâce",
  "account.status.expired": "Expiré",
  "account.status.ended": "Terminé",
  "account.status.one_time": "Sans renouvellement",
  "account.status.empty": "Aucun paiement",
  "account.status.banned": "Banni",
  "account.kyc": "Vérifié avec des documents (KYC)",
  "account.kycHint": "Identité vérifiée avec des documents",
  "account.banned": "Banni par le service",
  "account.bannedOn": "Banni le",
  "account.bannedHint":
    "La période payée après le bannissement ne compte pas comme accès ; l’argent reste dans les totaux.",
  "action.cancelRenewal": "Résilier l’abonnement",
  "action.resumeRenewal": "Reprendre les renouvellements",
  "action.markBanned": "Marquer comme banni",
  "action.unban": "Lever le bannissement",
  "account.cancelled": "Abonnement résilié : plus aucun renouvellement prévu",
  "account.resumed": "Renouvellements repris",
  "account.bannedToast": "Compte marqué comme banni",
  "subs.bannedOn": "Banni le {date}",
  "renewal.auto": "Renouvellement auto",
  "renewal.manual": "Renouvelé à la main",
  "renewal.off": "Résilié",
  "interval.day": "jour",
  "interval.week": "semaine",
  "interval.month": "mois",
  "interval.year": "an",
  "interval.every": "Tous les {count} {unit}",
  "interval.monthly": "Mensuel",
  "interval.yearly": "Annuel",
  "overview.title": "Aperçu",
  "overview.subtitle": "Où va votre argent, en {currency}.",
  "overview.thisMonth": "Ce mois-ci",
  "overview.lastMonth": "Le mois dernier",
  "overview.runRate": "Coût mensuel courant",
  "overview.runRateHint": "Ce que coûtent par mois les renouvellements actifs",
  "overview.yearToDate": "Depuis le début de l’année",
  "overview.last12": "12 derniers mois",
  "overview.allTime": "Depuis le début",
  "overview.activeAccounts":
    "{count, plural, one {# compte actif} many {# comptes actifs} other {# comptes actifs}} sur {services, plural, one {# service} many {# services} other {# services}}",
  "overview.spendByMonth": "Dépenses par mois",
  "overview.byService": "Par service",
  "overview.upcoming": "Prochains renouvellements",
  "overview.upcomingEmpty": "Aucun renouvellement dans les 30 prochains jours.",
  "overview.dueIn": "dans {days} j",
  "overview.dueToday": "aujourd’hui",
  "overview.paidBackBy": "Remboursé par {name}",
  "overview.overdue": "en retard de {days} j",
  "overview.other": "Autre",
  "overview.recent": "Paiements récents",
  "overview.incomplete":
    "{count, plural, one {# paiement n’a pas encore de taux de change et n’est pas inclus dans les totaux.} many {# paiements n’ont pas encore de taux de change et ne sont pas inclus dans les totaux.} other {# paiements n’ont pas encore de taux de change et ne sont pas inclus dans les totaux.}}",
  "overview.range.12": "12 mois",
  "overview.range.24": "24 mois",
  "overview.range.all": "Tout",
  "empty.title": "Votre registre est vide",
  "empty.body":
    "Enregistrez le premier paiement. Services, comptes et formules peuvent être créés directement dans le formulaire.",
  "payments.title": "Paiements",
  "payments.subtitle":
    "Chaque prélèvement, remboursement marchand et facture, tels qu’enregistrés.",
  "payments.count":
    "{count, plural, one {# écriture} many {# écritures} other {# écritures}}",
  "payments.selected": "{count} sélectionnés",
  "payments.filter.service": "Service",
  "payments.filter.all": "Tous",
  "payments.filter.kind": "Type",
  "payments.filter.status": "Statut",
  "payments.filter.review": "À vérifier",
  "payments.filter.reviewHint":
    "Abonnement sans formule, sans taux de change, ou hors de la devise de la carte",
  "payments.filter.excluded": "Exclus des totaux",
  "payments.col.date": "Date",
  "payments.col.service": "Service",
  "payments.col.plan": "Formule",
  "payments.col.amount": "Montant",
  "payments.col.converted": "En {currency}",
  "payments.col.channel": "Via",
  "payments.noResults": "Aucun paiement ne correspond à ces filtres.",
  "payments.selectRow": "Sélectionner {name}, {date}",
  "payments.duplicateOf": "Doublon d’une autre écriture — non compté",
  "payments.fromBalance": "Sur solde",
  "payments.fromBalanceHint":
    "Payé avec le solde du service — compté via la recharge",
  "payments.toBalance": "Sur le solde",
  "payments.toBalanceHint":
    "Recrédité sur le solde du service — non compté dans les totaux",
  "payments.refundOf": "Remboursement marchand d’un paiement",
  "payments.noRate": "Pas encore de taux de change pour ce jour",
  "payments.deleteConfirm":
    "Supprimer {count, plural, one {# paiement} many {# paiements} other {# paiements}} ? Cette action est irréversible.",
  "payments.deleted":
    "{count, plural, one {# paiement supprimé} many {# paiements supprimés} other {# paiements supprimés}}",
  "payments.updated":
    "{count, plural, one {# paiement mis à jour} many {# paiements mis à jour} other {# paiements mis à jour}}",
  "payments.pickDuplicate": "Choisir l’écriture principale",
  "payments.pickDuplicateHint":
    "Le paiement sélectionné reste dans l’historique mais n’est plus compté dans les totaux.",
  "payments.period": "{start} – {end}",
  "subs.title": "Abonnements",
  "subs.subtitle":
    "Les services, les comptes que vous payez et l’évolution de leurs formules.",
  "subs.accounts":
    "{count, plural, one {# compte} many {# comptes} other {# comptes}}",
  "subs.spent": "Dépensé",
  "subs.perMonth": "/mois",
  "subs.coveredUntil": "Payé jusqu’au {date}",
  "subs.lapsedOn": "Expiré le {date}",
  "subs.nextDue": "Prochain le {date}",
  "subs.balance": "Solde",
  "subs.payments":
    "{count, plural, one {# paiement} many {# paiements} other {# paiements}}",
  "subs.timeline": "Historique des formules",
  "subs.noPlan": "Formule non définie",
  "subs.upgrade": "Montée en gamme",
  "subs.downgrade": "Baisse de gamme",
  "subs.switch": "Changement de formule",
  "subs.showInactive":
    "Afficher {count, plural, one {# compte inactif} many {# comptes inactifs} other {# comptes inactifs}}",
  "subs.showArchived": "Afficher les archives",
  "subs.emptyService":
    "Aucun compte pour l’instant. Ajoutez-en un, ou enregistrez un paiement et il sera créé.",
  "subs.emptyTitle": "Aucun abonnement pour l’instant",
  "subs.emptyBody":
    "Ajoutez un service que vous payez, ou enregistrez un paiement : il apparaîtra ici.",
  "money.methodsEmpty":
    "Aucune carte ni aucun compte pour l’instant. Ajoutez ceux avec lesquels vous payez pour voir ce qui passe par chacun.",
  "service.plans": "Formules",
  "service.plansHint":
    "Le rang ordonne les niveaux pour détecter les montées et baisses de gamme.",
  "service.accounts": "Comptes",
  "service.archive": "Archivés · {count}",
  "service.archiveBanned": "Archiver les bannis ({count})",
  "service.archivedBanned": "Archivés : {count}",
  "service.history": "Historique",
  "service.deleteConfirm":
    "Supprimer {name} ? Possible uniquement s’il n’a aucun paiement.",
  "service.notFound": "Service introuvable",
  "form.payment.new": "Nouveau paiement",
  "form.payment.edit": "Modifier le paiement",
  "form.payment.changePlan": "Changer de formule",
  "form.replacingHint": "Remplace {plan} — sa période se terminera le {date}",
  "form.proratedRefund": "Remboursement au prorata de l’ancienne formule",
  "form.proratedRefundHint":
    "Noter le remboursement dû pour les jours non utilisés (en attente jusqu’à réception)",
  "form.endRefundedPeriod": "Arrêter l’abonnement à cette date",
  "form.endRefundedPeriodHint":
    "Raccourcit la période remboursée au {date} pour qu’elle ne compte plus comme active",
  "form.service": "Service",
  "form.servicePlaceholder": "Claude, Netflix, iCloud…",
  "form.createService": "Créer « {name} »",
  "form.account": "Compte",
  "form.accountPlaceholder": "Principal",
  "form.createAccount": "Créer le compte « {name} »",
  "form.plan": "Formule",
  "form.planPlaceholder": "Pro, Max 20x…",
  "form.createPlan": "Créer la formule « {name} »",
  "form.noPlan": "Sans formule",
  "form.kind": "Type",
  "form.amount": "Montant",
  "form.currency": "Devise",
  "form.date": "Payé le",
  "form.status": "Statut",
  "form.fromBalance": "Payé avec le solde du service",
  "form.fromBalanceHint":
    "Compté via la recharge — sans carte, payeur ni budget",
  "form.toBalance": "Recrédité sur le solde du service",
  "form.toBalanceHint":
    "Rajoute au solde — non compté comme un remboursement sur une carte",
  "form.period": "Couvre",
  "form.periodAuto":
    "Une période de facturation à partir de la date de paiement",
  "form.periodStart": "Du",
  "form.periodEnd": "Au",
  "form.periodMonths": "{count} mois",
  "form.periodYears": "{count, plural, one {# an} many {# ans} other {# ans}}",
  "form.seats": "Sièges",
  "form.channel": "Payé via",
  "form.channelPlaceholder": "Direct, revendeur, un ami…",
  "form.note": "Note",
  "form.notePlaceholder": "Tout ce qui mérite d’être retenu",
  "form.more": "Plus de détails",
  "form.credited": "Crédité",
  "form.notCredited": "{amount} non crédités",
  "form.faceValue": "Valeur faciale",
  "form.faceValueHint":
    "Le prix dans une autre devise, quand une carte ou un revendeur a débité dans celle-ci",
  "form.externalId": "N° de commande / facture",
  "form.sourceUrl": "Lien",
  "form.name": "Nom",
  "form.website": "Site web",
  "form.category": "Catégorie",
  "form.categoryPlaceholder": "IA, Vidéo, Cloud…",
  "form.color": "Couleur",
  "form.graceDays": "Délai de grâce, en jours",
  "form.graceHint":
    "Durée de l’accès après la fin d’une période. Un paiement pendant ce délai prolonge l’abonnement. Vide : {days, plural, one {# jour} many {# jours} other {# jours}}.",
  "form.notes": "Notes",
  "form.label": "Libellé",
  "form.login": "Identifiant ou e-mail",
  "form.loginHint": "Stocké uniquement sur votre serveur",
  "form.renewal": "Renouvellement",
  "form.interval": "Période de facturation",
  "form.rank": "Rang du niveau",
  "form.listPrice": "Prix catalogue",
  "form.required": "Obligatoire",
  "form.invalidAmount": "Saisissez un montant comme 19.99",
  "form.webAddressInvalid":
    "Saisissez une adresse web comme https://example.com, ou videz le champ",
  "form.webAddressTooLong": "L’adresse est trop longue",
  "form.saved": "Enregistré",
  "form.created": "Enregistré",
  "icon.change": "Changer l’icône",
  "icon.title": "Icône",
  "icon.catalog": "Icônes de marques",
  "icon.searchPlaceholder": "Rechercher parmi 3 400 marques…",
  "icon.fromWebsite": "Depuis le site web",
  "icon.upload": "Importer",
  "icon.monogram": "Utiliser les initiales",
  "icon.fetched": "Icône récupérée sur le site web",
  "icon.uploaded": "Icône importée",
  "icon.tooLarge": "L’image doit faire moins de 300 Ko",
  "icon.fetchFailed":
    "Impossible de récupérer une icône sur ce site. Importez-en une à la place.",
  "icon.needsWebsite": "Indiquez d’abord le site web",
  "icon.attribution":
    "Icônes de marques par Simple Icons (CC0). Les marques appartiennent à leurs propriétaires.",
  "icon.hintNew":
    "Importez ou récupérez depuis le site web après l’enregistrement.",
  "settings.section.general": "Région et devise",
  "settings.section.generalHint":
    "Langue, fuseau horaire et devise d’affichage des totaux.",
  "settings.section.appearance": "Apparence",
  "settings.section.appearanceHint":
    "Thèmes clair et sombre, vos propres thèmes et effets.",
  "settings.section.data": "Données",
  "settings.section.dataHint": "Taux de change, sauvegardes et imports.",
  "nav.badge.spending": "{n} à trier ou vérifier",
  "nav.badge.subscriptions": "{n} à renouveler bientôt ou en délai de grâce",
  "nav.badge.money":
    "{n, plural, one {# prélèvement} many {# prélèvements} other {# prélèvements}} à réclamer",
  "error.updating": "Mise à jour de l’app vers la nouvelle version…",
  "error.title": "Impossible d’afficher cette page.",
  "error.retry": "Réessayer",
  "error.network":
    "La connexion au serveur a échoué. Vérifiez-la, puis actualisez la page pour voir si cela a été enregistré.",
  "error.unexpected": "Un problème est survenu. Réessayez.",
  "error.invalid":
    "Certaines informations ne sont pas valides. Vérifiez-les et réessayez.",
  "error.signedOut":
    "Votre session a pris fin. Reconnectez-vous pour continuer.",
  "error.signInAgain": "Reconnectez-vous pour faire cela.",
  "error.forbidden": "Vous n’avez pas l’autorisation de faire cela.",
  "error.viewOnly": "Dans cet espace, vous pouvez seulement consulter.",
  "error.notFound":
    "Cet élément n’existe plus. Actualisez la page pour voir l’état actuel.",
  "error.conflict":
    "Rien n’a été enregistré : cela contredit ce qui est déjà saisi.",
  "error.tooLarge": "Le fichier est trop volumineux.",
  "error.unreadable": "Dues n’a pas pu lire cela. Vérifiez et réessayez.",
  "error.tooMany": "Trop de tentatives. Attendez une minute et réessayez.",
  "error.busy": "Le serveur est occupé. Réessayez dans un instant.",
  "error.server":
    "Le serveur n’a pas pu terminer cette action. Actualisez la page pour voir si elle a été enregistrée avant de réessayer.",
  "error.demo": "Ce n’est pas disponible dans la démo.",
  "error.blocked": "Ce compte est bloqué. Adressez-vous à un admin du serveur.",
  "error.setupToken":
    "Ce jeton de configuration est incorrect. Copiez-le à nouveau depuis le serveur.",
  "error.setupDone": "Ce serveur est déjà configuré. Connectez-vous plutôt.",
  "error.payerNameTaken":
    "Un autre payeur porte déjà ce nom. Choisissez-en un autre.",
  "error.serviceNameTaken":
    "Un autre service porte déjà ce nom. Choisissez-en un autre.",
  "error.planNameTaken":
    "Ce service a déjà une formule de ce nom. Choisissez-en un autre.",
  "error.usernameTaken":
    "Ce nom d’utilisateur est pris. Choisissez-en un autre.",
  "error.usernameRules":
    "Un nom d’utilisateur compte de 3 à 30 lettres latines, chiffres, points, tirets ou tirets bas.",
  "error.passwordShort": "Le mot de passe doit compter au moins 10 caractères.",
  "error.passwordLong": "Le mot de passe est trop long.",
  "error.wrongPassword": "Le mot de passe actuel est incorrect.",
  "error.payerHasRequests":
    "Ce payeur a des demandes, il ne peut donc pas être supprimé. Supprimez d’abord les demandes, ou archivez le payeur.",
  "error.payerFundsBudget":
    "Ce payeur alimente un budget, il ne peut donc pas être supprimé. Archivez-le plutôt.",
  "error.serviceHasPayments":
    "Ce service a encore des paiements. Déplacez-les ou supprimez-les d’abord.",
  "error.accountHasPayments":
    "Ce compte a encore des paiements. Déplacez-les ou supprimez-les d’abord.",
  "error.moneyAccountHasImports":
    "Supprimez ou annulez d’abord les imports de relevés de ce compte.",
  "error.moneyAccountCurrency":
    "Un compte qui a des opérations garde sa devise. Ajoutez un autre compte pour la nouvelle.",
  "error.statementLineDelete":
    "Les lignes d’un relevé ne peuvent pas être supprimées. Annulez plutôt leur import.",
  "error.budgetHasCharges":
    "Des débits sont rattachés à ce budget. Déplacez-les d’abord ou arrêtez le budget.",
  "error.budgetPastMonths":
    "Ce budget a déjà compté des mois passés. Arrêtez-le et créez-en un nouveau pour changer ce qu’il compte.",
  "error.budgetPastMonthsStop":
    "Ce budget a déjà compté des mois passés. Arrêtez-le plutôt.",
  "error.inRequest":
    "Cela fait partie d’une demande de remboursement. Supprimez d’abord la demande.",
  "error.importInRequest":
    "Des lignes de cet import font partie d’une demande de remboursement. Supprimez d’abord la demande.",
  "error.requestPaid":
    "De l’argent a déjà été reçu pour cette demande. Annulez d’abord ce remboursement.",
  "error.moreThanOwed": "C’est plus que ce qui reste dû.",
  "error.partOfPayback":
    "Cela fait partie d’un remboursement plus large. Annulez plutôt le remboursement entier.",
  "error.markPaymentPaidBack":
    "Marquez plutôt le paiement de l’abonnement comme remboursé.",
  "error.periodOrder": "La période ne peut pas se terminer avant de commencer.",
  "error.splitLines": "Les lignes ventilées se modifient une par une.",
  "error.cardCurrency": "Définissez d’abord la devise de la carte.",
  "error.unsafePattern":
    "Ce motif ne peut pas être utilisé. Simplifiez-le et réessayez.",
  "error.onlyWorkspace":
    "C’est votre seul espace. Créez-en un autre avant de le supprimer.",
  "error.onlyMember": "Vous êtes le seul membre. Supprimez plutôt l’espace.",
  "error.lastOwner":
    "Un espace doit avoir au moins un propriétaire. Nommez d’abord quelqu’un d’autre propriétaire.",
  "error.theyLastOwner":
    "Cette personne est la seule propriétaire d’un espace partagé. Nommez d’abord quelqu’un d’autre propriétaire.",
  "error.ownAccountDelete": "Vous ne pouvez pas supprimer votre propre compte.",
  "error.ownAccountBlock": "Vous ne pouvez pas bloquer votre propre compte.",
  "error.lastAdmin":
    "Un serveur doit avoir au moins un admin. Nommez d’abord quelqu’un d’autre admin.",
  "error.themeLimit":
    "Vous pouvez garder jusqu’à 24 thèmes personnels. Supprimez-en un pour en ajouter un autre.",
  "error.contrast":
    "Certaines couleurs manquent de contraste. Ajustez-les et enregistrez à nouveau.",
  "error.calendarsOff": "Les calendriers sont désactivés sur ce serveur.",
  "error.sessionGone": "Cette session est déjà terminée.",
  "error.thisSession":
    "Pour terminer la session sur cet appareil, déconnectez-vous.",
  "error.linkExpired":
    "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau.",
  "error.fileEmpty": "Le fichier est vide ou trop volumineux.",
  "error.notStatement":
    "Ce fichier ne ressemble pas à un relevé bancaire que Dues sait lire.",
  "error.statementRows":
    "Le relevé contient trop de lignes. Exportez une période plus courte.",
  "error.pdfPages":
    "Le PDF a trop de pages ({count} au plus). Exportez une période plus courte.",
  "error.statementCurrencyCode":
    "Le relevé est dans une devise que Dues ne connaît pas ({currency}).",
  "error.statementEmpty": "Aucune opération n’a été trouvée dans le relevé.",
  "error.statementAccount":
    "Aucun numéro de compte n’a été trouvé dans le relevé.",
  "error.statementColumns":
    "Il manque au relevé des colonnes dont Dues a besoin. Exportez-le à nouveau au format habituel de la banque.",
  "error.statementQuote":
    "Le fichier CSV est endommagé : un guillemet n’est jamais fermé.",
  "error.pictureType": "Utilisez une image PNG, JPEG ou WebP.",
  "error.pictureSize": "L’image est trop volumineuse.",
  "error.iconType": "Utilisez une image PNG, JPEG, WebP, GIF, ICO ou SVG.",
  "error.iconSize": "L’image dépasse 300 Ko.",
  "error.iconWebsite": "Indiquez d’abord le site du service.",
  "error.changedMeanwhile":
    "Quelque chose a changé entre-temps. Actualisez la page et réessayez.",
  "error.paymentTaken":
    "Ce paiement est déjà confirmé pour une autre ligne de relevé. Choisissez-en un autre pour cette ligne.",
  "error.accountCurrency":
    "Cette carte ou ce compte est désormais tenu en {currency}. Vérifiez le montant et enregistrez de nouveau.",
  "error.applied":
    "La modification a été enregistrée, mais sa confirmation s’est perdue. Actualisez la page pour la voir, et ne la refaites pas.",
  "error.noRate":
    "Il n’y a pas de taux de change pour {currency} le {day}, le montant ne peut donc pas encore être converti.",
  "error.budgetOverlap":
    "À partir du {day}, deux budgets compteraient les mêmes débits. Arrêtez l’un d’eux avant ce jour ou réduisez ses devises.",
  "error.periodEndRange":
    "La période d’un mois se termine entre son premier jour, le {day}, et la fin du mois suivant.",
  "error.budgetRunsAgain":
    "Ce budget reprend à partir du {day}, et les jours déjà comptés gardent ce qu’ils ont compté. Arrêtez-le à partir d’un mois qui n’a pas commencé.",
  "error.budgetStopped":
    "Ce budget s’est arrêté le {day}. Relancez-le à partir de ce jour ou d’un mois plus tard.",
  "error.budgetStopBegun":
    "Un budget s’arrête là où commence l’un de ses mois, et celui-ci a commencé le {day}. Arrêtez-le à partir d’un mois qui n’a pas commencé.",
  "error.budgetEnds":
    "Un budget garde au plus {count, plural, one {# mois} many {# mois} other {# mois}} qui se terminent plus tôt.",
  "error.budgetNoPeriod":
    "Le budget n’a pas de période en {month} à terminer. Donnez d’abord un montant à ce mois.",
  "error.repeatDebit":
    "Seuls les prélèvements d’abonnement sans paiement associé peuvent faire l’objet d’un rappel.",
  "error.offBudget":
    "Un débit exclu des budgets ne peut pas compter pour l’un d’eux.",
  "error.paidBackBudget":
    "Un débit que quelqu’un rembourse ne compte pour aucun budget.",
  "error.balanceTopUp":
    "Une recharge alimente le solde et ne peut pas être payée avec celui-ci.",
  "error.balanceCard":
    "Un débit payé avec le solde n’a pas de carte — c’est la recharge qui a été payée par carte.",
  "error.balancePayer":
    "Un débit payé avec le solde est remboursé avec la recharge, pas séparément.",
  "error.balanceBudget":
    "Un débit payé avec le solde ne compte pour aucun budget — la recharge, oui.",
  "error.balanceLinkedLine":
    "Déliez d’abord la ligne de relevé avant de marquer ce paiement comme payé avec le solde.",
  "error.replaceNeeded":
    "Choisissez l’abonnement remplacé pour noter un remboursement au prorata.",
  "error.replaceKind":
    "Seul un nouvel abonnement peut remplacer une période précédente.",
  "error.replaceAccount": "Le paiement remplacé appartient à un autre compte.",
  "error.replacePaid":
    "Seule une période d’abonnement payée peut être remplacée.",
  "error.replaceOrder":
    "La nouvelle formule ne peut pas commencer avant le début de la période remplacée.",
  "error.replaceEnded":
    "La période remplacée est déjà terminée avant le début de la nouvelle formule.",
  "error.nothingToRequest": "Il n’y a plus rien à demander.",
  "error.onlyPaid": "Seuls les débits payés et comptés peuvent être demandés.",
  "error.nothingOwed":
    "Les débits et remboursements choisis ne laissent rien de dû.",
  "error.paysForNothing": "Cet argent ne couvre rien de ce qui reste dû.",
  "error.requestTotal": "Le total de la demande doit être supérieur à zéro.",
  "error.statementCurrency":
    "Le relevé est en {statement} et le compte en {account}. Choisissez un compte en {statement}.",
  "error.accountAmount":
    "Le compte est en {currency} : saisissez le montant seul.",
  "error.cardDrawsOn":
    "Cette carte est débitée sur {name}, en {currency}, elle est donc débitée en {currency}.",
  "error.cardOtherAccount": "Cette carte est débitée sur un autre compte.",
  "error.cardAccountCurrency":
    "Cette carte est débitée en {card} et le compte est en {account}.",
  "error.cardChargedIn":
    "Cette carte est débitée en {card} : saisissez ce qui a été débité en {card}, avec le prix en {price} comme valeur faciale.",
  "error.twoAccounts":
    "Deux comptes du relevé ne peuvent pas aller vers le même compte.",
  "error.wholeLine":
    "Seule une ligne comptabilisée entière peut être le débit d’un paiement.",
  "error.linkHidden": "Ce lien ne peut plus être affiché. Créez-en un nouveau.",
  "error.noPassword": "Ce compte n’a pas de mot de passe.",
  "error.channelLimit":
    "Vous pouvez avoir au plus {count, plural, one {# canal} many {# canaux} other {# canaux}}. Supprimez-en un pour en ajouter un autre.",
  "error.pushLimit":
    "Vous pouvez avoir au plus {count, plural, one {# appareil} many {# appareils} other {# appareils}} pour les rappels push. Supprimez-en un pour en ajouter un autre.",
  "error.pictureDimensions":
    "Utilisez une image de 1024 × 1024 pixels au plus.",
  "error.stillSaving":
    "L’enregistrement est toujours en cours. Patientez un instant, puis réessayez ici.",
  "error.unclearSave":
    "On ne sait pas si cela a été enregistré. Actualisez la page et vérifiez avant de recommencer.",
  "error.nothingSavedReopen":
    "Rien n’a été enregistré. Fermez ce formulaire et réessayez.",
  "error.periodEndMismatch":
    "La période de {month} doit se terminer le {end}, mais elle commence le {start} et la suivante le {next}. Déplacez d’abord sa fin ou le début de la suivante.",
  "error.leftover":
    "Il reste {amount} une fois payé ce que couvre cet argent. Choisissez plus à couvrir, ou gardez le reste comme arrondi ou cadeau.",
  "error.nothingLeft": "Il ne reste rien à garder.",
  "error.notificationsOff":
    "Les notifications sont désactivées sur ce serveur.",
  "error.pushOff": "Les rappels push sont désactivés sur ce serveur.",
  "error.channelsOff": "Les canaux de rappel sont désactivés sur ce serveur.",
  "error.iconsOff": "Le téléchargement d’icônes est désactivé sur ce serveur.",
  "error.fxSyncOff":
    "Le téléchargement des taux de change est désactivé sur ce serveur.",
  "error.pushTaken":
    "Quelqu’un d’autre a activé les rappels dans ce navigateur.",
  "error.calendarExists":
    "Cet espace a déjà un lien de calendrier. Émettez-le de nouveau à la place.",
  "error.reenterCredentials":
    "Les identifiants enregistrés sont illisibles. Saisissez-les de nouveau.",
  "error.reenterAddress":
    "L’adresse enregistrée est illisible. Saisissez-la de nouveau.",
  "error.reenterToken":
    "Saisissez de nouveau le jeton d’accès pour le nouveau serveur.",
  "error.hasDuplicates":
    "D’autres enregistrements sont liés à ce paiement comme doublons. Détachez-les d’abord.",
  "error.linkPrimary":
    "Liez-le à l’enregistrement principal, pas à un autre doublon.",
  "error.networkRead":
    "Dues n’arrive pas à joindre le serveur. Vérifiez la connexion et réessayez.",
  "error.serverRead":
    "Le serveur n’a pas pu terminer cette action. Réessayez plus tard.",
  "error.statementTotals":
    "Toutes les opérations de ce relevé T-Bank n’ont pas pu être lues : ses totaux ne concordent pas. Exportez plutôt un CSV depuis le site de T-Bank.",
  "error.sberBalances":
    "Toutes les opérations de ce relevé Sber n’ont pas pu être lues : elles ne correspondent pas aux soldes qu’il indique, rien n’a donc été importé.",
  "error.sberOperation":
    "L’opération du {day} de ce relevé Sber (ligne {line} de son texte) n’a pas pu être lue : rien n’a été importé.",
  "error.sberOpening":
    "Le montant de l’opération du {day} de ce relevé Sber (ligne {line} de son texte) peut se lire de deux façons, et le solde initial ou les totaux du relevé, qui trancheraient, sont introuvables ou ne concordent pas. Rien n’a été importé.",
  "error.statementPdf":
    "Dues ne sait pas lire ce relevé PDF. Exportez un CSV ou un XLSX si votre banque le propose.",
  "error.statementFormat":
    "Aucune colonne de date et de montant n’a été trouvée dans ce relevé.",
  "error.statementUnreadable":
    "Ce fichier est illisible. Il est peut-être endommagé.",
  "error.crossOrigin":
    "Le serveur a refusé, car la page n’est pas ouverte à son adresse configurée (DUES_BASE_URL). Ouvrez Dues à cette adresse.",
  "error.channelSecretSize": "Un secret de signature fait de 24 à 64 octets.",
  "error.channelSecretPrefix": "Un secret de signature commence par whsec_.",
  "error.channelAddress":
    "Saisissez une adresse http ou https sans nom d’utilisateur ni mot de passe.",
  "error.channelTopic": "Lettres, chiffres, - et _ uniquement.",
  "error.channelTokenAscii":
    "Le jeton d’accès ne peut contenir que des lettres latines, des chiffres et une ponctuation simple.",
  "error.channelChatId": "La discussion est un numéro ou un @nom.",
  "error.channelBotToken":
    "Cela ne ressemble pas à un jeton de bot de @BotFather. Copiez-le à nouveau.",
  "error.channelServerQuery":
    "L’adresse du serveur ne peut pas contenir de requête.",
  "error.channelWebhook":
    "Utilisez l’adresse du webhook (…/api/webhook/<id>) ou un cloudhook Nabu Casa.",
  "tour.invite.title": "Bienvenue dans Dues",
  "tour.invite.body":
    "Une courte visite de Dues, sur les écrans que vous utiliserez vraiment. Vous pouvez l’arrêter à tout moment.",
  "tour.start": "Faire le tour",
  "tour.skip": "Passer",
  "tour.prev": "Retour",
  "tour.finish": "Terminer le tour",
  "tour.finishShort": "Terminer",
  "tour.close": "Fermer le tour",
  "tour.settings": "Visite guidée",
  "tour.settingsHint":
    "Une courte visite des écrans principaux, sur vos propres données.",
  "tour.again": "Revoir la visite",
  "tour.go.overview": "Ouvrir Aperçu",
  "tour.go.spending": "Ouvrir Dépenses",
  "tour.go.subscriptions": "Ouvrir Abonnements",
  "tour.go.service": "Ouvrir {name}",
  "tour.go.money": "Ouvrir Argent",
  "tour.go.next": "Suivant",
  "tour.month.title": "Ce que compte ce mois-ci",
  "tour.month.body":
    "Le total retient les écritures payées, déduction faite des remboursements qui ne reviennent pas sur le solde du service. Les doublons sont écartés. Un paiement réglé avec ce solde y est déjà, sous la forme de la recharge.",
  "tour.spend.title": "Ce qui est une dépense, et ce qui ne l’est pas",
  "tour.spend.body":
    "On trouve ici les dépenses courantes et les paiements d’abonnement. Les virements entre vos propres comptes n’augmentent pas le total.",
  "tour.subs.title": "Un abonnement, mois après mois",
  "tour.subs.body":
    "Les segments colorés montrent quelle formule était en cours et le temps que vous avez payé. Un trou signale une interruption de paiement.",
  "tour.service.title": "Quand tombe le prochain prélèvement",
  "tour.service.body":
    "Regardez la date à côté du statut. Dues attend le prochain prélèvement à la fin de la période payée.",
  "tour.service.noDueTitle": "Où en est ce compte",
  "tour.service.noDueBody":
    "Ce compte n’a pas de date de prélèvement attendue. À côté du statut figure son mode de renouvellement.",
  "tour.owed.title": "Ce qui doit encore revenir",
  "tour.owed.body":
    "Sous « Pas encore demandé » se trouve ce que vous avez payé pour quelqu’un tant que la demande n’est pas partie. Après la demande, le montant passe sous « Demandé, non payé » et attend son remboursement.",
  "tour.first.title": "Tout part d’un enregistrement",
  "tour.first.body":
    "L’abonnement est déjà en cours ? Indiquez la date du dernier paiement. Avec la période de facturation, Dues en déduit jusqu’à quelle date il est payé.",
  "tour.first.viewerBody":
    "Aucun paiement d’abonnement n’est encore enregistré et votre accès ici est en lecture seule. Dès qu’un éditeur en enregistre un, le total du mois apparaît ici.",
  "api.tokens": "Jetons d’accès",
  "api.tokensHint":
    "Un jeton agit au nom de la personne qui l’a créé, uniquement dans « {workspace} » et avec le seul accès accordé.",
  "api.create": "Créer un jeton",
  "api.none": "Aucun jeton pour l’instant",
  "api.noneHint":
    "Créez-en un pour connecter un agent, un script ou un Raccourci iPhone.",
  "api.optionsFor": "Options pour {name}",
  "api.createdTitle": "Enregistrez votre jeton",
  "api.secretHint":
    "Il n’est affiché qu’une seule fois. Enregistrez-le avant de fermer.",
  "api.editTitle": "Modifier le jeton",
  "api.regenerate": "Régénérer",
  "api.regenerateTitle": "Régénérer « {name} » ?",
  "api.regenerateHint":
    "{prefix} cesse de fonctionner immédiatement. Tout ce qui l’utilise aura besoin du nouveau jeton.",
  "api.regenerateHintOff":
    "Un nouveau secret le réactive. Tout ce qui utilisait {prefix} aura besoin du nouveau jeton.",
  "api.disable": "Désactiver",
  "api.enable": "Activer",
  "api.disabled": "Désactivé",
  "api.disabledToast": "« {name} » désactivé",
  "api.enabledToast": "« {name} » activé",
  "api.disableTitle": "Désactiver « {name} » ?",
  "api.disableHint":
    "Il cessera de fonctionner jusqu’à ce que {name} le réactive.",
  "api.itsMaker": "la personne qui l’a créé",
  "api.deleted": "« {name} » supprimé",
  "api.deleteTitle": "Supprimer « {name} » ?",
  "api.deleteHint":
    "Tout ce qui utilise {prefix} perd l’accès immédiatement. Cette action est irréversible.",
  "api.orphaned":
    "« {name} » a été créé après votre départ et n’a pas pu être supprimé. Supprimez-le dans API et agents de cet espace.",
  "api.lastUsed": "dernière utilisation {when}",
  "api.neverUsed": "pas encore utilisé",
  "api.col.key": "Clé",
  "api.col.lastUsed": "Dernière utilisation",
  "api.col.actions": "Actions",
  "api.unused": "Jamais",
  "api.by": "par {name}",
  "api.expires": "expire le {date}",
  "api.expired": "expiré le {date}",
  "api.noExpiry": "n’expire jamais",
  "api.access": "Accès",
  "api.access.read": "Lecture seule",
  "api.access.agent": "Lecture et écriture",
  "api.access.statements": "Relevés",
  "api.access.readHint": "Voit le registre, ne modifie rien.",
  "api.access.agentHint":
    "Ajoute et modifie les écritures. Ne supprime rien et ne gère pas l’espace.",
  "api.access.statementsHint":
    "Se limite à envoyer des relevés, ajouter des opérations et lister les comptes.",
  "api.scope.read": "lecture",
  "api.scope.write": "écriture",
  "api.scope.statements": "relevés",
  "api.expiry": "Expiration",
  "api.expiry.30": "Dans 30 jours",
  "api.expiry.90": "Dans 90 jours",
  "api.expiry.365": "Dans un an",
  "api.expiry.never": "Jamais",
  "api.expiryNeverHint":
    "Un jeton sans expiration fonctionne jusqu’à sa suppression. Préférez une date quand c’est possible.",
  "api.createTitle": "Nouveau jeton d’accès",
  "api.createHint":
    "Le jeton ne s’affiche qu’une seule fois, juste après sa création.",
  "api.name": "Nom",
  "api.namePlaceholder": "p. ex. Claude Code sur mon portable",
  "api.createSubmit": "Créer le jeton",
  "api.copy": "Copier",
  "api.copyToken": "Copier le jeton",
  "api.done": "OK",
  "api.connect": "Connexion",
  "api.client": "Où se connecter",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Autres clients MCP",
  "api.client.script": "Scripts",
  "api.client.iphone": "iPhone",
  "api.guide.token": "Créez un jeton avec l’accès « {access} ».",
  "api.guide.tokenAsk":
    "Seuls les propriétaires et les éditeurs de cet espace peuvent créer des jetons et connecter des agents.",
  "api.createFor": "Jeton pour {client}",
  "api.guide.claude.add": "Ajoutez Dues dans un terminal :",
  "api.guide.claude.check":
    "Dans Claude Code, lancez /mcp, choisissez « dues » et connectez-vous à Dues dans le navigateur qui s’ouvre :",
  "api.guide.cursor.add": "Ajoutez Dues à ~/.cursor/mcp.json :",
  "api.guide.cursor.check":
    "Dans Settings → MCP, cliquez sur Connect à côté de « dues » et connectez-vous à Dues.",
  "api.guide.codex.add": "Ajoutez Dues dans un terminal :",
  "api.guide.mcp.url":
    "Ajoutez un serveur MCP distant (Streamable HTTP) à l’adresse :",
  "api.guide.mcp.header": "Les autres envoient un jeton dans un en-tête :",
  "api.guide.mcp.oauth":
    "Les clients compatibles OAuth ouvrent Dues dans un navigateur pour la connexion.",
  "api.guide.script.try": "Placez le jeton dans DUES_TOKEN et essayez :",
  "api.guide.script.docs":
    "Chaque appel possible avec un jeton est décrit dans le fichier OpenAPI ci-dessous.",
  "api.guide.iphone.url": "URL :",
  "api.reference": "Référence",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Chaque opération qu’un jeton peut appeler, avec ses entrées et sorties.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint":
    "Un court guide pour les agents : comment se connecter, et les règles.",
  "api.copyUrl": "Copier l’adresse",
  "api.copySnippet": "Copier",
  "api.client.chat": "claude.ai et ChatGPT",
  "api.guide.claude.token":
    "Sur une machine sans navigateur, placez un jeton dans DUES_TOKEN et ajoutez Dues ainsi :",
  "api.guide.codex.login":
    "Connectez-vous à Dues dans le navigateur qui s’ouvre :",
  "api.guide.codex.token":
    "Sur une machine sans navigateur, placez un jeton dans DUES_TOKEN et ajoutez Dues ainsi :",
  "api.guide.cursor.token":
    "Pour utiliser un jeton, placez-le dans DUES_TOKEN et ajoutez ceci à côté de « url » :",
  "api.guide.chat.public":
    "claude.ai et ChatGPT se connectent depuis leurs propres serveurs : Dues doit donc avoir une adresse publique en HTTPS.",
  "api.guide.chat.notPublic":
    "claude.ai et ChatGPT se connectent depuis leurs propres serveurs et ne peuvent pas joindre {origin}. Il faut à Dues une adresse publique en HTTPS.",
  "api.guide.chat.add":
    "Ajoutez un connecteur personnalisé avec cette URL : dans claude.ai sous Settings → Connectors, dans ChatGPT sous Settings → Apps avec le mode développeur activé.",
  "api.guide.chat.signIn":
    "Connectez-vous à Dues quand c’est demandé et choisissez l’espace auquel il aura accès.",
  "api.apps": "Applications connectées",
  "api.appsHint":
    "Applications connectées à {workspace}. Chacune agit au nom de la personne qui l’a connectée.",
  "api.appsNone": "Aucune application connectée",
  "api.appsNoneHint":
    "Ajoutez Dues à un client MCP avec son adresse, puis connectez-vous.",
  "api.appUnnamed": "Application sans nom",
  "api.appBy": "connectée par {name}",
  "api.appByYou": "connectée par vous",
  "api.appRevoke": "Déconnecter",
  "api.appRevokeFor": "Déconnecter {name}",
  "api.appRevokeTitle": "Déconnecter « {name} » ?",
  "api.appRevokeHint":
    "Elle perd aussitôt l’accès à cet espace. Pour l’utiliser de nouveau, reconnectez-la depuis l’application.",
  "api.appRevoked": "« {name} » déconnectée",
  "oauth.title": "Connecter une application",
  "oauth.subtitle":
    "Elle agira en votre nom dans un espace, avec l’accès que vous choisissez.",
  "oauth.unnamed": "Application sans nom",
  "oauth.unverified": "nom non vérifié",
  "oauth.publishedAt": "Publiée sur {host}",
  "oauth.returnsTo": "Retour vers",
  "oauth.workspace": "Espace",
  "oauth.viewerOnly":
    "Vous pouvez seulement consulter cet espace : l’application pourra seulement le lire.",
  "oauth.noWorkspace": "Vous n’avez encore aucun espace à connecter.",
  "oauth.noAccess":
    "Votre rôle ne permet ce que demande cette application dans aucun de vos espaces.",
  "oauth.noScopes":
    "Dues ne peut pas proposer l’accès que demande cette application. Annulez, vérifiez ses réglages et connectez-la à nouveau.",
  "oauth.deny": "Annuler",
  "oauth.allow": "Autoriser",
  "oauth.signedInAs":
    "Connecté en tant que {name}. Vous pouvez déconnecter l’application à tout moment dans Réglages → API et agents.",
  "oauth.returning":
    "Retour vers {host}. Si rien ne se passe, revenez vous-même à l’application.",
  "oauth.denied":
    "L’application n’a pas été connectée. Vous pouvez fermer cet onglet.",
  "oauth.error.title": "Impossible de connecter l’application",
  "oauth.error.invalid":
    "L’application a envoyé une demande que Dues ne peut pas accepter. Relancez la connexion depuis l’application et vérifiez qu’elle utilise l’adresse qui se termine par /mcp.",
  "oauth.error.expired":
    "Cette demande a expiré. Relancez la connexion depuis l’application.",
  "oauth.error.switched":
    "Quelqu’un d’autre s’est connecté à Dues dans ce navigateur depuis l’ouverture de cette page : rien n’a été autorisé. Relancez la connexion depuis l’application.",
  "oauth.error.unavailable":
    "Dues n’a pas répondu. Vérifiez votre connexion et recommencez depuis l’application.",
  "oauth.error.failed":
    "Impossible de connecter l’application. Réessayez ou recommencez depuis l’application.",
  "oauth.openDues": "Ouvrir Dues",
  "settings.section.api": "API et agents",
  "settings.section.apiHint":
    "Laissez Claude, Codex, Cursor ou un script lire et remplir cet espace.",
  "agents.statementsMoved":
    "Les jetons pour envoyer des relevés depuis un téléphone ou un script se trouvent dans",
  "settings.section.notifications": "Notifications",
  "settings.section.notificationsHint":
    "Rappels de renouvellement sur votre téléphone et votre ordinateur.",
  "notify.unavailable":
    "Les notifications sont désactivées sur ce serveur. Son administrateur peut les activer (DUES_PUSH).",
  "notify.thisDevice": "Cet appareil",
  "notify.onTitle": "Rappels activés",
  "notify.onHint": "Cet appareil reçoit vos rappels de renouvellement.",
  "notify.offTitle": "Rappels désactivés",
  "notify.offHint": "Activez-les pour être prévenu avant les renouvellements.",
  "notify.turnOn": "Activer",
  "notify.turnOff": "Désactiver",
  "notify.turnedOn": "Rappels activés sur cet appareil",
  "notify.turnedOff": "Rappels désactivés sur cet appareil",
  "notify.enableFailed":
    "Impossible d’activer les rappels dans ce navigateur. Réessayez.",
  "notify.test": "Envoyer un test",
  "notify.testShort": "Test",
  "notify.testSent": "Test envoyé. Il devrait arriver en quelques secondes.",
  "notify.testFailed": "Le service push n’a pas accepté le test",
  "notify.testGone":
    "Cet appareil n’accepte plus les notifications. Réactivez-les depuis l’appareil.",
  "notify.insecure":
    "Les notifications nécessitent une connexion sécurisée. Ouvrez Dues à son adresse https://.",
  "notify.unsupported":
    "Ce navigateur ne peut pas recevoir de notifications. Chrome, Edge, Firefox et Safari le peuvent.",
  "notify.denied":
    "Les notifications sont bloquées pour Dues. Autorisez-les dans les réglages du navigateur pour ce site, puis rechargez.",
  "notify.deniedIos":
    "Les notifications sont bloquées pour Dues. Autorisez-les dans Réglages → Notifications → Dues.",
  "notify.install.title": "Ajoutez Dues à l’écran d’accueil",
  "notify.install.hint":
    "Sur iPhone et iPad, les rappels arrivent dans l’app Dues de l’écran d’accueil.",
  "notify.install.share": "Dans Safari, touchez Partager",
  "notify.install.add": "Choisissez Sur l’écran d’accueil",
  "notify.install.open":
    "Ouvrez Dues depuis l’écran d’accueil et activez les rappels",
  "notify.reminders": "Rappels",
  "notify.remindersHint":
    "Un récapitulatif par jour, seulement quand quelque chose arrive à échéance. Rien n’est répété.",
  "notify.ahead": "Rappel anticipé",
  "notify.aheadHint": "Avant chaque renouvellement.",
  "notify.ahead.none": "Aucun",
  "notify.ahead.days":
    "{count, plural, one {# jour} many {# jours} other {# jours}}",
  "notify.onTheDay": "Le jour même",
  "notify.onTheDayHint": "Quand un renouvellement tombe aujourd’hui.",
  "notify.overdue": "Renouvellements en retard",
  "notify.overdueHint":
    "Une seule fois, quand une période est terminée et qu’aucun renouvellement n’est encore noté.",
  "notify.time": "Heure",
  "notify.timeHint":
    "Quand arrive le récapitulatif. « Comme l’appareil » utilise le fuseau du téléphone ou de l’ordinateur à rappels sur lequel vous avez ouvert Dues en dernier.",
  "notify.details": "Noms et montants",
  "notify.detailsHint":
    "Affichés sur l’écran verrouillé. Désactivé : « Dues · 2 renouvellements bientôt ».",
  "notify.workspaces": "Espaces",
  "notify.workspacesHint": "Les espaces dont vous recevez les rappels.",
  "notify.devices": "Appareils",
  "notify.devicesHint":
    "Où vont vos rappels. Vous déconnecter d’un appareil les y arrête.",
  "notify.remove": "Retirer",
  "notify.deviceRemoved": "Appareil retiré",
  "notify.addedOn": "Ajouté le {date}",
  "notify.lastDelivered": "dernier envoi {when}",
  "notify.failing":
    "{count, plural, =1 {Le dernier envoi a échoué} one {# envoi a échoué} many {# envois ont échoué} other {# envois ont échoué}}",
  "notify.pushOff":
    "Les notifications push sont désactivées sur ce serveur. Les canaux ci-dessous fonctionnent toujours.",
  "channels.title": "Canaux",
  "channels.hint":
    "Le même récapitulatif quotidien dans ntfy, Telegram, Home Assistant ou n’importe quel webhook. Fonctionne sans HTTPS et dans tout navigateur.",
  "channels.add": "Ajouter un canal",
  "channels.addTitle": "Ajouter un canal",
  "channels.addHint":
    "Dues envoie ici votre récapitulatif quotidien, à l’heure définie dans Rappels. Rien d’autre.",
  "channels.editTitle": "Modifier {name}",
  "channels.addSubmit": "Ajouter et envoyer un test",
  "channels.saveTurnOn": "Enregistrer et activer",
  "channels.kind": "Destination",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint": "L’app ntfy, sur ntfy.sh ou votre propre serveur",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Un message de votre propre bot",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint":
    "Déclencher une automatisation à la maison",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "JSON signé pour n8n, Zapier ou votre propre code",
  "channels.name": "Nom",
  "channels.savedSecret": "Enregistré. Laissez vide pour le conserver.",
  "channels.privacyDetails":
    "{count, plural, one {Les rappels de # espace} many {Les rappels de # espaces} other {Les rappels de # espaces}}, avec noms de services et montants, seront envoyés à {service}. Désactivez « Noms et montants » dans Rappels pour n’envoyer qu’un nombre.",
  "channels.privacyQuiet":
    "Seul le nombre de renouvellements à venir est envoyé à {service} : « Noms et montants » est désactivé.",
  "channels.test": "Test",
  "channels.sendTest": "Envoyer un test",
  "channels.testSent": "Test envoyé",
  "channels.testFailed": "Le test n’est pas passé",
  "channels.addedTested": "Canal ajouté. Un test est en route.",
  "channels.addedFailed": "Canal ajouté, mais le test n’est pas passé",
  "channels.toggle": "Envoyer les rappels à {name}",
  "channels.optionsFor": "Options pour {name}",
  "channels.edit": "Modifier",
  "channels.remove": "Retirer",
  "channels.removeTitle": "Retirer {name} ?",
  "channels.removeHint":
    "Les rappels n’y seront plus envoyés. Ses jetons sont supprimés.",
  "channels.removed": "{name} retiré",
  "channels.rotate": "Nouveau secret de signature",
  "channels.rotateTitle": "Créer un nouveau secret de signature ?",
  "channels.rotateHint":
    "L’ancien cesse de fonctionner immédiatement : mettez à jour le récepteur avec le nouveau.",
  "channels.secretTitle": "Secret de signature",
  "channels.secretHint":
    "Il n’est affiché qu’une seule fois. Le récepteur s’en sert pour vérifier l’en-tête webhook-signature (Standard Webhooks).",
  "channels.copySecret": "Copier le secret de signature",
  "channels.reenter":
    "Le serveur ne peut plus lire ce qui a été enregistré pour ce canal. Saisissez à nouveau son adresse, son jeton ou son sujet.",
  "channels.changedElsewhere":
    "Ce canal a été modifié entre-temps. Rouvrez-le pour le modifier.",
  "channels.attention": "À vérifier",
  "channels.off": "Désactivé",
  "channels.lastSent": "Dernier envoi {when}",
  "channels.neverSent": "Rien d’envoyé pour l’instant",
  "channels.paused.failing":
    "En pause après des échecs répétés. Corrigez les réglages, puis réactivez-le.",
  "channels.paused.reset":
    "En pause pour la sécurité du compte. Ne le réactivez que si vous reconnaissez cette destination et lui faites confiance.",
  "channels.paused.secrets":
    "Son jeton n’est plus lisible sur le serveur. Activez-le pour le saisir à nouveau.",
  "channels.error.unauthorized": "Le jeton ou le mot de passe a été refusé",
  "channels.error.forbidden": "Publication non autorisée à cet endroit",
  "channels.error.not_found":
    "Introuvable : vérifiez l’adresse, le sujet ou la discussion",
  "channels.error.rejected": "Le service a refusé le message ({status})",
  "channels.error.rate_limited": "Trop de messages : nouvel essai plus tard",
  "channels.error.server_error":
    "Le service a rencontré un problème ({status})",
  "channels.error.network": "Connexion impossible",
  "channels.error.timeout": "Pas de réponse à temps",
  "channels.error.private_address":
    "Sur un réseau privé : l’admin du serveur peut l’autoriser avec DUES_CHANNEL_PRIVATE_NETWORKS",
  "channels.error.insecure": "Utilisez https pour une adresse sur internet",
  "channels.error.redirect":
    "L’adresse redirige ailleurs : utilisez l’adresse finale",
  "channels.error.secrets_unreadable": "Le jeton enregistré est illisible",
  "channels.error.conflict": "Le bot est utilisé par autre chose",
  "channels.ntfy.server": "Serveur",
  "channels.ntfy.serverHint": "ntfy.sh, ou l’adresse de votre propre ntfy.",
  "channels.ntfy.topic": "Sujet",
  "channels.ntfy.topicHint": "Abonnez-vous à ce sujet dans l’app ntfy.",
  "channels.ntfy.topicPublicHint":
    "Sur ntfy.sh, toute personne qui connaît un sujet peut le lire : gardez ce long nom aléatoire. Abonnez-vous-y dans l’app ntfy.",
  "channels.ntfy.generate": "Nouveau nom",
  "channels.ntfy.token": "Jeton d’accès",
  "channels.ntfy.tokenHint":
    "Uniquement pour un serveur ou un sujet qui l’exige : tk_… depuis votre compte ntfy, ou user:password.",
  "channels.ntfy.removeToken": "Retirer",
  "channels.ntfy.priority": "Priorité",
  "channels.ntfy.priority.1": "Min",
  "channels.ntfy.priority.2": "Basse",
  "channels.ntfy.priority.3": "Normale",
  "channels.ntfy.priority.4": "Haute",
  "channels.ntfy.priority.5": "Max",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Jeton du bot",
  "channels.telegram.tokenHint":
    "Créez un bot avec @BotFather et collez le jeton qu’il vous donne. Il reste sur le serveur.",
  "channels.telegram.chat": "Discussion",
  "channels.telegram.chatHint":
    "Envoyez /start à votre bot (ou ajoutez-le à un groupe), puis appuyez sur Rechercher.",
  "channels.telegram.find": "Rechercher",
  "channels.telegram.pick":
    "Discussions qui ont récemment écrit à @{bot}. Choisissez-en une.",
  "channels.telegram.none":
    "@{bot} n’a reçu aucun message depuis un jour. Envoyez-lui /start, puis appuyez à nouveau sur Rechercher.",
  "channels.telegram.lookupFailed": "Impossible d’interroger Telegram",
  "channels.telegram.webhookSet":
    "Ce bot a un webhook configuré, ses messages partent donc ailleurs. Utilisez un bot dédié à Dues.",
  "channels.telegram.type.private": "Privée",
  "channels.telegram.type.group": "Groupe",
  "channels.telegram.type.supergroup": "Groupe",
  "channels.telegram.type.channel": "Chaîne",
  "channels.telegram.thread": "ID du sujet",
  "channels.telegram.threadHint":
    "Facultatif, pour un sujet dans un groupe forum.",
  "channels.ha.url": "Adresse du webhook",
  "channels.ha.urlHint":
    "Depuis une automatisation avec un déclencheur Webhook : …/api/webhook/<id>. Home Assistant répond OK même pour un id inconnu, vérifiez donc que l’automatisation s’est exécutée après le test. Si Dues n’est pas sur votre réseau domestique, utilisez un cloudhook Nabu Casa ou désactivez « Only accessible from the local network ».",
  "channels.ha.example": "Exemple d’automatisation",
  "channels.webhook.url": "Adresse",
  "channels.webhook.urlHint":
    "Dues envoie un POST avec du JSON. Les adresses sur internet doivent utiliser https.",
  "channels.webhook.secret": "Secret de signature",
  "channels.webhook.secretHint":
    "Laissez vide pour en générer un. Ou collez votre propre secret whsec_….",
  "channels.webhook.example": "Ce que Dues envoie",
  "calendar.title": "Calendrier",
  "calendar.hint":
    "Les renouvellements dans Apple Calendar, Google Calendar, Outlook ou toute app qui s’abonne à une adresse de calendrier.",
  "calendar.unavailable":
    "Les abonnements de calendrier ne sont pas disponibles ici.",
  "calendar.off": "Pas de lien de calendrier",
  "calendar.issued": "Lien créé le {date}",
  "calendar.notFetched": "pas encore récupéré",
  "calendar.fetched": "dernière récupération par {client} {when}",
  "calendar.client.apple": "Apple Calendar",
  "calendar.client.google": "Google Calendar",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Une app de calendrier",
  "calendar.create": "Créer le lien",
  "calendar.created": "Lien de calendrier créé",
  "calendar.options": "Options du lien de calendrier",
  "calendar.reissue": "Régénérer le lien",
  "calendar.reissueTitle": "Régénérer le lien de calendrier ?",
  "calendar.reissueText":
    "Le lien actuel cesse immédiatement de fonctionner, dans toutes les apps de calendrier qui l’utilisent. Abonnez-vous à nouveau avec le nouveau lien.",
  "calendar.reissued": "Nouveau lien de calendrier créé",
  "calendar.turnOff": "Désactiver",
  "calendar.turnOffTitle": "Désactiver le lien de calendrier ?",
  "calendar.turnOffText":
    "Les apps de calendrier ne reçoivent plus de mises à jour mais gardent la dernière copie : supprimez-y aussi le calendrier.",
  "calendar.turnedOff": "Lien de calendrier désactivé",
  "calendar.amounts": "Montants",
  "calendar.amountsHint": "Dans les titres et notes des événements.",
  "calendar.language": "Langue",
  "calendar.savedLater":
    "Enregistré. Les apps de calendrier le prendront en compte à leur prochaine actualisation.",
  "calendar.apple": "Apple Calendar",
  "calendar.google": "Google Calendar",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (travail ou école)",
  "calendar.copy": "Copier le lien",
  "calendar.googleCopied": "Lien copié",
  "calendar.copyFailed":
    "Impossible de copier le lien. Copiez-le à la main, puis collez-le dans Google Calendar.",
  "calendar.googlePaste":
    "Dans Google Calendar, collez-le dans « URL de l’agenda » et choisissez Ajouter un agenda.",
  "calendar.shownOnce":
    "Affiché une seule fois. Gardez-le dans votre gestionnaire de mots de passe si vous comptez l’ajouter à d’autres apps : le régénérer le remplace partout.",
  "calendar.done": "OK",
  "calendar.local":
    "Google, Outlook, Fastmail et iCloud récupèrent les calendriers depuis leurs propres serveurs et ne peuvent pas atteindre {host}. Apple Calendar sur un Mac (Sur mon Mac) ou un iPhone sur ce réseau le peuvent.",
  "calendar.insecure":
    "{host} n’est pas en https : le lien circule sans chiffrement, et Google et Outlook peuvent le refuser.",
  "calendar.howTitle": "Bon à savoir",
  "calendar.how.overview":
    "Une vue d’ensemble, pas une alarme : les rappels viennent de cette page. Chaque abonnement affiche son prochain renouvellement ; ceux déjà notés restent à leur date pendant un mois.",
  "calendar.how.refresh":
    "Apple Calendar vérifie toutes les quelques heures. Google Calendar et Outlook peuvent mettre un jour ou plus, les changements y apparaissent donc en retard.",
  "calendar.how.public":
    "Google, Outlook, Fastmail et Apple Calendar dans iCloud récupèrent le lien depuis leurs serveurs : Dues doit être accessible depuis internet. Sur mon Mac et un iPhone fonctionnent aussi sur un réseau domestique.",
  "calendar.how.privacy":
    "Le lien est un mot de passe pour ce calendrier. L’app de calendrier et son fournisseur voient le contenu des événements : les noms, et les montants si vous les activez.",
  "install.title": "Installer l’app",
  "install.hint":
    "Dues s’ouvre dans sa propre fenêtre, avec les rappels de renouvellement.",
  "install.action": "Installer",
  "install.done": "Dues est installé",
  "install.ios": "Dans Safari, touchez Partager, puis Sur l’écran d’accueil.",
  "install.macSafari": "Dans Safari, choisissez Fichier → Ajouter au Dock.",
  "install.menu":
    "Utilisez le menu de votre navigateur : Installer l’app, ou Ajouter à l’écran d’accueil.",
  "settings.section.security": "Compte",
  "settings.section.securityHint":
    "Votre profil, comment et où vous vous connectez.",
  "settings.mode": "Mode",
  "settings.modeHint": "Système suit votre appareil.",
  "settings.effects": "Effets",
  "settings.effectsHint":
    "Soie animée et logo flottant sur l’aperçu. Désactivés, ils économisent la batterie.",
  "theme.forDark": "Thème sombre",
  "theme.forLight": "Thème clair",
  "theme.create": "Créer un thème",
  "theme.edit": "Modifier le thème",
  "theme.import": "Importer un thème",
  "theme.export": "Exporter",
  "theme.duplicate": "Dupliquer",
  "theme.preview": "Aperçu",
  "theme.contrastFailed": "Contraste insuffisant",
  "theme.contrastOk": "Contrastes validés",
  "theme.invalidFile": "Ce n’est pas un fichier de thème Dues valide",
  "theme.tooLarge": "Les fichiers de thème sont limités à 16 Ko",
  "theme.group.surfaces": "Surfaces",
  "theme.group.text": "Texte",
  "theme.group.accent": "Accent",
  "theme.group.status": "Statut",
  "theme.group.charts": "Graphiques",
  "theme.role.background": "Arrière-plan",
  "theme.role.surface": "Surface",
  "theme.role.raised": "Surélevé",
  "theme.role.popover": "Menus",
  "theme.role.border": "Lignes",
  "theme.role.controlBorder": "Bordure des contrôles",
  "theme.role.text": "Texte",
  "theme.role.secondaryText": "Texte secondaire",
  "theme.role.mutedText": "Texte atténué",
  "theme.role.primary": "Boutons",
  "theme.role.onPrimary": "Sur les boutons",
  "theme.role.accent": "Accent",
  "theme.role.onAccent": "Sur l’accent",
  "theme.role.focus": "Anneau de focus",
  "theme.role.positive": "Positif",
  "theme.role.negative": "Négatif",
  "theme.role.warning": "Avertissement",
  "theme.role.chart1": "Graphique 1",
  "theme.role.chart2": "Graphique 2",
  "theme.role.chart3": "Graphique 3",
  "theme.role.chart4": "Graphique 4",
  "theme.role.chart5": "Graphique 5",
  "catalog.search": "Partir d’un service populaire…",
  "catalog.none": "Absent du catalogue : remplissez les champs ci-dessous.",
  "catalog.group": "Services populaires",
  "nav.money": "Argent",
  "money.title": "Argent",
  "money.subtitle":
    "Les cartes avec lesquelles vous payez et les prélèvements qu’on vous rembourse.",
  "money.tab.reimbursements": "Remboursements",
  "money.tab.methods": "Cartes et comptes",
  "money.emptyTitle": "Suivez les prélèvements qu’on vous rembourse",
  "money.emptyBody":
    "Ajoutez un payeur (parents, employeur, partenaire), puis indiquez les abonnements ou paiements ponctuels qu’il vous rembourse. Dues rassemble ce qu’il faut demander et suit ce qui a été remboursé.",
  "money.addParty": "Ajouter un payeur",
  "money.partyHint": "Demandes en {currency}",
  "money.owed": "Demandé, non payé",
  "money.gotPayback": "Remboursement reçu",
  "money.paybackApplied":
    "{amount} affecté à {count, plural, one {# demande} many {# demandes} other {# demandes}}",
  "money.amountReceived": "Reçu",
  "money.coversTitle": "Ce que cela couvre",
  "money.chosen": "Choisi",
  "money.chooseAll": "Tout choisir",
  "money.openRequests": "Demandes en cours",
  "money.paysAll": "payé en totalité",
  "money.paysPart": "{amount} sur ce montant",
  "money.notReached": "non couvert",
  "money.newRequest": "nouvelle demande, payée",
  "money.newRequestPart": "nouvelle demande, payée en partie",
  "money.notReachedHint":
    "Les prélèvements que cet argent ne couvre pas restent dans « Pas encore demandé ».",
  "money.withRefunds": "avec remboursements marchands : {count}",
  "money.noRate": "sans taux",
  "money.chooseWhat": "Choisissez ce que couvre cet argent.",
  "money.keepLeftover": "Garder {amount} — arrondi ou cadeau",
  "money.keepLeftoverHint":
    "C’est plus que ce que vous avez choisi. Choisissez d’autres éléments ci-dessus si cet argent couvre autre chose.",
  "money.staysOwed": "Reste dû :",
  "money.alreadyPaid": "Déjà remboursé",
  "money.partOf": "{amount} au total",
  "money.keptShort": "{amount} gardé",
  "money.undoPayback": "Annuler ce remboursement",
  "money.undoPaybackBody": "{amount} reçu le {date} ne comptera plus pour :",
  "money.undoRemovesRequest":
    "Si d’ici là la demande du {date} qu’il a créée n’est pas partagée et qu’aucun autre argent n’est arrivé pour elle, cette demande disparaît aussi et ses prélèvements reviennent dans « Pas encore demandé ».",
  "money.choiceChanged":
    "Un élément choisi a été payé ou demandé entre-temps ({count}).",
  "money.dropGone": "L’écarter",
  "money.undoKeepsShared":
    "La demande du {date} qu’il a créée reste, car un lien la montre au payeur ; elle sera de nouveau en cours.",
  "money.undo": "Annuler",
  "money.undoKept": "Y compris {amount} gardé comme arrondi ou cadeau.",
  "money.paybackUndone": "Remboursement annulé",
  "money.paybackUndoneKept":
    "Remboursement annulé ; la demande qu’il a créée reste, car elle est partagée ou a été payée autrement",
  "money.comingRenewals":
    "{count, plural, one {# renouvellement} many {# renouvellements} other {# renouvellements}} à venir, le prochain le {date} :",
  "money.toRequest": "Pas encore demandé",
  "money.requestCount": "Demander {count}",
  "money.nothingToRequest": "Rien de nouveau à demander.",
  "money.requests": "Demandes",
  "money.requestOf": "Demande du {date}",
  "money.items":
    "{count, plural, one {# prélèvement} many {# prélèvements} other {# prélèvements}}",
  "money.settled": "Remboursé",
  "money.outstanding": "En attente",
  "money.receivedOn": "Reçu le {date}",
  "money.markReceived": "Marquer comme reçu",
  "money.received": "Reçu le",
  "money.copied": "Copié",
  "money.shareTotal": "Total",
  "money.requested": "Demande créée",
  "money.notePlaceholder": "Virement, espèces…",
  "money.partyDialogHint": "Qui vous rembourse une partie de vos prélèvements.",
  "money.partyNamePlaceholder": "Parents",
  "money.methodPlaceholder": "Carte ou compte",
  "money.createMethod": "Ajouter « {name} »",
  "money.noMethod": "Non défini",
  "money.partyPlaceholder": "Personne",
  "money.createParty": "Ajouter le payeur « {name} »",
  "money.archivedParties": "Archivés",
  "money.partyArchived":
    "Le payeur « {name} » est archivé. Choisissez-le sous « Archivés ».",
  "money.nameArchived": "Un payeur archivé s’appelle déjà « {name} ».",
  "money.nameArchivedRename":
    "Un payeur archivé s’appelle déjà « {name} ». Choisissez un autre nom.",
  "money.archivedPayers": "Payeurs archivés · {count}",
  "money.restorePayer": "Restaurer {name}",
  "money.partyArchivedDone": "Payeur « {name} » archivé",
  "money.partyRestored": "Payeur « {name} » restauré",
  "money.partyArchivedBadge": "Archivé",
  "money.methodArchivedBadge": "Archivé",
  "money.methodArchived":
    "Cette carte ou ce compte est archivé et n’est plus proposé pour les nouveaux débits.",
  "money.noParty": "Personne",
  "money.paidWith": "Payé avec",
  "money.reimbursedBy": "Remboursé par",
  "money.defaultMethod": "Carte par défaut",
  "money.accountPartyHint":
    "Les nouveaux prélèvements de ce compte seront marqués à demander.",
  "money.setMethod": "Carte",
  "money.addMethod": "Ajouter une carte ou un compte",
  "money.kindLabel": "Type",
  "money.institution": "Banque",
  "money.last4": "4 derniers chiffres",
  "money.kind.card": "Carte",
  "money.kind.bank": "Compte bancaire",
  "money.kind.cash": "Espèces",
  "money.kind.wallet": "Portefeuille",
  "money.kind.crypto": "Crypto",
  "money.kind.other": "Autre",
  "money.payments":
    "{count, plural, one {# paiement} many {# paiements} other {# paiements}}",
  "money.allTimeShort": "tout",
  "money.unknownMethod": "Carte non définie",
  "money.unknownMethodHint":
    "{count, plural, one {# paiement sans carte} many {# paiements sans carte} other {# paiements sans carte}}",
  "money.owesYou": "Dû par {name}",
  "money.requestedShort": "demandé",
  "money.toRequestShort": "à demander",
  "settings.title": "Réglages",
  "settings.general": "Général",
  "settings.reportingCurrency": "Devise de référence",
  "settings.reportingCurrencyHint":
    "Les totaux et graphiques convertissent chaque paiement au taux de son jour.",
  "settings.timeZone": "Fuseau horaire",
  "settings.timeZoneHint":
    "Définit ce que « aujourd’hui » signifie pour les renouvellements.",
  "settings.appearance": "Apparence",
  "settings.rates": "Taux de change",
  "settings.ratesHint":
    "Banque de Russie pour le RUB, Banque centrale européenne pour les autres paires. Actualisés toutes les 6 heures.",
  "settings.ratesSync": "Actualiser",
  "settings.ratesSynced": "Taux actualisés ({count} nouveaux)",
  "settings.data": "Données",
  "settings.exportHint":
    "Une sauvegarde JSON complète, importable dans n’importe quelle instance Dues.",
  "settings.importHint":
    "Importez une sauvegarde Dues. Les écritures existantes sont conservées ; rien n’est écrasé.",
  "settings.importPreview":
    "Ajoutera {payments, plural, one {# paiement} many {# paiements} other {# paiements}}, {accounts, plural, one {# compte} many {# comptes} other {# comptes}}, {services, plural, one {# service} many {# services} other {# services}} ; {skipped} déjà présents.",
  "settings.imported": "Import terminé",
  "settings.importInvalid":
    "Certains enregistrements de ce fichier ne peuvent pas être importés.",
  "settings.security": "Sécurité",
  "settings.changePassword": "Changer le mot de passe",
  "settings.currentPassword": "Mot de passe actuel",
  "settings.newPassword": "Nouveau mot de passe",
  "settings.passwordChanged":
    "Mot de passe changé. Les autres sessions ont été déconnectées.",
  "settings.signedInAs": "Connecté en tant que {email}",
  "auth.signIn": "Se connecter",
  "auth.email": "E-mail",
  "auth.password": "Mot de passe",
  "auth.failed": "E-mail ou mot de passe incorrect",
  "auth.welcome": "Bon retour",
  "auth.welcomeHint": "Connectez-vous à votre registre.",
  "auth.withPasskey": "Se connecter avec une clé d’accès",
  "auth.withPassword": "Se connecter avec un mot de passe",
  "auth.or": "ou",
  "auth.passkeyFailed":
    "La clé d’accès n’a pas été acceptée. Réessayez ou utilisez votre mot de passe.",
  "auth.tooMany": "Trop de tentatives. Attendez une minute et réessayez.",
  "auth.unavailable": "Le serveur n’a pas répondu. Réessayez dans un instant.",
  "security.profile": "Profil",
  "security.profileHint":
    "Votre nom et l’identifiant avec lequel vous vous connectez.",
  "security.editProfile": "Modifier le profil",
  "security.since": "depuis le {date}",
  "security.signIn": "Méthodes de connexion",
  "security.signInHint":
    "Une clé d’accès vous connecte avec Face ID, Touch ID ou une clé de sécurité : rien à saisir, rien à hameçonner. Votre mot de passe reste en solution de secours.",
  "security.addPasskey": "Ajouter une clé d’accès",
  "security.passkeyAdded": "Clé d’accès ajoutée",
  "security.passkeyRemoved": "Clé d’accès supprimée",
  "security.passkeyAddFailed": "La clé d’accès n’a pas été ajoutée. Réessayez.",
  "security.passkeyRemoveFailed":
    "La clé d’accès n’a pas été supprimée. Réessayez.",
  "security.passkeyRenamed": "Clé d’accès renommée",
  "security.noPasskeysTitle": "Connectez-vous avec Face ID ou Touch ID",
  "security.noPasskeys":
    "Ajoutez une clé d’accès et passez-vous du mot de passe. Votre gestionnaire de mots de passe la synchronise, une seule suffit donc généralement pour tous vos appareils.",
  "security.kind.synced": "Clé d’accès synchronisée",
  "security.kind.device": "Clé d’accès de l’appareil",
  "security.kind.securityKey": "Clé de sécurité",
  "security.where.icloud": "Synchronisée sur vos appareils Apple via iCloud",
  "security.where.syncedWith": "Synchronisée sur vos appareils via {name}",
  "security.where.synced": "Synchronisée sur vos autres appareils",
  "security.where.device": "Reste sur l’appareil où elle a été créée",
  "security.where.securityKey": "Une clé physique à brancher ou à approcher",
  "security.added": "Ajoutée le {date}",
  "security.addedOn": "Ajoutée le {date} sur {device}",
  "security.lastUsed": "dernière utilisation {when}",
  "security.lastUsedOn": "dernière utilisation {when} sur {device}",
  "security.neverUsed": "pas encore utilisée pour se connecter",
  "security.justNow": "à l’instant",
  "security.optionsFor": "Options pour {name}",
  "security.rename": "Renommer",
  "security.renameTitle": "Renommer la clé d’accès",
  "security.passkeyName": "Nom",
  "security.renameHint":
    "Vous seul le voyez. Laissez vide pour afficher « {name} ».",
  "security.remove": "Supprimer",
  "security.removeTitle": "Supprimer « {name} » ?",
  "security.removeSynced":
    "Vous ne pourrez plus vous connecter avec elle sur aucun de vos appareils. Votre mot de passe et vos autres clés d’accès continuent de fonctionner.",
  "security.removeDevice":
    "Vous ne pourrez plus vous connecter avec elle. Votre mot de passe et vos autres clés d’accès continuent de fonctionner.",
  "security.removeManager":
    "Si votre gestionnaire de mots de passe l’affiche encore, supprimez-la aussi là-bas.",
  "security.password": "Mot de passe",
  "security.passwordChangedAt": "Modifié {when}",
  "security.noPassword": "Non défini",
  "security.change": "Changer",
  "security.changePasswordHint":
    "Votre gestionnaire de mots de passe peut en proposer un robuste.",
  "security.passwordRule": "Au moins 10 caractères.",
  "security.passwordShort":
    "Encore {count, plural, one {# caractère} many {# caractères} other {# caractères}}.",
  "security.showPassword": "Afficher le mot de passe",
  "security.hidePassword": "Masquer le mot de passe",
  "security.signOutOthersToo": "Me déconnecter de mes autres appareils",
  "security.signOutOthersTooHint":
    "Cela met aussi en pause les canaux de rappels et révoque les liens de calendrier.",
  "security.passwordChangedOnly": "Mot de passe changé",
  "security.devices": "Où vous êtes connecté",
  "security.devicesHint":
    "Déconnectez tout appareil que vous ne reconnaissez pas ou n’utilisez plus. Votre mot de passe et vos clés d’accès restent inchangés.",
  "security.thisDevice": "Cet appareil",
  "security.activeNow": "Actif maintenant",
  "security.active": "Actif {when}",
  "security.signedInOn": "connecté le {date}",
  "security.method.password": "avec un mot de passe",
  "security.method.passkey": "avec une clé d’accès",
  "security.method.passkeyNamed": "avec {name}",
  "security.signOut": "Déconnecter",
  "security.signedOut": "Déconnecté de {device}",
  "security.signOutOthers": "Se déconnecter partout ailleurs",
  "security.signOutOthersShort": "Déconnecter les autres",
  "security.signOutOthersTitle":
    "Se déconnecter de tous les autres appareils ?",
  "security.signOutOthersHint":
    "Sessions à fermer : {count}. Cet appareil reste connecté. Les canaux de rappels sont mis en pause et les liens de calendrier révoqués.",
  "security.signedOutOthers": "Déconnecté de vos autres appareils",
  "security.onlyThisDevice": "Vous n’êtes connecté que sur cet appareil.",
  "security.placesApprox":
    "Les lieux sont approximatifs, d’après l’adresse IP.",
  "security.unknownDevice": "Appareil inconnu",
  "security.app": "App Dues",
  "security.recovery": "Accès perdu ?",
  "security.recoveryHint":
    "Sur le serveur, lancez : dues-cli reset-password. La commande définit un nouveau mot de passe, ferme toutes les sessions, retire de Dues toutes les clés d’accès du compte et désactive vos jetons d’automatisation et liens en attente.",
  "security.nudge":
    "Connectez-vous avec Face ID ou Touch ID : ajoutez une clé d’accès",
  "security.nudgeAction": "Ajouter une clé d’accès",
  "setup.title": "Configurer Dues",
  "setup.subtitle":
    "Créez le compte propriétaire. Les inscriptions publiques restent fermées.",
  "setup.token": "Jeton de configuration",
  "setup.tokenWhere": "Où le trouver ?",
  "setup.tokenTipTitle": "Affichez-le sur votre serveur",
  "setup.tokenTipLead":
    "Au premier démarrage, Dues a enregistré un jeton à usage unique dans son dossier de données.",
  "setup.tokenLogHint":
    "Avec un autre DUES_DATA_DIR, le jeton est dans ce dossier ; le journal du serveur affiche son chemin.",
  "setup.copyCommand": "Copier la commande",
  "setup.name": "Votre nom",
  "setup.passwordHint": "Au moins 10 caractères",
  "setup.timeZoneHint":
    "Détecté depuis ce navigateur. Il définit quand commence « aujourd’hui » pour les renouvellements dans tout l’espace.",
  "setup.optional": "Facultatif",
  "setup.workspace": "Espace de travail",
  "setup.workspaceShared": "Partagé par tous ses membres",
  "setup.change": "Modifier",
  "setup.doneEditing": "OK",
  "setup.currency": "Devise",
  "setup.create": "Créer le compte",
  "setup.done": "Tout est prêt. Connectez-vous avec votre nouveau compte.",
  "command.placeholder": "Saisissez une commande ou recherchez…",
  "command.empty": "Aucun résultat.",
  "command.navigation": "Aller à",
  "command.actions": "Actions",
  "command.services": "Services",
  "command.recent": "Récents",
  "command.preview": "Aperçu",
  "command.emptyHint": "Essayez un autre mot, un montant ou une date.",
  "command.searching": "Recherche des paiements…",
  "command.searchFailed":
    "Impossible de rechercher les paiements. Réessayez dans un instant.",
  "command.allPayments":
    "{count, plural, one {Afficher le paiement correspondant} many {Afficher les # paiements correspondants} other {Afficher les # paiements correspondants}}",
  "command.findWorkspace": "Trouver un espace de travail…",
  "command.findTheme": "Trouver un thème…",
  "command.currentWorkspace": "Vous êtes dans cet espace de travail.",
  "command.recordSpending": "Noter une dépense",
  "command.requestPayback": "Demander un remboursement",
  "command.switchWorkspace": "Changer d’espace de travail",
  "command.changeTheme": "Changer de thème",
  "command.showPayments": "Afficher les paiements",
  "command.perMonth": "Par mois",
  "command.nextRenewal": "Prochain renouvellement",
  "command.hint.move": "Se déplacer",
  "command.hint.open": "Ouvrir",
  "command.hint.run": "Exécuter",
  "command.hint.choose": "Choisir",
  "command.hint.back": "Retour",
  "command.about.overview":
    "Les dépenses du mois, les renouvellements à venir et ce qu’on vous doit.",
  "command.about.spending":
    "Les opérations de carte et de compte par catégorie, avec budgets et imports de relevés.",
  "command.about.subscriptions":
    "Chaque service que vous payez, avec son forfait, son prix et son prochain renouvellement.",
  "command.about.payments":
    "L’historique complet des paiements, avec recherche et filtres.",
  "command.about.money":
    "Les remboursements qu’on vous doit et les cartes et comptes avec lesquels vous payez.",
  "command.about.methods":
    "Les cartes et comptes avec lesquels vous payez, et ce qui est passé par chacun.",
  "command.about.settings":
    "Région et devise, notifications, personnes, apparence et données.",
  "command.about.search": "Ouvre Paiements avec la recherche « {q} ».",
  "command.do.addPayment":
    "Noter le paiement d’un abonnement, un achat ponctuel, une recharge ou un remboursement du marchand.",
  "command.do.recordSpending":
    "Ajouter une opération de carte, d’espèces ou de compte absente des relevés importés.",
  "command.do.importStatement":
    "Lire un fichier de relevé bancaire et ajouter ses opérations aux Dépenses.",
  "command.do.addService":
    "Ajouter un service que vous payez, avec son icône, sa catégorie et son délai de grâce.",
  "command.do.requestPayback":
    "Ouvre Remboursements, où les débits pas encore demandés attendent, payeur par payeur.",
  "command.do.switchWorkspace":
    "Ouvrir un autre espace de travail dans cet onglet.",
  "command.do.changeTheme": "Clair, sombre ou celui du système.",
  "command.do.toggleSidebar": "Afficher ou masquer la barre latérale.",
  "command.do.theme":
    "Dues utilise ce thème quel que soit le réglage du système.",
  "command.do.systemTheme":
    "Dues suit le réglage clair ou sombre de votre système.",
  "common.today": "Aujourd’hui",
  "common.none": "—",
  "common.unknown": "Inconnu",
  "common.loading": "Chargement…",
  "common.error": "Une erreur s’est produite",
  "common.retry": "Réessayer",
  "common.optional": "facultatif",
  "common.days": "{count, plural, one {# jour} many {# jours} other {# jours}}",
  "action.languageUnavailable":
    "Impossible de charger cette langue. Rechargez la page pour réessayer.",
  "action.reloadPage": "Recharger la page",

  "request.send": "Envoyer",
  "request.more": "Autres actions",
  "request.sendTitle": "Envoyer la demande {number}",
  "request.sendHint": "{name} · reste {amount} à payer",
  "request.sendSettled": "{name} · remboursée intégralement",
  "request.language": "Langue",
  "request.languageHint": "Pour le message et le PDF. Mémorisée pour {name}.",
  "request.languageViewer": "Pour le message et le PDF.",
  "request.link": "Lien",
  "request.linkHint":
    "S’ouvre sans connexion. Fonctionne tant que la demande est ouverte et 90 jours après son remboursement.",
  "request.linkLive": "Fonctionne tant que la demande est ouverte",
  "request.linkUntil": "Fonctionne jusqu’au {date}",
  "request.createLink": "Créer un lien",
  "request.copyLink": "Copier le lien",
  "request.linkCopied": "Lien copié",
  "request.revokeLink": "Révoquer le lien",
  "request.linkRevoked": "Lien révoqué",
  "request.linkEditorsOnly":
    "Seules les personnes qui peuvent modifier cet espace de travail peuvent créer des liens.",
  "request.oldLinks":
    "{count, plural, one {# ancien lien fonctionne encore et ne peut plus être copié.} many {# anciens liens fonctionnent encore et ne peuvent plus être copiés.} other {# anciens liens fonctionnent encore et ne peuvent plus être copiés.}}",
  "request.revokeOld": "Révoquer",
  "request.message": "Message",
  "request.includeLink": "Avec le lien",
  "request.linkAdded": "Le lien est ajouté à la copie.",
  "request.shareNeedsLink": "Créez le lien ci-dessus pour partager le message.",
  "request.copyMessage": "Copier le message",
  "request.shareMessage": "Partager",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "Télécharger le PDF",
  "request.sharePdf": "Partager le PDF",
  "request.stillToPay": "Reste à payer",
  "request.notOpened": "Lien pas encore ouvert",
  "request.opened":
    "{count, plural, one {Ouvert # fois} many {Ouvert # fois} other {Ouvert # fois}}",
  "request.lastOpened": "dernière fois {when}",
  "request.downloads":
    "{count, plural, one {# téléchargement du PDF} many {# téléchargements du PDF} other {# téléchargements du PDF}}",
  "request.linkOff": "Lien révoqué · {summary}",
  "request.activityTitle": "Activité du lien",
  "request.activityHint":
    "Ouvertures et téléchargements du PDF par des personnes extérieures à cet espace de travail. Les adresses sont conservées 30 jours, puis seules la ville et le pays restent.",
  "request.noActivity": "Personne n’a encore ouvert le lien.",
  "request.noLinkYet": "Cette demande n’a pas encore de lien.",
  "request.eventView": "A ouvert la demande",
  "request.eventPdf": "A téléchargé le PDF",
  "request.inApp": "dans {app}",
  "request.linkNumber": "lien {number}",
  "request.delete": "Supprimer la demande",
  "money.partyLanguage": "Langue des demandes",
  "money.partyLanguageAuto": "Celle de l’application",
  "money.paymentDetails": "Comment rembourser",
  "money.paymentDetailsHint": "Affiché sur les demandes et leurs PDF.",
  "money.paymentDetailsPlaceholder": "IBAN, Lydia ou un numéro de téléphone",
  "request.linkEnded": "Lien expiré · {summary}",
  "request.openedAt": "Ouvert pour la dernière fois {when}",
  "form.price": "Prix",
  "form.chargedToCard": "Débité de {card}",
  "form.chargedRequired": "Indiquez le montant débité",
  "form.chargedLooking": "Recherche du taux du jour…",
  "form.chargedEstimate":
    "Au taux de la {source} ({date}). Si la banque a débité un autre montant, saisissez-le.",
  "form.chargedNoRate":
    "Aucun taux pour ce jour. Saisissez le montant de la banque.",
  "form.chargedRate": "Taux : 1 {from} = {rate} {to}",
  "fx.source.ecb": "BCE",
  "fx.source.cbr": "Banque de Russie",
  "money.cardCurrency": "Devise de débit",
  "money.cardCurrencyHint":
    "La devise dans laquelle la banque débite cette carte. Un prix dans une autre devise est conservé à côté.",
  "money.cardCurrencyLinked":
    "La carte est liée au compte « {name} » et débite dans sa devise.",
  "money.currencyPick": "Choisissez une devise",
  "money.currencyUnset": "devise non définie",
  "money.multiCurrency": "Plusieurs devises",
  "money.charges":
    "{count, plural, one {# débit} many {# débits} other {# débits}}",
  "money.offCurrency":
    "{count, plural, one {# paiement n’est pas} many {# paiements ne sont pas} other {# paiements ne sont pas}} en {currency}, indiquez ce que la banque a débité",
  "payments.offCard":
    "Enregistré en {currency}, mais la carte débite en {card}. Indiquez ce que la banque a débité.",
  "spending.paidFrom": "Carte ou compte",
  "spending.cards": "Cartes",
  "spending.accounts": "Comptes",
  "spending.chargedFrom": "Montant débité",
  "spending.creditedTo": "Montant crédité",
  "payments.offCardNote":
    "Enregistré en {currency}, alors que la carte débite en {card}.",
  "payments.enterCharge": "Indiquer le débit",
  "money.otherCurrencies":
    "Des opérations sont aussi enregistrées hors {currency}",
  "matchReview.settles":
    "En l’enregistrant, le paiement prend le débit de la banque, {charged}, au lieu de {recorded}.",
  "settings.section.about": "À propos",
  "settings.section.aboutHint": "Version, licence et code source.",
  "about.version": "Version",
  "about.license": "Licence",
  "about.licenseHint":
    "Logiciel libre : vous pouvez l’exécuter, l’étudier, le modifier et le partager.",
  "about.source": "Code source",
  "about.sourceHint": "Le code de la version qui tourne sur ce serveur.",
  "about.notices": "Logiciels tiers",
  "about.noticesHint":
    "Licences des bibliothèques, polices et données incluses dans Dues.",
  "about.noticesLink": "Voir les licences",
  "about.geonames":
    "Les noms de villes de la recherche de fuseaux horaires proviennent de GeoNames (CC BY 4.0).",
  "about.icons":
    "Les logos des services proviennent de Simple Icons et sont des marques de leurs propriétaires.",
  "update.title": "Mises à jour",
  "update.upToDate": "À jour",
  "update.checked": "Vérifié {when}",
  "update.notChecked": "Pas encore vérifié",
  "update.check": "Vérifier",
  "update.unreachable":
    "Le serveur des versions est injoignable. La prochaine vérification se fera d’elle-même.",
  "update.invalid":
    "Le fichier de version n’a pas passé la vérification de signature et a été ignoré.",
  "update.checksOff":
    "La recherche de mises à jour est désactivée sur ce serveur (DUES_UPDATE_CHECK=0).",
  "update.released": "Publiée le {date}",
  "update.security": "Sécurité",
  "update.major": "Version majeure",
  "update.securityHint":
    "Cette version corrige un problème de sécurité. Mettez à jour rapidement.",
  "update.notesAll": "Afficher toutes les notes",
  "update.notesLink": "Notes de version",
  "update.action": "Mettre à jour vers {version}",
  "update.blockedPath":
    "{version} ne s’installe qu’à partir de {min}. Installez d’abord {min} à la main, puis mettez à jour ici.",
  "update.blockedNode":
    "{version} nécessite Node.js {node} ou plus récent. Installez-le sur le serveur, puis mettez à jour ici.",
  "update.manualDocker":
    "Pour mettre à jour, lancez ceci dans le dossier qui contient compose.yaml.",
  "update.manualSystemd":
    "Téléchargez la nouvelle version, décompressez-la et lancez son deploy/install.sh en root.",
  "update.manualOther":
    "Ce serveur a été installé à la main et se met à jour de la même façon.",
  "update.manualGuide": "Comment mettre à jour",
  "update.copyCommand": "Copier la commande",
  "update.underway": "Mise à jour vers {version}",
  "update.showProgress": "Voir la progression",
  "update.problemRolledBack":
    "La mise à jour vers {version} n’a pas passé sa vérification, et la version précédente a été remise en place.",
  "update.problemFailed":
    "La mise à jour vers {version} ne s’est pas terminée et demande votre attention.",
  "update.problemRefused":
    "La mise à jour vers {version} n’a pas démarré. Rien n’a changé sur le serveur.",
  "update.problemTidy":
    "{version} est installée, mais le programme de mise à jour n’a pas fini de ranger.",
  "update.details": "Détails",
  "update.signal": "{version} est disponible",
  "update.signalSecurity": "Mise à jour de sécurité {version} disponible",
  "update.confirmTitle": "Mettre à jour vers {version} ?",
  "update.confirmBody":
    "Dues sauvegarde les données, installe la nouvelle version et redémarre. Le serveur est indisponible pendant environ une minute, et tous ceux qui l’utilisent perdent brièvement la connexion.",
  "update.confirmSafety":
    "Si la nouvelle version ne passe pas sa vérification, la version précédente et les données reviennent d’elles-mêmes.",
  "update.confirmMajor":
    "Il s’agit d’une nouvelle version majeure. J’ai lu ce qui change dans ses notes de version.",
  "update.start": "Mettre à jour",
  "update.progressTitle": "Mise à jour vers {version}",
  "update.step.download": "Télécharger la nouvelle version",
  "update.step.stop": "Arrêter le serveur",
  "update.step.backup": "Sauvegarder les données",
  "update.step.migrate": "Mettre à jour les bases de données",
  "update.step.start": "Démarrer la nouvelle version",
  "update.step.health": "Vérifier qu’elle fonctionne",
  "update.status.waiting": "En attente du programme de mise à jour…",
  "update.status.waitingHint": "Il démarre généralement en quelques secondes.",
  "update.status.stalled":
    "Le programme de mise à jour n’a pas pris la demande.",
  "update.status.stalledDocker":
    "Vérifiez que le conteneur de mise à jour tourne : docker compose ps",
  "update.status.stalledSystemd":
    "Vérifiez le programme de mise à jour sur le serveur : systemctl status dues-update.path",
  "update.status.stalledOther":
    "Vérifiez que le programme de mise à jour tourne sur le serveur.",
  "update.status.running": "Cela prend environ une minute.",
  "update.status.runningHint":
    "Vous pouvez fermer cette fenêtre. La mise à jour continue.",
  "update.status.rollback": "Remise en place de la version précédente…",
  "update.status.rollbackHint":
    "Les données reviennent de la sauvegarde faite avant la mise à jour.",
  "update.status.away": "Redémarrage…",
  "update.status.awayHint": "Cette page se reconnecte d’elle-même.",
  "update.status.slow": "Cela prend plus de temps que d’habitude.",
  "update.status.slowHint":
    "Le journal du serveur montre ce que fait le programme de mise à jour.",
  "update.status.done": "Mis à jour vers {version}.",
  "update.status.doneHint": "Rechargement de la page…",
  "update.status.rolledBack":
    "La nouvelle version n’a pas passé sa vérification.",
  "update.status.rolledBackHint":
    "La version précédente et les données sont de retour.",
  "update.status.failed": "La mise à jour demande votre attention.",
  "update.status.failedHint": "Le serveur n’est pas revenu de lui-même.",
  "update.status.refused": "La mise à jour n’a pas démarré.",
  "update.status.refusedHint": "Rien n’a changé sur le serveur.",
  "update.backup": "Sauvegarde : {path}",
  "update.copyBackup": "Copier le chemin de la sauvegarde",
  "update.newsTitle": "Mis à jour vers {version}",
  "update.serverUpdating": "Le serveur se met à jour. Reconnexion…",
  "error.adminOnly": "Seul un administrateur du serveur peut faire cela.",
  "error.updateGone":
    "Cette version n’est plus proposée. Vérifiez à nouveau les mises à jour.",
  "error.updateBusy": "Une mise à jour est déjà en cours.",
  "error.updaterDown":
    "Le programme de mise à jour ne tourne pas sur ce serveur.",
  "error.updateBlocked": "Cette version ne peut pas être installée d’ici.",
}

export default messages
