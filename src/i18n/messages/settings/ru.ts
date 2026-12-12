import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "Настройки",
  eyebrow: "Предпочтения",
  done: "Готово",
  back: "Назад",
  "tab.account": "ИИ и синхронизация",
  "tab.features": "Функции",
  "tab.optional": "Дополнительно",
  "tab.experiments": "Experiments",
  connected: "Подключено",
  save: "Сохранить",
  signOut: "Выйти",
  apiKey: "API-ключ",

  "thinking.off": "Выкл.",
  "thinking.low": "Низкий",
  "thinking.medium": "Средний",
  "thinking.high": "Высокий",

  "account.providers": "Провайдеры",
  "account.signInWith": "Войти через {name}",
  "account.defaultConversation": "Разговор по умолчанию",
  "account.connectFirst": "Подключите провайдера выше, чтобы выбрать значение по умолчанию.",
  "account.provider": "Провайдер",
  "account.model": "Модель",
  "account.select": "Выберите…",
  "account.contextHint":
    "Число рядом с моделью — её контекстное окно. Приложение помещает в него книгу целиком; если окно меньше, ответ урезает материал, чтобы уместиться, и сообщает, что именно убрал.",
  "account.everydayModel": "Модель для рутины",
  "account.sameAsChat": "Как для чата",
  "account.everydayHint":
    "Рутинная работа выполняется здесь, а не на модели выше: подготовка к урокам и упорядочивание того, что приложение помнит о вас. Её никто не ждёт, так что более дешёвая модель ничего вам не стоит; какие задачи к ней относятся, решает приложение, а не эта настройка. Используется провайдер, выбранный выше.",
  "account.voiceFront": "Голосовой звонок",
  "account.voiceFrontAuto": "Авто",
  "account.voiceFrontHint":
    "В автоматическом режиме используется GPT-6.3 Astra (OpenAI), если эта модель выбрана для чата. В остальных случаях выбирается быстрая модель. Во время звонка с Astra поддерживаемые устройства отправляют в OpenAI запись каждой реплики, а при чтении ещё и выделенный текст и отрывки, видимые на экране. Если аудио не отправляется, используется локальная расшифровка.",
  "account.thinking": "Рассуждение",
  "account.chat": "Чат",
  "account.lessonPrep": "Подготовка к уроку",
  "account.thinkingHint":
    "Адаптивные модели сами решают для каждого вопроса, сколько на самом деле думать; выше — глубже, но медленнее.",
  "account.sync": "Синхронизация",

  "oauth.signInFailed": "Не удалось войти",
  "oauth.openFailed": "Не удалось открыть страницу входа",
  "oauth.invalidCode": "Неверный код",
  "oauth.pasteHint":
    "После входа скопируйте адресную строку (адрес localhost, который не загружается) и вставьте сюда.",
  "oauth.opening": "Открываем страницу входа…",
  "oauth.completeInBrowser": "Завершите авторизацию в браузере…",
  "oauth.withCode": "Войти с кодом",
  "oauth.pastePlaceholder": "Вставьте код или адрес входа",
  "oauth.submit": "Отправить",
  "oauth.signsOutOthers": "Вход здесь завершает сеанс у других провайдеров.",
  "oauth.requestingCode": "Запрашиваем код входа…",
  "oauth.openPage": "Открыть страницу входа",
  "oauth.enterCode": "Введите этот код на {url}. Ожидание авторизации…",
  "oauth.cancel": "Отмена",
  "oauth.pasteInstead": "Вставить адрес входа вместо этого",
  "oauth.tryAgain": "Повторить",

  "key.replace": "Заменить API-ключ",
  "key.signsOutOthers": "Сохранение ключа здесь завершает сеанс у других провайдеров.",
  "key.more": "Другие провайдеры",
  "key.anthropicCredits":
    "Тарифы Claude Max, Ultra и Team включают ежемесячные кредиты API. Чтобы получить их, привяжите организацию Claude Console в разделе оплаты в настройках claude.ai.",
  "key.geminiCredits":
    "Тарифы Google AI Pro и Ultra включают ежемесячные кредиты, которые работают с Gemini API. Получить их можно в Google AI Studio; нужен платёжный аккаунт.",
  "custom.title": "Свой (совместимый с OpenAI)",
  "custom.baseUrl": "Базовый URL",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Модель",
  "custom.modelPlaceholder": "Название модели",
  "custom.loadingModels": "Загрузка списка моделей…",
  "custom.noModelList": "Этот эндпоинт не отдаёт список моделей; введите название модели.",
  "custom.testing": "Проверка вызова инструментов…",
  "custom.testAndSave": "Проверить и сохранить",
  "custom.notHttps": "Адрес должен начинаться с https://.",
  "custom.invalidUrl": "Это не похоже на адрес.",
  "custom.noTools": "Этот эндпоинт не поддерживает вызов инструментов, поэтому здесь его использовать нельзя.",
  "custom.auth": "Эндпоинт отклонил этот API-ключ.",
  "custom.failed": "Проверочный запрос не удался: {detail}",

  "sync.drive": "Google Диск",
  "account.lumen": "Аккаунт Lumen",
  "sync.connectDrive": "Подключить Google Диск",
  "sync.disconnectDrive": "Отключить Google Диск",
  "sync.optionalDrivePitch": "Подключите Google Диск, чтобы синхронизировать прогресс чтения, отметки и книги.",
  "sync.never": "Никогда",
  "sync.justNow": "Только что",
  "sync.minutesAgo": {
    one: "{count} минуту назад",
    few: "{count} минуты назад",
    many: "{count} минут назад",
    other: "{count} минуты назад",
  },
  "sync.failed": "Ошибка синхронизации",
  "sync.notConfigured": "Клиент Google не настроен.",
  "sync.signIn": "Войти через Google",
  "sync.signedOutNote":
    "Всё, что изменилось после последней синхронизации, есть только на этом устройстве. Войдите снова, чтобы продолжить; локальные данные не пропадут.",
  "sync.pitch":
    "Синхронизируйте прогресс чтения, пометки и книги со своим Google Диском. При входе почта аккаунта и это устройство также регистрируются на сервере Lumen, и туда отправляются отчёты о сбоях фоновых задач, без их текста.",
  "sync.completeInBrowser": "Завершите вход в браузере…",
  "sync.lastSync": "Последняя синхронизация: {time}",
  "sync.auto": "Синхронизировать автоматически",
  "sync.running": "Синхронизация…",
  "sync.now": "Синхронизировать",

  "features.general": "Общие",
  "features.language": "Язык",
  "features.languageAuto": "Авто (интерфейс — системный, ИИ — ваш язык)",
  "features.languageHint":
    "Язык приложения и всего, что пишет ИИ: ответов в чате и заметок. В режиме «Авто» приложение показывается на языке системы, а ИИ отвечает на том языке, на котором пишете вы. Распознавание речи всегда следует тому, на каком языке вы говорите.",
  "features.paper": "Бумажный фон",
  "features.paperHint":
    "Меняет белый фон всего приложения — чатов, полок, боковых панелей, этого окна и страниц книги — на цвет слегка кремовой бумаги. Оттенок один, более тёмного нет; это не тёмная тема. Выбор хранится только на этом устройстве.",
  "features.theme": "Оформление",
  "features.themeDefault": "Обычная",
  "features.themePaper": "Бумага",
  "features.themeDark": "Тёмная",
  "features.themeHint":
    "Выберите палитру для этого устройства: нейтральная светлая тема, тёплый оттенок бумаги или тёмная тема. Сохраняется только на этом устройстве.",
  "features.reading": "Чтение",
  "features.companionName": "Имя компаньона",
  "features.thisComputer": "Этот компьютер",
  "features.autostart": "Запускать Reading Partner при включении компьютера",
  "features.autostartHint":
    "По умолчанию выключено. Включите на том компьютере, который у вас всегда работает: вместе со значком в трее библиотека остаётся синхронизированной, а память ИИ о ваших разговорах обновляется в фоне, независимо от того, открывали ли вы приложение. Настройка относится к этому компьютеру и не переносится на другие устройства.",

  "optional.intro":
    "Ключи для внешних сервисов и локальные загрузки, всё необязательно.",
  "optional.lessonPrep": "Подготовка к уроку",
  "optional.s2Key": "API-ключ Semantic Scholar",
  "optional.s2Placeholder": "Необязательно",
  "optional.s2Hint":
    "Бесплатный ключ с semanticscholar.org позволяет обойти общие ограничения частоты запросов, из-за которых загрузка статей зависает.",
  "optional.openAlexKey": "API-ключ OpenAlex (необязательно)",
  "optional.openAlexPlaceholder": "Необязательно",
  "optional.openAlexHint":
    "Бесплатный ключ с openalex.org лишь повышает лимит запросов; поиск статей работает и без него.",
  "optional.voiceInput": "Голосовой ввод",
  "optional.voiceOutput": "Голосовой вывод",
  "optional.voiceCall": "Голосовой вызов",
  "optional.dictationLanguage": "Язык диктовки",
  "optional.dictationHint":
    "Язык, который слушает это устройство, пока вы удерживаете кнопку и говорите. Речь распознаётся на устройстве. При отправке неизменённого текста диктовки в GPT-6.3 Astra вместе с ним может быть отправлена запись. Речь на другом языке даёт не грубую расшифровку, а уверенно неправильную, поэтому выберите язык, на котором вы действительно говорите.",
  "optional.onDeviceVoice": "Голос на устройстве",
  "optional.onDeviceVoiceHint": "Голос, который зачитывает ответы, работает на этом устройстве.",
  "optional.onDeviceVoiceSize": "Голос, который зачитывает ответы, работает на этом устройстве. Однократная загрузка {mb} МБ с Hugging Face. Пока она не завершится, ответы не зачитываются.",
  "optional.onDeviceVoiceCallHint": "Слушание и озвучивание работают на этом устройстве.",
  "optional.onDeviceVoiceCallSize": "Слушание и озвучивание работают на этом устройстве. Однократная загрузка {mb} МБ с Hugging Face. Пока она не завершится, голосовые вызовы недоступны.",
  "optional.onDeviceVoiceDownload": "Скачать",
  "optional.onDeviceVoiceResume": "Продолжить ({percent}%)",
  "optional.onDeviceVoiceStarting": "Запуск…",
  "optional.onDeviceVoiceProgress": "{percent}% · {have} из {total} МБ",
  "optional.onDeviceVoiceFailed": "Загрузка остановилась на {percent}%. Повтор продолжит с того же места.",
  "optional.onDeviceVoiceRetry": "Повторить",
  "optional.onDeviceVoiceReady": "Загружено",
  "optional.onDeviceVoiceReplace": "Заменить на новейшую",
  "optional.onDeviceVoiceUpdateHint": "Доступна новая локальная голосовая модель ({mb} МБ). Замените для обновления.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
  "experiments.audiobook.name": "Лекторий (аудиокнига за 30 минут)",
  "experiments.audiobook.summary":
    "30-минутная лекция по нехудожественной книге в формате EPUB. Аргументы появляются на доске в реальном времени, а озвучка синхронизируется с текстом по предложениям. Можно прервать лекцию, задать вопрос и закрепить вопрос с ответом как заметку у нужного предложения.",
} satisfies Translation<typeof en>;
