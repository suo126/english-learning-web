export interface ListeningMethodTopic {
  id: string;
  title: string;
  applicableSections: Array<"section_a" | "section_b" | "section_c">;
  matchKeywords: string[];
  summary: string;
  coreSteps: string[];
  signalWords: string[];
  commonTraps: string[];
}

export const LISTENING_METHOD_TOPICS: ListeningMethodTopic[] = [
  {
    id: "cause_effect",
    title: "原因 / 目的题（Cause & Purpose）",
    applicableSections: ["section_a", "section_b", "section_c"],
    matchKeywords: ["原因", "目的", "为何", "cause", "reason", "purpose", "why"],
    summary:
      "四级听力高频题型，常以 To do / Because / By doing 开头选项呈现，考查事件触发动机、决策原因或政策目的。",
    coreSteps: [
      "听前预读：看到四个选项清一色以 To + 动词原形 或 Because / Due to 开头，直接预判题干问 Why / For what purpose。",
      "听中抓锚：紧盯原因信号词前后 1 句，新闻题常在导语后第 2–3 句解释背景动因。",
      "同义比对：正确选项常把原文的动词短语/从句压缩为抽象名词或目的不定式。",
    ],
    signalWords: [
      "because",
      "since",
      "due to",
      "as a result of",
      "explained that",
      "after surveys showed",
      "in order to",
      "to counter",
      "aimed at",
    ],
    commonTraps: [
      "原词拼凑：把上句的数字或地点拼到本句目的里（张冠李戴）。",
      "因果倒置：把结果当成原因，或把附加好处当成最初动因。",
    ],
  },
  {
    id: "action_plan",
    title: "计划 / 措施 / 未来动作题（Plan & Action）",
    applicableSections: ["section_a", "section_b", "section_c"],
    matchKeywords: [
      "计划",
      "打算",
      "措施",
      "将来",
      "未来",
      "建议",
      "plan",
      "future",
      "action",
      "suggestion",
    ],
    summary:
      "常出现在短篇新闻结尾句或长对话后半段，考查后续计划、下一步安排、条件假设或建议措施。",
    coreSteps: [
      "听前预读：四个选项均为动词原形/动宾结构且含明显动作差异时，预判考查「打算做什么 / 将采取什么措施」。",
      "听中定位：重点留意新闻尾句（If ... proves popular, the city plans to ...）以及对话中一般将来时/建议句型。",
      "条件核对：留心时间状语（next spring / next week）与数量词，排除偷换数字或主体。",
    ],
    signalWords: [
      "plan to",
      "intend to",
      "be going to",
      "next spring / next week",
      "if ... proves",
      "will run",
      "suggest",
      "why not",
      "expect to",
    ],
    commonTraps: [
      "把「当前试点规模」偷换成「未来扩展规模」。",
      "把条件从句里的数字（如 six-month）错配到其他名词上。",
    ],
  },
  {
    id: "detail_fact",
    title: "事实细节与方式题（Detail & Means）",
    applicableSections: ["section_a", "section_b", "section_c"],
    matchKeywords: [
      "细节",
      "事实",
      "方式",
      "方法",
      "物品",
      "人物",
      "detail",
      "fact",
      "how",
      "what",
      "who",
    ],
    summary:
      "四级听力占比最高的题型，覆盖具体物品、方式途径（By doing）、主体身份（Who）和附加益处（Beyond / Also）。",
    coreSteps: [
      "视听一致优先：四级长对话与篇章细节题高度遵循「听到什么选什么 + 局部同义改写」。",
      "抓列举与递进：出现 A, B, and C 三连列举或 Beyond ... also ... 结构时，常为直接出题点。",
      "区分说话人：长对话中特别注意提问方（M）抛出话题、回答方（W）给出核心信息的一问一答节奏。",
    ],
    signalWords: [
      "by + doing",
      "with a",
      "such as",
      "beyond",
      "also",
      "in addition",
      "what about",
      "are we still",
    ],
    commonTraps: [
      "偷换主体/身份：把志愿者偷换成店主或后勤人员。",
      "细节反义：原文是 free / refundable，干扰项改为 paid / non-refundable。",
    ],
  },
  {
    id: "number_time",
    title: "数字 / 时间 / 周期信息题（Number & Duration）",
    applicableSections: ["section_a", "section_b", "section_c"],
    matchKeywords: [
      "数字",
      "时间",
      "周期",
      "时长",
      "价格",
      "number",
      "time",
      "duration",
      "cost",
      "how long",
    ],
    summary:
      "考查时长区间、百分比、年份或费用回报周期，选项往往全由时间短语或数字范围构成。",
    coreSteps: [
      "听前预读：看到四个选项均为 Within X years / 百分比 / 具体时间点，立刻进入数字敏感状态。",
      "随手速记：边听边记「数字 + 对应对象」（如 12 buildings / 20% / 7–10 years），防止听完混淆。",
      "警惕尾句总结：篇章最后一题常考最终结论中的时间或比例。",
    ],
    signalWords: [
      "within",
      "nearly",
      "approximately",
      "up to",
      "at least",
      "pay for themselves",
      "percent",
      "between ... and ...",
    ],
    commonTraps: [
      "用前文出现过的其他数字（如 20% 改成 20 years）制造听觉干扰。",
      "区间边界改写（如 within 7–10 years 被歪曲为 after at least 20 years）。",
    ],
  },
  {
    id: "news_main_idea",
    title: "新闻导语与主旨题（News Lead & Main Idea）",
    applicableSections: ["section_a"],
    matchKeywords: ["主旨", "新闻", "大意", "主题", "main idea", "news", "topic"],
    summary:
      "短篇新闻遵循「倒金字塔」结构，第 1 题极大概率落在开头 1–2 句的新闻导语（Who + Did What + Where）。",
    coreSteps: [
      "开头即高能：跳过 Good evening / News report 寒暄后，第一句实质陈述必出核心主旨。",
      "提炼主谓宾：抓机构/人物主语 + 核心动作 + 核心名词，不被后文补充数字带偏。",
    ],
    signalWords: [
      "earlier this week",
      "according to a new report",
      "announced that",
      "launched",
      "opened",
    ],
    commonTraps: [
      "以偏概全：把新闻末尾的某个细节或反例当成整篇主旨。",
    ],
  },
  {
    id: "attitude_inference",
    title: "转折强调与观点推断题（Contrast & Inference）",
    applicableSections: ["section_b", "section_c"],
    matchKeywords: [
      "态度",
      "观点",
      "推断",
      "转折",
      "评价",
      "attitude",
      "opinion",
      "inference",
      "contrast",
    ],
    summary:
      "考查说话人真实态度、研究结论或让步转折后的核心观点，答案永远在转折词之后。",
    coreSteps: [
      "让步必考主句：听到 Although / Even though / Despite 时，前半句多为干扰铺垫，后半句主句才是答案。",
      "抓结论动词：researchers conclude / suggest / warn / point out 之后往往直出考点。",
    ],
    signalWords: [
      "although",
      "however",
      "but",
      "yet",
      "in fact",
      "conclude that",
      "actually",
      "smart idea",
    ],
    commonTraps: [
      "误选让步从句的内容（如把 upfront cost 误当成作者否定该项目）。",
    ],
  },
];

export function matchListeningMethods(
  section: "section_a" | "section_b" | "section_c",
  tagsAndTypes: string[]
): ListeningMethodTopic[] {
  const normalized = tagsAndTypes.map((t) => t.toLowerCase().trim()).filter(Boolean);
  const matched: ListeningMethodTopic[] = [];
  const seen = new Set<string>();

  if (normalized.length > 0) {
    for (const topic of LISTENING_METHOD_TOPICS) {
      const hit = normalized.some(
        (tag) =>
          tag === topic.id ||
          topic.matchKeywords.some((kw) => tag.includes(kw.toLowerCase()))
      );
      if (hit && !seen.has(topic.id)) {
        seen.add(topic.id);
        matched.push(topic);
      }
    }
  }

  // Fill with section-applicable defaults so the tab always offers concrete value
  for (const topic of LISTENING_METHOD_TOPICS) {
    if (matched.length >= 3) break;
    if (topic.applicableSections.includes(section) && !seen.has(topic.id)) {
      seen.add(topic.id);
      matched.push(topic);
    }
  }

  return matched;
}
