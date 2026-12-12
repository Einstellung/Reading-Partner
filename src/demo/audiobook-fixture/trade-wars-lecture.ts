// Mirrors src/reading/audiobook/types.ts so the demo fixture can run on its own.
export type AudiobookCardKind = "thesis" | "chain" | "evidence";

export interface AudiobookThesisCard {
  id: string;
  kind: "thesis";
  eyebrow?: string;
  title: string;
  thesis: string;
  takeaway: string;
  pages?: number[];
}

export interface AudiobookChainStep {
  id: string;
  label: string;
  detail: string;
}

export interface AudiobookComparisonColumn {
  heading: string;
  points: string[];
}

export interface AudiobookChainCard {
  id: string;
  kind: "chain";
  eyebrow?: string;
  title: string;
  steps?: AudiobookChainStep[];
  columns?: AudiobookComparisonColumn[];
  pages?: number[];
}

export interface AudiobookEvidenceCard {
  id: string;
  kind: "evidence";
  eyebrow?: string;
  title: string;
  quote?: string;
  attribution?: string;
  figureId?: string;
  figureCaption?: string;
  pages?: number[];
}

export type AudiobookBoardCard = AudiobookThesisCard | AudiobookChainCard | AudiobookEvidenceCard;

export interface AudiobookQaTurn {
  role: "user" | "ai";
  text: string;
  createdAt: number;
}

export interface AudiobookPinnedQa {
  id: string;
  actId: string;
  sentenceId: string;
  question: string;
  summary: string;
  turns: AudiobookQaTurn[];
  createdAt: number;
}

export interface AudiobookSentence {
  id: string;
  text: string;
  cardId: string;
  chainStepId?: string;
  page?: number;
  starred?: boolean;
}

export type AudiobookActStatus = "pending" | "generating" | "ready" | "error";

export interface AudiobookAct {
  id: string;
  index: number;
  title: string;
  subtitle?: string;
  durationMinutes: number;
  pageRange?: [number, number];
  status: AudiobookActStatus;
  cards: AudiobookBoardCard[];
  sentences: AudiobookSentence[];
}

export interface AudiobookCursor {
  actIndex: number;
  sentenceIndex: number;
  updatedAt: number;
}

export interface AudiobookLecture {
  version: 1;
  bookId: string;
  bookTitle: string;
  focusPrompt?: string;
  totalMinutes: number;
  createdAt: number;
  updatedAt: number;
  acts: AudiobookAct[];
  pinnedQas: AudiobookPinnedQa[];
  cursor: AudiobookCursor;
}

export const TRADE_WARS_BOOK_KEY = "trade-wars-class-wars.epub";
export const TRADE_WARS_BOOK_TITLE = "贸易战就是阶级战";

const SAVINGS_QUESTION = "为什么国内储蓄率高一定会变成对外的贸易顺差？";
const SAVINGS_SENTENCE_ID = "act-3-s07";

function sentence(
  id: string,
  cardId: string,
  page: number,
  text: string,
  chainStepId?: string,
): AudiobookSentence {
  return { id, text, cardId, page, ...(chainStepId ? { chainStepId } : {}) };
}

export function createTradeWarsDemoLecture(bookId = TRADE_WARS_BOOK_KEY): AudiobookLecture {
  const now = Date.now();
  const askedAt = now - 15_000;

  return {
    version: 1,
    bookId,
    bookTitle: TRADE_WARS_BOOK_TITLE,
    totalMinutes: 30,
    createdAt: askedAt,
    updatedAt: now,
    cursor: { actIndex: 0, sentenceIndex: 0, updatedAt: now },
    acts: [
      {
        id: "act-1",
        index: 0,
        title: "第 1 幕：颠覆直觉的核心命题——贸易冲突的根源在国境线之内",
        durationMinutes: 4,
        pageRange: [1, 5],
        status: "ready",
        cards: [
          {
            id: "act-1-thesis",
            kind: "thesis",
            title: "先看一国内部谁挣到钱",
            thesis: "一国的收入分配会改变消费和储蓄，也会影响它与外部世界的买卖。",
            takeaway: "看见贸易数字时，先问新增收入到了谁手里。",
            pages: [1, 3, 5],
          },
          {
            id: "act-1-chain",
            kind: "chain",
            title: "收入分配如何影响进出口",
            steps: [
              { id: "act-1-income", label: "家庭购买力偏弱", detail: "产出增长快于家庭可支配收入，限制了消费增长。" },
              { id: "act-1-demand", label: "需求缺口由海外填补", detail: "如果国内投资也接不住多出来的储蓄，企业更依赖海外需求。" },
            ],
            pages: [3, 4, 5],
          },
          {
            id: "act-1-evidence",
            kind: "evidence",
            title: "贸易账映出国内分配",
            quote: "「全球贸易失衡并非国家之间自然竞争力差异的产物，而是各国国内阶级分配冲突向外部世界溢出的镜像。」",
            pages: [3],
          },
        ],
        sentences: [
          sentence("act-1-s01", "act-1-thesis", 1, "我们先从一张出口订单说起，一家工厂接到大单，这笔钱最后会落进谁的口袋？"),
          sentence("act-1-s02", "act-1-thesis", 1, "如果工人的工资跟着涨，他们买菜、换手机或带孩子出门，这笔钱就会变成别家店的收入。"),
          sentence("act-1-s03", "act-1-thesis", 3, "如果更多收入留在企业账上或流向高收入家庭，同样一笔收入转化成的日常消费通常会少一些。"),
          sentence("act-1-s04", "act-1-chain", 3, "生产还在往上走，靠工资生活的人却未必跟得上，这就是我们要找的第一个缺口。", "act-1-income"),
          sentence("act-1-s05", "act-1-evidence", 3, "翻到第三页，导读把国际贸易账比作一面镜子，照出来的是各国怎么分配生产所得。"),
          sentence("act-1-s06", "act-1-evidence", 3, "你可以顺着这面镜子问，拿到新增收入的人会花出去多少，又会留下多少？"),
          sentence("act-1-s07", "act-1-chain", 4, "如果只给一种进口货加关税，采购地可能会改，国内没被投资接住的那部分储蓄却还得找去处。", "act-1-demand"),
          sentence("act-1-s08", "act-1-chain", 5, "另一边的买家也有自己的故事，进口货能让一些家庭少花钱，也会让某些工厂面临更激烈的竞争。", "act-1-demand"),
          sentence("act-1-s09", "act-1-thesis", 5, "于是同一笔交易牵动了两边的人，出口地的工人想多分一点，进口地受冲击的工人想保住饭碗。"),
          sentence("act-1-s10", "act-1-thesis", 5, "下次听到一个国家从贸易中得了多少好处，可以接着追问，那些好处究竟进了谁的账。"),
          sentence("act-1-s11", "act-1-thesis", 5, "带着这个问题，我们回到一百多年前，看看霍布森从英国的海外扩张里看到了什么。"),
        ],
      },
      {
        id: "act-2",
        index: 1,
        title: "第 2 幕：历史镜子——霍布森与百年前的过剩储蓄困局",
        durationMinutes: 6,
        pageRange: [6, 10],
        status: "ready",
        cards: [
          {
            id: "act-2-thesis",
            kind: "thesis",
            title: "霍布森从英国的购买力说起",
            thesis: "国内收入高度集中时，富人可投资的资金会增加，普通家庭却买不起足够的商品。",
            takeaway: "把海外扩张与国内收入分配放在同一张图上看。",
            pages: [6, 9, 10],
          },
          {
            id: "act-2-chain",
            kind: "chain",
            title: "从国内消费不足到资本出海",
            steps: [
              { id: "act-2-consumption", label: "普通家庭买不起", detail: "收入集中使消费增量跟不上生产能力。" },
              { id: "act-2-capital", label: "投资者寻找海外出口", detail: "国内销售和投资机会有限时，部分资本转而争取海外市场和项目。" },
            ],
            pages: [7, 8],
          },
          {
            id: "act-2-evidence",
            kind: "evidence",
            title: "帝国扩张背后的消费缺口",
            quote: "「帝国主义的根本经济病灶在于国内消费不足与储蓄过剩：当普通劳动者无力消费本土产出时，过剩资本便被迫到海外寻找市场与投资出口。」",
            pages: [8],
          },
        ],
        sentences: [
          sentence("act-2-s01", "act-2-thesis", 6, "时间拨回一百多年前，英国的工厂能生产越来越多的货，霍布森却在问，本国到底有多少人买得起？"),
          sentence("act-2-s02", "act-2-thesis", 6, "他把海外扩张和国内收入摆到一块儿看，发现这两件事其实可以沿着同一笔钱讲下去。"),
          sentence("act-2-s03", "act-2-chain", 7, "假设一个纺织镇的订单翻了倍，工资却没怎么涨，镇上的人也不会随之多买一倍的衣服。", "act-2-consumption"),
          sentence("act-2-s04", "act-2-chain", 7, "如果赚到钱的少数人已经花得差不多，多出来的钱就会留作储蓄，等着可以赚钱的投资项目。", "act-2-consumption"),
          sentence("act-2-s05", "act-2-evidence", 8, "第八页把两件事连了起来，一头是普通家庭买不起，一头是资本和商品都在找出口。"),
          sentence("act-2-s06", "act-2-evidence", 8, "这里的储蓄说的是整个经济体里的资金，包括握在企业和富人手里的那一部分。"),
          sentence("act-2-s07", "act-2-chain", 8, "如果国内多开一家厂也卖不掉更多货，投资人就很可能去找海外销路，或者把钱投到海外项目上。", "act-2-capital"),
          sentence("act-2-s08", "act-2-chain", 8, "在霍布森的观察里，投资人还会游说政府保护这些市场和项目，把自己的海外利益变成政治议题。", "act-2-capital"),
          sentence("act-2-s09", "act-2-thesis", 9, "霍布森据此提出了一个反问，如果普通家庭能多分一点收入，国内会不会出现更多值得做的生意？"),
          sentence("act-2-s10", "act-2-thesis", 9, "这个问题让我们看见，国内多出来的购买力也能为资本打开新的去处。"),
          sentence("act-2-s11", "act-2-thesis", 10, "现在把这副眼镜带到当代，德国和中国会给我们两条不同的观察线。"),
        ],
      },
      {
        id: "act-3",
        index: 2,
        title: "第 3 幕：顺差从哪来——德国与中国的分配结构与产能出海",
        durationMinutes: 7,
        pageRange: [11, 15],
        status: "ready",
        cards: [
          {
            id: "act-3-thesis",
            kind: "thesis",
            title: "国内需求决定多少产出要卖到海外",
            thesis: "德国和中国的制度路径各有不同，家庭消费吸收产出的能力却都值得追问。",
            takeaway: "看顺差还要看工资、家庭可支配收入和国内投资。",
            pages: [11, 15],
          },
          {
            id: "act-3-chain",
            kind: "chain",
            title: "家庭消费偏弱，储蓄如何走向海外",
            steps: [
              { id: "act-3-saving", label: "家庭消费跟不上产出", detail: "可支配收入占比偏低或家庭需要多留预防性储蓄，都会约束家庭消费。" },
              { id: "act-3-surplus", label: "国内投资吸收不了全部储蓄", detail: "在讲座的简化模型里，储蓄超过国内投资的部分对应净出口。" },
            ],
            pages: [12, 13, 14],
          },
          {
            id: "act-3-evidence",
            kind: "evidence",
            title: "顺差背后的家庭消费份额",
            quote: "「持续的巨额贸易顺差并不是经济健康的奖章，而是本国普通家庭消费份额长期受到抑制的财务镜像。」",
            pages: [13],
          },
          {
            id: "act-3-comparison",
            kind: "chain",
            title: "两种顺差的国内调整路径",
            columns: [
              {
                heading: "德国模式",
                points: ["通过工资协商和税制提高工薪家庭购买力", "更新市政设施，扩大有回报的国内投资"],
              },
              {
                heading: "中国模式",
                points: ["让务工家庭换城市时也能接续社保并获得公共服务", "把资金从低回报的扩产项目转到国内需求明确的用途"],
              },
            ],
            pages: [15],
          },
        ],
        sentences: [
          sentence("act-3-s01", "act-3-thesis", 11, "想到德国和中国，我们都容易先想到工厂，这一幕我们先去看两地的家庭账本。"),
          sentence("act-3-s02", "act-3-thesis", 11, "工厂能卖多少是一回事，工资、转移支付和家庭要自付的开支，会决定本国居民买得起多少。"),
          sentence("act-3-s03", "act-3-chain", 12, "德国在哈茨改革前后经历了一段工资增长温和的时期，劳动力市场的变化和出口企业的成本优势可以放在一起看。", "act-3-saving"),
          sentence("act-3-s04", "act-3-chain", 13, "到中国这边，家庭拿到的可支配收入占整个经济的多大份额，以及要为养老和看病留多少钱，都会直接影响今天的消费。", "act-3-saving"),
          sentence("act-3-s05", "act-3-evidence", 13, "第十三页提醒我们，出口数字一路走高的时候，普通家庭分享到的消费能力仍然值得单独看。"),
          sentence("act-3-s06", "act-3-evidence", 13, "把家庭为将来存的钱看清楚以后，还要把企业和政府的账也算进来，才能看国内有多少储蓄要找去处。"),
          sentence(SAVINGS_SENTENCE_ID, "act-3-chain", 14, "现在来到关键一步，当家庭消费偏弱推高储蓄，而国内投资又接不住全部储蓄，剩下的资金就会流向海外，并在简化的贸易账上体现为净出口。", "act-3-surplus"),
          sentence("act-3-s08", "act-3-chain", 14, "举个数字例子，如果国民储蓄是三十、国内投资是二十五，剩下的五就对应五个单位的净出口。", "act-3-surplus"),
          sentence("act-3-s09", "act-3-comparison", 15, "对照黑板左边，德国可以通过工资协商和市政设施投资，让家庭多一点购买力、企业多一些国内订单。"),
          sentence("act-3-s10", "act-3-comparison", 15, "再看右边，中国可以让换城市工作的家庭更方便地接续社保，也可以把投资转到居民真正需要的服务和设施上。"),
          sentence("act-3-s11", "act-3-thesis", 15, "如果国内暂时还吸收不了全部产出和储蓄，下一幕我们就去看谁有能力长期接住这些商品和资金。"),
        ],
      },
      {
        id: "act-4",
        index: 3,
        title: "第 4 幕：逆差往哪去——美国如何成为全球过剩资本的最后吸收器",
        durationMinutes: 7,
        pageRange: [16, 20],
        status: "ready",
        cards: [
          {
            id: "act-4-thesis",
            kind: "thesis",
            title: "美国的资产市场接住海外储蓄",
            thesis: "美元资产的规模和流动性，让美国长期成为国际资本的重要去处。",
            takeaway: "把资本流入和贸易逆差放在一起看，再追问收益与代价落到谁身上。",
            pages: [16, 20],
          },
          {
            id: "act-4-comparison",
            kind: "chain",
            title: "出口赚来的钱去了哪里",
            columns: [
              {
                heading: "德国模式",
                points: ["制造业出口为本国积累对外资产", "对外资金配置经由欧洲和全球资本市场"],
              },
              {
                heading: "中国模式",
                points: ["出口和外汇收入增加可配置的海外资金", "外汇储备的一部分可以持有流动性高的美元资产"],
              },
            ],
            pages: [17],
          },
          {
            id: "act-4-chain",
            kind: "chain",
            title: "从美元资产的买盘到各地的就业",
            steps: [
              { id: "act-4-dollar", label: "海外资金买入美元资产", detail: "债券等美元资产能承接体量很大的资金，资本流入也可能推高美元和美国资产价格。" },
              { id: "act-4-regions", label: "贸易调整落到具体地区", detail: "进口购买力变强时，面临竞争的产业和依赖它们的社区承受较多调整压力。" },
            ],
            pages: [17, 19, 20],
          },
          {
            id: "act-4-evidence",
            kind: "evidence",
            title: "作者眼中的全球资本吸收器",
            quote: "「美国之所以维持长期贸易逆差，很大程度上是因为它是全球唯一愿意并且能够无条件吸纳他国过剩储蓄的开放资本市场。」",
            pages: [18],
          },
        ],
        sentences: [
          sentence("act-4-s01", "act-4-thesis", 16, "上一幕我们看了谁把钱投向海外，这一幕想象你正在替一家大机构管理这笔钱。"),
          sentence("act-4-s02", "act-4-thesis", 16, "你想随时能买进卖出，又希望大笔交易不会把价格推得太远，这时候美国国债就很容易出现在名单上。"),
          sentence("act-4-s03", "act-4-comparison", 17, "对照黑板上的两个例子，德国企业可以经欧洲金融市场配置资产，中国的储备管理者也可以选择容易变现的美元资产。"),
          sentence("act-4-s04", "act-4-chain", 17, "当越来越多储备管理者和投资机构交易美元资产，一大笔国债也更容易找着买家，这又让更多资金愿意进来。", "act-4-dollar"),
          sentence("act-4-s05", "act-4-evidence", 18, "第十八页的导读指出，美国的资本市场规模大、对外开放，能接纳大笔海外储蓄，这是理解长期逆差的一条线索。"),
          sentence("act-4-s06", "act-4-evidence", 18, "一边是美国进口了更多商品，一边是境外投资者持有了更多美国资产，两笔账合起来看才读得明白。"),
          sentence("act-4-s07", "act-4-chain", 19, "接下来把地图拉近，美元走强可以让用进口原料的厂商省钱，也可能让靠出口接单的本地厂商更难报价。", "act-4-regions"),
          sentence("act-4-s08", "act-4-chain", 19, "在铁锈地带，一家大厂失去订单时，跟着受影响的还有周围的供应商、商店和地方税收。", "act-4-regions"),
          sentence("act-4-s09", "act-4-chain", 20, "家庭搬迁、重学技能都要时间，这也是受冲击的地方可能多年都缓不过来的原因。", "act-4-regions"),
          sentence("act-4-s10", "act-4-thesis", 20, "看全美国的进口总额，你看不见这些差异，得把资产持有者、买进口货的人和工厂所在社区分别算进去。"),
          sentence("act-4-s11", "act-4-thesis", 20, "知道谁在承担调整成本之后，我们就可以问，哪种政策真能改变这套账，改变又会落到谁身上？"),
        ],
      },
      {
        id: "act-5",
        index: 4,
        title: "第 5 幕：破局框架——读懂全球政经摩擦的三把标尺",
        durationMinutes: 6,
        pageRange: [21, 25],
        status: "ready",
        cards: [
          {
            id: "act-5-thesis",
            kind: "thesis",
            title: "用三把标尺看再平衡",
            thesis: "同时看国内收入分配、储蓄与投资差额、跨境调整由谁承担。",
            takeaway: "判断一项政策时，追踪它能改变哪一笔账。",
            pages: [21, 22, 23, 25],
          },
          {
            id: "act-5-chain",
            kind: "chain",
            title: "顺差国和逆差国各自能改什么",
            steps: [
              { id: "act-5-households", label: "顺差国扩大居民购买力", detail: "工资增长、社会保障和税制能提高家庭消费能力与消费意愿。" },
              { id: "act-5-investment", label: "逆差国支持实体投资和劳动", detail: "资金投入生产与就业，调整成本才有机会由更多人分担。" },
            ],
            pages: [24, 25],
          },
          {
            id: "act-5-evidence",
            kind: "evidence",
            title: "从各自的国内政策开始",
            quote: "「要真正平息贸易战，顺差国需要通过工资增长、社会保障与税制改革把财富还给本国消费者，而逆差国则要遏制金融空转对实体劳动的挤压。」",
            pages: [24],
          },
        ],
        sentences: [
          sentence("act-5-s01", "act-5-thesis", 21, "最后一幕留给你三把标尺，下次看到加关税或谈贸易协议的新闻，可以拿来逐条量一量。"),
          sentence("act-5-s02", "act-5-thesis", 21, "第一把看收入分给谁，尤其是工人工资和普通家庭的可支配收入有没有跟上。"),
          sentence("act-5-s03", "act-5-thesis", 22, "第二把看储蓄和国内投资差多少，这告诉我们商品和资金为什么还要找海外去处。"),
          sentence("act-5-s04", "act-5-thesis", 23, "第三把看钱和货跨境以后，买家、投资人和受冲击的社区各自在承担什么。"),
          sentence("act-5-s05", "act-5-chain", 24, "对顺差国来说，工资增长能让居民有钱花，可靠的医保和养老金也能让他们比较放心地花。", "act-5-households"),
          sentence("act-5-s06", "act-5-chain", 24, "对逆差国来说，新流入的钱如果能变成工厂设备和就业机会，受冲击地区的劳动者才可能分享到投资收益。", "act-5-investment"),
          sentence("act-5-s07", "act-5-evidence", 24, "第二十四页把两边该改的事并排摆好，一边是提高家庭购买力，一边是把金融流入引向生产和劳动。"),
          sentence("act-5-s08", "act-5-thesis", 25, "这也给关税出了一道考题，它改变进口来源之后，家庭消费和国内投资有没有跟着变？"),
          sentence("act-5-s09", "act-5-chain", 25, "比如给一家工厂换设备和培训工人，调整就有机会落到具体工作上，也有了可以观察的成果。", "act-5-investment"),
          sentence("act-5-s10", "act-5-thesis", 25, "如果一个国家的进口少了、第三国的进口补上来，只看其中两国的账，很容易把改道当成了再平衡。"),
          sentence("act-5-s11", "act-5-thesis", 25, "回到开头那张订单，先看钱进了谁的口袋，再看这笔钱在哪儿花、在哪儿投，你就抓住了整场讲座的问题。"),
        ],
      },
    ],
    pinnedQas: [
      {
        id: "qa-savings-surplus",
        actId: "act-3",
        sentenceId: SAVINGS_SENTENCE_ID,
        question: SAVINGS_QUESTION,
        summary: SAVINGS_REPLY.summary,
        turns: [
          { role: "user", text: SAVINGS_QUESTION, createdAt: askedAt },
          { role: "ai", text: SAVINGS_REPLY.answer, createdAt: now },
        ],
        createdAt: now,
      },
    ],
  };
}

type DemoQaAnswer = { answer: string; summary: string; pages: number[] };

const SAVINGS_REPLY: DemoQaAnswer = {
  answer: "要看国内投资能接住多少。按讲座的简化记法，国民储蓄减去国内投资等于净出口，也就是 S - I = NX。比如储蓄是三十、国内投资也是三十，净出口就是零。如果国内只投了二十五，剩下的五才对应净出口。家庭消费不足往往会推高国民储蓄，国内找不到足够的投资去处时，多出的资金就会流向海外。",
  summary: "按 S - I = NX，家庭消费不足形成的储蓄只有超过国内投资时才会流向海外，并体现为净出口。",
  pages: [13, 14],
};

const QA_RULES: { pattern: RegExp; reply: DemoQaAnswer }[] = [
  {
    pattern: /霍布森|hobson|帝国主义|殖民扩张/i,
    reply: {
      answer: "霍布森先看英国国内谁买得起工厂生产的货。收入集中在少数人手里，普通家庭消费受限，富人又握有更多储蓄，国内销路和投资机会就可能接不住。资本转去海外找市场和项目以后，投资人也有动力要求政府保护这些利益，这就是他把国内分配和帝国扩张连起来的方式。",
      summary: "霍布森把国内消费不足、资本出海与投资人寻求政治保护连成了一条线。",
      pages: [7, 8, 9],
    },
  },
  {
    pattern: /哈茨|哈兹|hartz/i,
    reply: {
      answer: "哈茨改革改变了德国的就业服务、失业保障和一些低薪工作安排。在书里讨论的那段时期，温和的工资增长帮助制造业维持成本优势，也放慢了工薪家庭购买力的增长。再把制造业生产率、工资谈判和欧元区环境放进来，才能解释德国顺差的规模。",
      summary: "哈茨改革处在德国工资温和增长的时期，工资安排同时影响出口成本和家庭购买力。",
      pages: [12, 15],
    },
  },
  {
    pattern: /标尺|再平衡|关税|加税|贸易壁垒|贸易战怎么|贸易战能/,
    reply: {
      answer: "用三把标尺看关税，就问国内收入分给了谁、国民储蓄和国内投资还差多少、跨境调整的成本落在谁头上。关税能改变价格和采购来源，也可能把订单转去第三国。要看更持久的再平衡，就观察顺差国的家庭消费有没有起来、逆差国的资金有没有进到生产与就业。",
      summary: "依次检查收入分配、储蓄与投资差额、调整成本，再判断关税是否改变了失衡。",
      pages: [21, 22, 23, 24, 25],
    },
  },
  {
    pattern: /储蓄.{0,20}(?:顺差|净出口)|(?:顺差|净出口).{0,20}储蓄|(?:S\s*[-−－]\s*I|\bNX\b)/i,
    reply: SAVINGS_REPLY,
  },
  {
    pattern: /铁锈|美元|美国|美债|国债|吸收器|吸纳|逆差/,
    reply: {
      answer: "全球投资者喜欢能容纳大笔交易的美元资产，资金持续流入时，美元购买力和美国资产价格都可能得到支撑。消费者可以买到更便宜的进口货，部分制造业社区却面临订单和就业流失。铁锈地带的转型还受到自动化、企业布局等因素影响，贸易冲击是理解这些地区为何长期承压的一条线。",
      summary: "美元资产吸纳海外资本，进口和资产价格的收益与制造业地区承受的调整压力落到了不同的人身上。",
      pages: [17, 18, 19, 20],
    },
  },
  {
    pattern: /德国.*中国|中国.*德国/,
    reply: {
      answer: "德国这边可以从工资增长相对温和、国内消费偏弱和制造业出口看起。中国这边要把居民可支配收入占比、家庭为医疗养老留的储蓄，以及基建和产能投资放在一起看。两国都有剩余产出卖向海外，国内投资吸收储蓄的方式和程度各有差别。",
      summary: "分别从德国的工资与出口、中国的居民收入与投资出发，能解释两条形成顺差的路径。",
      pages: [12, 13, 14, 15],
    },
  },
  {
    pattern: /中国|居民.*(?:可支配|收入|份额)|(?:收入|消费)(?:占比|份额)|预防性储蓄/,
    reply: {
      answer: "居民收入占比说的是全部经济收入里有多少进入家庭的可支配账本。按书里的解释，如果工资和转移支付增长较慢，新增收入更多留在企业和政府部门，普通家庭分到的份额就偏低。拿到工资之后，家庭还可能为医疗、教育和养老多留一笔钱。前者是家庭分到多少收入，后者是家庭把到手的钱花掉多少。",
      summary: "家庭可支配收入份额和预防性储蓄共同决定了居民消费能吸收多少产出。",
      pages: [13, 14, 15],
    },
  },
  {
    pattern: /德国/,
    reply: {
      answer: "德国企业的出口优势可以从制造业生产率、较温和的工资增长和欧洲市场来理解。劳动者拿到的新增收入会变成家庭购买力，工资增长较慢时，本国消费对产出的吸收就相对弱一些。把出口和家庭消费一起看，才看得出顺差的分配含义。",
      summary: "德国的制造业出口优势和国内家庭购买力要放在同一张账上。",
      pages: [12, 15],
    },
  },
  {
    pattern: /储蓄|顺差|净出口|存款/,
    reply: SAVINGS_REPLY,
  },
];

const ACT_REPLIES: DemoQaAnswer[] = [
  {
    answer: "想检验第一幕的说法，可以回到工厂收到的那张订单。工资增加时，钱更可能通过家庭消费回到本地企业。利润大多留在企业或高收入家庭时，钱更可能变成储蓄。两种分法会产生两种国内需求，再顺着剩余产出和资金的去向去看贸易。",
    summary: "从出口订单的收入分配入手，就能追踪消费和储蓄怎样改变贸易。",
    pages: [2, 3, 4],
  },
  {
    answer: "第二幕可以沿着一匹布追下去。布产出来了、工人的收入没跟上，新增销售就要从别处找。再顺着工厂赚来的钱看一遍，如果当地缺少销路和投资机会，有钱人就有动力把钱投到海外，这两条线在霍布森的解释里汇合了。",
    summary: "从布的销路和工厂收益的去向，可以看见国内消费不足如何联系上海外扩张。",
    pages: [7, 8, 9],
  },
  SAVINGS_REPLY,
  {
    answer: "第四幕里，美国居民和公司买的是进口商品，境外投资者买的是美国资产。沿着第一笔找哪些消费者省了钱、哪些企业面临竞争，沿着第二笔找资金进了房产、债券还是生产项目，这样就能说清这些资金流动对不同人产生的影响。",
    summary: "把进口商品和资本流入一起追踪，能找到美国国内实际的受益者和承压者。",
    pages: [17, 18, 19],
  },
  {
    answer: "第五幕可以拿任意一条贸易新闻练习。先圈出它影响哪些人的收入，再看这些收入会改变家庭消费或企业投资多少，最后看成本由谁分担。用这三步复查半年后的数据，你能区分供应商换了地方和实际需求发生变化这两件事。",
    summary: "用收入、储蓄与投资、成本归属三把标尺，观察政策是否推动了再平衡。",
    pages: [21, 22, 23, 25],
  },
];

export function answerTradeWarsDemoQa(
  question: string,
  actIndex: number,
): { answer: string; summary: string; pages: number[] } {
  let reply = ACT_REPLIES[actIndex] ?? ACT_REPLIES[0];
  for (const rule of QA_RULES) {
    if (rule.pattern.test(question)) {
      reply = rule.reply;
      break;
    }
  }
  return { ...reply, pages: [...reply.pages] };
}
