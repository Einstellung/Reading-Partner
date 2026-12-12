import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "Réglages",
  eyebrow: "Préférences",
  done: "OK",
  back: "Retour",
  "tab.account": "IA et synchro",
  "tab.features": "Fonctions",
  "tab.optional": "Facultatif",
  "tab.experiments": "Experiments",
  connected: "Connecté",
  save: "Enregistrer",
  signOut: "Se déconnecter",
  apiKey: "Clé API",

  "thinking.off": "Désactivé",
  "thinking.low": "Faible",
  "thinking.medium": "Moyen",
  "thinking.high": "Élevé",

  "account.providers": "Fournisseurs",
  "account.signInWith": "Se connecter avec {name}",
  "account.defaultConversation": "Conversation par défaut",
  "account.connectFirst": "Connectez un fournisseur ci-dessus pour choisir une valeur par défaut.",
  "account.provider": "Fournisseur",
  "account.model": "Modèle",
  "account.select": "Choisir…",
  "account.contextHint":
    "Le nombre à côté de chaque modèle est sa fenêtre de contexte. Cette app y place un livre entier ; avec une fenêtre plus petite, la réponse retire du contenu pour tenir et indique ce qu'elle a retiré.",
  "account.everydayModel": "Modèle du quotidien",
  "account.sameAsChat": "Comme pour le chat",
  "account.everydayHint":
    "Les tâches de routine tournent ici plutôt que sur le modèle ci-dessus : la préparation des cours et le tri de ce que l'app retient de vous. Personne ne les attend, donc un modèle moins cher ne vous coûte rien ; c'est l'app qui décide quelles tâches en relèvent, pas ce réglage. Il utilise le fournisseur ci-dessus.",
  "account.voiceFront": "Appel vocal",
  "account.voiceFrontAuto": "Automatique",
  "account.voiceFrontHint":
    "Le mode automatique utilise GPT-6.3 Astra (OpenAI) si ce modèle est sélectionné pour le chat. Sinon, il choisit un modèle rapide. Lors d'un appel avec Astra, les appareils compatibles envoient à OpenAI l'enregistrement de chaque prise de parole, ainsi que le texte sélectionné et des extraits visibles pendant la lecture. Si aucun audio n'est envoyé, l'appel utilise la transcription locale.",
  "account.thinking": "Réflexion",
  "account.chat": "Chat",
  "account.lessonPrep": "Préparation des cours",
  "account.thinkingHint":
    "Les modèles adaptatifs décident à chaque question combien réfléchir réellement ; plus élevé = plus approfondi mais plus lent.",
  "account.sync": "Synchronisation",

  "oauth.signInFailed": "Échec de la connexion",
  "oauth.openFailed": "Impossible d'ouvrir la page de connexion",
  "oauth.invalidCode": "Code non valide",
  "oauth.pasteHint":
    "Après vous être connecté, copiez la barre d'adresse (l'URL localhost qui ne se charge pas) et collez-la ici.",
  "oauth.opening": "Ouverture de la page de connexion…",
  "oauth.completeInBrowser": "Terminez l'autorisation dans votre navigateur…",
  "oauth.withCode": "Se connecter avec un code",
  "oauth.pastePlaceholder": "Collez le code ou l'URL de connexion",
  "oauth.submit": "Valider",
  "oauth.signsOutOthers": "Se connecter ici déconnecte les autres fournisseurs.",
  "oauth.requestingCode": "Demande d'un code de connexion…",
  "oauth.openPage": "Ouvrir la page de connexion",
  "oauth.enterCode": "Saisissez ce code sur {url}. En attente de l'autorisation…",
  "oauth.cancel": "Annuler",
  "oauth.pasteInstead": "Coller plutôt l'URL de connexion",
  "oauth.tryAgain": "Réessayer",

  "key.replace": "Remplacer la clé API",
  "key.signsOutOthers": "Enregistrer une clé ici déconnecte les autres fournisseurs.",
  "key.more": "Plus de fournisseurs",
  "key.anthropicCredits":
    "Les forfaits Claude Max, Ultra et Team incluent des crédits API mensuels. Pour les obtenir, liez une organisation Claude Console dans Facturation, dans les paramètres de claude.ai.",
  "key.geminiCredits":
    "Les forfaits Google AI Pro et Ultra incluent des crédits mensuels utilisables avec l'API Gemini. Récupérez-les dans Google AI Studio ; un compte de facturation est nécessaire.",
  "custom.title": "Personnalisé (compatible OpenAI)",
  "custom.baseUrl": "URL de base",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Modèle",
  "custom.modelPlaceholder": "Nom du modèle",
  "custom.loadingModels": "Chargement des modèles…",
  "custom.noModelList": "Ce point d’accès ne liste aucun modèle ; saisissez le nom du modèle.",
  "custom.testing": "Test des appels d’outils…",
  "custom.testAndSave": "Tester et enregistrer",
  "custom.notHttps": "L’adresse doit commencer par https://.",
  "custom.invalidUrl": "Ce n’est pas une adresse valide.",
  "custom.noTools": "Ce point d’accès ne prend pas en charge les appels d’outils et ne peut pas être utilisé ici.",
  "custom.auth": "Le point d’accès a refusé cette clé API.",
  "custom.failed": "La requête de test a échoué : {detail}",

  "sync.drive": "Google Drive",
  "account.lumen": "Compte Lumen",
  "sync.connectDrive": "Connecter Google Drive",
  "sync.disconnectDrive": "Déconnecter Google Drive",
  "sync.optionalDrivePitch": "Connectez Google Drive pour synchroniser votre progression, vos annotations et vos livres.",
  "sync.never": "Jamais",
  "sync.justNow": "À l'instant",
  "sync.minutesAgo": { one: "Il y a {count} minute", other: "Il y a {count} minutes" },
  "sync.failed": "La synchronisation a échoué",
  "sync.notConfigured": "Le client Google n'est pas configuré.",
  "sync.signIn": "Se connecter avec Google",
  "sync.signedOutNote":
    "Tout ce qui date d'après la dernière synchronisation n'existe que sur cet appareil. Reconnectez-vous pour reprendre ; rien de local n'est perdu.",
  "sync.pitch":
    "Synchronisez la progression de lecture, les annotations et les livres avec votre propre Google Drive. La connexion enregistre aussi l'e-mail de votre compte et cet appareil auprès du backend de Lumen, et lui signale les tâches en arrière-plan qui échouent, sans leur texte.",
  "sync.completeInBrowser": "Terminez la connexion dans votre navigateur…",
  "sync.lastSync": "Dernière synchronisation : {time}",
  "sync.auto": "Synchroniser automatiquement",
  "sync.running": "Synchronisation…",
  "sync.now": "Synchroniser",

  "features.general": "Général",
  "features.language": "Langue",
  "features.languageAuto": "Auto (app : système, IA : votre langue)",
  "features.languageHint":
    "La langue de l'app et de tout ce qu'écrit l'IA : réponses du chat et notes. En mode auto, l'app s'affiche dans la langue du système et l'IA répond dans la langue dans laquelle vous écrivez. La transcription vocale suit toujours la langue parlée.",
  "features.paper": "Fond papier",
  "features.paperHint":
    "Remplace le blanc derrière toute l'app (chats, étagères, barres latérales, cette fenêtre et les pages d'un livre) par une couleur de papier crème. Il n'y a qu'une teinte, sans niveau plus sombre ; ce n'est pas un mode sombre. Le choix reste sur cet appareil.",
  "features.theme": "Apparence",
  "features.themeDefault": "Par défaut",
  "features.themePaper": "Papier",
  "features.themeDark": "Sombre",
  "features.themeHint":
    "Choisissez la palette de cet appareil : clair neutre par défaut, teinte papier chaud ou mode sombre. Enregistré sur cet appareil.",
  "features.reading": "Lecture",
  "features.companionName": "Nom du compagnon",
  "features.thisComputer": "Cet ordinateur",
  "features.autostart": "Ouvrir Reading Partner au démarrage de cet ordinateur",
  "features.autostartHint":
    "Désactivé par défaut. Activez-le sur la machine que vous laissez allumée : avec l'icône de la barre système, votre bibliothèque reste synchronisée et la mémoire que l'IA garde de vos conversations reste à jour, que vous ayez ouvert l'app ou non. Ce réglage appartient à cet ordinateur et n'est pas transmis à vos autres appareils.",

  "optional.intro":
    "Des clés pour des services externes et des téléchargements locaux, tous facultatifs.",
  "optional.lessonPrep": "Préparation des cours",
  "optional.s2Key": "Clé API Semantic Scholar",
  "optional.s2Placeholder": "Facultatif",
  "optional.s2Hint":
    "Une clé gratuite de semanticscholar.org évite les limites de débit partagées qui bloquent la récupération des articles.",
  "optional.openAlexKey": "Clé API OpenAlex (facultatif)",
  "optional.openAlexPlaceholder": "Facultatif",
  "optional.openAlexHint":
    "Une clé gratuite d'openalex.org ne fait que relever la limite de requêtes ; la recherche d'articles fonctionne sans elle.",
  "optional.voiceInput": "Saisie vocale",
  "optional.voiceOutput": "Sortie vocale",
  "optional.voiceCall": "Appel vocal",
  "optional.dictationLanguage": "Langue de dictée",
  "optional.dictationHint":
    "La langue que cet appareil écoute quand vous maintenez pour parler. La parole est transcrite sur l’appareil. Si vous envoyez une dictée non modifiée à GPT-6.3 Astra, l’enregistrement peut être joint. Parler une autre langue ne donne pas une transcription approximative mais une transcription fausse et convaincante : choisissez la langue que vous parlez vraiment.",
  "optional.onDeviceVoice": "Voix sur l’appareil",
  "optional.onDeviceVoiceHint": "La voix qui lit les réponses à voix haute fonctionne sur cet appareil.",
  "optional.onDeviceVoiceSize": "La voix qui lit les réponses à voix haute fonctionne sur cet appareil. Un téléchargement unique de {mb} Mo depuis Hugging Face. Tant qu’il n’est pas terminé, les réponses ne sont pas lues à voix haute.",
  "optional.onDeviceVoiceCallHint": "L’écoute et la parole fonctionnent toutes deux sur cet appareil.",
  "optional.onDeviceVoiceCallSize": "L’écoute et la parole fonctionnent toutes deux sur cet appareil. Un téléchargement unique de {mb} Mo depuis Hugging Face. Tant qu’il n’est pas terminé, les appels vocaux ne sont pas disponibles.",
  "optional.onDeviceVoiceDownload": "Télécharger",
  "optional.onDeviceVoiceResume": "Reprendre ({percent} %)",
  "optional.onDeviceVoiceStarting": "Démarrage…",
  "optional.onDeviceVoiceProgress": "{percent} % · {have} sur {total} Mo",
  "optional.onDeviceVoiceFailed": "Le téléchargement s’est arrêté à {percent} %. Réessayer reprend là où il s’est arrêté.",
  "optional.onDeviceVoiceRetry": "Réessayer",
  "optional.onDeviceVoiceReady": "Téléchargée",
  "optional.onDeviceVoiceReplace": "Remplacer par la dernière",
  "optional.onDeviceVoiceUpdateHint": "Un modèle vocal local plus récent est disponible ({mb} Mo). Remplacez pour mettre à jour.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
  "experiments.audiobook.name": "Salle de conférence (livre audio de 30 min)",
  "experiments.audiobook.summary":
    "Une présentation guidée de 30 minutes consacrée à des ouvrages de non-fiction au format EPUB, avec un tableau où les arguments s’affichent en direct et une narration synchronisée phrase par phrase. Vous pouvez interrompre la présentation pour poser des questions et épingler les échanges en note à côté de la phrase concernée.",
} satisfies Translation<typeof en>;
