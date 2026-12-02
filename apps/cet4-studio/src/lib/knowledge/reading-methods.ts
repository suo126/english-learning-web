export interface ReadingMethodTopic {
  id: string;
  title: string;
  applicableTypes: Array<"careful_reading" | "long_reading" | "banked_cloze">;
  matchKeywords: string[];
  summary: string;
  coreSteps: string[];
  signalWords: string[];
  commonTraps: string[];
}

export const READING_METHOD_TOPICS: ReadingMethodTopic[] = [
  {
    id: "backbone_predicate",
    title: "长难句抓谓语与剥离修饰（主谓宾扒骨法）",
    applicableTypes: ["careful_reading", "long_reading", "banked_cloze"],
    matchKeywords: [
      "长难句谓语抓错",
      "谓语",
      "主干",
      "扒骨",
      "长难句",
      "修饰",
      "backbone",
      "predicate",
    ],
    summary:
      "四级仔细阅读与长篇阅读的长难句，常把主干藏在多层介词短语、定语从句和插入语之间。先锁定唯一的核心谓语，再向前找主语、向后找宾语，把修饰成分整体剥离，是破解「每个词都认识、整句读不懂」的第一性方法。",
    coreSteps: [
      "先找谓语：排除 to do、-ing/-ed 非谓语以及 that/which/who 引导的从句谓语，句中唯一带时态的动词才是主干谓语。",
      "再定主语：谓语前的名词性成分若被逗号、破折号或从句隔开，先跳过插入语，回到谓语前找真正的核心名词。",
      "后接宾语或表语：及物动词后找核心名词作宾语；系动词后找形容词或名词作表语。",
      "整体剥离：把介词短语、定语从句、同位语、插入语先用括号括起，只读主干，再逐层把修饰装回去。",
    ],
    signalWords: [
      "that",
      "which",
      "who",
      "whose",
      "while",
      "such as",
      "including",
      "—",
      "(),",
    ],
    commonTraps: [
      "把定语从句里的动词误当成主句谓语，导致主语和宾语全部找错。",
      "被插入语中的否定词带偏，误判整句的正负极性。",
      "忽略 to do / doing / done 非谓语结构，把其逻辑主语误当成句子主语。",
      "看到长句就逐词翻译，不先搭主干，读到句末已忘记主语是谁。",
    ],
  },
  {
    id: "empty_subject_ref",
    title: "空壳主语与指代回溯（it / this / that / such / the move）",
    applicableTypes: ["careful_reading", "long_reading", "banked_cloze"],
    matchKeywords: [
      "空壳主语指代错",
      "空壳主语",
      "指代",
      "指代错位",
      "代词",
      "pronoun",
      "referent",
      "refer to",
      "it",
      "this",
      "that",
      "such",
      "the move",
    ],
    summary:
      "it / this / that / such / the move / the shift 等「空壳主语」本身不携带信息，答案往往藏在上一句甚至上一段。四级细节题与推断题常通过指代设陷，必须向前回溯到具体名词或整句事件，再代入原句验证。",
    coreSteps: [
      "识别空壳词：句首或从句主语位置出现 it / this / that / such / the + 抽象名词（move / step / change / gap / idea）时立即警觉。",
      "向前回溯：优先看上一句的主语或宾语；若上一句是观点句，空壳词可能指代整句命题而非单个名词。",
      "代入验证：把指代对象代入原句重读，检查主谓宾与逻辑是否通顺。",
      "警惕就近指代：选项常把空壳词偷换成紧邻的次要名词，制造主体错位。",
    ],
    signalWords: [
      "it",
      "this",
      "that",
      "such",
      "the move",
      "the shift",
      "the gap",
      "the idea",
      "the change",
      "these steps",
    ],
    commonTraps: [
      "把 it 误指代到同句最近的复数名词，而真正指代的是上一句的核心概念。",
      "把 this 误解为整段主旨，忽略它只承接上一句的具体结论。",
      "选项用「就近名词」替换指代对象，制造主体错位。",
      "看到代词就跳过，导致证据句找对、主语却张冠李戴。",
    ],
  },
  {
    id: "polarity_negation",
    title: "正负极性与隐性否定（however / yet / fail to / far from / rarely）",
    applicableTypes: ["careful_reading", "long_reading", "banked_cloze"],
    matchKeywords: [
      "正负极性误读",
      "极性",
      "否定",
      "隐性否定",
      "转折",
      "polarity",
      "negation",
      "however",
      "yet",
      "fail to",
      "far from",
      "rarely",
    ],
    summary:
      "四级阅读的正确答案常建立在「正负极性」判断上。however / yet / still / fail to / far from / rarely / hardly / not ... but 等表达会让句子表面肯定、实际否定，或先让步后反转。极性判断错误是态度题与推断题失分的主因。",
    coreSteps: [
      "圈出转折与否定标记：however / yet / still / nevertheless 提示后文才是作者真实立场。",
      "识别隐性否定：fail to / far from / rarely / hardly / little / few / refuse to 等结构虽无 not，语义却是否定。",
      "判断让步结构：While / Although / Even though / Despite 从句多为铺垫，主句才是观点。",
      "给每句贴极性标签：用「正 / 负 / 转折 / 中性」标记，再与选项的褒贬方向对齐。",
    ],
    signalWords: [
      "however",
      "yet",
      "still",
      "nevertheless",
      "fail to",
      "far from",
      "rarely",
      "hardly",
      "not ... but",
      "while",
      "although",
      "despite",
    ],
    commonTraps: [
      "把 fail to / far from 当成肯定，选到与原文意思相反的选项。",
      "只读让步从句就下结论，忽略主句的反转。",
      "把 not A but B 理解成「既 A 又 B」或「否定 B」。",
      "忽略 rarely / hardly 的半否定含义，把它当成频率描述。",
    ],
  },
  {
    id: "original_word_trap",
    title: "原词诱饵排雷与同义替换识别",
    applicableTypes: ["careful_reading", "long_reading", "banked_cloze"],
    matchKeywords: [
      "原词诱饵",
      "原词",
      "同义替换",
      "paraphrase",
      "synonym",
      "surface word",
    ],
    summary:
      "四级仔细阅读的干扰项最爱直接复现原文原词，却在主体、时间、程度或因果上偷换；正确项反而多用同义替换。能识别「原词不等于正确」是排除法的核心，也是长篇阅读匹配的定位基础。",
    coreSteps: [
      "先找同义替换：把选项中的抽象名词或动词短语回原文找对应表达，而不是只找相同单词。",
      "标记原词：选项与原文逐词重合度高时提高警惕，逐一核对主语、时间、对象是否一致。",
      "核对限定词：only / all / always / never / most 等绝对化词常是偷换点。",
      "双向验证：正确项应能在原文找到完整的同义闭环，干扰项往往只有零散原词碎片。",
    ],
    signalWords: [
      "in other words",
      "that is",
      "namely",
      "such as",
      "so-called",
      "is described as",
      "refers to",
    ],
    commonTraps: [
      "看到原文原词就秒选，忽略主语或时间已被偷换。",
      "把原文的「部分」夸大为「全部」（some 变成 all）。",
      "把相邻句子的名词拼进选项，制造跨句嫁接。",
      "只核对一个词就锁定答案，不验证整句信息是否闭环。",
    ],
  },
  {
    id: "logic_mismatch",
    title: "时间/主体错位、因果倒置与无中生有",
    applicableTypes: ["careful_reading", "long_reading"],
    matchKeywords: [
      "时间/主体错位",
      "因果倒置",
      "逻辑错位",
      "无中生有",
      "主体错位",
      "时间错位",
      "logic",
      "mismatch",
    ],
    summary:
      "细节题与推断题的错误选项，往往不是「词不认识」，而是逻辑关系被篡改：把结果说成原因、把研究者的观点安到受试者头上、把未来计划说成已发生事实，或加入原文完全没有的信息。逐项核对逻辑关系，比反复读原文更有效。",
    coreSteps: [
      "核对主体：选项的主语和动作发出者是否与原文一致（researchers / participants / employers 不能互换）。",
      "核对时间：already / now / next / will / used to 是否与原文时态一致。",
      "核对因果：because / lead to / result from 的方向是否被倒置。",
      "排除无中生有：原文未出现的比较、数字、目的、评价一律不选。",
    ],
    signalWords: [
      "because",
      "lead to",
      "result in",
      "result from",
      "due to",
      "therefore",
      "thus",
      "already",
      "now",
      "will",
      "next",
      "used to",
    ],
    commonTraps: [
      "因果倒置：把「A 导致 B」改成「B 导致 A」。",
      "时间错位：把未来计划说成当前事实。",
      "主体错位：把研究结论安到实验受试者或管理者头上。",
      "无中生有：加入原文没有的比较级、绝对化评价或新目的。",
    ],
  },
  {
    id: "long_matching_paraphrase",
    title: "长篇阅读匹配：定位词提取与跨句同义核对",
    applicableTypes: ["long_reading"],
    matchKeywords: [
      "段落匹配",
      "长篇阅读",
      "定位词",
      "同义核对",
      "matching",
      "locate",
      "paraphrase",
    ],
    summary:
      "长篇阅读（段落信息匹配）不考全文主旨，而考「题干信息落在哪一段」。核心是先从题干提取 2–3 个不可替换的定位词，再回原文寻找跨句同义改写，而不是逐词对应。题干与原文常常是「两句合并成一句」的改写关系。",
    coreSteps: [
      "题干瘦身：圈出专有名词、数字、极端词与独特动宾搭配，去掉可替换的通用词。",
      "段落扫读：优先看每段首尾句与转折句，建立「段落—主题」速查表。",
      "同义核对：题干与原文往往跨句改写，需要把两句信息合并验证，不能只匹配一个词。",
      "排他验证：确认该信息只出现在目标段，避免被相邻段的原词干扰。",
    ],
    signalWords: [
      "report",
      "note",
      "argue",
      "according to",
      "estimates",
      "for example",
      "in response",
      "still",
      "yet",
    ],
    commonTraps: [
      "只凭一个原词就锁定段落，忽略同段其他信息与题干矛盾。",
      "把相邻两段的信息拼接成答案。",
      "忽略题干中的否定或程度限定（only / rarely / most）。",
      "把「段落主旨」当成「题干细节」的同义改写，导致匹配到错误段。",
    ],
  },
  {
    id: "banked_cloze_pos",
    title: "选词填空：主干缺口词性预判与语境正负极性法",
    applicableTypes: ["banked_cloze"],
    matchKeywords: [
      "选词填空",
      "词性",
      "词性预判",
      "banked cloze",
      "cloze",
      "pos",
      "词性语境",
    ],
    summary:
      "选词填空（Banked Cloze）先判词性、再判语境。词性由空格在句中的语法位置决定（冠词后多为名词、系动词后多形容词、副词修饰动词或形容词），语境正负极性决定同词性候选词的取舍，固定搭配与单复数则是最后一道硬约束。",
    coreSteps: [
      "预判词性：看空格前后——冠词或形容词后多为名词；系动词 / keep / stay / make + 空格多为形容词；动词或形容词前后多为副词；to 后或情态动词后多为动词原形。",
      "缩小词库：把 15 个词按 n. / v. / adj. / adv. 分组，只在同词性候选里选。",
      "判断语境极性：借助转折词、因果词、并列结构判断空格应填正向还是负向词。",
      "搭配复核：检查固定搭配（small amounts of + 不可数名词、make sth. + adj.、help sb. do sth.）与单复数。",
    ],
    signalWords: [
      "a/an/the",
      "of",
      "to",
      "make",
      "keep",
      "stay",
      "feel",
      "help",
      "leads to",
      "amounts of",
      "while",
      "rather than",
    ],
    commonTraps: [
      "只看中文意思，不判词性，把副词填进名词位置。",
      "忽略可数/不可数限制（amounts of 后接不可数名词）。",
      "被同词性近义词干扰，未结合上下文正负极性排除。",
      "忽略 help sb. do sth.、make sth. adj. 等结构对词形的硬性要求。",
    ],
  },
];

/**
 * Match reading-method topics for a unit.
 *
 * - Topics whose `id` or `matchKeywords` appear in `hitTags` (case-insensitive
 *   substring) are marked `isMatched: true` and pinned to the top.
 * - Remaining topics applicable to the unit type follow.
 * - All other topics come last.
 */
export function matchReadingMethods(
  unitType: "careful_reading" | "long_reading" | "banked_cloze",
  hitTags: string[]
): Array<ReadingMethodTopic & { isMatched: boolean }> {
  const normalizedTags = hitTags
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);

  const matched: Array<ReadingMethodTopic & { isMatched: boolean }> = [];
  const matchedIds = new Set<string>();

  for (const topic of READING_METHOD_TOPICS) {
    const isHit = normalizedTags.some(
      (tag) =>
        tag === topic.id.toLowerCase() ||
        topic.matchKeywords.some((keyword) =>
          tag.includes(keyword.toLowerCase())
        )
    );
    if (isHit) {
      matchedIds.add(topic.id);
      matched.push({ ...topic, isMatched: true });
    }
  }

  const applicable: Array<ReadingMethodTopic & { isMatched: boolean }> = [];
  const others: Array<ReadingMethodTopic & { isMatched: boolean }> = [];

  for (const topic of READING_METHOD_TOPICS) {
    if (matchedIds.has(topic.id)) continue;
    const item = { ...topic, isMatched: false };
    if (topic.applicableTypes.includes(unitType)) {
      applicable.push(item);
    } else {
      others.push(item);
    }
  }

  return [...matched, ...applicable, ...others];
}
