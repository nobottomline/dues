import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Un registro para todas las suscripciones que pagas.",
  "nav.more": "Más",
  "nav.primary": "Navegación principal",
  "nav.settingsSections": "Secciones de ajustes",
  "nav.skipToContent": "Ir al contenido",
  "nav.toggleSidebar": "Mostrar u ocultar la barra lateral",
  "nav.sidebar": "Barra lateral",
  "nav.sidebarDescription": "Muestra la barra lateral móvil.",
  "app.owner": "Propietario",
  "nav.overview": "Resumen",
  "nav.spending": "Gastos",
  "spending.subtitle":
    "Todo lo que gastas, con las suscripciones y las transferencias por separado.",
  "spending.prevMonth": "Mes anterior",
  "spending.nextMonth": "Mes siguiente",
  "spending.prevYear": "Año anterior",
  "spending.nextYear": "Año siguiente",
  "spending.import": "Importar extracto",
  "spending.importHint":
    "CSV, XLSX o PDF de la app de tu banco. Si vuelves a importar el archivo, solo se añaden las líneas nuevas.",
  "spending.emptyTitle": "Importa tus extractos bancarios",
  "spending.emptyBody":
    "Importa archivos de T-Bank o Alfa-Bank. Dues identifica las transferencias entre tus cuentas y vincula los cargos con tus suscripciones.",
  "spending.everyday": "Gastos diarios",
  "spending.subscriptions": "Suscripciones",
  "spending.income": "Ingresos",
  "spending.transfers": "Entre cuentas propias",
  "spending.transfersHint": "No cuenta como gasto",
  "spending.needsReview":
    "{count, plural, one {# operación necesita} many {# operaciones necesitan} other {# operaciones necesitan}} una categoría",
  "spending.byMonth": "Por mes",
  "spending.categories": "Categorías",
  "spending.noSpending": "No hay gastos diarios este mes.",
  "spending.operations": "Operaciones",
  "spending.search": "Buscar operaciones",
  "spending.repeatDays": "Intervalo entre avisos en días",
  "spending.repeatOff": "Deja el campo vacío para desactivar los avisos.",
  "spending.noOperations": "No hay operaciones aquí.",
  "spending.filter.all": "Todas",
  "spending.filter.spend": "Gastos",
  "spending.filter.subscription": "Suscripciones",
  "spending.filter.transfer": "Transferencias",
  "spending.filter.income": "Ingresos",
  "spending.filter.unsorted": "Por categorizar",
  "spending.uncategorized": "Sin categoría",
  "spending.pending": "pendiente",
  "spending.void": "rechazada",
  "spending.whatIsIt": "¿Qué es esto?",
  "spending.who": "Quién",
  "spending.nobody": "Nadie",
  "spending.remember": "Aplicar a operaciones similares",
  "spending.rememberHint":
    "A todas las operaciones con «{name}», tanto ahora como en futuras importaciones",
  "spending.chooseFile": "Arrastra un extracto aquí o elige un archivo",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB y archivos CSV o XLSX de otros bancos",
  "spending.alreadyImported": "Este archivo ya se importó para esta cuenta.",
  "spending.rows":
    "{rows, plural, one {# línea} many {# líneas} other {# líneas}}",
  "spending.rowsNew": "{n} nuevas",
  "spending.rowsHand":
    "{n, plural, one {# se combina con una línea añadida} many {# se combinan con líneas añadidas} other {# se combinan con líneas añadidas}} a mano",
  "spending.rowsKnown": "{n} ya están en Dues",
  "spending.importedMerged": "{n} se combinaron con líneas añadidas a mano",
  "spending.newAccount": "Nueva cuenta: {name}",
  "spending.importNow": "Importar",
  "spending.imported":
    "{rows, plural, one {# operación nueva} many {# operaciones nuevas} other {# operaciones nuevas}} · {transfers, plural, one {# transferencia emparejada} many {# transferencias emparejadas} other {# transferencias emparejadas}} · {payments, plural, one {# cargo de suscripción vinculado} many {# cargos de suscripción vinculados} other {# cargos de suscripción vinculados}}",
  "budget.title": "Presupuestos",
  "budget.idle": "Sin efecto este mes:",
  "budget.add": "Añadir presupuesto",
  "budget.new": "Nuevo presupuesto",
  "budget.hint":
    "Dinero que se reserva cada mes para un tipo de gasto, por ejemplo de tus padres.",
  "budget.setUp":
    "Definir un presupuesto mensual (por ejemplo, dinero de tus padres)",
  "budget.noneThisMonth": "No hay presupuestos este mes. Añadir",
  "budget.name": "Nombre",
  "budget.funder": "Lo da",
  "budget.counts": "Qué cuenta",
  "budget.scope.everyday": "Gastos diarios",
  "budget.scope.subscriptions": "Suscripciones",
  "budget.scope.all": "Todos los gastos",
  "budget.scope.manual": "Solo lo que asigne",
  "budget.scopeHint.everyday":
    "Gastos con tarjeta y en efectivo que no son suscripciones.",
  "budget.scopeHint.subscriptions":
    "Pagos de suscripciones y operaciones marcadas como suscripción.",
  "budget.scopeHint.all": "Gastos diarios y suscripciones juntos.",
  "budget.scopeHint.manual":
    "Solo los pagos y operaciones a los que lo asignes.",
  "budget.ruleInCurrencies": "{rule}, en {currencies}",
  "budget.ruleLocked":
    "Este presupuesto ya contó meses pasados, así que lo que cuenta no cambia. Para contar de otra forma, detenlo y añade uno nuevo.",
  "budget.chargeCurrency": "Moneda del cargo",
  "budget.anyCurrency": "Cualquier moneda",
  "budget.onlyIn": "Solo en {currency}",
  "budget.amountFrom": "Importe",
  "budget.from": "Empieza el",
  "budget.to": "Termina el",
  "budget.toOpen": "Hasta que empiece el siguiente",
  "budget.endOutside":
    "El final va entre el inicio y el día antes de que empiece el mes siguiente.",
  "budget.fromHint":
    "El mes anterior dura hasta el día previo y los siguientes también empiezan en este día. Deja el final abierto para que cada mes dure hasta que empiece el siguiente.",
  "budget.history": "Importes",
  "budget.since": "Desde el {date}",
  "budget.paused": "Detenido",
  "budget.stopFrom": "Detener desde el {date}",
  "budget.stopped": "Presupuesto detenido",
  "budget.deleted": "Presupuesto eliminado",
  "budget.left": "Queda",
  "budget.over": "Excedido en",
  "budget.received": "Recibido de {party}",
  "budget.leftOutCount": "Excluidos de los presupuestos · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# se reembolsa aparte} many {# se reembolsan aparte} other {# se reembolsan aparte}}",
  "budget.missingRates":
    "{count, plural, one {# cargo aún no tiene} many {# cargos aún no tienen} other {# cargos aún no tienen}} tipo de cambio",
  "budget.outside":
    "{count, plural, one {# cargo no cuenta} many {# cargos no cuentan} other {# cargos no cuentan}} en ningún presupuesto",
  "budget.maybeRenewal": "Parece una renovación de {service}",
  "budget.untitled": "Sin título",
  "budget.field": "Presupuesto",
  "budget.auto": "Automático",
  "budget.autoTo": "Automático · {budget}",
  "budget.autoOutside": "Automático · sin presupuesto",
  "budget.leftOut": "Excluir de los presupuestos",
  "budget.inactive": "{budget} (no activo ese día)",
  "budget.paidBackHint":
    "Alguien lo reembolsa, así que ningún presupuesto lo paga.",
  "budget.viaPayment":
    "Este movimiento está vinculado a un pago: el presupuesto se guarda en el pago.",
  "purpose.spend": "Gasto",
  "purpose.subscription": "Suscripción",
  "purpose.transfer": "Entre cuentas propias",
  "purpose.income": "Ingreso",
  "purpose.reimbursement": "Me reembolsaron",
  "purpose.receivable": "Préstamo o pago por otra persona",
  "purpose.refund": "Devolución o parte de un amigo",
  "purpose.fee": "Comisión bancaria",
  "purpose.adjustment": "Ajuste",
  "purpose.hint.spend": "Cuenta como gasto diario en la categoría elegida.",
  "purpose.hint.subscription": "Cuenta como suscripción, no como gasto diario.",
  "purpose.hint.transfer":
    "Dinero que moviste entre tus propias cuentas. No se incluye en los totales.",
  "purpose.hint.income": "Dinero que recibiste.",
  "purpose.hint.reimbursement": "Alguien te reembolsó. No es un ingreso.",
  "purpose.hint.receivable":
    "Pagaste por alguien que te debe ese dinero. No es un gasto tuyo.",
  "purpose.hint.refund":
    "Si un comercio te devuelve dinero o un amigo te envía su parte de la cuenta, se reduce ese gasto. No cuenta como ingreso.",
  "purpose.hint.fee": "Las comisiones bancarias cuentan como gastos diarios.",
  "purpose.hint.adjustment": "Es una corrección. No se incluye en los totales.",
  "category.food": "Alimentación",
  "category.groceries": "Supermercado",
  "category.restaurants": "Cafés y restaurantes",
  "category.fast_food": "Comida rápida",
  "category.car": "Coche",
  "category.electronics": "Electrónica",
  "category.home": "Hogar",
  "category.utilities": "Suministros",
  "category.beauty": "Belleza",
  "category.travel": "Viajes",
  "category.delivery": "Comida a domicilio",
  "category.transport": "Transporte",
  "category.public_transport": "Transporte público",
  "category.taxi": "Taxi",
  "category.scooters": "Patinetes y bicicletas",
  "category.shopping": "Compras",
  "category.marketplaces": "Plataformas de venta",
  "category.clothes": "Ropa y calzado",
  "category.digital": "Digital",
  "category.digital_goods": "Apps y productos digitales",
  "category.hosting": "Alojamiento web y servidores",
  "category.connectivity": "Teléfono e internet",
  "category.health": "Salud",
  "category.fun": "Ocio",
  "category.education": "Educación",
  "category.services": "Servicios",
  "category.people": "Envíos a personas",
  "category.cash": "Efectivo",
  "category.fees": "Comisiones bancarias",
  "category.other": "Otros",
  "category.allowance": "Asignación",
  "category.salary": "Sueldo",
  "category.cashback": "Recompensas por compras",
  "category.interest": "Intereses",
  "category.gifts": "Regalos",
  "category.other_income": "Otros ingresos",
  "spending.recurring": "Posibles suscripciones",
  "spending.recurringHint":
    "Cargos digitales recurrentes que aún no registras como suscripciones.",
  "spending.recurringMeta":
    "{count, plural, one {# cargo} many {# cargos} other {# cargos}} en {months, plural, one {# mes} many {# meses} other {# meses}} · último el {date}",
  "spending.missingRates":
    "{count, plural, one {Se excluye # operación} many {Se excluyen # operaciones} other {Se excluyen # operaciones}} porque no están disponibles los tipos de cambio diarios necesarios.",
  "spending.range.month": "Mes",
  "spending.range.year": "Año",
  "spending.range.all": "Desde el inicio",
  "spending.add": "Añadir",
  "spending.showMore": "Mostrar {count} más",
  "spending.sharedBill": "su parte de una cuenta",
  "spending.paysBack": "Reembolsa: {name}",
  "spending.reimburseBy": "Quién lo reembolsa",
  "spending.nobodyPays": "Nadie, es un gasto mío",
  "spending.reimburseHint":
    "Por ejemplo, tus padres si se comprometieron a pagarlo. Aparece en Dinero → Solicitudes y no se descuenta de la asignación.",
  "spending.incomeSources": "De dónde viene el dinero",
  "spending.expense": "Gasto",
  "spending.incomeOne": "Ingreso",
  "spending.whatFor": "Para qué",
  "spending.whatForHint": "Café con amigos, efectivo en el mercado…",
  "spending.account": "Cuenta",
  "spending.cash": "Efectivo",
  "spending.newCash": "Nueva: Efectivo",
  "spending.sourceGone": "Ya no está disponible",
  "category.from_people": "De otras personas",
  "nav.collapse": "Contraer barra lateral",
  "spending.totalSpent": "Total gastado",
  "spending.net": "Saldo restante",
  "spending.netHint": "Ingresos menos todo lo gastado",
  "spending.transfersNote":
    "Transferencias entre tus propias cuentas (no son gastos):",
  "spending.select": "Seleccionar",
  "spending.selectDone": "Listo",
  "spending.selectAllShown": "Seleccionar todas las visibles ({count})",
  "spending.selectUnsorted": "Seleccionar las que no tienen categoría",
  "spending.selectedCount": "{count} en la selección",
  "spending.classifySelected": "Asignar categoría",
  "spending.bulkDone": "Actualizadas: {updated} · Omitidas: {skipped}",
  "settings.section.statements": "Extractos",
  "settings.section.statementsHint":
    "Tus nombres, cuentas bancarias y archivos importados.",
  "statements.names": "Tu nombre en los extractos",
  "statements.namesHint":
    "Tal como lo escribe el banco, por ejemplo, «Ivan Petrovich S» o «Ivan S.». El dinero que se envía a esos nombres o se recibe de ellos se considera una transferencia entre tus propias cuentas.",
  "statements.addName": "Añadir",
  "statements.namePlaceholder": "Nombre tal como aparece en el extracto",
  "statements.accounts": "Cuentas bancarias",
  "statements.accountsHint":
    "Se crean al importar extractos. Puedes cambiarles el nombre.",
  "statements.lines":
    "{count, plural, one {# línea} many {# líneas} other {# líneas}}",
  "statements.noAccounts": "Aún no hay cuentas. Importa un extracto en Gastos.",
  "statements.imports": "Archivos importados",
  "statements.importsHint":
    "Al deshacer la importación se eliminan las líneas que añadió el archivo.",
  "statements.undo": "Deshacer",
  "statements.undone":
    "{count, plural, one {Se eliminó # línea} many {Se eliminaron # líneas} other {Se eliminaron # líneas}}",
  "statements.noImports": "Aún no se ha importado nada.",
  "statements.archived": "Archivada",
  "statements.optionsFor": "Opciones de {name}",
  "statements.accountName": "Nombre de la cuenta",
  "statements.rename": "Cambiar nombre",
  "statements.archive": "Archivar",
  "statements.unarchive": "Restaurar",
  "statements.brokenRules": "Reglas que no clasifican nada",
  "statements.brokenRulesHint":
    "Sus patrones podrían bloquear el servidor con una línea larga, así que ya no se aplican. Elimina cada una y añade reglas más sencillas en su lugar.",
  "statements.ruleDeleted": "Regla eliminada",
  "statements.brokenRulesHintViewer":
    "Sus patrones podrían bloquear el servidor con una línea larga, así que ya no se aplican. Quien pueda editar este espacio de trabajo puede eliminarlas y añadir reglas más sencillas.",
  "statements.ruleField.text": "Mira la descripción y la contraparte",
  "statements.ruleField.description": "Mira la descripción",
  "statements.ruleField.counterparty": "Mira la contraparte",
  "statements.ruleDirection.in": "Solo entradas",
  "statements.ruleDirection.out": "Solo salidas",
  "statements.deleteRuleTitle": "¿Eliminar esta regla?",
  "statements.deleteRuleHint":
    "Ahora no clasifica nada, así que ninguna línea del extracto cambia. Una regla eliminada no se puede recuperar.",
  "spending.shareFor": "su parte de {name}, {date}",
  "spending.yourPart": "Devuelto: {back} · tu parte: {part}",
  "automation.step1":
    "Atajos → Nuevo atajo → Detalles → Mostrar al compartir, con Archivos como tipo de entrada.",
  "automation.step2": "Añade «Obtener contenido de URL».",
  "automation.step4":
    "Método POST, encabezado Authorization: Bearer <token>, cuerpo de la solicitud de tipo Archivo = Entrada del atajo.",
  "automation.step5":
    "En la app del banco, exporta un extracto, toca Compartir y elige el atajo.",
  "spending.payee": "Nombre",
  "review.title": "Resumen de {month}",
  "review.compare": "Comparación con el mes pasado",
  "review.noCompare": "Aún no hay datos del mes anterior.",
  "review.vsLast": "frente a {amount} el mes pasado",
  "review.biggest": "Mayores gastos",
  "review.ahead": "Próximamente",
  "review.renewals":
    "{count, plural, one {# renovación} many {# renovaciones} other {# renovaciones}} en las próximas dos semanas, por unos {amount}",
  "review.noRenewals": "No hay renovaciones en las próximas dos semanas.",
  "review.owed": "Te lo debe {name}",
  "review.renewalsCount":
    "{count, plural, one {# renovación} many {# renovaciones} other {# renovaciones}} en las próximas dos semanas",
  "share.expires": "hasta el {date}",
  "share.revoke": "Revocar",
  "settings.section.workspace": "Espacio de trabajo y personas",
  "settings.section.workspaceHint":
    "Quién puede abrir este espacio y qué puede hacer en él.",
  "settings.section.server": "Servidor",
  "settings.section.serverHint":
    "Actualizaciones y todas las personas con una cuenta en este servidor.",
  "account.name": "Nombre",
  "account.nameHint": "Así te ven otras personas en este servidor.",
  "account.username": "Nombre de usuario",
  "account.usernameHint":
    "Lo que escribes para iniciar sesión. Usa de 3 a 30 caracteres: letras minúsculas, números, puntos, guiones o guiones bajos.",
  "auth.username": "Nombre de usuario",
  "auth.usernamePlaceholder": "Introduce tu nombre de usuario",
  "auth.passwordPlaceholder": "Introduce tu contraseña",
  "auth.usernameHint":
    "De 3 a 30 caracteres: letras minúsculas, números, puntos, guiones o guiones bajos.",
  "invite.gone": "Este enlace ya no funciona",
  "invite.goneHint": "Caducó, ya se usó o fue revocado. Pide uno nuevo.",
  "invite.home": "Ir a Dues",
  "invite.joinTitle": "Unirte a {workspace}",
  "invite.joinHint": "{name} te invita con el rol de {role}.",
  "invite.accountTitle": "Crea tu cuenta",
  "invite.accountHint":
    "{name} te invita a su servidor de Dues. Tendrás tu propio espacio de trabajo privado.",
  "invite.join": "Unirte",
  "invite.joined": "Te uniste a {workspace}",
  "invite.signInToJoin": "Inicia sesión para unirte",
  "invite.signedInAs": "Sesión iniciada como {name}",
  "invite.signOutHint":
    "Este enlace crea una cuenta nueva. Cierra sesión antes de usarlo.",
  "invite.create": "Crear cuenta",
  "invite.resetTitle": "Establece una contraseña nueva",
  "invite.resetHint":
    "Para la cuenta @{username}. Se cerrará la sesión en los demás dispositivos, se eliminarán de Dues todas las llaves de acceso de la cuenta y dejarán de funcionar los tokens de automatización y enlaces pendientes que esta creó.",
  "invite.again": "Repite la contraseña",
  "invite.mismatch": "Las contraseñas no coinciden",
  "invite.setPassword": "Establecer contraseña",
  "invite.passwordSet":
    "Contraseña establecida. Inicia sesión como @{username}.",
  "people.link": "Enlace",
  "people.copy": "Copiar",
  "people.copiedShort": "Copiado",
  "people.linkHint":
    "Se puede usar una sola vez durante {days, plural, one {# día} many {# días} other {# días}}. Envíalo directamente a la persona.",
  "people.revoked": "Enlace revocado",
  "people.you": "tú",
  "people.kind.join": "Invitación para unirse",
  "people.kind.account": "Cuenta nueva",
  "people.kind.reset": "Restablecer contraseña",
  "workspace.title": "Espacios de trabajo",
  "workspace.switch": "Espacio de trabajo {name}, cambiar",
  "workspace.settings": "Ajustes del espacio de trabajo",
  "workspace.create": "Nuevo espacio de trabajo",
  "workspace.createHint":
    "Un registro separado con sus propios gastos, suscripciones y ajustes. Puedes invitar a otras personas.",
  "workspace.createAction": "Crear",
  "workspace.created": "Espacio de trabajo creado",
  "workspace.name": "Nombre",
  "workspace.nameHint":
    "Todas las personas del espacio lo ven al cambiar de espacio.",
  "workspace.namePlaceholder": "Familia, Viaje, Proyecto personal",
  "workspace.people":
    "{count, plural, one {# persona} many {# personas} other {# personas}}",
  "workspace.yourRole": "Tu rol",
  "workspace.role.owner": "Propietario",
  "workspace.role.editor": "Editor",
  "workspace.role.viewer": "Solo lectura",
  "workspace.role.ownerHint":
    "Puede hacer de todo, incluida la gestión de personas y la eliminación del espacio.",
  "workspace.role.editorHint":
    "Puede añadir y cambiar registros de dinero y ajustes.",
  "workspace.role.viewerHint": "Puede verlo todo, pero no hacer cambios.",
  "workspace.members": "Personas",
  "workspace.membersHint":
    "Todas las personas de esta lista ven el registro completo del espacio. Cada espacio conserva al menos un propietario.",
  "workspace.roleOf": "Rol de {name}",
  "workspace.remove": "Quitar",
  "workspace.removeConfirm":
    "{name} perderá acceso a este espacio y sus tokens de automatización dejarán de funcionar. Sus propios espacios no se verán afectados.",
  "workspace.invite": "Invitar",
  "workspace.inviteHint":
    "Un enlace de un solo uso para alguien que ya tiene cuenta en este servidor.",
  "workspace.inviteHintAdmin":
    "Un enlace de un solo uso. Marca la casilla de abajo para que la persona pueda crear una cuenta si aún no tiene una.",
  "workspace.inviteRole": "Rol de la persona invitada",
  "workspace.makeLink": "Crear enlace",
  "workspace.newAccount":
    "Permitir que la persona cree una cuenta si aún no tiene una",
  "workspace.rename": "Cambiar nombre",
  "workspace.roleLabel": "Rol",
  "workspace.removeMember": "Quitar del espacio de trabajo",
  "workspace.pending": "Invitaciones pendientes",
  "workspace.pendingHint":
    "Enlaces aún sin usar. Puedes volver a copiarlos o revocarlos.",
  "workspace.inviteTitle": "Invitar a «{name}»",
  "workspace.newAccountHint":
    "Si no marcas esta opción, el enlace es para alguien que ya tiene cuenta en este servidor.",
  "workspace.leaveShort": "Salir",
  "workspace.leaveHint":
    "Perderás acceso a este espacio. Las demás personas conservarán su acceso.",
  "workspace.deleteHint":
    "Elimina el espacio y todo su contenido para todos sus miembros.",
  "workspace.danger": "Salir o eliminar",
  "workspace.leave": "Salir del espacio de trabajo",
  "workspace.leaveConfirm":
    "Perderás acceso a {name}. Un propietario puede volver a invitarte.",
  "workspace.delete": "Eliminar espacio de trabajo",
  "workspace.deleteConfirm":
    "Se eliminarán {name} y todo su registro para quienes formen parte del espacio. El servidor conserva el archivo en la papelera durante 30 días.",
  "workspace.deleteOnly":
    "Este es tu único espacio de trabajo. Crea otro antes de eliminarlo.",
  "server.people": "Personas",
  "server.peopleHint":
    "Cada persona inicia sesión con su propio nombre de usuario y tiene un espacio de trabajo privado.",
  "server.invite": "Invitar a una persona",
  "server.inviteLinkHint":
    "Se puede usar una sola vez durante 7 días. La persona elige un nombre de usuario y una contraseña, y obtiene su propio espacio de trabajo.",
  "server.resetLinkHint":
    "Se puede usar una sola vez durante 2 días. Envíaselo a la persona para que establezca una contraseña nueva. Se eliminarán de Dues todas las llaves de acceso de su cuenta y dejarán de funcionar los tokens de automatización y enlaces pendientes que haya creado.",
  "server.admin": "Administrador del servidor",
  "server.blocked": "bloqueado",
  "server.active": "última actividad el {date}",
  "server.neverActive": "nunca inició sesión",
  "server.workspaces": "espacios de trabajo: {count}",
  "server.actionsFor": "Acciones para {name}",
  "server.makeAdmin": "Hacer administrador del servidor",
  "server.removeAdmin": "Quitar permisos de administrador",
  "server.resetLink": "Enlace para restablecer la contraseña",
  "server.block": "Bloquear el inicio de sesión",
  "server.unblock": "Desbloquear",
  "server.delete": "Eliminar cuenta",
  "server.deleted": "Cuenta eliminada",
  "server.deleteConfirm":
    "{name} ya no podrá iniciar sesión. Los espacios que solo use esa persona se eliminarán y se guardarán en la papelera del servidor durante 30 días. Los espacios compartidos seguirán disponibles para sus demás miembros.",
  "workspace.viewOnly": "Solo lectura",
  "workspace.waitForSave":
    "Espera a que se guarde el cambio antes de cambiar de espacio.",
  "invite.createdSignIn":
    "Cuenta creada. Inicia sesión con tu nombre de usuario.",
  "auth.failedNoUsername":
    "Contraseña incorrecta. Si varias personas usan este servidor, escribe también tu nombre de usuario.",
  "form.payment.view": "Pago",
  "workspace.readOnlyNote":
    "Puedes ver este espacio de trabajo, pero no modificarlo. Un propietario puede darte permisos de edición.",
  "people.copyLink": "Copiar enlace",
  "people.linkCopied":
    "Enlace copiado. Se puede usar una sola vez durante {days, plural, one {# día} many {# días} other {# días}}.",
  "people.shownOnce": "se muestra una sola vez",
  "people.shownOnceHint":
    "Por seguridad, un enlace solo se muestra al crearlo. Para copiar otro, revoca este y crea uno nuevo.",
  "server.resetCopied":
    "Enlace de restablecimiento copiado. Se puede usar una sola vez durante 2 días. La nueva contraseña cierra la sesión en todos los dispositivos, elimina de Dues todas las llaves de acceso de la cuenta e invalida los tokens de automatización y enlaces pendientes que la persona haya creado.",
  "avatar.title": "Imagen",
  "avatar.hint":
    "La ven las personas con las que compartes un espacio de trabajo. Si no eliges una imagen, se muestra tu inicial.",
  "avatar.change": "Cambiar tu imagen",
  "avatar.changeWorkspace": "Cambiar la imagen del espacio",
  "avatar.upload": "Subir imagen",
  "avatar.remove": "Quitar imagen",
  "service.noAccounts": "Aún no hay cuentas.",
  "service.noPlans": "Aún no hay planes.",
  "people.copyFailedSecret":
    "No se pudo copiar. Selecciona el token y cópialo a mano.",
  "copy.ready": "Listo para copiar",
  "spending.operationsCount":
    "{count, plural, one {# línea} many {# líneas} other {# líneas}}",
  "spending.operationsMany":
    "Más de {count, plural, one {# línea} many {# líneas} other {# líneas}}",
  "spending.loadMoreRetry": "No se pudo cargar más. Volver a intentar",
  "spending.fileTooLarge": "El archivo supera los {mb} MB",
  "spending.dropToImport": "Suelta para importar el extracto",
  "spending.oneFileAtATime": "Importa los extractos de uno en uno",
  "spending.unsupportedFile": "{name} no es un extracto CSV, XLSX o PDF",
  "statements.undoTitle": "¿Deshacer la importación de {name}?",
  "statements.undoImpact":
    "{count, plural, one {Se eliminará # línea que añadió} many {Se eliminarán # líneas que añadió} other {Se eliminarán # líneas que añadió}}. Se recalcularán los totales y las coincidencias.",
  "statements.undoEdited":
    "Quitar también {count, plural, one {la línea que editaste a mano} many {las # líneas que editaste a mano} other {las # líneas que editaste a mano}}. Si no marcas esta opción, se conservan.",
  "statements.undoneKept":
    "{count, plural, one {Se eliminó # línea} many {Se eliminaron # líneas} other {Se eliminaron # líneas}} y se conservaron {kept} que editaste",
  "picker.search": "Buscar…",
  "currency.label": "Moneda de los totales",
  "currency.search": "Código o nombre…",
  "currency.empty": "No existe esa moneda",
  "currency.yours": "Tus monedas",
  "currency.add": "Añadir una moneda",
  "currency.remove": "Dejar de mostrar los totales en {code}",
  "spending.ratesLoading":
    "Los tipos de cambio de {currency} aún se están descargando. Los totales se actualizarán solos.",
  "spending.noRates":
    "No hay tipos de cambio de {currency} para estos días, así que los totales no se pueden mostrar en esa moneda.",
  "timeZone.search": "Ciudad o región…",
  "timeZone.empty": "No se encontró esa zona horaria",
  "timeZone.automatic": "La del dispositivo",
  "timeZone.autoTag": "auto",
  "spending.rangeLabel": "Período",
  "spending.filterLabel": "Mostrar",
  "matchReview.banner":
    "{count, plural, one {# coincidencia de pago} many {# coincidencias de pago} other {# coincidencias de pago}} por revisar",
  "matchReview.title": "Revisa las coincidencias de pagos",
  "matchReview.hint":
    "Estas líneas del extracto pueden corresponder a más de un pago. Elige el correcto. Tu elección se conservará si vuelves a importar el extracto.",
  "matchReview.step": "{n} de {total}",
  "matchReview.which": "¿A qué pago corresponde?",
  "matchReview.guessed": "seleccionado automáticamente",
  "matchReview.elsewhere": "ya vinculado a otra línea",
  "matchReview.none": "No es una suscripción",
  "matchReview.noneHint":
    "Conservar como gasto diario y dejar de buscar coincidencias",
  "matchReview.skip": "Omitir",
  "matchReview.confirm": "Confirmar",
  "demo.opening": "Abriendo la demo",
  "demo.failed": "No se pudo abrir la demo",
  "demo.retry": "Volver a intentar",
  "demo.left": "Saliste de la demo",
  "demo.again": "Volver a abrir la demo",
  "demo.title": "Demo de Dues",
  "demo.hint":
    "Un espacio de trabajo con datos de ejemplo: suscripciones, extractos y una solicitud de reembolso. Explora y haz cambios. Se restablece cada hora.",
  "demo.open": "Abrir la demo",
  "demo.banner":
    "Esta demo usa datos de ejemplo. Los cambios se restablecen cada hora.",
  "demo.get": "Obtener Dues",
  "nav.payments": "Pagos",
  "nav.subscriptions": "Suscripciones",
  "nav.settings": "Ajustes",
  "nav.active": "Activas ahora",
  "nav.add": "Añadir",
  "action.addPayment": "Añadir pago",
  "action.addService": "Añadir servicio",
  "action.addAccount": "Añadir cuenta",
  "action.addPlan": "Añadir plan",
  "action.save": "Guardar",
  "action.saveChanges": "Guardar cambios",
  "action.cancel": "Cancelar",
  "action.delete": "Eliminar",
  "action.edit": "Editar",
  "action.duplicate": "Duplicar",
  "action.renew": "Registrar renovación",
  "action.changePlan": "Cambiar plan",
  "action.open": "Abrir",
  "action.more": "Más acciones",
  "action.view": "Ver",
  "action.close": "Cerrar",
  "toast.close": "Cerrar notificación",
  "toast.region": "Notificaciones",
  "action.signOut": "Cerrar sesión",
  "action.search": "Buscar…",
  "action.clear": "Borrar",
  "action.create": "Crear",
  "action.copyId": "Copiar ID",
  "action.moveTo": "Mover a otra cuenta",
  "action.setPlan": "Asignar plan",
  "action.setStatus": "Cambiar estado",
  "action.markDuplicate": "Marcar como duplicado de…",
  "action.unlinkDuplicate": "Desvincular duplicado",
  "action.archive": "Archivar",
  "action.unarchive": "Restaurar",
  "action.viewPayments": "Ver pagos",
  "action.openLink": "Abrir página del pedido",
  "action.theme": "Tema",
  "action.language": "Idioma",
  "action.selectAll": "Seleccionar todo",
  "list.more": "Mostrar {count} más",
  "list.all": "Mostrar todo",
  "list.less": "Mostrar menos",
  "list.count": "{shown} de {total}",
  "list.countAll": "Total: {total}",
  "payments.earlier": "Mostrar meses anteriores",
  "payments.shownOf":
    "{shown} de {total, plural, one {# pago} many {# pagos} other {# pagos}}",
  "action.export": "Exportar",
  "action.import": "Importar",
  "action.continue": "Continuar",
  "action.back": "Volver",
  "theme.light": "Claro",
  "theme.dark": "Oscuro",
  "theme.system": "Sistema",
  "kind.subscription": "Suscripción",
  "kind.one_time": "Pago único",
  "kind.top_up": "Recarga",
  "kind.refund": "Devolución",
  "kind.subscription.hint": "Paga por un período de acceso y se renueva",
  "kind.one_time.hint": "Un cargo único o una compra de por vida",
  "kind.top_up.hint": "Créditos o saldo de prepago, como +$10 en OpenRouter",
  "kind.refund.hint": "Dinero que te devolvieron",
  "status.paid": "Pagado",
  "status.pending": "Pendiente",
  "status.void": "Anulado",
  "status.failed": "Fallido",
  "account.status.active": "Activa",
  "account.status.scheduled": "Empieza más adelante",
  "account.status.due_soon": "Se renueva pronto",
  "account.status.grace": "Vencida, en período de gracia",
  "account.status.expired": "Vencida",
  "account.status.ended": "Finalizada",
  "account.status.one_time": "Sin renovación",
  "account.status.empty": "Sin pagos",
  "account.status.banned": "Bloqueada",
  "account.kyc": "Verificación de identidad con documentos (KYC)",
  "account.kycHint": "La identidad se verificó con documentos",
  "account.banned": "Bloqueada por el servicio",
  "account.bannedOn": "Fecha de bloqueo",
  "account.bannedHint":
    "El tiempo pagado después del bloqueo no cuenta como tiempo de acceso. El dinero sigue incluido en los totales.",
  "action.cancelRenewal": "Cancelar suscripción",
  "action.resumeRenewal": "Reanudar renovaciones",
  "action.markBanned": "Marcar como bloqueada",
  "action.unban": "Quitar bloqueo",
  "account.cancelled": "Suscripción cancelada. No se prevén más renovaciones.",
  "account.resumed": "Renovaciones reanudadas",
  "account.bannedToast": "Cuenta marcada como bloqueada",
  "subs.bannedOn": "Bloqueada el {date}",
  "renewal.auto": "Renovación automática",
  "renewal.manual": "Renovación manual",
  "renewal.off": "Cancelada",
  "interval.day": "día",
  "interval.week": "semana",
  "interval.month": "mes",
  "interval.year": "año",
  "interval.every": "Cada {count} {unit}",
  "interval.monthly": "Mensual",
  "interval.yearly": "Anual",
  "overview.title": "Resumen",
  "overview.subtitle": "En qué gastas tu dinero, en {currency}.",
  "overview.thisMonth": "Este mes",
  "overview.lastMonth": "Mes pasado",
  "overview.runRate": "Costo mensual previsto",
  "overview.runRateHint": "Cuánto cuestan al mes las renovaciones activas",
  "overview.yearToDate": "En lo que va del año",
  "overview.last12": "Últimos 12 meses",
  "overview.allTime": "Desde el inicio",
  "overview.activeAccounts":
    "{count, plural, one {# cuenta activa} many {# cuentas activas} other {# cuentas activas}} en {services, plural, one {# servicio} many {# servicios} other {# servicios}}",
  "overview.spendByMonth": "Gastos por mes",
  "overview.byService": "Por servicio",
  "overview.upcoming": "Próximas renovaciones",
  "overview.upcomingEmpty": "No hay renovaciones en los próximos 30 días.",
  "overview.dueIn": "en {days} d",
  "overview.dueToday": "hoy",
  "overview.paidBackBy": "Reembolsa: {name}",
  "overview.overdue": "con {days} d de retraso",
  "overview.other": "Otros",
  "overview.recent": "Pagos recientes",
  "overview.incomplete":
    "{count, plural, one {# pago aún no tiene tipo de cambio y se excluye de los totales.} many {# pagos aún no tienen tipo de cambio y se excluyen de los totales.} other {# pagos aún no tienen tipo de cambio y se excluyen de los totales.}}",
  "overview.range.12": "12 meses",
  "overview.range.24": "24 meses",
  "overview.range.all": "Todo",
  "empty.title": "Tu registro está vacío",
  "empty.body":
    "Registra tu primer pago. Puedes crear servicios, cuentas y planes en el mismo formulario.",
  "payments.title": "Pagos",
  "payments.subtitle":
    "Todos los cargos, devoluciones y facturas, tal como los registraste.",
  "payments.count":
    "{count, plural, one {# registro} many {# registros} other {# registros}}",
  "payments.selected": "{count} en la selección",
  "payments.filter.service": "Servicio",
  "payments.filter.all": "Todos",
  "payments.filter.kind": "Tipo",
  "payments.filter.status": "Estado",
  "payments.filter.review": "Por revisar",
  "payments.filter.reviewHint":
    "Suscripción sin plan, sin tipo de cambio o fuera de la moneda de la tarjeta",
  "payments.filter.excluded": "Fuera de los totales",
  "payments.col.date": "Fecha",
  "payments.col.service": "Servicio",
  "payments.col.plan": "Plan",
  "payments.col.amount": "Importe",
  "payments.col.converted": "En {currency}",
  "payments.col.channel": "Medio",
  "payments.noResults": "Ningún pago coincide con estos filtros.",
  "payments.selectRow": "Seleccionar {name}, {date}",
  "payments.duplicateOf":
    "Duplicado de otro registro. No cuenta para los totales.",
  "payments.fromBalance": "Desde saldo",
  "payments.fromBalanceHint":
    "Pagado desde el saldo del servicio. Cuenta mediante la recarga.",
  "payments.toBalance": "Al saldo",
  "payments.toBalanceHint":
    "Devuelto al saldo del servicio. No cuenta para los totales.",
  "payments.refundOf": "Devolución de un pago",
  "payments.noRate": "Aún no hay tipo de cambio para este día",
  "payments.deleteConfirm":
    "¿Eliminar {count, plural, one {# pago} many {# pagos} other {# pagos}}? No se puede deshacer.",
  "payments.deleted":
    "{count, plural, one {# pago eliminado} many {# pagos eliminados} other {# pagos eliminados}}",
  "payments.updated":
    "{count, plural, one {# pago actualizado} many {# pagos actualizados} other {# pagos actualizados}}",
  "payments.pickDuplicate": "Elige el registro principal",
  "payments.pickDuplicateHint":
    "El pago seleccionado seguirá en el historial, pero ya no se tendrá en cuenta en los totales.",
  "payments.period": "{start} – {end}",
  "subs.title": "Suscripciones",
  "subs.subtitle":
    "Tus servicios, las cuentas por las que pagas y el historial de cambios de plan.",
  "subs.accounts":
    "{count, plural, one {# cuenta} many {# cuentas} other {# cuentas}}",
  "subs.spent": "Gastado",
  "subs.perMonth": "/mes",
  "subs.coveredUntil": "Pagado hasta el {date}",
  "subs.lapsedOn": "Venció el {date}",
  "subs.nextDue": "Próxima: {date}",
  "subs.balance": "Saldo",
  "subs.payments":
    "{count, plural, one {# pago} many {# pagos} other {# pagos}}",
  "subs.timeline": "Historial de planes",
  "subs.noPlan": "Sin plan asignado",
  "subs.upgrade": "Cambio a un plan superior",
  "subs.downgrade": "Cambio a un plan inferior",
  "subs.switch": "Cambio de plan",
  "subs.showInactive":
    "Mostrar {count, plural, one {# cuenta inactiva} many {# cuentas inactivas} other {# cuentas inactivas}}",
  "subs.showArchived": "Mostrar archivadas",
  "subs.emptyService":
    "Aún no hay cuentas. Añade una o registra un pago para que se cree automáticamente.",
  "subs.emptyTitle": "Aún no hay suscripciones",
  "subs.emptyBody":
    "Añade un servicio que pagas o registra un pago y aparecerá aquí.",
  "money.methodsEmpty":
    "Aún no hay tarjetas ni cuentas. Añade las que usas para pagar y verás cuánto se gasta con cada una.",
  "service.plans": "Planes",
  "service.plansHint":
    "El orden de los planes permite detectar cambios a un nivel superior o inferior.",
  "service.accounts": "Cuentas",
  "service.archive": "Archivadas · {count}",
  "service.archiveBanned": "Archivar bloqueadas ({count})",
  "service.archivedBanned": "Archivadas: {count}",
  "service.history": "Historial",
  "service.deleteConfirm":
    "¿Eliminar {name}? Solo es posible si no tiene pagos.",
  "service.notFound": "No se encontró el servicio",
  "form.payment.new": "Nuevo pago",
  "form.payment.edit": "Editar pago",
  "form.payment.changePlan": "Cambiar plan",
  "form.replacingHint": "Reemplaza {plan} — su período terminará el {date}",
  "form.proratedRefund": "Devolución proporcional del plan anterior",
  "form.proratedRefundHint":
    "Registra el reembolso por los días no usados (déjalo pendiente hasta que llegue)",
  "form.endRefundedPeriod": "Finalizar la suscripción en esta fecha",
  "form.endRefundedPeriodHint":
    "Acorta el período devuelto hasta el {date} para que deje de contar como activo",
  "form.service": "Servicio",
  "form.servicePlaceholder": "Claude, Netflix, iCloud…",
  "form.createService": "Crear «{name}»",
  "form.account": "Cuenta",
  "form.accountPlaceholder": "Principal",
  "form.createAccount": "Crear cuenta «{name}»",
  "form.plan": "Plan",
  "form.planPlaceholder": "Pro, Max 20x…",
  "form.createPlan": "Crear plan «{name}»",
  "form.noPlan": "Sin plan",
  "form.kind": "Tipo",
  "form.amount": "Importe",
  "form.currency": "Moneda",
  "form.date": "Fecha de pago",
  "form.status": "Estado",
  "form.fromBalance": "Pagado desde el saldo del servicio",
  "form.fromBalanceHint":
    "Se cuenta mediante la recarga; sin tarjeta, pagador ni presupuesto",
  "form.toBalance": "Devuelto al saldo del servicio",
  "form.toBalanceHint":
    "Se suma de nuevo al saldo; no cuenta como dinero devuelto a una tarjeta",
  "form.period": "Período cubierto",
  "form.periodAuto": "Un ciclo de facturación a partir de la fecha de pago",
  "form.periodStart": "Desde",
  "form.periodEnd": "Hasta",
  "form.periodMonths": "{count} m",
  "form.periodYears": "{count} a",
  "form.seats": "Licencias",
  "form.channel": "Medio de pago",
  "form.channelPlaceholder": "Directo, a través de un revendedor, de un amigo…",
  "form.note": "Nota",
  "form.notePlaceholder": "Algo que quieras recordar",
  "form.more": "Más detalles",
  "form.credited": "Abonado",
  "form.notCredited": "{amount} sin abonar",
  "form.faceValue": "Valor nominal",
  "form.faceValueHint":
    "El precio en otra moneda, si una tarjeta o un revendedor te cobró en esta",
  "form.externalId": "ID del pedido o la factura",
  "form.sourceUrl": "Enlace",
  "form.name": "Nombre",
  "form.website": "Sitio web",
  "form.category": "Categoría",
  "form.categoryPlaceholder": "IA, Vídeo, Nube…",
  "form.color": "Color",
  "form.graceDays": "Período de gracia en días",
  "form.graceHint":
    "Cuánto dura el acceso después de que termina un período. Si pagas dentro de ese plazo, la suscripción continúa. Si lo dejas en blanco: {days, plural, one {# día} many {# días} other {# días}}.",
  "form.notes": "Notas",
  "form.label": "Etiqueta",
  "form.login": "Usuario o correo electrónico",
  "form.loginHint": "Se guarda solo en tu servidor",
  "form.renewal": "Renovación",
  "form.interval": "Ciclo de facturación",
  "form.rank": "Nivel del plan",
  "form.listPrice": "Precio de lista",
  "form.required": "Obligatorio",
  "form.invalidAmount": "Introduce un importe como 19.99",
  "form.webAddressInvalid":
    "Introduce una dirección web como https://example.com o vacía el campo",
  "form.webAddressTooLong": "La dirección es demasiado larga",
  "form.saved": "Guardado",
  "form.created": "Registrado",
  "icon.change": "Cambiar icono",
  "icon.title": "Icono",
  "icon.catalog": "Iconos de marcas",
  "icon.searchPlaceholder": "Buscar entre 3400 marcas…",
  "icon.fromWebsite": "Del sitio web",
  "icon.upload": "Subir",
  "icon.monogram": "Usar iniciales",
  "icon.fetched": "Icono obtenido del sitio web",
  "icon.uploaded": "Icono subido",
  "icon.tooLarge": "La imagen debe pesar menos de 300 KB",
  "icon.fetchFailed":
    "No se pudo tomar un icono de este sitio web. Sube uno en su lugar.",
  "icon.needsWebsite": "Indica primero el sitio web",
  "icon.attribution":
    "Iconos de marcas de Simple Icons (CC0). Las marcas registradas pertenecen a sus titulares.",
  "icon.hintNew": "Después de guardar, sube el icono u obtenlo del sitio web.",
  "settings.section.general": "Región y moneda",
  "settings.section.generalHint":
    "Idioma, zona horaria y moneda en la que se muestran los totales.",
  "settings.section.appearance": "Apariencia",
  "settings.section.appearanceHint":
    "Temas claro y oscuro, temas personalizados y efectos.",
  "settings.section.data": "Datos",
  "settings.section.dataHint":
    "Tipos de cambio, copias de seguridad e importaciones.",
  "nav.badge.spending": "{n} por categorizar o revisar",
  "nav.badge.subscriptions": "{n} por renovar o en período de gracia",
  "nav.badge.money":
    "{n, plural, one {# cargo} many {# cargos} other {# cargos}} por incluir en una solicitud",
  "error.updating": "Actualizando la app a la nueva versión…",
  "error.title": "No se pudo mostrar esta página.",
  "error.retry": "Volver a intentar",
  "error.network":
    "Se perdió la conexión con el servidor. Revísala y luego actualiza la página para ver si se guardó.",
  "error.unexpected": "Algo salió mal. Vuelve a intentarlo.",
  "error.invalid":
    "Algunos datos no son válidos. Revísalos y vuelve a intentarlo.",
  "error.signedOut":
    "Tu sesión ha terminado. Vuelve a iniciar sesión para continuar.",
  "error.signInAgain": "Vuelve a iniciar sesión para hacer esto.",
  "error.forbidden": "No tienes permiso para hacer esto.",
  "error.viewOnly": "En este espacio de trabajo solo puedes ver.",
  "error.notFound":
    "Esto ya no existe. Actualiza la página para ver lo que hay ahora.",
  "error.conflict": "No se guardó: contradice lo que ya está registrado.",
  "error.tooLarge": "El archivo es demasiado grande.",
  "error.unreadable": "Dues no pudo leer esto. Revísalo y vuelve a intentarlo.",
  "error.tooMany":
    "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
  "error.busy": "El servidor está ocupado. Vuelve a intentarlo en un momento.",
  "error.server":
    "El servidor no pudo terminar esto. Actualiza la página para ver si se guardó antes de volver a intentarlo.",
  "error.demo": "Esto no está disponible en la demo.",
  "error.blocked":
    "Esta cuenta está bloqueada. Consulta con un administrador del servidor.",
  "error.setupToken":
    "Este token de configuración no es correcto. Cópialo de nuevo desde el servidor.",
  "error.setupDone": "Este servidor ya está configurado. Inicia sesión.",
  "error.payerNameTaken":
    "Ya hay alguien que reembolsa con este nombre. Elige otro.",
  "error.serviceNameTaken": "Ya hay otro servicio con este nombre. Elige otro.",
  "error.planNameTaken":
    "Este servicio ya tiene un plan con este nombre. Elige otro.",
  "error.usernameTaken": "Este nombre de usuario ya está en uso. Elige otro.",
  "error.usernameRules":
    "Un nombre de usuario tiene de 3 a 30 letras latinas, cifras, puntos, guiones o guiones bajos.",
  "error.passwordShort": "La contraseña necesita al menos 10 caracteres.",
  "error.passwordLong": "La contraseña es demasiado larga.",
  "error.wrongPassword": "La contraseña actual no es correcta.",
  "error.payerHasRequests":
    "Tiene solicitudes, así que no se puede eliminar. Elimina primero las solicitudes o archívalo.",
  "error.payerFundsBudget":
    "Aporta dinero a un presupuesto, así que no se puede eliminar. Archívalo en su lugar.",
  "error.serviceHasPayments":
    "Este servicio todavía tiene pagos. Muévelos o elimínalos primero.",
  "error.accountHasPayments":
    "Esta cuenta todavía tiene pagos. Muévelos o elimínalos primero.",
  "error.moneyAccountHasImports":
    "Primero elimina o deshaz las importaciones de extractos de esta cuenta.",
  "error.moneyAccountCurrency":
    "Una cuenta con operaciones conserva su moneda. Añade otra cuenta para la nueva.",
  "error.statementLineDelete":
    "Las líneas de un extracto no se pueden eliminar. Deshaz su importación en su lugar.",
  "error.budgetHasCharges":
    "Hay cargos asignados a este presupuesto. Muévelos primero o detén el presupuesto.",
  "error.budgetPastMonths":
    "Este presupuesto ya contó meses pasados. Detenlo y crea uno nuevo para cambiar lo que cuenta.",
  "error.budgetPastMonthsStop":
    "Este presupuesto ya contó meses pasados. Detenlo en su lugar.",
  "error.inRequest":
    "Esto forma parte de una solicitud de reembolso. Elimina primero la solicitud.",
  "error.importInRequest":
    "Algunas líneas de esta importación forman parte de una solicitud de reembolso. Elimina primero la solicitud.",
  "error.requestPaid":
    "Ya se recibió dinero por esta solicitud. Deshaz primero ese reembolso.",
  "error.moreThanOwed": "Es más de lo que aún se debe.",
  "error.partOfPayback":
    "Esto forma parte de un reembolso mayor. Deshaz el reembolso completo en su lugar.",
  "error.markPaymentPaidBack":
    "Marca en su lugar el pago de la suscripción como reembolsado.",
  "error.periodOrder": "El periodo no puede terminar antes de empezar.",
  "error.splitLines": "Las líneas divididas se editan de una en una.",
  "error.cardCurrency": "Primero indica la moneda de la tarjeta.",
  "error.unsafePattern":
    "Este patrón no se puede usar. Simplifícalo y vuelve a intentarlo.",
  "error.onlyWorkspace":
    "Este es tu único espacio de trabajo. Crea otro antes de eliminarlo.",
  "error.onlyMember":
    "Eres el único miembro. Elimina el espacio de trabajo en su lugar.",
  "error.lastOwner":
    "Un espacio de trabajo necesita al menos un propietario. Haz propietario primero a otra persona.",
  "error.theyLastOwner":
    "Es el único propietario de un espacio de trabajo compartido. Haz propietario primero a otra persona.",
  "error.ownAccountDelete": "No puedes eliminar tu propia cuenta.",
  "error.ownAccountBlock": "No puedes bloquear tu propia cuenta.",
  "error.lastAdmin":
    "Un servidor necesita al menos un administrador. Haz administrador primero a otra persona.",
  "error.themeLimit":
    "Puedes guardar hasta 24 temas personalizados. Elimina uno para añadir otro.",
  "error.contrast":
    "Algunos colores no tienen suficiente contraste. Ajústalos y guarda de nuevo.",
  "error.calendarsOff": "Los calendarios están desactivados en este servidor.",
  "error.sessionGone": "Esa sesión ya terminó.",
  "error.thisSession":
    "Para cerrar la sesión en este dispositivo, usa Cerrar sesión.",
  "error.linkExpired": "Este enlace caducó o ya se usó. Pide uno nuevo.",
  "error.fileEmpty": "El archivo está vacío o es demasiado grande.",
  "error.notStatement":
    "Este archivo no parece un extracto bancario que Dues pueda leer.",
  "error.statementRows":
    "El extracto tiene demasiadas filas. Exporta un periodo más corto.",
  "error.pdfPages":
    "El PDF tiene demasiadas páginas (como máximo {count}). Exporta un periodo más corto.",
  "error.statementCurrencyCode":
    "El extracto está en una moneda que Dues no conoce ({currency}).",
  "error.statementEmpty": "No se encontraron operaciones en el extracto.",
  "error.statementAccount":
    "No se encontró el número de cuenta en el extracto.",
  "error.statementColumns":
    "Al extracto le faltan columnas que Dues necesita. Expórtalo de nuevo en el formato habitual del banco.",
  "error.statementQuote":
    "El archivo CSV está dañado: hay una comilla sin cerrar.",
  "error.pictureType": "Usa una imagen PNG, JPEG o WebP.",
  "error.pictureSize": "La imagen es demasiado grande.",
  "error.iconType": "Usa una imagen PNG, JPEG, WebP, GIF, ICO o SVG.",
  "error.iconSize": "La imagen pesa más de 300 KB.",
  "error.iconWebsite": "Primero añade el sitio web del servicio.",
  "error.changedMeanwhile":
    "Algo cambió mientras tanto. Actualiza la página y vuelve a intentarlo.",
  "error.paymentTaken":
    "Este pago ya está confirmado para otra línea del extracto. Elige otro para esta línea.",
  "error.accountCurrency":
    "Esta tarjeta o cuenta ahora se lleva en {currency}. Revisa el importe y vuelve a guardar.",
  "error.applied":
    "El cambio se guardó, pero la confirmación se perdió. Actualiza la página para verlo y no lo vuelvas a hacer.",
  "error.noRate":
    "No hay tipo de cambio para {currency} el {day}, así que el importe aún no se puede convertir.",
  "error.budgetOverlap":
    "A partir del {day}, dos presupuestos contarían los mismos cargos. Detén uno de ellos antes de ese día o reduce sus monedas.",
  "error.periodEndRange":
    "El periodo de un mes termina entre su primer día, el {day}, y el final del mes siguiente.",
  "error.budgetRunsAgain":
    "Este presupuesto vuelve a contar desde el {day}, y los días ya contados conservan lo que contaron. Detenlo desde un mes que aún no haya empezado.",
  "error.budgetStopped":
    "Este presupuesto se detuvo el {day}. Reanúdalo desde ese día o desde un mes posterior.",
  "error.budgetStopBegun":
    "Un presupuesto se detiene donde empieza uno de sus meses, y este empezó el {day}. Detenlo desde un mes que aún no haya empezado.",
  "error.budgetEnds":
    "Un presupuesto guarda como máximo {count, plural, one {# mes} many {# meses} other {# meses}} que terminan antes.",
  "error.budgetNoPeriod":
    "El presupuesto no tiene un periodo en {month} que terminar. Primero dale un importe a ese mes.",
  "error.repeatDebit":
    "Solo puedes programar avisos para cargos de suscripción sin un pago vinculado.",
  "error.offBudget":
    "Un cargo excluido de los presupuestos no puede contar para uno.",
  "error.paidBackBudget":
    "Un cargo que alguien te reembolsa no cuenta para ningún presupuesto.",
  "error.balanceTopUp":
    "Una recarga suma saldo y no puede pagarse desde el saldo.",
  "error.balanceCard":
    "Un cargo pagado desde el saldo no tiene tarjeta: la recarga se pagó con ella.",
  "error.balancePayer":
    "Un cargo pagado desde el saldo se reembolsa con la recarga, no por separado.",
  "error.balanceBudget":
    "Un cargo pagado desde el saldo no cuenta para ningún presupuesto: la recarga sí.",
  "error.balanceLinkedLine":
    "Desvincula primero la línea del extracto antes de marcar este pago como pagado desde el saldo.",
  "error.replaceNeeded":
    "Elige la suscripción que se reemplaza para registrar una devolución proporcional.",
  "error.replaceKind":
    "Solo una nueva suscripción puede reemplazar un período anterior.",
  "error.replaceAccount": "El pago reemplazado pertenece a otra cuenta.",
  "error.replacePaid":
    "Solo se puede reemplazar un período de suscripción pagado.",
  "error.replaceOrder":
    "El nuevo plan no puede empezar antes del inicio del período reemplazado.",
  "error.replaceEnded":
    "El período reemplazado ya terminó antes de que empiece el nuevo plan.",
  "error.nothingToRequest": "No queda nada por solicitar.",
  "error.onlyPaid": "Solo se pueden solicitar cargos pagados que cuentan.",
  "error.nothingOwed":
    "Los cargos y devoluciones elegidos no dejan nada pendiente.",
  "error.paysForNothing": "Este dinero no paga nada de lo que aún se debe.",
  "error.requestTotal": "El total de la solicitud debe ser mayor que cero.",
  "error.statementCurrency":
    "El extracto está en {statement} y la cuenta en {account}. Elige una cuenta en {statement}.",
  "error.accountAmount":
    "La cuenta está en {currency}: introduce solo el importe.",
  "error.cardDrawsOn":
    "Esta tarjeta carga en {name}, que está en {currency}, así que se cobra en {currency}.",
  "error.cardOtherAccount": "Esta tarjeta carga en otra cuenta.",
  "error.cardAccountCurrency":
    "Esta tarjeta se cobra en {card} y la cuenta está en {account}.",
  "error.cardChargedIn":
    "Esta tarjeta se cobra en {card}: registra lo que se cobró en {card} y pon el precio en {price} como valor nominal.",
  "error.twoAccounts":
    "Dos cuentas del extracto no pueden ir a la misma cuenta.",
  "error.wholeLine":
    "Solo una línea contabilizada completa puede ser el cargo de un pago.",
  "error.linkHidden": "Este enlace ya no se puede mostrar. Crea uno nuevo.",
  "error.noPassword": "Esta cuenta no tiene contraseña.",
  "error.channelLimit":
    "Puedes tener como máximo {count, plural, one {# canal} many {# canales} other {# canales}}. Elimina uno para añadir otro.",
  "error.pushLimit":
    "Puedes tener como máximo {count, plural, one {# dispositivo} many {# dispositivos} other {# dispositivos}} para recordatorios push. Elimina uno para añadir otro.",
  "error.pictureDimensions": "Usa una imagen de hasta 1024 × 1024 píxeles.",
  "error.stillSaving":
    "Todavía se está guardando. Espera un momento y vuelve a intentarlo aquí.",
  "error.unclearSave":
    "No está claro si se guardó. Actualiza la página y compruébalo antes de volver a hacerlo.",
  "error.nothingSavedReopen":
    "No se guardó nada. Cierra el formulario y vuelve a intentarlo.",
  "error.periodEndMismatch":
    "El periodo de {month} debe terminar el {end}, pero empieza el {start} y el siguiente empieza el {next}. Primero mueve su final o el inicio del siguiente.",
  "error.leftover":
    "Sobran {amount} después de lo que este dinero paga. Elige más para cubrir o guarda el resto como redondeo o regalo.",
  "error.nothingLeft": "No queda nada que guardar.",
  "error.notificationsOff":
    "Las notificaciones están desactivadas en este servidor.",
  "error.pushOff":
    "Los recordatorios push están desactivados en este servidor.",
  "error.channelsOff":
    "Los canales de recordatorio están desactivados en este servidor.",
  "error.iconsOff": "La descarga de iconos está desactivada en este servidor.",
  "error.fxSyncOff":
    "La descarga de tipos de cambio está desactivada en este servidor.",
  "error.pushTaken": "Otra persona activó los recordatorios en este navegador.",
  "error.calendarExists":
    "Este espacio de trabajo ya tiene un enlace de calendario. Vuelve a emitirlo en su lugar.",
  "error.reenterCredentials":
    "Las credenciales guardadas no se pueden leer. Introdúcelas de nuevo.",
  "error.reenterAddress":
    "La dirección guardada no se puede leer. Introdúcela de nuevo.",
  "error.reenterToken":
    "Introduce de nuevo el token de acceso para el nuevo servidor.",
  "error.hasDuplicates":
    "Otros registros están vinculados a este pago como duplicados. Desvincúlalos primero.",
  "error.linkPrimary": "Vincúlalo al registro principal, no a otro duplicado.",
  "error.networkRead":
    "Dues no puede conectar con el servidor. Revisa la conexión y vuelve a intentarlo.",
  "error.serverRead":
    "El servidor no pudo terminar esto. Vuelve a intentarlo más tarde.",
  "error.statementTotals":
    "No se pudieron leer todas las operaciones de este extracto de T-Bank: sus totales no cuadran. Exporta un CSV desde la web de T-Bank.",
  "error.sberBalances":
    "No se pudieron leer todas las operaciones de este extracto de Sber: no cuadran con los saldos que muestra, así que no se importó nada.",
  "error.sberOperation":
    "No se pudo leer la operación del {day} de este extracto de Sber (línea {line} de su texto), así que no se importó nada.",
  "error.sberOpening":
    "El importe de la operación del {day} de este extracto de Sber (línea {line} de su texto) puede leerse de dos maneras, y el saldo inicial o los totales del extracto, que lo aclararían, no aparecen o no cuadran. No se importó nada.",
  "error.statementPdf":
    "Dues no puede leer este extracto en PDF. Exporta un CSV o XLSX si tu banco lo permite.",
  "error.statementFormat":
    "No se encontraron columnas de fecha e importe en este extracto.",
  "error.statementUnreadable":
    "No se puede leer este archivo. Puede que esté dañado.",
  "error.crossOrigin":
    "El servidor lo rechazó porque la página no está abierta en su dirección configurada (DUES_BASE_URL). Abre Dues en esa dirección.",
  "error.channelSecretSize": "Un secreto de firma tiene de 24 a 64 bytes.",
  "error.channelSecretPrefix": "Un secreto de firma empieza por whsec_.",
  "error.channelAddress":
    "Introduce una dirección http o https sin usuario ni contraseña.",
  "error.channelTopic": "Solo letras, cifras, - y _.",
  "error.channelTokenAscii":
    "El token de acceso solo puede tener letras latinas, cifras y signos simples.",
  "error.channelChatId": "El chat es un número o un @nombre.",
  "error.channelBotToken":
    "Esto no parece un token de bot de @BotFather. Cópialo de nuevo.",
  "error.channelServerQuery":
    "La dirección del servidor no puede llevar parámetros de consulta.",
  "error.channelWebhook":
    "Usa la dirección del webhook (…/api/webhook/<id>) o un cloudhook de Nabu Casa.",
  "tour.invite.title": "Te damos la bienvenida a Dues",
  "tour.invite.body":
    "Un recorrido breve por las pantallas que vas a usar de verdad. Puedes detenerlo cuando quieras.",
  "tour.start": "Iniciar recorrido",
  "tour.skip": "Omitir",
  "tour.prev": "Atrás",
  "tour.finish": "Terminar recorrido",
  "tour.finishShort": "Listo",
  "tour.close": "Cerrar el recorrido",
  "tour.settings": "Recorrido de la app",
  "tour.settingsHint":
    "Un recorrido breve por las pantallas principales, con tus propios datos.",
  "tour.again": "Mostrar el recorrido",
  "tour.go.overview": "Abrir Resumen",
  "tour.go.spending": "Abrir Gastos",
  "tour.go.subscriptions": "Abrir Suscripciones",
  "tour.go.service": "Abrir {name}",
  "tour.go.money": "Abrir Dinero",
  "tour.go.next": "Siguiente",
  "tour.month.title": "Qué cuenta este mes",
  "tour.month.body":
    "Aquí cuentan los registros pagados, menos los reembolsos que no vuelven al saldo del servicio. Los duplicados se omiten. Si pagaste con ese saldo, el total ya incluye la recarga.",
  "tour.spend.title": "Lo que es gasto y lo que no",
  "tour.spend.body":
    "Aquí se reúnen los gastos cotidianos y los cargos de suscripciones. Las transferencias entre tus propias cuentas no aumentan el total.",
  "tour.subs.title": "Una suscripción, mes a mes",
  "tour.subs.body":
    "Los tramos de color muestran qué plan estuvo activo y cuánto tiempo has pagado. Un hueco significa una interrupción en los pagos.",
  "tour.service.title": "Cuándo llega el próximo cargo",
  "tour.service.body":
    "Fíjate en la fecha que hay junto al estado. Dues espera el próximo cargo al terminar el período pagado.",
  "tour.service.noDueTitle": "Cómo está esta cuenta",
  "tour.service.noDueBody":
    "Esta cuenta no tiene una fecha de cargo prevista. Junto al estado aparece su modo de renovación.",
  "tour.owed.title": "Lo que todavía tiene que volver",
  "tour.owed.body":
    "En «Aún no solicitados» está lo que pagaste por otra persona mientras no se envía la solicitud. Tras la solicitud, el importe pasa a «Solicitado y pendiente» y espera su reembolso.",
  "tour.first.title": "Todo empieza por un registro",
  "tour.first.body":
    "¿La suscripción ya está activa? Indica la fecha del último pago. Con ella y el ciclo de facturación, Dues calcula hasta qué día está pagada.",
  "tour.first.viewerBody":
    "Todavía no hay ningún pago de suscripción y tu acceso aquí es de solo lectura. En cuanto un editor registre uno, aquí aparecerá el total del mes.",
  "api.tokens": "Tokens de acceso",
  "api.tokensHint":
    "Cada token actúa en nombre de quien lo creó, solo en «{workspace}» y solo con el acceso asignado.",
  "api.create": "Crear token",
  "api.none": "Aún no hay tokens",
  "api.noneHint":
    "Crea uno para conectar un agente, un script o un atajo del iPhone.",
  "api.optionsFor": "Opciones de {name}",
  "api.createdTitle": "Guarda tu token",
  "api.secretHint": "Solo se muestra una vez. Guárdalo antes de cerrar.",
  "api.editTitle": "Editar token",
  "api.regenerate": "Regenerar",
  "api.regenerateTitle": "¿Regenerar «{name}»?",
  "api.regenerateHint":
    "{prefix} deja de funcionar al instante. Todo lo que lo use necesitará el nuevo token.",
  "api.regenerateHintOff":
    "Con un secreto nuevo vuelve a activarse. Todo lo que usaba {prefix} necesitará el nuevo token.",
  "api.disable": "Desactivar",
  "api.enable": "Activar",
  "api.disabled": "Desactivado",
  "api.disabledToast": "«{name}» desactivado",
  "api.enabledToast": "«{name}» activado",
  "api.disableTitle": "¿Desactivar «{name}»?",
  "api.disableHint":
    "Dejará de funcionar y solo {name} podrá volver a activarlo.",
  "api.itsMaker": "quien lo creó",
  "api.deleted": "«{name}» eliminado",
  "api.deleteTitle": "¿Eliminar «{name}»?",
  "api.deleteHint":
    "Todo lo que use {prefix} pierde el acceso al instante. No se puede deshacer.",
  "api.orphaned":
    "«{name}» se creó después de que salieras y no se pudo eliminar. Elimínalo en la sección API y agentes de ese espacio.",
  "api.lastUsed": "último uso: {when}",
  "api.neverUsed": "aún no se ha usado",
  "api.col.key": "Clave",
  "api.col.lastUsed": "Último uso",
  "api.col.actions": "Acciones",
  "api.unused": "Nunca",
  "api.by": "de {name}",
  "api.expires": "caduca el {date}",
  "api.expired": "caducó el {date}",
  "api.noExpiry": "no caduca",
  "api.access": "Acceso",
  "api.access.read": "Solo lectura",
  "api.access.agent": "Lectura y escritura",
  "api.access.statements": "Extractos",
  "api.access.readHint": "Puede ver el registro, pero no hacer cambios.",
  "api.access.agentHint":
    "Puede añadir y editar registros, pero no eliminar ni gestionar el espacio.",
  "api.access.statementsHint":
    "Solo puede subir extractos, añadir operaciones y listar cuentas.",
  "api.scope.read": "read",
  "api.scope.write": "write",
  "api.scope.statements": "statements",
  "api.expiry": "Caducidad",
  "api.expiry.30": "En 30 días",
  "api.expiry.90": "En 90 días",
  "api.expiry.365": "En un año",
  "api.expiry.never": "Nunca",
  "api.expiryNeverHint":
    "Un token sin caducidad funciona hasta que se elimina. Siempre que puedas, elige una fecha.",
  "api.createTitle": "Nuevo token de acceso",
  "api.createHint":
    "El token se muestra solo una vez, justo después de crearlo.",
  "api.name": "Nombre",
  "api.namePlaceholder": "p. ej., Claude Code en mi portátil",
  "api.createSubmit": "Crear token",
  "api.copy": "Copiar",
  "api.copyToken": "Copiar token",
  "api.done": "Listo",
  "api.connect": "Conectar",
  "api.client": "Dónde conectar",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Otros clientes MCP",
  "api.client.script": "Scripts",
  "api.client.iphone": "iPhone",
  "api.guide.token": "Crea un token con acceso de «{access}».",
  "api.guide.tokenAsk":
    "Solo quien es propietario o editor de este espacio puede crear tokens y conectar agentes.",
  "api.createFor": "Token para {client}",
  "api.guide.claude.add": "Añade Dues en una terminal:",
  "api.guide.claude.check":
    "En Claude Code, ejecuta /mcp, elige «dues» e inicia sesión en Dues en el navegador que se abre:",
  "api.guide.cursor.add": "Añade Dues a ~/.cursor/mcp.json:",
  "api.guide.cursor.check":
    "En Settings → MCP, pulsa Connect junto a «dues» e inicia sesión en Dues.",
  "api.guide.codex.add": "Añade Dues en una terminal:",
  "api.guide.mcp.url": "Añade un servidor MCP remoto (Streamable HTTP) en:",
  "api.guide.mcp.header": "Los demás envían un token en un encabezado:",
  "api.guide.mcp.oauth":
    "Los clientes compatibles con OAuth abren Dues en el navegador para iniciar sesión.",
  "api.guide.script.try": "Guarda el token en DUES_TOKEN y prueba:",
  "api.guide.script.docs":
    "El archivo OpenAPI que aparece abajo describe todas las llamadas que se pueden hacer con un token.",
  "api.guide.iphone.url": "URL:",
  "api.reference": "Referencia",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Todas las operaciones que un token puede invocar, con sus entradas y salidas.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint":
    "Una guía breve para agentes con los pasos para conectarse y las reglas de uso.",
  "api.copyUrl": "Copiar dirección",
  "api.copySnippet": "Copiar",
  "api.client.chat": "claude.ai y ChatGPT",
  "api.guide.claude.token":
    "En un equipo sin navegador, guarda un token en DUES_TOKEN y añade Dues así:",
  "api.guide.codex.login": "Inicia sesión en Dues en el navegador que se abre:",
  "api.guide.codex.token":
    "En un equipo sin navegador, guarda un token en DUES_TOKEN y añade Dues así:",
  "api.guide.cursor.token":
    "Para usar un token, guárdalo en DUES_TOKEN y añade esto junto a «url»:",
  "api.guide.chat.public":
    "claude.ai y ChatGPT se conectan desde sus propios servidores, así que Dues debe estar en una dirección pública con HTTPS.",
  "api.guide.chat.notPublic":
    "claude.ai y ChatGPT se conectan desde sus propios servidores y no pueden llegar a {origin}. Dues necesita una dirección pública con HTTPS para ellos.",
  "api.guide.chat.add":
    "Añade un conector personalizado con esta URL: en claude.ai, en Settings → Connectors; en ChatGPT, en Settings → Apps con el modo de desarrollador activado.",
  "api.guide.chat.signIn":
    "Inicia sesión en Dues cuando te lo pidan y elige el espacio que podrá usar.",
  "api.apps": "Apps conectadas",
  "api.appsHint":
    "Apps con sesión iniciada en {workspace}. Cada una actúa como la persona que la conectó.",
  "api.appsNone": "No hay apps conectadas",
  "api.appsNoneHint":
    "Añade Dues a un cliente MCP con su dirección e inicia sesión.",
  "api.appUnnamed": "App sin nombre",
  "api.appBy": "conectada por {name}",
  "api.appByYou": "conectada por ti",
  "api.appRevoke": "Desconectar",
  "api.appRevokeFor": "Desconectar {name}",
  "api.appRevokeTitle": "¿Desconectar «{name}»?",
  "api.appRevokeHint":
    "Pierde al instante el acceso a este espacio. Para volver a usarla, conéctala de nuevo desde la app.",
  "api.appRevoked": "«{name}» desconectada",
  "oauth.title": "Conectar una app",
  "oauth.subtitle":
    "Actuará en tu nombre en un espacio, con el acceso que elijas.",
  "oauth.unnamed": "App sin nombre",
  "oauth.unverified": "nombre sin verificar",
  "oauth.publishedAt": "Publicada en {host}",
  "oauth.returnsTo": "Vuelve a",
  "oauth.workspace": "Espacio",
  "oauth.viewerOnly":
    "En este espacio solo puedes ver, así que la app solo podrá leerlo.",
  "oauth.noWorkspace": "Aún no tienes ningún espacio que conectar.",
  "oauth.noAccess":
    "Tu rol no permite lo que pide esta app en ninguno de tus espacios.",
  "oauth.noScopes":
    "Dues no puede ofrecer el acceso que pide esta app. Cancela, revisa la configuración de la app y vuelve a conectarla.",
  "oauth.deny": "Cancelar",
  "oauth.allow": "Permitir",
  "oauth.signedInAs":
    "Sesión iniciada como {name}. Puedes desconectar la app cuando quieras en Ajustes → API y agentes.",
  "oauth.returning":
    "Te llevamos de vuelta a {host}. Si no pasa nada, vuelve tú a la app.",
  "oauth.denied": "La app no se ha conectado. Puedes cerrar esta pestaña.",
  "oauth.error.title": "No se puede conectar la app",
  "oauth.error.invalid":
    "La app envió una solicitud que Dues no puede aceptar. Vuelve a conectar desde la app y comprueba que usa la dirección que termina en /mcp.",
  "oauth.error.expired":
    "Esta solicitud ha caducado. Vuelve a conectar desde la app.",
  "oauth.error.switched":
    "Desde que se abrió esta página, otra persona ha iniciado sesión en Dues en este navegador, así que no se permitió nada. Vuelve a conectar desde la app.",
  "oauth.error.unavailable":
    "Dues no respondió. Comprueba tu conexión y vuelve a empezar desde la app.",
  "oauth.error.failed":
    "No se pudo conectar la app. Inténtalo de nuevo o vuelve a empezar desde la app.",
  "oauth.openDues": "Abrir Dues",
  "settings.section.api": "API y agentes",
  "settings.section.apiHint":
    "Permite que Claude, Codex, Cursor o un script consulten y añadan datos a este espacio.",
  "agents.statementsMoved":
    "Los tokens para subir extractos desde un teléfono o un script están en",
  "settings.section.notifications": "Notificaciones",
  "settings.section.notificationsHint":
    "Recordatorios de renovación en tu teléfono y tu computadora.",
  "notify.unavailable":
    "Las notificaciones están desactivadas en este servidor. Su administrador puede activarlas (DUES_PUSH).",
  "notify.thisDevice": "Este dispositivo",
  "notify.onTitle": "Recordatorios activados",
  "notify.onHint": "Este dispositivo recibe tus recordatorios de renovación.",
  "notify.offTitle": "Recordatorios desactivados",
  "notify.offHint": "Actívalos para recibir avisos antes de las renovaciones.",
  "notify.turnOn": "Activar",
  "notify.turnOff": "Desactivar",
  "notify.turnedOn": "Los recordatorios están activados en este dispositivo",
  "notify.turnedOff":
    "Los recordatorios están desactivados en este dispositivo",
  "notify.enableFailed":
    "No se pudieron activar los recordatorios en este navegador. Vuelve a intentarlo.",
  "notify.test": "Enviar prueba",
  "notify.testShort": "Prueba",
  "notify.testSent": "Prueba enviada. Debería llegar en unos segundos.",
  "notify.testFailed": "El servicio de notificaciones push no aceptó la prueba",
  "notify.testGone":
    "Este dispositivo ya no acepta notificaciones. Vuelve a activarlas allí.",
  "notify.insecure":
    "Las notificaciones requieren una conexión segura. Abre Dues en su dirección https://.",
  "notify.unsupported":
    "Este navegador no puede recibir notificaciones. Chrome, Edge, Firefox y Safari sí pueden.",
  "notify.denied":
    "Las notificaciones de Dues están bloqueadas. Permítelas en los ajustes del navegador para este sitio y vuelve a cargar la página.",
  "notify.deniedIos":
    "Las notificaciones de Dues están bloqueadas. Permítelas en Ajustes → Notificaciones → Dues.",
  "notify.install.title": "Añade Dues a la pantalla de inicio",
  "notify.install.hint":
    "En iPhone y iPad, los recordatorios llegan a la app Dues de la pantalla de inicio.",
  "notify.install.share": "En Safari, toca Compartir",
  "notify.install.add": "Elige Añadir a pantalla de inicio",
  "notify.install.open":
    "Abre Dues desde la pantalla de inicio y activa los recordatorios",
  "notify.reminders": "Recordatorios",
  "notify.remindersHint":
    "Un resumen al día, solo si hay algo pendiente. No se repite ningún aviso.",
  "notify.ahead": "Avisar con antelación",
  "notify.aheadHint": "Antes de cada renovación.",
  "notify.ahead.none": "No avisar",
  "notify.ahead.days":
    "{count, plural, one {# día} many {# días} other {# días}}",
  "notify.onTheDay": "El mismo día",
  "notify.onTheDayHint": "Cuando hay una renovación prevista para hoy.",
  "notify.overdue": "Renovaciones vencidas",
  "notify.overdueHint":
    "Una sola vez, cuando termina el período y aún no se ha registrado una renovación.",
  "notify.time": "Hora",
  "notify.timeHint":
    "La hora a la que llega el resumen. «La del dispositivo» usa la zona horaria del último teléfono o computadora con recordatorios desde el que abriste Dues.",
  "notify.details": "Nombres e importes",
  "notify.detailsHint":
    "Se muestran en la pantalla de bloqueo. Si lo desactivas, se muestra «Dues · 2 renovaciones próximas».",
  "notify.workspaces": "Espacios de trabajo",
  "notify.workspacesHint": "De qué espacios quieres recibir recordatorios.",
  "notify.devices": "Dispositivos",
  "notify.devicesHint":
    "Dónde recibes tus recordatorios. Si cierras sesión en un dispositivo, dejarán de llegarle.",
  "notify.remove": "Quitar",
  "notify.deviceRemoved": "Dispositivo quitado",
  "notify.addedOn": "Añadido el {date}",
  "notify.lastDelivered": "última entrega: {when}",
  "notify.failing":
    "{count, plural, =1 {Falló la última entrega} one {Falló # entrega} many {Fallaron # entregas} other {Fallaron # entregas}}",
  "notify.pushOff":
    "Las notificaciones push están desactivadas en este servidor. Los canales de abajo siguen funcionando.",
  "channels.title": "Canales",
  "channels.hint":
    "El mismo resumen diario en ntfy, Telegram, Home Assistant o cualquier webhook. Funciona sin HTTPS y en cualquier navegador.",
  "channels.add": "Añadir canal",
  "channels.addTitle": "Añadir un canal",
  "channels.addHint":
    "Dues envía aquí tu resumen diario a la hora configurada en Recordatorios. No envía nada más.",
  "channels.editTitle": "Editar {name}",
  "channels.addSubmit": "Añadir y enviar prueba",
  "channels.saveTurnOn": "Guardar y activar",
  "channels.kind": "Destino",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint": "La app ntfy, en ntfy.sh o en tu propio servidor",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Un mensaje de tu propio bot",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint": "Activa una automatización en casa",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "JSON firmado para n8n, Zapier o tu propio código",
  "channels.name": "Nombre",
  "channels.savedSecret": "Guardado. Déjalo en blanco para conservarlo.",
  "channels.privacyDetails":
    "{count, plural, one {Los recordatorios de # espacio de trabajo} many {Los recordatorios de # espacios de trabajo} other {Los recordatorios de # espacios de trabajo}} se enviarán a {service} con nombres de servicios e importes. Desactiva «Nombres e importes» en Recordatorios para enviar solo el número de renovaciones.",
  "channels.privacyQuiet":
    "Solo se envía a {service} el número de renovaciones pendientes porque «Nombres e importes» está desactivado.",
  "channels.test": "Probar",
  "channels.sendTest": "Enviar prueba",
  "channels.testSent": "Prueba enviada",
  "channels.testFailed": "No se pudo enviar la prueba",
  "channels.addedTested": "Canal añadido. La prueba está en camino.",
  "channels.addedFailed": "Canal añadido, pero no se pudo enviar la prueba",
  "channels.toggle": "Enviar recordatorios a {name}",
  "channels.optionsFor": "Opciones de {name}",
  "channels.edit": "Editar",
  "channels.remove": "Quitar",
  "channels.removeTitle": "¿Quitar {name}?",
  "channels.removeHint":
    "Los recordatorios dejarán de enviarse allí. Se eliminan los tokens del canal.",
  "channels.removed": "Se quitó {name}",
  "channels.rotate": "Nuevo secreto de firma",
  "channels.rotateTitle": "¿Crear un nuevo secreto de firma?",
  "channels.rotateHint":
    "El anterior deja de funcionar de inmediato. Configura el receptor con el nuevo.",
  "channels.secretTitle": "Secreto de firma",
  "channels.secretHint":
    "Solo se muestra una vez. El receptor lo usa para comprobar el encabezado webhook-signature (Standard Webhooks).",
  "channels.copySecret": "Copiar secreto de firma",
  "channels.reenter":
    "El servidor ya no puede leer los datos guardados para este canal. Vuelve a introducir su dirección, token o tema.",
  "channels.changedElsewhere":
    "Este canal cambió mientras tanto. Vuelve a abrirlo para editarlo.",
  "channels.attention": "Requiere atención",
  "channels.off": "Desactivado",
  "channels.lastSent": "Último envío: {when}",
  "channels.neverSent": "Aún no se ha enviado nada",
  "channels.paused.failing":
    "En pausa tras varios fallos. Corrige los ajustes y vuelve a activarlo.",
  "channels.paused.reset":
    "En pausa por seguridad de la cuenta. Actívalo solo si reconoces este destino y confías en él.",
  "channels.paused.secrets":
    "El servidor ya no puede leer su token. Activa el canal para volver a introducirlo.",
  "channels.error.unauthorized": "Se rechazó el token o la contraseña",
  "channels.error.forbidden": "No hay permiso para publicar allí",
  "channels.error.not_found":
    "No se encontró el destino. Revisa la dirección, el tema o el chat",
  "channels.error.rejected": "El servicio rechazó el mensaje ({status})",
  "channels.error.rate_limited":
    "Demasiados mensajes. Se volverá a intentar más tarde",
  "channels.error.server_error": "El servicio tuvo un problema ({status})",
  "channels.error.network": "No se pudo conectar",
  "channels.error.timeout": "El destino no respondió a tiempo",
  "channels.error.private_address":
    "Es una red privada. El administrador del servidor puede permitirla con DUES_CHANNEL_PRIVATE_NETWORKS",
  "channels.error.insecure": "Usa https para direcciones en internet",
  "channels.error.redirect":
    "La dirección redirige a otra. Usa la dirección final",
  "channels.error.secrets_unreadable": "No se puede leer el token guardado",
  "channels.error.conflict": "El bot ya está en uso en otro lugar",
  "channels.ntfy.server": "Servidor",
  "channels.ntfy.serverHint":
    "ntfy.sh o la dirección de tu propio servidor ntfy.",
  "channels.ntfy.topic": "Tema",
  "channels.ntfy.topicHint": "Suscríbete a este tema en la app ntfy.",
  "channels.ntfy.topicPublicHint":
    "En ntfy.sh, cualquiera que conozca el tema puede leerlo. Conserva este nombre largo y aleatorio. Suscríbete al tema en la app ntfy.",
  "channels.ntfy.generate": "Nuevo nombre",
  "channels.ntfy.token": "Token de acceso",
  "channels.ntfy.tokenHint":
    "Solo para servidores o temas que lo requieran: tk_… de tu cuenta de ntfy o user:password.",
  "channels.ntfy.removeToken": "Quitar",
  "channels.ntfy.priority": "Prioridad",
  "channels.ntfy.priority.1": "Mínima",
  "channels.ntfy.priority.2": "Baja",
  "channels.ntfy.priority.3": "Predeterminada",
  "channels.ntfy.priority.4": "Alta",
  "channels.ntfy.priority.5": "Máxima",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Token del bot",
  "channels.telegram.tokenHint":
    "Crea un bot con @BotFather y pega el token que te dé. Se guarda en el servidor.",
  "channels.telegram.chat": "Chat",
  "channels.telegram.chatHint":
    "Envía /start a tu bot o añádelo a un grupo y pulsa Buscar.",
  "channels.telegram.find": "Buscar",
  "channels.telegram.pick":
    "Elige uno de los chats que escribieron a @{bot} recientemente.",
  "channels.telegram.none":
    "@{bot} no tiene mensajes de las últimas 24 horas. Envíale /start y vuelve a pulsar Buscar.",
  "channels.telegram.lookupFailed": "No se pudo consultar a Telegram",
  "channels.telegram.webhookSet":
    "Este bot tiene un webhook configurado y sus mensajes se envían a otro sitio. Usa un bot exclusivo para Dues.",
  "channels.telegram.type.private": "Privado",
  "channels.telegram.type.group": "Grupo",
  "channels.telegram.type.supergroup": "Grupo",
  "channels.telegram.type.channel": "Canal",
  "channels.telegram.thread": "ID del tema",
  "channels.telegram.threadHint":
    "Opcional, para un tema en un grupo con foro.",
  "channels.ha.url": "Dirección del webhook",
  "channels.ha.urlHint":
    "De una automatización con un activador Webhook: …/api/webhook/<id>. Home Assistant responde OK incluso si no reconoce el ID, así que comprueba que la automatización se ejecutó después de la prueba. Si Dues está fuera de tu red doméstica, usa un cloudhook de Nabu Casa o desactiva «Solo accesible desde la red local».",
  "channels.ha.example": "Ejemplo de automatización",
  "channels.webhook.url": "Dirección",
  "channels.webhook.urlHint":
    "Dues envía una solicitud POST con JSON. Las direcciones en internet deben usar https.",
  "channels.webhook.secret": "Secreto de firma",
  "channels.webhook.secretHint":
    "Déjalo en blanco para generar uno o pega tu propio secreto whsec_….",
  "channels.webhook.example": "Lo que envía Dues",
  "calendar.title": "Calendario",
  "calendar.hint":
    "Ve tus renovaciones en Apple Calendar, Google Calendar, Outlook o cualquier app que permita suscribirse a un calendario mediante una dirección.",
  "calendar.unavailable":
    "Las suscripciones a calendarios no están disponibles aquí.",
  "calendar.off": "Sin enlace de calendario",
  "calendar.issued": "Enlace creado el {date}",
  "calendar.notFetched": "aún no consultado",
  "calendar.fetched": "última consulta de {client}: {when}",
  "calendar.client.apple": "Apple Calendar",
  "calendar.client.google": "Google Calendar",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Una app de calendario",
  "calendar.create": "Crear enlace",
  "calendar.created": "Enlace de calendario creado",
  "calendar.options": "Opciones del enlace de calendario",
  "calendar.reissue": "Crear enlace nuevo",
  "calendar.reissueTitle": "¿Reemplazar el enlace de calendario?",
  "calendar.reissueText":
    "El enlace actual dejará de funcionar de inmediato en todas las apps de calendario que lo usen. Vuelve a suscribirte con el nuevo.",
  "calendar.reissued": "Nuevo enlace de calendario creado",
  "calendar.turnOff": "Desactivar",
  "calendar.turnOffTitle": "¿Desactivar el enlace de calendario?",
  "calendar.turnOffText":
    "Las apps de calendario dejarán de recibir actualizaciones, pero conservarán la última copia. Elimina también el calendario en esas apps.",
  "calendar.turnedOff": "Enlace de calendario desactivado",
  "calendar.amounts": "Importes",
  "calendar.amountsHint": "En los títulos y las notas de los eventos.",
  "calendar.language": "Idioma",
  "calendar.savedLater":
    "Guardado. Las apps de calendario mostrarán el cambio la próxima vez que se actualicen.",
  "calendar.apple": "Apple Calendar",
  "calendar.google": "Google Calendar",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (trabajo o escuela)",
  "calendar.copy": "Copiar enlace",
  "calendar.googleCopied": "Enlace copiado",
  "calendar.copyFailed":
    "No se pudo copiar el enlace. Cópialo a mano y pégalo en Google Calendar.",
  "calendar.googlePaste":
    "En Google Calendar, pégalo en «URL del calendario» y elige Añadir calendario.",
  "calendar.shownOnce":
    "Se muestra una sola vez. Guárdalo en tu gestor de contraseñas si vas a usarlo en más apps. Si creas un enlace nuevo, sustituirá al anterior en todas.",
  "calendar.done": "Listo",
  "calendar.local":
    "Google, Outlook, Fastmail e iCloud consultan los calendarios desde sus propios servidores y no pueden acceder a {host}. Apple Calendar en un Mac («En mi Mac») o un iPhone de esta red sí pueden.",
  "calendar.insecure":
    "{host} no usa https. El enlace viaja sin cifrar y Google y Outlook podrían rechazarlo.",
  "calendar.howTitle": "Conviene saber",
  "calendar.how.overview":
    "El calendario sirve para consultar las renovaciones. Los recordatorios se envían desde esta página. Cada suscripción muestra su próxima renovación. Las que ya registraste permanecen un mes en la fecha correspondiente.",
  "calendar.how.refresh":
    "Apple Calendar consulta el enlace cada pocas horas. Google Calendar y Outlook pueden tardar un día o más en reflejar los cambios.",
  "calendar.how.public":
    "Google, Outlook, Fastmail y Apple Calendar en iCloud consultan el enlace desde sus servidores. Dues debe ser accesible desde internet. La opción «En mi Mac» y el iPhone también funcionan en una red doméstica.",
  "calendar.how.privacy":
    "El enlace funciona como contraseña de este calendario. La app de calendario y su proveedor pueden ver el contenido de los eventos: los nombres y, si los activas, los importes.",
  "install.title": "Instalar la app",
  "install.hint":
    "Dues se abre en su propia ventana y te avisa de las renovaciones.",
  "install.action": "Instalar",
  "install.done": "Dues está instalado",
  "install.ios":
    "En Safari, toca Compartir y luego Añadir a pantalla de inicio.",
  "install.macSafari": "En Safari, elige Archivo → Añadir al Dock.",
  "install.menu":
    "En el menú del navegador, elige Instalar app o Añadir a pantalla de inicio.",
  "settings.section.security": "Cuenta",
  "settings.section.securityHint":
    "Tu perfil, cómo inicias sesión y dónde lo has hecho.",
  "settings.mode": "Modo",
  "settings.modeHint": "La opción Sistema sigue el ajuste de tu dispositivo.",
  "settings.effects": "Efectos",
  "settings.effectsHint":
    "La seda animada y el símbolo flotante del resumen. Desactívalos para ahorrar batería.",
  "theme.forDark": "Tema oscuro",
  "theme.forLight": "Tema claro",
  "theme.create": "Crear tema",
  "theme.edit": "Editar tema",
  "theme.import": "Importar tema",
  "theme.export": "Exportar",
  "theme.duplicate": "Duplicar",
  "theme.preview": "Vista previa",
  "theme.contrastFailed": "Contraste insuficiente",
  "theme.contrastOk": "Verificación de contraste superada",
  "theme.invalidFile": "Este no es un archivo de tema válido de Dues",
  "theme.tooLarge": "Los archivos de tema no pueden superar los 16 KB",
  "theme.group.surfaces": "Superficies",
  "theme.group.text": "Texto",
  "theme.group.accent": "Acento",
  "theme.group.status": "Estado",
  "theme.group.charts": "Gráficos",
  "theme.role.background": "Fondo",
  "theme.role.surface": "Superficie",
  "theme.role.raised": "Superficie elevada",
  "theme.role.popover": "Menús",
  "theme.role.border": "Líneas",
  "theme.role.controlBorder": "Borde de los controles",
  "theme.role.text": "Texto",
  "theme.role.secondaryText": "Texto secundario",
  "theme.role.mutedText": "Texto atenuado",
  "theme.role.primary": "Botones",
  "theme.role.onPrimary": "Sobre botones",
  "theme.role.accent": "Acento",
  "theme.role.onAccent": "Sobre color de acento",
  "theme.role.focus": "Contorno de enfoque",
  "theme.role.positive": "Positivo",
  "theme.role.negative": "Negativo",
  "theme.role.warning": "Advertencia",
  "theme.role.chart1": "Gráfico 1",
  "theme.role.chart2": "Gráfico 2",
  "theme.role.chart3": "Gráfico 3",
  "theme.role.chart4": "Gráfico 4",
  "theme.role.chart5": "Gráfico 5",
  "catalog.search": "Busca un servicio popular…",
  "catalog.none": "No aparece en el catálogo. Completa los campos de abajo.",
  "catalog.group": "Servicios populares",
  "nav.money": "Dinero",
  "money.title": "Dinero",
  "money.subtitle":
    "Las tarjetas con las que pagas y los cargos que otras personas te reembolsan.",
  "money.tab.reimbursements": "Reembolsos",
  "money.tab.methods": "Tarjetas y cuentas",
  "money.emptyTitle": "Registra los cargos que otras personas te reembolsan",
  "money.emptyBody":
    "Añade a quien te reembolsa (tus padres, tu empleador o tu pareja) y asígnale suscripciones o pagos sueltos. Dues reúne lo que puedes pedir y lleva la cuenta de lo que ya recuperaste.",
  "money.addParty": "Añadir a quien reembolsa",
  "money.partyHint": "Solicitudes en {currency}",
  "money.owed": "Solicitado y pendiente",
  "money.gotPayback": "Registrar reembolso",
  "money.paybackApplied":
    "{amount} aplicados a {count, plural, one {# solicitud} many {# solicitudes} other {# solicitudes}}",
  "money.amountReceived": "Recibido",
  "money.coversTitle": "Qué cubre",
  "money.chosen": "Seleccionado",
  "money.chooseAll": "Seleccionar todo",
  "money.openRequests": "Solicitudes pendientes",
  "money.paysAll": "pagada en su totalidad",
  "money.paysPart": "{amount} del total",
  "money.notReached": "sin cubrir",
  "money.newRequest": "nueva solicitud pagada",
  "money.newRequestPart": "nueva solicitud pagada en parte",
  "money.notReachedHint":
    "Los cargos que este dinero no cubra quedarán en «Aún no solicitados».",
  "money.withRefunds": "con devoluciones: {count}",
  "money.noRate": "sin tipo de cambio",
  "money.chooseWhat": "Elige qué cubre este dinero.",
  "money.keepLeftover": "Conservar {amount} como redondeo o regalo",
  "money.keepLeftoverHint":
    "El importe supera lo que seleccionaste. Selecciona más elementos arriba si cubre algo más.",
  "money.staysOwed": "Pendiente de pago:",
  "money.alreadyPaid": "Ya reembolsado",
  "money.partOf": "{amount} en total",
  "money.keptShort": "{amount} conservados",
  "money.undoPayback": "Deshacer este reembolso",
  "money.undoPaybackBody":
    "El importe de {amount} recibido el {date} dejará de aplicarse a:",
  "money.undoRemovesRequest":
    "Si para entonces la solicitud del {date} que creó este reembolso no se ha compartido ni ha recibido otros pagos, también se eliminará y sus cargos volverán a «Aún no solicitados».",
  "money.choiceChanged":
    "Mientras tanto, algunos elementos seleccionados ya se pagaron o se solicitaron ({count}).",
  "money.dropGone": "Quitar de la selección",
  "money.undoKeepsShared":
    "La solicitud del {date} que creó este reembolso se conserva porque la persona que paga puede verla mediante un enlace. Volverá a quedar pendiente.",
  "money.undo": "Deshacer",
  "money.undoKept":
    "Incluye el importe de {amount} que conservaste como redondeo o regalo.",
  "money.paybackUndone": "Reembolso deshecho",
  "money.paybackUndoneKept":
    "Se deshizo el reembolso. La solicitud que creó se conserva porque se compartió o recibió otro pago",
  "money.comingRenewals":
    "{count, plural, one {# renovación próxima} many {# renovaciones próximas} other {# renovaciones próximas}}. La siguiente es el {date}:",
  "money.toRequest": "Aún no solicitados",
  "money.requestCount": "Solicitar {count}",
  "money.nothingToRequest": "No hay nada nuevo que solicitar.",
  "money.requests": "Solicitudes",
  "money.requestOf": "Solicitud del {date}",
  "money.items":
    "{count, plural, one {# cargo} many {# cargos} other {# cargos}}",
  "money.settled": "Reembolsado",
  "money.outstanding": "Pendiente",
  "money.receivedOn": "Recibido el {date}",
  "money.markReceived": "Marcar como recibido",
  "money.received": "Fecha de recepción",
  "money.copied": "Copiado",
  "money.shareTotal": "Total",
  "money.requested": "Solicitud creada",
  "money.notePlaceholder": "Transferencia bancaria, efectivo…",
  "money.partyDialogHint": "Quién te reembolsa parte de tus cargos.",
  "money.partyNamePlaceholder": "Mis padres",
  "money.methodPlaceholder": "Tarjeta o cuenta",
  "money.createMethod": "Añadir «{name}»",
  "money.noMethod": "Sin asignar",
  "money.partyPlaceholder": "Nadie",
  "money.createParty": "Añadir a «{name}» como responsable del reembolso",
  "money.archivedParties": "Archivados",
  "money.partyArchived": "«{name}» está archivado. Elígelo en «Archivados».",
  "money.nameArchived":
    "Ya hay en el archivo alguien que reembolsa llamado «{name}».",
  "money.nameArchivedRename":
    "Ya hay en el archivo alguien que reembolsa llamado «{name}». Elige otro nombre.",
  "money.archivedPayers": "Archivados · {count}",
  "money.restorePayer": "Restaurar a {name}",
  "money.partyArchivedDone": "«{name}» archivado",
  "money.partyRestored": "«{name}» restaurado",
  "money.partyArchivedBadge": "Archivado",
  "money.methodArchivedBadge": "Archivada",
  "money.methodArchived":
    "Esta tarjeta o cuenta está archivada y no se ofrece para nuevos cargos.",
  "money.noParty": "Nadie",
  "money.paidWith": "Pagado con",
  "money.reimbursedBy": "Reembolsado por",
  "money.defaultMethod": "Tarjeta predeterminada",
  "money.accountPartyHint":
    "Los cargos nuevos de esta cuenta se marcarán para solicitar su reembolso.",
  "money.setMethod": "Tarjeta",
  "money.addMethod": "Añadir tarjeta o cuenta",
  "money.kindLabel": "Tipo",
  "money.institution": "Banco",
  "money.last4": "Últimos 4 dígitos",
  "money.kind.card": "Tarjeta",
  "money.kind.bank": "Cuenta bancaria",
  "money.kind.cash": "Efectivo",
  "money.kind.wallet": "Cartera digital",
  "money.kind.crypto": "Criptomonedas",
  "money.kind.other": "Otro",
  "money.payments":
    "{count, plural, one {# pago} many {# pagos} other {# pagos}}",
  "money.allTimeShort": "desde el inicio",
  "money.unknownMethod": "Sin tarjeta asignada",
  "money.unknownMethodHint":
    "{count, plural, one {# pago} many {# pagos} other {# pagos}} sin tarjeta",
  "money.owesYou": "Te lo debe {name}",
  "money.requestedShort": "solicitado",
  "money.toRequestShort": "por solicitar",
  "settings.title": "Ajustes",
  "settings.general": "General",
  "settings.reportingCurrency": "Moneda de los totales",
  "settings.reportingCurrencyHint":
    "Los totales y gráficos convierten cada pago al tipo de cambio del día del pago.",
  "settings.timeZone": "Zona horaria",
  "settings.timeZoneHint":
    "Determina qué significa «hoy» para las renovaciones.",
  "settings.appearance": "Apariencia",
  "settings.rates": "Tipos de cambio",
  "settings.ratesHint":
    "Banco de Rusia para RUB y Banco Central Europeo para los demás pares de monedas. Se actualizan cada 6 horas.",
  "settings.ratesSync": "Actualizar ahora",
  "settings.ratesSynced": "Tipos de cambio actualizados ({count} nuevos)",
  "settings.data": "Datos",
  "settings.exportHint":
    "Una copia de seguridad completa en JSON que puedes importar en cualquier instancia de Dues.",
  "settings.importHint":
    "Importa una copia de seguridad de Dues. Se conservan los registros existentes y no se sobrescribe nada.",
  "settings.importPreview":
    "Se añadirán {payments, plural, one {# pago} many {# pagos} other {# pagos}}, {accounts, plural, one {# cuenta} many {# cuentas} other {# cuentas}} y {services, plural, one {# servicio} many {# servicios} other {# servicios}}. Se omitirán {skipped} que ya existen.",
  "settings.imported": "Importación completa",
  "settings.importInvalid":
    "Algunos registros de este archivo no se pueden importar.",
  "settings.security": "Seguridad",
  "settings.changePassword": "Cambiar contraseña",
  "settings.currentPassword": "Contraseña actual",
  "settings.newPassword": "Contraseña nueva",
  "settings.passwordChanged":
    "Contraseña cambiada. Se cerraron las demás sesiones.",
  "settings.signedInAs": "Sesión iniciada como {email}",
  "auth.signIn": "Iniciar sesión",
  "auth.email": "Correo electrónico",
  "auth.password": "Contraseña",
  "auth.failed": "Correo electrónico o contraseña incorrectos",
  "auth.welcome": "Te damos la bienvenida de nuevo",
  "auth.welcomeHint": "Inicia sesión para abrir tu registro.",
  "auth.withPasskey": "Iniciar sesión con una llave de acceso",
  "auth.withPassword": "Iniciar sesión con contraseña",
  "auth.or": "o",
  "auth.passkeyFailed":
    "No se aceptó la llave de acceso. Vuelve a intentarlo o usa tu contraseña.",
  "auth.tooMany":
    "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
  "auth.unavailable":
    "El servidor no respondió. Vuelve a intentarlo en un momento.",
  "security.profile": "Perfil",
  "security.profileHint":
    "Tu nombre y el nombre de usuario con el que inicias sesión.",
  "security.editProfile": "Editar perfil",
  "security.since": "desde el {date}",
  "security.signIn": "Métodos de inicio de sesión",
  "security.signInHint":
    "Una llave de acceso te permite iniciar sesión con Face ID, Touch ID o una llave de seguridad. No hay nada que escribir ni nada que puedan robar mediante phishing. Tu contraseña sigue disponible como alternativa.",
  "security.addPasskey": "Añadir llave de acceso",
  "security.passkeyAdded": "Llave de acceso añadida",
  "security.passkeyRemoved": "Llave de acceso eliminada",
  "security.passkeyAddFailed":
    "No se añadió la llave de acceso. Vuelve a intentarlo.",
  "security.passkeyRemoveFailed":
    "No se eliminó la llave de acceso. Vuelve a intentarlo.",
  "security.passkeyRenamed": "Nombre de la llave de acceso cambiado",
  "security.noPasskeysTitle": "Inicia sesión con Face ID o Touch ID",
  "security.noPasskeys":
    "Añade una llave de acceso y olvídate de escribir la contraseña. Tu gestor de contraseñas la sincroniza y normalmente basta con una para todos tus dispositivos.",
  "security.kind.synced": "Llave de acceso sincronizada",
  "security.kind.device": "Llave de acceso del dispositivo",
  "security.kind.securityKey": "Llave de seguridad",
  "security.where.icloud":
    "Se sincroniza entre tus dispositivos Apple a través de iCloud",
  "security.where.syncedWith":
    "Se sincroniza con tus dispositivos a través de {name}",
  "security.where.synced": "Se sincroniza con tus otros dispositivos",
  "security.where.device": "Se queda en el dispositivo donde la creaste",
  "security.where.securityKey":
    "Una llave física que conectas o acercas al dispositivo",
  "security.added": "Añadida el {date}",
  "security.addedOn": "Añadida el {date} en {device}",
  "security.lastUsed": "último uso: {when}",
  "security.lastUsedOn": "último uso: {when} en {device}",
  "security.neverUsed": "aún no se ha usado para iniciar sesión",
  "security.justNow": "ahora mismo",
  "security.optionsFor": "Opciones de {name}",
  "security.rename": "Cambiar nombre",
  "security.renameTitle": "Cambiar nombre de la llave de acceso",
  "security.passkeyName": "Nombre",
  "security.renameHint":
    "Solo tú lo ves. Si lo dejas en blanco, se mostrará «{name}».",
  "security.remove": "Quitar",
  "security.removeTitle": "¿Quitar «{name}»?",
  "security.removeSynced":
    "Ya no podrás iniciar sesión con ella en ninguno de tus dispositivos. Tu contraseña y tus otras llaves de acceso seguirán funcionando.",
  "security.removeDevice":
    "Ya no podrás iniciar sesión con ella. Tu contraseña y tus otras llaves de acceso seguirán funcionando.",
  "security.removeManager":
    "Si todavía aparece en tu gestor de contraseñas, elimínala también allí.",
  "security.password": "Contraseña",
  "security.passwordChangedAt": "Cambiada: {when}",
  "security.noPassword": "Sin configurar",
  "security.change": "Cambiar",
  "security.changePasswordHint":
    "Tu gestor de contraseñas puede sugerirte una contraseña segura.",
  "security.passwordRule": "Al menos 10 caracteres.",
  "security.passwordShort":
    "{count, plural, one {Falta # carácter} many {Faltan # caracteres} other {Faltan # caracteres}}.",
  "security.showPassword": "Mostrar contraseña",
  "security.hidePassword": "Ocultar contraseña",
  "security.signOutOthersToo": "Cerrar sesión en mis otros dispositivos",
  "security.signOutOthersTooHint":
    "Esto también pone en pausa los canales de recordatorios y revoca los enlaces de calendario.",
  "security.passwordChangedOnly": "Contraseña cambiada",
  "security.devices": "Dónde tienes sesión iniciada",
  "security.devicesHint":
    "Cierra sesión en cualquier dispositivo que no reconozcas o ya no uses. Tu contraseña y tus llaves de acceso no cambian.",
  "security.thisDevice": "Este dispositivo",
  "security.activeNow": "Activo ahora",
  "security.active": "Última actividad: {when}",
  "security.signedInOn": "sesión iniciada el {date}",
  "security.method.password": "con contraseña",
  "security.method.passkey": "con una llave de acceso",
  "security.method.passkeyNamed": "con {name}",
  "security.signOut": "Cerrar sesión",
  "security.signedOut": "Sesión cerrada en {device}",
  "security.signOutOthers": "Cerrar sesión en los demás dispositivos",
  "security.signOutOthersShort": "Cerrar otras sesiones",
  "security.signOutOthersTitle":
    "¿Cerrar sesión en todos los demás dispositivos?",
  "security.signOutOthersHint":
    "Se cerrarán {count} sesiones. La sesión en este dispositivo seguirá abierta. Se pondrán en pausa los canales de recordatorios y se revocarán los enlaces de calendario.",
  "security.signedOutOthers": "Sesiones cerradas en tus otros dispositivos",
  "security.onlyThisDevice": "Solo tienes sesión iniciada en este dispositivo.",
  "security.placesApprox":
    "Las ubicaciones son aproximadas y se estiman a partir de la dirección IP.",
  "security.unknownDevice": "Dispositivo desconocido",
  "security.app": "App de Dues",
  "security.recovery": "¿Perdiste el acceso?",
  "security.recoveryHint":
    "Ejecuta dues-cli reset-password en el servidor. Establece una contraseña nueva, cierra todas las sesiones, elimina de Dues todas las llaves de acceso de la cuenta e invalida tus tokens de automatización y enlaces pendientes.",
  "security.nudge":
    "Añade una llave de acceso para iniciar sesión con Face ID o Touch ID",
  "security.nudgeAction": "Añadir llave de acceso",
  "setup.title": "Configura Dues",
  "setup.subtitle":
    "Crea la cuenta del propietario. El registro público sigue cerrado.",
  "setup.token": "Token de configuración",
  "setup.tokenWhere": "¿Dónde está?",
  "setup.tokenTipTitle": "Muéstralo en tu servidor",
  "setup.tokenTipLead":
    "La primera vez que se inició, Dues guardó un token de un solo uso en su carpeta de datos.",
  "setup.tokenLogHint":
    "Si configuraste otro DUES_DATA_DIR, el token está en esa carpeta. El registro del servidor muestra su ruta.",
  "setup.copyCommand": "Copiar comando",
  "setup.name": "Tu nombre",
  "setup.passwordHint": "Al menos 10 caracteres",
  "setup.timeZoneHint":
    "Se detectó a partir de este navegador. Determina cuándo empieza «hoy» para las renovaciones de todo el espacio de trabajo.",
  "setup.optional": "Opcional",
  "setup.workspace": "Espacio de trabajo",
  "setup.workspaceShared":
    "Compartido con todas las personas que forman parte de él",
  "setup.change": "Cambiar",
  "setup.doneEditing": "Listo",
  "setup.currency": "Moneda",
  "setup.create": "Crear cuenta",
  "setup.done": "Todo listo. Inicia sesión con tu cuenta nueva.",
  "command.placeholder": "Escribe un comando o busca…",
  "command.empty": "Sin resultados.",
  "command.navigation": "Ir a",
  "command.actions": "Acciones",
  "command.services": "Servicios",
  "command.recent": "Recientes",
  "command.preview": "Vista previa",
  "command.emptyHint": "Prueba con otra palabra, un importe o una fecha.",
  "command.searching": "Buscando pagos…",
  "command.searchFailed":
    "No se pudieron buscar los pagos. Vuelve a intentarlo en un momento.",
  "command.allPayments":
    "{count, plural, one {Mostrar el pago que coincide} many {Mostrar los # pagos que coinciden} other {Mostrar los # pagos que coinciden}}",
  "command.findWorkspace": "Buscar un espacio de trabajo…",
  "command.findTheme": "Buscar un tema…",
  "command.currentWorkspace": "Estás en este espacio de trabajo.",
  "command.recordSpending": "Registrar un gasto",
  "command.requestPayback": "Solicitar un reembolso",
  "command.switchWorkspace": "Cambiar de espacio de trabajo",
  "command.changeTheme": "Cambiar tema",
  "command.showPayments": "Mostrar pagos",
  "command.perMonth": "Al mes",
  "command.nextRenewal": "Próxima renovación",
  "command.hint.move": "Moverse",
  "command.hint.open": "Abrir",
  "command.hint.run": "Ejecutar",
  "command.hint.choose": "Elegir",
  "command.hint.back": "Atrás",
  "command.about.overview":
    "Los gastos de este mes, las próximas renovaciones y lo que te deben.",
  "command.about.spending":
    "Movimientos de tarjetas y cuentas por categoría, con presupuestos e importación de extractos.",
  "command.about.subscriptions":
    "Cada servicio que pagas, con su plan, precio y próxima renovación.",
  "command.about.payments":
    "El registro completo de pagos, con búsqueda y filtros.",
  "command.about.money":
    "Los reembolsos que te deben y las tarjetas y cuentas con las que pagas.",
  "command.about.methods":
    "Las tarjetas y cuentas con las que pagas y lo que pasó por cada una.",
  "command.about.settings":
    "Región y moneda, notificaciones, personas, apariencia y datos.",
  "command.about.search": "Abre Pagos con la búsqueda «{q}».",
  "command.do.addPayment":
    "Registra el pago de una suscripción, una compra única, una recarga o una devolución.",
  "command.do.recordSpending":
    "Añade un movimiento de tarjeta, efectivo o cuenta que no esté en ningún extracto importado.",
  "command.do.importStatement":
    "Lee un archivo de extracto bancario y añade sus movimientos a Gastos.",
  "command.do.addService":
    "Añade un servicio que pagas, con su icono, categoría y periodo de gracia.",
  "command.do.requestPayback":
    "Abre Reembolsos, donde los cargos aún sin solicitar esperan agrupados por pagador.",
  "command.do.switchWorkspace": "Abre otro espacio de trabajo en esta pestaña.",
  "command.do.changeTheme": "Claro, oscuro o el que use tu sistema.",
  "command.do.toggleSidebar": "Muestra u oculta la barra lateral.",
  "command.do.theme": "Dues usa este tema sea cual sea el ajuste del sistema.",
  "command.do.systemTheme":
    "Dues sigue el ajuste claro u oscuro de tu sistema.",
  "common.today": "Hoy",
  "common.none": "—",
  "common.unknown": "Desconocido",
  "common.loading": "Cargando…",
  "common.error": "Algo salió mal",
  "common.retry": "Volver a intentar",
  "common.optional": "opcional",
  "common.days": "{count, plural, one {# día} many {# días} other {# días}}",
  "action.languageUnavailable":
    "No se pudo cargar ese idioma. Recarga la página para volver a intentarlo.",
  "action.reloadPage": "Recargar página",

  "request.send": "Enviar",
  "request.more": "Más acciones",
  "request.sendTitle": "Enviar solicitud {number}",
  "request.sendHint": "{name} · faltan {amount}",
  "request.sendSettled": "{name} · reembolsada por completo",
  "request.language": "Idioma",
  "request.languageHint": "Para el mensaje y el PDF. Se recuerda para {name}.",
  "request.languageViewer": "Para el mensaje y el PDF.",
  "request.link": "Enlace",
  "request.linkHint":
    "Se abre sin iniciar sesión. Funciona mientras la solicitud esté abierta y 90 días después del reembolso.",
  "request.linkLive": "Funciona mientras la solicitud esté abierta",
  "request.linkUntil": "Funciona hasta el {date}",
  "request.createLink": "Crear enlace",
  "request.copyLink": "Copiar enlace",
  "request.linkCopied": "Enlace copiado",
  "request.revokeLink": "Revocar enlace",
  "request.linkRevoked": "Enlace revocado",
  "request.linkEditorsOnly":
    "Solo quien puede editar este espacio de trabajo puede crear enlaces.",
  "request.oldLinks":
    "{count, plural, one {# enlace anterior sigue funcionando y no se puede volver a copiar.} many {# enlaces anteriores siguen funcionando y no se pueden volver a copiar.} other {# enlaces anteriores siguen funcionando y no se pueden volver a copiar.}}",
  "request.revokeOld": "Revocar",
  "request.message": "Mensaje",
  "request.includeLink": "Con el enlace",
  "request.linkAdded": "El enlace se añade al copiar.",
  "request.shareNeedsLink": "Crea el enlace arriba para compartir el mensaje.",
  "request.copyMessage": "Copiar mensaje",
  "request.shareMessage": "Compartir",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "Descargar PDF",
  "request.sharePdf": "Compartir PDF",
  "request.stillToPay": "Pendiente de pago",
  "request.notOpened": "Nadie ha abierto el enlace aún",
  "request.opened":
    "{count, plural, one {Abierto una vez} many {Abierto # veces} other {Abierto # veces}}",
  "request.lastOpened": "la última {when}",
  "request.downloads":
    "{count, plural, one {# descarga del PDF} many {# descargas del PDF} other {# descargas del PDF}}",
  "request.linkOff": "Enlace revocado · {summary}",
  "request.activityTitle": "Actividad del enlace",
  "request.activityHint":
    "Aperturas y descargas del PDF por personas ajenas a este espacio de trabajo. Las direcciones se guardan 30 días; después solo quedan la ciudad y el país.",
  "request.noActivity": "Nadie ha abierto el enlace aún.",
  "request.noLinkYet": "Esta solicitud aún no tiene enlace.",
  "request.eventView": "Abrió la solicitud",
  "request.eventPdf": "Descargó el PDF",
  "request.inApp": "en {app}",
  "request.linkNumber": "enlace {number}",
  "request.delete": "Eliminar solicitud",
  "money.partyLanguage": "Idioma de las solicitudes",
  "money.partyLanguageAuto": "El de la aplicación",
  "money.paymentDetails": "Cómo reembolsar",
  "money.paymentDetailsHint": "Aparece en las solicitudes y en sus PDF.",
  "money.paymentDetailsPlaceholder": "IBAN, Bizum o un número de teléfono",
  "request.linkEnded": "Enlace caducado · {summary}",
  "request.openedAt": "Abierto por última vez {when}",
  "form.price": "Precio",
  "form.chargedToCard": "Cargado a {card}",
  "form.chargedRequired": "Indica el importe cargado",
  "form.chargedLooking": "Buscando el tipo de cambio del día…",
  "form.chargedEstimate":
    "Al tipo de cambio del {source} ({date}). Si el banco cargó otro importe, escríbelo.",
  "form.chargedNoRate":
    "No hay tipo de cambio para este día. Escribe el importe del banco.",
  "form.chargedRate": "Tipo de cambio: 1 {from} = {rate} {to}",
  "fx.source.ecb": "BCE",
  "fx.source.cbr": "Banco de Rusia",
  "money.cardCurrency": "Moneda de cargo",
  "money.cardCurrencyHint":
    "La moneda en la que el banco carga esta tarjeta. Un precio en otra moneda se guarda aparte.",
  "money.cardCurrencyLinked":
    "La tarjeta está vinculada a la cuenta «{name}» y carga en su moneda.",
  "money.currencyPick": "Elige una moneda",
  "money.currencyUnset": "sin moneda",
  "money.multiCurrency": "Varias monedas",
  "money.charges":
    "{count, plural, one {# cargo} many {# cargos} other {# cargos}}",
  "money.offCurrency":
    "{count, plural, one {# pago no está} many {# pagos no están} other {# pagos no están}} en {currency}, indica lo que cargó el banco",
  "payments.offCard":
    "Registrado en {currency}, pero la tarjeta carga en {card}. Indica lo que cargó el banco.",
  "spending.paidFrom": "Tarjeta o cuenta",
  "spending.cards": "Tarjetas",
  "spending.accounts": "Cuentas",
  "spending.chargedFrom": "Importe cargado",
  "spending.creditedTo": "Importe abonado",
  "payments.offCardNote":
    "Registrado en {currency}, pero la tarjeta carga en {card}.",
  "payments.enterCharge": "Indicar el cargo",
  "money.otherCurrencies":
    "También hay registros en monedas distintas de {currency}",
  "matchReview.settles":
    "Al guardarlo, el pago tomará el cargo del banco, {charged}, en lugar de {recorded}.",
  "settings.section.about": "Acerca de",
  "settings.section.aboutHint": "Versión, licencia y código fuente.",
  "about.version": "Versión",
  "about.license": "Licencia",
  "about.licenseHint":
    "Software libre: puedes ejecutarlo, estudiarlo, modificarlo y compartirlo.",
  "about.source": "Código fuente",
  "about.sourceHint":
    "El código de la versión que se ejecuta en este servidor.",
  "about.notices": "Software de terceros",
  "about.noticesHint":
    "Licencias de las bibliotecas, fuentes tipográficas y datos que incluye Dues.",
  "about.noticesLink": "Ver licencias",
  "about.geonames":
    "Los nombres de ciudades de la búsqueda de zonas horarias proceden de GeoNames (CC BY 4.0).",
  "about.icons":
    "Los logotipos de los servicios proceden de Simple Icons y son marcas de sus propietarios.",
  "update.title": "Actualizaciones",
  "update.upToDate": "Al día",
  "update.checked": "Comprobado {when}",
  "update.notChecked": "Aún sin comprobar",
  "update.check": "Comprobar ahora",
  "update.unreachable":
    "No se pudo contactar con el servidor de versiones. La próxima comprobación se hará sola.",
  "update.invalid":
    "El archivo de la versión no superó la comprobación de firma y se ignoró.",
  "update.checksOff":
    "La búsqueda de actualizaciones está desactivada en este servidor (DUES_UPDATE_CHECK=0).",
  "update.released": "Publicada el {date}",
  "update.security": "Seguridad",
  "update.major": "Versión mayor",
  "update.securityHint":
    "Esta versión corrige un problema de seguridad. Actualiza pronto.",
  "update.notesAll": "Ver todas las notas",
  "update.notesLink": "Notas de la versión",
  "update.action": "Actualizar a {version}",
  "update.blockedPath":
    "Solo se puede actualizar a {version} desde {min} o posterior. Instala primero {min} a mano y luego actualiza desde aquí.",
  "update.blockedNode":
    "{version} necesita Node.js {node} o posterior. Instálalo en el servidor y luego actualiza desde aquí.",
  "update.manualDocker":
    "Para actualizar, ejecuta esto en la carpeta con compose.yaml.",
  "update.manualSystemd":
    "Descarga la nueva versión, descomprímela y ejecuta su deploy/install.sh como root.",
  "update.manualOther":
    "Este servidor se instaló a mano, así que se actualiza de la misma forma.",
  "update.manualGuide": "Cómo actualizar",
  "update.copyCommand": "Copiar comando",
  "update.underway": "Actualizando a {version}",
  "update.showProgress": "Ver progreso",
  "update.problemRolledBack":
    "La actualización a {version} no superó su comprobación y se restauró la versión anterior.",
  "update.problemFailed":
    "La actualización a {version} no terminó y necesita atención.",
  "update.problemRefused":
    "La actualización a {version} no empezó. No ha cambiado nada en el servidor.",
  "update.problemTidy":
    "{version} está instalada, pero el actualizador no pudo terminar de ordenar.",
  "update.details": "Detalles",
  "update.signal": "{version} está disponible",
  "update.signalSecurity": "Actualización de seguridad {version} disponible",
  "update.confirmTitle": "¿Actualizar a {version}?",
  "update.confirmBody":
    "Dues hace una copia de seguridad de los datos, instala la nueva versión y se reinicia. El servidor no estará disponible durante un minuto aproximadamente, y todos los que lo usan perderán la conexión un momento.",
  "update.confirmSafety":
    "Si la nueva versión no supera su comprobación, la versión anterior y los datos vuelven solos.",
  "update.confirmMajor":
    "Es una nueva versión mayor. He leído lo que cambia en sus notas.",
  "update.start": "Actualizar ahora",
  "update.progressTitle": "Actualización a {version}",
  "update.step.download": "Descargar la nueva versión",
  "update.step.stop": "Detener el servidor",
  "update.step.backup": "Copiar los datos",
  "update.step.migrate": "Actualizar las bases de datos",
  "update.step.start": "Iniciar la nueva versión",
  "update.step.health": "Comprobar que funciona",
  "update.status.waiting": "Esperando al actualizador…",
  "update.status.waitingHint": "Suele empezar en unos segundos.",
  "update.status.stalled": "El actualizador no ha recogido la solicitud.",
  "update.status.stalledDocker":
    "Comprueba que el contenedor del actualizador está en marcha: docker compose ps",
  "update.status.stalledSystemd":
    "Revisa el actualizador en el servidor: systemctl status dues-update.path",
  "update.status.stalledOther":
    "Comprueba que el actualizador está en marcha en el servidor.",
  "update.status.running": "Esto tarda un minuto aproximadamente.",
  "update.status.runningHint":
    "Puedes cerrar esta ventana. La actualización sigue sin ella.",
  "update.status.rollback": "Restaurando la versión anterior…",
  "update.status.rollbackHint":
    "Los datos vuelven de la copia hecha antes de la actualización.",
  "update.status.away": "Reiniciando…",
  "update.status.awayHint": "Esta página se vuelve a conectar sola.",
  "update.status.slow": "Esto está tardando más de lo habitual.",
  "update.status.slowHint":
    "El registro del servidor muestra qué está haciendo el actualizador.",
  "update.status.done": "Actualizado a {version}.",
  "update.status.doneHint": "Recargando la página…",
  "update.status.rolledBack": "La nueva versión no superó su comprobación.",
  "update.status.rolledBackHint": "La versión anterior y los datos han vuelto.",
  "update.status.failed": "La actualización necesita atención.",
  "update.status.failedHint": "El servidor no volvió a funcionar por sí solo.",
  "update.status.refused": "La actualización no empezó.",
  "update.status.refusedHint": "No ha cambiado nada en el servidor.",
  "update.backup": "Copia de seguridad: {path}",
  "update.copyBackup": "Copiar la ruta de la copia",
  "update.newsTitle": "Actualizado a {version}",
  "update.serverUpdating": "El servidor se está actualizando. Reconectando…",
  "error.adminOnly": "Solo un administrador del servidor puede hacerlo.",
  "error.updateGone":
    "Esta versión ya no está disponible. Vuelve a buscar actualizaciones.",
  "error.updateBusy": "Ya hay una actualización en curso.",
  "error.updaterDown": "El actualizador no está en marcha en este servidor.",
  "error.updateBlocked": "Esta versión no se puede instalar desde aquí.",
}

export default messages
