import type { Translation } from "../types";
import type en from "./en";

// Brazilian Portuguese wording.
export default {
  title: "Ajustes",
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
    "O trabalho de rotina roda aqui em vez de no modelo acima: as refeições e o boletim noturno. Ninguém está esperando por ele, então um modelo mais barato não custa nada a você; quais tarefas pertencem a ele é o app que decide, não este ajuste. Ele usa o provedor acima.",
  "account.voiceFront": "Chamada de voz",
  "account.voiceFrontAuto": "Automático (modelo rápido)",
  "account.voiceFrontHint":
    "A primeira resposta rápida de uma chamada de voz roda aqui, antes de qualquer trabalho em segundo plano. Um modelo rápido responde antes; deixe o raciocínio desligado, a menos que as respostas fiquem superficiais demais. Um provedor que não consegue desligar o raciocínio usa o nível mais baixo. Ele usa o provedor acima.",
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
  "features.reading": "Leitura",
  "features.companionShow": "Mostrar {name}",
  "features.companionShowHint":
    "{name} fica no canto de todas as telas, inclusive no leitor. Desativado, o canto fica vazio; o botão na barra lateral, na tela inicial do celular e no menu Mais do leitor traz {name} de volta. A escolha fica neste dispositivo.",
  "features.companionName": "Nome do companheiro",
  "features.thisComputer": "Este computador",
  "features.autostart": "Abrir o Reading Partner quando este computador iniciar",
  "features.autostartHint":
    "Desativado por padrão. Ative na máquina que você quer que colete suas fontes o dia todo: junto com o ícone da bandeja, os seus boletins são montados quer você abra o app ou não. Este ajuste pertence a este computador e não vai para os seus outros dispositivos.",

  "optional.intro":
    "Chaves para serviços externos, todas opcionais. A chave de entrada de voz fica com as credenciais deste dispositivo e nunca é sincronizada, então cada dispositivo precisa da sua.",
  "optional.meals": "Refeições",
  "optional.mealsHint":
    "Planeje os cafés da manhã, almoços e jantares da semana, mantenha a lista de compras e avise quando comer outra coisa.",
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
    "O idioma que o iPhone escuta quando você segura a barra e fala. A fala é transcrita no celular e nunca é enviada. Falar outro idioma não gera uma transcrição imprecisa, e sim uma errada que parece certa, então escolha o idioma que você realmente fala.",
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
  "optional.sttKey": "Chave de API de STT",
  "optional.sttKeyReplace": "Substituir chave de API de STT",
  "optional.model": "Modelo",
  "optional.baseUrl": "URL base",
  "optional.sttHint":
    "Segure o microfone na caixa de chat para falar. O plano SenseVoice da SiliconFlow é gratuito e a chave de API funciona direto; qualquer serviço de transcrição compatível com OpenAI também serve.",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} satisfies Translation<typeof en>;
