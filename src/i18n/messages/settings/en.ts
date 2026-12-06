// Settings: the dialog and page frame, and the four tabs under
// ui/components/settings. The source every other locale is typed against.

export default {
  title: "Settings",
  done: "Done",
  back: "Back",
  "tab.account": "AI & sync",
  "tab.features": "Features",
  "tab.optional": "Optional",
  "tab.experiments": "Experiments",
  connected: "Connected",
  save: "Save",
  signOut: "Sign out",
  apiKey: "API key",

  "thinking.off": "Off",
  "thinking.low": "Low",
  "thinking.medium": "Medium",
  "thinking.high": "High",

  "account.providers": "Providers",
  "account.signInWith": "Sign in with {name}",
  "account.defaultConversation": "Default conversation",
  "account.connectFirst": "Connect a provider above to choose a default.",
  "account.provider": "Provider",
  "account.model": "Model",
  "account.select": "Select…",
  "account.contextHint":
    "The number beside each model is its context window. This app reads a whole book into it; on a smaller window a reply drops material to fit and says what it dropped.",
  "account.everydayModel": "Everyday model",
  "account.sameAsChat": "Same as chat",
  "account.everydayHint":
    "The routine work runs here instead of on the model above: meals, and the nightly brief. It is work nobody is waiting for, so a cheaper model costs you nothing; which tasks belong to it is decided by the app, not here. It uses the provider above.",
  "account.voiceFront": "Voice call",
  "account.voiceFrontAuto": "Auto (fast model)",
  "account.voiceFrontHint":
    "A voice call's quick first answer runs here, before any background work. A fast model answers soonest; leave thinking off unless the answers are too shallow. A provider that cannot turn thinking off uses its lowest level. It uses the provider above.",
  "account.thinking": "Thinking",
  "account.chat": "Chat",
  "account.lessonPrep": "Lesson prep",
  "account.thinkingHint":
    "Adaptive models decide per question how much to actually think; higher = deeper but slower.",
  "account.sync": "Sync",

  "oauth.signInFailed": "Sign-in failed",
  "oauth.openFailed": "Could not open the sign-in page",
  "oauth.invalidCode": "Invalid code",
  "oauth.pasteHint":
    "After signing in, copy the address bar (the localhost URL that fails to load) and paste it here.",
  "oauth.opening": "Opening the sign-in page…",
  "oauth.completeInBrowser": "Complete authorization in your browser…",
  "oauth.withCode": "Sign in with a code",
  "oauth.pastePlaceholder": "Paste sign-in code or URL",
  "oauth.submit": "Submit",
  "oauth.signsOutOthers": "Signing in here signs out other providers.",
  "oauth.requestingCode": "Requesting a sign-in code…",
  "oauth.openPage": "Open sign-in page",
  "oauth.enterCode": "Enter this code at {url}. Waiting for authorization…",
  "oauth.cancel": "Cancel",
  "oauth.pasteInstead": "Paste the sign-in URL instead",
  "oauth.tryAgain": "Try again",

  "key.replace": "Replace API key",
  "key.signsOutOthers": "Saving a key here signs out other providers.",
  "key.more": "More providers",
  "key.anthropicCredits":
    "Claude Max, Ultra and Team plans include monthly API credits. To claim them, link a Claude Console organization under Billing in claude.ai settings.",
  "key.geminiCredits":
    "Google AI Pro and Ultra plans include monthly credits that work with the Gemini API. Claim them in Google AI Studio; a billing account is needed.",
  "custom.title": "Custom (OpenAI-compatible)",
  "custom.baseUrl": "Base URL",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Model",
  "custom.modelPlaceholder": "Model name",
  "custom.loadingModels": "Loading models…",
  "custom.noModelList": "This endpoint lists no models; type the model name.",
  "custom.testing": "Testing tool calls…",
  "custom.testAndSave": "Test and save",
  "custom.notHttps": "The address must start with https://.",
  "custom.invalidUrl": "That is not a valid address.",
  "custom.noTools": "This endpoint does not support tool calls, so it cannot be used here.",
  "custom.auth": "The endpoint rejected this API key.",
  "custom.failed": "The test request failed: {detail}",

  "sync.drive": "Google Drive",
  "account.lumen": "Lumen account",
  "sync.connectDrive": "Connect Google Drive",
  "sync.disconnectDrive": "Disconnect Google Drive",
  "sync.optionalDrivePitch": "Connect Google Drive to sync reading progress, marks, and books.",
  "sync.never": "Never",
  "sync.justNow": "Just now",
  "sync.minutesAgo": { one: "{count} minute ago", other: "{count} minutes ago" },
  "sync.failed": "Sync action failed",
  "sync.notConfigured": "Google client not configured.",
  "sync.signIn": "Sign in with Google",
  "sync.signedOutNote":
    "Everything since the last sync is on this device only. Sign in again to resume; nothing local is lost.",
  "sync.pitch":
    "Sync reading progress, marks, and books to your own Google Drive. Signing in also registers your account email and this device with Lumen's backend, and reports failed background tasks to it, without their text.",
  "sync.completeInBrowser": "Complete sign-in in your browser…",
  "sync.lastSync": "Last sync: {time}",
  "sync.auto": "Sync automatically",
  "sync.running": "Syncing…",
  "sync.now": "Sync now",

  "features.general": "General",
  "features.language": "Language",
  "features.languageAuto": "Auto (system UI, AI matches you)",
  "features.languageHint":
    "The language of the app and of everything the AI writes: chat replies and notes. Auto shows the app in your system language and lets the AI answer in the language you write in. Voice transcription always follows what you speak.",
  "features.paper": "Paper background",
  "features.paperHint":
    "Turns the white behind the whole app — chats, shelves, sidebars, this dialog, and the pages of a book — into an off-white paper colour. There is one shade and no darker step; this is not a dark mode. The choice stays on this device.",
  "features.reading": "Reading",
  "features.companionShow": "Show {name}",
  "features.companionShowHint":
    "{name} stands in the corner of every screen, the reader included. Off, the corner is empty; the {name} button in the sidebar, on the phone's home screen and in the reader's More menu brings it back. The choice stays on this device.",
  "features.companionName": "Companion name",
  "features.thisComputer": "This computer",
  "features.autostart": "Start Reading Partner when this computer starts",
  "features.autostartHint":
    "Off by default. Turn it on for the machine you want collecting your sources all day — together with the tray, it means your briefs are being built whether or not you opened the app. This setting belongs to this computer and is not carried to your other devices.",

  "optional.intro":
    "Keys for outside services, each of them optional. The voice input key is kept with this device's credentials and never syncs, so every device needs its own.",
  "optional.meals": "Meals",
  "optional.mealsHint":
    "Plan the week's breakfasts, lunches and dinners, keep the shopping list, say when you ate something else.",
  "optional.lessonPrep": "Lesson prep",
  "optional.s2Key": "Semantic Scholar API key",
  "optional.s2Placeholder": "Optional",
  "optional.s2Hint":
    "A free key from semanticscholar.org avoids the shared rate limits that make paper fetching stall.",
  "optional.openAlexKey": "OpenAlex API key (optional)",
  "optional.openAlexPlaceholder": "Optional",
  "optional.openAlexHint":
    "A free key from openalex.org only raises the request limit; paper lookups work without it.",
  "optional.voiceInput": "Voice input",
  "optional.voiceOutput": "Voice output",
  "optional.voiceCall": "Voice call",
  "optional.dictationLanguage": "Dictation language",
  "optional.dictationHint":
    "The language the iPhone listens for when you hold the bar and talk. Speech is transcribed on the phone and never uploaded. Speaking a language other than this one does not produce a rough transcript — it produces a confident wrong one, so set it to the language you actually speak.",
  "optional.onDeviceVoice": "On-device voice",
  "optional.onDeviceVoiceHint": "The voice that reads answers aloud runs on this device.",
  "optional.onDeviceVoiceSize": "The voice that reads answers aloud runs on this device. A {mb} MB download from Hugging Face, once. Until it is done, answers are not read aloud.",
  "optional.onDeviceVoiceCallHint": "Listening and speaking both run on this device.",
  "optional.onDeviceVoiceCallSize": "Listening and speaking both run on this device. A {mb} MB download from Hugging Face, once. Until it is done, voice calls are not available.",
  "optional.onDeviceVoiceDownload": "Download",
  "optional.onDeviceVoiceResume": "Resume ({percent}%)",
  "optional.onDeviceVoiceStarting": "Starting…",
  "optional.onDeviceVoiceProgress": "{percent}% · {have} of {total} MB",
  "optional.onDeviceVoiceFailed": "The download stopped at {percent}%. Retry picks up where it left off.",
  "optional.onDeviceVoiceRetry": "Retry",
  "optional.onDeviceVoiceReady": "Downloaded",
  "optional.sttKey": "STT API key",
  "optional.sttKeyReplace": "Replace STT API key",
  "optional.model": "Model",
  "optional.baseUrl": "Base URL",
  "optional.sttHint":
    "Hold the mic in the chat box to talk. SiliconFlow's SenseVoice tier is free and its API key works out of the box; any OpenAI-compatible transcription endpoint works too.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} as const;
