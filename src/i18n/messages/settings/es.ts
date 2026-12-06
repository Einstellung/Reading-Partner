import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "Ajustes",
  done: "Listo",
  back: "Atrás",
  "tab.account": "IA y sincronización",
  "tab.features": "Funciones",
  "tab.optional": "Opcional",
  "tab.experiments": "Experiments",
  connected: "Conectado",
  save: "Guardar",
  signOut: "Cerrar sesión",
  apiKey: "Clave de API",

  "thinking.off": "Desactivado",
  "thinking.low": "Bajo",
  "thinking.medium": "Medio",
  "thinking.high": "Alto",

  "account.providers": "Proveedores",
  "account.signInWith": "Iniciar sesión con {name}",
  "account.defaultConversation": "Conversación predeterminada",
  "account.connectFirst": "Conecta un proveedor arriba para elegir uno predeterminado.",
  "account.provider": "Proveedor",
  "account.model": "Modelo",
  "account.select": "Seleccionar…",
  "account.contextHint":
    "El número junto a cada modelo es su ventana de contexto. Esta app mete un libro entero en ella; con una ventana más pequeña, la respuesta recorta material para que quepa y dice qué ha recortado.",
  "account.everydayModel": "Modelo para tareas rutinarias",
  "account.sameAsChat": "Igual que el chat",
  "account.everydayHint":
    "El trabajo rutinario se ejecuta aquí en lugar de en el modelo de arriba: las comidas y el boletín nocturno. Nadie lo está esperando, así que un modelo más barato no te cuesta nada; qué tareas le corresponden lo decide la app, no este ajuste. Usa el proveedor de arriba.",
  "account.voiceFront": "Llamada de voz",
  "account.voiceFrontAuto": "Automático (modelo rápido)",
  "account.voiceFrontHint":
    "La primera respuesta rápida de una llamada de voz se ejecuta aquí, antes de cualquier trabajo en segundo plano. Un modelo rápido responde antes; deja el razonamiento desactivado salvo que las respuestas queden demasiado superficiales. Un proveedor que no puede desactivar el razonamiento usa su nivel más bajo. Usa el proveedor de arriba.",
  "account.thinking": "Razonamiento",
  "account.chat": "Chat",
  "account.lessonPrep": "Preparación de clases",
  "account.thinkingHint":
    "Los modelos adaptativos deciden en cada pregunta cuánto razonar de verdad; más alto = más profundo pero más lento.",
  "account.sync": "Sincronización",

  "oauth.signInFailed": "No se pudo iniciar sesión",
  "oauth.openFailed": "No se pudo abrir la página de inicio de sesión",
  "oauth.invalidCode": "Código no válido",
  "oauth.pasteHint":
    "Después de iniciar sesión, copia la barra de direcciones (la URL de localhost que no carga) y pégala aquí.",
  "oauth.opening": "Abriendo la página de inicio de sesión…",
  "oauth.completeInBrowser": "Completa la autorización en tu navegador…",
  "oauth.withCode": "Iniciar sesión con un código",
  "oauth.pastePlaceholder": "Pega el código o la URL de inicio de sesión",
  "oauth.submit": "Enviar",
  "oauth.signsOutOthers": "Iniciar sesión aquí cierra la sesión de los demás proveedores.",
  "oauth.requestingCode": "Solicitando un código de inicio de sesión…",
  "oauth.openPage": "Abrir página de inicio de sesión",
  "oauth.enterCode": "Introduce este código en {url}. Esperando la autorización…",
  "oauth.cancel": "Cancelar",
  "oauth.pasteInstead": "Pegar la URL de inicio de sesión",
  "oauth.tryAgain": "Reintentar",

  "key.replace": "Reemplazar clave de API",
  "key.signsOutOthers": "Guardar una clave aquí cierra la sesión de los demás proveedores.",
  "key.more": "Más proveedores",
  "key.anthropicCredits":
    "Los planes Claude Max, Ultra y Team incluyen créditos de API mensuales. Para obtenerlos, vincula una organización de Claude Console en Facturación, en los ajustes de claude.ai.",
  "key.geminiCredits":
    "Los planes Google AI Pro y Ultra incluyen créditos mensuales que funcionan con la API de Gemini. Se obtienen en Google AI Studio; hace falta una cuenta de facturación.",
  "custom.title": "Personalizado (compatible con OpenAI)",
  "custom.baseUrl": "URL base",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Modelo",
  "custom.modelPlaceholder": "Nombre del modelo",
  "custom.loadingModels": "Cargando modelos…",
  "custom.noModelList": "Este endpoint no lista modelos; escribe el nombre del modelo.",
  "custom.testing": "Probando llamadas a herramientas…",
  "custom.testAndSave": "Probar y guardar",
  "custom.notHttps": "La dirección debe empezar por https://.",
  "custom.invalidUrl": "No es una dirección válida.",
  "custom.noTools": "Este endpoint no admite llamadas a herramientas, así que no se puede usar aquí.",
  "custom.auth": "El endpoint rechazó esta clave de API.",
  "custom.failed": "La solicitud de prueba falló: {detail}",

  "sync.drive": "Google Drive",
  "account.lumen": "Cuenta de Lumen",
  "sync.connectDrive": "Conectar Google Drive",
  "sync.disconnectDrive": "Desconectar Google Drive",
  "sync.optionalDrivePitch": "Conecta Google Drive para sincronizar el progreso de lectura, las marcas y los libros.",
  "sync.never": "Nunca",
  "sync.justNow": "Ahora mismo",
  "sync.minutesAgo": { one: "Hace {count} minuto", other: "Hace {count} minutos" },
  "sync.failed": "Error en la sincronización",
  "sync.notConfigured": "El cliente de Google no está configurado.",
  "sync.signIn": "Iniciar sesión con Google",
  "sync.signedOutNote":
    "Todo lo que ha cambiado desde la última sincronización está solo en este dispositivo. Vuelve a iniciar sesión para reanudarla; no se pierde nada local.",
  "sync.pitch":
    "Sincroniza el progreso de lectura, las marcas y los libros con tu propio Google Drive. Al iniciar sesión, también se registran el correo de tu cuenta y este dispositivo en el backend de Lumen, y se le notifican las tareas en segundo plano que fallan, sin su texto.",
  "sync.completeInBrowser": "Completa el inicio de sesión en tu navegador…",
  "sync.lastSync": "Última sincronización: {time}",
  "sync.auto": "Sincronizar automáticamente",
  "sync.running": "Sincronizando…",
  "sync.now": "Sincronizar ahora",

  "features.general": "General",
  "features.language": "Idioma",
  "features.languageAuto": "Automático (app: sistema; IA: tu idioma)",
  "features.languageHint":
    "El idioma de la app y de todo lo que escribe la IA: respuestas del chat y notas. En automático, la app usa el idioma del sistema y la IA responde en el idioma en que escribes. La transcripción de voz siempre sigue lo que dices.",
  "features.paper": "Fondo de papel",
  "features.paperHint":
    "Convierte el blanco de toda la app (chats, estanterías, barras laterales, este cuadro de diálogo y las páginas de los libros) en un color de papel hueso. Hay un solo tono y ninguno más oscuro; no es un modo oscuro. La elección se guarda solo en este dispositivo.",
  "features.reading": "Lectura",
  "features.companionShow": "Mostrar a {name}",
  "features.companionShowHint":
    "{name} está en la esquina de cada pantalla, también en el lector. Desactivado, la esquina queda vacía; el botón de {name} en la barra lateral, en la pantalla de inicio del móvil y en el menú Más del lector hace que reaparezca. La elección se queda en este dispositivo.",
  "features.companionName": "Nombre del acompañante",
  "features.thisComputer": "Este ordenador",
  "features.autostart": "Abrir Reading Partner al iniciar este ordenador",
  "features.autostartHint":
    "Desactivado de forma predeterminada. Actívalo en el equipo que quieras que recopile tus fuentes todo el día: junto con el icono de la bandeja, tus boletines se preparan tanto si abres la app como si no. Este ajuste es de este ordenador y no pasa a tus otros dispositivos.",

  "optional.intro":
    "Claves para servicios externos, todas opcionales. La clave de entrada de voz se guarda con las credenciales de este dispositivo y nunca se sincroniza, así que cada dispositivo necesita la suya.",
  "optional.meals": "Comidas",
  "optional.mealsHint":
    "Planifica los desayunos, almuerzos y cenas de la semana, lleva la lista de la compra y avisa cuando hayas comido otra cosa.",
  "optional.lessonPrep": "Preparación de clases",
  "optional.s2Key": "Clave de API de Semantic Scholar",
  "optional.s2Placeholder": "Opcional",
  "optional.s2Hint":
    "Una clave gratuita de semanticscholar.org evita los límites de uso compartidos que atascan la descarga de artículos.",
  "optional.openAlexKey": "Clave de API de OpenAlex (opcional)",
  "optional.openAlexPlaceholder": "Opcional",
  "optional.openAlexHint":
    "Una clave gratuita de openalex.org solo eleva el límite de solicitudes; las consultas de artículos funcionan sin ella.",
  "optional.voiceInput": "Entrada de voz",
  "optional.voiceOutput": "Salida de voz",
  "optional.voiceCall": "Llamada de voz",
  "optional.dictationLanguage": "Idioma del dictado",
  "optional.dictationHint":
    "El idioma que escucha el iPhone cuando mantienes pulsada la barra y hablas. La voz se transcribe en el teléfono y nunca se sube. Hablar en otro idioma no da una transcripción aproximada, sino una equivocada que parece correcta, así que elige el idioma que de verdad hablas.",
  "optional.onDeviceVoice": "Voz en el dispositivo",
  "optional.onDeviceVoiceHint": "La voz que lee las respuestas en voz alta se ejecuta en este dispositivo.",
  "optional.onDeviceVoiceSize": "La voz que lee las respuestas en voz alta se ejecuta en este dispositivo. Una descarga única de {mb} MB desde Hugging Face. Hasta que termine, las respuestas no se leen en voz alta.",
  "optional.onDeviceVoiceCallHint": "Escuchar y hablar se ejecutan en este dispositivo.",
  "optional.onDeviceVoiceCallSize": "Escuchar y hablar se ejecutan en este dispositivo. Una descarga única de {mb} MB desde Hugging Face. Hasta que termine, las llamadas de voz no están disponibles.",
  "optional.onDeviceVoiceDownload": "Descargar",
  "optional.onDeviceVoiceResume": "Reanudar ({percent} %)",
  "optional.onDeviceVoiceStarting": "Iniciando…",
  "optional.onDeviceVoiceProgress": "{percent} % · {have} de {total} MB",
  "optional.onDeviceVoiceFailed": "La descarga se detuvo en el {percent} %. Reintentar continúa donde se quedó.",
  "optional.onDeviceVoiceRetry": "Reintentar",
  "optional.onDeviceVoiceReady": "Descargada",
  "optional.sttKey": "Clave de API de STT",
  "optional.sttKeyReplace": "Reemplazar clave de API de STT",
  "optional.model": "Modelo",
  "optional.baseUrl": "URL base",
  "optional.sttHint":
    "Mantén pulsado el micrófono en el cuadro de chat para hablar. El plan SenseVoice de SiliconFlow es gratuito y su clave de API funciona sin más; también sirve cualquier servicio de transcripción compatible con OpenAI.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} satisfies Translation<typeof en>;
