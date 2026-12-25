(function () {
  "use strict";

  var STORAGE_KEY = "lumen-site-lang";

  var ZH = {
    "meta.title": "Lumen — 本地优先的 AI 伴读伙伴（书籍与论文）",
    "meta.description": "用可点击页码引文、可交互讲解图、可随时打断的讲书厅和长期阅读记忆深读 PDF 与 EPUB。本地优先，支持自有 AI 账号与 API Key，覆盖 macOS、Windows、iOS 和 Android。",

    "nav.features": "核心特性",
    "nav.capabilities": "完整能力",
    "nav.pricing": "定价",
    "nav.download": "下载",
    "nav.privacy": "隐私",

    "hero.eyebrow": "本地优先 · 自带 AI",
    "hero.title": "真正坐在<em>书页旁边</em>的<br>AI 伴读伙伴。",
    "hero.lead": "把克制的 PDF 与固定页 EPUB 阅读器，和可点击页码引文、可交互讲解图、可打断的 30 分钟讲书厅以及长期阅读记忆融为一体。数据本地优先，覆盖 macOS、Windows、iPad、iPhone 与 Android。",
    "hero.ctaPrimary": "免费下载",
    "hero.ctaSecondary": "浏览核心特性",
    "hero.note": "macOS · Windows · iPad · iPhone · Android — 免费保留 1 本在读书籍 · $9.99 一次性买断",
    "hero.caption": "固定页 EPUB 与 PDF 共用同一张安静的纸面书桌——真实页码、持久标注、AI 笔、语音通话与讲书厅触手可及。",

    "pillars.heading": "为深读而生，而不是把文字复制到聊天框。",
    "pillars.p1Title": "锚定真实页码与图表",
    "pillars.p1Body": "EPUB 与 PDF 一样切分为固定页码，每个 [p.N] 引文标签都能一键跳回原句并高亮；图表直接从原书裁剪呈现。",
    "pillars.p2Title": "开口之前已经备好课",
    "pillars.p2Body": "打开综述会自动抓取 arXiv 与 OpenAlex 引用论文并整理讲义；打开书籍会在后台生成章节脉络与跨章关系图。",
    "pillars.p3Title": "真正属于你的本地文件",
    "pillars.p3Body": "书籍、高亮、笔记、对话和阅读记忆都以文件形式保存在本机，可选通过你自己的 Google Drive 文件夹透明同步。",

    "features.kicker": "Lumen 核心体验",
    "features.title": "认真读书的人一直想要的工具",
    "features.subtitle": "无论是硬核数学推导还是厚重社科专著，讲解都能互动、能听、能随时回到原书核对。",

    "spot1.kicker": "01 · 可交互讲解图",
    "spot1.title": "能拖能动的讲解图，直接长在回复里",
    "spot1.body": "当纯文字不够直观时，Lumen 会在解释下方直接生成可操作的 SVG、D3、three.js 或 KaTeX 交互图，配合分步讲解按钮与实时读数。",
    "spot1.b1": "滑块、旋转坐标轴与参数联动均由真实数据实时计算",
    "spot1.b2": "本地沙箱运行、零外网请求，支持离线重开",
    "spot1.b3": "分步讲解条支持暂停、切换任意一步并直接针对该步追问",

    "spot2.kicker": "02 · 讲书厅与语音通话",
    "spot2.title": "30 分钟听完一本书，随时开口打断提问",
    "spot2.body": "将厚重的非虚构 EPUB 拆成五幕互动讲座并配同步黑板。核心命题、逻辑链和原书引文留在视野里，开口插话问完后自动从原句接上。",
    "spot2.b1": "动态黑板串联核心命题、因果推导与可点击 [p.N] 原文",
    "spot2.b2": "同流插话问答直接保留在讲稿时间线中，重开仍可回看",
    "spot2.b3": "支持端侧语音听写与边读边聊的全双工语音通话",
    "spot2.note": "讲书厅目前在「设置 › 实验室」中为 EPUB 书籍开启。端侧语音通话与听写需要 iOS 26+、macOS 26+（Apple Silicon）或兼容的 Android 设备。",

    "spot3.kicker": "03 · 长期阅读记忆",
    "spot3.title": "记住你读懂了什么，也记住哪里卡过壳",
    "spot3.body": "每次阅读结束，Lumen 会悄悄沉淀简短的观察笔记到本地。隔几天回来，书旁就会出现上次聊到的话题与页码，还能跨主题调用你的理解。",
    "spot3.b1": "「今天」主页直接呈现当前页码与上次讨论的话题气泡",
    "spot3.b2": "跨主题检索把之前读过的书与论文自动连成一张网",
    "spot3.b3": "觉得它记错了？直接在对话里说一声，它会主动修正",

    "spot4.kicker": "04 · 桌面、iPad 与手机",
    "spot4.title": "<span class=\"nowrap\">桌面与 iPad 深读，</span><span class=\"nowrap\">手机随手接上</span>",
    "spot4.body": "桌面与 iPad 提供完整的固定页书桌——支持触控悬浮栏、Apple Pencil 划线与 AI 笔；手机端以重排 EPUB 无缝接续同一页码，PDF 则以分站式导读带你高效读完。",
    "spot4.b1": "macOS、Windows 与 iPad 共享完整的固定页阅读桌与 AI 笔",
    "spot4.b2": "通过你自己的 Google Drive 文件夹同步页码、标注与对话",
    "spot4.b3": "移动端按需拉取单本电子书，节省 iPhone 与 Android 存储空间",

    "cap.kicker": "完整工作流",
    "cap.title": "从原始文献到真正讲得明白",
    "cap.subtitle": "所有环节都在本地文件上协同工作，直接驱动于你信任的 AI 服务商。",

    "cap.c1Label": "后台备课",
    "cap.c1Title": "自动备课与章节脉络",
    "cap.c1Body": "面对学术综述，Lumen 自动挑出 15–20 篇核心引用，从 arXiv 与 OpenAlex 拉取全文并逐篇消化成讲义；面对专著，则生成章节骨架与跨章关系图。",
    "cap.c2Label": "网页成书",
    "cap.c2Title": "粘贴链接直接编入书架",
    "cap.c2Body": "把 arXiv / OpenReview PDF、深度长文或网页链接直接粘进对话，Lumen 会自动抓取、提炼、编成电子书，并在同一回合里和当前书籍对照讨论。",
    "cap.c3Label": "输出检验",
    "cap.c3Title": "复述梳理与演讲排练",
    "cap.c3Body": "检验自己是否真的读懂。Lumen 可以跨多本书与论文逐章向你发问，沉淀成演讲大纲，并在口头排练后给出逐段复盘建议。",
    "cap.c4Label": "九种界面语言",
    "cap.c4Title": "纸白、暖纸与深色模式",
    "cap.c4Body": "一键切换纸白、护眼暖纸与精调暗色三套主题。内置中、英、日、韩等九种语言，也可自动跟随你阅读的语种。",

    "byok.label": "零加价 · 零锁定",
    "byok.title": "自带 AI —— ChatGPT 登录与 25+ API 服务商",
    "byok.body": "支持通过 OAuth 直接登录你的 ChatGPT 订阅，或填入任意偏好服务商的 API Key。请求由设备直连对应服务商，不转售、不加价，也没有追踪 SDK。",
    "byok.chatgpt": "ChatGPT 订阅登录 (OAuth)",
    "byok.custom": "自定义 OpenAI 兼容接口",
    "byok.caption": "API Key 仅保存在本机，不会进入 Google Drive 同步，也只会发送给你对应的服务商。",

    "pricing.kicker": "定价",
    "pricing.title": "简单、透明、一次买断",
    "pricing.subtitle": "先免费深读一本书，没有时间限制；书架变满时再一次升级。",
    "pricing.freeTitle": "免费版",
    "pricing.freePeriod": "永久免费",
    "pricing.freeDesc": "不限时体验全部阅读与伴读能力，同时保留 1 本在读书籍。",
    "pricing.f1": "书库中同时保留 1 本在读书籍或文档",
    "pricing.f2": "完整的本地 PDF 与固定页 EPUB 阅读、高亮与批注",
    "pricing.f3": "可点击引文、交互讲解图与自带 AI 对话",
    "pricing.f4": "无时间限制，无需账号，无需信用卡",
    "pricing.freeCta": "免费下载",

    "pricing.proBadge": "一次性买断",
    "pricing.proPeriod": "美元，一次性付费",
    "pricing.proDesc": "一次购买，跨设备解锁无限书库。",
    "pricing.p1": "书库可存放无限数量的书籍与文档",
    "pricing.p2": "一个 Lumen 账号通用 macOS、Windows、iOS、iPadOS 与 Android",
    "pricing.p3": "通过你自己的 Google Drive 文件夹跨设备同步",
    "pricing.p4": "自带 AI —— 模型用量由你选定的服务商直接计费",
    "pricing.p5": "支持 14 天全额退款（<a href=\"refund.html\">查看细则</a>）",
    "pricing.proCta": "获取 Lumen Pro — $9.99",
    "pricing.footnote": "桌面端（macOS 与 Windows）及 Android 直接下载版的网页结账由 <strong>Creem</strong>（Merchant of Record）安全处理并自动计算税费；iOS 与 Google Play 内购分别由 Apple App Store 与 Google Play 处理。",

    "dl.kicker": "下载",
    "dl.title": "<span class=\"nowrap\">桌面、iPad 与手机，</span><span class=\"nowrap\">现在即可开始</span>",
    "dl.subtitle": "安装包由 Cloudflare R2 全球分发，iPad 与 iPhone 通过 TestFlight 安装。",
    "dl.macMeta": "Apple Silicon · macOS 14+",
    "dl.macBtn": "下载 .dmg",
    "dl.winMeta": "Windows 10 / 11 · x64",
    "dl.winBtn": "下载 .exe",
    "dl.andMeta": "签名 arm64 APK",
    "dl.andBtn": "下载 .apk",
    "dl.appleTitle": "iPad 与 iPhone",
    "dl.appleBadge": "TestFlight 公测",
    "dl.iosMeta": "iPadOS 26+ 与 iOS 26+ · 通用应用",
    "dl.appleDesc": "iPad 上享有完整的固定页阅读桌与 Apple Pencil 划线批注；iPhone 上支持重排 EPUB 阅读与 PDF 分站式导读。",
    "dl.iosBtn": "加入 TestFlight &rarr;",
    "dl.appleNote": "通过 Apple TestFlight 免费加入",
    "dl.qrCaption": "用 iPad 或 iPhone 扫码",
    "dl.footnote": "通过 Cloudflare R2 全球直连分发 · <a href=\"https://github.com/Einstellung/Reading-Partner/releases\">在 GitHub 查看更新日志与历史版本</a>",

    "faq.title": "常见问题",
    "faq.q1": "什么是“自带 AI”，支持哪些服务商？",
    "faq.a1": "Lumen 收费解锁的是阅读软件本身。AI 对话、交互讲解图、自动备课与讲书厅使用你自己的 ChatGPT 订阅登录（OAuth）或超过 25 家服务商的 API Key，包括 OpenAI API、Gemini、DeepSeek、OpenRouter、xAI、Groq、Moonshot / Kimi、Qwen、MiniMax、Together、Fireworks、Cerebras 以及任意自定义 OpenAI 兼容接口。请求由本机直连服务商，零转售、零加价。",
    "faq.q2": "免费版“同时 1 本书”是怎么算的？",
    "faq.a2": "安装 Lumen 后可免费在书库中同时保留 1 本在读书籍或文档，没有时间限制，也不需要登录或绑卡。阅读、高亮、笔记、可点击引文与自带 AI 对话全部可用。需要同时存放更多书籍时，登录并一次升级 Lumen Pro 即可。",
    "faq.q3": "买一次 Lumen Pro 能在所有设备上使用吗？",
    "faq.a3": "可以。Lumen Pro 授权绑定你的 Lumen 账号，在 macOS、Windows、iOS、iPadOS 和 Android 上登录同一账号即可共享无限书库权益。",
    "faq.q4": "我的书籍、高亮和阅读记忆存在哪里？",
    "faq.a4": "所有内容都优先以文件形式保存在你的本机。开启 Google Drive 同步后，数据会同步到你自己的云盘可见文件夹 Reading Partner（仅使用 <code>drive.file</code> 权限）。AI API Key 永不同步，只留在当前设备上。",
    "faq.q5": "退款政策是什么？",
    "faq.a5": "通过网页端（Creem）购买的 Lumen Pro 支持购买后 14 天内全额退款。具体申请方式与应用商店内购规则请参阅<a href=\"refund.html\">退款政策</a>。",

    "footer.tagline": "本地优先的 AI 伴读伙伴，覆盖 macOS、Windows、iPad、iPhone 与 Android。",
    "footer.copy": "&copy; 2026 Lumen（亦发布为 Reading Partner）。采用 PolyForm Strict License 1.0.0 许可。",
    "footer.legalTitle": "法律与政策",
    "footer.privacy": "隐私政策",
    "footer.terms": "服务条款",
    "footer.refund": "退款政策",
    "footer.resourcesTitle": "资源",
    "footer.releases": "版本发布",

    "checkout.kicker": "Lumen Pro 已解锁",
    "checkout.title": "感谢支持 Lumen。",
    "checkout.lead": "你的一次性买断支付已确认。回到 Lumen 应用点击<strong>刷新</strong>（或重新打开应用），即可在 macOS、Windows、iOS、iPadOS 与 Android 上解锁无限书库。",
    "checkout.meta": "权益通常会在几秒内生效，收据已由 Creem 发送至你的邮箱。如需帮助，请联系 <a href=\"mailto:support@readwithlumen.com\">support@readwithlumen.com</a>",
    "checkout.download": "在其他设备下载"
  };

  var enCache = {};
  var metaTitleEn = document.title;
  var metaDescEl = document.querySelector('meta[name="description"]');
  var metaDescEn = metaDescEl ? metaDescEl.getAttribute("content") : "";

  var textNodes = document.querySelectorAll("[data-i18n]");
  for (var i = 0; i < textNodes.length; i++) {
    var key = textNodes[i].getAttribute("data-i18n");
    if (key) enCache[key] = textNodes[i].innerHTML;
  }

  var langImages = document.querySelectorAll("img[data-i18n-src-en]");
  var langButtons = document.querySelectorAll(".lang-btn[data-lang]");

  function applyLang(lang, persist) {
    var next = lang === "zh" ? "zh" : "en";
    document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
    document.title = next === "zh" ? ZH["meta.title"] : metaTitleEn;
    if (metaDescEl) {
      metaDescEl.setAttribute("content", next === "zh" ? ZH["meta.description"] : metaDescEn);
    }

    for (var i = 0; i < textNodes.length; i++) {
      var el = textNodes[i];
      var key = el.getAttribute("data-i18n");
      if (!key) continue;
      if (next === "zh" && Object.prototype.hasOwnProperty.call(ZH, key)) {
        el.innerHTML = ZH[key];
      } else if (Object.prototype.hasOwnProperty.call(enCache, key)) {
        el.innerHTML = enCache[key];
      }
    }

    for (var j = 0; j < langImages.length; j++) {
      var img = langImages[j];
      var src = img.getAttribute(next === "zh" ? "data-i18n-src-zh" : "data-i18n-src-en");
      var alt = img.getAttribute(next === "zh" ? "data-i18n-alt-zh" : "data-i18n-alt-en");
      if (src) img.setAttribute("src", src);
      if (alt) img.setAttribute("alt", alt);
    }

    for (var k = 0; k < langButtons.length; k++) {
      var btn = langButtons[k];
      btn.setAttribute("aria-pressed", btn.getAttribute("data-lang") === next ? "true" : "false");
    }

    var dismissBtn = document.getElementById("checkout-dismiss");
    if (dismissBtn) {
      dismissBtn.setAttribute("aria-label", next === "zh" ? "关闭提示" : "Dismiss");
    }

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch (e) {}
    }
  }

  for (var b = 0; b < langButtons.length; b++) {
    langButtons[b].addEventListener("click", function () {
      applyLang(this.getAttribute("data-lang"), true);
    });
  }

  var initial = "en";
  try {
    var params = new URLSearchParams(window.location.search);
    var queryLang = params.get("lang");
    if (queryLang === "zh" || queryLang === "en") {
      initial = queryLang;
    } else {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "zh" || saved === "en") initial = saved;
    }
  } catch (e) {}

  if (initial === "zh") applyLang("zh", false);

  try {
    var checkoutBanner = document.getElementById("checkout-success");
    var checkoutParams = new URLSearchParams(window.location.search);
    if (checkoutBanner && checkoutParams.get("checkout") === "success") {
      checkoutBanner.hidden = false;
      var checkoutDismiss = document.getElementById("checkout-dismiss");
      if (checkoutDismiss) {
        checkoutDismiss.addEventListener("click", function () {
          checkoutBanner.hidden = true;
          try {
            var cleanParams = new URLSearchParams(window.location.search);
            var drop = ["checkout", "checkout_id", "order_id", "customer_id", "subscription_id", "product_id", "request_id", "signature"];
            for (var d = 0; d < drop.length; d++) cleanParams.delete(drop[d]);
            var qs = cleanParams.toString();
            var cleanUrl = window.location.pathname + (qs ? "?" + qs : "") + window.location.hash;
            window.history.replaceState(null, "", cleanUrl);
          } catch (e) {}
        });
      }
    }
  } catch (e) {}
})();
