import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "Настройки",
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
    "Рутинная работа выполняется здесь, а не на модели выше: питание и ночная сводка. Её никто не ждёт, так что более дешёвая модель ничего вам не стоит; какие задачи к ней относятся, решает приложение, а не эта настройка. Используется провайдер, выбранный выше.",
  "account.voiceFront": "Голосовой звонок",
  "account.voiceFrontAuto": "Авто (быстрая модель)",
  "account.voiceFrontHint":
    "Быстрый первый ответ в голосовом звонке выполняется здесь, раньше любой фоновой работы. Быстрая модель отвечает раньше всех; оставьте рассуждение выключенным, пока ответы не стали слишком поверхностными. Провайдер, который не умеет отключать рассуждение, использует самый низкий уровень. Используется провайдер, выбранный выше.",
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
  "features.reading": "Чтение",
  "features.companionShow": "Показывать {name}",
  "features.companionShowHint":
    "{name} стоит в углу каждого экрана, в том числе в читалке. Если выключить, угол пуст; кнопка {name} на боковой панели, на главном экране телефона и в меню «Ещё» читалки возвращает его. Выбор хранится на этом устройстве.",
  "features.companionName": "Имя компаньона",
  "features.thisComputer": "Этот компьютер",
  "features.autostart": "Запускать Reading Partner при включении компьютера",
  "features.autostartHint":
    "По умолчанию выключено. Включите на том компьютере, который должен собирать источники весь день: вместе со значком в трее сводка собирается независимо от того, открывали ли вы приложение. Настройка относится к этому компьютеру и не переносится на другие устройства.",

  "optional.intro":
    "Ключи для внешних сервисов, все необязательные. Ключ голосового ввода хранится вместе с учётными данными этого устройства и не синхронизируется, поэтому каждому устройству нужен свой.",
  "optional.meals": "Питание",
  "optional.mealsHint":
    "Планируйте завтраки, обеды и ужины на неделю, ведите список покупок и сообщайте, если съели что-то другое.",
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
    "Язык, который слушает iPhone, пока вы удерживаете полосу и говорите. Речь распознаётся на телефоне и никуда не отправляется. Речь на другом языке даёт не грубую расшифровку, а уверенно неправильную, поэтому выберите язык, на котором вы действительно говорите.",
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
  "optional.sttKey": "API-ключ распознавания речи",
  "optional.sttKeyReplace": "Заменить API-ключ распознавания речи",
  "optional.model": "Модель",
  "optional.baseUrl": "Базовый URL",
  "optional.sttHint":
    "Удерживайте микрофон в поле чата, чтобы говорить. Тариф SenseVoice от SiliconFlow бесплатный, и его API-ключ работает сразу; подойдёт и любой сервис распознавания, совместимый с OpenAI.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} satisfies Translation<typeof en>;
