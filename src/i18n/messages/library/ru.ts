import type { Translation } from "../types";
import type en from "./en";

const ru: Translation<typeof en> = {
  "count.books": { one: "{count} книга", few: "{count} книги", many: "{count} книг", other: "{count} книги" },
  "count.articles": { one: "{count} статья", few: "{count} статьи", many: "{count} статей", other: "{count} статьи" },
  "count.topics": { one: "{count} тема", few: "{count} темы", many: "{count} тем", other: "{count} темы" },
  "count.files": { one: "{count} файл", few: "{count} файла", many: "{count} файлов", other: "{count} файла" },
  "count.marks": { one: "{count} отметка", few: "{count} отметки", many: "{count} отметок", other: "{count} отметки" },
  "count.observations": {
    one: "{count} наблюдение",
    few: "{count} наблюдения",
    many: "{count} наблюдений",
    other: "{count} наблюдения",
  },
  "count.messages": { one: "{count} сообщение", few: "{count} сообщения", many: "{count} сообщений", other: "{count} сообщения" },
  "count.conflictCopies": {
    one: "{count} конфликтная копия",
    few: "{count} конфликтные копии",
    many: "{count} конфликтных копий",
    other: "{count} конфликтной копии",
  },
  "count.booksAndArticles": "{books} и {articles}",

  "time.today": "сегодня",
  "time.yesterday": "вчера",
  "time.daysAgo": { one: "{count} день назад", few: "{count} дня назад", many: "{count} дней назад", other: "{count} дня назад" },
  "time.weeksAgo": {
    one: "{count} неделю назад",
    few: "{count} недели назад",
    many: "{count} недель назад",
    other: "{count} недели назад",
  },
  "time.monthsAgo": {
    one: "{count} месяц назад",
    few: "{count} месяца назад",
    many: "{count} месяцев назад",
    other: "{count} месяца назад",
  },
  "time.yearsAgo": { one: "{count} год назад", few: "{count} года назад", many: "{count} лет назад", other: "{count} года назад" },

  "header.lastRead": "последнее чтение {when}",

  "shelf.readPercent": "Прочитано {percent}%",
  "shelf.page": "Страница {page}",
  "shelf.notOpened": "Ещё не открыта",
  "shelf.noFiles": "Нет файлов",

  "deleteTitle": "Удалить «{name}»?",
  "deleteFailed": "Не удалось удалить «{name}»",

  "card.actionsFor": "Действия для {name}",
  "card.remove": "Убрать",
  "card.rename": "Переименовать",
  "card.delete": "Удалить",
  "card.retell": "Пересказать эту книгу…",
  "move.action": "Переместить в…",
  "move.title": "Переместить в",
  "move.here": "Здесь",
  "move.done": "Перемещено в «{topic}»",
  "move.failed": "Не удалось переместить.",

  "topics.eyebrow": "Ваши темы",
  "topics.title": "Темы",
  "topics.blurb": "Тема — это один вопрос и книги, которые вы читаете, чтобы на него ответить.",
  "topics.newTopicButton": "+ Новая тема",
  "topics.emptyTitle": "На полке пока пусто",
  "topics.emptyBlurb": "Тема — это один вопрос и книги, которые вы читаете, чтобы на него ответить. Сначала определите вопрос; PDF добавляются потом.",
  "topics.emptyAction": "Новая тема",
  "topics.createTitle": "Новая тема",
  "topics.createConfirm": "Создать",
  "topics.placeholder": "например: почему JIT работают быстро",
  "topics.renameTitle": "Переименовать тему",
  "topics.renameDescription": "Меняется только название. Список для чтения остаётся прежним.",
  "topics.renameConfirm": "Сохранить",

  "materials.emptyTitle": "В этой теме пока нет книг",
  "materials.emptyBlurb": "Добавьте книги, которые хотите прочитать по этому вопросу. Они читаются там, где лежат; ничего не копируется и не перемещается.",
  "materials.addBook": "Добавить книгу",
  "materials.savedArticlesHeading": "Сохранённые статьи",
  "materials.removeArticleTitle": "Убрать «{title}»?",
  "materials.removeArticleDescription": "Статья исчезнет из сохранённых. Сохранив её снова из сводки, вы вернёте её обратно.",
  "materials.removeArticleAction": "Убрать",
  "materials.deleteBookTitle": "Удалить «{title}»?",
  "materials.deleteBookDescription": "Удалить эту книгу и всё, что с ней связано? Ваши заметки о себе сохранятся.",
  "materials.deleteArticleDescription":
    "Удалить эту статью и всё, что с ней связано, на всех устройствах? Ваши собственные заметки сохранятся.",
  "materials.deleteBookAction": "Удалить",

  "screen.backToTopics": "‹ Все темы",
  "screen.addBook": "+ Добавить книгу",
  "screen.backToTopicLabel": "Назад к теме",
  "screen.deleteBookFailed": "Не удалось удалить книгу",
  "screen.removeArticleFailed": "Не удалось убрать статью",

  "topicDelete.onlyCaption": "Только в этой теме",
  "topicDelete.description": "Тема исчезнет на всех устройствах вместе с пересказами, выступлениями и репетициями, сделанными в ней.",
  "topicDelete.articlesMoveNote": "Сохранённые здесь статьи переместятся в «Позже».",
  "topicDelete.sharedOneBook": "Одна книга также числится в другой теме и останется там.",
  "topicDelete.sharedOneArticle": "Одна статья также числится в другой теме и останется там.",
  "topicDelete.sharedMany": "{tally} также числятся в других темах и останутся там.",
  "topicDelete.goesOneBook":
    "Этой книги нет в других темах, и она будет удалена вместе с темой. Чтобы сохранить её, сначала переместите её в другую тему («Переместить в…»).",
  "topicDelete.goesOneArticle":
    "Этой статьи нет в других темах, и она будет удалена вместе с темой. Чтобы сохранить её, сначала переместите её в другую тему («Переместить в…»).",
  "topicDelete.goesMany":
    "Всё перечисленное ({tally}) есть только в этой теме и будет удалено вместе с ней. Чтобы что-то сохранить, сначала переместите это в другую тему («Переместить в…»).",
  "topicDelete.action": "Удалить",
  "topicDelete.actionOneBook": "Удалить тему и книгу",
  "topicDelete.actionOneArticle": "Удалить тему и статью",
  "topicDelete.actionAll": {
    one: "Удалить тему и весь {count} элемент",
    few: "Удалить тему и все {count} элемента",
    many: "Удалить тему и все {count} элементов",
    other: "Удалить тему и все {count} элемента",
  },
  "topicDelete.doneNone": "«{name}» удалена",
  "topicDelete.doneOne": "«{name}» и {tally} удалены",
  "topicDelete.doneMany": "«{name}», {tally} удалены",
  "topicDelete.kindArticle": "Статья",

  "rehearsal.goneError": "Этой репетиции больше нет",
  "rehearsal.noTalkError": "Этому выступлению нечего репетировать",
  "rehearsal.openFailed": "Не удалось открыть репетицию",
  "rehearsal.emptyBlurb":
    "Здесь пока нечего репетировать. Выступление появится здесь, как только пересказ его подготовит, а каждый прогон сохраняется, чтобы следующему было с чем сравнить.",
  "rehearsal.howItWent": "Как прошло",
  "rehearsal.rehearseButton": "Репетировать",
  "rehearsal.deleteMenuItem": "Удалить эту репетицию",
  "rehearsal.deleteDescription":
    "Все прогоны этого выступления исчезнут вместе с ней. Само выступление останется на месте, и вы сможете отрепетировать его снова из пересказа.",

  "retell.startFailed": "Не удалось начать пересказ",
  "retell.emptyBlurb":
    "Пересказов пока нет. Пересказ — это то, что вы готовите рассказать на основе прочитанного здесь: вы проходите его с ИИ по главам, и в результате получается план выступления.",
  "retell.newRetellButton": "Новый пересказ",
  "retell.deleteMenuItem": "Удалить этот пересказ",
  "retell.deleteDescription":
    "Пересказ исчезнет вместе с утверждённым планом и всеми репетициями его выступления. Книги, отметки и заметки в них не пострадают.",
  "retell.pickDescription": "Пересказ готовится по главам: вы проходите прочитанное и решаете, что оно даёт. Выберите, о чём он будет.",
  "retell.noCandidates": "Пока нечего пересказывать — сначала откройте книгу в этой теме.",
  "retell.cancel": "Отмена",
  "retell.start": "Начать",

  "loading": "Загрузка…",

  "observations.heading": "Наблюдения ИИ",
  "observations.lastDistilled": "Последняя обработка {date}",
  "observations.noDistillation": "Обработка ещё не запускалась.",
  "observations.empty": "Пока ничего не замечено. Наблюдения формируются по окончании разговора.",
  "observations.footer": "Наблюдения ведёт ИИ. Если что-то не так, скажите об этом в разговоре.",
  "observations.aboutYou": "О вас",
  "observations.lastSupported": "последнее подтверждение {date}",
  "observations.fromEvidence": "на основе: {evidence}",
  "observations.updated": "обновлено {date}",
  "observations.evidenceLabel": "Основание:",
  "observations.evidenceAnnotation": "заметка {id}",
  "observations.evidenceMessage": "сообщение {id}",
  "observations.conflictNotice":
    "{copies} из синхронизации. Два устройства изменили одно и то же наблюдение; проигравшая версия сохранена рядом.",
  "observations.conflictUnreadable": "(эту копию не удалось прочитать; откройте файл, чтобы увидеть)",
  "observations.typeReadingPosition": "позиция чтения",
  "observations.typeStuckPoint": "затруднение",
  "observations.typeCannotExplain": "не может объяснить",
  "observations.typeCanExplain": "может объяснить",
  "observations.typeUnderstoodConcept": "понятая идея",
  "observations.typeBelief": "мнение",
  "observations.typeCorrection": "исправление",

  "statement.youSaid": "Вы сказали",
  "statement.concluded": "Сделан вывод",
  "statement.evidenceBoth": "{observations}, {messages}",
  "statement.kindProfile": "профиль",
  "statement.kindConcern": "пожелание",
  "statement.kindKnown": "знания",

  "section.navLabel": "Тема",
  "section.materials": "Материалы",
  "section.retell": "Пересказ",
  "section.rehearsal": "Репетиция",
  "section.observations": "Наблюдения ИИ",

  "savedArticle.backDefault": "Тема",
  "savedArticle.summaryOnlyNote": "Полный текст этой статьи так и не был получен. Ниже — только краткое изложение.",
  "savedArticle.noBody": "К этой статье не сохранён текст.",
};

export default ru;
