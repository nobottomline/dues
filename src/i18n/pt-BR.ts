import type { Messages } from "./en"

const messages: Messages = {
  "app.name": "Dues",
  "app.tagline": "Um registro para cada assinatura que você paga.",
  "nav.more": "Mais",
  "nav.primary": "Navegação principal",
  "nav.settingsSections": "Seções de configurações",
  "nav.skipToContent": "Pular para o conteúdo",
  "nav.toggleSidebar": "Alternar barra lateral",
  "nav.sidebar": "Barra lateral",
  "nav.sidebarDescription": "Exibe a barra lateral móvel.",
  "app.owner": "Proprietário",
  "nav.overview": "Visão geral",
  "nav.spending": "Gastos",
  "spending.subtitle":
    "Tudo o que você gasta, com assinaturas e transferências separadas.",
  "spending.prevMonth": "Mês anterior",
  "spending.nextMonth": "Próximo mês",
  "spending.prevYear": "Ano anterior",
  "spending.nextYear": "Próximo ano",
  "spending.import": "Importar extrato",
  "spending.importHint":
    "CSV, XLSX ou PDF do app do seu banco. Reimportar adiciona apenas linhas novas.",
  "spending.emptyTitle": "Traga seus extratos bancários",
  "spending.emptyBody":
    "Importe exportações do T-Bank ou do Alfa-Bank. Transferências entre suas contas são reconhecidas e cobranças de assinaturas são conciliadas com suas assinaturas.",
  "spending.everyday": "Dia a dia",
  "spending.subscriptions": "Assinaturas",
  "spending.income": "Receitas",
  "spending.transfers": "Entre contas próprias",
  "spending.transfersHint": "Não é gasto",
  "spending.needsReview":
    "{count, plural, one {# operação precisa} many {# operações precisam} other {# operações precisam}} de categoria",
  "spending.byMonth": "Por mês",
  "spending.categories": "Categorias",
  "spending.noSpending": "Nenhum gasto do dia a dia neste mês.",
  "spending.operations": "Operações",
  "spending.search": "Buscar operações",
  "spending.repeatDays": "Intervalo entre lembretes em dias",
  "spending.repeatOff": "Deixe em branco para desativar os lembretes.",
  "spending.noOperations": "Nada aqui.",
  "spending.filter.all": "Todas",
  "spending.filter.spend": "Gastos",
  "spending.filter.subscription": "Assinaturas",
  "spending.filter.transfer": "Transferências",
  "spending.filter.income": "Receitas",
  "spending.filter.unsorted": "Sem categoria",
  "spending.uncategorized": "Sem categoria",
  "spending.pending": "pendente",
  "spending.void": "recusada",
  "spending.whatIsIt": "O que é isso?",
  "spending.who": "Quem",
  "spending.nobody": "Ninguém",
  "spending.remember": "Lembrar para similares",
  "spending.rememberHint":
    "Toda operação com “{name}”, agora e em importações futuras",
  "spending.chooseFile": "Arraste um extrato para cá ou escolha um arquivo",
  "spending.formats":
    "T-Bank, Alfa-Bank, Sber (PDF), VTB e CSV ou XLSX de outros bancos",
  "spending.alreadyImported": "Este arquivo já foi importado para esta conta.",
  "spending.rows":
    "{rows, plural, one {# linha} many {# linhas} other {# linhas}}",
  "spending.rowsNew": "Novas: {n}",
  "spending.rowsHand":
    "{n, plural, one {# linha adicionada à mão se junta a outra} many {# linhas adicionadas à mão se juntam a outras} other {# linhas adicionadas à mão se juntam a outras}}",
  "spending.rowsKnown": "{n} já no Dues",
  "spending.importedMerged": "{n} unidas a linhas adicionadas à mão",
  "spending.newAccount": "Nova conta: {name}",
  "spending.importNow": "Importar",
  "spending.imported":
    "{rows, plural, one {# nova operação} many {# novas operações} other {# novas operações}} · {transfers, plural, one {# transferência pareada} many {# transferências pareadas} other {# transferências pareadas}} · {payments, plural, one {# cobrança de assinatura conciliada} many {# cobranças de assinatura conciliadas} other {# cobranças de assinatura conciliadas}}",
  "budget.title": "Orçamentos",
  "budget.idle": "Fora de vigor neste mês:",
  "budget.add": "Adicionar orçamento",
  "budget.new": "Novo orçamento",
  "budget.hint":
    "Dinheiro reservado todo mês para um tipo de gasto, por exemplo dos seus pais.",
  "budget.setUp":
    "Definir um orçamento mensal (por exemplo, dinheiro dos seus pais)",
  "budget.noneThisMonth": "Nenhum orçamento neste mês. Adicionar",
  "budget.name": "Nome",
  "budget.funder": "Dado por",
  "budget.counts": "O que conta",
  "budget.scope.everyday": "Gastos do dia a dia",
  "budget.scope.subscriptions": "Assinaturas",
  "budget.scope.all": "Todos os gastos",
  "budget.scope.manual": "Só o que eu atribuir",
  "budget.scopeHint.everyday":
    "Gastos no cartão e em dinheiro que não são assinaturas.",
  "budget.scopeHint.subscriptions":
    "Pagamentos de assinaturas e operações marcadas como assinatura.",
  "budget.scopeHint.all": "Gastos do dia a dia e assinaturas juntos.",
  "budget.scopeHint.manual":
    "Só os pagamentos e operações em que você o escolher.",
  "budget.ruleInCurrencies": "{rule}, em {currencies}",
  "budget.ruleLocked":
    "Este orçamento já contou meses anteriores, então o que ele conta não muda. Para contar de outro jeito, encerre-o e adicione um novo.",
  "budget.chargeCurrency": "Moeda da cobrança",
  "budget.anyCurrency": "Qualquer moeda",
  "budget.onlyIn": "Só em {currency}",
  "budget.amountFrom": "Valor",
  "budget.from": "Começa em",
  "budget.to": "Termina em",
  "budget.toOpen": "Até o próximo começar",
  "budget.endOutside":
    "O fim fica entre o início e o dia anterior ao começo do mês seguinte.",
  "budget.fromHint":
    "O mês anterior vai até o dia anterior a este, e os seguintes também começam nele. Deixe o fim em aberto para cada mês ir até o começo do seguinte.",
  "budget.history": "Valores",
  "budget.since": "Desde {date}",
  "budget.paused": "Encerrado",
  "budget.stopFrom": "Encerrar a partir de {date}",
  "budget.stopped": "Orçamento encerrado",
  "budget.deleted": "Orçamento excluído",
  "budget.left": "Resta",
  "budget.over": "Excedido em",
  "budget.received": "Recebido de {party}",
  "budget.leftOutCount": "Fora dos orçamentos · {count}",
  "budget.paidBackCount":
    "{count, plural, one {# reembolsado à parte} many {# reembolsados à parte} other {# reembolsados à parte}}",
  "budget.missingRates":
    "{count, plural, one {# cobrança ainda não tem} many {# cobranças ainda não têm} other {# cobranças ainda não têm}} taxa de câmbio",
  "budget.outside":
    "{count, plural, one {# cobrança não entra} many {# cobranças não entram} other {# cobranças não entram}} em nenhum orçamento",
  "budget.maybeRenewal": "Parece uma renovação de {service}",
  "budget.untitled": "Sem título",
  "budget.field": "Orçamento",
  "budget.auto": "Automático",
  "budget.autoTo": "Automático · {budget}",
  "budget.autoOutside": "Automático · sem orçamento",
  "budget.leftOut": "Deixar fora dos orçamentos",
  "budget.inactive": "{budget} (inativo nesse dia)",
  "budget.paidBackHint":
    "Alguém reembolsa, então nenhum orçamento paga por isso.",
  "budget.viaPayment":
    "Este lançamento está vinculado a um pagamento: o orçamento fica salvo no pagamento.",
  "purpose.spend": "Gasto",
  "purpose.subscription": "Assinatura",
  "purpose.transfer": "Entre contas próprias",
  "purpose.income": "Receita",
  "purpose.reimbursement": "Reembolso recebido",
  "purpose.receivable": "Emprestado / pago por alguém",
  "purpose.refund": "Estorno ou parte de alguém",
  "purpose.fee": "Tarifa bancária",
  "purpose.adjustment": "Ajuste",
  "purpose.hint.spend": "Conta como gasto do dia a dia na categoria escolhida.",
  "purpose.hint.subscription":
    "Conta com as assinaturas, não como gasto do dia a dia.",
  "purpose.hint.transfer":
    "Dinheiro movido entre suas próprias contas. Nunca contado.",
  "purpose.hint.income": "Dinheiro que você recebeu.",
  "purpose.hint.reimbursement": "Alguém reembolsou você. Não é receita.",
  "purpose.hint.receivable":
    "Você pagou por alguém que deve devolver. Não é seu gasto.",
  "purpose.hint.refund":
    "Uma loja devolveu o dinheiro ou um amigo enviou a parte dele: isso reduz aquele gasto em vez de contar como receita.",
  "purpose.hint.fee": "Tarifas bancárias contam como gasto do dia a dia.",
  "purpose.hint.adjustment": "Uma correção. Nunca contada.",
  "category.food": "Alimentação",
  "category.groceries": "Mercado",
  "category.restaurants": "Cafés e restaurantes",
  "category.fast_food": "Fast food",
  "category.car": "Carro",
  "category.electronics": "Eletrônicos",
  "category.home": "Casa",
  "category.utilities": "Contas da casa",
  "category.beauty": "Beleza",
  "category.travel": "Viagens",
  "category.delivery": "Delivery",
  "category.transport": "Transporte",
  "category.public_transport": "Transporte público",
  "category.taxi": "Táxi",
  "category.scooters": "Patinetes e bikes",
  "category.shopping": "Compras",
  "category.marketplaces": "Marketplaces",
  "category.clothes": "Roupas e calçados",
  "category.digital": "Digital",
  "category.digital_goods": "Apps e bens digitais",
  "category.hosting": "Hospedagem e servidores",
  "category.connectivity": "Telefone e internet",
  "category.health": "Saúde",
  "category.fun": "Lazer",
  "category.education": "Educação",
  "category.services": "Serviços",
  "category.people": "Enviado a pessoas",
  "category.cash": "Dinheiro",
  "category.fees": "Tarifas bancárias",
  "category.other": "Outros",
  "category.allowance": "Mesada",
  "category.salary": "Salário",
  "category.cashback": "Cashback",
  "category.interest": "Juros",
  "category.gifts": "Presentes",
  "category.other_income": "Outras receitas",
  "spending.recurring": "Parecem assinaturas",
  "spending.recurringHint":
    "Cobranças digitais regulares que você ainda não acompanha como assinaturas.",
  "spending.recurringMeta":
    "{count, plural, one {# cobrança} many {# cobranças} other {# cobranças}} em {months, plural, one {# mês} many {# meses} other {# meses}} · última {date}",
  "spending.missingRates":
    "{count, plural, one {# operação fica de fora} many {# operações ficam de fora} other {# operações ficam de fora}} porque as taxas de câmbio diárias necessárias não estão disponíveis.",
  "spending.range.month": "Mês",
  "spending.range.year": "Ano",
  "spending.range.all": "Todo o período",
  "spending.add": "Adicionar",
  "spending.showMore": "Mostrar mais {count}",
  "spending.sharedBill": "a parte dele em uma conta",
  "spending.paysBack": "{name} reembolsa",
  "spending.reimburseBy": "Quem reembolsa",
  "spending.nobodyPays": "Ninguém, é minha",
  "spending.reimburseHint":
    "Por exemplo, pais que prometeram cobrir. Aparece em Dinheiro → solicitações e não sai da mesada.",
  "spending.incomeSources": "De onde vem o dinheiro",
  "spending.expense": "Despesa",
  "spending.incomeOne": "Receita",
  "spending.whatFor": "Para quê",
  "spending.whatForHint": "Café com amigos, dinheiro na feira…",
  "spending.account": "Conta",
  "spending.cash": "Dinheiro",
  "spending.newCash": "Nova: Dinheiro",
  "spending.sourceGone": "Não está mais disponível",
  "category.from_people": "De pessoas",
  "nav.collapse": "Recolher barra lateral",
  "spending.totalSpent": "Total gasto",
  "spending.net": "Sobrou",
  "spending.netHint": "Receitas menos tudo o que foi gasto",
  "spending.transfersNote": "Movido entre suas próprias contas (não é gasto):",
  "spending.select": "Selecionar",
  "spending.selectDone": "Concluir",
  "spending.selectAllShown": "Selecionar todos os exibidos ({count})",
  "spending.selectUnsorted": "Selecionar os sem categoria",
  "spending.selectedCount": "Selecionados: {count}",
  "spending.classifySelected": "Definir categoria",
  "spending.bulkDone": "Atualizados {updated}, ignorados {skipped}",
  "settings.section.statements": "Extratos",
  "settings.section.statementsHint":
    "Seus nomes, contas bancárias e arquivos importados.",
  "statements.names": "Seu nome nos extratos",
  "statements.namesHint":
    "Exatamente como os bancos escrevem, por exemplo “Ivan Petrovich S” ou “Ivan S.”. Dinheiro de e para esses nomes é uma transferência entre suas próprias contas.",
  "statements.addName": "Adicionar",
  "statements.namePlaceholder": "Nome como no extrato",
  "statements.accounts": "Contas bancárias",
  "statements.accountsHint": "Criadas pelas importações. Renomeie como quiser.",
  "statements.lines":
    "{count, plural, one {# linha} many {# linhas} other {# linhas}}",
  "statements.noAccounts":
    "Nenhuma conta ainda. Importe um extrato na página Gastos.",
  "statements.imports": "Arquivos importados",
  "statements.importsHint":
    "Desfazer remove as linhas que um arquivo adicionou.",
  "statements.undo": "Desfazer",
  "statements.undone":
    "{count, plural, one {# linha removida} many {# linhas removidas} other {# linhas removidas}}",
  "statements.noImports": "Nada importado ainda.",
  "statements.archived": "Arquivadas",
  "statements.optionsFor": "Opções de {name}",
  "statements.accountName": "Nome da conta",
  "statements.rename": "Renomear",
  "statements.archive": "Arquivar",
  "statements.unarchive": "Restaurar",
  "statements.brokenRules": "Regras que não classificam nada",
  "statements.brokenRulesHint":
    "Os padrões delas podem travar o servidor numa linha longa, por isso elas não são mais aplicadas. Exclua cada uma e crie regras mais simples no lugar.",
  "statements.ruleDeleted": "Regra excluída",
  "statements.brokenRulesHintViewer":
    "Os padrões delas podem travar o servidor numa linha longa, por isso elas não são mais aplicadas. Quem pode editar este espaço de trabalho pode excluí-las e criar regras mais simples.",
  "statements.ruleField.text": "Olha a descrição e a contraparte",
  "statements.ruleField.description": "Olha a descrição",
  "statements.ruleField.counterparty": "Olha a contraparte",
  "statements.ruleDirection.in": "Só entradas",
  "statements.ruleDirection.out": "Só saídas",
  "statements.deleteRuleTitle": "Excluir esta regra?",
  "statements.deleteRuleHint":
    "Ela não classifica nada agora, então nenhuma linha do extrato muda. Uma regra excluída não pode ser restaurada.",
  "spending.shareFor": "a parte dele em {name}, {date}",
  "spending.yourPart": "{back} de volta · sua parte {part}",
  "automation.step1":
    "Atalhos → novo atalho → Detalhes → Mostrar na Folha de Compartilhamento, aceitando Arquivos.",
  "automation.step2": "Adicione “Obter Conteúdo de URL”.",
  "automation.step4":
    "Método POST, cabeçalho Authorization: Bearer <token>, corpo da requisição File = Entrada do Atalho.",
  "automation.step5":
    "No app do banco, exporte um extrato, toque em Compartilhar e escolha o atalho.",
  "spending.payee": "Nome",
  "review.title": "{month} em resumo",
  "review.compare": "Comparado ao mês anterior",
  "review.noCompare": "Ainda não há mês anterior.",
  "review.vsLast": "contra {amount} no mês passado",
  "review.biggest": "Maior",
  "review.ahead": "Por vir",
  "review.renewals":
    "{count, plural, one {# renovação} many {# renovações} other {# renovações}} em duas semanas, cerca de {amount}",
  "review.noRenewals": "Nenhuma renovação nas próximas duas semanas.",
  "review.owed": "A receber de {name}",
  "review.renewalsCount":
    "{count, plural, one {# renovação} many {# renovações} other {# renovações}} em duas semanas",
  "share.expires": "até {date}",
  "share.revoke": "Revogar",
  "settings.section.workspace": "Espaço de trabalho e pessoas",
  "settings.section.workspaceHint":
    "Quem pode abrir este espaço de trabalho e o que pode fazer.",
  "settings.section.server": "Servidor",
  "settings.section.serverHint":
    "Atualizações e todos com conta neste servidor.",
  "account.name": "Nome",
  "account.nameHint": "Como as outras pessoas neste servidor veem você.",
  "account.username": "Nome de usuário",
  "account.usernameHint":
    "O que você digita para entrar: 3 a 30 letras minúsculas, dígitos, pontos, hífens ou sublinhados.",
  "auth.username": "Nome de usuário",
  "auth.usernamePlaceholder": "Digite seu nome de usuário",
  "auth.passwordPlaceholder": "Digite sua senha",
  "auth.usernameHint":
    "3 a 30 letras minúsculas, dígitos, pontos, hífens ou sublinhados.",
  "invite.gone": "Este link não funciona mais",
  "invite.goneHint": "Ele expirou, já foi usado ou foi revogado. Peça um novo.",
  "invite.home": "Ir para o Dues",
  "invite.joinTitle": "Entrar em {workspace}",
  "invite.joinHint": "{name} convida você como {role}.",
  "invite.accountTitle": "Crie sua conta",
  "invite.accountHint":
    "{name} convida você para o servidor Dues dele. Você ganha um espaço de trabalho privado.",
  "invite.join": "Entrar",
  "invite.joined": "Você entrou em {workspace}",
  "invite.signInToJoin": "Entre para participar",
  "invite.signedInAs": "Conectado como {name}",
  "invite.signOutHint":
    "Este link cria uma nova conta. Saia primeiro para usá-lo.",
  "invite.create": "Criar conta",
  "invite.resetTitle": "Definir uma nova senha",
  "invite.resetHint":
    "Para a conta @{username}. Outros dispositivos serão desconectados, todas as chaves de acesso da conta serão removidas do Dues, e os tokens de automação e links pendentes criados por ela deixarão de funcionar.",
  "invite.again": "Repita a senha",
  "invite.mismatch": "As senhas são diferentes",
  "invite.setPassword": "Definir senha",
  "invite.passwordSet": "Senha definida. Entre como @{username}.",
  "people.link": "Link",
  "people.copy": "Copiar",
  "people.copiedShort": "Copiado",
  "people.linkHint":
    "Funciona uma vez, por {days, plural, one {# dia} many {# dias} other {# dias}}. Envie diretamente para a pessoa.",
  "people.revoked": "Link revogado",
  "people.you": "você",
  "people.kind.join": "Convite para entrar",
  "people.kind.account": "Nova conta",
  "people.kind.reset": "Redefinição de senha",
  "workspace.title": "Espaços de trabalho",
  "workspace.switch": "Espaço de trabalho {name}, trocar",
  "workspace.settings": "Configurações do espaço de trabalho",
  "workspace.create": "Novo espaço de trabalho",
  "workspace.createHint":
    "Um registro separado: seus próprios gastos, assinaturas e configurações. Você pode convidar pessoas para ele.",
  "workspace.createAction": "Criar",
  "workspace.created": "Espaço de trabalho criado",
  "workspace.name": "Nome",
  "workspace.nameHint": "Mostrado no seletor para todos os membros.",
  "workspace.namePlaceholder": "Família, Viagem, Projeto paralelo",
  "workspace.people":
    "{count, plural, one {# pessoa} many {# pessoas} other {# pessoas}}",
  "workspace.yourRole": "Seu papel",
  "workspace.role.owner": "Proprietário",
  "workspace.role.editor": "Editor",
  "workspace.role.viewer": "Visualizador",
  "workspace.role.ownerHint":
    "Tudo, incluindo pessoas e excluir o espaço de trabalho.",
  "workspace.role.editorHint":
    "Adiciona e altera registros financeiros e configurações.",
  "workspace.role.viewerHint": "Vê tudo, não altera nada.",
  "workspace.members": "Pessoas",
  "workspace.membersHint":
    "Todos aqui veem o registro inteiro deste espaço de trabalho. Um espaço de trabalho sempre mantém pelo menos um proprietário.",
  "workspace.roleOf": "Papel de {name}",
  "workspace.remove": "Remover",
  "workspace.removeConfirm":
    "{name} perde o acesso a este espaço de trabalho e seus tokens de automação deixam de funcionar. Os espaços de trabalho dele não são afetados.",
  "workspace.invite": "Convidar",
  "workspace.inviteHint":
    "Um link de uso único para alguém que já tem conta neste servidor.",
  "workspace.inviteHintAdmin":
    "Um link de uso único. Marque a caixa abaixo para permitir que alguém sem conta crie uma.",
  "workspace.inviteRole": "Papel da pessoa convidada",
  "workspace.makeLink": "Criar link",
  "workspace.newAccount":
    "A pessoa ainda não tem conta: deixe o link criar uma",
  "workspace.rename": "Renomear",
  "workspace.roleLabel": "Papel",
  "workspace.removeMember": "Remover do espaço de trabalho",
  "workspace.pending": "Convites pendentes",
  "workspace.pendingHint":
    "Links ainda não usados. Copie um de novo ou revogue.",
  "workspace.inviteTitle": "Convidar para “{name}”",
  "workspace.newAccountHint":
    "Caso contrário, o link é para alguém que já tem conta neste servidor.",
  "workspace.leaveShort": "Sair",
  "workspace.leaveHint":
    "Você perde o acesso a este espaço de trabalho; os outros mantêm.",
  "workspace.deleteHint":
    "Exclui o espaço de trabalho e tudo nele para todos os membros.",
  "workspace.danger": "Sair ou excluir",
  "workspace.leave": "Sair do espaço de trabalho",
  "workspace.leaveConfirm":
    "Você perderá o acesso a {name}. Alguém com direitos de proprietário pode convidar você de volta.",
  "workspace.delete": "Excluir espaço de trabalho",
  "workspace.deleteConfirm":
    "{name} e todo o seu registro serão excluídos para todos os membros. O servidor mantém o arquivo na lixeira por 30 dias.",
  "workspace.deleteOnly":
    "Este é seu único espaço de trabalho. Crie outro antes de excluí-lo.",
  "server.people": "Pessoas",
  "server.peopleHint":
    "Cada pessoa entra com seu próprio nome de usuário e tem um espaço de trabalho privado.",
  "server.invite": "Convidar pessoa",
  "server.inviteLinkHint":
    "Funciona uma vez, por 7 dias. A pessoa escolhe um nome de usuário e uma senha e ganha seu próprio espaço de trabalho.",
  "server.resetLinkHint":
    "Funciona uma vez, por 2 dias. Envie para a pessoa: ela define uma nova senha com ele, todas as chaves de acesso da conta são removidas do Dues, e os tokens de automação e links pendentes criados por ela deixam de funcionar.",
  "server.admin": "Administrador do servidor",
  "server.blocked": "bloqueado",
  "server.active": "ativo {date}",
  "server.neverActive": "nunca entrou",
  "server.workspaces": "espaços de trabalho: {count}",
  "server.actionsFor": "Ações de {name}",
  "server.makeAdmin": "Tornar administrador do servidor",
  "server.removeAdmin": "Remover direitos de administrador",
  "server.resetLink": "Link de redefinição de senha",
  "server.block": "Bloquear acesso",
  "server.unblock": "Desbloquear",
  "server.delete": "Excluir conta",
  "server.deleted": "Conta excluída",
  "server.deleteConfirm":
    "{name} não poderá mais entrar. Espaços de trabalho usados só por ela são excluídos (mantidos na lixeira do servidor por 30 dias); espaços compartilhados ficam com os outros membros.",
  "workspace.viewOnly": "Somente leitura",
  "workspace.waitForSave": "Espere a alteração ser salva e então troque.",
  "invite.createdSignIn": "Conta criada. Entre com seu nome de usuário.",
  "auth.failedNoUsername":
    "Senha errada. Se várias pessoas usam este servidor, informe também seu nome de usuário.",
  "form.payment.view": "Pagamento",
  "workspace.readOnlyNote":
    "Você pode ver este espaço de trabalho, mas não alterá-lo. Um proprietário pode tornar você editor.",
  "people.copyLink": "Copiar link",
  "people.linkCopied":
    "Link copiado. Funciona uma vez, por {days, plural, one {# dia} many {# dias} other {# dias}}.",
  "people.shownOnce": "mostrado uma vez",
  "people.shownOnceHint":
    "Por segurança, um link só é mostrado quando é criado. Revogue-o e crie outro para copiar de novo.",
  "server.resetCopied":
    "Link de redefinição copiado. Funciona uma vez, por 2 dias; a nova senha desconecta todos os dispositivos, remove todas as chaves de acesso da conta do Dues e interrompe os tokens de automação e links pendentes criados pela pessoa.",
  "avatar.title": "Foto",
  "avatar.hint":
    "Mostrada às pessoas com quem você compartilha um espaço de trabalho. Sem foto, usa-se sua inicial.",
  "avatar.change": "Trocar sua foto",
  "avatar.changeWorkspace": "Trocar a foto do espaço de trabalho",
  "avatar.upload": "Enviar foto",
  "avatar.remove": "Remover foto",
  "service.noAccounts": "Nenhuma conta ainda.",
  "service.noPlans": "Nenhum plano ainda.",
  "people.copyFailedSecret":
    "Não foi possível copiar. Selecione o token e copie à mão.",
  "copy.ready": "Pronto para copiar",
  "spending.operationsCount":
    "{count, plural, one {# linha} many {# linhas} other {# linhas}}",
  "spending.operationsMany":
    "Mais de {count, plural, one {# linha} many {# linhas} other {# linhas}}",
  "spending.loadMoreRetry": "Não foi possível carregar mais. Tente de novo",
  "spending.fileTooLarge": "O arquivo tem mais de {mb} MB",
  "spending.dropToImport": "Solte para importar o extrato",
  "spending.oneFileAtATime": "Importe um extrato por vez",
  "spending.unsupportedFile": "{name} não é um extrato CSV, XLSX ou PDF",
  "statements.undoTitle": "Desfazer a importação de {name}?",
  "statements.undoImpact":
    "{count, plural, one {# linha adicionada por ela será removida} many {# linhas adicionadas por ela serão removidas} other {# linhas adicionadas por ela serão removidas}}. Totais e conciliações são recalculados.",
  "statements.undoEdited":
    "Remover também {count, plural, one {a linha que você editou à mão} many {as # linhas que você editou à mão} other {as # linhas que você editou à mão}} (caso contrário, mantidas)",
  "statements.undoneKept":
    "{count, plural, one {# linha removida} many {# linhas removidas} other {# linhas removidas}}; você manteve as editadas à mão: {kept}.",
  "picker.search": "Buscar…",
  "currency.label": "Moeda dos totais",
  "currency.search": "Código ou nome…",
  "currency.empty": "Moeda não encontrada",
  "currency.yours": "Suas moedas",
  "currency.add": "Adicionar moeda",
  "currency.remove": "Parar de mostrar os totais em {code}",
  "spending.ratesLoading":
    "As taxas de câmbio de {currency} ainda estão sendo baixadas. Os totais vão se atualizar sozinhos.",
  "spending.noRates":
    "Não há taxas de câmbio de {currency} para esses dias, então os totais não podem ser mostrados nessa moeda.",
  "timeZone.search": "Cidade ou região…",
  "timeZone.empty": "Fuso horário não encontrado",
  "timeZone.automatic": "Igual ao dispositivo",
  "timeZone.autoTag": "auto",
  "spending.rangeLabel": "Período",
  "spending.filterLabel": "Mostrar",
  "matchReview.banner":
    "{count, plural, one {# conciliação de pagamento} many {# conciliações de pagamento} other {# conciliações de pagamento}} para conferir",
  "matchReview.title": "Conferir conciliações de pagamento",
  "matchReview.hint":
    "Estas linhas do extrato se encaixam em mais de um pagamento. Escolha o certo; sua escolha permanece nas reimportações.",
  "matchReview.step": "{n} de {total}",
  "matchReview.which": "Qual pagamento é este?",
  "matchReview.guessed": "escolhido automaticamente",
  "matchReview.elsewhere": "agora em outra linha",
  "matchReview.none": "Não é assinatura",
  "matchReview.noneHint": "Manter como gasto do dia a dia e parar de conciliar",
  "matchReview.skip": "Pular",
  "matchReview.confirm": "Confirmar",
  "demo.opening": "Abrindo a demo",
  "demo.failed": "A demo não abriu",
  "demo.retry": "Tentar de novo",
  "demo.left": "Você saiu da demo",
  "demo.again": "Abrir a demo de novo",
  "demo.title": "Demo do Dues",
  "demo.hint":
    "Um espaço de trabalho com dados de exemplo: assinaturas, extratos, uma solicitação de reembolso. Clique à vontade e altere as coisas; tudo é redefinido a cada hora.",
  "demo.open": "Abrir a demo",
  "demo.banner":
    "Esta é uma demo com dados de exemplo. As alterações são redefinidas a cada hora.",
  "demo.get": "Obter o Dues",
  "nav.payments": "Pagamentos",
  "nav.subscriptions": "Assinaturas",
  "nav.settings": "Configurações",
  "nav.active": "Ativo agora",
  "nav.add": "Adicionar",
  "action.addPayment": "Adicionar pagamento",
  "action.addService": "Adicionar serviço",
  "action.addAccount": "Adicionar conta",
  "action.addPlan": "Adicionar plano",
  "action.save": "Salvar",
  "action.saveChanges": "Salvar alterações",
  "action.cancel": "Cancelar",
  "action.delete": "Excluir",
  "action.edit": "Editar",
  "action.duplicate": "Duplicar",
  "action.renew": "Registrar renovação",
  "action.changePlan": "Mudar de plano",
  "action.open": "Abrir",
  "action.more": "Mais ações",
  "action.view": "Ver",
  "action.close": "Fechar",
  "toast.close": "Fechar notificação",
  "toast.region": "Notificações",
  "action.signOut": "Sair",
  "action.search": "Buscar…",
  "action.clear": "Limpar",
  "action.create": "Criar",
  "action.copyId": "Copiar ID",
  "action.moveTo": "Mover para a conta",
  "action.setPlan": "Definir plano",
  "action.setStatus": "Definir status",
  "action.markDuplicate": "Marcar como duplicado de…",
  "action.unlinkDuplicate": "Desvincular duplicado",
  "action.archive": "Arquivar",
  "action.unarchive": "Restaurar",
  "action.viewPayments": "Ver pagamentos",
  "action.openLink": "Abrir página do pedido",
  "action.theme": "Tema",
  "action.language": "Idioma",
  "action.selectAll": "Selecionar tudo",
  "list.more": "Mostrar mais {count}",
  "list.all": "Mostrar tudo",
  "list.less": "Mostrar menos",
  "list.count": "{shown} de {total}",
  "list.countAll": "Todos ({total})",
  "payments.earlier": "Mostrar meses anteriores",
  "payments.shownOf":
    "{shown} de {total, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}}",
  "action.export": "Exportar",
  "action.import": "Importar",
  "action.continue": "Continuar",
  "action.back": "Voltar",
  "theme.light": "Claro",
  "theme.dark": "Escuro",
  "theme.system": "Sistema",
  "kind.subscription": "Assinatura",
  "kind.one_time": "Pagamento único",
  "kind.top_up": "Recarga",
  "kind.refund": "Estorno",
  "kind.subscription.hint": "Paga um período de acesso e se renova",
  "kind.one_time.hint": "Uma taxa ou compra vitalícia",
  "kind.top_up.hint": "Créditos ou saldo pré-pago, como +$10 no OpenRouter",
  "kind.refund.hint": "Dinheiro devolvido a você",
  "status.paid": "Pago",
  "status.pending": "Pendente",
  "status.void": "Anulado",
  "status.failed": "Falhou",
  "account.status.active": "Ativa",
  "account.status.scheduled": "Começa depois",
  "account.status.due_soon": "Renova em breve",
  "account.status.grace": "Atrasada, em carência",
  "account.status.expired": "Vencida",
  "account.status.ended": "Encerrada",
  "account.status.one_time": "Sem renovação",
  "account.status.empty": "Sem pagamentos",
  "account.status.banned": "Banida",
  "account.kyc": "Verificada com documentos (KYC)",
  "account.kycHint": "Identidade verificada com documentos",
  "account.banned": "Banida pelo serviço",
  "account.bannedOn": "Banida em",
  "account.bannedHint":
    "O tempo pago após o banimento não conta como acesso; o dinheiro permanece nos totais.",
  "action.cancelRenewal": "Cancelar assinatura",
  "action.resumeRenewal": "Retomar renovações",
  "action.markBanned": "Marcar como banida",
  "action.unban": "Remover banimento",
  "account.cancelled": "Assinatura cancelada: nenhuma renovação prevista",
  "account.resumed": "Renovações retomadas",
  "account.bannedToast": "Conta marcada como banida",
  "subs.bannedOn": "Banida em {date}",
  "renewal.auto": "Renova automaticamente",
  "renewal.manual": "Renovada à mão",
  "renewal.off": "Cancelada",
  "interval.day": "dia",
  "interval.week": "semana",
  "interval.month": "mês",
  "interval.year": "ano",
  "interval.every": "A cada {count} {unit}",
  "interval.monthly": "Mensal",
  "interval.yearly": "Anual",
  "overview.title": "Visão geral",
  "overview.subtitle": "Para onde vai seu dinheiro, em {currency}.",
  "overview.thisMonth": "Este mês",
  "overview.lastMonth": "Mês passado",
  "overview.runRate": "Custo mensal recorrente",
  "overview.runRateHint": "Quanto as renovações ativas custam por mês",
  "overview.yearToDate": "No ano até agora",
  "overview.last12": "Últimos 12 meses",
  "overview.allTime": "Todo o período",
  "overview.activeAccounts":
    "{count, plural, one {# conta ativa} many {# contas ativas} other {# contas ativas}} em {services, plural, one {# serviço} many {# serviços} other {# serviços}}",
  "overview.spendByMonth": "Gastos por mês",
  "overview.byService": "Por serviço",
  "overview.upcoming": "Próximas renovações",
  "overview.upcomingEmpty": "Nada renova nos próximos 30 dias.",
  "overview.dueIn": "em {days} d",
  "overview.dueToday": "hoje",
  "overview.paidBackBy": "{name} reembolsa",
  "overview.overdue": "atrasada {days} d",
  "overview.other": "Outros",
  "overview.recent": "Pagamentos recentes",
  "overview.incomplete":
    "{count, plural, one {# pagamento ainda não tem taxa de câmbio e não entra nos totais.} many {# pagamentos ainda não têm taxa de câmbio e não entram nos totais.} other {# pagamentos ainda não têm taxa de câmbio e não entram nos totais.}}",
  "overview.range.12": "12 meses",
  "overview.range.24": "24 meses",
  "overview.range.all": "Tudo",
  "empty.title": "Seu registro está vazio",
  "empty.body":
    "Registre o primeiro pagamento. Serviços, contas e planos podem ser criados direto no formulário.",
  "payments.title": "Pagamentos",
  "payments.subtitle": "Cada cobrança, estorno e fatura, como registrado.",
  "payments.count":
    "{count, plural, one {# registro} many {# registros} other {# registros}}",
  "payments.selected": "Selecionados: {count}",
  "payments.filter.service": "Serviço",
  "payments.filter.all": "Todos",
  "payments.filter.kind": "Tipo",
  "payments.filter.status": "Status",
  "payments.filter.review": "Precisa de revisão",
  "payments.filter.reviewHint":
    "Assinatura sem plano, sem taxa de câmbio ou fora da moeda do cartão",
  "payments.filter.excluded": "Fora dos totais",
  "payments.col.date": "Data",
  "payments.col.service": "Serviço",
  "payments.col.plan": "Plano",
  "payments.col.amount": "Valor",
  "payments.col.converted": "Em {currency}",
  "payments.col.channel": "Via",
  "payments.noResults": "Nenhum pagamento corresponde a estes filtros.",
  "payments.selectRow": "Selecionar {name}, {date}",
  "payments.duplicateOf": "Duplicado de outro registro — não contado",
  "payments.fromBalance": "Do saldo",
  "payments.fromBalanceHint":
    "Pago com o saldo do serviço — contado pela recarga",
  "payments.toBalance": "Para o saldo",
  "payments.toBalanceHint":
    "Devolvido ao saldo do serviço — não contado nos totais",
  "payments.refundOf": "Estorno de um pagamento",
  "payments.noRate": "Ainda não há taxa de câmbio para este dia",
  "payments.deleteConfirm":
    "Excluir {count, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}}? Isso não pode ser desfeito.",
  "payments.deleted":
    "{count, plural, one {# pagamento excluído} many {# pagamentos excluídos} other {# pagamentos excluídos}}",
  "payments.updated":
    "{count, plural, one {# pagamento atualizado} many {# pagamentos atualizados} other {# pagamentos atualizados}}",
  "payments.pickDuplicate": "Escolha o registro principal",
  "payments.pickDuplicateHint":
    "O pagamento selecionado permanece no histórico, mas deixa de contar nos totais.",
  "payments.period": "{start} – {end}",
  "subs.title": "Assinaturas",
  "subs.subtitle":
    "Serviços, as contas que você paga e como seus planos mudaram.",
  "subs.accounts":
    "{count, plural, one {# conta} many {# contas} other {# contas}}",
  "subs.spent": "Gasto",
  "subs.perMonth": "/mês",
  "subs.coveredUntil": "Pago até {date}",
  "subs.lapsedOn": "Vencida em {date}",
  "subs.nextDue": "Próxima em {date}",
  "subs.balance": "Saldo",
  "subs.payments":
    "{count, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}}",
  "subs.timeline": "Linha do tempo dos planos",
  "subs.noPlan": "Plano não definido",
  "subs.upgrade": "Upgrade",
  "subs.downgrade": "Downgrade",
  "subs.switch": "Mudança de plano",
  "subs.showInactive":
    "Mostrar {count, plural, one {# conta inativa} many {# contas inativas} other {# contas inativas}}",
  "subs.showArchived": "Mostrar arquivadas",
  "subs.emptyService":
    "Nenhuma conta ainda. Adicione uma, ou registre um pagamento e ela será criada.",
  "subs.emptyTitle": "Nenhuma assinatura ainda",
  "subs.emptyBody":
    "Adicione um serviço que você paga ou registre um pagamento, e ele aparece aqui.",
  "money.methodsEmpty":
    "Nenhum cartão ou conta ainda. Adicione os que você usa para pagar e veja quanto passa por cada um.",
  "service.plans": "Planos",
  "service.plansHint":
    "A ordem classifica os níveis para detectar upgrades e downgrades.",
  "service.accounts": "Contas",
  "service.archive": "Arquivadas · {count}",
  "service.archiveBanned": "Arquivar banidas ({count})",
  "service.archivedBanned": "Arquivadas: {count}",
  "service.history": "Histórico",
  "service.deleteConfirm":
    "Excluir {name}? Só é possível quando não há pagamentos.",
  "service.notFound": "Serviço não encontrado",
  "form.payment.new": "Novo pagamento",
  "form.payment.edit": "Editar pagamento",
  "form.payment.changePlan": "Mudar de plano",
  "form.replacingHint":
    "Substitui {plan} — o período anterior termina em {date}",
  "form.proratedRefund": "Estorno proporcional do plano anterior",
  "form.proratedRefundHint":
    "Registre o estorno pelos dias não usados (deixe pendente até cair na conta)",
  "form.endRefundedPeriod": "Encerrar assinatura nesta data",
  "form.endRefundedPeriodHint":
    "Encurta o período estornado até {date} para deixar de contar como ativo",
  "form.service": "Serviço",
  "form.servicePlaceholder": "Claude, Netflix, iCloud…",
  "form.createService": "Criar “{name}”",
  "form.account": "Conta",
  "form.accountPlaceholder": "Principal",
  "form.createAccount": "Criar conta “{name}”",
  "form.plan": "Plano",
  "form.planPlaceholder": "Pro, Max 20x…",
  "form.createPlan": "Criar plano “{name}”",
  "form.noPlan": "Sem plano",
  "form.kind": "Tipo",
  "form.amount": "Valor",
  "form.currency": "Moeda",
  "form.date": "Pago em",
  "form.status": "Status",
  "form.fromBalance": "Pago com o saldo do serviço",
  "form.fromBalanceHint":
    "Contado pela recarga; sem cartão, pagador nem orçamento",
  "form.toBalance": "Devolvido ao saldo do serviço",
  "form.toBalanceHint":
    "Soma de volta ao saldo; não conta como estorno em um cartão",
  "form.period": "Cobre",
  "form.periodAuto": "Um intervalo de cobrança a partir da data do pagamento",
  "form.periodStart": "De",
  "form.periodEnd": "Até",
  "form.periodMonths":
    "{count, plural, one {# mês} many {# meses} other {# meses}}",
  "form.periodYears":
    "{count, plural, one {# ano} many {# anos} other {# anos}}",
  "form.seats": "Assentos",
  "form.channel": "Pago via",
  "form.channelPlaceholder": "Direto, revendedor, um amigo…",
  "form.note": "Nota",
  "form.notePlaceholder": "Algo que vale lembrar",
  "form.more": "Mais detalhes",
  "form.credited": "Creditado",
  "form.notCredited": "{amount} não creditados",
  "form.faceValue": "Valor nominal",
  "form.faceValueHint":
    "O preço em outra moeda, quando um cartão ou um revendedor cobrou nesta",
  "form.externalId": "ID do pedido / fatura",
  "form.sourceUrl": "Link",
  "form.name": "Nome",
  "form.website": "Site",
  "form.category": "Categoria",
  "form.categoryPlaceholder": "IA, Vídeo, Nuvem…",
  "form.color": "Cor",
  "form.graceDays": "Carência, dias",
  "form.graceHint":
    "Quanto tempo o acesso dura após o fim de um período. Um pagamento dentro dela continua a assinatura. Vazio: {days, plural, one {# dia} many {# dias} other {# dias}}.",
  "form.notes": "Notas",
  "form.label": "Rótulo",
  "form.login": "Login ou e-mail",
  "form.loginHint": "Armazenado só no seu servidor",
  "form.renewal": "Renovação",
  "form.interval": "Intervalo de cobrança",
  "form.rank": "Nível na ordem",
  "form.listPrice": "Preço de tabela",
  "form.required": "Obrigatório",
  "form.invalidAmount": "Digite um valor como 19.99",
  "form.webAddressInvalid":
    "Digite um endereço da web como https://example.com ou limpe o campo",
  "form.webAddressTooLong": "O endereço é longo demais",
  "form.saved": "Salvo",
  "form.created": "Registrado",
  "icon.change": "Trocar ícone",
  "icon.title": "Ícone",
  "icon.catalog": "Ícones de marcas",
  "icon.searchPlaceholder": "Buscar 3.400 marcas…",
  "icon.fromWebsite": "Do site",
  "icon.upload": "Enviar",
  "icon.monogram": "Usar iniciais",
  "icon.fetched": "Ícone obtido do site",
  "icon.uploaded": "Ícone enviado",
  "icon.tooLarge": "A imagem deve ter menos de 300 KB",
  "icon.fetchFailed":
    "Não foi possível pegar um ícone deste site. Envie um no lugar.",
  "icon.needsWebsite": "Defina o site primeiro",
  "icon.attribution":
    "Ícones de marcas por Simple Icons (CC0). As marcas pertencem a seus proprietários.",
  "icon.hintNew": "Envie ou obtenha do site depois de salvar.",
  "settings.section.general": "Região e moeda",
  "settings.section.generalHint":
    "Idioma, fuso horário e a moeda em que os totais aparecem.",
  "settings.section.appearance": "Aparência",
  "settings.section.appearanceHint":
    "Temas claro e escuro, seus próprios temas e efeitos.",
  "settings.section.data": "Dados",
  "settings.section.dataHint": "Taxas de câmbio, backups e importações.",
  "nav.badge.spending": "{n} para classificar ou conferir",
  "nav.badge.subscriptions": "{n} renovando em breve ou em carência",
  "nav.badge.money":
    "{n, plural, one {# cobrança} many {# cobranças} other {# cobranças}} para solicitar",
  "error.updating": "Atualizando o app para a nova versão…",
  "error.title": "Esta página não pôde ser exibida.",
  "error.retry": "Tentar de novo",
  "error.network":
    "A conexão com o servidor falhou. Confira-a e atualize a página para ver se isso foi salvo.",
  "error.unexpected": "Algo deu errado. Tente de novo.",
  "error.invalid": "Alguns dados não são válidos. Confira e tente de novo.",
  "error.signedOut": "Sua sessão terminou. Entre de novo para continuar.",
  "error.signInAgain": "Entre de novo para fazer isso.",
  "error.forbidden": "Você não tem permissão para fazer isso.",
  "error.viewOnly": "Neste espaço de trabalho você só pode visualizar.",
  "error.notFound":
    "Isso não existe mais. Atualize a página para ver o que há agora.",
  "error.conflict": "Não foi salvo: isso contradiz o que já está registrado.",
  "error.tooLarge": "O arquivo é grande demais.",
  "error.unreadable": "O Dues não conseguiu ler isso. Confira e tente de novo.",
  "error.tooMany": "Tentativas demais. Espere um minuto e tente de novo.",
  "error.busy": "O servidor está ocupado. Tente de novo em instantes.",
  "error.server":
    "O servidor não conseguiu concluir isso. Atualize a página para ver se foi salvo antes de tentar de novo.",
  "error.demo": "Isso não está disponível na demonstração.",
  "error.blocked":
    "Esta conta está bloqueada. Fale com um administrador do servidor.",
  "error.setupToken":
    "Este token de configuração está errado. Copie-o de novo do servidor.",
  "error.setupDone": "Este servidor já está configurado. Entre na sua conta.",
  "error.payerNameTaken": "Outro pagador já tem este nome. Escolha outro.",
  "error.serviceNameTaken": "Outro serviço já tem este nome. Escolha outro.",
  "error.planNameTaken":
    "Este serviço já tem um plano com este nome. Escolha outro.",
  "error.usernameTaken": "Este nome de usuário já está em uso. Escolha outro.",
  "error.usernameRules":
    "Um nome de usuário tem de 3 a 30 letras latinas, dígitos, pontos, hifens ou sublinhados.",
  "error.passwordShort": "A senha precisa de pelo menos 10 caracteres.",
  "error.passwordLong": "A senha é longa demais.",
  "error.wrongPassword": "A senha atual está errada.",
  "error.payerHasRequests":
    "Este pagador tem solicitações, então não pode ser excluído. Exclua primeiro as solicitações ou arquive o pagador.",
  "error.payerFundsBudget":
    "Este pagador dá dinheiro para um orçamento, então não pode ser excluído. Arquive-o no lugar.",
  "error.serviceHasPayments":
    "Este serviço ainda tem pagamentos. Mova ou exclua-os primeiro.",
  "error.accountHasPayments":
    "Esta conta ainda tem pagamentos. Mova ou exclua-os primeiro.",
  "error.moneyAccountHasImports":
    "Primeiro exclua ou desfaça as importações de extratos desta conta.",
  "error.moneyAccountCurrency":
    "Uma conta com operações mantém sua moeda. Adicione outra conta para a nova.",
  "error.statementLineDelete":
    "Linhas de extrato não podem ser excluídas. Desfaça a importação delas no lugar.",
  "error.budgetHasCharges":
    "Há cobranças atribuídas a este orçamento. Mova-as primeiro ou encerre o orçamento.",
  "error.budgetPastMonths":
    "Este orçamento já contou meses anteriores. Encerre-o e crie um novo para mudar o que ele conta.",
  "error.budgetPastMonthsStop":
    "Este orçamento já contou meses anteriores. Encerre-o no lugar.",
  "error.inRequest":
    "Isto faz parte de uma solicitação de reembolso. Exclua a solicitação primeiro.",
  "error.importInRequest":
    "Algumas linhas desta importação fazem parte de uma solicitação de reembolso. Exclua a solicitação primeiro.",
  "error.requestPaid":
    "Já foi recebido dinheiro por esta solicitação. Desfaça esse reembolso primeiro.",
  "error.moreThanOwed": "Isso é mais do que ainda é devido.",
  "error.partOfPayback":
    "Isto faz parte de um reembolso maior. Desfaça o reembolso inteiro no lugar.",
  "error.markPaymentPaidBack":
    "Marque no lugar o pagamento da assinatura como reembolsado.",
  "error.periodOrder": "O período não pode terminar antes de começar.",
  "error.splitLines": "Linhas divididas são editadas uma de cada vez.",
  "error.cardCurrency": "Defina primeiro a moeda do cartão.",
  "error.unsafePattern":
    "Este padrão não pode ser usado. Simplifique-o e tente de novo.",
  "error.onlyWorkspace":
    "Este é seu único espaço de trabalho. Crie outro antes de excluí-lo.",
  "error.onlyMember":
    "Você é o único membro. Exclua o espaço de trabalho no lugar.",
  "error.lastOwner":
    "Um espaço de trabalho precisa de pelo menos um proprietário. Torne outra pessoa proprietária primeiro.",
  "error.theyLastOwner":
    "Essa pessoa é a única proprietária de um espaço de trabalho compartilhado. Torne outra pessoa proprietária primeiro.",
  "error.ownAccountDelete": "Você não pode excluir a sua própria conta.",
  "error.ownAccountBlock": "Você não pode bloquear a sua própria conta.",
  "error.lastAdmin":
    "Um servidor precisa de pelo menos um administrador. Torne outra pessoa administradora primeiro.",
  "error.themeLimit":
    "Você pode manter até 24 temas próprios. Exclua um para adicionar outro.",
  "error.contrast":
    "Algumas cores não têm contraste suficiente. Ajuste-as e salve de novo.",
  "error.calendarsOff": "Os calendários estão desativados neste servidor.",
  "error.sessionGone": "Essa sessão já terminou.",
  "error.thisSession": "Para encerrar a sessão neste dispositivo, use Sair.",
  "error.linkExpired": "Este link expirou ou já foi usado. Peça um novo.",
  "error.fileEmpty": "O arquivo está vazio ou é grande demais.",
  "error.notStatement":
    "Este arquivo não parece um extrato bancário que o Dues consiga ler.",
  "error.statementRows":
    "O extrato tem linhas demais. Exporte um período mais curto.",
  "error.pdfPages":
    "O PDF tem páginas demais (no máximo {count}). Exporte um período mais curto.",
  "error.statementCurrencyCode":
    "O extrato está em uma moeda que o Dues não conhece ({currency}).",
  "error.statementEmpty": "Nenhuma operação foi encontrada no extrato.",
  "error.statementAccount": "Nenhum número de conta foi encontrado no extrato.",
  "error.statementColumns":
    "Faltam no extrato colunas de que o Dues precisa. Exporte-o de novo no formato usual do banco.",
  "error.statementQuote":
    "O arquivo CSV está danificado: uma aspa nunca é fechada.",
  "error.pictureType": "Use uma imagem PNG, JPEG ou WebP.",
  "error.pictureSize": "A imagem é grande demais.",
  "error.iconType": "Use uma imagem PNG, JPEG, WebP, GIF, ICO ou SVG.",
  "error.iconSize": "A imagem passa de 300 KB.",
  "error.iconWebsite": "Adicione primeiro o site do serviço.",
  "error.changedMeanwhile":
    "Algo mudou nesse meio-tempo. Atualize a página e tente de novo.",
  "error.paymentTaken":
    "Este pagamento já está confirmado para outra linha do extrato. Escolha outro para esta linha.",
  "error.accountCurrency":
    "Este cartão ou conta agora é registrado em {currency}. Confira o valor e salve de novo.",
  "error.applied":
    "A alteração foi salva, mas a confirmação se perdeu. Atualize a página para vê-la e não a faça de novo.",
  "error.noRate":
    "Não há taxa de câmbio para {currency} em {day}, então o valor ainda não pode ser convertido.",
  "error.budgetOverlap":
    "A partir de {day}, dois orçamentos contariam as mesmas cobranças. Encerre um deles antes desse dia ou reduza as moedas dele.",
  "error.periodEndRange":
    "O período de um mês termina entre o dia em que começa, {day}, e o fim do mês seguinte.",
  "error.budgetRunsAgain":
    "Este orçamento volta a valer a partir de {day}, e os dias já contados mantêm o que contaram. Encerre-o a partir de um mês que ainda não começou.",
  "error.budgetStopped":
    "Este orçamento foi encerrado em {day}. Reinicie-o a partir desse dia ou de um mês posterior.",
  "error.budgetStopBegun":
    "Um orçamento termina onde começa um dos seus meses, e este começou em {day}. Encerre-o a partir de um mês que ainda não começou.",
  "error.budgetEnds":
    "Um orçamento guarda no máximo {count, plural, one {# mês} many {# meses} other {# meses}} que terminam antes.",
  "error.budgetNoPeriod":
    "O orçamento não tem período em {month} para terminar. Dê primeiro um valor para esse mês.",
  "error.repeatDebit":
    "Só é possível criar lembretes para cobranças de assinaturas sem pagamento vinculado.",
  "error.offBudget":
    "Uma cobrança deixada fora dos orçamentos não pode contar para um deles.",
  "error.paidBackBudget":
    "Uma cobrança que alguém reembolsa não conta para nenhum orçamento.",
  "error.balanceTopUp":
    "Uma recarga adiciona saldo e não pode ser paga com ele.",
  "error.balanceCard":
    "Uma cobrança paga com o saldo não tem cartão — a recarga foi paga com ele.",
  "error.balancePayer":
    "Uma cobrança paga com o saldo é reembolsada com a recarga, não à parte.",
  "error.balanceBudget":
    "Uma cobrança paga com o saldo não conta para nenhum orçamento — a recarga conta.",
  "error.balanceLinkedLine":
    "Desvincule a linha do extrato antes de marcar este pagamento como pago com o saldo.",
  "error.replaceNeeded":
    "Escolha a assinatura substituída para registrar um estorno proporcional.",
  "error.replaceKind":
    "Apenas uma nova assinatura pode substituir um período anterior.",
  "error.replaceAccount": "O pagamento substituído pertence a outra conta.",
  "error.replacePaid":
    "Só é possível substituir um período de assinatura pago.",
  "error.replaceOrder":
    "O novo plano não pode começar antes do início do período substituído.",
  "error.replaceEnded":
    "O período substituído já terminou antes de o novo plano começar.",
  "error.nothingToRequest": "Não há mais nada para solicitar.",
  "error.onlyPaid": "Só cobranças pagas e contadas podem ser solicitadas.",
  "error.nothingOwed":
    "As cobranças e devoluções escolhidas não deixam nada devido.",
  "error.paysForNothing": "Este dinheiro não paga nada que ainda seja devido.",
  "error.requestTotal": "O total da solicitação precisa ser maior que zero.",
  "error.statementCurrency":
    "O extrato está em {statement} e a conta em {account}. Escolha uma conta em {statement}.",
  "error.accountAmount": "A conta está em {currency}: informe só o valor.",
  "error.cardDrawsOn":
    "Este cartão é debitado de {name}, que está em {currency}, então é cobrado em {currency}.",
  "error.cardOtherAccount": "Este cartão é debitado de outra conta.",
  "error.cardAccountCurrency":
    "Este cartão é cobrado em {card}, e a conta está em {account}.",
  "error.cardChargedIn":
    "Este cartão é cobrado em {card}: registre o que foi cobrado em {card} e informe o preço em {price} como valor de face.",
  "error.twoAccounts":
    "Duas contas do extrato não podem ir para a mesma conta.",
  "error.wholeLine":
    "Só uma linha lançada inteira pode ser a cobrança de um pagamento.",
  "error.linkHidden": "Este link não pode ser mostrado de novo. Crie um novo.",
  "error.noPassword": "Esta conta não tem senha.",
  "error.channelLimit":
    "Você pode ter no máximo {count, plural, one {# canal} many {# canais} other {# canais}}. Remova um para adicionar outro.",
  "error.pushLimit":
    "Você pode ter no máximo {count, plural, one {# dispositivo} many {# dispositivos} other {# dispositivos}} para lembretes push. Remova um para adicionar outro.",
  "error.pictureDimensions": "Use uma imagem de até 1024 × 1024 pixels.",
  "error.stillSaving":
    "Isso ainda está sendo salvo. Espere um pouco e tente de novo aqui.",
  "error.unclearSave":
    "Não está claro se isso foi salvo. Atualize a página e confira antes de fazer de novo.",
  "error.nothingSavedReopen":
    "Nada foi salvo. Feche o formulário e tente de novo.",
  "error.periodEndMismatch":
    "O período de {month} deve terminar em {end}, mas começa em {start} e o próximo começa em {next}. Mova primeiro o fim dele ou o início do próximo.",
  "error.leftover":
    "Sobram {amount} depois do que este dinheiro paga. Escolha mais para cobrir ou guarde o resto como arredondamento ou presente.",
  "error.nothingLeft": "Não sobra nada para guardar.",
  "error.notificationsOff": "As notificações estão desativadas neste servidor.",
  "error.pushOff": "Os lembretes push estão desativados neste servidor.",
  "error.channelsOff":
    "Os canais de lembrete estão desativados neste servidor.",
  "error.iconsOff": "A busca de ícones está desativada neste servidor.",
  "error.fxSyncOff":
    "O download de taxas de câmbio está desativado neste servidor.",
  "error.pushTaken": "Outra pessoa ativou os lembretes neste navegador.",
  "error.calendarExists":
    "Este espaço de trabalho já tem um link de calendário. Emita-o de novo no lugar.",
  "error.reenterCredentials":
    "As credenciais salvas não podem ser lidas. Informe-as de novo.",
  "error.reenterAddress":
    "O endereço salvo não pode ser lido. Informe-o de novo.",
  "error.reenterToken":
    "Informe de novo o token de acesso para o novo servidor.",
  "error.hasDuplicates":
    "Outros registros estão vinculados a este pagamento como duplicados. Desvincule-os primeiro.",
  "error.linkPrimary": "Vincule ao registro principal, não a outro duplicado.",
  "error.networkRead":
    "O Dues não consegue falar com o servidor. Verifique a conexão e tente de novo.",
  "error.serverRead":
    "O servidor não conseguiu concluir isso. Tente mais tarde.",
  "error.statementTotals":
    "Nem todas as operações deste extrato do T-Bank puderam ser lidas: os totais não batem. Exporte um CSV no site do T-Bank.",
  "error.sberBalances":
    "Nem todas as operações deste extrato do Sber puderam ser lidas: elas não batem com os saldos que ele mostra, então nada foi importado.",
  "error.sberOperation":
    "Não foi possível ler a operação de {day} deste extrato do Sber (linha {line} do texto), então nada foi importado.",
  "error.sberOpening":
    "O valor da operação de {day} deste extrato do Sber (linha {line} do texto) pode ser lido de duas formas, e o saldo inicial ou os totais do extrato, que resolveriam isso, não foram encontrados ou não batem. Nada foi importado.",
  "error.statementPdf":
    "O Dues não consegue ler este extrato em PDF. Exporte um CSV ou XLSX se o seu banco oferecer.",
  "error.statementFormat":
    "Nenhuma coluna de data e valor foi encontrada neste extrato.",
  "error.statementUnreadable":
    "Este arquivo não pode ser lido. Ele pode estar danificado.",
  "error.crossOrigin":
    "O servidor recusou porque a página não está aberta no endereço configurado (DUES_BASE_URL). Abra o Dues nesse endereço.",
  "error.channelSecretSize": "Um segredo de assinatura tem de 24 a 64 bytes.",
  "error.channelSecretPrefix": "Um segredo de assinatura começa com whsec_.",
  "error.channelAddress":
    "Informe um endereço http ou https sem usuário nem senha.",
  "error.channelTopic": "Somente letras, dígitos, - e _.",
  "error.channelTokenAscii":
    "O token de acesso só pode ter letras latinas, dígitos e pontuação simples.",
  "error.channelChatId": "O chat é um número ou um @nome.",
  "error.channelBotToken":
    "Isso não parece um token de bot do @BotFather. Copie-o de novo.",
  "error.channelServerQuery":
    "O endereço do servidor não pode ter parâmetros de consulta.",
  "error.channelWebhook":
    "Use o endereço do webhook (…/api/webhook/<id>) ou um cloudhook da Nabu Casa.",
  "tour.invite.title": "Boas-vindas ao Dues",
  "tour.invite.body":
    "Um passeio curto pelo Dues, nas telas que você vai usar de verdade. Dá para parar a qualquer momento.",
  "tour.start": "Fazer o tour",
  "tour.skip": "Pular",
  "tour.prev": "Voltar",
  "tour.finish": "Concluir tour",
  "tour.finishShort": "Concluir",
  "tour.close": "Fechar o tour",
  "tour.settings": "Tour pelo produto",
  "tour.settingsHint":
    "Um passeio curto pelas telas principais, com os seus próprios dados.",
  "tour.again": "Mostrar o tour",
  "tour.go.overview": "Abrir Visão geral",
  "tour.go.spending": "Abrir Gastos",
  "tour.go.subscriptions": "Abrir Assinaturas",
  "tour.go.service": "Abrir {name}",
  "tour.go.money": "Abrir Dinheiro",
  "tour.go.next": "Avançar",
  "tour.month.title": "O que entra no mês",
  "tour.month.body":
    "Aqui contam os registros pagos, menos os estornos que não voltam para o saldo do serviço. Os duplicados ficam de fora. Se você pagou com esse saldo, o total já inclui a recarga.",
  "tour.spend.title": "O que é gasto e o que não é",
  "tour.spend.body":
    "Aqui se juntam os gastos do dia a dia e as cobranças de assinaturas. Transferências entre as suas próprias contas não aumentam o total.",
  "tour.subs.title": "Uma assinatura, mês a mês",
  "tour.subs.body":
    "Os trechos coloridos mostram qual plano esteve em vigor e quanto tempo você pagou. Um vão indica uma interrupção nos pagamentos.",
  "tour.service.title": "Quando cai a próxima cobrança",
  "tour.service.body":
    "Olhe a data ao lado do status. O Dues espera a próxima cobrança no fim do período pago.",
  "tour.service.noDueTitle": "Como está esta conta",
  "tour.service.noDueBody":
    "Esta conta não tem data de cobrança prevista. Ao lado do status aparece o modo de renovação dela.",
  "tour.owed.title": "O que ainda tem de voltar",
  "tour.owed.body":
    "Em “Ainda não solicitado” fica o que você pagou por outra pessoa enquanto o pedido não sai. Depois do pedido, o valor passa para “Solicitado, não pago” e espera o reembolso.",
  "tour.first.title": "Tudo começa por um registro",
  "tour.first.body":
    "A assinatura já está ativa? Informe a data do último pagamento. Com ela e o intervalo de cobrança, o Dues calcula até que dia ela está paga.",
  "tour.first.viewerBody":
    "Ainda não há nenhum pagamento de assinatura registrado, e seu acesso aqui é somente leitura. Assim que um editor registrar um, o total do mês aparece aqui.",
  "api.tokens": "Tokens de acesso",
  "api.tokensHint":
    "Cada token age como quem o criou, só em “{workspace}” e só com o acesso concedido.",
  "api.create": "Criar token",
  "api.none": "Nenhum token ainda",
  "api.noneHint":
    "Crie um para conectar um agente, um script ou um Atalho do iPhone.",
  "api.optionsFor": "Opções de {name}",
  "api.createdTitle": "Salve seu token",
  "api.secretHint": "Ele é mostrado só uma vez. Salve-o antes de fechar.",
  "api.editTitle": "Editar token",
  "api.regenerate": "Gerar novamente",
  "api.regenerateTitle": "Gerar “{name}” novamente?",
  "api.regenerateHint":
    "{prefix} deixa de funcionar na hora. Tudo que o usa vai precisar do novo token.",
  "api.regenerateHintOff":
    "Um novo segredo o reativa. Tudo que usava {prefix} vai precisar do novo token.",
  "api.disable": "Desativar",
  "api.enable": "Ativar",
  "api.disabled": "Desativado",
  "api.disabledToast": "“{name}” desativado",
  "api.enabledToast": "“{name}” ativado",
  "api.disableTitle": "Desativar “{name}”?",
  "api.disableHint": "Ele deixa de funcionar, e só {name} pode reativá-lo.",
  "api.itsMaker": "quem o criou",
  "api.deleted": "“{name}” excluído",
  "api.deleteTitle": "Excluir “{name}”?",
  "api.deleteHint":
    "Tudo que usa {prefix} perde o acesso na hora. Não é possível desfazer.",
  "api.orphaned":
    "“{name}” foi criado depois que você saiu e não pôde ser excluído. Exclua-o em API e agentes daquele espaço de trabalho.",
  "api.lastUsed": "usado por último {when}",
  "api.neverUsed": "ainda não usado",
  "api.col.key": "Chave",
  "api.col.lastUsed": "Último uso",
  "api.col.actions": "Ações",
  "api.unused": "Nunca",
  "api.by": "por {name}",
  "api.expires": "expira em {date}",
  "api.expired": "expirou em {date}",
  "api.noExpiry": "nunca expira",
  "api.access": "Acesso",
  "api.access.read": "Somente leitura",
  "api.access.agent": "Leitura e escrita",
  "api.access.statements": "Extratos",
  "api.access.readHint": "Vê o registro, não altera nada.",
  "api.access.agentHint":
    "Adiciona e edita registros. Nunca exclui nem gerencia o espaço de trabalho.",
  "api.access.statementsHint":
    "Só envia extratos, adiciona operações e lista contas.",
  "api.scope.read": "leitura",
  "api.scope.write": "escrita",
  "api.scope.statements": "extratos",
  "api.expiry": "Expira",
  "api.expiry.30": "Em 30 dias",
  "api.expiry.90": "Em 90 dias",
  "api.expiry.365": "Em um ano",
  "api.expiry.never": "Nunca",
  "api.expiryNeverHint":
    "Um token que nunca expira funciona até ser excluído. Prefira uma data quando puder.",
  "api.createTitle": "Novo token de acesso",
  "api.createHint": "O token aparece só uma vez, logo depois de ser criado.",
  "api.name": "Nome",
  "api.namePlaceholder": "ex.: Claude Code no meu notebook",
  "api.createSubmit": "Criar token",
  "api.copy": "Copiar",
  "api.copyToken": "Copiar token",
  "api.done": "Concluir",
  "api.connect": "Conectar",
  "api.client": "Onde conectar",
  "api.client.claude": "Claude Code",
  "api.client.cursor": "Cursor",
  "api.client.codex": "Codex",
  "api.client.mcp": "Outros clientes MCP",
  "api.client.script": "Scripts",
  "api.client.iphone": "iPhone",
  "api.guide.token": "Crie um token com acesso “{access}”.",
  "api.guide.tokenAsk":
    "Só quem é proprietário ou editor deste espaço pode criar tokens e conectar agentes.",
  "api.createFor": "Token para {client}",
  "api.guide.claude.add": "Adicione o Dues em um terminal:",
  "api.guide.claude.check":
    "No Claude Code, rode /mcp, escolha “dues” e entre no Dues no navegador que abrir:",
  "api.guide.cursor.add": "Adicione o Dues a ~/.cursor/mcp.json:",
  "api.guide.cursor.check":
    "Em Settings → MCP, clique em Connect ao lado de “dues” e entre no Dues.",
  "api.guide.codex.add": "Adicione o Dues em um terminal:",
  "api.guide.mcp.url": "Adicione um servidor MCP remoto (Streamable HTTP) em:",
  "api.guide.mcp.header": "Os demais enviam um token em um cabeçalho:",
  "api.guide.mcp.oauth":
    "Clientes com suporte a OAuth abrem o Dues no navegador para você entrar.",
  "api.guide.script.try": "Coloque o token em DUES_TOKEN e tente:",
  "api.guide.script.docs":
    "Cada chamada que um token pode fazer está descrita no arquivo OpenAPI abaixo.",
  "api.guide.iphone.url": "URL:",
  "api.reference": "Referência",
  "api.openapi": "OpenAPI",
  "api.openapiHint":
    "Cada operação que um token pode chamar, com entrada e saída.",
  "api.guideFile": "llms.txt",
  "api.guideFileHint": "Um guia curto para agentes: como conectar e as regras.",
  "api.copyUrl": "Copiar endereço",
  "api.copySnippet": "Copiar",
  "api.client.chat": "claude.ai e ChatGPT",
  "api.guide.claude.token":
    "Em uma máquina sem navegador, coloque um token em DUES_TOKEN e adicione o Dues assim:",
  "api.guide.codex.login": "Entre no Dues no navegador que abrir:",
  "api.guide.codex.token":
    "Em uma máquina sem navegador, coloque um token em DUES_TOKEN e adicione o Dues assim:",
  "api.guide.cursor.token":
    "Para usar um token, coloque-o em DUES_TOKEN e adicione isto ao lado de “url”:",
  "api.guide.chat.public":
    "O claude.ai e o ChatGPT se conectam a partir dos próprios servidores, então o Dues precisa de um endereço público com HTTPS.",
  "api.guide.chat.notPublic":
    "O claude.ai e o ChatGPT se conectam a partir dos próprios servidores e não alcançam {origin}. Para eles, o Dues precisa de um endereço público com HTTPS.",
  "api.guide.chat.add":
    "Adicione um conector personalizado com esta URL: no claude.ai, em Settings → Connectors; no ChatGPT, em Settings → Apps com o modo de desenvolvedor ativado.",
  "api.guide.chat.signIn":
    "Entre no Dues quando for pedido e escolha o espaço que ele poderá usar.",
  "api.apps": "Apps conectados",
  "api.appsHint":
    "Apps conectados a {workspace}. Cada um age como a pessoa que o conectou.",
  "api.appsNone": "Nenhum app conectado",
  "api.appsNoneHint": "Adicione o Dues a um cliente MCP pelo endereço e entre.",
  "api.appUnnamed": "App sem nome",
  "api.appBy": "conectado por {name}",
  "api.appByYou": "conectado por você",
  "api.appRevoke": "Desconectar",
  "api.appRevokeFor": "Desconectar {name}",
  "api.appRevokeTitle": "Desconectar “{name}”?",
  "api.appRevokeHint":
    "Ele perde na hora o acesso a este espaço. Para usá-lo de novo, conecte-o outra vez pelo app.",
  "api.appRevoked": "“{name}” desconectado",
  "oauth.title": "Conectar um app",
  "oauth.subtitle":
    "Ele vai agir em seu nome em um espaço, com o acesso que você escolher.",
  "oauth.unnamed": "App sem nome",
  "oauth.unverified": "nome não verificado",
  "oauth.publishedAt": "Publicado em {host}",
  "oauth.returnsTo": "Volta para",
  "oauth.workspace": "Espaço",
  "oauth.viewerOnly":
    "Você só pode visualizar este espaço, então o app só poderá lê-lo.",
  "oauth.noWorkspace": "Você ainda não tem um espaço para conectar.",
  "oauth.noAccess":
    "Seu papel não permite o que este app pede em nenhum dos seus espaços.",
  "oauth.noScopes":
    "O Dues não consegue oferecer o acesso que este app pede. Cancele, confira as configurações do app e conecte de novo.",
  "oauth.deny": "Cancelar",
  "oauth.allow": "Permitir",
  "oauth.signedInAs":
    "Conectado como {name}. Você pode desconectar o app a qualquer momento em Configurações → API e agentes.",
  "oauth.returning":
    "Levando você de volta para {host}. Se nada acontecer, volte ao app por conta própria.",
  "oauth.denied": "O app não foi conectado. Você pode fechar esta aba.",
  "oauth.error.title": "Não foi possível conectar o app",
  "oauth.error.invalid":
    "O app enviou uma solicitação que o Dues não pode aceitar. Comece a conexão de novo pelo app e confira se ele usa o endereço que termina em /mcp.",
  "oauth.error.expired":
    "Esta solicitação expirou. Comece a conexão de novo pelo app.",
  "oauth.error.switched":
    "Outra pessoa entrou no Dues neste navegador depois que esta página foi aberta, então nada foi permitido. Comece a conexão de novo pelo app.",
  "oauth.error.unavailable":
    "O Dues não respondeu. Confira sua conexão e comece de novo pelo app.",
  "oauth.error.failed":
    "Não foi possível conectar o app. Tente de novo ou comece outra vez pelo app.",
  "oauth.openDues": "Abrir o Dues",
  "settings.section.api": "API e agentes",
  "settings.section.apiHint":
    "Deixe o Claude, o Codex, o Cursor ou um script lerem e preencherem este espaço de trabalho.",
  "agents.statementsMoved":
    "Tokens para enviar extratos de um celular ou script estão em",
  "settings.section.notifications": "Notificações",
  "settings.section.notificationsHint":
    "Lembretes de renovação no seu celular e computador.",
  "notify.unavailable":
    "As notificações estão desativadas neste servidor. O administrador pode ativá-las (DUES_PUSH).",
  "notify.thisDevice": "Este dispositivo",
  "notify.onTitle": "Os lembretes estão ativos",
  "notify.onHint": "Este dispositivo recebe seus lembretes de renovação.",
  "notify.offTitle": "Os lembretes estão desativados",
  "notify.offHint": "Ative-os para saber das renovações antes que aconteçam.",
  "notify.turnOn": "Ativar",
  "notify.turnOff": "Desativar",
  "notify.turnedOn": "Lembretes ativados para este dispositivo",
  "notify.turnedOff": "Lembretes desativados para este dispositivo",
  "notify.enableFailed":
    "Não foi possível ativar os lembretes neste navegador. Tente de novo.",
  "notify.test": "Enviar um teste",
  "notify.testShort": "Testar",
  "notify.testSent": "Teste enviado. Deve chegar em segundos.",
  "notify.testFailed": "O serviço de push não aceitou o teste",
  "notify.testGone":
    "Este dispositivo não aceita mais notificações. Ative-as de novo nele.",
  "notify.insecure":
    "As notificações exigem uma conexão segura. Abra o Dues no endereço https://.",
  "notify.unsupported":
    "Este navegador não recebe notificações. Chrome, Edge, Firefox e Safari recebem.",
  "notify.denied":
    "As notificações estão bloqueadas para o Dues. Permita-as nas configurações do navegador para este site e recarregue.",
  "notify.deniedIos":
    "As notificações estão bloqueadas para o Dues. Permita em Ajustes → Notificações → Dues.",
  "notify.install.title": "Adicione o Dues à Tela de Início",
  "notify.install.hint":
    "No iPhone e no iPad, os lembretes chegam no app Dues na Tela de Início.",
  "notify.install.share": "No Safari, toque em Compartilhar",
  "notify.install.add": "Escolha Adicionar à Tela de Início",
  "notify.install.open": "Abra o Dues pela Tela de Início e ative os lembretes",
  "notify.reminders": "Lembretes",
  "notify.remindersHint":
    "Um resumo por dia, só quando algo está vencendo. Nada é dito duas vezes.",
  "notify.ahead": "Avisar antes",
  "notify.aheadHint": "Antes de cada renovação.",
  "notify.ahead.none": "Não",
  "notify.ahead.days":
    "{count, plural, one {# dia} many {# dias} other {# dias}}",
  "notify.onTheDay": "No dia",
  "notify.onTheDayHint": "Quando uma renovação vence hoje.",
  "notify.overdue": "Renovações atrasadas",
  "notify.overdueHint":
    "Uma vez, quando um período terminou e ainda não há renovação registrada.",
  "notify.time": "Horário",
  "notify.timeHint":
    "Quando o resumo chega. “Igual ao dispositivo” usa o fuso do celular ou computador com lembretes em que você abriu o Dues por último.",
  "notify.details": "Nomes e valores",
  "notify.detailsHint":
    "Mostrados na tela de bloqueio. Desligado: “Dues · 2 renovações em breve”.",
  "notify.workspaces": "Espaços de trabalho",
  "notify.workspacesHint":
    "Sobre quais espaços de trabalho você recebe avisos.",
  "notify.devices": "Dispositivos",
  "notify.devicesHint":
    "Para onde vão seus lembretes. Sair em um dispositivo os interrompe nele.",
  "notify.remove": "Remover",
  "notify.deviceRemoved": "Dispositivo removido",
  "notify.addedOn": "Adicionado em {date}",
  "notify.lastDelivered": "entregue por último {when}",
  "notify.failing":
    "{count, plural, =1 {A última entrega falhou} one {# entrega falhou} many {# entregas falharam} other {# entregas falharam}}",
  "notify.pushOff":
    "As notificações push estão desativadas neste servidor. Os canais abaixo continuam funcionando.",
  "channels.title": "Canais",
  "channels.hint":
    "O mesmo resumo diário no ntfy, Telegram, Home Assistant ou qualquer webhook. Funciona sem HTTPS e em qualquer navegador.",
  "channels.add": "Adicionar canal",
  "channels.addTitle": "Adicionar um canal",
  "channels.addHint":
    "O Dues envia seu resumo diário aqui, no horário definido em Lembretes. Nada mais.",
  "channels.editTitle": "Editar {name}",
  "channels.addSubmit": "Adicionar e enviar um teste",
  "channels.saveTurnOn": "Salvar e ativar",
  "channels.kind": "Para onde",
  "channels.kind.ntfy": "ntfy",
  "channels.kind.ntfyHint": "O app ntfy, no ntfy.sh ou no seu próprio servidor",
  "channels.kind.telegram": "Telegram",
  "channels.kind.telegramHint": "Uma mensagem do seu próprio bot",
  "channels.kind.homeassistant": "Home Assistant",
  "channels.kind.homeassistantHint": "Disparar uma automação em casa",
  "channels.kind.webhook": "Webhook",
  "channels.kind.webhookHint":
    "JSON assinado para n8n, Zapier ou seu próprio código",
  "channels.name": "Nome",
  "channels.savedSecret": "Salvo. Deixe vazio para manter.",
  "channels.privacyDetails":
    "{count, plural, one {Lembretes de # espaço de trabalho} many {Lembretes de # espaços de trabalho} other {Lembretes de # espaços de trabalho}}, com nomes de serviços e valores, irão para {service}. Desative “Nomes e valores” em Lembretes para enviar só uma contagem.",
  "channels.privacyQuiet":
    "Só quantas renovações estão vencendo vai para {service}: “Nomes e valores” está desativado.",
  "channels.test": "Testar",
  "channels.sendTest": "Enviar um teste",
  "channels.testSent": "Teste enviado",
  "channels.testFailed": "O teste não passou",
  "channels.addedTested": "Canal adicionado. Um teste está a caminho.",
  "channels.addedFailed": "Canal adicionado, mas o teste não passou",
  "channels.toggle": "Enviar lembretes para {name}",
  "channels.optionsFor": "Opções de {name}",
  "channels.edit": "Editar",
  "channels.remove": "Remover",
  "channels.removeTitle": "Remover {name}?",
  "channels.removeHint":
    "Os lembretes deixam de ir para lá. Os tokens dele são excluídos.",
  "channels.removed": "{name} removido",
  "channels.rotate": "Novo segredo de assinatura",
  "channels.rotateTitle": "Criar um novo segredo de assinatura?",
  "channels.rotateHint":
    "O antigo deixa de funcionar na hora: atualize o receptor com o novo.",
  "channels.secretTitle": "Segredo de assinatura",
  "channels.secretHint":
    "Ele é mostrado só uma vez. O receptor verifica o cabeçalho webhook-signature com ele (Standard Webhooks).",
  "channels.copySecret": "Copiar segredo de assinatura",
  "channels.reenter":
    "O servidor não consegue mais ler o que foi salvo para este canal. Informe de novo o endereço, token ou tópico.",
  "channels.changedElsewhere":
    "Este canal foi alterado nesse meio-tempo. Abra de novo para editar.",
  "channels.attention": "Precisa de atenção",
  "channels.off": "Desativado",
  "channels.lastSent": "Enviado por último {when}",
  "channels.neverSent": "Nada enviado ainda",
  "channels.paused.failing":
    "Pausado após falhas repetidas. Corrija as configurações e ative.",
  "channels.paused.reset":
    "Pausado por segurança da conta. Ative só se reconhecer e confiar neste destino.",
  "channels.paused.secrets":
    "O token não pode mais ser lido no servidor. Ative para informá-lo de novo.",
  "channels.error.unauthorized": "O token ou a senha foi recusado",
  "channels.error.forbidden": "Não é permitido publicar lá",
  "channels.error.not_found":
    "Não encontrado: confira o endereço, tópico ou chat",
  "channels.error.rejected": "O serviço recusou a mensagem ({status})",
  "channels.error.rate_limited": "Muitas mensagens: nova tentativa mais tarde",
  "channels.error.server_error": "O serviço teve um problema ({status})",
  "channels.error.network": "Não foi possível conectar",
  "channels.error.timeout": "Sem resposta a tempo",
  "channels.error.private_address":
    "Em uma rede privada: o administrador do servidor pode liberar com DUES_CHANNEL_PRIVATE_NETWORKS",
  "channels.error.insecure": "Use https para um endereço na internet",
  "channels.error.redirect":
    "O endereço redireciona para outro lugar: use o endereço final",
  "channels.error.secrets_unreadable": "O token salvo não pode ser lido",
  "channels.error.conflict": "O bot é usado por outra coisa",
  "channels.ntfy.server": "Servidor",
  "channels.ntfy.serverHint": "ntfy.sh, ou o endereço do seu próprio ntfy.",
  "channels.ntfy.topic": "Tópico",
  "channels.ntfy.topicHint": "Inscreva-se neste tópico no app ntfy.",
  "channels.ntfy.topicPublicHint":
    "No ntfy.sh, qualquer pessoa que conheça um tópico pode lê-lo: mantenha este nome longo e aleatório. Inscreva-se nele no app ntfy.",
  "channels.ntfy.generate": "Novo nome",
  "channels.ntfy.token": "Token de acesso",
  "channels.ntfy.tokenHint":
    "Só para um servidor ou tópico que precise: tk_… da sua conta ntfy, ou usuário:senha.",
  "channels.ntfy.removeToken": "Remover",
  "channels.ntfy.priority": "Prioridade",
  "channels.ntfy.priority.1": "Mín.",
  "channels.ntfy.priority.2": "Baixa",
  "channels.ntfy.priority.3": "Padrão",
  "channels.ntfy.priority.4": "Alta",
  "channels.ntfy.priority.5": "Máx.",
  "channels.ntfy.markdown": "Markdown",
  "channels.telegram.token": "Token do bot",
  "channels.telegram.tokenHint":
    "Crie um bot com o @BotFather e cole o token que ele der. Ele fica no servidor.",
  "channels.telegram.chat": "Chat",
  "channels.telegram.chatHint":
    "Envie /start para seu bot (ou adicione-o a um grupo) e pressione Localizar.",
  "channels.telegram.find": "Localizar",
  "channels.telegram.pick":
    "Chats que escreveram para @{bot} recentemente. Escolha um.",
  "channels.telegram.none":
    "@{bot} não tem mensagens do último dia. Envie /start e pressione Localizar de novo.",
  "channels.telegram.lookupFailed": "Não foi possível consultar o Telegram",
  "channels.telegram.webhookSet":
    "Este bot tem um webhook definido, então as mensagens dele vão para outro lugar. Use um bot só para o Dues.",
  "channels.telegram.type.private": "Privado",
  "channels.telegram.type.group": "Grupo",
  "channels.telegram.type.supergroup": "Grupo",
  "channels.telegram.type.channel": "Canal",
  "channels.telegram.thread": "ID do tópico",
  "channels.telegram.threadHint":
    "Opcional, para um tópico em um grupo de fórum.",
  "channels.ha.url": "Endereço do webhook",
  "channels.ha.urlHint":
    "De uma automação com gatilho Webhook: …/api/webhook/<id>. O Home Assistant responde OK até para um id desconhecido, então confira se a automação rodou após o teste. Se o Dues não estiver na sua rede doméstica, use um cloudhook do Nabu Casa ou desative “Acessível apenas pela rede local”.",
  "channels.ha.example": "Exemplo de automação",
  "channels.webhook.url": "Endereço",
  "channels.webhook.urlHint":
    "O Dues envia um POST com JSON. Endereços na internet precisam usar https.",
  "channels.webhook.secret": "Segredo de assinatura",
  "channels.webhook.secretHint":
    "Deixe vazio para que um seja criado. Ou cole seu próprio segredo whsec_….",
  "channels.webhook.example": "O que o Dues envia",
  "calendar.title": "Calendário",
  "calendar.hint":
    "Renovações no Apple Calendar, Google Calendar, Outlook ou qualquer app que assine um endereço de calendário.",
  "calendar.unavailable":
    "As assinaturas de calendário não estão disponíveis aqui.",
  "calendar.off": "Nenhum link de calendário",
  "calendar.issued": "Link criado em {date}",
  "calendar.notFetched": "ainda não buscado",
  "calendar.fetched": "buscado por último por {client} {when}",
  "calendar.client.apple": "Apple Calendar",
  "calendar.client.google": "Google Calendar",
  "calendar.client.microsoft": "Outlook",
  "calendar.client.fastmail": "Fastmail",
  "calendar.client.thunderbird": "Thunderbird",
  "calendar.client.other": "Um app de calendário",
  "calendar.create": "Criar link",
  "calendar.created": "Link de calendário criado",
  "calendar.options": "Opções do link de calendário",
  "calendar.reissue": "Emitir novo link",
  "calendar.reissueTitle": "Emitir um novo link de calendário?",
  "calendar.reissueText":
    "O link atual deixa de funcionar na hora, em todo app de calendário que o usa. Assine de novo com o novo.",
  "calendar.reissued": "Novo link de calendário criado",
  "calendar.turnOff": "Desativar",
  "calendar.turnOffTitle": "Desativar o link de calendário?",
  "calendar.turnOffText":
    "Os apps de calendário param de receber atualizações, mas mantêm a última cópia: remova o calendário lá também.",
  "calendar.turnedOff": "Link de calendário desativado",
  "calendar.amounts": "Valores",
  "calendar.amountsHint": "Nos títulos e notas dos eventos.",
  "calendar.language": "Idioma",
  "calendar.savedLater":
    "Salvo. Os apps de calendário pegam na próxima atualização.",
  "calendar.apple": "Apple Calendar",
  "calendar.google": "Google Calendar",
  "calendar.outlook": "Outlook",
  "calendar.outlookPersonal": "Outlook.com",
  "calendar.outlookWork": "Microsoft 365 (trabalho ou estudo)",
  "calendar.copy": "Copiar link",
  "calendar.googleCopied": "Link copiado",
  "calendar.copyFailed":
    "Não foi possível copiar o link. Copie à mão e cole no Google Calendar.",
  "calendar.googlePaste":
    "No Google Calendar, cole em “URL do calendário” e escolha Adicionar calendário.",
  "calendar.shownOnce":
    "Mostrado uma vez. Guarde no gerenciador de senhas se for adicioná-lo a mais apps: emitir outro o substitui em todos.",
  "calendar.done": "Concluir",
  "calendar.local":
    "Google, Outlook, Fastmail e iCloud buscam calendários dos próprios servidores e não alcançam {host}. O Apple Calendar em um Mac (No Meu Mac) ou um iPhone nesta rede alcançam.",
  "calendar.insecure":
    "{host} não está em https: o link viaja sem criptografia, e Google e Outlook podem recusá-lo.",
  "calendar.howTitle": "Vale saber",
  "calendar.how.overview":
    "Uma visão geral, não um alarme: os lembretes vêm desta página. Cada assinatura mostra a próxima renovação; as registradas ficam no dia por um mês.",
  "calendar.how.refresh":
    "O Apple Calendar verifica a cada poucas horas. Google Calendar e Outlook podem levar um dia ou mais, então mudanças aparecem lá com atraso.",
  "calendar.how.public":
    "Google, Outlook, Fastmail e Apple Calendar no iCloud buscam o link dos próprios servidores: o Dues precisa ser acessível pela internet. No Meu Mac e um iPhone também funcionam em uma rede doméstica.",
  "calendar.how.privacy":
    "O link é uma senha para este calendário. O app de calendário e o provedor veem o que os eventos dizem: nomes, e valores se você ativá-los.",
  "install.title": "Instalar o app",
  "install.hint":
    "O Dues abre em sua própria janela, com lembretes de renovação.",
  "install.action": "Instalar",
  "install.done": "O Dues está instalado",
  "install.ios":
    "No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.",
  "install.macSafari": "No Safari, escolha Arquivo → Adicionar ao Dock.",
  "install.menu":
    "Use o menu do navegador: Instalar app, ou Adicionar à tela inicial.",
  "settings.section.security": "Conta",
  "settings.section.securityHint": "Seu perfil, como você entra e onde.",
  "settings.mode": "Modo",
  "settings.modeHint": "Sistema segue seu dispositivo.",
  "settings.effects": "Efeitos",
  "settings.effectsHint":
    "Seda animada e a marca flutuante na visão geral. Desligado economiza bateria.",
  "theme.forDark": "Tema escuro",
  "theme.forLight": "Tema claro",
  "theme.create": "Criar tema",
  "theme.edit": "Editar tema",
  "theme.import": "Importar tema",
  "theme.export": "Exportar",
  "theme.duplicate": "Duplicar",
  "theme.preview": "Prévia",
  "theme.contrastFailed": "Contraste insuficiente",
  "theme.contrastOk": "Verificações de contraste aprovadas",
  "theme.invalidFile": "Este não é um arquivo de tema válido do Dues",
  "theme.tooLarge": "Arquivos de tema são limitados a 16 KB",
  "theme.group.surfaces": "Superfícies",
  "theme.group.text": "Texto",
  "theme.group.accent": "Destaque",
  "theme.group.status": "Status",
  "theme.group.charts": "Gráficos",
  "theme.role.background": "Fundo",
  "theme.role.surface": "Superfície",
  "theme.role.raised": "Elevada",
  "theme.role.popover": "Menus",
  "theme.role.border": "Linhas",
  "theme.role.controlBorder": "Borda de controle",
  "theme.role.text": "Texto",
  "theme.role.secondaryText": "Texto secundário",
  "theme.role.mutedText": "Texto esmaecido",
  "theme.role.primary": "Botões",
  "theme.role.onPrimary": "Sobre botões",
  "theme.role.accent": "Destaque",
  "theme.role.onAccent": "Sobre destaque",
  "theme.role.focus": "Anel de foco",
  "theme.role.positive": "Positivo",
  "theme.role.negative": "Negativo",
  "theme.role.warning": "Aviso",
  "theme.role.chart1": "Gráfico 1",
  "theme.role.chart2": "Gráfico 2",
  "theme.role.chart3": "Gráfico 3",
  "theme.role.chart4": "Gráfico 4",
  "theme.role.chart5": "Gráfico 5",
  "catalog.search": "Comece por um serviço popular…",
  "catalog.none": "Não está no catálogo: preencha os campos abaixo.",
  "catalog.group": "Serviços populares",
  "nav.money": "Dinheiro",
  "money.title": "Dinheiro",
  "money.subtitle":
    "Cartões com que você paga e cobranças que alguém reembolsa.",
  "money.tab.reimbursements": "Reembolsos",
  "money.tab.methods": "Cartões e contas",
  "money.emptyTitle": "Acompanhe cobranças que alguém reembolsa",
  "money.emptyBody":
    "Adicione um pagador (pais, empregador, parceiro) e marque assinaturas ou pagamentos avulsos como reembolsados por ele. O Dues reúne o que pedir e acompanha o que voltou.",
  "money.addParty": "Adicionar pagador",
  "money.partyHint": "Solicitações em {currency}",
  "money.owed": "Solicitado, não pago",
  "money.gotPayback": "Recebido de volta",
  "money.paybackApplied":
    "{amount} aplicado a {count, plural, one {# solicitação} many {# solicitações} other {# solicitações}}",
  "money.amountReceived": "Recebido",
  "money.coversTitle": "O que ele cobre",
  "money.chosen": "Escolhido",
  "money.chooseAll": "Escolher todos",
  "money.openRequests": "Solicitações abertas",
  "money.paysAll": "pago por inteiro",
  "money.paysPart": "{amount} dela",
  "money.notReached": "não alcançado",
  "money.newRequest": "nova solicitação, paga",
  "money.newRequestPart": "nova solicitação, paga em parte",
  "money.notReachedHint":
    "Cobranças que o dinheiro não alcança ficam em “Ainda não solicitado”.",
  "money.withRefunds": "com estornos: {count}",
  "money.noRate": "sem taxa",
  "money.chooseWhat": "Escolha o que este dinheiro cobre.",
  "money.keepLeftover": "Manter {amount} — arredondamento ou presente",
  "money.keepLeftoverHint":
    "É mais do que você escolheu. Escolha mais acima se ele cobre outra coisa.",
  "money.staysOwed": "Ainda devido:",
  "money.alreadyPaid": "Já reembolsado",
  "money.partOf": "{amount} no total",
  "money.keptShort": "{amount} mantido",
  "money.undoPayback": "Desfazer este reembolso",
  "money.undoPaybackBody":
    "{amount} recebido em {date} deixará de contar para:",
  "money.undoRemovesRequest":
    "Se até lá a solicitação de {date} que ele criou não estiver compartilhada e nenhum outro dinheiro tiver vindo por ela, essa solicitação também sai e suas cobranças voltam para “Ainda não solicitado”.",
  "money.choiceChanged":
    "Algo escolhido foi pago ou solicitado nesse meio-tempo ({count}).",
  "money.dropGone": "Descartar",
  "money.undoKeepsShared":
    "A solicitação de {date} que ele criou permanece, porque um link a mostra ao pagador; ela ficará aberta de novo.",
  "money.undo": "Desfazer",
  "money.undoKept":
    "Incluindo {amount} que você manteve como arredondamento ou presente.",
  "money.paybackUndone": "Reembolso desfeito",
  "money.paybackUndoneKept":
    "Reembolso desfeito; a solicitação que ele criou permanece, pois está compartilhada ou foi paga de outra forma",
  "money.comingRenewals":
    "{count, plural, one {# renovação} many {# renovações} other {# renovações}} a caminho, a próxima em {date}:",
  "money.toRequest": "Ainda não solicitado",
  "money.requestCount": "Solicitação {count}",
  "money.nothingToRequest": "Nada novo para solicitar.",
  "money.requests": "Solicitações",
  "money.requestOf": "Solicitação de {date}",
  "money.items":
    "{count, plural, one {# cobrança} many {# cobranças} other {# cobranças}}",
  "money.settled": "Reembolsado",
  "money.outstanding": "Em aberto",
  "money.receivedOn": "Recebido em {date}",
  "money.markReceived": "Marcar como recebido",
  "money.received": "Recebido em",
  "money.copied": "Copiado",
  "money.shareTotal": "Total",
  "money.requested": "Solicitação criada",
  "money.notePlaceholder": "Transferência bancária, dinheiro…",
  "money.partyDialogHint": "Quem reembolsa parte das suas cobranças.",
  "money.partyNamePlaceholder": "Pais",
  "money.methodPlaceholder": "Cartão ou conta",
  "money.createMethod": "Adicionar “{name}”",
  "money.noMethod": "Não definido",
  "money.partyPlaceholder": "Ninguém",
  "money.createParty": "Adicionar pagador “{name}”",
  "money.archivedParties": "Arquivados",
  "money.partyArchived":
    "O pagador “{name}” está arquivado. Escolha-o em “Arquivados”.",
  "money.nameArchived": "Um pagador arquivado já se chama “{name}”.",
  "money.nameArchivedRename":
    "Um pagador arquivado já se chama “{name}”. Escolha outro nome.",
  "money.archivedPayers": "Pagadores arquivados · {count}",
  "money.restorePayer": "Restaurar {name}",
  "money.partyArchivedDone": "Pagador “{name}” arquivado",
  "money.partyRestored": "Pagador “{name}” restaurado",
  "money.partyArchivedBadge": "Arquivado",
  "money.methodArchivedBadge": "Arquivado",
  "money.methodArchived":
    "Este cartão ou conta está arquivado e não é oferecido para novas cobranças.",
  "money.noParty": "Ninguém",
  "money.paidWith": "Pago com",
  "money.reimbursedBy": "Reembolsado por",
  "money.defaultMethod": "Cartão padrão",
  "money.accountPartyHint":
    "Novas cobranças desta conta serão marcadas para solicitar.",
  "money.setMethod": "Cartão",
  "money.addMethod": "Adicionar cartão ou conta",
  "money.kindLabel": "Tipo",
  "money.institution": "Banco",
  "money.last4": "Últimos 4",
  "money.kind.card": "Cartão",
  "money.kind.bank": "Conta bancária",
  "money.kind.cash": "Dinheiro",
  "money.kind.wallet": "Carteira",
  "money.kind.crypto": "Cripto",
  "money.kind.other": "Outro",
  "money.payments":
    "{count, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}}",
  "money.allTimeShort": "tudo",
  "money.unknownMethod": "Cartão não definido",
  "money.unknownMethodHint":
    "{count, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}} sem cartão",
  "money.owesYou": "A receber de {name}",
  "money.requestedShort": "solicitado",
  "money.toRequestShort": "a solicitar",
  "settings.title": "Configurações",
  "settings.general": "Geral",
  "settings.reportingCurrency": "Moeda de referência",
  "settings.reportingCurrencyHint":
    "Totais e gráficos convertem cada pagamento pela taxa do dia.",
  "settings.timeZone": "Fuso horário",
  "settings.timeZoneHint": "Define o que “hoje” significa para as renovações.",
  "settings.appearance": "Aparência",
  "settings.rates": "Taxas de câmbio",
  "settings.ratesHint":
    "Banco da Rússia para RUB, Banco Central Europeu para outros pares. Atualizadas a cada 6 horas.",
  "settings.ratesSync": "Atualizar agora",
  "settings.ratesSynced": "Taxas atualizadas ({count} novas)",
  "settings.data": "Dados",
  "settings.exportHint":
    "Um backup JSON completo que você pode importar em qualquer instância do Dues.",
  "settings.importHint":
    "Importe um backup do Dues. Registros existentes são mantidos; nada é sobrescrito.",
  "settings.importPreview":
    "Vai adicionar {payments, plural, one {# pagamento} many {# pagamentos} other {# pagamentos}}, {accounts, plural, one {# conta} many {# contas} other {# contas}}, {services, plural, one {# serviço} many {# serviços} other {# serviços}}; {skipped} já presentes.",
  "settings.imported": "Importação concluída",
  "settings.importInvalid":
    "Alguns registros deste arquivo não podem ser importados.",
  "settings.security": "Segurança",
  "settings.changePassword": "Trocar senha",
  "settings.currentPassword": "Senha atual",
  "settings.newPassword": "Nova senha",
  "settings.passwordChanged":
    "Senha alterada. As outras sessões foram desconectadas.",
  "settings.signedInAs": "Conectado como {email}",
  "auth.signIn": "Entrar",
  "auth.email": "E-mail",
  "auth.password": "Senha",
  "auth.failed": "E-mail ou senha errados",
  "auth.welcome": "Boas-vindas de volta",
  "auth.welcomeHint": "Entre no seu registro.",
  "auth.withPasskey": "Entrar com uma chave de acesso",
  "auth.withPassword": "Entrar com senha",
  "auth.or": "ou",
  "auth.passkeyFailed":
    "A chave de acesso não foi aceita. Tente de novo ou use sua senha.",
  "auth.tooMany": "Muitas tentativas. Espere um minuto e tente de novo.",
  "auth.unavailable": "O servidor não respondeu. Tente de novo em um instante.",
  "security.profile": "Perfil",
  "security.profileHint": "Seu nome e o nome de usuário com que você entra.",
  "security.editProfile": "Editar perfil",
  "security.since": "desde {date}",
  "security.signIn": "Formas de entrar",
  "security.signInHint":
    "Uma chave de acesso entra com Face ID, Touch ID ou uma chave de segurança: nada para digitar, nada para phishing. Sua senha continua como alternativa.",
  "security.addPasskey": "Adicionar chave de acesso",
  "security.passkeyAdded": "Chave de acesso adicionada",
  "security.passkeyRemoved": "Chave de acesso removida",
  "security.passkeyAddFailed":
    "A chave de acesso não foi adicionada. Tente de novo.",
  "security.passkeyRemoveFailed":
    "A chave de acesso não foi removida. Tente de novo.",
  "security.passkeyRenamed": "Chave de acesso renomeada",
  "security.noPasskeysTitle": "Entre com Face ID ou Touch ID",
  "security.noPasskeys":
    "Adicione uma chave de acesso e dispense a senha. Seu gerenciador de senhas a sincroniza, então normalmente uma basta para todos os dispositivos.",
  "security.kind.synced": "Chave de acesso sincronizada",
  "security.kind.device": "Chave de acesso do dispositivo",
  "security.kind.securityKey": "Chave de segurança",
  "security.where.icloud":
    "Sincroniza entre seus dispositivos Apple via iCloud",
  "security.where.syncedWith": "Sincroniza com seus dispositivos via {name}",
  "security.where.synced": "Sincroniza com seus outros dispositivos",
  "security.where.device": "Fica no dispositivo em que foi criada",
  "security.where.securityKey": "Uma chave física que você conecta ou aproxima",
  "security.added": "Adicionada em {date}",
  "security.addedOn": "Adicionada em {date} em {device}",
  "security.lastUsed": "usada por último {when}",
  "security.lastUsedOn": "usada por último {when} em {device}",
  "security.neverUsed": "ainda não usada para entrar",
  "security.justNow": "agora mesmo",
  "security.optionsFor": "Opções de {name}",
  "security.rename": "Renomear",
  "security.renameTitle": "Renomear chave de acesso",
  "security.passkeyName": "Nome",
  "security.renameHint": "Só você vê. Deixe vazio para mostrar “{name}”.",
  "security.remove": "Remover",
  "security.removeTitle": "Remover “{name}”?",
  "security.removeSynced":
    "Você não entrará mais com ela em nenhum dos seus dispositivos. Sua senha e as outras chaves de acesso continuam funcionando.",
  "security.removeDevice":
    "Você não entrará mais com ela. Sua senha e as outras chaves de acesso continuam funcionando.",
  "security.removeManager":
    "Se seu gerenciador de senhas ainda a lista, exclua lá também.",
  "security.password": "Senha",
  "security.passwordChangedAt": "Alterada {when}",
  "security.noPassword": "Não definida",
  "security.change": "Trocar",
  "security.changePasswordHint":
    "Seu gerenciador de senhas pode sugerir uma forte.",
  "security.passwordRule": "Pelo menos 10 caracteres.",
  "security.passwordShort":
    "{count, plural, one {Falta # caractere} many {Faltam # caracteres} other {Faltam # caracteres}}.",
  "security.showPassword": "Mostrar senha",
  "security.hidePassword": "Ocultar senha",
  "security.signOutOthersToo": "Sair dos meus outros dispositivos",
  "security.signOutOthersTooHint":
    "Isso também pausa canais de lembrete e revoga links de calendário.",
  "security.passwordChangedOnly": "Senha alterada",
  "security.devices": "Onde você está conectado",
  "security.devicesHint":
    "Saia de qualquer dispositivo que não reconheça ou não use mais. Sua senha e chaves de acesso ficam como estão.",
  "security.thisDevice": "Este dispositivo",
  "security.activeNow": "Ativo agora",
  "security.active": "Ativo {when}",
  "security.signedInOn": "conectado em {date}",
  "security.method.password": "com uma senha",
  "security.method.passkey": "com uma chave de acesso",
  "security.method.passkeyNamed": "com {name}",
  "security.signOut": "Sair",
  "security.signedOut": "Você saiu em {device}",
  "security.signOutOthers": "Sair de todos os outros lugares",
  "security.signOutOthersShort": "Sair dos outros",
  "security.signOutOthersTitle": "Sair de todos os outros dispositivos?",
  "security.signOutOthersHint":
    "Sessões a encerrar: {count}. Este dispositivo permanece conectado. Canais de lembrete são pausados e links de calendário são revogados.",
  "security.signedOutOthers": "Você saiu dos seus outros dispositivos",
  "security.onlyThisDevice": "Você está conectado apenas neste dispositivo.",
  "security.placesApprox":
    "Os locais são aproximados, a partir do endereço IP.",
  "security.unknownDevice": "Dispositivo desconhecido",
  "security.app": "App Dues",
  "security.recovery": "Perdeu o acesso?",
  "security.recoveryHint":
    "No servidor, rode: dues-cli reset-password. Ele define uma nova senha, desconecta todas as sessões, remove todas as chaves de acesso da conta do Dues e interrompe seus tokens de automação e links pendentes.",
  "security.nudge":
    "Entre com Face ID ou Touch ID: adicione uma chave de acesso",
  "security.nudgeAction": "Adicionar chave de acesso",
  "setup.title": "Configurar o Dues",
  "setup.subtitle":
    "Crie a conta de proprietário. O cadastro público permanece fechado.",
  "setup.token": "Token de configuração",
  "setup.tokenWhere": "Onde está?",
  "setup.tokenTipTitle": "Imprima no seu servidor",
  "setup.tokenTipLead":
    "O Dues salvou um token de uso único na pasta de dados na primeira inicialização.",
  "setup.tokenLogHint":
    "Com outro DUES_DATA_DIR, o token fica naquela pasta; o log do servidor imprime o caminho.",
  "setup.copyCommand": "Copiar comando",
  "setup.name": "Seu nome",
  "setup.passwordHint": "Pelo menos 10 caracteres",
  "setup.timeZoneHint":
    "Detectado neste navegador. Define quando “hoje” começa para as renovações em todo o espaço de trabalho.",
  "setup.optional": "Opcional",
  "setup.workspace": "Espaço de trabalho",
  "setup.workspaceShared": "Compartilhado por todos nele",
  "setup.change": "Trocar",
  "setup.doneEditing": "Concluir",
  "setup.currency": "Moeda",
  "setup.create": "Criar conta",
  "setup.done": "Tudo pronto. Entre com sua nova conta.",
  "command.placeholder": "Digite um comando ou busque…",
  "command.empty": "Nenhum resultado.",
  "command.navigation": "Ir para",
  "command.actions": "Ações",
  "command.services": "Serviços",
  "command.recent": "Recentes",
  "command.preview": "Prévia",
  "command.emptyHint": "Tente outra palavra, um valor ou uma data.",
  "command.searching": "Buscando pagamentos…",
  "command.searchFailed":
    "Não foi possível buscar os pagamentos. Tente de novo em instantes.",
  "command.allPayments":
    "{count, plural, one {Mostrar o pagamento encontrado} many {Mostrar todos os # pagamentos encontrados} other {Mostrar todos os # pagamentos encontrados}}",
  "command.findWorkspace": "Encontrar um espaço de trabalho…",
  "command.findTheme": "Encontrar um tema…",
  "command.currentWorkspace": "Você está neste espaço de trabalho.",
  "command.recordSpending": "Registrar gasto",
  "command.requestPayback": "Pedir um reembolso",
  "command.switchWorkspace": "Trocar de espaço de trabalho",
  "command.changeTheme": "Mudar o tema",
  "command.showPayments": "Mostrar pagamentos",
  "command.perMonth": "Por mês",
  "command.nextRenewal": "Próxima renovação",
  "command.hint.move": "Mover",
  "command.hint.open": "Abrir",
  "command.hint.run": "Executar",
  "command.hint.choose": "Escolher",
  "command.hint.back": "Voltar",
  "command.about.overview":
    "Os gastos deste mês, as próximas renovações e o que devem a você.",
  "command.about.spending":
    "Lançamentos de cartão e conta por categoria, com orçamentos e importação de extratos.",
  "command.about.subscriptions":
    "Cada serviço que você paga, com plano, preço e próxima renovação.",
  "command.about.payments":
    "O registro completo de pagamentos, com busca e filtros.",
  "command.about.money":
    "Os reembolsos que devem a você e os cartões e contas com que você paga.",
  "command.about.methods":
    "Os cartões e contas com que você paga e o que passou por cada um.",
  "command.about.settings":
    "Região e moeda, notificações, pessoas, aparência e dados.",
  "command.about.search": "Abre Pagamentos com a busca “{q}”.",
  "command.do.addPayment":
    "Registre o pagamento de uma assinatura, uma compra avulsa, uma recarga ou um estorno.",
  "command.do.recordSpending":
    "Adicione um lançamento de cartão, dinheiro ou conta que não está em nenhum extrato importado.",
  "command.do.importStatement":
    "Leia um arquivo de extrato bancário e adicione os lançamentos a Gastos.",
  "command.do.addService":
    "Adicione um serviço que você paga, com ícone, categoria e período de carência.",
  "command.do.requestPayback":
    "Abre Reembolsos, onde as cobranças ainda não pedidas aguardam por pagador.",
  "command.do.switchWorkspace": "Abra outro espaço de trabalho nesta aba.",
  "command.do.changeTheme": "Claro, escuro ou o do sistema.",
  "command.do.toggleSidebar": "Mostrar ou ocultar a barra lateral.",
  "command.do.theme":
    "O Dues usa este tema independentemente do ajuste do sistema.",
  "command.do.systemTheme": "O Dues segue o ajuste claro ou escuro do sistema.",
  "common.today": "Hoje",
  "common.none": "—",
  "common.unknown": "Desconhecido",
  "common.loading": "Carregando…",
  "common.error": "Algo deu errado",
  "common.retry": "Tentar de novo",
  "common.optional": "opcional",
  "common.days": "{count, plural, one {# dia} many {# dias} other {# dias}}",
  "action.languageUnavailable":
    "Não foi possível carregar esse idioma. Recarregue a página para tentar de novo.",
  "action.reloadPage": "Recarregar página",

  "request.send": "Enviar",
  "request.more": "Mais ações",
  "request.sendTitle": "Enviar solicitação {number}",
  "request.sendHint": "{name} · faltam {amount}",
  "request.sendSettled": "{name} · reembolsada integralmente",
  "request.language": "Idioma",
  "request.languageHint": "Para a mensagem e o PDF. Fica salvo para {name}.",
  "request.languageViewer": "Para a mensagem e o PDF.",
  "request.link": "Link",
  "request.linkHint":
    "Abre sem login. Funciona enquanto a solicitação estiver aberta e por 90 dias após o reembolso.",
  "request.linkLive": "Funciona enquanto a solicitação estiver aberta",
  "request.linkUntil": "Funciona até {date}",
  "request.createLink": "Criar link",
  "request.copyLink": "Copiar link",
  "request.linkCopied": "Link copiado",
  "request.revokeLink": "Revogar link",
  "request.linkRevoked": "Link revogado",
  "request.linkEditorsOnly":
    "Só quem pode editar este espaço de trabalho pode criar links.",
  "request.oldLinks":
    "{count, plural, one {# link anterior ainda funciona e não pode ser copiado de novo.} many {# links anteriores ainda funcionam e não podem ser copiados de novo.} other {# links anteriores ainda funcionam e não podem ser copiados de novo.}}",
  "request.revokeOld": "Revogar",
  "request.message": "Mensagem",
  "request.includeLink": "Com o link",
  "request.linkAdded": "O link é incluído ao copiar.",
  "request.shareNeedsLink": "Crie o link acima para compartilhar a mensagem.",
  "request.copyMessage": "Copiar mensagem",
  "request.shareMessage": "Compartilhar",
  "request.pdfHint": "A4 · {language}",
  "request.downloadPdf": "Baixar PDF",
  "request.sharePdf": "Compartilhar PDF",
  "request.stillToPay": "Ainda a pagar",
  "request.notOpened": "Link ainda não aberto",
  "request.opened":
    "{count, plural, one {Aberto # vez} many {Aberto # vezes} other {Aberto # vezes}}",
  "request.lastOpened": "última vez {when}",
  "request.downloads":
    "{count, plural, one {# download do PDF} many {# downloads do PDF} other {# downloads do PDF}}",
  "request.linkOff": "Link revogado · {summary}",
  "request.activityTitle": "Atividade do link",
  "request.activityHint":
    "Aberturas e downloads do PDF por pessoas de fora deste espaço de trabalho. Os endereços ficam salvos por 30 dias; depois, só a cidade e o país.",
  "request.noActivity": "Ninguém abriu o link ainda.",
  "request.noLinkYet": "Esta solicitação ainda não tem link.",
  "request.eventView": "Abriu a solicitação",
  "request.eventPdf": "Baixou o PDF",
  "request.inApp": "no {app}",
  "request.linkNumber": "link {number}",
  "request.delete": "Excluir solicitação",
  "money.partyLanguage": "Idioma das solicitações",
  "money.partyLanguageAuto": "O mesmo do app",
  "money.paymentDetails": "Como reembolsar",
  "money.paymentDetailsHint": "Aparece nas solicitações e nos PDFs.",
  "money.paymentDetailsPlaceholder": "Chave Pix, conta ou telefone",
  "request.linkEnded": "Link expirado · {summary}",
  "request.openedAt": "Aberto pela última vez {when}",
  "form.price": "Preço",
  "form.chargedToCard": "Cobrado em {card}",
  "form.chargedRequired": "Informe o valor cobrado",
  "form.chargedLooking": "Buscando a cotação do dia…",
  "form.chargedEstimate":
    "Pela cotação do {source} ({date}). Se o banco cobrou outro valor, digite-o.",
  "form.chargedNoRate":
    "Não há cotação para este dia. Digite o valor do banco.",
  "form.chargedRate": "Cotação: 1 {from} = {rate} {to}",
  "fx.source.ecb": "BCE",
  "fx.source.cbr": "Banco da Rússia",
  "money.cardCurrency": "Moeda de cobrança",
  "money.cardCurrencyHint":
    "A moeda em que o banco cobra este cartão. Um preço em outra moeda fica guardado ao lado.",
  "money.cardCurrencyLinked":
    "O cartão está vinculado à conta “{name}” e cobra na moeda dela.",
  "money.currencyPick": "Escolha uma moeda",
  "money.currencyUnset": "moeda não definida",
  "money.multiCurrency": "Várias moedas",
  "money.charges":
    "{count, plural, one {# cobrança} many {# cobranças} other {# cobranças}}",
  "money.offCurrency":
    "{count, plural, one {# pagamento não está} many {# pagamentos não estão} other {# pagamentos não estão}} em {currency}, informe o que o banco cobrou",
  "payments.offCard":
    "Registrado em {currency}, mas o cartão cobra em {card}. Informe o que o banco cobrou.",
  "spending.paidFrom": "Cartão ou conta",
  "spending.cards": "Cartões",
  "spending.accounts": "Contas",
  "spending.chargedFrom": "Valor cobrado",
  "spending.creditedTo": "Valor creditado",
  "payments.offCardNote":
    "Registrado em {currency}, mas o cartão cobra em {card}.",
  "payments.enterCharge": "Informar a cobrança",
  "money.otherCurrencies":
    "Também há registros em moedas diferentes de {currency}",
  "matchReview.settles":
    "Ao salvar, o pagamento passa a ter a cobrança do banco, {charged}, em vez de {recorded}.",
  "settings.section.about": "Sobre",
  "settings.section.aboutHint": "Versão, licença e código-fonte.",
  "about.version": "Versão",
  "about.license": "Licença",
  "about.licenseHint":
    "Software livre: você pode executá-lo, estudá-lo, modificá-lo e compartilhá-lo.",
  "about.source": "Código-fonte",
  "about.sourceHint": "O código da versão que roda neste servidor.",
  "about.notices": "Software de terceiros",
  "about.noticesHint":
    "Licenças das bibliotecas, fontes e dados incluídos no Dues.",
  "about.noticesLink": "Ver licenças",
  "about.geonames":
    "Os nomes de cidades na busca de fusos horários vêm do GeoNames (CC BY 4.0).",
  "about.icons":
    "Os logotipos dos serviços vêm do Simple Icons e são marcas de seus proprietários.",
  "update.title": "Atualizações",
  "update.upToDate": "Em dia",
  "update.checked": "Verificado {when}",
  "update.notChecked": "Ainda não verificado",
  "update.check": "Verificar agora",
  "update.unreachable":
    "Não foi possível falar com o servidor de versões. A próxima verificação acontece sozinha.",
  "update.invalid":
    "O arquivo da versão não passou na verificação de assinatura e foi ignorado.",
  "update.checksOff":
    "A busca por atualizações está desligada neste servidor (DUES_UPDATE_CHECK=0).",
  "update.released": "Lançada em {date}",
  "update.security": "Segurança",
  "update.major": "Versão principal",
  "update.securityHint":
    "Esta versão corrige um problema de segurança. Atualize logo.",
  "update.notesAll": "Ver todas as notas",
  "update.notesLink": "Notas da versão",
  "update.action": "Atualizar para {version}",
  "update.blockedPath":
    "Só é possível atualizar para {version} a partir da {min}. Instale a {min} manualmente primeiro e depois atualize por aqui.",
  "update.blockedNode":
    "A {version} precisa do Node.js {node} ou mais recente. Instale-o no servidor e depois atualize por aqui.",
  "update.manualDocker":
    "Para atualizar, execute isto na pasta com o compose.yaml.",
  "update.manualSystemd":
    "Baixe a nova versão, descompacte e execute o deploy/install.sh dela como root.",
  "update.manualOther":
    "Este servidor foi instalado manualmente, então é atualizado do mesmo jeito.",
  "update.manualGuide": "Como atualizar",
  "update.copyCommand": "Copiar comando",
  "update.underway": "Atualizando para {version}",
  "update.showProgress": "Ver progresso",
  "update.problemRolledBack":
    "A atualização para {version} não passou na verificação, e a versão anterior foi restaurada.",
  "update.problemFailed":
    "A atualização para {version} não terminou e precisa de atenção.",
  "update.problemRefused":
    "A atualização para {version} não começou. Nada mudou no servidor.",
  "update.problemTidy":
    "{version} foi instalada, mas o atualizador não terminou de arrumar tudo.",
  "update.details": "Detalhes",
  "update.signal": "{version} está disponível",
  "update.signalSecurity": "Atualização de segurança {version} disponível",
  "update.confirmTitle": "Atualizar para {version}?",
  "update.confirmBody":
    "O Dues faz backup dos dados, instala a nova versão e reinicia. O servidor fica indisponível por cerca de um minuto, e todos que o usam perdem a conexão por um instante.",
  "update.confirmSafety":
    "Se a nova versão não passar na verificação, a versão anterior e os dados voltam sozinhos.",
  "update.confirmMajor":
    "Esta é uma nova versão principal. Li o que muda nas notas da versão.",
  "update.start": "Atualizar agora",
  "update.progressTitle": "Atualização para {version}",
  "update.step.download": "Baixar a nova versão",
  "update.step.stop": "Parar o servidor",
  "update.step.backup": "Fazer backup dos dados",
  "update.step.migrate": "Atualizar os bancos de dados",
  "update.step.start": "Iniciar a nova versão",
  "update.step.health": "Verificar se funciona",
  "update.status.waiting": "Aguardando o atualizador…",
  "update.status.waitingHint": "Ele costuma começar em poucos segundos.",
  "update.status.stalled": "O atualizador não recebeu o pedido.",
  "update.status.stalledDocker":
    "Verifique se o contêiner do atualizador está rodando: docker compose ps",
  "update.status.stalledSystemd":
    "Verifique o atualizador no servidor: systemctl status dues-update.path",
  "update.status.stalledOther":
    "Verifique se o atualizador está rodando no servidor.",
  "update.status.running": "Isso leva cerca de um minuto.",
  "update.status.runningHint":
    "Você pode fechar esta janela. A atualização continua.",
  "update.status.rollback": "Restaurando a versão anterior…",
  "update.status.rollbackHint":
    "Os dados voltam do backup feito antes da atualização.",
  "update.status.away": "Reiniciando…",
  "update.status.awayHint": "Esta página se reconecta sozinha.",
  "update.status.slow": "Está demorando mais que o normal.",
  "update.status.slowHint":
    "O log do servidor mostra o que o atualizador está fazendo.",
  "update.status.done": "Atualizado para {version}.",
  "update.status.doneHint": "Recarregando a página…",
  "update.status.rolledBack": "A nova versão não passou na verificação.",
  "update.status.rolledBackHint":
    "A versão anterior e os dados estão de volta.",
  "update.status.failed": "A atualização precisa de atenção.",
  "update.status.failedHint": "O servidor não voltou sozinho.",
  "update.status.refused": "A atualização não começou.",
  "update.status.refusedHint": "Nada mudou no servidor.",
  "update.backup": "Backup: {path}",
  "update.copyBackup": "Copiar caminho do backup",
  "update.newsTitle": "Atualizado para {version}",
  "update.serverUpdating": "O servidor está sendo atualizado. Reconectando…",
  "error.adminOnly": "Só um administrador do servidor pode fazer isso.",
  "error.updateGone":
    "Esta versão não está mais disponível. Verifique as atualizações de novo.",
  "error.updateBusy": "Já há uma atualização em andamento.",
  "error.updaterDown": "O atualizador não está rodando neste servidor.",
  "error.updateBlocked": "Esta versão não pode ser instalada por aqui.",
}

export default messages
