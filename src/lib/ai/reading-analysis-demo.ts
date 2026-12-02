import type { ReadingUnitAnalysis } from "@/lib/ai/reading-analysis-schema";

/**
 * Built-in, schema-valid deep analysis for every reading unit of
 * `content/papers/sample-cet4/paper.json`.
 *
 * Every subject / predicate / object / modifier / turnWord / referent pronoun
 * below is an exact, case-matching contiguous substring of the corresponding
 * sentence in the paper JSON, so the token highlighter can match it directly.
 */
const SAMPLE_CET4_READING_ANALYSES: Record<string, ReadingUnitAnalysis> = {
  "r-sec-a": {
    paperId: "sample-cet4",
    unitId: "r-sec-a",
    unitType: "banked_cloze",
    passageMap: [
      {
        paragraphId: "r-a-p1",
        paragraphLabel: "第 1 段",
        mainIdea:
          "现象引入：大学生的注意力被聊天软件、短视频与课程截止日期撕扯分散，晚间精力被通知耗尽。",
        toneShift: "引出现象",
        polarity: "negative",
      },
      {
        paragraphId: "r-a-p2",
        paragraphLabel: "第 2 段",
        mainIdea:
          "方法转折：单靠意志力会走向精疲力竭，更聪明的做法是给分心习惯增加阻力、让学习工具随手可见，并把复习绑定到固定日常。",
        toneShift: "提出对策",
        polarity: "positive",
      },
      {
        paragraphId: "r-a-p3",
        paragraphLabel: "第 3 段",
        mainIdea:
          "结论升华：每天十五分钟持续小步胜过周末突击，数周后这些小步骤会逐渐重建信心并维持考试中的沉着专注。",
        toneShift: "结论展望",
        polarity: "positive",
      },
    ],
    questionZones: [
      {
        questionRange: "第 26–28 题",
        paragraphHint: "第 1–2 段",
        focus:
          "先判词性再看语境：feels 后接形容词、notifications 前缺形容词、leads to 后缺名词，且三空都偏负向。",
      },
      {
        questionRange: "第 29–32 题",
        paragraphHint: "第 2 段",
        focus:
          "搭配硬约束：small amounts of 后接不可数名词、make sth. + adj.、a reliable mental + 单数可数名词。",
      },
      {
        questionRange: "第 33–35 题",
        paragraphHint: "第 3 段",
        focus:
          "stay + adj. 表状态、副词修饰 rebuild、help sb. do sth. 接动词原形，注意与 Rather than 的对比关系。",
      },
    ],
    corePitfalls: [
      "先判词性再选词：feels / stay / make 后的空格必须填形容词，leads to / small amounts of 后必须填名词。",
      "同词性近义词要用上下文极性排除：constant 强调「不断」，scattered 强调「分散」，只有 across 多平台语境才选 scattered。",
      "固定搭配是硬约束：small amounts of 后接不可数名词 friction；help sb. do sth. 后接动词原形 maintain。",
      "不要被词库中生僻词吓住，先用词性、单复数与可数性把 15 个词缩到 2–3 个候选。",
    ],
    sentenceTranslations: {
      "r-a-s1":
        "许多大学生抱怨，自己的注意力被聊天软件、短视频和紧迫的课程截止日期撕扯得支离破碎。",
      "r-a-s2":
        "面对接连不断的通知，即便是有动力的学习者也常常在晚上感到身心俱疲，却连一章都没读完。",
      "r-a-s3": "行为研究人员指出，单纯依靠意志力很快会导致精疲力竭。",
      "r-a-s4":
        "更聪明的策略是给分心习惯增加一点阻力——比如把手机放在另一个房间——同时让学习工具在书桌上一眼可见。",
      "r-a-s5":
        "把五分钟的单词复习与每天可预期的固定日常（如泡早茶）绑定，就能把这个习惯变成可靠的心理触发点。",
      "r-a-s6":
        "与其追求周末突击式的学习马拉松，每天坚持十五分钟保持连贯的学习者反而能建立更稳固的记忆通路。",
      "r-a-s7":
        "经过几周时间，这些温和的小步骤会逐渐重建信心，帮助学生在漫长的考试中维持沉着的专注力。",
    },
    sentenceAnatomy: [
      {
        sentenceId: "r-a-s1",
        subject: "Many university students",
        predicate: "complain",
        object:
          "that their attention feels {{26}} across messaging apps, short videos, and urgent course deadlines",
        modifiers: [
          "across messaging apps, short videos, and urgent course deadlines",
        ],
        turnWords: [],
        polarity: "negative",
        polarityNote:
          "complain + 注意力被多平台撕扯，整体为负向描述，为后文提出对策铺垫。",
        referents: [
          {
            pronoun: "their",
            refersTo: "指代句首的 Many university students（许多大学生）",
          },
        ],
        backboneZh: "许多大学生抱怨：自己的注意力被多个应用与截止日期撕扯分散。",
      },
      {
        sentenceId: "r-a-s2",
        subject: "even motivated learners",
        predicate: "end",
        object: "the evening",
        modifiers: [
          "When faced with {{27}} notifications",
          "feeling mentally drained",
          "without finishing a single chapter",
        ],
        turnWords: ["even", "without"],
        polarity: "negative",
        polarityNote:
          "even 强调让步、without finishing 明确否定结果，整句落在「身心俱疲却没读完」的负向结果。",
        referents: [],
        backboneZh: "面对接连不断的通知，连有动力的学习者也身心俱疲地结束夜晚。",
      },
      {
        sentenceId: "r-a-s3",
        subject: "Behavioral researchers",
        predicate: "suggest",
        object:
          "that relying solely on willpower quickly leads to {{28}}",
        modifiers: ["solely"],
        turnWords: ["solely"],
        polarity: "negative",
        polarityNote:
          "solely 限定「只靠意志力」，与 quickly leads to 共同指向负向结果（精疲力竭）。",
        referents: [],
        backboneZh: "行为研究人员指出，只靠意志力会很快导致精疲力竭。",
      },
      {
        sentenceId: "r-a-s4",
        subject: "A smarter strategy",
        predicate: "is",
        object: "to add small amounts of {{29}} to distracting habits",
        modifiers: [
          "—such as leaving a phone in another room—",
          "while making study tools immediately {{30}} on the desk",
        ],
        turnWords: ["while"],
        polarity: "positive",
        polarityNote:
          "smarter strategy 表明作者推崇的正面做法；while 连接两个并行的行为设计。",
        referents: [],
        backboneZh: "更聪明的策略是给分心习惯加阻力，同时让学习工具在桌上可见。",
      },
      {
        sentenceId: "r-a-s5",
        subject:
          "Linking a five-minute vocabulary review to a {{31}} daily routine",
        predicate: "turns",
        object: "that routine into a reliable mental {{32}}",
        modifiers: [", like pouring morning tea,"],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "把复习绑定到固定日常并转化为心理触发点，是正向的习惯设计。",
        referents: [
          {
            pronoun: "that routine",
            refersTo:
              "回指前半句的 a {{31}} daily routine（每天固定、可预期的日常流程）",
          },
        ],
        backboneZh: "把五分钟单词复习绑定到固定日常，就能把日常变成可靠的心理触发点。",
      },
      {
        sentenceId: "r-a-s6",
        subject: "learners",
        predicate: "build",
        object: "deeper memory pathways",
        modifiers: [
          "Rather than chasing dramatic weekend study marathons",
          "who stay {{33}} for fifteen minutes each day",
        ],
        turnWords: ["Rather than"],
        polarity: "contrast",
        polarityNote:
          "Rather than 对比「周末突击」与「每天十五分钟」，作者肯定后者，属转折后正向。",
        referents: [],
        backboneZh: "与其周末突击，每天坚持十五分钟的学习者能建立更深的记忆通路。",
      },
      {
        sentenceId: "r-a-s7",
        subject: "these modest steps",
        predicate: "rebuild",
        object: "confidence",
        modifiers: [
          "Over several weeks",
          "and help students {{35}} calm concentration during long exam sessions",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "rebuild confidence 与 maintain calm concentration 都是长期正向结果。",
        referents: [],
        backboneZh: "数周后这些小步骤会逐渐重建信心，并帮助学生维持沉着专注。",
      },
    ],
    questions: [
      {
        questionId: "q26",
        questionNumber: 26,
        stemZh:
          "第 26 空所在句：许多大学生抱怨，自己的注意力在聊天软件、短视频和紧迫的课程截止日期之间被撕扯得（分散）。",
        locateMethod:
          "选词填空不靠定位，靠语法位置夹逼：空格在系动词 feels 后、介词 across 前，先锁形容词；across 后并列三个平台，语义只能是「被撕成几瓣」，直接锁定 scattered。",
        cutFluff: [
          {
            text: "messaging apps, short videos, and urgent course deadlines",
            reason: "三个并列平台只是举例，考场抓 across「分散到多处」即可",
          },
        ],
        wordBeads: [
          { text: "Many university students", zh: "许多大学生", type: "normal" },
          { text: "complain", zh: "抱怨", type: "normal" },
          { text: "their attention", zh: "他们的注意力", type: "normal" },
          { text: "feels scattered", zh: "感觉被分散", type: "vocab_blank" },
          {
            text: "across messaging apps, short videos, and urgent course deadlines",
            zh: "横跨聊天软件、短视频和紧急课程截止",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🔴 负向描述：complain + across 多平台 = 注意力被撕扯分散",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original:
              "attention feels scattered across messaging apps, short videos, and urgent deadlines",
            optionText: "scattered（分散的）",
            meaningZh: "注意力横跨多个平台被撕扯 → 分散的",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["attention feels", "across messaging apps"],
        paragraphRange: "第 1 段",
        evidenceSentenceIds: ["r-a-s1"],
        trapTags: ["banked_cloze_pos", "original_word_trap"],
        prePrediction:
          "空格在系动词 feels 后、介词 across 前，先锁定形容词；across 引出多个并列平台，语义应指向「分散」，可排除 constant / predictable。",
        correctKey: "M",
        synonymPairs: [
          {
            passagePhrase:
              "attention feels ___ across messaging apps, short videos, and urgent deadlines",
            optionPhrase: "scattered（分散到多个平台）",
          },
        ],
        correctReasoning:
          "feels 是系动词，后接形容词作表语；across 引出多个并列对象，说明注意力被「分散」到各处，M scattered 最贴合。",
        distractors: [],
        clozeGap: {
          requiredPos: "形容词 (adj.)",
          syntaxRole: "系动词 feels 后作表语，说明 attention 的状态",
          contextPolarity: "negative",
          samePosCandidates: [
            {
              key: "C",
              word: "constant",
              pos: "adj.",
              verdict:
                "constant 强调「持续不断」，多修饰 notifications / effort，不能表达 across 多平台「分散」。",
            },
            {
              key: "K",
              word: "predictable",
              pos: "adj.",
              verdict:
                "predictable 指「可预测的」，与注意力被撕扯的语境无关。",
            },
            {
              key: "O",
              word: "visible",
              pos: "adj.",
              verdict: "visible 指「可见的」，无法与 across ... apps 形成搭配。",
            },
            {
              key: "M",
              word: "scattered",
              pos: "adj.",
              verdict:
                "✔ 正确：scattered 表示「分散的」，与 across messaging apps, short videos, and deadlines 精准呼应。",
            },
          ],
        },
      },
      {
        questionId: "q27",
        questionNumber: 27,
        stemZh:
          "第 27 空所在句：面对（接连不断的）通知，连有动力的学习者也常常在晚上身心俱疲地收场，一章都没读完。",
        locateMethod:
          "空格直接修饰复数名词 notifications，先锁形容词；后半句 even ... mentally drained 把语境钉死在「通知太多太密」，选表示「接连不断」的词。",
        cutFluff: [
          {
            text: "When faced with",
            reason: "时间状语外壳，考场直接跳过，只看空后的名词",
          },
        ],
        wordBeads: [
          {
            text: "constant notifications",
            zh: "接连不断的通知",
            type: "vocab_blank",
          },
          {
            text: "even motivated learners",
            zh: "连有动力的学习者（even 让步强调）",
            type: "normal",
          },
          { text: "end the evening", zh: "结束夜晚", type: "normal" },
          {
            text: "feeling mentally drained",
            zh: "感到身心俱疲",
            type: "red_light",
          },
          {
            text: "without finishing a single chapter",
            zh: "一章都没读完",
            type: "red_light",
          },
        ],
        sentenceSignalSummary:
          "🔴 负向结果：even 让步 + without finishing 双重否定，通知太多把人榨干",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "even motivated learners ... feeling mentally drained",
            optionText: "constant（接连不断的）",
            meaningZh: "连有动力的人都扛不住 → 通知是接连不断的",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["___ notifications", "even motivated learners"],
        paragraphRange: "第 1 段",
        evidenceSentenceIds: ["r-a-s2"],
        trapTags: ["banked_cloze_pos", "polarity_negation"],
        prePrediction:
          "空格修饰复数名词 notifications，先锁定形容词；后文 mentally drained 提示负向，constant 表示「接连不断」的通知。",
        correctKey: "C",
        synonymPairs: [
          {
            passagePhrase: "{{27}} notifications",
            optionPhrase: "constant（接连不断的）",
          },
        ],
        correctReasoning:
          "空格位于复数名词 notifications 前，需形容词；后文 even motivated learners ... mentally drained 说明通知「接连不断」，C constant 最符合。",
        distractors: [],
        clozeGap: {
          requiredPos: "形容词 (adj.)",
          syntaxRole: "前置定语修饰复数名词 notifications",
          contextPolarity: "negative",
          samePosCandidates: [
            {
              key: "B",
              word: "consistent",
              pos: "adj.",
              verdict:
                "consistent 强调「前后一致的」，多形容表现或习惯，不修饰 notifications 的频率。",
            },
            {
              key: "K",
              word: "predictable",
              pos: "adj.",
              verdict:
                "predictable 指「可预测的」，与「被通知淹没」的负向语境不符。",
            },
            {
              key: "J",
              word: "overwhelmed",
              pos: "adj.",
              verdict:
                "overwhelmed 多作表语形容人，不能前置修饰 notifications。",
            },
            {
              key: "C",
              word: "constant",
              pos: "adj.",
              verdict:
                "✔ 正确：constant notifications 表示「接连不断的通知」，与 even ... mentally drained 呼应。",
            },
          ],
        },
      },
      {
        questionId: "q28",
        questionNumber: 28,
        stemZh:
          "第 28 空所在句：行为研究人员指出，单纯依赖意志力很快就会导致（精疲力竭）。",
        locateMethod:
          "leads to 后必须接名词作宾语，先锁名词；「只靠意志力」的结果在语境里只能是负向的，并与下一句 smarter strategy 形成对照。",
        cutFluff: [
          {
            text: "Behavioral researchers",
            reason: "研究来源，考场只需知道「研究说」，重点看 that 从句",
          },
        ],
        wordBeads: [
          {
            text: "Behavioral researchers suggest",
            zh: "行为研究人员指出",
            type: "normal",
          },
          {
            text: "relying solely on willpower",
            zh: "只靠意志力（solely 限定，暗示不够）",
            type: "red_light",
          },
          { text: "quickly leads to", zh: "很快导致", type: "normal" },
          { text: "exhaustion", zh: "精疲力竭", type: "vocab_blank" },
        ],
        sentenceSignalSummary:
          "🔴 负向因果：solely on willpower → exhaustion，意志力单打独斗必翻车",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "relying solely on willpower quickly leads to exhaustion",
            optionText: "exhaustion（精疲力竭）",
            meaningZh: "只靠意志力 → 很快精疲力竭",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["leads to", "relying solely on willpower"],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-a-s3"],
        trapTags: ["banked_cloze_pos", "logic_mismatch"],
        prePrediction:
          "leads to 后需名词作宾语；「只靠意志力」的结果应是负向名词，exhaustion 最贴合。",
        correctKey: "F",
        synonymPairs: [
          {
            passagePhrase: "relying solely on willpower quickly leads to ___",
            optionPhrase: "exhaustion（精疲力竭）",
          },
        ],
        correctReasoning:
          "leads to 后接名词作宾语；句意「只靠意志力很快导致……」，与后文行为设计形成对照，F exhaustion 表示精疲力竭，语义与词性均吻合。",
        distractors: [],
        clozeGap: {
          requiredPos: "名词 (n.)",
          syntaxRole: "leads to 后作宾语，表示结果",
          contextPolarity: "negative",
          samePosCandidates: [
            {
              key: "G",
              word: "friction",
              pos: "n.",
              verdict:
                "friction 是「阻力」，是后文主动增加的手段，不是意志力耗尽的结果。",
            },
            {
              key: "N",
              word: "trigger",
              pos: "n.",
              verdict:
                "trigger 是「触发点」，可数名词，与 leads to 的「结果」语义不符。",
            },
            {
              key: "F",
              word: "exhaustion",
              pos: "n.",
              verdict:
                "✔ 正确：exhaustion 表示「精疲力竭」，正是单纯依赖意志力的负向结果。",
            },
          ],
        },
      },
      {
        questionId: "q29",
        questionNumber: 29,
        stemZh:
          "第 29 空所在句：更聪明的策略是给分心习惯增加一点（阻力）——比如把手机放到另一个房间——同时让学习工具在书桌上随手（可见）。",
        locateMethod:
          "small amounts of 后接不可数名词；破折号里的例子「把手机放另一个房间」就是在给坏习惯使绊子，填 friction（阻力）。",
        cutFluff: [
          {
            text: "—such as leaving a phone in another room—",
            reason: "破折号举例，读懂「给坏习惯添堵」即可，细节跳过",
          },
        ],
        wordBeads: [
          { text: "A smarter strategy", zh: "更聪明的策略", type: "green_light" },
          { text: "is to add", zh: "是给……增加", type: "normal" },
          {
            text: "small amounts of friction",
            zh: "一点点阻力",
            type: "vocab_blank",
          },
          {
            text: "to distracting habits",
            zh: "给定不下心的习惯（负向对象）",
            type: "red_light",
          },
          {
            text: "while making study tools immediately visible on the desk",
            zh: "同时让学习工具在桌上随手可见",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向对策：smarter strategy + while 并列两条行为设计，绿灯一路",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "add small amounts of friction to distracting habits",
            optionText: "friction（阻力）",
            meaningZh: "给分心习惯增加一点阻力",
          },
        ],
        questionType: "选词填空·搭配语境",
        stemKeywords: ["small amounts of", "distracting habits"],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-a-s4"],
        trapTags: ["banked_cloze_pos", "original_word_trap"],
        prePrediction:
          "small amounts of 后接不可数名词；破折号举例「把手机放另一个房间」，说明是给坏习惯增加「阻力」。",
        correctKey: "G",
        synonymPairs: [
          {
            passagePhrase:
              "add small amounts of ___ to distracting habits—such as leaving a phone in another room",
            optionPhrase: "friction（阻力）",
          },
        ],
        correctReasoning:
          "small amounts of 后需不可数名词；such as leaving a phone in another room 是对「增加阻力」的具体说明，G friction 最贴合。",
        distractors: [],
        clozeGap: {
          requiredPos: "不可数名词 (n.)",
          syntaxRole: "small amounts of 后作介词宾语",
          contextPolarity: "neutral",
          samePosCandidates: [
            {
              key: "F",
              word: "exhaustion",
              pos: "n.",
              verdict:
                "exhaustion 是不可数名词，但「增加精疲力竭」与后文「更聪明策略」矛盾。",
            },
            {
              key: "N",
              word: "trigger",
              pos: "n.",
              verdict:
                "trigger 可数，不能用于 small amounts of，且语义指向「触发点」。",
            },
            {
              key: "G",
              word: "friction",
              pos: "n.",
              verdict:
                "✔ 正确：friction 为不可数名词，表示「阻力」，与把手机放远的例子完全对应。",
            },
          ],
        },
      },
      {
        questionId: "q30",
        questionNumber: 30,
        stemZh:
          "第 30 空所在句：更聪明的策略是给分心习惯增加一点阻力，同时让学习工具在书桌上立刻（可见）。",
        locateMethod:
          "make sth. + adj. 宾补结构，空格必须是形容词；与前半句「把手机放远」对照，学习工具要「一眼看见」，选 visible。",
        cutFluff: [
          {
            text: "—such as leaving a phone in another room—",
            reason: "举例插入语，跳过，只看 make 结构",
          },
        ],
        wordBeads: [
          { text: "A smarter strategy", zh: "更聪明的策略", type: "green_light" },
          {
            text: "while making study tools",
            zh: "同时让学习工具",
            type: "normal",
          },
          { text: "immediately visible", zh: "立刻可见", type: "vocab_blank" },
          { text: "on the desk", zh: "在书桌上", type: "normal" },
        ],
        sentenceSignalSummary:
          "🟢 正向对照：给坏习惯加阻力 ↔ 给好工具开绿灯，visible 是正面落点",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "making study tools immediately visible on the desk",
            optionText: "visible（可见的）",
            meaningZh: "让学习工具在桌上立刻可见",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["making study tools immediately ___", "on the desk"],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-a-s4"],
        trapTags: ["banked_cloze_pos", "polarity_negation"],
        prePrediction:
          "make sth. + adj. 结构，空格需形容词；与「把手机放另一个房间」形成对比，学习工具应在桌上「可见」。",
        correctKey: "O",
        synonymPairs: [
          {
            passagePhrase: "making study tools immediately ___ on the desk",
            optionPhrase: "visible（可见的）",
          },
        ],
        correctReasoning:
          "make + 宾语 + 形容词作宾补；与前半句「给分心习惯加阻力」形成对照，学习工具应「一眼可见」，O visible 正确。",
        distractors: [],
        clozeGap: {
          requiredPos: "形容词 (adj.)",
          syntaxRole: "make sth. + adj. 的宾语补足语",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "B",
              word: "consistent",
              pos: "adj.",
              verdict:
                "consistent 形容习惯或表现，不能作 study tools 的宾补表示「可见」。",
            },
            {
              key: "M",
              word: "scattered",
              pos: "adj.",
              verdict: "scattered 与「工具应集中可见」的语境相反。",
            },
            {
              key: "O",
              word: "visible",
              pos: "adj.",
              verdict:
                "✔ 正确：visible 表示「可见的」，与 immediately on the desk 搭配自然。",
            },
          ],
        },
      },
      {
        questionId: "q31",
        questionNumber: 31,
        stemZh:
          "第 31 空所在句：把五分钟的单词复习绑定到（可预期的）日常流程上——比如泡早茶——就能把这段日常变成可靠的心理（触发点）。",
        locateMethod:
          "空格修饰 daily routine，先锁形容词；like pouring morning tea 是每天固定上演的动作，提示「固定、可预期」。",
        cutFluff: [
          {
            text: ", like pouring morning tea,",
            reason: "插入举例，考场扫一眼「每天固定动作」即可",
          },
        ],
        wordBeads: [
          {
            text: "Linking a five-minute vocabulary review",
            zh: "把五分钟单词复习绑定",
            type: "normal",
          },
          {
            text: "to a predictable daily routine",
            zh: "到可预期的日常流程",
            type: "vocab_blank",
          },
          { text: "turns that routine", zh: "把这段日常变成", type: "normal" },
          {
            text: "into a reliable mental trigger",
            zh: "可靠的心理触发点",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向转化：routine → reliable mental trigger，绑定即启动",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "a predictable daily routine, like pouring morning tea",
            optionText: "predictable（可预期的）",
            meaningZh: "像泡早茶一样每天固定、可预期的日常",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["a ___ daily routine", "like pouring morning tea"],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-a-s5"],
        trapTags: ["banked_cloze_pos", "original_word_trap"],
        prePrediction:
          "空格修饰 daily routine，需形容词；like pouring morning tea 说明这个日常「固定可预期」。",
        correctKey: "K",
        synonymPairs: [
          {
            passagePhrase: "a ___ daily routine, like pouring morning tea",
            optionPhrase: "predictable（可预期的）",
          },
        ],
        correctReasoning:
          "空格修饰 daily routine；like pouring morning tea 是每天固定发生的例行动作，强调「可预期」，K predictable 最准确。",
        distractors: [],
        clozeGap: {
          requiredPos: "形容词 (adj.)",
          syntaxRole: "前置定语修饰 daily routine",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "B",
              word: "consistent",
              pos: "adj.",
              verdict:
                "consistent 强调「持续一致」，但这里更强调每天固定可预期的时间点。",
            },
            {
              key: "C",
              word: "constant",
              pos: "adj.",
              verdict:
                "constant 强调「不间断」，与「每天固定一次」的 routine 不完全吻合。",
            },
            {
              key: "K",
              word: "predictable",
              pos: "adj.",
              verdict:
                "✔ 正确：predictable daily routine 表示「可预期的固定日常」，与泡早茶的例子吻合。",
            },
          ],
        },
      },
      {
        questionId: "q32",
        questionNumber: 32,
        stemZh:
          "第 32 空所在句：把五分钟单词复习绑定到固定的日常流程上，就能把这段日常变成可靠的心理（触发点）。",
        locateMethod:
          "a reliable mental + 空格，必须是单数可数名词；turns A into B 的 B 是「启动开关」，即 trigger。",
        cutFluff: [
          {
            text: ", like pouring morning tea,",
            reason: "插入语例子，跳过",
          },
        ],
        wordBeads: [
          {
            text: "Linking a five-minute vocabulary review to a predictable daily routine",
            zh: "把五分钟单词复习绑定到固定日常",
            type: "normal",
          },
          {
            text: "like pouring morning tea",
            zh: "比如倒早茶",
            type: "normal",
          },
          {
            text: "turns that routine into",
            zh: "把这段日常转化为",
            type: "green_light",
          },
          {
            text: "a reliable mental trigger",
            zh: "可靠的心理触发点",
            type: "vocab_blank",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向因果：绑定固定日常 → 获得可靠心理触发点",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "turns that routine into a reliable mental trigger",
            optionText: "trigger（触发点）",
            meaningZh: "把日常转化为可靠的心理触发点",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["a reliable mental ___"],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-a-s5"],
        trapTags: ["banked_cloze_pos", "empty_subject_ref"],
        prePrediction:
          "a + 形容词 + 单数可数名词，空格需名词；把固定日常变成启动学习的「触发点」。",
        correctKey: "N",
        synonymPairs: [
          {
            passagePhrase: "turns that routine into a reliable mental ___",
            optionPhrase: "trigger（触发点）",
          },
        ],
        correctReasoning:
          "a reliable mental + 单数可数名词；句意是把固定日常转化为启动学习的心理「触发点」，N trigger 正确。",
        distractors: [],
        clozeGap: {
          requiredPos: "可数名词单数 (n.)",
          syntaxRole: "into 后作介词宾语，a reliable mental 作前置定语",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "F",
              word: "exhaustion",
              pos: "n.",
              verdict:
                "exhaustion 不可数且为负向，与 reliable mental 的正面语境冲突。",
            },
            {
              key: "G",
              word: "friction",
              pos: "n.",
              verdict:
                "friction 不可数，且「心理阻力」与「可靠触发点」语义相反。",
            },
            {
              key: "N",
              word: "trigger",
              pos: "n.",
              verdict:
                "✔ 正确：trigger 作名词表示「触发点」，与 turns ... into 的转化逻辑吻合。",
            },
          ],
        },
      },
      {
        questionId: "q33",
        questionNumber: 33,
        stemZh:
          "第 33 空所在句：与其追求周末突击式的学习马拉松，每天保持（连贯一致）十五分钟的学习者反而能建立更深的记忆通路。",
        locateMethod:
          "stay 是系动词，空格锁形容词；Rather than 把「周末突击」和「每天十五分钟」摆成对比，空格必须体现「持续、连贯」。",
        cutFluff: [
          {
            text: "dramatic weekend study marathons",
            reason: "夸张比喻，抓「周末突击」即可",
          },
        ],
        wordBeads: [
          {
            text: "Rather than chasing dramatic weekend study marathons",
            zh: "与其搞周末突击马拉松",
            type: "red_light",
          },
          {
            text: "learners who stay consistent",
            zh: "保持连贯的学习者",
            type: "vocab_blank",
          },
          {
            text: "for fifteen minutes each day",
            zh: "每天十五分钟",
            type: "normal",
          },
          {
            text: "build deeper memory pathways",
            zh: "建立更深的记忆通路",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "➡️ 逻辑箭头：Rather than 周末突击 → 每天十五分钟 = deeper memory pathways",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "learners who stay consistent for fifteen minutes each day",
            optionText: "consistent（连贯一致的）",
            meaningZh: "每天稳定坚持十五分钟",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["learners who stay ___", "for fifteen minutes each day"],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-a-s6"],
        trapTags: ["banked_cloze_pos", "polarity_negation"],
        prePrediction:
          "stay 后接形容词；与 Rather than 周末突击形成对比，强调每天十五分钟「持续连贯」。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase: "learners who stay ___ for fifteen minutes each day",
            optionPhrase: "consistent（持续连贯的）",
          },
        ],
        correctReasoning:
          "stay 是系动词，后接形容词；Rather than 对比周末突击，强调每天坚持十五分钟的「连贯性」，B consistent 正确。",
        distractors: [],
        clozeGap: {
          requiredPos: "形容词 (adj.)",
          syntaxRole: "系动词 stay 后作表语",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "K",
              word: "predictable",
              pos: "adj.",
              verdict:
                "predictable 形容 routine 可以，但形容 learners「可预测」不符合语境。",
            },
            {
              key: "C",
              word: "constant",
              pos: "adj.",
              verdict:
                "constant 强调频率不间断，与「每天十五分钟」的节奏相比，consistent 更强调坚持的连贯一致。",
            },
            {
              key: "B",
              word: "consistent",
              pos: "adj.",
              verdict:
                "✔ 正确：stay consistent 表示「保持连贯一致」，与 Rather than 周末突击形成对照。",
            },
          ],
        },
      },
      {
        questionId: "q34",
        questionNumber: 34,
        stemZh:
          "第 34 空所在句：经过数周，这些温和的小步骤会（逐渐地）重建信心，并帮助学生在漫长的考试中保持沉着的专注。",
        locateMethod:
          "空格在动词 rebuild 前，锁副词；Over several weeks 明确是「慢慢积累」的时间跨度，选 gradually。",
        cutFluff: [
          {
            text: "during long exam sessions",
            reason: "时间状语，抓「考试中」即可",
          },
        ],
        wordBeads: [
          { text: "Over several weeks", zh: "经过数周", type: "normal" },
          { text: "these modest steps", zh: "这些温和的小步骤", type: "normal" },
          {
            text: "gradually rebuild confidence",
            zh: "逐渐重建信心",
            type: "vocab_blank",
          },
          {
            text: "and help students maintain calm concentration",
            zh: "并帮助学生维持沉着专注",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向渐进：Over several weeks → gradually rebuild confidence，慢就是快",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "Over several weeks ... gradually rebuild confidence",
            optionText: "gradually（逐渐地）",
            meaningZh: "数周时间里一点点重建信心",
          },
        ],
        questionType: "选词填空·词性语境",
        stemKeywords: ["Over several weeks", "___ rebuild confidence"],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-a-s7"],
        trapTags: ["banked_cloze_pos", "logic_mismatch"],
        prePrediction:
          "空格修饰动词 rebuild，需副词；Over several weeks 提示过程是「逐渐地」。",
        correctKey: "H",
        synonymPairs: [
          {
            passagePhrase:
              "Over several weeks, these modest steps ___ rebuild confidence",
            optionPhrase: "gradually（逐渐地）",
          },
        ],
        correctReasoning:
          "空格位于动词 rebuild 前，需副词；Over several weeks 明确时间跨度，说明信心是「逐渐」重建的，H gradually 正确。",
        distractors: [],
        clozeGap: {
          requiredPos: "副词 (adv.)",
          syntaxRole: "修饰动词 rebuild，作方式状语",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "A",
              word: "briefly",
              pos: "adv.",
              verdict:
                "briefly 表示「短暂地」，与 Over several weeks 的长期过程矛盾。",
            },
            {
              key: "E",
              word: "deliberately",
              pos: "adv.",
              verdict:
                "deliberately 强调「刻意地」，原文强调的是时间推移带来的渐进变化。",
            },
            {
              key: "H",
              word: "gradually",
              pos: "adv.",
              verdict:
                "✔ 正确：gradually 表示「逐渐地」，与 Over several weeks 精准呼应。",
            },
          ],
        },
      },
      {
        questionId: "q35",
        questionNumber: 35,
        stemZh:
          "第 35 空所在句：……并帮助学生在漫长的考试中（维持）沉着的专注力。",
        locateMethod:
          "help sb. do sth. 结构，空格必须是动词原形；maintain calm concentration 是自然搭配，表示「维持沉着专注」。",
        cutFluff: [
          {
            text: "during long exam sessions",
            reason: "时间状语，知道「考试时」即可",
          },
        ],
        wordBeads: [
          { text: "help students", zh: "帮助学生", type: "green_light" },
          { text: "maintain", zh: "维持", type: "vocab_blank" },
          { text: "calm concentration", zh: "沉着的专注力", type: "normal" },
          {
            text: "during long exam sessions",
            zh: "在漫长考试中",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向结果：help students maintain calm concentration，小步骤的长期回报",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "help students maintain calm concentration",
            optionText: "maintain（维持）",
            meaningZh: "帮助学生维持沉着的专注力",
          },
        ],
        questionType: "选词填空·搭配语境",
        stemKeywords: ["help students ___ calm concentration"],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-a-s7"],
        trapTags: ["banked_cloze_pos", "original_word_trap"],
        prePrediction:
          "help sb. do sth. 需动词原形；与 concentration 搭配表示「维持」沉着专注。",
        correctKey: "I",
        synonymPairs: [
          {
            passagePhrase: "help students ___ calm concentration",
            optionPhrase: "maintain（维持）",
          },
        ],
        correctReasoning:
          "help sb. do sth. 后接动词原形；maintain calm concentration 是自然搭配，表示「维持沉着的专注力」，I 正确。",
        distractors: [],
        clozeGap: {
          requiredPos: "动词原形 (v.)",
          syntaxRole: "help sb. do sth. 的宾语补足语",
          contextPolarity: "positive",
          samePosCandidates: [
            {
              key: "D",
              word: "convert",
              pos: "v.",
              verdict: "convert 表示「转化」，与 concentration 搭配不自然。",
            },
            {
              key: "L",
              word: "restore",
              pos: "v.",
              verdict:
                "restore 表示「恢复」，但原文是长期维持专注，而非恢复到某个状态。",
            },
            {
              key: "I",
              word: "maintain",
              pos: "v.",
              verdict:
                "✔ 正确：maintain calm concentration 表示「维持沉着的专注力」，搭配与语义均吻合。",
            },
          ],
        },
      },
    ],
  },

  "r-sec-b": {
    paperId: "sample-cet4",
    unitId: "r-sec-b",
    unitType: "long_reading",
    passageMap: [
      {
        paragraphId: "r-b-pA",
        paragraphLabel: "A",
        mainIdea:
          "以近二十年「五天四国」的特价机票旅行开篇，指出安检、排队与打卡清单让游客回家时比出发更累。",
        toneShift: "引出旧模式",
        polarity: "negative",
      },
      {
        paragraphId: "r-b-pB",
        paragraphLabel: "B",
        mainIdea:
          "年轻职场人转向慢旅行：选一个区域落脚，乘地方火车或骑行探索周边；多日区域通票销量连续三个夏季超过短途机票套餐。",
        toneShift: "出现新趋势",
        polarity: "positive",
      },
      {
        paragraphId: "r-b-pC",
        paragraphLabel: "C",
        mainIdea:
          "慢旅行的经济收益：家庭旅馆与社区面包店直接受益，消费更均匀地流向乡村，并缓解热门历史广场的拥挤。",
        toneShift: "经济佐证",
        polarity: "positive",
      },
      {
        paragraphId: "r-b-pD",
        paragraphLabel: "D",
        mainIdea:
          "环境动因：用电力城际列车替代一次 500 公里短途飞行，可把乘客碳足迹减少约八成。",
        toneShift: "环境佐证",
        polarity: "positive",
      },
      {
        paragraphId: "r-b-pE",
        paragraphLabel: "E",
        mainIdea:
          "让步转折：慢旅行并非对所有劳动者平等可及；年假有限的员工认为白天坐观光火车换乘是负担不起的奢侈。",
        toneShift: "转折指出局限",
        polarity: "negative",
      },
      {
        paragraphId: "r-b-pF",
        paragraphLabel: "F",
        mainIdea:
          "对策：雇主与旅游平台推广夕发朝至卧铺列车，把在途时间变成休息时间，弥合可及性差距。",
        toneShift: "提出对策",
        polarity: "positive",
      },
    ],
    questionZones: [
      {
        questionRange: "第 36 题",
        paragraphHint: "C 段",
        focus:
          "「停留更久—小商户受益—缓解地标拥挤」两条信息需在同一段合并核对，注意 family-run / neighborhood 的同义改写。",
      },
      {
        questionRange: "第 37 题",
        paragraphHint: "E 段",
        focus:
          "only get five vacation days 与 very few annual vacation days、spending an entire day 与 too time-consuming 的同义改写。",
      },
      {
        questionRange: "第 38 题",
        paragraphHint: "D 段",
        focus:
          "electric train / short-haul flight / eighty percent 的数字与主体核对，注意「替代一次航班」的比较对象。",
      },
      {
        questionRange: "第 39 题",
        paragraphHint: "F 段",
        focus:
          "overnight sleeper / rest time / without losing a workday 的跨句同义合并。",
      },
      {
        questionRange: "第 40 题",
        paragraphHint: "B 段",
        focus:
          "multi-day regional passes / outsold / three consecutive summers 的原词与数字核对。",
      },
    ],
    corePitfalls: [
      "长篇匹配不是逐词对应：题干往往把原文两句合并改写，必须跨句核对，不能只凭一个原词锁段。",
      "警惕「原词所在段」陷阱：flight / train / vacation 等词在多段出现，需核对完整信息与主体。",
      "E 段是全文唯一让步段，Still + not 提示局限；F 段用 that gap 回指 E 段，阅读时不要割裂两段。",
      "数字题先记「数字 + 对象」：500-kilometer、eighty percent、five vacation days、three consecutive summers 各有归属。",
    ],
    sentenceTranslations: {
      "r-b-pA-s1":
        "近二十年来，周末特价机票促使游客把四个欧洲首都塞进短短五天的行程里。",
      "r-b-pA-s2":
        "然而，机场安检长队、匆忙的博物馆排队和没完没了的打卡清单，让许多度假者回家时比出发前更疲惫。",
      "r-b-pB-s1":
        "作为回应，越来越多年轻职场人开始拥抱慢旅行——选定一个区域落脚点，乘地方火车或骑行探索周边城镇。",
      "r-b-pB-s2":
        "多国铁路运营商报告称，灵活的多日区域通票已连续三个夏季在销量上超过短途假日机票套餐。",
      "r-b-pC-s1":
        "当游客停留一周而不是匆匆路过一下午时，家庭经营的小旅馆和社区面包店将直接受益。",
      "r-b-pC-s2":
        "旅游经济学家指出，更长的停留时间能让消费更均匀地分布在乡村地区，并缓解著名历史广场的人流压力。",
      "r-b-pD-s1": "环境考量也是人们告别快节奏多城打卡的重要推手。",
      "r-b-pD-s2":
        "根据交通部估算，用电力城际列车替代一次 500 公里的短途飞行，可将乘客的碳足迹减少约百分之八十。",
      "r-b-pE-s1": "不过，慢旅行并非对每位劳动者都同等触手可及。",
      "r-b-pE-s2":
        "带薪休假有限的员工常常表示，当一年只有五天年假时，花一整天坐观光火车换乘是他们负担不起的奢侈。",
      "r-b-pF-s1":
        "为弥合这一差距，一些雇主和旅游平台开始推广夕发朝至的卧铺列车，把在途时间转化为休息时间。",
      "r-b-pF-s2":
        "乘客晚饭后登车，在紧凑的独立包厢里安睡，醒来即可探索新城市，而无需牺牲工作日。",
    },
    sentenceAnatomy: [
      {
        sentenceId: "r-b-pA-s1",
        subject: "weekend airfare deals",
        predicate: "encouraged",
        object:
          "travelers to pack four European capitals into a single five-day itinerary",
        modifiers: ["For nearly two decades"],
        turnWords: [],
        polarity: "neutral",
        polarityNote:
          "客观回顾特价机票时代的旅行方式，为下句转折提供背景。",
        referents: [],
        backboneZh: "近二十年，周末特价机票促使游客五天塞进四个欧洲首都。",
      },
      {
        sentenceId: "r-b-pA-s2",
        subject:
          "airport security lines, rushed museum queues, and endless photo checklists",
        predicate: "left",
        object:
          "many holidaymakers returning home more tired than when they departed",
        modifiers: ["more tired than when they departed"],
        turnWords: ["Yet"],
        polarity: "contrast",
        polarityNote:
          "Yet 转折：快节奏旅行带来的不是满足，而是「回家比出发更累」的负面结果。",
        referents: [],
        backboneZh: "然而安检、排队与打卡清单让许多游客回家时比出发更疲惫。",
      },
      {
        sentenceId: "r-b-pB-s1",
        subject: "a growing number of younger professionals",
        predicate: "are embracing",
        object: "slow travel",
        modifiers: [
          "In response",
          "choosing one regional base and exploring surrounding towns by local train or bicycle",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "In response 承接上段问题，embracing slow travel 是主动的正面转向。",
        referents: [],
        backboneZh: "作为回应，越来越多年轻职场人开始拥抱慢旅行。",
      },
      {
        sentenceId: "r-b-pB-s2",
        subject: "Rail operators",
        predicate: "report",
        object:
          "that flexible multi-day regional passes have outsold short-haul holiday flight bundles for three consecutive summers",
        modifiers: ["across several countries", "for three consecutive summers"],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "outsold ... for three consecutive summers 用销量数据正面佐证慢旅行趋势。",
        referents: [],
        backboneZh: "多国铁路运营商报告：多日区域通票连续三个夏季销量超过短途机票套餐。",
      },
      {
        sentenceId: "r-b-pC-s1",
        subject:
          "Small family-run guesthouses and neighborhood bakeries",
        predicate: "benefit",
        object: "directly",
        modifiers: [
          "when visitors linger for a week instead of passing through for an afternoon",
        ],
        turnWords: ["instead of"],
        polarity: "positive",
        polarityNote:
          "benefit directly 为正向结果；instead of 对比「停留一周」与「路过一下午」。",
        referents: [],
        backboneZh: "游客停留一周而非路过一下午时，家庭旅馆与社区面包店直接受益。",
      },
      {
        sentenceId: "r-b-pC-s2",
        subject: "Tourism economists",
        predicate: "note",
        object:
          "that longer stays distribute spending more evenly across rural districts and ease crowd pressure on famous historic squares",
        modifiers: [
          "more evenly",
          "across rural districts",
          "on famous historic squares",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "distribute ... evenly 与 ease crowd pressure 都是正向经济与客流效果。",
        referents: [],
        backboneZh: "旅游经济学家指出：更长的停留让消费更均匀地流向乡村，并缓解历史广场拥挤。",
      },
      {
        sentenceId: "r-b-pD-s1",
        subject: "Environmental concerns",
        predicate: "weigh",
        object: "",
        modifiers: ["heavily", "in the shift away from rapid city-hopping"],
        turnWords: ["away from"],
        polarity: "neutral",
        polarityNote:
          "说明环境考量是转向慢旅行的动因之一，本身为中性陈述。",
        referents: [],
        backboneZh: "环境考量也是人们告别快节奏多城打卡的重要推手。",
      },
      {
        sentenceId: "r-b-pD-s2",
        subject: "replacing a single 500-kilometer short-haul flight",
        predicate: "cuts",
        object: "a passenger's carbon footprint",
        modifiers: [
          "According to transport ministry estimates",
          "with an electric intercity train",
          "by roughly eighty percent",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "cuts ... by roughly eighty percent 用具体估算正面说明减排效果。",
        referents: [],
        backboneZh: "据交通部估算，电力城际列车替代 500 公里短途飞行可减排约八成。",
      },
      {
        sentenceId: "r-b-pE-s1",
        subject: "slow travel",
        predicate: "is",
        object: "not equally accessible to every worker",
        modifiers: ["equally", "to every worker"],
        turnWords: ["Still", "not"],
        polarity: "negative",
        polarityNote:
          "Still + not 双重提示：慢旅行存在可及性门槛，是本篇的让步转折。",
        referents: [],
        backboneZh: "不过，慢旅行并非对每位劳动者都同等可及。",
      },
      {
        sentenceId: "r-b-pE-s2",
        subject: "Employees with limited paid leave",
        predicate: "argue",
        object:
          "that spending an entire day on scenic rail connections is a luxury they cannot afford when they only get five vacation days a year",
        modifiers: [
          "with limited paid leave",
          "often",
          "when they only get five vacation days a year",
        ],
        turnWords: ["cannot"],
        polarity: "negative",
        polarityNote:
          "cannot afford 明确否定：对年假有限的员工而言，白天坐火车是奢侈。",
        referents: [
          {
            pronoun: "they",
            refersTo:
              "指代句首的 Employees with limited paid leave（带薪假有限的员工）",
          },
        ],
        backboneZh: "带薪假有限的员工认为：一年只有五天假时，花一整天坐火车太奢侈。",
      },
      {
        sentenceId: "r-b-pF-s1",
        subject: "some employers and travel platforms",
        predicate: "have begun promoting",
        object: "overnight sleeper trains",
        modifiers: [
          "To bridge that gap",
          "that turn travel hours into rest time",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "To bridge that gap 引出针对上段局限的正面对策。",
        referents: [
          {
            pronoun: "that gap",
            refersTo:
              "回指 E 段所述的可及性差距：慢旅行对年假有限的员工并不平等可及",
            targetSentenceId: "r-b-pE-s2",
          },
        ],
        backboneZh: "为弥合差距，一些雇主与旅游平台开始推广夕发朝至的卧铺列车。",
      },
      {
        sentenceId: "r-b-pF-s2",
        subject: "Passengers",
        predicate: "board",
        object: "",
        modifiers: [
          "after dinner",
          "in compact private cabins",
          "ready to explore a new city",
          "without losing a workday",
        ],
        turnWords: ["without"],
        polarity: "positive",
        polarityNote:
          "without losing a workday 是正向结果：卧铺列车把在途时间变成休息，不占用工作日。",
        referents: [],
        backboneZh: "乘客晚饭后登车、在包厢安睡，醒来即可探索新城市且不损失工作日。",
      },
    ],
    questions: [
      {
        questionId: "q36",
        questionNumber: 36,
        stemZh:
          "在同一个地区停留更久，能把旅游收入分散给当地小商户，并缓解主要地标的人流拥堵。",
        locateMethod:
          "题干三块信息「停留更久 / 小商户受益 / 地标不挤」一起扫 C 段：第一句 family-run guesthouses 对应小商户，第二句 distribute spending 与 ease crowd pressure 对应收入分散和地标减压，两条都核对上才敢锁 C 段。",
        cutFluff: [
          {
            text: "more evenly",
            reason: "程度副词，考场抓「分布更均匀」即可",
          },
          {
            text: "on famous historic squares",
            reason: "地点状语，抓「著名地标」即可",
          },
        ],
        wordBeads: [
          {
            text: "Small family-run guesthouses and neighborhood bakeries",
            zh: "家庭小旅馆与社区面包店",
            type: "green_light",
          },
          { text: "benefit directly", zh: "直接受益", type: "green_light" },
          {
            text: "when visitors linger for a week",
            zh: "当游客停留一周",
            type: "normal",
          },
          {
            text: "instead of passing through for an afternoon",
            zh: "而不是路过一下午",
            type: "red_light",
          },
          {
            text: "longer stays distribute spending more evenly",
            zh: "更长停留让消费分布更均匀",
            type: "green_light",
          },
          {
            text: "and ease crowd pressure",
            zh: "并缓解人流压力",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向双收益：linger for a week → 小商户受益 + 地标减压",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "visitors linger for a week",
            optionText: "Staying longer in one area",
            meaningZh: "游客在同一个地方待得更久",
          },
          {
            original:
              "Small family-run guesthouses and neighborhood bakeries benefit directly",
            optionText: "spreads tourist revenue to small local businesses",
            meaningZh: "家庭旅馆与社区面包店直接受益 → 收入流向小商户",
          },
          {
            original: "distribute spending more evenly across rural districts",
            optionText: "spreads tourist revenue",
            meaningZh: "消费更均匀地流向乡村 → 旅游收入分散",
          },
          {
            original: "ease crowd pressure on famous historic squares",
            optionText: "reduces congestion at major landmarks",
            meaningZh: "缓解历史广场人流压力 → 地标不再拥挤",
          },
        ],
        questionType: "段落信息匹配",
        stemKeywords: [
          "Staying longer",
          "spreads tourist revenue",
          "small local businesses",
          "reduces congestion",
          "major landmarks",
        ],
        paragraphRange: "C 段",
        evidenceSentenceIds: ["r-b-pC-s1", "r-b-pC-s2"],
        trapTags: ["long_matching_paraphrase", "original_word_trap"],
        prePrediction:
          "题干同时出现「小商户受益」与「缓解地标拥挤」两条信息，预判答案段必须同时覆盖经济收益与客流压力，优先扫 C 段。",
        correctKey: "C",
        synonymPairs: [
          {
            passagePhrase:
              "Small family-run guesthouses and neighborhood bakeries benefit directly",
            optionPhrase: "small local businesses",
          },
          {
            passagePhrase:
              "distribute spending more evenly across rural districts",
            optionPhrase: "spreads tourist revenue",
          },
          {
            passagePhrase: "ease crowd pressure on famous historic squares",
            optionPhrase: "reduces congestion at major landmarks",
          },
          {
            passagePhrase: "visitors linger for a week",
            optionPhrase: "Staying longer in one area",
          },
        ],
        correctReasoning:
          "C 段第一句说明家庭旅馆与社区面包店直接受益，第二句说明更长停留让消费更均匀地流向乡村并缓解历史广场人流压力，两条信息与题干完全对应。",
        distractors: [],
      },
      {
        questionId: "q37",
        questionNumber: 37,
        stemZh:
          "对许多家庭来说，坐白天的火车是一种奢侈，因为他们一年只有五天假期。",
        locateMethod:
          "题干关键词 five vacation days 和 daytime train 直接扫 E 段：第一句点出 many families find daytime rail travel，第二句 when they only get five vacation days a year 把「假期太少」这条原因坐实，两句一合就是答案。",
        cutFluff: [
          {
            text: "for many families",
            reason: "范围状语，不影响「是奢侈」的判断",
          },
          {
            text: "a year",
            reason: "时间状语，抓「一年只有五天」即可",
          },
        ],
        wordBeads: [
          {
            text: "many families find daytime rail travel",
            zh: "许多家庭觉得白天坐火车",
            type: "normal",
          },
          {
            text: "is a luxury they cannot afford",
            zh: "是他们负担不起的奢侈",
            type: "red_light",
          },
          {
            text: "when they only get five vacation days a year",
            zh: "因为他们一年只有五天假期",
            type: "red_light",
          },
          {
            text: "and cannot afford to spend one of them",
            zh: "舍不得把其中一天花在",
            type: "red_light",
          },
          {
            text: "sitting on a train in daylight",
            zh: "白天坐在火车上",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🔴 负向门槛：only five vacation days + cannot afford → 白天火车是奢侈",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "daytime rail travel is a luxury they cannot afford",
            optionText: "Traveling by train during the day is a luxury",
            meaningZh: "白天坐火车是他们负担不起的奢侈",
          },
          {
            original: "when they only get five vacation days a year",
            optionText: "most families have very few vacation days",
            meaningZh: "一年只有五天假期 → 假期极少",
          },
          {
            original: "cannot afford to spend one of them sitting on a train in daylight",
            optionText: "because most families have very few vacation days",
            meaningZh: "舍不得拿一天白天坐火车 → 因为假期太少",
          },
        ],
        questionType: "段落信息匹配",
        stemKeywords: [
          "very few annual vacation days",
          "daytime train journeys",
          "too time-consuming",
        ],
        paragraphRange: "E 段",
        evidenceSentenceIds: ["r-b-pE-s2"],
        trapTags: ["long_matching_paraphrase", "polarity_negation"],
        prePrediction:
          "题干核心是「年假少 + 白天火车太耗时」，预判定位 E 段的 only get five vacation days 与 spending an entire day，注意 cannot afford 的负向态度。",
        correctKey: "E",
        synonymPairs: [
          {
            passagePhrase: "only get five vacation days a year",
            optionPhrase: "very few annual vacation days",
          },
          {
            passagePhrase:
              "spending an entire day on scenic rail connections",
            optionPhrase: "daytime train journeys too time-consuming",
          },
          {
            passagePhrase: "a luxury they cannot afford",
            optionPhrase: "may find ... too time-consuming",
          },
        ],
        correctReasoning:
          "E 段第二句明确说带薪假有限的员工认为，一年只有五天假时花一整天坐观光火车换乘是负担不起的奢侈，与题干「年假少、白天火车耗时」完全同义。",
        distractors: [],
      },
      {
        questionId: "q38",
        questionNumber: 38,
        stemZh:
          "用电力火车替代短途航班，能把这段旅程的碳足迹削减大约百分之八十。",
        locateMethod:
          "题干关键词 electric train、short-haul flight、carbon footprint 三个一起扫 D 段，正好命中 replacing a short-haul flight with an electric train cuts the carbon footprint，再核对 by roughly eighty percent 数字，锁 D 段。",
        cutFluff: [
          {
            text: "on this route",
            reason: "路线状语，抓「这条线路上」即可",
          },
          {
            text: "of the journey",
            reason: "范围限定，抓「这段旅程」即可",
          },
        ],
        wordBeads: [
          {
            text: "replacing a short-haul flight",
            zh: "用短途航班替换掉（被替换的是飞机）",
            type: "normal",
          },
          {
            text: "with an electric train",
            zh: "换成电力火车",
            type: "green_light",
          },
          {
            text: "cuts the carbon footprint",
            zh: "削减碳足迹",
            type: "green_light",
          },
          {
            text: "by roughly eighty percent",
            zh: "大约百分之八十",
            type: "yellow_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向减排：electric train 替代 short-haul flight → 碳足迹降约 80%",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "replacing a short-haul flight with an electric train",
            optionText: "Switching from a short flight to an electric train",
            meaningZh: "把短途飞机换成电力火车",
          },
          {
            original: "cuts the carbon footprint of the journey",
            optionText: "reduces the trip's carbon footprint",
            meaningZh: "削减旅程碳足迹 → 降低碳排放",
          },
          {
            original: "by roughly eighty percent",
            optionText: "by about 80 percent",
            meaningZh: "大约百分之八十",
          },
        ],
        questionType: "段落信息匹配",
        stemKeywords: [
          "electric train",
          "short domestic flight",
          "lowers carbon emissions",
        ],
        paragraphRange: "D 段",
        evidenceSentenceIds: ["r-b-pD-s2"],
        trapTags: ["long_matching_paraphrase", "original_word_trap"],
        prePrediction:
          "题干有 electric train / short domestic flight / lowers carbon emissions 三要素，预判 D 段的 500-kilometer short-haul flight 与 cuts carbon footprint by roughly eighty percent。",
        correctKey: "D",
        synonymPairs: [
          {
            passagePhrase:
              "replacing a single 500-kilometer short-haul flight with an electric intercity train",
            optionPhrase:
              "Choosing an electric train over a short domestic flight",
          },
          {
            passagePhrase: "cuts a passenger's carbon footprint by roughly eighty percent",
            optionPhrase: "dramatically lowers carbon emissions per traveler",
          },
        ],
        correctReasoning:
          "D 段第二句给出交通部估算：用电力城际列车替代一次 500 公里短途飞行，可把乘客碳足迹减少约八成，正是题干「电力火车替代短途航班、显著减排」的原文依据。",
        distractors: [],
      },
      {
        questionId: "q39",
        questionNumber: 39,
        stemZh:
          "卧铺列车让乘客既能去远方旅行，又不用损失一个工作日。",
        locateMethod:
          "题干关键词 sleeper train、lose a workday 扫 F 段，命中 without losing a workday；注意 without 是红灯词，必须反向读成「不丢工作日」，直接锁 F 段。",
        cutFluff: [
          {
            text: "for passengers",
            reason: "对象状语，抓「对乘客来说」即可",
          },
          {
            text: "at the destination",
            reason: "地点状语，抓「目的地」即可",
          },
        ],
        wordBeads: [
          {
            text: "The sleeper train allows passengers",
            zh: "卧铺列车让乘客",
            type: "green_light",
          },
          {
            text: "to travel long distances",
            zh: "长途旅行",
            type: "normal",
          },
          {
            text: "without losing a workday",
            zh: "不损失一个工作日（without = 不用丢）",
            type: "red_light",
          },
          {
            text: "and arrive rested",
            zh: "到达时精神饱满",
            type: "green_light",
          },
          {
            text: "at the destination",
            zh: "在目的地",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向方案（含否定词）：without losing a workday = 不丢工作日，红灯词要反向读",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "The sleeper train allows passengers to travel long distances",
            optionText: "The sleeper train lets people travel far",
            meaningZh: "卧铺列车让乘客长途旅行",
          },
          {
            original: "without losing a workday",
            optionText: "without taking time off work",
            meaningZh: "不丢工作日 → 不用请假",
          },
          {
            original: "arrive rested at the destination",
            optionText: "arrive refreshed",
            meaningZh: "到达时精神饱满",
          },
        ],
        questionType: "段落信息匹配",
        stemKeywords: [
          "Night sleeper trains",
          "cover long distances while resting",
          "do not waste leave days",
        ],
        paragraphRange: "F 段",
        evidenceSentenceIds: ["r-b-pF-s1", "r-b-pF-s2"],
        trapTags: ["long_matching_paraphrase"],
        prePrediction:
          "题干关键词 night sleeper / resting / not waste leave days 指向 F 段的 overnight sleeper trains 与 without losing a workday，需跨两句合并。",
        correctKey: "F",
        synonymPairs: [
          {
            passagePhrase: "overnight sleeper trains",
            optionPhrase: "Night sleeper trains",
          },
          {
            passagePhrase: "turn travel hours into rest time",
            optionPhrase: "cover long distances while resting",
          },
          {
            passagePhrase: "without losing a workday",
            optionPhrase: "do not waste leave days",
          },
        ],
        correctReasoning:
          "F 段第一句说卧铺列车把在途时间转化为休息时间，第二句说乘客醒来即可探索新城市而无需牺牲工作日，两句合并正好对应题干。",
        distractors: [],
      },
      {
        questionId: "q40",
        questionNumber: 40,
        stemZh:
          "卧铺列车越来越受欢迎，连续三个夏天它的票卖得比短途航班套餐还好。",
        locateMethod:
          "题干关键词 sleeper train、out sold、three summers 扫 B 段，命中 passes outsold flight bundles for three summers running，数字和「连续三年」都吻合，锁 B 段。",
        cutFluff: [
          {
            text: "for three summers running",
            reason: "时间状语，抓「连续三个夏天」即可",
          },
          {
            text: "on this route",
            reason: "路线状语，不影响「卖得更好」的判断",
          },
        ],
        wordBeads: [
          {
            text: "Sleeper-train passes",
            zh: "卧铺列车通票",
            type: "green_light",
          },
          {
            text: "have outsold flight bundles",
            zh: "销量超过机票套餐",
            type: "green_light",
          },
          {
            text: "for three summers running",
            zh: "连续三个夏天",
            type: "normal",
          },
          {
            text: "on this route",
            zh: "在这条线路上",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向趋势：passes outsold flight bundles 连续三个夏季，数据说话",
        optionsAnalysis: [],
        paraphrasePairs: [
          {
            original: "Sleeper-train passes have outsold flight bundles",
            optionText: "The sleeper train has become increasingly popular",
            meaningZh: "卧铺通票销量超过机票套餐 → 越来越受欢迎",
          },
          {
            original: "for three summers running",
            optionText: "over the past three summers",
            meaningZh: "连续三个夏天 → 过去三个夏季",
          },
        ],
        questionType: "段落信息匹配",
        stemKeywords: [
          "Multi-day regional rail passes",
          "more popular than short-haul flight packages",
          "three summers in a row",
        ],
        paragraphRange: "B 段",
        evidenceSentenceIds: ["r-b-pB-s2"],
        trapTags: ["long_matching_paraphrase", "original_word_trap"],
        prePrediction:
          "题干含 multi-day regional passes / outsold / three consecutive summers，数字与对象都很独特，直接定位 B 段第二句。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase: "flexible multi-day regional passes",
            optionPhrase: "Multi-day regional rail passes",
          },
          {
            passagePhrase:
              "have outsold short-haul holiday flight bundles",
            optionPhrase: "more popular than short-haul flight packages",
          },
          {
            passagePhrase: "for three consecutive summers",
            optionPhrase: "for three summers in a row",
          },
        ],
        correctReasoning:
          "B 段第二句明确说多国铁路运营商报告，多日区域通票已连续三个夏季在销量上超过短途假日机票套餐，与题干逐项对应。",
        distractors: [],
      },
    ],
  },

  "r-sec-c-1": {
    paperId: "sample-cet4",
    unitId: "r-sec-c-1",
    unitType: "careful_reading",
    passageMap: [
      {
        paragraphId: "r-c1-p1",
        paragraphLabel: "第 1 段",
        mainIdea:
          "现象：人们一遇电梯里的十秒空白就本能掏手机，把无聊当成必须立刻修复的小故障。",
        toneShift: "引出日常现象",
        polarity: "negative",
      },
      {
        paragraphId: "r-c1-p2",
        paragraphLabel: "第 2 段",
        mainIdea:
          "转折：认知心理学家指出，消灭所有未安排的空隙有隐性代价；大脑会切换到与白日梦、联结遥远记忆相关的默认模式网络。",
        toneShift: "转折提出观点",
        polarity: "contrast",
      },
      {
        paragraphId: "r-c1-p3",
        paragraphLabel: "第 3 段",
        mainIdea:
          "实验佐证：先抄十五分钟电话簿的受试者随后想出更多原创用途；单调低耗能任务让思绪富有成效地漫游，又不完全关闭警觉。",
        toneShift: "实验佐证",
        polarity: "positive",
      },
      {
        paragraphId: "r-c1-p4",
        paragraphLabel: "第 4 段",
        mainIdea:
          "边界澄清：长期无聊有害，短暂安静放空才是心理重启键，不能把实验结论无限外推。",
        toneShift: "划定边界",
        polarity: "contrast",
      },
      {
        paragraphId: "r-c1-p5",
        paragraphLabel: "第 5 段",
        mainIdea:
          "应用：设计师与教育者在头脑风暴前安排短暂无手机散步；十分钟自由漫游就是触手可及的最简单创意工具。",
        toneShift: "对策展望",
        polarity: "positive",
      },
    ],
    questionZones: [
      {
        questionRange: "第 46 题",
        paragraphHint: "第 1 段",
        focus:
          "instinctively reach for a smartphone 与 minor technical failure that must be fixed immediately 的同义改写。",
      },
      {
        questionRange: "第 47 题",
        paragraphHint: "第 2 段",
        focus:
          "it 指代 the brain；default mode network 与 linking distant memories 是答案核心。",
      },
      {
        questionRange: "第 48 题",
        paragraphHint: "第 3 段",
        focus:
          "实验组与对照组的比较方向：more original uses ... than a control group，注意不是对照组更好。",
      },
      {
        questionRange: "第 49 题",
        paragraphHint: "第 4 段",
        focus:
          "whereas 前后的正负对比：chronic boredom 与 anxiety 相关，brief idleness 是 mental reset button。",
      },
      {
        questionRange: "第 50 题",
        paragraphHint: "第 5 段",
        focus:
          "short phone-free walks before brainstorming sessions 的原词对应。",
      },
    ],
    corePitfalls: [
      "第 2 段 however 才是作者观点所在，第 1 段的「掏手机」只是被批判的现象。",
      "第 2 段 it 指代 the brain，不是最近的 external alerts；指代错位会直接导致第 47 题失分。",
      "第 4 段 That 回指第 3 段实验结论，does not mean 是让步澄清，不能理解成作者否定实验。",
      "第 48 题注意比较方向：实验组比对照组产生更多原创用途，不要被「浏览有趣网站」的原词带偏。",
    ],
    sentenceTranslations: {
      "r-c1-p1-s1":
        "每当乘电梯超过十秒，我们大多数人都会本能地掏出手机填补这份沉默。",
      "r-c1-p1-s2": "现代娱乐信息流让无聊显得像一个必须立刻修复的小故障。",
      "r-c1-p2-s1":
        "然而，认知心理学家认为，消灭每一段未被安排的空隙都会带来隐性代价。",
      "r-c1-p2-s2":
        "当大脑不再被迫对外界提醒作出反应时，它会切换到神经科学家所说的“默认模式网络”——一种与白日梦和联结遥远记忆密切相关的状态。",
      "r-c1-p3-s1":
        "在一项著名实验室实验中，先花十五分钟抄写电话簿号码的受试者，随后在“为日常物品想出新用途”的任务中，产生的原创点子明显多于被允许浏览有趣网页的对照组。",
      "r-c1-p3-s2":
        "研究人员指出，单调且低耗能的任务既解放了思绪进行富有成效的漫游，又不会让警觉度完全关闭。",
      "r-c1-p4-s1": "这并不意味着长期无聊是健康的。",
      "r-c1-p4-s2":
        "学习或工作中长期缺乏意义感与焦虑和冲动行为有关，而短暂的安静放空则扮演着心理重启键的角色。",
      "r-c1-p5-s1":
        "因此，设计师和教育者正尝试在头脑风暴会议前加入短暂的无手机散步。",
      "r-c1-p5-s2":
        "让大脑在没有外界刺激的情况下自由漫游十分钟，或许就是触手可及的最简单创意工具。",
    },
    sentenceAnatomy: [
      {
        sentenceId: "r-c1-p1-s1",
        subject: "most of us",
        predicate: "reach for",
        object: "a smartphone",
        modifiers: [
          "Whenever an elevator ride lasts more than ten seconds",
          "instinctively",
          "to fill the silence",
        ],
        turnWords: [],
        polarity: "neutral",
        polarityNote:
          "客观描述本能反应，为第 2 段的转折批判提供日常现象。",
        referents: [],
        backboneZh: "电梯超过十秒，大多数人就本能掏手机填补沉默。",
      },
      {
        sentenceId: "r-c1-p1-s2",
        subject: "Modern entertainment feeds",
        predicate: "have made",
        object:
          "boredom feel like a minor technical failure that must be fixed immediately",
        modifiers: ["that must be fixed immediately"],
        turnWords: [],
        polarity: "negative",
        polarityNote:
          "把无聊定义为「必须立刻修复的小故障」，含明显贬义，是作者要批判的认知。",
        referents: [],
        backboneZh: "现代娱乐信息流把无聊变成了必须立刻修复的小故障。",
      },
      {
        sentenceId: "r-c1-p2-s1",
        subject: "Cognitive psychologists",
        predicate: "argue",
        object:
          "that eliminating every unscheduled pause comes at a hidden cost",
        modifiers: [", however,"],
        turnWords: ["however"],
        polarity: "contrast",
        polarityNote:
          "however 转折：指出消除所有空白会带来隐性代价，正式提出作者观点。",
        referents: [],
        backboneZh: "然而认知心理学家认为：消灭每段空白都有隐性代价。",
      },
      {
        sentenceId: "r-c1-p2-s2",
        subject: "it",
        predicate: "shifts",
        object:
          "into what neuroscientists call the default mode network",
        modifiers: [
          "When the brain is no longer forced to react to external alerts",
          "—a state closely linked to daydreaming and linking distant memories",
        ],
        turnWords: ["no longer"],
        polarity: "positive",
        polarityNote:
          "不再被外界提醒牵着走，进入有利于联想与记忆整合的默认模式网络。",
        referents: [
          {
            pronoun: "it",
            refersTo: "指代前半句的 the brain（大脑）",
            targetSentenceId: "r-c1-p2-s2",
          },
        ],
        backboneZh: "当大脑不再被迫回应外界提醒，它会进入默认模式网络。",
      },
      {
        sentenceId: "r-c1-p3-s1",
        subject: "participants",
        predicate: "produced",
        object: "significantly more original uses for everyday objects",
        modifiers: [
          "In a well-known laboratory experiment",
          "who spent fifteen minutes copying phone numbers from a directory",
          "than a control group allowed to browse engaging websites",
        ],
        turnWords: ["than"],
        polarity: "positive",
        polarityNote:
          "实验组比对照组产生显著更多原创用途，正向支持「无聊促进创意」的观点。",
        referents: [],
        backboneZh: "实验中，先抄电话簿的受试者随后想出的原创用途显著多于对照组。",
      },
      {
        sentenceId: "r-c1-p3-s2",
        subject: "Researchers",
        predicate: "noted",
        object:
          "that dull, low-effort tasks freed the mind to wander productively without completely shutting down alertness",
        modifiers: [
          "dull, low-effort",
          "without completely shutting down alertness",
        ],
        turnWords: ["without"],
        polarity: "positive",
        polarityNote:
          "without shutting down alertness 限定条件：放松但保持警觉，是正向机制解释。",
        referents: [],
        backboneZh: "研究者指出：单调低耗能任务让思绪富有成效地漫游，又不关闭警觉。",
      },
      {
        sentenceId: "r-c1-p4-s1",
        subject: "That",
        predicate: "does not mean",
        object: "chronic boredom is healthy",
        modifiers: [],
        turnWords: ["not"],
        polarity: "negative",
        polarityNote:
          "does not mean 否定「长期无聊健康」的误读，起澄清边界的作用。",
        referents: [
          {
            pronoun: "That",
            refersTo:
              "指代上一句 r-c1-p3-s2 的实验结论：单调低耗能任务能解放思绪、促进创意漫游",
            targetSentenceId: "r-c1-p3-s2",
          },
        ],
        backboneZh: "这并不意味着长期无聊是健康的。",
      },
      {
        sentenceId: "r-c1-p4-s2",
        subject: "Persistent lack of meaning in school or work",
        predicate: "is associated with",
        object: "anxiety and impulsive behavior",
        modifiers: [
          "in school or work",
          "whereas brief moments of quiet idleness act as a mental reset button",
        ],
        turnWords: ["whereas"],
        polarity: "contrast",
        polarityNote:
          "whereas 对比长期无聊的负向后果与短暂放空的正面作用，是第 49 题的核心。",
        referents: [],
        backboneZh: "长期缺乏意义感与焦虑、冲动相关，而短暂放空是心理重启键。",
      },
      {
        sentenceId: "r-c1-p5-s1",
        subject: "Designers and educators",
        predicate: "experimenting with",
        object: "short phone-free walks",
        modifiers: ["therefore", "before brainstorming sessions"],
        turnWords: ["therefore"],
        polarity: "positive",
        polarityNote:
          "therefore 引出基于前文实验的应用建议，整体为正向实践。",
        referents: [],
        backboneZh: "因此设计师与教育者尝试在头脑风暴前安排无手机散步。",
      },
      {
        sentenceId: "r-c1-p5-s2",
        subject:
          "Allowing the mind ten minutes to drift without stimulation",
        predicate: "may be",
        object: "the simplest creative tool already within reach",
        modifiers: ["without stimulation", "already within reach"],
        turnWords: ["without"],
        polarity: "positive",
        polarityNote:
          "may be the simplest creative tool 是正面评价，呼应全文「无聊有价值」的主旨。",
        referents: [],
        backboneZh: "让大脑无刺激地漫游十分钟，或许就是最简单的创意工具。",
      },
    ],
    questions: [
      {
        questionId: "q46",
        questionNumber: 46,
        stemZh: "根据第一段，如今人们通常如何对待短暂的无聊时刻？",
        locateMethod:
          "题干锁定 Paragraph 1 + treat brief moments of boredom，扫 P1 两句：第一句「十秒电梯就本能掏手机」，第二句把无聊定性为 must be fixed immediately 的小故障，两句合起来就是「视为要用手机立刻消除的烦恼」。",
        cutFluff: [
          {
            text: "Whenever an elevator ride lasts more than ten seconds",
            reason: "时间状语举例，抓「一有空隙」即可",
          },
          {
            text: "Modern entertainment feeds",
            reason: "主语背景，抓「娱乐内容」即可",
          },
        ],
        wordBeads: [
          {
            text: "instinctively",
            zh: "本能地",
            type: "vocab_blank",
          },
          {
            text: "reach for a smartphone",
            zh: "伸手拿手机",
            type: "normal",
          },
          { text: "to fill the silence", zh: "填补沉默", type: "normal" },
          {
            text: "a minor technical failure",
            zh: "一个小的技术故障",
            type: "red_light",
          },
          {
            text: "that must be fixed immediately",
            zh: "必须立刻修复",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🔴 负向定性：boredom = minor technical failure → 必须立刻用手机「修掉」",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "欢迎它们，视为反思日常目标的机会。",
            polarity: "positive",
            trapTags: ["正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "你一看到 welcome、reflect on goals 这种正能量词就心动——可原文通篇在说我们逃避无聊，态度正好相反。",
            oneLineKill: "原文是本能逃避，不是欢迎反思；正负态度被调包。",
          },
          {
            label: "B",
            optionZh: "将其视为需要立刻用手机消除的小故障/烦恼。",
            polarity: "negative",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "抱怨高楼里的电梯运行太慢。",
            polarity: "neutral",
            trapTags: ["原词诱饵", "无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "elevator 是 P1 原词，你扫到熟词就放心选了，却没核对「抱怨电梯太慢」这句原文根本没写。",
            oneLineKill: "原词只负责勾引你，句子内容才是判据。",
          },
          {
            label: "D",
            optionZh: "宁愿和陌生人聊天也不愿保持沉默。",
            polarity: "neutral",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "你把「填补沉默」脑补成「找人聊天」，可原文的填补工具是手机，不是陌生人。",
            oneLineKill: "原文没说聊天，比较对象是凭空加的。",
          },
        ],
        paraphrasePairs: [
          {
            original: "instinctively reach for a smartphone",
            optionText: "erase immediately with phones",
            meaningZh: "本能掏手机 → 立刻用手机消除",
          },
          {
            original:
              "boredom feel like a minor technical failure that must be fixed immediately",
            optionText: "view them as an annoyance to erase immediately",
            meaningZh: "无聊=必须立刻修复的小故障 → 需要立刻消除的烦恼",
          },
          {
            original: "to fill the silence",
            optionText: "brief moments of boredom",
            meaningZh: "填补沉默 → 短暂无聊时刻",
          },
        ],
        questionType: "细节事实题",
        stemKeywords: [
          "people today",
          "treat brief moments of boredom",
          "Paragraph 1",
        ],
        paragraphRange: "第 1 段",
        evidenceSentenceIds: ["r-c1-p1-s1", "r-c1-p1-s2"],
        trapTags: ["original_word_trap", "empty_subject_ref"],
        prePrediction:
          "题干问「如今人们如何对待短暂无聊」；预判答案在 P1 的「掏手机 / 必须立刻修复」表述，选项应含 phone 或 immediately 的同义替换。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase: "instinctively reach for a smartphone",
            optionPhrase: "erase immediately with phones",
          },
          {
            passagePhrase:
              "a minor technical failure that must be fixed immediately",
            optionPhrase: "an annoyance to erase immediately",
          },
          {
            passagePhrase: "to fill the silence",
            optionPhrase: "annoyance",
          },
        ],
        correctReasoning:
          "第 1 段说人们一遇十秒空白就本能掏手机，并把无聊视为必须立刻修复的小故障；B 项「视为需要用手机立刻消除的烦恼」正是这两句的同义整合。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: false,
            trapLabel: "正负极性误读",
            reason:
              "原文是本能逃避无聊，不是「欢迎它并借机反思目标」，正负态度被反转。",
          },
          {
            key: "C",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "elevator 是原文原词，但「抱怨电梯太慢」在原文无据，属于原词加无中生有。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文说的是用手机填补沉默，并未提到与陌生人聊天，比较对象是凭空添加的。",
          },
        ],
      },
      {
        questionId: "q47",
        questionNumber: 47,
        stemZh: "当大脑停止对持续的外界提醒作出反应时会发生什么？",
        locateMethod:
          "题干 stops reacting to constant external alerts 是 P2 第二句 no longer forced to react to external alerts 的同义改写；注意 it 指代 the brain，往后读 shifts into default mode network / linking distant memories 就是答案。",
        cutFluff: [
          {
            text: "what neuroscientists call",
            reason: "插入语，抓「默认模式网络」即可",
          },
          {
            text: "closely",
            reason: "程度副词，抓「与…相关」即可",
          },
        ],
        wordBeads: [
          {
            text: "no longer forced to react",
            zh: "不再被迫反应",
            type: "red_light",
          },
          {
            text: "to external alerts",
            zh: "对外界提醒",
            type: "normal",
          },
          { text: "shifts into", zh: "切换到", type: "green_light" },
          {
            text: "the default mode network",
            zh: "默认模式网络",
            type: "vocab_blank",
          },
          {
            text: "linking distant memories",
            zh: "联结遥远记忆",
            type: "green_light",
          },
          { text: "daydreaming", zh: "白日梦", type: "normal" },
        ],
        sentenceSignalSummary:
          "🟢 正向切换：no longer react → brain shifts into default mode network（联结遥远记忆）",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "进入有助于联结遥远记忆的默认模式网络。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "B",
            optionZh: "迅速丧失处理口语的能力。",
            polarity: "negative",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "spoken language 听起来很学术，你就默认它对——原文只字未提语言处理。",
            oneLineKill: "学术感不等于原文有据。",
          },
          {
            label: "C",
            optionZh: "迫使身体立刻进入深度睡眠。",
            polarity: "neutral",
            trapTags: ["无中生有", "过度绝对化"],
            isCorrect: false,
            whyPickedPsych:
              "deep sleep 和休息沾边，你就顺手选了；原文说的是白日梦式的漫游，不是深度睡眠。",
            oneLineKill: "把「放松」升级成「立刻深睡」，原文没这门课。",
          },
          {
            label: "D",
            optionZh: "遗忘老师或主管最近的指示。",
            polarity: "negative",
            trapTags: ["主体错位", "无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "teachers or managers 让你联想到背单词场景，但原文没有遗忘指示这回事。",
            oneLineKill: "主体和场景都是外加的。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "shifts into what neuroscientists call the default mode network",
            optionText: "enters a network",
            meaningZh: "进入神经科学家所说的默认模式网络",
          },
          {
            original: "linking distant memories",
            optionText: "helps connect unrelated memories",
            meaningZh: "联结遥远记忆 → 帮助连接不相关记忆",
          },
          {
            original: "no longer forced to react to external alerts",
            optionText: "stops reacting to constant external alerts",
            meaningZh: "不再被迫回应外界提醒",
          },
        ],
        questionType: "细节事实题",
        stemKeywords: [
          "brain stops reacting",
          "constant external alerts",
        ],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-c1-p2-s2"],
        trapTags: ["empty_subject_ref", "backbone_predicate"],
        prePrediction:
          "题干问「大脑停止对外界提醒反应后会发生什么」，预判定位 default mode network 与 linking distant memories，注意 it 指代 the brain。",
        correctKey: "A",
        synonymPairs: [
          {
            passagePhrase:
              "shifts into what neuroscientists call the default mode network",
            optionPhrase: "enters a network",
          },
          {
            passagePhrase: "linking distant memories",
            optionPhrase: "helps connect unrelated memories",
          },
          {
            passagePhrase:
              "no longer forced to react to external alerts",
            optionPhrase: "stops reacting to constant external alerts",
          },
        ],
        correctReasoning:
          "第 2 段第二句说，大脑不再被迫回应外界提醒时，会切换到默认模式网络——一种与白日梦和联结遥远记忆相关的状态，A 项完整覆盖该机制。",
        distractors: [
          {
            key: "B",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文没有提到语言处理能力下降，spoken language 是凭空加入的信息。",
          },
          {
            key: "C",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文说的是进入默认模式网络，并未说迫使身体立刻进入深度睡眠。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "主体错位",
            reason:
              "原文讨论大脑与记忆联结，没有「遗忘老师或主管指示」这一主体与场景。",
          },
        ],
      },
      {
        questionId: "q48",
        questionNumber: 48,
        stemZh: "电话簿抄写实验揭示了什么？",
        locateMethod:
          "题干 phone-directory experiment 直接锁 P3 第一句；实验组抄电话簿后 produced significantly more original uses，对照组反而被允许 browse engaging websites，结论句 dull tasks freed the mind to wander productively 再确认「单调任务→更有创造力」。",
        cutFluff: [
          {
            text: "In a well-known laboratory experiment",
            reason: "实验背景，抓「实验发现」即可",
          },
          {
            text: "for everyday objects",
            reason: "对象限定，抓「物品用途」即可",
          },
        ],
        wordBeads: [
          {
            text: "spent fifteen minutes copying phone numbers",
            zh: "花十五分钟抄电话号码",
            type: "normal",
          },
          {
            text: "produced significantly more original uses",
            zh: "想出明显更多原创用途",
            type: "green_light",
          },
          {
            text: "than a control group",
            zh: "比对照组",
            type: "red_light",
          },
          {
            text: "allowed to browse engaging websites",
            zh: "被允许浏览有趣网站",
            type: "normal",
          },
          {
            text: "dull, low-effort tasks",
            zh: "单调、低耗的任务",
            type: "vocab_blank",
          },
          {
            text: "freed the mind to wander productively",
            zh: "让大脑高效地漫游",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向结论：dull task 组 original uses 显著更多 → 短暂单调任务反而提升创造力",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "浏览娱乐网站能提高记忆准确率。",
            polarity: "positive",
            trapTags: ["原词诱饵", "正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "engaging websites 是原文原词，你记得它出现过就选了，但那是对照组的待遇，结论正好相反。",
            oneLineKill: "原词出现在对照组，不是实验结论。",
          },
          {
            label: "B",
            optionZh: "短暂从事单调任务有助于提升随后的创造力。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "抄写号码比散步更能缓解压力。",
            polarity: "neutral",
            trapTags: ["无中生有", "比较错位"],
            isCorrect: false,
            whyPickedPsych:
              "copying numbers 和 walking 都在文中出现，你把两件事拼成比较，原文根本没让它们比减压。",
            oneLineKill: "两个原词硬拼比较，原文没有这场比赛。",
          },
          {
            label: "D",
            optionZh: "只要人感到无聊，警觉度就会降为零。",
            polarity: "negative",
            trapTags: ["正负极性误读", "过度绝对化"],
            isCorrect: false,
            whyPickedPsych:
              "bored 让你觉得「肯定掉线」，可原文明说 without completely shutting down alertness——警觉度并没归零。",
            oneLineKill: "原文专门否定「完全关闭」，别把话说死。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "participants who spent fifteen minutes copying phone numbers",
            optionText: "Performing a dull task briefly",
            meaningZh: "抄电话簿十五分钟 → 短暂做单调任务",
          },
          {
            original: "produced significantly more original uses",
            optionText: "can boost subsequent creativity",
            meaningZh: "想出更多原创用途 → 提升后续创造力",
          },
          {
            original:
              "dull, low-effort tasks freed the mind to wander productively",
            optionText:
              "Performing a dull task briefly can boost subsequent creativity",
            meaningZh: "单调任务让大脑高效漫游",
          },
        ],
        questionType: "实验结论题",
        stemKeywords: ["phone-directory experiment", "reveal"],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-c1-p3-s1", "r-c1-p3-s2"],
        trapTags: ["original_word_trap", "logic_mismatch"],
        prePrediction:
          "题干问「抄电话簿实验揭示了什么」，预判实验组比对照组产生更多原创用途，答案应含 dull task / creativity 的同义表达。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase:
              "participants who spent fifteen minutes copying phone numbers ... produced significantly more original uses",
            optionPhrase:
              "Performing a dull task briefly can boost subsequent creativity",
          },
          {
            passagePhrase:
              "dull, low-effort tasks freed the mind to wander productively",
            optionPhrase: "boost subsequent creativity",
          },
        ],
        correctReasoning:
          "第 3 段实验中，先花十五分钟抄电话簿的受试者随后为日常物品想出的原创用途显著多于浏览有趣网页的对照组；研究者解释单调低耗能任务让思绪富有成效地漫游，B 项准确概括该结论。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "browse engaging websites 是原文原词，但原文说浏览有趣网站的是对照组、表现更差，选项把结果说反。",
          },
          {
            key: "C",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "实验中并没有「散步」这一条件，也没有比较抄号码与散步的减压效果。",
          },
          {
            key: "D",
            isOriginalWordTrap: true,
            trapLabel: "正负极性误读",
            reason:
              "alertness 是原文原词，但原文说 without completely shutting down alertness（并未完全关闭），选项夸大成降为零。",
          },
        ],
      },
      {
        questionId: "q49",
        questionNumber: 49,
        stemZh: "第四段如何区分长期无聊与短暂放空？",
        locateMethod:
          "题干 distinguish chronic boredom from brief idleness 锁 P4；第二句 whereas 把两边摆开：左边 persistent lack of meaning → anxiety and impulsive behavior，右边 brief quiet idleness → mental reset button；抓 whereas 前后的正负对照即可。",
        cutFluff: [
          {
            text: "in school or work",
            reason: "范围状语，抓「学习或工作」即可",
          },
          {
            text: "quiet",
            reason: "修饰词，抓「短暂放空」即可",
          },
        ],
        wordBeads: [
          {
            text: "That does not mean",
            zh: "这并不意味着",
            type: "red_light",
          },
          {
            text: "chronic boredom is healthy",
            zh: "长期无聊是健康的",
            type: "normal",
          },
          {
            text: "Persistent lack of meaning",
            zh: "持续缺乏意义",
            type: "vocab_blank",
          },
          {
            text: "is associated with anxiety and impulsive behavior",
            zh: "与焦虑和冲动行为相关",
            type: "red_light",
          },
          {
            text: "whereas",
            zh: "而（转折对比）",
            type: "red_light",
          },
          {
            text: "brief moments of quiet idleness",
            zh: "短暂安静放空",
            type: "normal",
          },
          {
            text: "act as a mental reset button",
            zh: "像心理重启键",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🔴🟢 对照结构：chronic boredom → anxiety/impulsive（红灯）；brief idleness → mental reset（绿灯），whereas 是分界线",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "长期无聊培养自律，短暂放空引发焦虑。",
            polarity: "neutral",
            trapTags: ["正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "discipline 听着像好事，你就把 chronic 那边美化了；原文恰恰说长期无聊带来焦虑和冲动。",
            oneLineKill: "长期与短暂的利弊被整体调换。",
          },
          {
            label: "B",
            optionZh: "长期无聊损害心理健康，短暂放空则起到心理重启作用。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "两种形式都应从课堂中彻底清除。",
            polarity: "neutral",
            trapTags: ["无中生有", "过度绝对化"],
            isCorrect: false,
            whyPickedPsych:
              "completely eliminated 这种绝对化口号很顺耳，但原文只反对慢性无聊，还提倡短暂放空。",
            oneLineKill: "原文要给放空留门，不是一刀切清除。",
          },
          {
            label: "D",
            optionZh: "只有老年人才能从安静放空中受益。",
            polarity: "neutral",
            trapTags: ["主体错位", "无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "older adults 让你觉得「这题在说老年人」，可原文从未限定年龄。",
            oneLineKill: "受益人群被无端限定为老年人。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "Persistent lack of meaning in school or work is associated with anxiety and impulsive behavior",
            optionText: "Chronic boredom harms mental health",
            meaningZh: "长期缺乏意义→焦虑冲动 → 损害心理健康",
          },
          {
            original:
              "brief moments of quiet idleness act as a mental reset button",
            optionText: "brief idleness refreshes the mind",
            meaningZh: "短暂放空=心理重启键",
          },
          {
            original: "whereas",
            optionText: "while",
            meaningZh: "对比连接词：而/然而",
          },
        ],
        questionType: "段落对比题",
        stemKeywords: [
          "distinguish chronic boredom",
          "brief idleness",
          "Paragraph 4",
        ],
        paragraphRange: "第 4 段",
        evidenceSentenceIds: ["r-c1-p4-s1", "r-c1-p4-s2"],
        trapTags: ["polarity_negation", "logic_mismatch"],
        prePrediction:
          "题干问第 4 段如何区分长期无聊与短暂放空，预判 whereas 前后一负一正：长期无聊与焦虑相关，短暂放空是心理重启键。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase:
              "Persistent lack of meaning in school or work is associated with anxiety and impulsive behavior",
            optionPhrase: "Chronic boredom harms mental health",
          },
          {
            passagePhrase:
              "brief moments of quiet idleness act as a mental reset button",
            optionPhrase: "brief idleness refreshes the mind",
          },
          {
            passagePhrase: "whereas",
            optionPhrase: "while",
          },
        ],
        correctReasoning:
          "第 4 段用 whereas 形成对比：长期缺乏意义感与焦虑、冲动行为相关；短暂安静放空则像心理重启键。B 项「长期无聊损害心理健康，短暂放空让头脑 refresh」完整保留该对比。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: true,
            trapLabel: "正负极性误读",
            reason:
              "chronic boredom / brief idleness / anxiety 都是原文原词，但选项把两者的正负作用完全对调。",
          },
          {
            key: "C",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文主张短暂放空有益，并未说两种形式都应从课堂彻底清除。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "主体错位",
            reason:
              "原文没有按年龄区分受益人群，older adults 是凭空添加的主体。",
          },
        ],
      },
      {
        questionId: "q50",
        questionNumber: 50,
        stemZh: "一些教育者和设计师正在尝试什么实用做法？",
        locateMethod:
          "题干 practical step + educators and designers 直接锁 P5 第一句 short phone-free walks before brainstorming sessions；第二句 ten minutes to drift without stimulation 再确认「无手机短散步」，选项里只有 C 同时含 walk + phone-free + before brainstorming。",
        cutFluff: [
          {
            text: "therefore",
            reason: "逻辑词，抓「因此」即可",
          },
          {
            text: "already within reach",
            reason: "结尾评价，抓「触手可及」即可",
          },
        ],
        wordBeads: [
          {
            text: "Designers and educators",
            zh: "设计师与教育者",
            type: "normal",
          },
          { text: "experimenting with", zh: "正在尝试", type: "vocab_blank" },
          {
            text: "short phone-free walks",
            zh: "短暂无手机散步",
            type: "green_light",
          },
          {
            text: "before brainstorming sessions",
            zh: "在头脑风暴之前",
            type: "normal",
          },
          {
            text: "ten minutes to drift without stimulation",
            zh: "十分钟无刺激地放空",
            type: "green_light",
          },
          {
            text: "the simplest creative tool",
            zh: "最简单的创意工具",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向对策：phone-free walks before brainstorming → 给大脑十分钟无刺激放空",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "在大学图书馆永久禁用笔记本电脑。",
            polarity: "neutral",
            trapTags: ["无中生有", "过度绝对化"],
            isCorrect: false,
            whyPickedPsych:
              "laptops 和学习场景沾边，banning 又有力度，但原文说的是散步，不是永久禁用电脑。",
            oneLineKill: "原文没提电脑禁令，别自己加戏。",
          },
          {
            label: "B",
            optionZh: "用独自抄电话簿替代小组讨论。",
            polarity: "neutral",
            trapTags: ["原词诱饵", "正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "phone-book copying 是 P3 实验原词，你看到熟词就选了，可那是实验室任务，不是教育者的实践方案，更不是替代讨论。",
            oneLineKill: "实验原词≠现实对策，主体和场景都错位。",
          },
          {
            label: "C",
            optionZh: "在头脑风暴前进行短暂的无手机散步。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "D",
            optionZh: "把头脑风暴会议延长两小时。",
            polarity: "neutral",
            trapTags: ["数字错位", "无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "two hours 听起来很具体，你就信了；原文给的是 ten minutes，而且是散步不是延长会议。",
            oneLineKill: "数字和动作全被换掉。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "experimenting with short phone-free walks before brainstorming sessions",
            optionText:
              "Taking short walks without phones prior to brainstorming",
            meaningZh: "头脑风暴前尝试无手机短散步",
          },
          {
            original:
              "Allowing the mind ten minutes to drift without stimulation",
            optionText: "Taking short walks without phones",
            meaningZh: "给大脑十分钟无刺激放空 → 无手机短散步",
          },
          {
            original: "the simplest creative tool already within reach",
            optionText: "practical step",
            meaningZh: "触手可及的最简单创意工具 → 实用做法",
          },
        ],
        questionType: "细节事实题",
        stemKeywords: [
          "practical step",
          "educators and designers",
          "testing",
        ],
        paragraphRange: "第 5 段",
        evidenceSentenceIds: ["r-c1-p5-s1"],
        trapTags: ["original_word_trap"],
        prePrediction:
          "题干问教育者与设计师在尝试什么实际做法，预判定位 short phone-free walks before brainstorming sessions。",
        correctKey: "C",
        synonymPairs: [
          {
            passagePhrase:
              "short phone-free walks before brainstorming sessions",
            optionPhrase:
              "Taking short walks without phones prior to brainstorming",
          },
        ],
        correctReasoning:
          "第 5 段首句明确说设计师与教育者正尝试在头脑风暴会议前加入短暂的无手机散步，C 项与原句逐项对应。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文没有提到大学图书馆或禁用笔记本电脑，属于完全无关的信息。",
          },
          {
            key: "B",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "phone-book copying 借用了第 3 段实验的原词，但原文并未主张用它替代小组讨论。",
          },
          {
            key: "D",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "brainstorming 是原文原词，但「延长两小时」在原文无据，是数字层面的无中生有。",
          },
        ],
      },
    ],
  },

  "r-sec-c-2": {
    paperId: "sample-cet4",
    unitId: "r-sec-c-2",
    unitType: "careful_reading",
    passageMap: [
      {
        paragraphId: "r-c2-p1",
        paragraphLabel: "第 1 段",
        mainIdea:
          "背景：电动车走向主流，工程师开始关注电池「退役」后的去向；与常见担忧相反，退役电池几乎不该进填埋场。",
        toneShift: "引出话题并纠偏",
        polarity: "contrast",
      },
      {
        paragraphId: "r-c2-p2",
        paragraphLabel: "第 2 段",
        mainIdea:
          "事实：服役八到十年后电池仍保留七到八成容量；虽然续航缩短，却很适合固定式储能。",
        toneShift: "数据佐证",
        polarity: "positive",
      },
      {
        paragraphId: "r-c2-p3",
        paragraphLabel: "第 3 段",
        mainIdea:
          "瓶颈：化学回收可提取九成以上金属，真正卡点是胶合模组与不兼容外壳导致的手工慢拆。",
        toneShift: "转折指出瓶颈",
        polarity: "contrast",
      },
      {
        paragraphId: "r-c2-p4",
        paragraphLabel: "第 4 段",
        mainIdea:
          "对策：数字电池护照与标准化紧固件，让机器人扫码识别化学配方并在分钟级完成拆解。",
        toneShift: "提出对策",
        polarity: "positive",
      },
    ],
    questionZones: [
      {
        questionRange: "第 51 题",
        paragraphHint: "第 2 段",
        focus:
          "retain seventy to eighty percent of capacity 与 stationary energy storage 的同义改写。",
      },
      {
        questionRange: "第 52 题",
        paragraphHint: "第 3 段",
        focus:
          "not chemistry but mechanical disassembly；glued modules 与 incompatible casing designs 是瓶颈核心。",
      },
      {
        questionRange: "第 53 题",
        paragraphHint: "第 4 段",
        focus:
          "QR code + identify chemical mix + unbolt in minutes 的跨句合并。",
      },
      {
        questionRange: "第 54 题",
        paragraphHint: "第 3 段",
        focus:
          "over ninety percent 的数字与 valuable metals 的对象核对，警惕 70–80% 的原词干扰。",
      },
      {
        questionRange: "第 55 题",
        paragraphHint: "全文（第 1、4 段）",
        focus:
          "作者既指出 bottleneck，又肯定梯次储能、标准化与机器人拆解前景，整体务实乐观。",
      },
    ],
    corePitfalls: [
      "第 1 段 Contrary to a common fear + rarely 是对常见担忧的否定，不要读成「电池确实会进填埋场」。",
      "第 2 段 While 是让步：续航缩短不等于电池无用，主句 remain well suited 才是重点。",
      "第 3 段 not ... but 结构：瓶颈是机械拆解，不是化学工艺；第 52 题的原词诱饵正来自 chemistry。",
      "第 4 段 this problem 回指第 3 段的拆解瓶颈，不是指「金属回收率低」。",
      "第 55 题态度题：承认瓶颈并给出可行方案，属于务实乐观，不是悲观也不是冷漠。",
    ],
    sentenceTranslations: {
      "r-c2-p1-s1":
        "随着电动汽车从小众尝鲜走向主流交通工具，工程师们越来越关注汽车电池结束行车寿命后的去向。",
      "r-c2-p1-s2":
        "与常见的担忧相反，退役的车载电池包几乎不该进入垃圾填埋场。",
      "r-c2-p2-s1":
        "即便经过八到十年的公路行驶，大多数锂离子电池包仍保留着原始储电容量的百分之七十到八十。",
      "r-c2-p2-s2":
        "虽然容量下降会缩短汽车续航，但这些电池依然非常适合固定式储能——为住宅楼或备用微电网储存白天的太阳能电力。",
      "r-c2-p3-s1":
        "当电池最终彻底报废时，现代化学回收工厂可以提取超过百分之九十的锂、钴、镍等高价值金属。",
      "r-c2-p3-s2":
        "然而，当前最大的瓶颈不是化学工艺而是机械拆解：胶水粘合的模组和数十种互不兼容的外壳设计，仍迫使技术人员缓慢地手工拆包。",
      "r-c2-p4-s1":
        "为解决这一难题，监管机构与车企正在推动“数字电池护照”和标准化紧固件。",
      "r-c2-p4-s2":
        "通过扫描外壳上的二维码，自动化机器人很快就能识别内部的精确化学配方，并在几分钟而非数小时内拆解模组。",
    },
    sentenceAnatomy: [
      {
        sentenceId: "r-c2-p1-s1",
        subject: "engineers",
        predicate: "are paying",
        object:
          "closer attention to what happens when a car battery reaches the end of its road life",
        modifiers: [
          "As electric vehicles move from niche curiosity to mainstream transport",
          "closer",
          "when a car battery reaches the end of its road life",
        ],
        turnWords: [],
        polarity: "neutral",
        polarityNote:
          "交代背景与关注对象，为后文「退役电池仍有价值」的纠偏作铺垫。",
        referents: [],
        backboneZh: "随着电动车走向主流，工程师更关注电池结束行车寿命后的去向。",
      },
      {
        sentenceId: "r-c2-p1-s2",
        subject: "retired automotive packs",
        predicate: "belong",
        object: "in a landfill",
        modifiers: ["Contrary to a common fear"],
        turnWords: ["Contrary to", "rarely"],
        polarity: "contrast",
        polarityNote:
          "Contrary to 与 rarely 双重否定常见担忧：退役电池几乎不该进填埋场。",
        referents: [],
        backboneZh: "与常见担忧相反，退役电池几乎不该进填埋场。",
      },
      {
        sentenceId: "r-c2-p2-s1",
        subject: "most lithium-ion packs",
        predicate: "retain",
        object:
          "seventy to eighty percent of their original storage capacity",
        modifiers: ["Even after eight to ten years of highway driving"],
        turnWords: ["Even after"],
        polarity: "positive",
        polarityNote:
          "让步后仍保留大部分容量，结果偏正面，是「梯次利用」的事实基础。",
        referents: [],
        backboneZh: "即便服役八到十年，多数电池仍保留七到八成原始容量。",
      },
      {
        sentenceId: "r-c2-p2-s2",
        subject: "the batteries",
        predicate: "remain",
        object: "well suited for stationary energy storage",
        modifiers: [
          "While that drop may shorten a vehicle's driving range",
          "—holding daytime solar power for residential buildings or backup microgrids",
        ],
        turnWords: ["While"],
        polarity: "contrast",
        polarityNote:
          "While 让步转折：续航变短，但电池更适合固定式储能。",
        referents: [
          {
            pronoun: "that drop",
            refersTo:
              "回指上一句 r-c2-p2-s1 中容量从 100% 降至 70–80% 的下降",
            targetSentenceId: "r-c2-p2-s1",
          },
        ],
        backboneZh: "虽然容量下降缩短续航，但这些电池仍很适合固定式储能。",
      },
      {
        sentenceId: "r-c2-p3-s1",
        subject: "modern chemical recovery plants",
        predicate: "can extract",
        object: "over ninety percent of valuable metals",
        modifiers: [
          "Once batteries finally wear out completely",
          "such as lithium, cobalt, and nickel",
        ],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "over ninety percent 用高回收率正面说明化学回收的能力。",
        referents: [],
        backboneZh: "电池彻底报废后，现代化学回收厂可提取九成以上高价值金属。",
      },
      {
        sentenceId: "r-c2-p3-s2",
        subject: "the biggest bottleneck today",
        predicate: "is",
        object: "not chemistry but mechanical disassembly",
        modifiers: [
          "However",
          "glued modules and dozens of incompatible casing designs still force technicians to take packs apart slowly by hand",
        ],
        turnWords: ["However", "not chemistry but mechanical disassembly"],
        polarity: "contrast",
        polarityNote:
          "However + not ... but：真正瓶颈是机械拆解，而非化学工艺。",
        referents: [],
        backboneZh: "然而最大瓶颈不是化学而是机械拆解：胶合模组与不兼容外壳仍要手工慢拆。",
      },
      {
        sentenceId: "r-c2-p4-s1",
        subject: "regulators and automakers",
        predicate: "are pushing for",
        object: "digital battery passports and standardized fasteners",
        modifiers: ["To solve this problem"],
        turnWords: [],
        polarity: "positive",
        polarityNote:
          "To solve this problem 引出针对拆解瓶颈的正面对策。",
        referents: [
          {
            pronoun: "this problem",
            refersTo:
              "回指 r-c2-p3-s2 指出的机械拆解瓶颈：胶合模组、外壳互不兼容、只能手工慢拆",
            targetSentenceId: "r-c2-p3-s2",
          },
        ],
        backboneZh: "为解决这一难题，监管机构与车企推动数字电池护照和标准化紧固件。",
      },
      {
        sentenceId: "r-c2-p4-s2",
        subject: "automated robots",
        predicate: "will soon identify",
        object: "the exact chemical mix inside",
        modifiers: [
          "By scanning a QR code on the casing",
          "and unbolt modules in minutes",
          "rather than hours",
        ],
        turnWords: ["rather than"],
        polarity: "positive",
        polarityNote:
          "rather than hours 强调分钟级拆解，正面展望技术前景。",
        referents: [],
        backboneZh: "机器人扫码即可识别内部化学配方，并在几分钟内拆解模组。",
      },
    ],
    questions: [
      {
        questionId: "q51",
        questionNumber: 51,
        stemZh: "为何退役的电动汽车电池在最终回收前仍然有用？",
        locateMethod:
          "题干 retired batteries still useful before final recycling 锁 P2；第一句 70–80% capacity 对应 keep most of their capacity，第二句 remain well suited for stationary energy storage 对应 work well for stationary power storage，两半都命中才是 A。",
        cutFluff: [
          {
            text: "Even after eight to ten years of highway driving",
            reason: "时间让步状语，抓「开了八到十年后」即可",
          },
          {
            text: "for residential buildings or backup microgrids",
            reason: "举例，抓「住宅/微电网」即可",
          },
        ],
        wordBeads: [
          {
            text: "Even after eight to ten years",
            zh: "即使八到十年之后",
            type: "normal",
          },
          {
            text: "still retain seventy to eighty percent",
            zh: "仍保留七到八成",
            type: "green_light",
          },
          {
            text: "of their original storage capacity",
            zh: "原始储能容量",
            type: "normal",
          },
          {
            text: "While that drop may shorten a vehicle's driving range",
            zh: "虽然容量下降会缩短续航",
            type: "red_light",
          },
          {
            text: "remain well suited for stationary energy storage",
            zh: "仍很适合固定式储能",
            type: "green_light",
          },
          {
            text: "stationary",
            zh: "固定的、不移动的",
            type: "vocab_blank",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向余热：still retain 70–80% capacity + well suited for stationary storage → 退役≠报废",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "它们仍保留大部分容量，很适合用于固定式储能。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "B",
            optionZh: "它们可以在普通家用熔炉中轻松熔化。",
            polarity: "neutral",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "melted down 听起来像回收常识，但原文的回收是化学提取，不是家用熔炉，household furnaces 纯属编造。",
            oneLineKill: "把工业回收降级成家用熔炉，原文没这句。",
          },
          {
            label: "C",
            optionZh: "静置一年后它们会自动恢复满额续航。",
            polarity: "positive",
            trapTags: ["原词诱饵", "正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "driving range 是原文原词，可原文说容量下降会缩短续航，选项却说静置一年自动满血，方向反了。",
            oneLineKill: "原词在，结论反；续航不会自己回满。",
          },
          {
            label: "D",
            optionZh: "从汽车拆下后就不再需要安全外壳。",
            polarity: "neutral",
            trapTags: ["无中生有", "过度绝对化"],
            isCorrect: false,
            whyPickedPsych:
              "removed from cars 让你顺着想「拆下来就随便放」，但原文没讨论安全外壳。",
            oneLineKill: "安全要求是原文空白区，别脑补。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "retain seventy to eighty percent of their original storage capacity",
            optionText: "keep most of their capacity",
            meaningZh: "保留七到八成容量 → 保留大部分容量",
          },
          {
            original: "remain well suited for stationary energy storage",
            optionText: "work well for stationary power storage",
            meaningZh: "适合固定式储能",
          },
          {
            original:
              "holding daytime solar power for residential buildings or backup microgrids",
            optionText: "stationary power storage",
            meaningZh: "白天太阳能储存 → 固定式储能",
          },
        ],
        questionType: "细节事实题",
        stemKeywords: [
          "retired electric vehicle batteries",
          "still useful",
          "before final recycling",
        ],
        paragraphRange: "第 2 段",
        evidenceSentenceIds: ["r-c2-p2-s1", "r-c2-p2-s2"],
        trapTags: ["original_word_trap", "logic_mismatch"],
        prePrediction:
          "题干问退役电池在最终回收前为何仍有用，预判定位第 2 段的「保留 70–80% 容量」与「适合固定式储能」，答案应含 stationary storage 的同义表达。",
        correctKey: "A",
        synonymPairs: [
          {
            passagePhrase:
              "retain seventy to eighty percent of their original storage capacity",
            optionPhrase: "keep most of their capacity",
          },
          {
            passagePhrase: "remain well suited for stationary energy storage",
            optionPhrase: "work well for stationary power storage",
          },
          {
            passagePhrase: "Even after eight to ten years of highway driving",
            optionPhrase: "retired ... before final recycling",
          },
        ],
        correctReasoning:
          "第 2 段指出，退役电池仍保留七到八成原始容量，虽然续航缩短，但很适合为住宅或微电网做固定式储能；A 项「保留大部分容量且适合固定储能」完整对应。",
        distractors: [
          {
            key: "B",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文讲的是化学回收工厂专业处理，并未说家用熔炉可以轻松熔化电池。",
          },
          {
            key: "C",
            isOriginalWordTrap: true,
            trapLabel: "正负极性误读",
            reason:
              "driving range 是原文原词，但原文说容量下降会缩短续航，选项却说静置一年后自动恢复满额续航，正负与事实相反。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文没有讨论拆下后是否需要安全外壳，该信息完全未出现。",
          },
        ],
      },
      {
        questionId: "q52",
        questionNumber: 52,
        stemZh: "电池回收工厂目前面临的首要障碍是什么？",
        locateMethod:
          "题干 primary obstacle / currently 锁 P3 第二句 the biggest bottleneck today；注意 not chemistry but mechanical disassembly，冒号后 glued modules / incompatible casing / take apart slowly by hand 就是障碍本体，选 B。",
        cutFluff: [
          {
            text: "today",
            reason: "时间词，抓「当前」即可",
          },
          {
            text: "dozens of",
            reason: "数量修饰，抓「多种外壳」即可",
          },
        ],
        wordBeads: [
          {
            text: "the biggest bottleneck today",
            zh: "当今最大的瓶颈",
            type: "red_light",
          },
          {
            text: "is not chemistry but mechanical disassembly",
            zh: "不是化学而是机械拆解",
            type: "red_light",
          },
          { text: "glued modules", zh: "胶合模组", type: "vocab_blank" },
          {
            text: "dozens of incompatible casing designs",
            zh: "数十种不兼容外壳设计",
            type: "vocab_blank",
          },
          {
            text: "force technicians to take packs apart slowly by hand",
            zh: "迫使技术人员手工慢拆",
            type: "red_light",
          },
        ],
        sentenceSignalSummary:
          "🔴 负向瓶颈：not chemistry but mechanical disassembly → 胶合+外壳不统一，只能手工慢拆",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "化工厂无法回收超过一半的锂。",
            polarity: "negative",
            trapTags: ["原词诱饵", "正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "lithium 和 chemical 都是原文原词，你就以为在说化学回收不行；原文恰恰说化学回收能提取九成以上金属。",
            oneLineKill: "原词在，方向反；化学不是瓶颈。",
          },
          {
            label: "B",
            optionZh: "胶粘部件和多样化外壳导致拆解只能缓慢手工进行。",
            polarity: "negative",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "全球范围内缺乏退役电动汽车。",
            polarity: "neutral",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "retired electric vehicles 看着很贴题，但原文没有「全球短缺」这回事。",
            oneLineKill: "缺车是编的，原文愁的是拆车慢。",
          },
          {
            label: "D",
            optionZh: "太阳能供应商缺乏兴趣。",
            polarity: "negative",
            trapTags: ["原词诱饵", "主体错位"],
            isCorrect: false,
            whyPickedPsych:
              "solar power 是 P2 原词，你跨段抓词就选了，可太阳能供应商的态度和 P3 的拆解瓶颈无关。",
            oneLineKill: "跨段原词，主体错位。",
          },
        ],
        paraphrasePairs: [
          {
            original: "the biggest bottleneck today",
            optionText: "currently the primary obstacle",
            meaningZh: "当今最大瓶颈 → 当前首要障碍",
          },
          {
            original:
              "glued modules and dozens of incompatible casing designs still force technicians to take packs apart slowly by hand",
            optionText:
              "Slow manual disassembly caused by glued parts and varied casings",
            meaningZh: "胶合模组+不兼容外壳 → 手工慢拆",
          },
          {
            original: "not chemistry but mechanical disassembly",
            optionText: "mechanical disassembly (not chemical recovery)",
            meaningZh: "不是化学而是机械拆解",
          },
        ],
        questionType: "原因细节题",
        stemKeywords: [
          "currently",
          "primary obstacle",
          "battery recycling plants",
        ],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-c2-p3-s2"],
        trapTags: ["original_word_trap", "polarity_negation"],
        prePrediction:
          "题干问当前回收厂的主要障碍，预判定位 not chemistry but mechanical disassembly 与 glued modules / incompatible casings，答案应含 manual disassembly。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase: "the biggest bottleneck today",
            optionPhrase: "currently the primary obstacle",
          },
          {
            passagePhrase:
              "glued modules and dozens of incompatible casing designs still force technicians to take packs apart slowly by hand",
            optionPhrase:
              "Slow manual disassembly caused by glued parts and varied casings",
          },
          {
            passagePhrase: "not chemistry but mechanical disassembly",
            optionPhrase: "not chemical recovery",
          },
        ],
        correctReasoning:
          "第 3 段第二句用 not ... but 明确说，当前最大瓶颈不是化学工艺而是机械拆解：胶合模组和数十种不兼容外壳迫使技术人员手工慢拆，B 项精准概括。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: true,
            trapLabel: "正负极性误读",
            reason:
              "lithium 与 chemical 都是原文原词，但原文说化学回收可提取九成以上金属，选项反过来说无法回收超过一半。",
          },
          {
            key: "C",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文讨论的是退役电池的处理，并未说全球缺乏退役电动车。",
          },
          {
            key: "D",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "solar power 是第 2 段原词，但太阳能供应商是否感兴趣与第 3 段的拆解瓶颈无关。",
          },
        ],
      },
      {
        questionId: "q53",
        questionNumber: 53,
        stemZh: "数字电池护照将如何帮助回收设施？",
        locateMethod:
          "题干 digital battery passports / help recycling facilities 锁 P4；第二句 By scanning a QR code... robots will soon identify the exact chemical mix 就是机制，unbolt modules in minutes rather than hours 补充提速，B 全中。",
        cutFluff: [
          {
            text: "on the casing",
            reason: "位置状语，抓「外壳上的二维码」即可",
          },
          {
            text: "in minutes rather than hours",
            reason: "时间对比，抓「几分钟搞定」即可",
          },
        ],
        wordBeads: [
          {
            text: "digital battery passports and standardized fasteners",
            zh: "数字电池护照与标准化紧固件",
            type: "green_light",
          },
          {
            text: "By scanning a QR code on the casing",
            zh: "扫描外壳二维码",
            type: "normal",
          },
          {
            text: "automated robots",
            zh: "自动化机器人",
            type: "green_light",
          },
          {
            text: "identify the exact chemical mix inside",
            zh: "识别内部精确化学成分",
            type: "vocab_blank",
          },
          {
            text: "unbolt modules in minutes rather than hours",
            zh: "几分钟而非几小时拆下模组",
            type: "green_light",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向方案：QR code → robots identify chemical mix → unbolt in minutes",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "让车主免缴登记费交易车辆。",
            polarity: "neutral",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "drivers / registration fees 是汽车场景的惯性联想，原文讲的是回收厂，不是车辆交易。",
            oneLineKill: "交易场景是外加的，原文没提。",
          },
          {
            label: "B",
            optionZh: "让机器人通过二维码快速识别内部化学成分。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "将公路质保期延长至二十年。",
            polarity: "neutral",
            trapTags: ["原词诱饵", "时间/主体错位"],
            isCorrect: false,
            whyPickedPsych:
              "highway 是 P2 原词，twenty years 又很唬人，但原文根本没提质保，是硬拼出来的。",
            oneLineKill: "原词+编造时间，主体全错。",
          },
          {
            label: "D",
            optionZh: "用再生塑料纤维替代锂。",
            polarity: "neutral",
            trapTags: ["原词诱饵"],
            isCorrect: false,
            whyPickedPsych:
              "lithium 是原文原词，recycled plastic fibers 听着也环保，可原文没有「塑料替代锂」这回事。",
            oneLineKill: "环保词堆砌，原文无据。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "By scanning a QR code on the casing, automated robots will soon identify the exact chemical mix inside",
            optionText:
              "letting robots quickly identify internal chemistry via QR codes",
            meaningZh: "扫码 → 机器人识别内部化学",
          },
          {
            original: "unbolt modules in minutes rather than hours",
            optionText: "help recycling facilities (speed up)",
            meaningZh: "几分钟拆完 → 帮助回收设施提速",
          },
          {
            original: "digital battery passports and standardized fasteners",
            optionText: "digital battery passports",
            meaningZh: "数字护照与标准紧固件",
          },
        ],
        questionType: "细节事实题",
        stemKeywords: [
          "digital battery passports",
          "help recycling facilities",
        ],
        paragraphRange: "第 4 段",
        evidenceSentenceIds: ["r-c2-p4-s1", "r-c2-p4-s2"],
        trapTags: ["original_word_trap", "logic_mismatch"],
        prePrediction:
          "题干问数字电池护照如何帮助回收，预判定位 QR code / identify chemical mix / unbolt in minutes，答案应含机器人快速识别化学成分。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase:
              "By scanning a QR code on the casing, automated robots will soon identify the exact chemical mix inside",
            optionPhrase:
              "letting robots quickly identify internal chemistry via QR codes",
          },
          {
            passagePhrase: "unbolt modules in minutes rather than hours",
            optionPhrase: "quickly ... recycling facilities",
          },
        ],
        correctReasoning:
          "第 4 段说，通过扫描外壳二维码，自动化机器人很快能识别内部精确化学配方，并在几分钟而非数小时内拆解模组；B 项准确覆盖这一机制。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "原文讨论的是回收拆解，不是车辆交易或登记费，交易场景是凭空添加的。",
          },
          {
            key: "C",
            isOriginalWordTrap: true,
            trapLabel: "时间/主体错位",
            reason:
              "highway 是第 2 段原词，但「把公路质保延长到二十年」在原文无据，时间与主体都被偷换。",
          },
          {
            key: "D",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "lithium 是原文原词，但原文说的是回收金属，不是用再生塑料纤维替代锂。",
          },
        ],
      },
      {
        questionId: "q54",
        questionNumber: 54,
        stemZh: "现代化学回收工艺能回收多少钴、镍等关键金属？",
        locateMethod:
          "题干 cobalt / nickel / chemical recovery 直接锁 P3 第一句 extract over ninety percent；同时警惕 P2 的 70–80% 是电池剩余容量，不是金属回收率，别跨段嫁接。",
        cutFluff: [
          {
            text: "such as lithium, cobalt, and nickel",
            reason: "举例，抓「钴镍等金属」即可",
          },
          {
            text: "valuable",
            reason: "评价词，抓「金属」即可",
          },
        ],
        wordBeads: [
          {
            text: "modern chemical recovery plants",
            zh: "现代化学回收厂",
            type: "normal",
          },
          {
            text: "can extract over ninety percent",
            zh: "能提取超过九成",
            type: "green_light",
          },
          { text: "of valuable metals", zh: "有价金属", type: "normal" },
          {
            text: "such as lithium, cobalt, and nickel",
            zh: "如锂、钴、镍",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🟢 正向数字：over ninety percent（金属回收率）；⚠️ 别和第 2 段 70–80% 容量数字混淆",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "大约百分之三十。",
            polarity: "neutral",
            trapTags: ["数字错位"],
            isCorrect: false,
            whyPickedPsych:
              "thirty percent 看着像个稳妥数字，但原文根本没出现，纯编。",
            oneLineKill: "数字要回原文对，不能凭感觉。",
          },
          {
            label: "B",
            optionZh: "大约百分之七十。",
            polarity: "neutral",
            trapTags: ["原词诱饵", "数字错位"],
            isCorrect: false,
            whyPickedPsych:
              "70–80% 你绝对见过——在 P2 讲电池剩余容量，不是金属回收率，跨段数字被你嫁接了。",
            oneLineKill: "同一个百分号，不同的对象。",
          },
          {
            label: "C",
            optionZh: "超过百分之九十。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "D",
            optionZh: "不到百分之十。",
            polarity: "negative",
            trapTags: ["正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "less than ten 和 over ninety 都是极端数字，你记混了方向。",
            oneLineKill: "九成以上被读成不到一成，方向反了。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "extract over ninety percent of valuable metals such as lithium, cobalt, and nickel",
            optionText: "Over ninety percent",
            meaningZh: "提取九成以上金属 → 超过 90%",
          },
          {
            original: "modern chemical recovery plants",
            optionText: "modern chemical recovery",
            meaningZh: "现代化学回收厂",
          },
        ],
        questionType: "数字细节题",
        stemKeywords: ["How much", "cobalt and nickel", "chemical recovery"],
        paragraphRange: "第 3 段",
        evidenceSentenceIds: ["r-c2-p3-s1"],
        trapTags: ["original_word_trap", "logic_mismatch"],
        prePrediction:
          "题干问钴、镍等金属的回收比例，预判定位 over ninety percent；同时警惕第 2 段 70–80% 容量数字的跨段干扰。",
        correctKey: "C",
        synonymPairs: [
          {
            passagePhrase:
              "extract over ninety percent of valuable metals such as lithium, cobalt, and nickel",
            optionPhrase: "Over ninety percent",
          },
        ],
        correctReasoning:
          "第 3 段首句明确说，现代化学回收厂可提取超过百分之九十的锂、钴、镍等高价值金属，C 项与原文数字一致。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: false,
            trapLabel: "数字错位",
            reason:
              "原文没有出现 30% 这一回收比例，属于凭空编造的数字。",
          },
          {
            key: "B",
            isOriginalWordTrap: true,
            trapLabel: "原词诱饵",
            reason:
              "70–80% 是第 2 段电池剩余容量的数字，不是金属回收率，属于跨段数字嫁接。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "正负极性误读",
            reason:
              "原文强调回收率超过九成，选项说不到一成，方向完全相反。",
          },
        ],
      },
      {
        questionId: "q55",
        questionNumber: 55,
        stemZh: "作者对电动汽车电池回收的未来持什么总体态度？",
        locateMethod:
          "态度题看全文信号：P1 用 Contrary to a common fear + rarely belong in a landfill 定调（红灯词反向读=基本不进填埋场），P2 给 70–80% 容量与储能用途，P3 承认 bottleneck，P4 给 QR+机器人方案；有数据、有瓶颈、有对策=务实乐观。",
        cutFluff: [
          {
            text: "Contrary to a common fear",
            reason: "让步引入，抓「与常见担忧相反」即可",
          },
          {
            text: "overall",
            reason: "题干限定，抓「总体」即可",
          },
        ],
        wordBeads: [
          {
            text: "Contrary to a common fear",
            zh: "与常见担忧相反",
            type: "red_light",
          },
          {
            text: "rarely belong in a landfill",
            zh: "很少该进填埋场",
            type: "red_light",
          },
          {
            text: "still retain seventy to eighty percent",
            zh: "仍保留七到八成",
            type: "green_light",
          },
          {
            text: "the biggest bottleneck today",
            zh: "当前最大瓶颈",
            type: "red_light",
          },
          {
            text: "automated robots will soon identify",
            zh: "机器人很快能识别",
            type: "green_light",
          },
          {
            text: "Pragmatically optimistic",
            zh: "务实乐观",
            type: "normal",
          },
        ],
        sentenceSignalSummary:
          "🟡 务实乐观：rarely landfill + 梯次储能（绿）＋ bottleneck（红）＋ 机器人方案（绿）——承认问题但给出路径",
        optionsAnalysis: [
          {
            label: "A",
            optionZh: "极度悲观。",
            polarity: "negative",
            trapTags: ["原词诱饵", "正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "bottleneck 是原文原词，你抓住一个负面词就定调，忽略了后面整段对策。",
            oneLineKill: "只见瓶颈不见方案，态度读偏。",
          },
          {
            label: "B",
            optionZh: "务实乐观。",
            polarity: "positive",
            trapTags: [],
            isCorrect: true,
            whyPickedPsych: "",
            oneLineKill: "",
          },
          {
            label: "C",
            optionZh: "冷漠旁观。",
            polarity: "neutral",
            trapTags: ["无中生有"],
            isCorrect: false,
            whyPickedPsych:
              "学术文章看着冷静，你就选 indifferent；可作者一直在给数据、提方案，投入得很。",
            oneLineKill: "冷静≠冷漠，作者立场鲜明。",
          },
          {
            label: "D",
            optionZh: "强烈反对。",
            polarity: "negative",
            trapTags: ["正负极性误读"],
            isCorrect: false,
            whyPickedPsych:
              "你把「指出问题」当成「反对回收」，可作者通篇在推动回收。",
            oneLineKill: "批评瓶颈是为了解决问题，不是反对。",
          },
        ],
        paraphrasePairs: [
          {
            original:
              "Contrary to a common fear, retired automotive packs rarely belong in a landfill",
            optionText: "Pragmatically optimistic",
            meaningZh: "与担忧相反，退役电池很少进填埋场",
          },
          {
            original:
              "automated robots will soon identify the exact chemical mix",
            optionText: "optimistic about the future",
            meaningZh: "机器人方案 → 对未来乐观",
          },
          {
            original: "the biggest bottleneck today is ...",
            optionText: "pragmatic（承认瓶颈）",
            meaningZh: "承认瓶颈 → 务实",
          },
        ],
        questionType: "态度推断题",
        stemKeywords: [
          "author's overall attitude",
          "future",
          "EV battery recycling",
        ],
        paragraphRange: "全文（第 1、4 段）",
        evidenceSentenceIds: ["r-c2-p1-s2", "r-c2-p4-s2"],
        trapTags: ["polarity_negation", "logic_mismatch"],
        prePrediction:
          "题干问作者对电池回收前景的整体态度；预判作者既承认拆解瓶颈，又肯定梯次储能与机器人拆解方案，应选「务实乐观」而非极端态度。",
        correctKey: "B",
        synonymPairs: [
          {
            passagePhrase:
              "retired automotive packs rarely belong in a landfill ... automated robots will soon identify the exact chemical mix",
            optionPhrase: "Pragmatically optimistic",
          },
          {
            passagePhrase: "the biggest bottleneck today is ...",
            optionPhrase: "pragmatic（承认现实瓶颈）",
          },
        ],
        correctReasoning:
          "作者一方面用数据说明退役电池可梯次储能、化学回收率超过九成，另一方面直言机械拆解仍是瓶颈，并介绍电池护照与机器人拆解的对策；既看到问题又肯定可行路径，属于务实乐观。",
        distractors: [
          {
            key: "A",
            isOriginalWordTrap: true,
            trapLabel: "正负极性误读",
            reason:
              "bottleneck 是原文原词，但作者随即给出数字护照与机器人拆解方案，不能据此推出极度悲观。",
          },
          {
            key: "C",
            isOriginalWordTrap: false,
            trapLabel: "无中生有",
            reason:
              "全文持续给出数据、问题与对策，态度明显投入，并非冷漠旁观。",
          },
          {
            key: "D",
            isOriginalWordTrap: false,
            trapLabel: "正负极性误读",
            reason:
              "作者支持回收与标准化，不存在强烈反对的立场。",
          },
        ],
      },
    ],
  },
};

export function getBuiltinReadingAnalysis(
  paperId: string,
  unitId: string
): ReadingUnitAnalysis | null {
  if (paperId !== "sample-cet4") return null;
  return SAMPLE_CET4_READING_ANALYSES[unitId] ?? null;
}
