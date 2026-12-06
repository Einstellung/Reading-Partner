import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "Einstellungen",
  done: "Fertig",
  back: "Zurück",
  "tab.account": "KI & Sync",
  "tab.features": "Funktionen",
  "tab.optional": "Optional",
  "tab.experiments": "Experiments",
  connected: "Verbunden",
  save: "Sichern",
  signOut: "Abmelden",
  apiKey: "API-Schlüssel",

  "thinking.off": "Aus",
  "thinking.low": "Niedrig",
  "thinking.medium": "Mittel",
  "thinking.high": "Hoch",

  "account.providers": "Anbieter",
  "account.signInWith": "Mit {name} anmelden",
  "account.defaultConversation": "Standardunterhaltung",
  "account.connectFirst": "Verbinde oben einen Anbieter, um einen Standard zu wählen.",
  "account.provider": "Anbieter",
  "account.model": "Modell",
  "account.select": "Auswählen …",
  "account.contextHint":
    "Die Zahl neben jedem Modell ist sein Kontextfenster. Diese App legt ein ganzes Buch hinein; bei einem kleineren Fenster lässt eine Antwort Material weg, damit es passt, und sagt, was sie weggelassen hat.",
  "account.everydayModel": "Modell für Routinearbeit",
  "account.sameAsChat": "Wie beim Chat",
  "account.everydayHint":
    "Die Routinearbeit läuft hier statt auf dem Modell oben: Mahlzeiten und der nächtliche Brief. Niemand wartet darauf, ein günstigeres Modell kostet dich also nichts; welche Aufgaben dazugehören, entscheidet die App, nicht diese Einstellung. Es nutzt den Anbieter oben.",
  "account.voiceFront": "Sprachanruf",
  "account.voiceFrontAuto": "Automatisch (schnelles Modell)",
  "account.voiceFrontHint":
    "Die schnelle erste Antwort eines Sprachanrufs läuft hier, vor jeder Hintergrundarbeit. Ein schnelles Modell antwortet am zügigsten; lass das Denken aus, solange die Antworten nicht zu flach sind. Anbieter, die das Denken nicht abschalten können, nutzen ihre niedrigste Stufe. Es nutzt den Anbieter oben.",
  "account.thinking": "Denken",
  "account.chat": "Chat",
  "account.lessonPrep": "Unterrichtsvorbereitung",
  "account.thinkingHint":
    "Adaptive Modelle entscheiden pro Frage, wie viel sie tatsächlich nachdenken; höher = gründlicher, aber langsamer.",
  "account.sync": "Synchronisierung",

  "oauth.signInFailed": "Anmeldung fehlgeschlagen",
  "oauth.openFailed": "Die Anmeldeseite konnte nicht geöffnet werden",
  "oauth.invalidCode": "Ungültiger Code",
  "oauth.pasteHint":
    "Kopiere nach der Anmeldung die Adressleiste (die localhost-URL, die nicht lädt) und füge sie hier ein.",
  "oauth.opening": "Anmeldeseite wird geöffnet …",
  "oauth.completeInBrowser": "Schließe die Autorisierung im Browser ab …",
  "oauth.withCode": "Mit einem Code anmelden",
  "oauth.pastePlaceholder": "Anmeldecode oder URL einfügen",
  "oauth.submit": "Senden",
  "oauth.signsOutOthers": "Eine Anmeldung hier meldet dich bei anderen Anbietern ab.",
  "oauth.requestingCode": "Anmeldecode wird angefordert …",
  "oauth.openPage": "Anmeldeseite öffnen",
  "oauth.enterCode": "Gib diesen Code auf {url} ein. Warte auf die Autorisierung …",
  "oauth.cancel": "Abbrechen",
  "oauth.pasteInstead": "Stattdessen die Anmelde-URL einfügen",
  "oauth.tryAgain": "Erneut versuchen",

  "key.replace": "API-Schlüssel ersetzen",
  "key.signsOutOthers": "Ein hier gesicherter Schlüssel meldet dich bei anderen Anbietern ab.",
  "key.more": "Weitere Anbieter",
  "key.anthropicCredits":
    "Die Claude-Tarife Max, Ultra und Team enthalten monatliche API-Guthaben. Um sie zu erhalten, verknüpfe in den claude.ai-Einstellungen unter Abrechnung eine Claude-Console-Organisation.",
  "key.geminiCredits":
    "Die Google-AI-Tarife Pro und Ultra enthalten monatliche Guthaben, die mit der Gemini API funktionieren. Du kannst sie in Google AI Studio einlösen; dafür ist ein Rechnungskonto nötig.",
  "custom.title": "Eigener Endpunkt (OpenAI-kompatibel)",
  "custom.baseUrl": "Basis-URL",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Modell",
  "custom.modelPlaceholder": "Modellname",
  "custom.loadingModels": "Modelle werden geladen…",
  "custom.noModelList": "Dieser Endpunkt listet keine Modelle; gib den Modellnamen ein.",
  "custom.testing": "Tool-Aufrufe werden getestet…",
  "custom.testAndSave": "Testen und sichern",
  "custom.notHttps": "Die Adresse muss mit https:// beginnen.",
  "custom.invalidUrl": "Das ist keine gültige Adresse.",
  "custom.noTools": "Dieser Endpunkt unterstützt keine Tool-Aufrufe und kann hier nicht verwendet werden.",
  "custom.auth": "Der Endpunkt hat diesen API-Schlüssel abgelehnt.",
  "custom.failed": "Die Testanfrage ist fehlgeschlagen: {detail}",

  "sync.drive": "Google Drive",
  "account.lumen": "Lumen-Konto",
  "sync.connectDrive": "Google Drive verbinden",
  "sync.disconnectDrive": "Google Drive trennen",
  "sync.optionalDrivePitch": "Verbinde Google Drive, um Lesefortschritt, Markierungen und Bücher zu synchronisieren.",
  "sync.never": "Nie",
  "sync.justNow": "Gerade eben",
  "sync.minutesAgo": { one: "Vor {count} Minute", other: "Vor {count} Minuten" },
  "sync.failed": "Synchronisierung fehlgeschlagen",
  "sync.notConfigured": "Google-Client ist nicht konfiguriert.",
  "sync.signIn": "Mit Google anmelden",
  "sync.signedOutNote":
    "Alles seit der letzten Synchronisierung liegt nur auf diesem Gerät. Melde dich erneut an, um fortzufahren; lokal geht nichts verloren.",
  "sync.pitch":
    "Lesefortschritt, Markierungen und Bücher mit deinem eigenen Google Drive synchronisieren. Mit der Anmeldung werden außerdem deine Konto-E-Mail und dieses Gerät beim Backend von Lumen registriert und fehlgeschlagene Hintergrundaufgaben dorthin gemeldet, ohne deren Text.",
  "sync.completeInBrowser": "Schließe die Anmeldung im Browser ab …",
  "sync.lastSync": "Zuletzt synchronisiert: {time}",
  "sync.auto": "Automatisch synchronisieren",
  "sync.running": "Wird synchronisiert …",
  "sync.now": "Jetzt synchronisieren",

  "features.general": "Allgemein",
  "features.language": "Sprache",
  "features.languageAuto": "Automatisch (App: System, KI: deine Sprache)",
  "features.languageHint":
    "Die Sprache der App und von allem, was die KI schreibt: Chat-Antworten und Notizen. Bei „Automatisch“ erscheint die App in der Systemsprache und die KI antwortet in der Sprache, in der du schreibst. Die Spracherkennung folgt immer dem, was du sprichst.",
  "features.paper": "Papierhintergrund",
  "features.paperHint":
    "Macht das Weiß hinter der ganzen App – Chats, Regale, Seitenleisten, dieses Fenster und die Seiten eines Buchs – zu einem gebrochenen Papierweiß. Es gibt nur diesen einen Ton und keine dunklere Stufe; das ist kein Dunkelmodus. Die Wahl bleibt auf diesem Gerät.",
  "features.reading": "Lesen",
  "features.companionShow": "{name} anzeigen",
  "features.companionShowHint":
    "{name} steht in der Ecke jedes Bildschirms, auch im Reader. Aus bleibt die Ecke leer; der Knopf in der Seitenleiste, auf dem Startbildschirm des Handys und im Mehr-Menü des Readers holt {name} zurück. Die Wahl bleibt auf diesem Gerät.",
  "features.companionName": "Name des Begleiters",
  "features.thisComputer": "Dieser Computer",
  "features.autostart": "Reading Partner beim Start dieses Computers öffnen",
  "features.autostartHint":
    "Standardmäßig aus. Schalte es auf dem Rechner ein, der deine Quellen den ganzen Tag sammeln soll – zusammen mit dem Symbol in der Menüleiste bzw. im Infobereich entstehen deine Briefs, ob du die App geöffnet hast oder nicht. Diese Einstellung gehört zu diesem Computer und wird nicht auf deine anderen Geräte übertragen.",

  "optional.intro":
    "Schlüssel für externe Dienste, alle optional. Der Schlüssel für die Spracheingabe wird mit den Zugangsdaten dieses Geräts gespeichert und nie synchronisiert, daher braucht jedes Gerät seinen eigenen.",
  "optional.meals": "Mahlzeiten",
  "optional.mealsHint":
    "Plane Frühstück, Mittag- und Abendessen der Woche, führe die Einkaufsliste und sag Bescheid, wenn du etwas anderes gegessen hast.",
  "optional.lessonPrep": "Unterrichtsvorbereitung",
  "optional.s2Key": "Semantic-Scholar-API-Schlüssel",
  "optional.s2Placeholder": "Optional",
  "optional.s2Hint":
    "Ein kostenloser Schlüssel von semanticscholar.org umgeht die gemeinsamen Ratenlimits, an denen das Laden von Papers hängen bleibt.",
  "optional.openAlexKey": "OpenAlex-API-Schlüssel (optional)",
  "optional.openAlexPlaceholder": "Optional",
  "optional.openAlexHint":
    "Ein kostenloser Schlüssel von openalex.org erhöht nur das Anfragelimit; Paper-Abfragen funktionieren auch ohne.",
  "optional.voiceInput": "Spracheingabe",
  "optional.voiceOutput": "Sprachausgabe",
  "optional.voiceCall": "Sprachanruf",
  "optional.dictationLanguage": "Diktiersprache",
  "optional.dictationHint":
    "Die Sprache, auf die das iPhone hört, wenn du die Leiste gedrückt hältst und sprichst. Die Sprache wird auf dem Telefon transkribiert und nie hochgeladen. Wer eine andere Sprache spricht, bekommt keine grobe Abschrift, sondern eine überzeugend falsche – stell also die Sprache ein, die du wirklich sprichst.",
  "optional.onDeviceVoice": "Stimme auf dem Gerät",
  "optional.onDeviceVoiceHint": "Die Stimme, die Antworten vorliest, läuft auf diesem Gerät.",
  "optional.onDeviceVoiceSize": "Die Stimme, die Antworten vorliest, läuft auf diesem Gerät. Ein einmaliger Download von {mb} MB von Hugging Face. Bis er fertig ist, werden Antworten nicht vorgelesen.",
  "optional.onDeviceVoiceCallHint": "Zuhören und Sprechen laufen beide auf diesem Gerät.",
  "optional.onDeviceVoiceCallSize": "Zuhören und Sprechen laufen beide auf diesem Gerät. Ein einmaliger Download von {mb} MB von Hugging Face. Bis er fertig ist, sind Sprachanrufe nicht verfügbar.",
  "optional.onDeviceVoiceDownload": "Herunterladen",
  "optional.onDeviceVoiceResume": "Fortsetzen ({percent} %)",
  "optional.onDeviceVoiceStarting": "Wird gestartet…",
  "optional.onDeviceVoiceProgress": "{percent} % · {have} von {total} MB",
  "optional.onDeviceVoiceFailed": "Der Download ist bei {percent} % stehen geblieben. „Erneut versuchen“ macht dort weiter.",
  "optional.onDeviceVoiceRetry": "Erneut versuchen",
  "optional.onDeviceVoiceReady": "Heruntergeladen",
  "optional.sttKey": "Spracherkennungs-API-Schlüssel",
  "optional.sttKeyReplace": "Spracherkennungs-API-Schlüssel ersetzen",
  "optional.model": "Modell",
  "optional.baseUrl": "Basis-URL",
  "optional.sttHint":
    "Halte das Mikrofon im Chatfeld gedrückt, um zu sprechen. Der SenseVoice-Tarif von SiliconFlow ist kostenlos und sein API-Schlüssel funktioniert sofort; jeder OpenAI-kompatible Transkriptionsdienst geht ebenfalls.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} satisfies Translation<typeof en>;
