import type { Translation } from "../types";
import type en from "./en";

export default {
  title: "設定",
  done: "完了",
  back: "戻る",
  "tab.account": "AI と同期",
  "tab.features": "機能",
  "tab.optional": "オプション",
  "tab.experiments": "Experiments",
  connected: "接続済み",
  save: "保存",
  signOut: "サインアウト",
  apiKey: "API キー",

  "thinking.off": "オフ",
  "thinking.low": "低",
  "thinking.medium": "中",
  "thinking.high": "高",

  "account.providers": "プロバイダ",
  "account.signInWith": "{name} でサインイン",
  "account.defaultConversation": "デフォルトの会話",
  "account.connectFirst": "デフォルトを選ぶには、先に上でプロバイダを接続してください。",
  "account.provider": "プロバイダ",
  "account.model": "モデル",
  "account.select": "選択…",
  "account.contextHint":
    "各モデルの横の数字はコンテキストウインドウです。このアプリは本を丸ごと読み込みます。ウインドウが小さいと、返信は収まるように資料を削り、何を削ったかを伝えます。",
  "account.everydayModel": "日常用モデル",
  "account.sameAsChat": "チャットと同じ",
  "account.everydayHint":
    "定型的な作業は上のモデルではなくこちらで実行されます：食事と、夜間のブリーフです。誰も待っていない作業なので、安いモデルでも困りません。どの作業がここに属するかはアプリが決めます。プロバイダは上と同じものを使います。",
  "account.voiceFront": "音声通話",
  "account.voiceFrontAuto": "自動（高速モデル）",
  "account.voiceFrontHint":
    "音声通話の最初の素早い返答はバックグラウンド作業より先にここで実行されます。速いモデルほど早く返答します。返答が浅すぎる場合を除き、思考はオフのままにしてください。思考をオフにできないプロバイダでは最も低いレベルが使われます。プロバイダは上と同じものを使います。",
  "account.thinking": "思考",
  "account.chat": "チャット",
  "account.lessonPrep": "授業の準備",
  "account.thinkingHint":
    "適応型モデルは質問ごとに実際にどれだけ考えるかを決めます。高いほど深く、ただし遅くなります。",
  "account.sync": "同期",

  "oauth.signInFailed": "サインインに失敗しました",
  "oauth.openFailed": "サインインページを開けませんでした",
  "oauth.invalidCode": "コードが無効です",
  "oauth.pasteHint":
    "サインイン後、アドレスバー（読み込みに失敗する localhost の URL）をコピーしてここに貼り付けてください。",
  "oauth.opening": "サインインページを開いています…",
  "oauth.completeInBrowser": "ブラウザで認証を完了してください…",
  "oauth.withCode": "コードでサインイン",
  "oauth.pastePlaceholder": "サインインコードまたは URL を貼り付け",
  "oauth.submit": "送信",
  "oauth.signsOutOthers": "ここでサインインすると、ほかのプロバイダからサインアウトします。",
  "oauth.requestingCode": "サインインコードを取得しています…",
  "oauth.openPage": "サインインページを開く",
  "oauth.enterCode": "{url} でこのコードを入力してください。認証を待っています…",
  "oauth.cancel": "キャンセル",
  "oauth.pasteInstead": "代わりにサインイン URL を貼り付ける",
  "oauth.tryAgain": "再試行",

  "key.replace": "API キーを置き換える",
  "key.signsOutOthers": "ここでキーを保存すると、ほかのプロバイダからサインアウトします。",
  "key.more": "その他のプロバイダ",
  "key.anthropicCredits":
    "Claude の Max、Ultra、Team プランには毎月の API クレジットが含まれます。受け取るには、claude.ai の設定の請求ページで Claude Console の組織をリンクします。",
  "key.geminiCredits":
    "Google AI Pro と Ultra プランには、Gemini API で使える毎月のクレジットが含まれます。Google AI Studio で受け取れます。請求先アカウントが必要です。",
  "custom.title": "カスタム（OpenAI 互換）",
  "custom.baseUrl": "ベース URL",
  "custom.baseUrlPlaceholder": "https://api.example.com/v1",
  "custom.model": "モデル",
  "custom.modelPlaceholder": "モデル名",
  "custom.loadingModels": "モデル一覧を取得中…",
  "custom.noModelList": "このエンドポイントはモデル一覧を返しません。モデル名を入力してください。",
  "custom.testing": "ツール呼び出しをテスト中…",
  "custom.testAndSave": "テストして保存",
  "custom.notHttps": "アドレスは https:// で始めてください。",
  "custom.invalidUrl": "有効なアドレスではありません。",
  "custom.noTools": "このエンドポイントはツール呼び出しに対応していないため、ここでは使えません。",
  "custom.auth": "エンドポイントがこの API キーを拒否しました。",
  "custom.failed": "テストリクエストに失敗しました：{detail}",

  "sync.drive": "Google ドライブ",
  "account.lumen": "Lumen アカウント",
  "sync.connectDrive": "Google ドライブに接続",
  "sync.disconnectDrive": "Google ドライブの接続を解除",
  "sync.optionalDrivePitch": "Google ドライブに接続すると、読書の進捗、マーク、本を同期できます。",
  "sync.never": "なし",
  "sync.justNow": "たった今",
  "sync.minutesAgo": { other: "{count} 分前" },
  "sync.failed": "同期操作に失敗しました",
  "sync.notConfigured": "Google クライアントが設定されていません。",
  "sync.signIn": "Google でサインイン",
  "sync.signedOutNote":
    "前回の同期以降の内容はこのデバイスにしかありません。再度サインインすると同期が再開します。ローカルのデータは失われません。",
  "sync.pitch":
    "読書の進み具合、マーク、本を自分の Google ドライブに同期します。サインインすると、アカウントのメールアドレスとこのデバイスが Lumen のバックエンドに登録され、失敗したバックグラウンド処理も報告されます。処理していた文章は送られません。",
  "sync.completeInBrowser": "ブラウザでサインインを完了してください…",
  "sync.lastSync": "前回の同期：{time}",
  "sync.auto": "自動的に同期",
  "sync.running": "同期中…",
  "sync.now": "今すぐ同期",

  "features.general": "一般",
  "features.language": "言語",
  "features.languageAuto": "自動（表示はシステム、AI はあなたに合わせる）",
  "features.languageHint":
    "アプリの表示言語であり、AI が書くすべての言語です：チャットの返信とノート。自動では、アプリはシステムの言語で表示され、AI はあなたが書いた言語で答えます。音声の文字起こしは常に話した言語に従います。",
  "features.paper": "紙の背景",
  "features.paperHint":
    "アプリ全体の背後の白――チャット、本棚、サイドバー、このダイアログ、本のページ――を生成り色の紙の色にします。色は一種類で、より暗い段階はありません。ダークモードではありません。この選択はこのデバイスにだけ保存されます。",
  "features.reading": "読書",
  "features.companionShow": "{name} を表示",
  "features.companionShowHint":
    "{name} はリーダーを含むすべての画面の隅にいます。オフにすると隅は空になり、サイドバー、スマートフォンのホーム画面、リーダーの「その他」メニューにある {name} ボタンで戻せます。この設定はこのデバイスにだけ保存されます。",
  "features.companionName": "コンパニオンの名前",
  "features.thisComputer": "このコンピュータ",
  "features.autostart": "コンピュータの起動時に Reading Partner を起動",
  "features.autostartHint":
    "デフォルトはオフです。一日中ソースを収集させたいマシンでオンにしてください。トレイと組み合わせれば、アプリを開いたかどうかに関係なくブリーフが作成されます。この設定はこのコンピュータのもので、ほかのデバイスには引き継がれません。",

  "optional.intro":
    "外部サービスのキーで、どれも任意です。音声入力のキーはこのデバイスの認証情報と一緒に保存され、同期されないため、デバイスごとに設定が必要です。",
  "optional.meals": "食事",
  "optional.mealsHint":
    "一週間の朝食・昼食・夕食を計画し、買い物リストを管理し、ほかのものを食べたときはそう伝えられます。",
  "optional.lessonPrep": "授業の準備",
  "optional.s2Key": "Semantic Scholar API キー",
  "optional.s2Placeholder": "任意",
  "optional.s2Hint":
    "semanticscholar.org の無料キーを使うと、論文の取得が止まる原因になる共有レート制限を避けられます。",
  "optional.openAlexKey": "OpenAlex API キー（任意）",
  "optional.openAlexPlaceholder": "任意",
  "optional.openAlexHint":
    "openalex.org の無料キーはリクエスト上限を引き上げるだけで、なくても論文の検索はできます。",
  "optional.voiceInput": "音声入力",
  "optional.voiceOutput": "音声出力",
  "optional.voiceCall": "音声通話",
  "optional.dictationLanguage": "音声入力の言語",
  "optional.dictationHint":
    "バーを押したまま話すときに iPhone が聞き取る言語です。音声はスマートフォン上で文字起こしされ、アップロードされません。ほかの言語で話すと、雑な文字起こしではなく、もっともらしい誤った文章になります。実際に話す言語に設定してください。",
  "optional.onDeviceVoice": "端末内の音声",
  "optional.onDeviceVoiceHint": "回答を読み上げる音声はこの端末上で動作します。",
  "optional.onDeviceVoiceSize": "回答を読み上げる音声はこの端末上で動作します。Hugging Face から一度だけ約 {mb} MB をダウンロードします。完了するまで回答は読み上げられません。",
  "optional.onDeviceVoiceCallHint": "聞き取りも読み上げも、この端末上で動作します。",
  "optional.onDeviceVoiceCallSize": "聞き取りも読み上げも、この端末上で動作します。Hugging Face から一度だけ約 {mb} MB をダウンロードします。完了するまで音声通話は使えません。",
  "optional.onDeviceVoiceDownload": "ダウンロード",
  "optional.onDeviceVoiceResume": "再開（{percent}%）",
  "optional.onDeviceVoiceStarting": "開始しています…",
  "optional.onDeviceVoiceProgress": "{percent}% · {have} / {total} MB",
  "optional.onDeviceVoiceFailed": "ダウンロードは {percent}% で止まりました。再試行すると中断したところから続けます。",
  "optional.onDeviceVoiceRetry": "再試行",
  "optional.onDeviceVoiceReady": "ダウンロード済み",
  "optional.sttKey": "音声認識 API キー",
  "optional.sttKeyReplace": "音声認識 API キーを置き換える",
  "optional.model": "モデル",
  "optional.baseUrl": "ベース URL",
  "optional.sttHint":
    "チャット欄のマイクを押したまま話します。SiliconFlow の SenseVoice プランは無料で、API キーはそのまま使えます。OpenAI 互換の文字起こしエンドポイントならどれでも使えます。",

  "experiments.intro":
    "Features that are not finished. Each one is off until you turn it on here, on this device. Turning one off only hides it: nothing is deleted, and turning it back on brings everything back.",
  "experiments.meals.name": "Meals",
  "experiments.meals.summary": "Plan the week's meals and keep the shopping list.",
  "experiments.companion.name": "{name}",
  "experiments.companion.summary":
    "The companion in the corner: hold it to talk or type, paste links to it, and the box of what it hands back.",
} satisfies Translation<typeof en>;
