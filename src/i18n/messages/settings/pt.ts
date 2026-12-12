import type { Translation } from "../types";
import type en from "./en";

// Brazilian Portuguese wording.
export default {
  title: "Ajustes",
  eyebrow: "Preferências",
  done: "OK",
  back: "Voltar",
  "tab.account": "IA e sincronização",
  "tab.features": "Recursos",
  "tab.optional": "Opcional",
  "tab.experiments": "Experiments",
  connected: "Conectado",
  save: "Salvar",
  signOut: "Sair",
  apiKey: "Chave de API",

  "thinking.off": "Desativado",
  "thinking.low": "Baixo",
  "thinking.medium": "Médio",
  "thinking.high": "Alto",

  "account.providers": "Provedores",
  "account.signInWith": "Entrar com {name}",
  "account.defaultConversation": "Conversa padrão",
  "account.connectFirst": "Conecte um provedor acima para escolher um padrão.",
  "account.provider": "Provedor",
  "account.model": "Modelo",
  "account.select": "Selecionar…",
  "account.contextHint":
    "O número ao lado de cada modelo é a janela de contexto dele. Este app coloca um livro inteiro nela; numa janela menor, a resposta corta material para caber e diz o que cortou.",
  "account.everydayModel": "Modelo do dia a dia",
  "account.sameAsChat": "Igual ao chat",
  "account.everydayHint":
    "O trabalho de rotina roda aqui em vez de no modelo acima: a preparação de aulas e a organização do que o app lembra sobre você. Ninguém está esperando por ele, então um modelo mais barato não custa nada a você; quais tarefas pertencem a ele é o app que decide, não este ajuste. Ele usa o provedor acima.",
  "account.voiceFront": "Chamada de voz",
  "account.voiceFrontAuto": "Automático",
  "account.voiceFrontHint":
    "O modo automático usa GPT-6.3 Astra (OpenAI) se ele estiver selecionado para o chat. Caso contrário, escolhe um modelo rápido. Nas chamadas com Astra, dispositivos compatíveis enviam à OpenAI a gravação de cada fala e, durante a leitura, também o texto selecionado e trechos visíveis. Se o áudio não for enviado, a chamada usa a transcrição local.",
  "account.thinking": "Raciocínio",
  "account.chat": "Chat",
  "account.lessonPrep": "Preparação de aulas",
  "account.thinkingHint":
    "Modelos adaptativos decidem a cada pergunta quanto raciocinar de fato; mais alto = mais profundo, porém mais lento.",
  "account.sync": "Sincronização",

  "oauth.signInFailed": "Falha ao entrar",
  "oauth.openFailed": "Não foi possível abrir a página de login",
  "oauth.invalidCode": "Código inválido",
  "oauth.pasteHint":
    "Depois de entrar, copie a barra de endereço (a URL localhost que não carrega) e cole aqui.",
  "oauth.opening": "Abrindo a página de login…",
  "oauth.completeInBrowser": "Conclua a autorização no navegador…",
  "oauth.withCode": "Entrar com um código",
  "oauth.pastePlaceholder": "Cole o código ou a URL de login",
  "oauth.submit": "Enviar",
  "oauth.signsOutOthers": "Entrar aqui desconecta os outros provedores.",
  "oauth.requestingCode": "Solicitando um código de login…",
  "oauth.openPage": "Abrir página de login",
  "oauth.enterCode": "Digite este código em {url}. Aguardando autorização…",
  "oauth.cancel": "Cancelar",
  "oauth.pasteInstead": "Colar a URL de login",
  "oauth.tryAgain": "Tentar novamente",

  "key.replace": "Substituir chave de API",
  "key.signsOutOthers": "Salvar uma chave aqui desconecta os outros provedores.",
  "key.more": "Mais provedores",
  "key.anthropicCredits":
    "Os planos Claude Max, Ultra e Team incluem créditos de API mensais. Para resgatá-los, vincule uma organização do Claude Console em Faturamento, nas configurações do claude.ai.",
  "key.geminiCredits":
    "Os planos Google AI Pro e Ultra incluem créditos mensais que funcionam com a API Gemini. Resgate-os no Google AI Studio; é necessária uma conta de faturamento.",
  "custom.title": "Personalizado (compatível com OpenAI)",
  "custom.baseUrl": "URL base",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "Modelo",
  "custom.modelPlaceholder": "Nome do modelo",
  "custom.loadingModels": "Carregando modelos…",
  "custom.noModelList": "Este endpoint não lista modelos; digite o nome do modelo.",
  "custom.testing": "Testando chamadas de ferramentas…",
  "custom.testAndSave": "Testar e salvar",
  "custom.notHttps": "O endereço deve começar com https://.",
  "custom.invalidUrl": "Esse não é um endereço válido.",
  "custom.noTools": "Este endpoint não suporta chamadas de ferramentas, então não pode ser usado aqui.",
  "custom.auth": "O endpoint recusou esta chave de API.",
  "custom.failed": "A solicitação de teste falhou: {detail}",

  "sync.drive": "Google Drive",
  "account.lumen": "Conta do Lumen",
  "sync.connectDrive": "Conectar o Google Drive",
  "sync.disconnectDrive": "Desconectar o Google Drive",
  "sync.optionalDrivePitch": "Conecte o Google Drive para sincronizar o progresso de leitura, as marcações e os livros.",
  "sync.never": "Nunca",
  "sync.justNow": "Agora mesmo",
  "sync.minutesAgo": { one: "Há {count} minuto", other: "Há {count} minutos" },
  "sync.failed": "Falha na sincronização",
  "sync.notConfigured": "O cliente do Google não está configurado.",
  "sync.signIn": "Entrar com o Google",
  "sync.signedOutNote":
    "Tudo desde a última sincronização está só neste dispositivo. Entre novamente para retomar; nada local é perdido.",
  "sync.pitch":
    "Sincronize o progresso de leitura, as marcações e os livros com o seu próprio Google Drive. Ao entrar, o e-mail da sua conta e este dispositivo também são registrados no backend do Lumen, e as tarefas em segundo plano que falham são informadas a ele, sem o texto delas.",
  "sync.completeInBrowser": "Conclua o login no navegador…",
  "sync.lastSync": "Última sincronização: {time}",
  "sync.auto": "Sincronizar automaticamente",
  "sync.running": "Sincronizando…",
  "sync.now": "Sincronizar agora",

  "features.general": "Geral",
  "features.language": "Idioma",
  "features.languageAuto": "Automático (app: sistema; IA: seu idioma)",
  "features.languageHint":
    "O idioma do app e de tudo o que a IA escreve: respostas do chat e notas. No automático, o app usa o idioma do sistema e a IA responde no idioma em que você escreve. A transcrição de voz sempre segue o que você fala.",
  "features.paper": "Fundo de papel",
  "features.paperHint":
    "Troca o branco por trás de todo o app (chats, estantes, barras laterais, esta janela e as páginas dos livros) por uma cor de papel off-white. Há um só tom e nenhum mais escuro; não é um modo escuro. A escolha fica neste dispositivo.",
  "features.theme": "Aparência",
  "features.themeDefault": "Padrão",
  "features.themePaper": "Papel",
  "features.themeDark": "Escuro",
  "features.themeHint":
    "Escolha a paleta deste dispositivo: claro neutro padrão, tom de papel quente ou modo escuro. Fica apenas neste dispositivo.",
  "features.reading": "Leitura",
  "features.companionName": "Nome do companheiro",
  "features.thisComputer": "Este computador",
  "features.autostart": "Abrir o Reading Partner quando este computador iniciar",
  "features.autostartHint":
    "Desativado por padrão. Ative na máquina que você deixa ligada: junto com o ícone da bandeja, sua biblioteca fica sincronizada e a memória que a IA guarda das suas conversas fica em dia, quer você abra o app ou não. Este ajuste pertence a este computador e não vai para os seus outros dispositivos.",

  "optional.intro":
    "Chaves para serviços externos e downloads locais, todos opcionais.",
  "optional.lessonPrep": "Preparação de aulas",
  "optional.s2Key": "Chave de API do Semantic Scholar",
  "optional.s2Placeholder": "Opcional",
  "optional.s2Hint":
    "Uma chave gratuita do semanticscholar.org evita os limites de uso compartilhados que travam a busca de artigos.",
  "optional.openAlexKey": "Chave de API do OpenAlex (opcional)",
  "optional.openAlexPlaceholder": "Opcional",
  "optional.openAlexHint":
    "Uma chave gratuita do openalex.org apenas aumenta o limite de requisições; a busca de artigos funciona sem ela.",
  "optional.voiceInput": "Entrada de voz",
  "optional.voiceOutput": "Saída de voz",
  "optional.voiceCall": "Chamada de voz",
  "optional.dictationLanguage": "Idioma do ditado",
  "optional.dictationHint":
    "O idioma que este dispositivo escuta quando você segura para falar. A fala é transcrita no dispositivo. Ao enviar um ditado sem edição para o GPT-6.3 Astra, a gravação também pode ser enviada. Falar outro idioma não gera uma transcrição imprecisa, e sim uma errada que parece certa, então escolha o idioma que você realmente fala.",
  "optional.onDeviceVoice": "Voz no dispositivo",
  "optional.onDeviceVoiceHint": "A voz que lê as respostas em voz alta funciona neste dispositivo.",
  "optional.onDeviceVoiceSize": "A voz que lê as respostas em voz alta funciona neste dispositivo. Um download único de {mb} MB do Hugging Face. Até terminar, as respostas não são lidas em voz alta.",
  "optional.onDeviceVoiceCallHint": "Ouvir e falar funcionam neste dispositivo.",
  "optional.onDeviceVoiceCallSize": "Ouvir e falar funcionam neste dispositivo. Um download único de {mb} MB do Hugging Face. Até terminar, as chamadas de voz não estão disponíveis.",
  "optional.onDeviceVoiceDownload": "Baixar",
  "optional.onDeviceVoiceResume": "Retomar ({percent}%)",
  "optional.onDeviceVoiceStarting": "Iniciando…",
  "optional.onDeviceVoiceProgress": "{percent}% · {have} de {total} MB",
  "optional.onDeviceVoiceFailed": "O download parou em {percent}%. Tentar de novo continua de onde parou.",
  "optional.onDeviceVoiceRetry": "Tentar de novo",
  "optional.onDeviceVoiceReady": "Baixada",
  "optional.onDeviceVoiceReplace": "Substituir pela mais recente",
  "optional.onDeviceVoiceUpdateHint": "Há um modelo de voz local mais recente ({mb} MB). Substitua para atualizar.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
  "experiments.audiobook.name": "Sala de palestras (audiolivro de 30 min)",
  "experiments.audiobook.summary":
    "Uma apresentação guiada de 30 minutos sobre livros de não ficção em EPUB, com um quadro que exibe os argumentos em tempo real e narração sincronizada frase a frase. Você pode interromper para fazer perguntas e fixar as perguntas e respostas como notas ao lado da frase correspondente.",
} satisfies Translation<typeof en>;
