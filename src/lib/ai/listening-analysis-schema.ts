import { z } from "zod";

export const ListeningQuestionAnalysisSchema = z.object({
  questionId: z.string().min(1),
  questionNumber: z.number().int().positive(),
  questionType: z.string().min(1),
  methodTags: z.array(z.string()).default([]),
  testedAbilities: z.array(z.string()).default([]),
  preread: z.object({
    keywords: z
      .array(
        z.object({
          word: z.string().min(1),
          reason: z.string().min(1),
        })
      )
      .default([]),
    prediction: z.string().default(""),
  }),
  typeJudgment: z.object({
    typeLabel: z.string().min(1),
    rule: z.string().default(""),
    basisAndLoopback: z.string().default(""),
  }),
  location: z.object({
    answerSentenceIds: z.array(z.string()).default([]),
    contextSentenceIds: z.array(z.string()).default([]),
    locatingRule: z.string().default(""),
    signalWords: z.array(z.string()).default([]),
    signalExplanation: z.string().default(""),
  }),
  optionAnalysis: z.object({
    correctKey: z.string().min(1),
    synonymPairs: z
      .array(
        z.object({
          audioPhrase: z.string().min(1),
          optionPhrase: z.string().min(1),
        })
      )
      .default([]),
    reasoning: z.string().default(""),
    distractors: z
      .array(
        z.object({
          key: z.string().min(1),
          source: z.string().default(""),
          reason: z.string().default(""),
          rule: z.string().default(""),
        })
      )
      .default([]),
  }),
  promptTip: z.string().optional(),
  optionTips: z.record(z.string(), z.string()).optional(),
});

export const ListeningUnitAnalysisSchema = z.object({
  paperId: z.string().min(1),
  unitId: z.string().min(1),
  unitStrategy: z.object({
    structureSummary: z.string().default(""),
    questionRhythm: z.string().default(""),
    prereadStrategy: z.string().default(""),
  }),
  sentenceTranslations: z.record(z.string(), z.string()).default({}),
  questions: z.array(ListeningQuestionAnalysisSchema).default([]),
});

export type ListeningQuestionAnalysis = z.infer<
  typeof ListeningQuestionAnalysisSchema
>;
export type ListeningUnitAnalysis = z.infer<typeof ListeningUnitAnalysisSchema>;

/**
 * Complete built-in static demo analyses for `sample-cet4` (all 3 listening units).
 * They ship with the app so every tab, the 5-module breakdown, lightbulb tips and
 * 3-level precision replay work fully offline (no LLM, no network).
 */
const SAMPLE_CET4_ANALYSES: Record<string, ListeningUnitAnalysis> = {
  "l-sec-a-1": {
    paperId: "sample-cet4",
    unitId: "l-sec-a-1",
    unitStrategy: {
      structureSummary:
        "典型四级短篇新闻「倒金字塔」结构：导语介绍市图书馆启用 12 座太阳能阅读舱 → 中段补充容量与 24 小时免费预约规则 → 馆长解释修建动因（第 1 题）→ 尾句展望试点成功后的明年春季扩建计划（第 2 题）。",
      questionRhythm:
        "共 2 题，严格按时间线推进：第 1 题落在第 4 句（原因解释），第 2 题落在尾句第 5 句（未来计划）。两题之间几乎无缝衔接，听完第 1 题理由后要立刻锁定 If 引导的结尾条件句。",
      prereadStrategy:
        "听前 15 秒先纵向扫两题选项开头：第 1 题清一色 To + 动词原形 → 直接锁定「问目的/原因」；第 2 题清一色动词原形且含时间/数量词 → 直接锁定「问后续计划」。重点圈出 quiet / night-shift / thirty / subway stations。",
    },
    sentenceTranslations: {
      "l-a1-s1": "晚上好。以下是一则校园与城市新闻报道。",
      "l-a1-s2": "本周早些时候，市图书馆在主楼外启用了十二座太阳能阅读舱。",
      "l-a1-s3": "每座玻璃阅读亭最多可容纳两位读者，凭免费的手机预约通行证全天二十四小时开放。",
      "l-a1-s4": "图书馆馆长周海伦解释说，此前调查显示夜班工作者和大学生在晚上九点后缺乏安静的学习空间，因此修建了这些阅读舱。",
      "l-a1-s5": "如果为期六个月的试点广受欢迎，该市计划明年春天在地铁站附近再增设三十座阅读舱。",
    },
    questions: [
      {
        questionId: "q1",
        questionNumber: 1,
        questionType: "原因/目的题",
        methodTags: ["cause_effect", "news_main_idea"],
        testedAbilities: [
          "通过选项不定式结构快速预判「原因/目的」考点",
          "捕捉新闻采访引述（explained that）后的因果逻辑",
          "辨识原文短语与选项概括表达之间的同义替换",
        ],
        preread: {
          keywords: [
            { word: "reduce electricity bills", reason: "经济/节能类目的干扰，注意是否提及电费" },
            { word: "quiet late-night study spaces", reason: "高频校园场景核心名词，区分服务对象" },
            { word: "night-shift workers", reason: "特指人群词，极易在录音中原词复现作为锚点" },
            { word: "hourly fee", reason: "收费类细节，注意原文是 free 还是 paid" },
          ],
          prediction:
            "四选项均以 To + 动词原形开头，高度预判题干提问「修建/启动某项目的目的是什么」，听音时重点捕捉解释动因的句子。",
        },
        typeJudgment: {
          typeLabel: "原因 / 目的题（Why / Purpose）",
          rule: "选项清一色以 To do / Because 开头，直接套用「原因信号词定位法」，重点听 explained that / because / after surveys showed 后的实质理由。",
          basisAndLoopback:
            "听完题干 “Why did the municipal library decide to build...” 与听前预读判断 100% 闭环一致，说明圈词方向准确。",
        },
        location: {
          answerSentenceIds: ["l-a1-s4"],
          contextSentenceIds: ["l-a1-s3", "l-a1-s4", "l-a1-s5"],
          locatingRule: "人物头衔（Library director）+ 引述动词（explained that）后的原因从句即核心答案区。",
          signalWords: ["explained that", "after surveys showed", "lacked quiet spaces"],
          signalExplanation:
            "馆长 Helen Zhou 的引语直接引出调查结果，after surveys showed 清晰标明修建阅读舱的直接动因。",
        },
        optionAnalysis: {
          correctKey: "B",
          synonymPairs: [
            { audioPhrase: "after nine p.m.", optionPhrase: "late-night" },
            { audioPhrase: "lacked quiet spaces", optionPhrase: "offer quiet ... study spaces" },
            { audioPhrase: "university students and night-shift workers", optionPhrase: "students and night-shift workers" },
          ],
          reasoning:
            "原文指出调查显示夜班工作者和大学生在晚上九点后缺乏安静空间，因此修建阅读舱正是为了弥补这一需求，与 B 项精准对应。",
          distractors: [
            {
              key: "A",
              source: "词汇联想干扰（solar-powered + main building）",
              reason: "原文虽提到 solar-powered 和 main building，但并未说目的是降低主楼电费。",
              rule: "警惕把导语里的背景修饰词脑补成因果关系。",
            },
            {
              key: "C",
              source: "跨句信息嫁接（subway stations 来自第 5 句）",
              reason: "地铁站附近增设阅读舱是明年春天的试点扩展计划，并非“取代老旧候车区”。",
              rule: "听音按顺序做题，避免被后一句的名词反向带偏。",
            },
            {
              key: "D",
              source: "正反极性偷换（free vs hourly fee）",
              reason: "第 3 句明确提到 free mobile booking pass，与收费完全相反。",
              rule: "听到 free / no charge 时立即排除所有含 fee / charge / paid 的选项。",
            },
          ],
        },
        promptTip: "问原因/目的：市图书馆为何决定修建太阳能阅读舱？",
        optionTips: {
          A: "关键点：降低主楼电费（原文未提电费）",
          B: "关键点：给学生和夜班人群提供深夜安静空间（对应 after nine p.m.）",
          C: "关键点：取代老旧地铁候车区（跨句偷换）",
          D: "关键点：按小时收费（与原文 free 相反）",
        },
      },
      {
        questionId: "q2",
        questionNumber: 2,
        questionType: "未来计划题",
        methodTags: ["action_plan", "number_time"],
        testedAbilities: [
          "捕捉新闻结尾条件句（If ... plans to ...）中的未来举措",
          "准确区分并核对新闻中出现的多个数字（2 / 6 / 12 / 30）",
        ],
        preread: {
          keywords: [
            { word: "six months", reason: "数字锚点，注意 6 个月是试点周期还是借阅期" },
            { word: "thirty more reading pods", reason: "具体增设数量与对象，高概率原词或近义复现" },
            { word: "near subway stations", reason: "地点定位词，听尾句时高度敏感" },
            { word: "paid memberships", reason: "收费类干扰特征，留意原文免费前提" },
          ],
          prediction:
            "四选项均为动词原形开头且各自带有数量/制度变化，预判题干问「如果试点成功，接下来计划做什么」。",
        },
        typeJudgment: {
          typeLabel: "计划 / 措施题（Future Plan）",
          rule: "新闻最后 1 题常考尾句展望，重点抓 plans to / expects to / will + 动作动词。",
          basisAndLoopback:
            "题干 “What does the city plan to do next spring if the pilot succeeds?” 与预读的计划动作预期完全一致。",
        },
        location: {
          answerSentenceIds: ["l-a1-s5"],
          contextSentenceIds: ["l-a1-s4", "l-a1-s5"],
          locatingRule: "新闻尾句 If 条件句的主句（the city plans to ...）即直接答案句。",
          signalWords: ["If the six-month pilot proves popular", "plans to", "next spring"],
          signalExplanation:
            "If 条件状语从句对应题干 if the pilot succeeds，逗号后的主句直接给出答案动作。",
        },
        optionAnalysis: {
          correctKey: "B",
          synonymPairs: [
            { audioPhrase: "place thirty additional pods", optionPhrase: "Install thirty more reading pods" },
            { audioPhrase: "near subway stations", optionPhrase: "near subway stations" },
          ],
          reasoning:
            "原文 place thirty additional pods near subway stations 与 B 项 Install thirty more reading pods near subway stations 逐词同义对应。",
          distractors: [
            {
              key: "A",
              source: "数字张冠李戴（six-month pilot → lending periods）",
              reason: "六个月是试点时长，而不是图书借阅期限。",
              rule: "记数字时必须同步记紧邻的名词对象。",
            },
            {
              key: "C",
              source: "跨句数字混拼（two visitors + six-month）",
              reason: "第 3 句说每座亭最多坐 2 人，未提扩建至 6 人。",
              rule: "排除将不同句子中的数字胡乱组合的选项。",
            },
            {
              key: "D",
              source: "常识臆造 / 极性相反",
              reason: "全文未提及夜间付费会员制，且前文强调免费预约。",
              rule: "无中生有且违背免费基调的选项果断排除。",
            },
          ],
        },
        promptTip: "问未来计划：如果试点成功，该市明年春天打算做什么？",
        optionTips: {
          A: "干扰：把 6 个月试点偷换成借阅期",
          B: "核心同义替换：place additional → install more",
          C: "干扰：原文每亭坐 2 人，非扩建到 6 人",
          D: "干扰：原文为免费预约，非付费会员",
        },
      },
    ],
  },

  "l-sec-b-1": {
    paperId: "sample-cet4",
    unitId: "l-sec-b-1",
    unitStrategy: {
      structureSummary:
        "典型校园活动筹备长对话：男方 Daniel 连续抛出 3 个具体问题（筹备进展 → 塑料袋禁令与替代袋 → 维修角安排），女方 Maya 在对应的 3 轮答复中依次给出 3 道题的精确答案。",
      questionRhythm:
        "严格「一问一答出一题」：第 3 题在第 2 句、第 4 题在第 4 句、第 5 题在第 6 句。只要听清男方的问句就能立刻进入“接答案”状态。",
      prereadStrategy:
        "第 3 题四选项均为物品组合 → 听交换物品；第 4 题均以 By doing 开头 → 听获取方式；第 5 题均为人物身份 → 听负责人。",
    },
    sentenceTranslations: {
      "l-b1-s1": "嗨 Maya，周六零废弃校园市集的筹备进展怎么样了？",
      "l-b1-s2": "基本按计划进行，Daniel。已有四十多个学生社团报名交换二手教材、冬衣和小型电子产品。",
      "l-b1-s3": "听起来规模很大。我们还是在所有摊位禁用一次性塑料袋吗？",
      "l-b1-s4": "是的，学生会捐赠了三百个帆布袋，来访者交一点可退还押金就能借用。",
      "l-b1-s5": "好主意。你上周提到的维修角安排得怎么样了？",
      "l-b1-s6": "四名工科志愿者将负责一个免费维修摊位，帮忙修理松动的自行车刹车、笔记本充电器和折断的伞骨。",
    },
    questions: [
      {
        questionId: "q3",
        questionNumber: 3,
        questionType: "事实细节题",
        methodTags: ["detail_fact"],
        testedAbilities: ["捕捉长对话首轮答复中的三连物品列举", "识别 used 与 second-hand 的高频同义替换"],
        preread: {
          keywords: [
            { word: "Second-hand textbooks", reason: "校园高频词，对应音频 used textbooks" },
            { word: "winter coats", reason: "具象名词，易听辨" },
            { word: "small electronics", reason: "三连列举尾项，起到二次确认作用" },
          ],
          prediction: "选项全部为不同类别物品并列，预判考查市集上交易/交换的具体物品。",
        },
        typeJudgment: {
          typeLabel: "事实细节题（物品列举）",
          rule: "选项为并列名词短语时，直接采用「视听一致 + 局部同义替换」快速锁定。",
          basisAndLoopback: "题干问学生社团计划交换什么物品，与预读判断完全吻合。",
        },
        location: {
          answerSentenceIds: ["l-b1-s2"],
          contextSentenceIds: ["l-b1-s1", "l-b1-s2"],
          locatingRule: "男方寒暄提问筹备进展后，女方首轮实质答复的动词 swap 后即答案。",
          signalWords: ["signed up to swap", "used textbooks, winter coats, and small electronics"],
          signalExplanation: "swap（交换）直接对应题干 exchange，后接完整三项清单。",
        },
        optionAnalysis: {
          correctKey: "B",
          synonymPairs: [
            { audioPhrase: "swap", optionPhrase: "exchange" },
            { audioPhrase: "used textbooks", optionPhrase: "Second-hand textbooks" },
          ],
          reasoning: "女方完整说出 swap used textbooks, winter coats, and small electronics，与 B 项高度一致。",
          distractors: [
            { key: "A", source: "常见市集场景常识干扰", reason: "原文未提及零食和有机蔬菜。", rule: "不凭生活经验猜市集卖什么，只信录音。" },
            { key: "C", source: "校园活动泛化干扰", reason: "未提艺术海报与音乐会门票。", rule: "无原词支撑直接排除。" },
            { key: "D", source: "校园词汇拼凑干扰", reason: "未提实验器材和运动服。", rule: "排除未听到的名词组合。" },
          ],
        },
        promptTip: "问交换物品：学生社团周六市集打算交换什么？",
        optionTips: {
          A: "未提及：手工零食和有机蔬菜",
          B: "命中三连列举：二手教材、冬衣和小型电子产品",
          C: "未提及：艺术海报和门票",
          D: "未提及：实验器材和运动服",
        },
      },
      {
        questionId: "q4",
        questionNumber: 4,
        questionType: "方式途径题",
        methodTags: ["detail_fact"],
        testedAbilities: ["通过 By doing 结构预判方式考点", "精准听辨 borrow / refundable deposit 细节"],
        preread: {
          keywords: [
            { word: "refundable deposit", reason: "特征鲜明名词短语，一旦听到即锁定" },
            { word: "volunteer", reason: "注意区分“志愿者”属于哪一环节" },
            { word: "plastic shopping bags", reason: "原文禁用塑料袋，留意是否真用来兑换" },
          ],
          prediction: "四选项全为 By + V-ing 方式状语，直接预判题干问「如何获得/参与某项服务」。",
        },
        typeJudgment: {
          typeLabel: "方式途径题（How / By doing）",
          rule: "选项清一色 By doing 时，听音专注动词方式短语（borrow with / register / trade in）。",
          basisAndLoopback: "题干问如何获得帆布袋，精准呼应 By doing 预读预期。",
        },
        location: {
          answerSentenceIds: ["l-b1-s4"],
          contextSentenceIds: ["l-b1-s3", "l-b1-s4"],
          locatingRule: "男方询问塑料袋禁令（第 3 句）后，女方第 4 句给出帆布袋借用方式。",
          signalWords: ["canvas tote bags", "borrow with a small refundable deposit"],
          signalExplanation: "定语从句 that visitors can borrow with a small refundable deposit 直接给出获取方式。",
        },
        optionAnalysis: {
          correctKey: "A",
          synonymPairs: [
            { audioPhrase: "borrow with a small refundable deposit", optionPhrase: "By borrowing one with a small refundable deposit" },
          ],
          reasoning: "原文原词复现 borrow with a small refundable deposit，视听高度一致选 A。",
          distractors: [
            { key: "B", source: "跨句原词复现（used textbooks 来自第 2 句）", reason: "买二手教材赠袋为无中生有。", rule: "警惕前面答过题的名词再次出现在干扰项。" },
            { key: "C", source: "角色/机构词拼凑（student union + volunteer）", reason: "学生会是捐赠方，不要求来访者注册志愿者。", rule: "理清动作发出者与条件关系。" },
            { key: "D", source: "话题词歪曲（plastic bags）", reason: "市集全面禁用一次性塑料袋，并未开展塑料袋兑换。", rule: "听到 banning 即排除利用塑料袋兑换的说法。" },
          ],
        },
        promptTip: "问获取方式：来访者如何拿到帆布袋？",
        optionTips: {
          A: "原词命中：交少量可退押金借用",
          B: "跨句干扰：借用第 2 句的二手教材",
          C: "偷换条件：学生会捐赠，不需注册志愿者",
          D: "违背禁令：原文禁用塑料袋，非兑换",
        },
      },
      {
        questionId: "q5",
        questionNumber: 5,
        questionType: "人物身份题",
        methodTags: ["detail_fact"],
        testedAbilities: ["听辨对话末轮中的人物身份与职责分工"],
        preread: {
          keywords: [
            { word: "bicycle shop owners", reason: "注意是否真有校外店主参与" },
            { word: "engineering student volunteers", reason: "具体专业+身份组合，区分后勤人员" },
            { word: "Daniel and Maya", reason: "对话双方名字，常作身份题干扰项" },
          ],
          prediction: "四选项全为具体人物/群体，预判题干问「由谁来负责某件事（Who）」。",
        },
        typeJudgment: {
          typeLabel: "人物身份题（Who）",
          rule: "选项全为人物群体时，听音抓取「人 + 动作（will run / will staff）」主谓搭配。",
          basisAndLoopback: "题干 “Who will staff the free repair corner?” 与预读的 Who 身份题完全一致。",
        },
        location: {
          answerSentenceIds: ["l-b1-s6"],
          contextSentenceIds: ["l-b1-s5", "l-b1-s6"],
          locatingRule: "男方第 5 句抛出 repair corner 话题，女方第 6 句句首主语即答案。",
          signalWords: ["What about the repair corner", "Four engineering volunteers will run"],
          signalExplanation: "What about ... 明确切换新话题，下一句开头 Four engineering volunteers 直接作答。",
        },
        optionAnalysis: {
          correctKey: "C",
          synonymPairs: [
            { audioPhrase: "Four engineering volunteers", optionPhrase: "Four engineering student volunteers" },
            { audioPhrase: "run a free table", optionPhrase: "staff the free repair corner" },
          ],
          reasoning: "女方明确表示由四名工科志愿者运营免费维修台，直接对应 C 项。",
          distractors: [
            { key: "A", source: "局部词汇联想（bicycle brakes → bicycle shop owners）", reason: "修自行车刹车不等于自行车店老板来修。", rule: "切忌把修理对象脑补成修理人员身份。" },
            { key: "B", source: "常识替换干扰（维修 → 校园后勤）", reason: "原文明确是 volunteers 而非 maintenance staff。", rule: "严格核对身份词（volunteer vs staff）。" },
            { key: "D", source: "对话主角惯用干扰", reason: "两人是活动筹备者，未说亲自坐镇维修角。", rule: "不默认对话者包办所有环节。" },
          ],
        },
        promptTip: "问负责人员：谁来负责免费维修角？",
        optionTips: {
          A: "联想干扰：修自行车刹车 ≠ 车店老板",
          B: "身份偷换：原文是志愿者，非后勤人员",
          C: "原词命中：四名工科志愿者",
          D: "主角干扰：两人并未亲自值守维修角",
        },
      },
    ],
  },

  "l-sec-c-1": {
    paperId: "sample-cet4",
    unitId: "l-sec-c-1",
    unitStrategy: {
      structureSummary:
        "典型说明文篇章「问题—对策—效果1—效果2—成本结论」五句式结构：第 1 句城市热岛问题 → 第 2 句屋顶花园对策与植物选择（第 6 题）→ 第 3 句制冷省电 → 第 4 句海绵吸水防内涝（第 7 题）→ 第 5 句让步转折给出回本周期（第 8 题）。",
      questionRhythm:
        "3 题均匀分布在篇章第 2、4、5 句，呈典型「跳句顺出」节奏；本篇无句级时间戳，可结合左侧「手动 A-B 复读」练习定位。",
      prereadStrategy:
        "第 6 题均为植物类名词 → 听种植品种；第 7 题均为 V-ing 功能效益 → 听额外好处；第 8 题均为时间周期 → 听回本年限。",
    },
    sentenceTranslations: {
      "l-c1-s1": "在许多拥挤的大都市区，夏季的沥青屋顶整个下午都在吸收阳光，使夜间气温急剧升高。",
      "l-c1-s2": "为了缓解这种热岛效应，城市规划者越来越多地把平屋顶改造成种植耐旱草本植物的轻质屋顶花园。",
      "l-c1-s3": "对十二栋办公楼的实地测量表明，在七月高温高峰周内，绿化屋顶将室内制冷需求降低了近百分之二十。",
      "l-c1-s4": "除了省电之外，土壤层还像巨大的海绵一样，在大雨冲垮老旧街道排水系统前先将其吸收。",
      "l-c1-s5": "尽管结构检测会增加前期成本，研究人员仍得出结论：绿色屋顶通常在七到十年内即可收回成本。",
    },
    questions: [
      {
        questionId: "q6",
        questionNumber: 6,
        questionType: "事实细节题",
        methodTags: ["detail_fact"],
        testedAbilities: ["听辨说明文对策句中的修饰语与植物名称"],
        preread: {
          keywords: [
            { word: "Drought-resistant herbs and grasses", reason: "专业复合形容词 + 植物名，听辨辨识度极高" },
            { word: "fruit trees / tropical flowers", reason: "对比植物特征，注意是否强调轻质耐旱" },
          ],
          prediction: "四选项全为不同植物类型，预判考查屋顶花园选用的植物品种。",
        },
        typeJudgment: {
          typeLabel: "事实细节题（植物品类）",
          rule: "选项为具体品类名词时，紧盯 planted with / made of / consist of 后的原词。",
          basisAndLoopback: "题干问轻质屋顶花园通常选什么植物，与预读完全一致。",
        },
        location: {
          answerSentenceIds: ["l-c1-s2"],
          contextSentenceIds: ["l-c1-s1", "l-c1-s2"],
          locatingRule: "第 1 句引出热岛效应后，第 2 句 To counter ... 提出对策并点明植物种类。",
          signalWords: ["lightweight gardens", "planted with", "drought-resistant herbs and grasses"],
          signalExplanation: "planted with 后直接原词给出选项 B 的完整内容。",
        },
        optionAnalysis: {
          correctKey: "B",
          synonymPairs: [
            { audioPhrase: "planted with drought-resistant herbs and grasses", optionPhrase: "Drought-resistant herbs and grasses" },
          ],
          reasoning: "第 2 句原词出现 drought-resistant herbs and grasses，直接锁定 B。",
          distractors: [
            { key: "A", source: "常识反推干扰（果树过重且耗水）", reason: "原文强调 lightweight 与 drought-resistant，与高大需深灌果树相反。", rule: "抓定语特征（轻质/耐旱）排斥违背特征的选项。" },
            { key: "C", source: "无中生有", reason: "未提玻璃温室与热带花卉。", rule: "无录音依据直接排除。" },
            { key: "D", source: "生活常识联想", reason: "未提每周采收的时令蔬菜。", rule: "不凭屋顶种菜的日常印象脑补。" },
          ],
        },
        promptTip: "问植物品类：轻质屋顶花园通常选种什么植物？",
        optionTips: {
          A: "违背轻质耐旱特征",
          B: "原词命中：耐旱草本植物与草类",
          C: "原文未提温室花卉",
          D: "原文未提时令蔬菜",
        },
      },
      {
        questionId: "q7",
        questionNumber: 7,
        questionType: "递进细节题",
        methodTags: ["detail_fact"],
        testedAbilities: ["捕捉 Beyond ... also ... 递进信号后的第二项功能"],
        preread: {
          keywords: [
            { word: "Absorbing heavy rainfall", reason: "对应排水/雨水功能，注意 soaking up 同义词" },
            { word: "street drainage systems", reason: "具体基础设施词，对应 street drains" },
          ],
          prediction: "四选项全为 V-ing 功能/效益描述，预判考查除降温省电外的另一项作用。",
        },
        typeJudgment: {
          typeLabel: "事实细节题（递进益处）",
          rule: "听到 Beyond / Besides / In addition to + 已讲内容，后面主句必考额外益处。",
          basisAndLoopback: "题干 “What additional benefit ... besides energy savings?” 精准对应 Beyond saving electricity。",
        },
        location: {
          answerSentenceIds: ["l-c1-s4"],
          contextSentenceIds: ["l-c1-s3", "l-c1-s4"],
          locatingRule: "第 3 句讲完省电 20%，第 4 句以 Beyond saving electricity 转入额外益处。",
          signalWords: ["Beyond saving electricity", "also act like giant sponges", "soaking up heavy rain"],
          signalExplanation: "Beyond saving electricity 直接复现题干 besides energy savings，引出吸水防涝。",
        },
        optionAnalysis: {
          correctKey: "A",
          synonymPairs: [
            { audioPhrase: "soaking up heavy rain", optionPhrase: "Absorbing heavy rainfall" },
            { audioPhrase: "before it overwhelms aging street drains", optionPhrase: "to relieve street drainage systems" },
          ],
          reasoning: "soaking up 对应 absorbing，prevent overwhelming aging street drains 对应 relieve street drainage systems，选 A。",
          distractors: [
            { key: "B", source: "无中生有", reason: "未提郊区房价翻倍。", rule: "警惕夸张绝对词（doubling）。" },
            { key: "C", source: "后句极性反转（structural checks）", reason: "第 5 句明确需要结构安全检查，并未免除。", rule: "警惕 eliminating 等绝对否定词。" },
            { key: "D", source: "跨篇混扰（solar electricity）", reason: "屋顶花园不是太阳能发电板。", rule: "严防把常见环保词混搭进来。" },
          ],
        },
        promptTip: "问额外益处：除了省电，土壤层还有什么作用？",
        optionTips: {
          A: "同义替换：soaking up → absorbing；drains → drainage systems",
          B: "原文未提房价",
          C: "与尾句“需做结构检测”矛盾",
          D: "原文未提发电",
        },
      },
      {
        questionId: "q8",
        questionNumber: 8,
        questionType: "数字周期题",
        methodTags: ["number_time", "attitude_inference"],
        testedAbilities: ["在让步从句（Although）后锁定研究结论与数字区间", "理解短语 pay for themselves 的财务含义"],
        preread: {
          keywords: [
            { word: "Within seven to ten years", reason: "明确时间范围，听尾句数字区间" },
            { word: "twenty years", reason: "注意 20 在原文是百分比（20%）还是年数" },
          ],
          prediction: "四选项全为时间或条件周期，预判题干问「需要多久回本/见效」。",
        },
        typeJudgment: {
          typeLabel: "数字周期 + 让步结论题",
          rule: "篇章尾句出现 Although ... researchers conclude that ... 时，主句结论里的数字必为末题答案。",
          basisAndLoopback: "题干问估计多久收回成本，直接与尾句 pay for themselves within seven to ten years 闭合。",
        },
        location: {
          answerSentenceIds: ["l-c1-s5"],
          contextSentenceIds: ["l-c1-s4", "l-c1-s5"],
          locatingRule: "篇章最后一句让步转折后的 researchers conclude that 主句即答案句。",
          signalWords: ["Although", "researchers conclude that", "pay for themselves within seven to ten years"],
          signalExplanation: "pay for themselves 意为“收回成本”，后紧跟时间范围 seven to ten years。",
        },
        optionAnalysis: {
          correctKey: "B",
          synonymPairs: [
            { audioPhrase: "pay for themselves", optionPhrase: "recover their cost" },
            { audioPhrase: "within seven to ten years", optionPhrase: "Within seven to ten years" },
          ],
          reasoning: "原文 researchers conclude that green roofs typically pay for themselves within seven to ten years 与 B 项完全一致。",
          distractors: [
            { key: "A", source: "数字篡改", reason: "原文是 7–10 年，非 2–3 年。", rule: "精准记下起止数字区间。" },
            { key: "C", source: "跨句数字单位偷换（20% → 20 years）", reason: "20 是第 3 句的制冷能耗降幅百分比，非回本年限。", rule: "记数字时必须带单位（% vs years）。" },
            { key: "D", source: "无中生有", reason: "未提航空公司补贴。", rule: "荒诞无关主体直接秒排。" },
          ],
        },
        promptTip: "问回本周期：研究人员估计绿色屋顶多久能收回成本？",
        optionTips: {
          A: "数字不符（非 2–3 年）",
          B: "原词命中：pay for themselves → recover cost；7–10 年",
          C: "单位偷换：把第 3 句 20% 改成 20 年",
          D: "无关主体：未提航空公司补贴",
        },
      },
    ],
  },
};

export function getBuiltinListeningAnalysis(
  paperId: string,
  unitId: string
): ListeningUnitAnalysis | null {
  if (paperId !== "sample-cet4") return null;
  return SAMPLE_CET4_ANALYSES[unitId] ?? null;
}
