// Shell: App.tsx and PhoneApp.tsx, the sidebar and header controls around
// them (ui/components/common, ui/components/base), the companion corner and its
// box of cards (ui/components/companion, voice text excepted), the figure cards
// in a reply (ui/components/markdown), and the sentences a few platform
// modules hand up to be shown as a toast (platform/sync/health.ts,
// platform/sync/auth.ts, ai/image-utils.ts). The source every other locale is
// typed against.

export default {
  // Toasts App.tsx and PhoneApp.tsx push when a file, a saved conversation or
  // a side conversation cannot be reached, and when an import moved a book.
  "toast.cantOpenDownloading": "Can't open this — it may not have finished downloading.",
  "toast.cantOpenFile": "Can't open this file — it may have been moved or deleted.",
  "toast.cantReadFile": "Can't read this file — it may have been moved or deleted.",
  "toast.asideGone": "That side conversation is gone.",
  "toast.conversationsUnloadable": "Saved AI conversations could not be loaded",
  "toast.cantShareFile": "This file could not be handed to another app.",
  // An add found the book on another topic and left it there: a book is on
  // one topic, and only Move to… changes which.
  "toast.alreadyIn": "Already in “{topic}”",

  // The book-level call: its empty-state title and placeholder, and the
  // unconfigured-provider card.
  "call.askAboutThisTitle": "Ask about this",
  "call.askAboutThisPlaceholder": "Ask about this…",
  "call.teachPlaceholder": "Ask me to teach you part of this book…",
  "call.thisBookFallback": "This book",
  "call.configurePrompt": "Configure a provider in Settings to start chatting.",
  "call.openSettings": "Open Settings",
  "call.retry": "Retry",

  // Reused across several small controls.
  "action.dismiss": "Dismiss",
  "action.cancel": "Cancel",
  "action.delete": "Delete",

  // The phone's saved-article screen, opened from the vestibule.

  // AppSidebar / SettingsButton.
  "nav.settings": "Settings",
  "nav.settingsNeedsAttention": "Settings — sync needs attention",
  "sidebar.sections": "Sections",
  "sidebar.expand": "Expand sidebar",
  "sidebar.collapse": "Collapse sidebar",

  // The desktop update pill at the top right and its dialog (common/UpdateEntry.tsx).
  "update.pill": "Update",
  "update.title": "Update to v{version}",
  "update.since": "What changed since v{version}",
  "update.loading": "Loading release notes…",
  "update.failed": "The release notes couldn't be loaded.",
  "update.empty": "No release notes for this version.",
  "update.allReleases": "All releases on GitHub",
  "update.capped": "{total} releases · newest {shown} shown",
  "update.later": "Later",
  "update.confirm": "Update",
  "update.pillProgress": "Updating {percent}%",
  "update.downloading": "Downloading. The app restarts on its own when it's done.",
  "update.progressBytes": "{received} MB of {total} MB",
  "update.progressReceived": "{received} MB",
  "update.installing": "Installing. The app is about to restart.",
  "update.hide": "Hide",
  "update.downloadFailed": "The download failed. Check your connection and try again.",
  "update.installFailed": "The update couldn't be installed. Try again.",
  "update.updating": "Updating…",

  // The companion in the corner, and the case she carries the box in.
  "companion.needsDecision": "Needs a decision",
  "companion.callCardClose": "Close",
  "companion.tapToChat": "{name}: tap to chat",
  "companion.inCall": "{name}: open the conversation (the voice chat goes on)",
  "companion.hangUp": "End voice chat",
  "companion.call": "Call {name}",
  "companion.mute": "Mute",
  "companion.unmute": "Unmute",
  "companion.grip": "Drag up to shrink",

  // Typing to the companion: the day's conversation at the door (companion/DoorChat.tsx).
  "door.title": "{name}",
  "door.close": "Close",
  "door.expand": "Larger",
  "door.shrink": "Smaller",
  "door.dropQuote": "Remove the passage",
  "door.empty": "What's on your mind?",
  "door.placeholder": "Message {name}…",
  "door.voiceStart": "Voice chat",
  "door.voiceEnd": "End voice chat",
  "door.voiceNoDevice": "This device can't hold a voice chat.",
  "door.voiceListening": "Listening",
  "door.voiceThinking": "Thinking",
  "door.voiceSpeaking": "Speaking",
  "door.failed": "Couldn't start this reply.",

  // The box's cards: where each item came from, and the case's own label.
  "box.bookFallback": "A book",
  "box.originBookPage": "{book} · p. {page}",
  "box.originDoor": "At the door · {date}",
  "box.originTalk": "Talk coach",
  "box.originRetell": "Retell",
  "box.notOnPhone": "This one opens on the iPad or the desk.",
  "box.label": "The box",
  "box.waiting": { one: "The box, {count} waiting", other: "The box, {count} waiting" },
  "box.cardKicker": "From the box",

  // A figure cited in a reply: the card, its chip fallback and its dialog.
  "figure.label": "Fig. {id} · p.{page}",
  "figure.number": "Fig. {id}",
  "figure.pageSuffix": "· p.{page}",
  "figure.notFound": "No figure {id} in this document.",
  "figure.loading": "Loading figure…",
  "figure.notRendered": "This figure could not be rendered.",
  "figure.rendering": "Rendering the figure…",

  // What the app says about sync (platform/sync/health.ts), shown as a dot
  // and, for an alert, one toast per app start.
  "sync.credentialsMissing":
    "Auto-sync is on but this device is signed out of Google — nothing is syncing.",
  "sync.engineStopped": "Auto-sync is on but the sync engine is not running.",
  "sync.neverSynced": "This device has never completed a sync.",
  "sync.neverSyncedWithError": "This device has never completed a sync. Last error: {error}",
  "sync.stalled": "No sync has succeeded for over a day.",
  "sync.stalledWithError": "No sync has succeeded for over a day. Last error: {error}",
  "sync.lastFailed": "Last sync failed: {error}",

  // Google Drive sign-in (platform/sync/auth.ts): thrown, caught by
  // SyncCard and shown as its error line.
  "auth.notConfigured": "Google client not configured",
  "auth.tokenRequestFailed": "Google token request failed (HTTP {status}): {text}",
  "auth.redirectCaptureFailed": "Google sign-in could not capture the redirect: {error}",
  "auth.signInTimedOut": "Google sign-in timed out waiting for the redirect",
  "auth.authorizationError": "Google authorization error: {error}",
  "auth.noRefreshToken":
    "Google did not return a refresh token; try removing the app under myaccount.google.com and signing in again.",

  // A pasted or dropped image (ai/image-utils.ts), shown as the chat's image
  // hint on failure.
  "image.noCanvasContext": "Could not process the image (no canvas context).",
  "image.tooLarge": "Image is too large after compression ({mb} MB, max 5 MB).",
  "image.decodeFailed": "Could not decode the image.",

  // The sidebar's items (base/shell-nav.ts).
  "nav.today": "Today",
  "nav.topics": "Topics",
  // The way out of a page, named for where it goes (common/BackButton.tsx).
  "nav.backTo": "Back to {place}",

  "intake.question": "Which topic should this go in?",
  "intake.pickedWaiting": "Going into “{topic}” once it's read",
  "intake.suggested": "Suggested",
  "intake.newTopic": "New topic",
  "intake.newTopicPlaceholder": "New topic name",
  "intake.create": "Add",
  "intake.reading": "Reading {host}…",
  "intake.readingAny": "Reading…",
  "intake.readyOne": "Done: {title}. Pick a topic to file it.",
  "intake.ready": "Done. Pick a topic to file it.",
  "intake.filedInto": "Filed in “{topic}”",
  "intake.sections": { one: "{count} section", other: "{count} sections" },
  "intake.pages": { one: "{count} page", other: "{count} pages" },
  "intake.skipped": "Not taken: {reason}",
  "intake.skippedAt": "Not taken: {reason} ({address})",
  "intake.open": "Open",
  "intake.failedLabel": "Not taken",
  "intake.elsewhere": "This link was taken in on another device. Pick its topic there.",
  "intake.topicFallback": "this topic",
  "intake.reason.noContent": "it has no text of its own",
  "intake.reason.notChosen": "not related enough, so it was skipped",
  "intake.reason.onlyOnPage": "the full text is only on the post's page, which this device can't read",
  "intake.reason.shortLink": "the short link didn't open",
  "intake.reason.unreadable": "the page couldn't be read",
  "intake.reason.nothingFiled": "it was read, but nothing in it could be filed",
  "intake.reason.unknown": "no reason given",
  "intake.reason.repoMissing": "GitHub has no such repository, or it's private",
  "intake.reason.siteRefused": "the site didn't hand over the document",
  "intake.reason.httpStatus": "the link didn't open (HTTP {status})",
  "intake.reason.failed": "this link couldn't be read",

  // --- Today (shelf/Vestibule.tsx, shelf/today.ts) ---------------------------
  "vestibule.title": "Today",
  "vestibule.continueReading": "Continue reading",
  "vestibule.nothingOpen": "Nothing open yet. Add a book to a topic in the library.",
  "vestibule.goToLibrary": "Go to library",
  "vestibule.yourTopics": "Your topics",
  "vestibule.allTopics": "All topics →",
  "vestibule.newTopic": "New topic",
  "vestibule.newTopicDescription": "A topic is one question and the books you read against it.",
  "vestibule.newTopicPlaceholder": "e.g. what makes JITs fast",
  "vestibule.create": "Create",
  "vestibule.noTopics": "No topics yet",
  "today.pageOf": "p. {page} of {pages}",
  "today.page": "p. {page}",
  "today.morning": "Good morning",
  "today.afternoon": "Good afternoon",
  "today.evening": "Good evening",
  "today.progress": "Reading progress",
  // Lumen's home bubble (companion/home-lumen.ts): {topic} is a short noun
  // phrase the model wrote about the last discussion, {page} the reading position.
  "today.recap": "Last time: {topic}, page {page}",
  "today.recapPage": "You left off on page {page}",

  // The license gate (ui/components/license, docs/platform/713): the
  // sign-in screen, the lock screen and its delete confirmation.
  "license.signIn.title": "Sign in to use Lumen",
  "license.signIn.body": "Lumen needs an account. Your books and conversations stay in your own Google Drive.",
  "license.signIn.withAppleBody": "Lumen needs an account. You can connect Google Drive separately to sync books and conversations.",
  "license.signIn.google": "Continue with Google",
  "license.signIn.apple": "Continue with Apple",
  "license.signIn.inBrowser": "Finish signing in in your browser…",
  "license.lock.expiredTitle": "Your free trial has ended",
  "license.lock.expiredBody": "Buy Lumen once to keep using it. Your books are in your Google Drive.",
  "license.lock.bannedTitle": "This account is suspended",
  "license.lock.bannedBody": "Your books are in your Google Drive.",
  "license.lock.offlineTitle": "Lumen can't check your account",
  "license.lock.offlineBody": "It hasn't reached the server for more than 7 days. Connect to the internet and try again.",
  "license.buy": "Buy · {price}",
  "license.restore": "Restore purchases",
  "license.deleteAccount": "Delete account",
  "license.signOut": "Sign out",
  "license.retry": "Try again",
  "license.refresh": "Refresh",
  "license.buyElsewhere": "Buy in Lumen on iPhone, iPad or Android with the same account, then refresh.",
  "license.checkoutOpened": "Finish paying in your browser, then refresh.",
  "license.delete.title": "Delete your account?",
  "license.delete.body": "This deletes your Lumen account. Your books in Google Drive stay where they are.",
  "license.error.unavailable": "Purchases aren't available on this device yet.",
  "license.error.failed": "That didn't work. Try again.",
  "license.error.pending": "Purchase received. It can take a minute to unlock.",
  "license.error.notYet": "No purchase on this account yet. If you just paid, wait a minute and refresh.",

  // On-device voice readiness prompt and background download progress (VoiceModelGate).
  "voiceGate.titlePrompt": "Download on-device voice",
  "voiceGate.titleDownloading": "Downloading on-device voice",
  "voiceGate.titleFailed": "Voice download paused",
  "voiceGate.titleReady": "On-device voice is ready",
  "voiceGate.descCall": "Voice calls need the on-device voice model (~{mb} MB from Hugging Face, downloaded once).",
  "voiceGate.descAudiobook": "Listening needs the on-device voice model (~{mb} MB from Hugging Face, downloaded once).",
  "voiceGate.descCallAndroid": "Voice calls need the on-device speech and listening models (~{mb} MB from Hugging Face, downloaded once).",
  "voiceGate.starting": "Starting download…",
  "voiceGate.progress": "{percent}% · {have} of {total} MB",
  "voiceGate.backgroundHint": "You can hide this and keep reading. We will let you know when it finishes.",
  "voiceGate.failedHint": "Stopped at {percent}%. Retry picks up where it left off.",
  "voiceGate.download": "Download",
  "voiceGate.resume": "Resume ({percent}%)",
  "voiceGate.hide": "Download in background",
  "voiceGate.retry": "Retry",
  "voiceGate.continue": "Continue",
  "voiceGate.pillDownloading": "Voice model {percent}%",
  "voiceGate.pillStarting": "Starting voice download…",
  "voiceGate.pillReady": "Voice model ready",
  "voiceGate.pillFailed": "Voice download paused",

  // Background book preparation for Lesson and Audiobook (BookPrepGate).
  "bookPrep.importTitle": "Prepare “{title}” in the background?",
  "bookPrep.importDesc": "Lumen will read through the book in the background so Lesson and Audiobook are ready when you want them. You can read other books in the meantime.",
  "bookPrep.importConfirm": "Prepare now",
  "bookPrep.importLater": "Not now",
  "bookPrep.progressTitle": "Preparing “{title}”",
  "bookPrep.phaseExtracting": "Extracting book text…",
  "bookPrep.phasePlan": "Mapping the book's structure…",
  "bookPrep.phaseChapters": "Reading chapters ({done} / {total})…",
  "bookPrep.phaseOverview": "Connecting the whole book…",
  "bookPrep.phaseAudiobook": "Preparing Audiobook Act 1…",
  "bookPrep.progressHint": "Lesson and Audiobook will light up as soon as preparation finishes. You can close this and keep reading.",
  "bookPrep.continueReading": "Keep reading",
  "bookPrep.failedTitle": "Couldn't finish preparing “{title}”",
  "bookPrep.failedHint": "Lesson and Audiobook will stay dimmed until this succeeds. Check your network or AI settings and tap Retry.",
  "bookPrep.retry": "Retry",
  "bookPrep.dismiss": "Close",
  "bookPrep.readyToast": "“{title}” is ready for Lesson and Audiobook",
  "bookPrep.buttonNotReady": "Needs preparation for Lesson & Audiobook — tap to prepare",
  "bookPrep.buttonPreparing": "Preparing in background… tap for progress",
} as const;
